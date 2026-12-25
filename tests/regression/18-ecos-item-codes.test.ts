/**
 * 회귀 ic-01 ~ ic-22 — ECOS 항목코드·주기 (환율 199.35 오답 사고)
 *
 * 731Y001에는 43개 통화가 들어 있다. 항목코드 없이 조회하면 전 통화가 섞여 오고
 * "마지막 행"은 달러가 아니다 → 원/달러 환율로 199.35가 나갔다.
 * 외부 fetch만 가짜로 바꿔 실제 요청 URL까지 검증한다.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEcosCache, type EcosRow } from "../../src/lib/ecos.js";
import { fetchMacroMonthly } from "../../src/lib/macro-monthly.js";
import { INDICATOR_ITEMS, KNOWN_INDICATORS } from "../../src/lib/known-indicators.js";
import { serializeForMcp } from "../../src/lib/response.js";
import { executeCompareIndicators } from "../../src/tools/compare_indicators.js";
import { executeGetDashboard } from "../../src/tools/get_dashboard.js";
import { executeGetIndicator } from "../../src/tools/get_indicator.js";
import { executeGetTimeseries } from "../../src/tools/get_timeseries.js";
import { executeSearchIndicator } from "../../src/tools/search_indicator.js";
import { assertStandardResponse } from "../setup.js";

const USD = { ITEM_CODE1: "0000001", ITEM_NAME1: "원/미국달러(매매기준율)" };
const CNH = { ITEM_CODE1: "0000053", ITEM_NAME1: "원/위안(매매기준율)" };

const row = (o: Partial<EcosRow>): EcosRow => ({
  STAT_CODE: "731Y001",
  STAT_NAME: "3.1.1.1. 주요국 통화의 대원화환율",
  TIME: "20261224",
  DATA_VALUE: "1338.2",
  UNIT_NAME: "원",
  ...o,
});

let urls: string[];
/** ECOS 흉내 — URL 경로를 해석해 응답을 고른다. */
function stubEcos(
  respond: (q: { code: string; cycle: string; start: string; end: string; item: string }) => EcosRow[] | "NODATA",
  total?: number,
): void {
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(url);
    const [code, cycle, start, end, item] = url.split("/").slice(-5) as [string, string, string, string, string];
    const rows = respond({ code, cycle, start, end, item });
    const body =
      rows === "NODATA"
        ? { RESULT: { CODE: "INFO-200", MESSAGE: "해당하는 데이터가 없습니다." } }
        : { StatisticSearch: { list_total_count: total ?? rows.length, row: rows } };
    return new Response(JSON.stringify(body), { status: 200 });
  });
}

