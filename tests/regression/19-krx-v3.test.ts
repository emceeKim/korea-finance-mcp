/**
 * 회귀 kr-01 ~ kr-14 — KRX(공공데이터포털) V3 요청 계층
 *
 * 2026-12-08부터 이전 주소가 폐기되어 KRX 도구가 전부 "HTTP 400"만 반환했다.
 * 주소, 오류 사유 노출, 응답 형식 검사, 페이지 누락 방지를 고정한다.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearKrxCache,
  describeDataGoKrError,
  fetchKrxEtfPrice,
  fetchKrxMarketIndex,
  fetchKrxStockPrice,
} from "../../src/lib/krx.js";
import { executeGetEtfPrice } from "../../src/tools/get_etf_price.js";
import { executeGetMarketIndex } from "../../src/tools/get_market_index.js";
import { executeGetStockPrice } from "../../src/tools/get_stock_price.js";

const KEY = "secret+key/==";
const stockOpts = { ticker: "005930", bgnDt: "20261201", endDt: "20261224", api_key: KEY };
const item = (o: Record<string, unknown> = {}) => ({
  basDt: "20261224", srtnCd: "005930", isinCd: "KR7005930003", itmsNm: "삼성전자", mrktCtg: "KOSPI",
  clpr: "71500", vs: "-300", fltRt: "-.42", mkp: "72,000", hipr: "72100", lopr: "71200",
  trqu: "15000000", trPrc: "1072500000000", lstgStCnt: "5969782550", mrktTotAmt: "-",
  ...o,
});
const ok = (items: unknown, totalCount: number) => ({
  response: { header: { resultCode: "00", resultMsg: "NORMAL SERVICE." }, body: { items, totalCount } },
});

let urls: URL[];
function stub(...replies: Array<{ status?: number; body: unknown } | Error>): void {
  let n = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(new URL(url));
    const r = replies[Math.min(n++, replies.length - 1)]!;
    if (r instanceof Error) throw r;
    return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), { status: r.status ?? 200 });
  });
}

describe("KRX V3 요청 계층 kr-01~14", () => {
  beforeEach(() => {
    urls = [];
    clearKrxCache();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("kr-01: 주식·지수 모두 V3 주소를 호출한다 (서비스명·기능명 모두 _V3)", async () => {
    stub({ body: ok({ item: [item()] }, 1) });
    await fetchKrxStockPrice(stockOpts);
    await fetchKrxMarketIndex({ index_code: "KOSPI", bgnDt: "20261201", endDt: "20261224", api_key: KEY });
    expect(urls.map((u) => u.pathname)).toEqual([
      "/1160100/GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3",
      "/1160100/GetMarketIndexInfoService_V3/getStockMarketIndex_V3",
    ]);
    expect(urls[0]!.searchParams.get("serviceKey")).toBe(KEY); // 단일 인코딩
  });

  it("kr-13: ETF도 V3 주소와 같은 요청 계층을 쓴다 — 종료일 포함, 빈 값 null, 전 페이지, 사유코드", async () => {
    const etf = (o: Record<string, unknown> = {}) =>
      item({ srtnCd: "069500", itmsNm: "KODEX 200", nav: "36480.55", nPptTotAmt: "", stLstgCnt: "186000000", bssIdxIdxNm: "코스피 200", bssIdxClpr: "365.12", ...o });
    const opts = { ...stockOpts, ticker: "069500" };
    stub({ body: ok({ item: [etf()] }, 2) }, { body: ok({ item: [etf({ basDt: "20261223" })] }, 2) });
    const list = await fetchKrxEtfPrice(opts);
    expect(urls[0]!.pathname).toBe("/1160100/GetSecuritiesProductInfoService_V3/getETFPriceInfo_V3");
    expect(urls[0]!.searchParams.get("endBasDt")).toBe("20261225");
    expect(urls.map((u) => u.searchParams.get("pageNo"))).toEqual(["1", "2"]);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ clpr: 71500, nav: 36480.55, nPptTotAmt: null, stLstgCnt: 186000000, bssIdxIdxNm: "코스피 200", bssIdxClpr: 365.12 });

    clearKrxCache();
    stub({ status: 400, body: "<r><returnAuthMsg>폐기됨</returnAuthMsg><returnReasonCode>12</returnReasonCode></r>" });
    await expect(fetchKrxEtfPrice(opts)).rejects.toThrow(/HTTP 400 \(etf\) — 사유코드 12/);
  });

  it("kr-14: get_etf_price — 기준일은 조회 시각이 아니라 자료 날짜, 과거 종료일만 줘도 그 앞 30일", async () => {
    vi.stubEnv("KRX_API_KEY", KEY);
    stub({ body: ok({ item: [item({ basDt: "20240529", srtnCd: "069500", nav: "1" })] }, 1) });
    const r = await executeGetEtfPrice({ ticker: "069500", end: "20240531" });
    vi.unstubAllEnvs();
    expect(r.last_updated_at).toBe("2024-05-29T00:00:00Z");
    expect(r.source_url).toBe("https://www.data.go.kr/data/15094806/openapi.do");
    expect(urls[0]!.searchParams.get("beginBasDt")).toBe("20240501");
  });

  it("kr-02: 종료일을 포함한다 — endBasDt는 '미만' 조건이라 하루 뒤를 넘긴다", async () => {
    stub({ body: ok({ item: [item({ basDt: "20261231" }), item({ basDt: "20270101" })] }, 2) });
    const list = await fetchKrxStockPrice({ ...stockOpts, endDt: "20261231" });
    expect(urls[0]!.searchParams.get("endBasDt")).toBe("20270101");
    expect(list.map((i) => i.basDt)).toEqual(["20261231"]);
  });

  it("kr-03: 문자열 숫자를 숫자로 바꾸고, 빈 값은 0이 아니라 null로 둔다", async () => {
    stub({ body: ok({ item: item() }, 1) }); // 1건이면 배열이 아닌 객체로 온다
    const [row] = await fetchKrxStockPrice(stockOpts);
    expect(row).toMatchObject({ clpr: 71500, vs: -300, fltRt: -0.42, mkp: 72000, mrktTotAmt: null });
  });

  it("kr-04: HTTP 오류에 업스트림 사유코드를 보여주고, 인증키는 노출하지 않는다", async () => {
    stub({
      status: 400,
      body: {
        OpenAPI_ServiceResponse: {
          cmmMsgHeader: {
            errMsg: "NO_OPENAPI_SERVICE_ERROR",
            returnAuthMsg: "해당 오픈API 서비스가 없거나 폐기됨",
            returnReasonCode: "12",
          },
        },
      },
    });
    const err = await fetchKrxStockPrice(stockOpts).catch((e: Error) => e);
    expect((err as Error).message).toMatch(/HTTP 400 \(stock\) — 사유코드 12: .*폐기됨.*주소가 바뀌었을/);
    expect((err as Error).message).not.toContain("secret");
    expect(urls, "4xx는 재시도하지 않음").toHaveLength(1);
  });

  it("kr-05: 연결 실패는 재시도하고, 오류 문구에 URL·인증키가 없다", async () => {
    stub(new TypeError(`fetch failed https://x/?serviceKey=${KEY}`), { body: ok({ item: [item()] }, 1) });
    expect(await fetchKrxStockPrice(stockOpts)).toHaveLength(1);
    expect(urls).toHaveLength(2);

    clearKrxCache();
    stub(new TypeError(`fetch failed https://x/?serviceKey=${KEY}`));
    await expect(fetchKrxStockPrice(stockOpts)).rejects.toThrow(/^\[krx\] 연결 실패 \(stock\)$/);
  });

  it("kr-06: 응답 형식이 바뀌면 '0건'이 아니라 오류로 알린다", async () => {
    stub({ body: { data: [] } });
    await expect(fetchKrxStockPrice(stockOpts)).rejects.toThrow("응답 형식이 예상과 다름");
    stub({ body: ok({ item: [{ baseDate: "20261224", close: "71500" }] }, 1) });
    await expect(fetchKrxStockPrice(stockOpts)).rejects.toThrow("basDt/clpr 없음");
    stub({ body: ok("", 5) });
    await expect(fetchKrxStockPrice(stockOpts)).rejects.toThrow("항목 없음");
  });

  it("kr-07: 진짜 0건(빈 items, resultCode 03)은 빈 배열", async () => {
    stub({ body: ok("", 0) });
    expect(await fetchKrxStockPrice(stockOpts)).toEqual([]);
    clearKrxCache();
    stub({ body: { response: { header: { resultCode: "03", resultMsg: "NODATA_ERROR" } } } });
    expect(await fetchKrxStockPrice(stockOpts)).toEqual([]);
  });

  it("kr-08: 한 페이지에 다 안 들어오면 다음 페이지까지 모은다 (일부만 반환 금지)", async () => {
    stub(
      { body: ok({ item: [item({ basDt: "20261224" }), item({ basDt: "20261223" })] }, 3) },
      { body: ok({ item: [item({ basDt: "20261222" })] }, 3) },
    );
    expect(await fetchKrxStockPrice(stockOpts)).toHaveLength(3);
    expect(urls.map((u) => u.searchParams.get("pageNo"))).toEqual(["1", "2"]);

    clearKrxCache();
    stub({ body: ok({ item: [item()] }, 2) }, { body: ok("", 0) });
    await expect(fetchKrxStockPrice(stockOpts)).rejects.toThrow("2건 중 1건만 수신");
  });

  it("kr-09: XML 오류 본문에서도 사유를 뽑는다", () => {
    expect(
      describeDataGoKrError(
        "<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg>" +
          "<returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg>" +
          "<returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>",
      ),
    ).toMatch(/사유코드 30: .*활용신청 승인 상태/);
    expect(describeDataGoKrError("<html>")).toBeUndefined();
  });

  it("kr-10: 5xx는 재시도한다", async () => {
    stub({ status: 502, body: "Bad Gateway" }, { body: ok({ item: [item()] }, 1) });
    expect(await fetchKrxStockPrice(stockOpts)).toHaveLength(1);
    expect(urls).toHaveLength(2);
  });

  it("kr-11: 지수마다 정식 이름으로 조회하고 캐시가 섞이지 않는다 (KOSPI200은 '코스피 200')", async () => {
    const range = { bgnDt: "20261201", endDt: "20261224", api_key: KEY };
    stub({ body: ok({ item: [item({ clpr: "1" })] }, 1) }, { body: ok({ item: [item({ clpr: "2" })] }, 1) });
    const [a] = await fetchKrxMarketIndex({ index_code: "KOSPI", ...range });
    const [b] = await fetchKrxMarketIndex({ index_code: "KOSPI200", ...range });
    expect([a!.clpr, b!.clpr]).toEqual([1, 2]);
    expect(urls.map((u) => u.searchParams.get("idxNm"))).toEqual(["코스피", "코스피 200"]);
  });

  it("kr-12: 종료일만 주면 그 종료일 기준 30일을 조회하고, 기준일은 최신 거래일이다", async () => {
    vi.stubEnv("KRX_API_KEY", ""); // 빈 값이면 DATA_GO_KR_API_KEY로 넘어가야 한다
    vi.stubEnv("DATA_GO_KR_API_KEY", KEY);
    stub({ body: ok({ item: [item({ basDt: "20250131" }), item({ basDt: "20250124" })] }, 2) });
    const res = await executeGetStockPrice({ ticker: "005930", end: "20250131" });
    expect(urls[0]!.searchParams.get("beginBasDt")).toBe("20250101");
    expect(res.last_updated_at).toBe("2025-01-31T00:00:00Z");
    const index = await executeGetMarketIndex({ index_code: "KOSPI", end: "20250131" });
    expect(index.last_updated_at).toBe("2025-01-31T00:00:00Z");
    vi.unstubAllEnvs();
  });
});
