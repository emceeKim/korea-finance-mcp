/**
 * 회귀 rg-01 ~ rg-10 — 행정구역 개편과 국토부 실거래(RTMS) 요청 계층
 *
 * 2026-07-01 이후 옛 지역 코드(광주 29·전남 46·인천 중/동/서구 등)는 오류 없이 0건만 나와
 * "거래 없음"으로 보였다. 코드 전환, 1,000건 초과 달, 오류 본문, 본문이 멈춘 응답을 고정한다.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KNOWN_REGIONS, fetchRtmsTrades, resolveRegionCode } from "../../src/lib/realestate.js";
import { CustomsLimitError, fetchCustomsTrade, fetchSigunguTrade } from "../../src/lib/customs.js";
import { executeGetRealEstatePrice } from "../../src/tools/get_realestate_price.js";
import { executeTrackApartmentTrend } from "../../src/tools/track_apartment_trend.js";

const xml = (count: number, code = "000", msg = "OK", total = count) =>
  `<response><header><resultCode>${code}</resultCode><resultMsg>${msg}</resultMsg></header><body><items>${
    "<item><aptNm>시험</aptNm><dealAmount>10,000</dealAmount><dealDay>5</dealDay><dealMonth>5</dealMonth><dealYear>2026</dealYear><excluUseAr>84.9</excluUseAr><floor>3</floor></item>".repeat(count)
  }</items><totalCount>${total}</totalCount></body></response>`;

let urls: URL[] = [];
function stub(reply: (u: URL) => string): void {
  urls = [];
  vi.stubEnv("DATA_GO_KR_API_KEY", "k");
  vi.stubGlobal("fetch", async (u: string) => {
    urls.push(new URL(u));
    return new Response(reply(urls.at(-1)!));
  });
}
const asked = () => urls.map((u) => u.searchParams.get("LAWD_CD"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("지역 코드·RTMS rg-01~10", () => {
  it("rg-01: 사전에 폐지된 코드가 없고, 바뀐 코드는 모두 사전에 있는 코드로 이어진다", () => {
    const codes = Object.keys(KNOWN_REGIONS);
    expect(codes.filter((c) => /^(29|42|45|46)/.test(c) || ["28110", "28140", "28260", "41190", "41590"].includes(c))).toEqual([]);
    expect(codes.filter((c) => c.startsWith("12"))).toHaveLength(27);
    for (const [key, r] of Object.entries(KNOWN_REGIONS)) expect(r.code).toBe(key);
    // 27개 모두 서로 다른 현재 코드로
    const old = ["29110", "29140", "29155", "29170", "29200", "46110", "46130", "46150", "46170", "46230", "46710", "46720",
      "46730", "46770", "46780", "46790", "46800", "46810", "46820", "46830", "46840", "46860", "46870", "46880", "46890", "46900", "46910"];
    const now = old.map((c) => resolveRegionCode(c).code);
    expect(new Set(now).size).toBe(27);
    expect(now.every((c) => c in KNOWN_REGIONS)).toBe(true);
    // 실거래 단지명으로 확인한 대응 (여수 웅천·구례·광주 효천)
    expect(resolveRegionCode("46130").code).toBe("12130");
    expect(resolveRegionCode("46730").code).toBe("12730");
    expect(resolveRegionCode("29155").code).toBe("12270");
    // 앞 두 자리만 바뀐 강원·전북, 대구로 옮긴 군위
    expect(resolveRegionCode("42110").code).toBe("51110");
    expect(resolveRegionCode("45111").code).toBe("52111");
    expect(resolveRegionCode("47720").code).toBe("27720");
    expect(resolveRegionCode("42999")).toEqual({ code: "42999" });
    expect(resolveRegionCode("11680")).toEqual({ code: "11680" });
  });

  it("rg-02: 옛 코드로 물으면 현재 코드로 조회하고 그 사실을 알린다 (단일·일괄·추이)", async () => {
    stub((u) => xml(u.searchParams.get("LAWD_CD")!.startsWith("12") ? 1 : 0));
    const one = (await executeGetRealEstatePrice({ region_code: "46130", year_month: "202601", property_type: "apt" })) as {
      data: { meta: { region_code: string; region_name: string }; warnings: string[] };
    };
    expect(one.data.meta).toMatchObject({ region_code: "12130", region_name: "전남광주통합특별시 여수시" });
    expect(one.data.warnings.join()).toMatch(/46130.*12130\(전남광주통합특별시 여수시\)/);

    const many = (await executeGetRealEstatePrice({ region_codes: ["29110", "46730"], year_month: "202601", property_type: "apt" })) as {
      data: { regions: Array<{ region_code: string; data_count: number }>; warnings: string[] };
    };
    expect(many.data.regions.map((r) => [r.region_code, r.data_count])).toEqual([["12210", 1], ["12730", 1]]);
    expect(many.data.warnings).toHaveLength(2);

    const trend = JSON.stringify(
      await executeTrackApartmentTrend({ region_code: "29200", apt_name: "시험", start_period: "202601", end_period: "202601", property_type: "apt" }),
    );
    expect(trend).toContain("광산구");
    expect(trend).toMatch(/29200.*12330/);
    expect(asked()).toEqual(["12130", "12210", "12730", "12330"]);
  });

  it("rg-03: 여러 구로 나뉜 지역은 '거래 없음'에 새 코드 안내를 붙인다", async () => {
    stub(() => xml(0));
    const r = await executeGetRealEstatePrice({ region_code: "41590", year_month: "202602", property_type: "apt" });
    expect(r.data).toBeNull();
    expect((r as { warnings?: string[] }).warnings?.join()).toMatch(/폐지.*41591.*만세구.*41597.*동탄구/);
  });

  it("rg-04: 한 달 1,000건이 넘는 지역도 끝까지 받는다", async () => {
    stub((u) => xml(u.searchParams.get("pageNo") === "1" ? 1000 : 37, "000", "OK", 1037));
    expect(await fetchRtmsTrades({ property_type: "apt", region_code: "41597", year_month: "202603" })).toHaveLength(1037);
    expect(urls.map((u) => u.searchParams.get("pageNo"))).toEqual(["1", "2"]);

    // 쪽 번호를 무시하고 같은 자료만 돌려줘도 끝없이 요청하지 않는다
    stub(() => xml(1000, "000", "OK", 999_999));
    await expect(fetchRtmsTrades({ property_type: "apt", region_code: "41597", year_month: "202502" })).rejects.toThrow("10쪽을 넘어 중단");
    expect(urls).toHaveLength(10);
  });

  it("rg-05: 본문에 담긴 오류(HTTP 200)를 0건으로 숨기지 않는다", async () => {
    stub(() => "<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR</returnAuthMsg><returnReasonCode>22</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>");
    const opts = { property_type: "apt", region_code: "11680", year_month: "202604" } as const;
    await expect(fetchRtmsTrades(opts)).rejects.toThrow("RTMS API 22: LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR");
    // 점검 안내 페이지처럼 결과코드가 없는 응답도 0건이 아니다 — 저장하지도 않는다
    stub(() => "<html><body>시스템 점검 중입니다</body></html>");
    await expect(fetchRtmsTrades(opts)).rejects.toThrow("결과코드 없음");
    stub(() => xml(0, "03", "NODATA_ERROR"));
    expect(await fetchRtmsTrades(opts)).toEqual([]);
  });

  it("rg-06: 상류가 본문 도중에 멈춰도 제한 시간 안에 오류로 끝난다 (국토부·관세청)", async () => {
    const server: Server = createServer((_q, res) => {
      res.writeHead(200, { "content-type": "application/xml" });
      res.write("<response><header>"); // 여기서 멈춘다
    }).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const real = globalThis.fetch;
    vi.stubEnv("DATA_GO_KR_API_KEY", "k");
    vi.stubGlobal("fetch", (_u: string, o: RequestInit) => real(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, o));
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(50));
    try {
      await expect(fetchRtmsTrades({ property_type: "apt", region_code: "11680", year_month: "202512" })).rejects.toThrow("응답 시간 초과");
      await expect(fetchSigunguTrade({ sido_code: "48", hs6: "190230", ym: "202512" })).rejects.toThrow();
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }, 8_000);

  it("rg-07: 관세청 — 인증키 오류·점검 페이지를 '실적 없음'으로 숨기지 않는다", async () => {
    const hs = () => fetchCustomsTrade({ hs: "854232", ym: "202511" });
    const sgg = () => fetchSigunguTrade({ sido_code: "48", hs6: "854232", ym: "202511" });
    stub(() => "<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>");
    await expect(hs()).rejects.toThrow("[customs] resultCode=30 SERVICE_KEY_IS_NOT_REGISTERED_ERROR");
    await expect(sgg()).rejects.toThrow("[sigungu] resultCode=30 SERVICE_KEY_IS_NOT_REGISTERED_ERROR");
    stub(() => "<html><body>시스템 점검 중입니다</body></html>");
    await expect(hs()).rejects.toThrow("결과코드 없음");
    await expect(sgg()).rejects.toThrow("결과코드 없음");
    stub(() => "<r><returnReasonCode>22</returnReasonCode></r>");
    await expect(hs()).rejects.toBeInstanceOf(CustomsLimitError);
    stub(() => xml(0, "00"));
    expect(await hs()).toEqual([]); // 오류가 저장되지 않아 바로 다시 조회된다
    expect(await sgg()).toEqual([]);
  });

  it("rg-08: 옛 코드와 새 코드를 함께 넣어도 같은 지역을 두 번 세지 않는다", async () => {
    stub(() => xml(3));
    const r = (await executeGetRealEstatePrice({ region_codes: ["29110", "12210", "11680"], year_month: "202510", property_type: "apt" })) as {
      data: { meta: { total_data_count: number }; warnings: string[] };
    };
    expect(asked()).toEqual(["12210", "11680"]);
    expect(r.data.meta.total_data_count).toBe(6);
    expect(r.data.warnings.join()).toContain("12210이(가) 중복");
  });

  it("rg-09: 일괄 조회가 시한을 넘기면 받은 지역만 돌려주고, 못 받은 지역을 '거래 없음'과 구분한다", async () => {
    vi.stubEnv("DATA_GO_KR_API_KEY", "k");
    vi.stubGlobal("fetch", async () => {
      await new Promise((r) => setTimeout(r, 30));
      return new Response(xml(2));
    });
    const r = (await executeGetRealEstatePrice({ region_codes: ["11680", "11650", "11710"], year_month: "202509", property_type: "apt" }, 10)) as {
      data: { meta: Record<string, unknown>; regions: unknown[]; warnings: string[] };
    };
    expect(r.data.regions).toHaveLength(1);
    expect(r.data.meta).toMatchObject({ regions_not_queried: ["11650", "11710"], total_data_count: 2 });
    expect(r.data.warnings.join()).toMatch(/11650, 11710은\(는\) 조회하지 못했습니다 \(거래 없음이 아님\)/);
  });

  it("rg-10: 단지 추이 — 첫 쪽만 받고 시한이 지난 달은 일부만 집계하지 않고 미수집으로 알린다", async () => {
    vi.stubEnv("DATA_GO_KR_API_KEY", "k");
    vi.stubGlobal("fetch", async (u: string) => {
      const big = new URL(u).searchParams.get("DEAL_YMD") === "202508";
      if (big) await new Promise((r) => setTimeout(r, 700));
      return new Response(big ? xml(1000, "000", "OK", 1500) : xml(2));
    });
    const input = { region_code: "41597", apt_name: "시험", start_period: "202507", end_period: "202508", property_type: "apt" } as const;
    const text = JSON.stringify(await executeTrackApartmentTrend(input, 600));
    expect(text).toMatch(/202508~202508 \(1개월\) 미수집/);
    expect(text).toContain('"total_trades_matched":2');
  });
});
