/**
 * 회귀 ro-01 ~ ro-08 — R-ONE 응답 해석·지역 확인
 *
 * 응답 최상위 이름을 잘못 알고 있어(StatisticSearch) 지수·전세가율 도구가 항상 "데이터 없음"이었다.
 * 지역 번호도 법정동 코드(11, 11680)를 보내고 있었고, 전세가율 통계표는 월세보증금 표였다.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRoneCache, fetchRoneSeries, parseRoneRows, RONE_STAT_CODES } from "../../src/lib/rone.js";
import { executeGetHousingIndex } from "../../src/tools/get_housing_index.js";
import { executeGetJeonseRatio } from "../../src/tools/get_jeonse_ratio.js";

const REGIONS: Array<[number, string]> = [
  [500001, "전국"],
  [500002, "수도권"],
  [500008, "서울"],
  [510011, "서울>강남지역>동남권>강남구"],
  [510099, "부산"],
  [510100, "부산>강남구"], // 가상의 동명 지역 — 상위 지역까지 확인해야 구분된다
];
const row = (cls: number, full: string, time: string, value: unknown) => ({
  STATBL_ID: "A_2024_00045", DTACYCLE_CD: "MM", WRTTIME_IDTFR_ID: time, GRP_ID: null,
  CLS_ID: cls, CLS_NM: full.split(">").at(-1), CLS_FULLNM: full, ITM_ID: 100001, ITM_NM: "지수",
  DTA_VAL: value, UI_NM: "지수", WRTTIME_DESC: "2024년 1월",
});
const wrap = (rows: unknown[], total = rows.length) => ({
  SttsApiTblData: [
    { head: [{ list_total_count: total }, { RESULT: { CODE: "INFO-000", MESSAGE: "정상 처리되었습니다." } }] },
    { row: rows },
  ],
});

let urls: URL[];
function stub(series: (cls: string) => unknown): void {
  vi.stubGlobal("fetch", async (url: string) => {
    const u = new URL(url);
    urls.push(u);
    const cls = u.searchParams.get("CLS_ID");
    const body = cls ? series(cls) : wrap(REGIONS.map(([id, full]) => row(id, full, "202401", 95)));
    return new Response(JSON.stringify(body));
  });
}
const opts = { stat_code: "housing_index_apt_monthly", region: "gangnam", start_period: "202410", end_period: "202412", api_key: "K" } as const;

describe("R-ONE ro-01~08", () => {
  beforeEach(() => {
    urls = [];
    clearRoneCache();
    vi.stubEnv("RONE_API_KEY", "K");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("ro-01: 지역 이름으로 번호를 찾아 조회한다 (상위 지역까지 일치)", async () => {
    stub((cls) => wrap([row(Number(cls), "서울>강남지역>동남권>강남구", "202410", 101.5)]));
    const points = await fetchRoneSeries(opts);
    expect(points).toEqual([{ date: "2024-10-01T00:00:00Z", value: 101.5, unit: "지수" }]);
    expect(urls[1]!.searchParams.get("CLS_ID")).toBe("510011");
    expect(urls[1]!.searchParams.get("START_WRTTIME")).toBe("202410");
  });

  it("ro-02: 한 번 찾은 지역 번호는 다시 조회하지 않는다", async () => {
    stub((cls) => wrap([row(Number(cls), "서울>강남지역>동남권>강남구", "202410", 1)]));
    await fetchRoneSeries(opts);
    await fetchRoneSeries({ ...opts, end_period: "202411" });
    expect(urls).toHaveLength(3); // 번호 조회 1 + 시계열 2
  });

  it("ro-03: 결측은 0이 아니라 제외, 월 순서로 정렬", async () => {
    const gu = "서울>강남지역>동남권>강남구";
    stub(() => wrap([row(510011, gu, "202412", 3), row(510011, gu, "202411", null), row(510011, gu, "202410", 1)]));
    expect((await fetchRoneSeries(opts)).map((p) => [p.date.slice(0, 7), p.value])).toEqual([["2024-10", 1], ["2024-12", 3]]);

    clearRoneCache();
    stub(() => wrap([row(510011, gu, "202410", 1), row(510011, gu, "202410", 2)]));
    await expect(fetchRoneSeries(opts)).rejects.toThrow("같은 월의 값이 2개 이상");
  });

  it("ro-04: 등록 지역을 찾지 못하거나 다른 지역이 오면 추측하지 않고 오류", async () => {
    stub(() => wrap([row(500008, "서울", "202410", 1)]));
    await expect(fetchRoneSeries(opts)).rejects.toThrow("다른 응답: 서울");
    await expect(fetchRoneSeries({ ...opts, region: "sejong" })).rejects.toThrow("지역 번호를 특정할 수 없음");
  });

  it("ro-05: 모르는 형식·일부 수신·API 오류는 '0건'으로 숨기지 않는다", () => {
    expect(() => parseRoneRows(JSON.stringify({ StatisticSearch: [] }))).toThrow("응답 형식이 예상과 다름");
    expect(() => parseRoneRows("<html>")).toThrow("JSON 아님");
    expect(() => parseRoneRows(JSON.stringify(wrap([row(1, "서울", "202401", 1)], 240)))).toThrow("240건 중 1건만");
    expect(() => parseRoneRows(JSON.stringify({ RESULT: { CODE: "ERROR-290", MESSAGE: "인증키가 유효하지 않습니다." } })))
      .toThrow("ERROR-290: 인증키가 유효하지 않습니다.");
    expect(parseRoneRows(JSON.stringify({ RESULT: { CODE: "INFO-200", MESSAGE: "해당하는 데이터가 없습니다." } }))).toEqual([]);
  });

  it("ro-06: 도구 — 정상 응답과 데이터 없음", async () => {
    stub((cls) => (cls === "500008" ? wrap([row(500008, "서울", "202410", 101.5)]) : { RESULT: { CODE: "INFO-200" } }));
    const ok = await executeGetHousingIndex({ region: "seoul", start_period: "202410", end_period: "202410" });
    expect(ok.data!.points).toHaveLength(1);
    expect(ok.last_updated_at).toBe("2024-10-01T00:00:00Z");
    const none = await executeGetHousingIndex({ region: "busan", start_period: "202410", end_period: "202410" });
    expect(none.data).toBeNull();
  });

  it("ro-07: 전세가율은 전세가율 통계표를 조회한다 (A_2024_00033은 평균월세보증금)", async () => {
    stub(() => wrap([row(500008, "서울", "202410", 54.2)]));
    await executeGetJeonseRatio({ region: "seoul", start_period: "202410", end_period: "202410" });
    expect(new Set(urls.map((u) => u.searchParams.get("STATBL_ID")))).toEqual(new Set(["A_2024_00072"]));
    expect(Object.values(RONE_STAT_CODES)).not.toContain("A_2024_00033");
  });

  it("ro-08: 연결 오류 문구에 인증키가 섞이지 않는다", async () => {
    vi.stubGlobal("fetch", async (url: string) => { throw new TypeError(`fetch failed ${url}`); });
    await expect(fetchRoneSeries({ ...opts, api_key: "secret" })).rejects.toThrow(/^\[rone\] 연결 실패$/);
  });
});