describe("ECOS 항목코드·주기 ic-01~22", () => {
  beforeEach(() => {
    urls = [];
    clearEcosCache();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("ic-01: 731Y001은 인자 없이도 일별 + 원/미국달러로 조회한다", async () => {
    stubEcos(() => [row(USD)]);
    const res = await executeGetIndicator({ indicator_code: "731Y001" });
    assertStandardResponse(res);
    expect(urls[0]).toMatch(/\/731Y001\/D\/\d{8}\/\d{8}\/0000001$/);
    expect(res.data!.value).toBe(1338.2);
    expect(res.data!.item_name).toBe("원/미국달러(매매기준율)");
    expect(res.data!.cycle).toBe("D");
    expect(res.warnings).toBeUndefined();
  });

  it("ic-02: 사용자가 지정한 item_code1·cycle이 항상 우선한다", async () => {
    stubEcos(() => [row({ ...CNH, DATA_VALUE: "199.35" })]);
    const res = await executeGetIndicator({ indicator_code: "731Y001", cycle: "D", item_code1: "0000053" });
    expect(urls[0]).toMatch(/\/D\/\d{8}\/\d{8}\/0000053$/);
    // 위안화 값에 달러 범위 경고를 붙이면 안 된다
    expect(res.warnings).toBeUndefined();
  });

  it("ic-03: 대표 항목 값이 통상 범위 밖이면 경고가 *클라이언트에 보이는 본문*에 나온다", async () => {
    stubEcos(() => [row({ ...USD, DATA_VALUE: "199.35" })]);
    const res = await executeGetIndicator({ indicator_code: "731Y001" });
    const text = serializeForMcp(res).content[0]!.text;
    expect(text).toContain("199.35은(는) 원/달러 환율의 통상 범위(800~2000) 밖");
  });

  it("ic-04: 미등록 통계에서 항목이 섞여 오면 인용 금지 경고 + 항목 목록", async () => {
    stubEcos(() => [
      row({ STAT_CODE: "999Y999", ...USD }),
      row({ STAT_CODE: "999Y999", ...CNH, DATA_VALUE: "199.35" }),
    ]);
    const res = await executeGetIndicator({ indicator_code: "999Y999", cycle: "D" });
    expect(urls[0]).toMatch(/\/\?$/);
    expect(res.warnings!.join("\n")).toContain("항목이 2개 섞여");
    expect(res.warnings!.join("\n")).toContain("0000053=원/위안(매매기준율)");
  });

  it("ic-05: 주기가 맞지 않아 데이터가 없으면 오류 대신 '데이터 없음 + 올바른 주기' 안내", async () => {
    stubEcos(() => "NODATA");
    const res = await executeGetIndicator({ indicator_code: "731Y001", cycle: "M" });
    assertStandardResponse(res, { allowNoData: true });
    expect(res.data).toBeNull();
    expect(res.warnings!.join("\n")).toContain("주기 'D'로 다시 조회");
  });

  it("ic-06: 폐기된 101Y004는 대체 코드(161Y006)를 안내한다", async () => {
    stubEcos(() => "NODATA");
    const res = await executeGetTimeseries({ indicator_code: "101Y004", cycle: "M", start: "202401", end: "202412" });
    expect(res.data).toBeNull();
    expect(res.warnings!.join("\n")).toContain("161Y006");
  });

  it("ic-07: get_timeseries도 대표 항목만 조회한다 (43개 통화 혼합 방지)", async () => {
    stubEcos(({ item }) => (item === "0000001" ? [row(USD)] : [row(USD), row(CNH)]));
    const res = await executeGetTimeseries({ indicator_code: "731Y001", cycle: "D", start: "20261224", end: "20261224" });
    expect(urls[0]).toMatch(/\/0000001$/);
    expect(res.data).toHaveLength(1);
  });

  it("ic-08: get_timeseries가 1000행에서 잘리면 그 사실을 알린다", async () => {
    stubEcos(() => [row(USD)], 1500);
    const res = await executeGetTimeseries({ indicator_code: "731Y001", cycle: "D", start: "20200101", end: "20261224" });
    expect(res.warnings!.join("\n")).toContain("전체 1500건 중 앞의 1건만");
  });

  it("ic-09: get_dashboard는 모든 지표를 대표 항목코드로 조회한다", async () => {
    vi.useFakeTimers();
    try {
      stubEcos(({ code, item }) => [
        row({ STAT_CODE: code, ITEM_CODE1: item, ITEM_NAME1: "x", TIME: code === "731Y001" ? "20261224" : "202611" }),
      ]);
      const promise = executeGetDashboard({});
      await vi.advanceTimersByTimeAsync(250 * KNOWN_INDICATORS.length);
      await promise;
      expect(urls.map((u) => u.split("/").at(-1))).toEqual(KNOWN_INDICATORS.map((k) => k.default_item_code1));
    } finally {
      vi.useRealTimers();
    }
  });

  it("ic-10: compare_indicators는 기간 형식으로 주기를 정하고 대표 항목을 붙인다", async () => {
    stubEcos(({ code, item, start }) => [row({ STAT_CODE: code, ITEM_CODE1: item, TIME: start })]);
    await executeCompareIndicators({
      indicators: [{ code: "731Y001" }, { code: "731Y001", item_code1: "0000003" }],
      start: "20261224",
      end: "20261224",
    });
    expect(urls[0]).toMatch(/\/731Y001\/D\/20261224\/20261224\/0000001$/);
    expect(urls[1]).toMatch(/\/731Y001\/D\/20261224\/20261224\/0000003$/);
  });

  it("ic-11: 상관계수용 월별 변환 — 일별 환율은 월평균, 잘린 데이터로는 계산하지 않음", async () => {
    const usd = KNOWN_INDICATORS.find((k) => k.code === "731Y001")!;
    stubEcos(() => [
      row({ ...USD, TIME: "20260105", DATA_VALUE: "1000" }),
      row({ ...USD, TIME: "20260106", DATA_VALUE: "1200" }),
      row({ ...USD, TIME: "20260107", DATA_VALUE: "-" }),
      row({ ...USD, TIME: "20260202", DATA_VALUE: "1300" }),
    ]);
    expect(await fetchMacroMonthly(usd, "202601", "202602")).toEqual([
      { date: "2026-01", value: 1100 },
      { date: "2026-02", value: 1300 },
    ]);
    expect(urls[0]).toMatch(/\/D\/20260101\/20260231\/0000001$/);

    clearEcosCache();
    stubEcos(() => [row(USD)], 1200);
    await expect(fetchMacroMonthly(usd, "202001", "202612")).rejects.toThrow("기간을 줄여");
  });

  it("ic-12: 검색 — 자연스러운 표현도 정확한 항목코드로 안내한다", async () => {
    const top = async (query: string) => {
      const r = (await executeSearchIndicator({ query, limit: 10 })).data?.[0];
      return r && `${r.code}/${r.item_code1}/${r.cycle}`;
    };
    expect(await top("원달러 환율")).toBe("731Y001/0000001/D");
    expect(await top("원달러환율")).toBe("731Y001/0000001/D");
    expect(await top("환율")).toBe("731Y001/0000001/D");
    expect(await top("유로 환율")).toBe("731Y001/0000003/D");
    expect(await top("국고채 3년")).toBe("817Y002/010200000/D");
    expect(await top("GDP 성장률")).toBe("200Y102/10111/Q");
    expect(await top("코스피")).toBe("802Y001/0001000/D");
    expect(await top("한국은행 기준금리")).toBe("722Y001/0101000/M");
    expect(await top("엔화 환율")).toBe("731Y001/0000002/D");
    expect(await top("유로화 환율")).toBe("731Y001/0000003/D");
    expect(await top("중국 환율")).toBe("731Y001/0000053/D");
    expect(await top("예금금리")).toBe("121Y002/BEABAA2/M");
    expect(await top("비트코인")).toBeUndefined();
  });

  it("ic-13: 사전 정합성 — (코드, 항목) 중복 없음 + 같은 통계표는 주기가 같다", () => {
    const all = [
      ...KNOWN_INDICATORS.map((k) => ({ code: k.code, item: k.default_item_code1, cycle: k.cycle })),
      ...INDICATOR_ITEMS.map((i) => ({ code: i.code, item: i.item_code1, cycle: i.cycle })),
    ];
    expect(new Set(all.map((a) => `${a.code}/${a.item}`)).size).toBe(all.length);
    for (const a of all) {
      expect(new Set(all.filter((b) => b.code === a.code).map((b) => b.cycle)).size, a.code).toBe(1);
    }
  });

  it("ic-14: 사전 전체가 ECOS 원문과 대조한 값 그대로다 (2026-12-25 공식 응답 기준 — 바꾸려면 원문 재확인)", () => {
    expect(INDICATOR_ITEMS.map((i) => `${i.code}/${i.item_code1}=${i.name}`)).toEqual([
      "731Y001/0000002=원/일본엔(100엔) 환율",
      "731Y001/0000003=원/유로 환율",
      "731Y001/0000053=원/위안(매매기준율) 환율",
      "817Y002/010101000=콜금리(1일, 전체거래)",
      "817Y002/010150000=KORIBOR(3개월)",
      "817Y002/010502000=CD(91일) 금리",
      "817Y002/010200000=국고채(3년) 금리",
      "817Y002/010200001=국고채(5년) 금리",
      "817Y002/010210000=국고채(10년) 금리",
      "817Y002/010300000=회사채(3년, AA-) 금리",
      "121Y002/BEABAA2=예금은행 수신금리(신규취급액) — 저축성수신",
      "121Y006/BECBLA01=예금은행 대출금리(신규취급액) — 대출평균",
      "802Y001/0001000=KOSPI지수",
      "802Y001/0089000=KOSDAQ지수",
      "404Y014/*AA=생산자물가지수(기본분류) — 총지수",
      "161Y005/BBHS00=M2(평잔, 계절조정계열)",
      "200Y102/10111=국내총생산(GDP)(실질, 계절조정, 전기비)",
      "301Y013/000000=경상수지",
      "732Y001/99=외환보유액 — 합계",
    ]);
    expect(KNOWN_INDICATORS.map((k) => `${k.code}/${k.default_item_code1}`)).toEqual([
      "722Y001/0101000",
      "731Y001/0000001",
      "901Y009/0",
      "161Y006/BBHA00",
    ]);
  });

  it("ic-15: 빈 item_code1(\"\")은 미지정으로 본다 — 전 통화 혼합 재발 방지", async () => {
    stubEcos(() => [row(USD)]);
    await executeGetIndicator({ indicator_code: "731Y001", item_code1: "" });
    await executeGetTimeseries({ indicator_code: "731Y001", cycle: "D", start: "20261224", end: "20261224", item_code1: " " });
    expect(urls.map((u) => u.split("/").at(-1))).toEqual(["0000001", "0000001"]);
  });

  it("ic-16: get_indicator는 여러 행 중 가장 최근 값을 돌려준다", async () => {
    stubEcos(() => [
      row({ ...USD, TIME: "20261222", DATA_VALUE: "1337.2" }),
      row({ ...USD, TIME: "20261223", DATA_VALUE: "1337.6" }),
      row({ ...USD, TIME: "20261224", DATA_VALUE: "1338.2" }),
    ]);
    const res = await executeGetIndicator({ indicator_code: "731Y001" });
    expect(res.data).toMatchObject({ period: "20261224", value: 1338.2 });
    expect(res.last_updated_at).toBe("2026-12-24T00:00:00Z");
  });

  it("ic-17: compare — 항목이 섞인 지표는 값을 고르지 않고 비워 두며, 이름도 붙이지 않는다", async () => {
    stubEcos(({ code, item }) =>
      item === "?"
        ? [row({ STAT_CODE: code, ...USD }), row({ STAT_CODE: code, ...CNH, DATA_VALUE: "199.35" })]
        : [row(USD)],
    );
    const res = await executeCompareIndicators({
      indicators: [{ code: "731Y001" }, { code: "999Y999" }],
      start: "20261224",
      end: "20261224",
    });
    expect(res.data!.series[0]!.points).toEqual([{ period: "20261224", value: 1338.2 }]);
    expect(res.data!.series[1]!.points).toEqual([{ period: "20261224", value: null }]);
    expect(res.data!.series[1]!.item_name).toBeUndefined();
    expect(res.warnings!.join("\n")).toContain("항목이 2개 섞여");
  });

  it("ic-18: compare — 1000행에서 잘리면 일부만 비교하지 않고 중단한다", async () => {
    stubEcos(() => [row(USD)], 1967);
    await expect(
      executeCompareIndicators({
        indicators: [{ code: "731Y001" }, { code: "731Y001", item_code1: "0000003" }],
        start: "20190101",
        end: "20261224",
      }),
    ).rejects.toThrow("1967건 중 1건만");
  });

  it("ic-19: 과거 값에는 범위 경고를 붙이지 않고, 2단 항목은 그대로 쓸 수 있는 코드를 안내한다", async () => {
    stubEcos(() => [row({ STAT_CODE: "901Y009", ITEM_CODE1: "0", TIME: "200001", DATA_VALUE: "62.456" })]);
    const old = await executeGetTimeseries({ indicator_code: "901Y009", cycle: "M", start: "200001", end: "200001" });
    expect(old.warnings).toBeUndefined();

    const jobless = { STAT_CODE: "901Y027", ITEM_CODE1: "I61BC", ITEM_NAME1: "실업률", TIME: "202611" };
    stubEcos(() => [
      row({ ...jobless, ITEM_CODE2: "I28A", ITEM_NAME2: "원계열", DATA_VALUE: "2.0" }),
      row({ ...jobless, ITEM_CODE2: "I28B", ITEM_NAME2: "계절조정", DATA_VALUE: "2.6" }),
    ]);
    const res = await executeGetIndicator({ indicator_code: "901Y027", cycle: "M", item_code1: "I61BC" });
    expect(res.data!.item_name).toBe("실업률 / 계절조정");
    expect(res.warnings!.join("\n")).toContain("I61BC/I28A=실업률 / 원계열");
  });

  it("ic-20: 검색어 일부만 맞으면 그 사실을 알린다 (파운드 환율 → 원/달러만 있음)", async () => {
    const pound = await executeSearchIndicator({ query: "파운드 환율", limit: 5 });
    expect(pound.warnings![0]).toContain("'파운드'에 해당하는 등록 지표가 없어");
    const usd = await executeSearchIndicator({ query: "원달러 환율 알려줘", limit: 5 });
    expect(usd.warnings!.join("\n")).not.toContain("등록 지표가 없어");
  });

  it("ic-21: 연결 오류 문구에 인증키가 섞이지 않는다", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      throw new TypeError(`Failed to parse URL from ${url}`);
    });
    await expect(executeGetIndicator({ indicator_code: "722Y001" })).rejects.toThrow(/^\[ecos\] 연결 실패 — 722Y001$/);
  });

  it("ic-22: 상관계수용 거시지표 — 데이터 없음은 빈 목록, 그 밖의 오류는 그대로 던진다", async () => {
    const usd = KNOWN_INDICATORS.find((k) => k.code === "731Y001")!;
    stubEcos(() => "NODATA");
    expect(await fetchMacroMonthly(usd, "202601", "202602")).toEqual([]);
    clearEcosCache();
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    await expect(fetchMacroMonthly(usd, "202601", "202602")).rejects.toThrow("HTTP 503");
  });
});
