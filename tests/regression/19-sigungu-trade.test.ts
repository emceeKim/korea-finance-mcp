/**
 * 회귀 19 — 관세청 시군구별 품목별 수출입 (get_trade_by_sigungu, 요청 #1)
 *
 * 양보 불가:
 *  - ym 질의값 확정('YYYY-MM-01')
 *  - HS 10자리 → 앞 6자리 롤업 + 경고 (이 API는 6단위만)
 *  - sido 이름/코드 해석 (경남 ↔ 48)
 *  - sigungu 필터(sggNm 부분일치)
 *  - direction export/import 매핑
 *  - 금액 단위 = 천USD (raw 값 그대로)
 *  - 표준 응답 4필드 + 환각 금지어 0건
 *  - kill-switch 재현: 밀양=32,451천USD
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";

vi.mock("../../src/lib/customs.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/customs.js")>();
  return {
    ...actual,
    fetchSigunguTrade: vi.fn(),
    customsRateLimitDelay: vi.fn().mockResolvedValue(undefined),
  };
});

import {
  executeGetTradeBySigungu,
  GetTradeBySigunguInputSchema,
} from "../../src/tools/get_trade_by_sigungu.js";
import {
  fetchSigunguTrade,
  resolveSidoCode,
  _mockSigunguRow,
  CustomsLimitError,
} from "../../src/lib/customs.js";
import { assertStandardResponse } from "../setup.js";

const mFetch = vi.mocked(fetchSigunguTrade);

describe("get_trade_by_sigungu 회귀 sg-01~07", () => {
  beforeEach(() => mFetch.mockReset());

  it("sg-01: 정상 — 경남 190230 밀양 + ym 확정 + 천USD (kill-switch 재현)", async () => {
    mFetch.mockResolvedValue([
      _mockSigunguRow({ sgg_nm: "경상남도 밀양시", exp_usd_thousand: 32451, exp_cnt: 439 }),
      _mockSigunguRow({ sgg_nm: "경상남도 김해시", exp_usd_thousand: 5, exp_cnt: 1 }),
    ]);
    const input = GetTradeBySigunguInputSchema.parse({
      sido: "경남", hs: "190230", start_ym: "202505", end_ym: "202505",
    });
    const result = await executeGetTradeBySigungu(input);
    assertStandardResponse(result, { allowNoData: true });
    const data = (result as { data: { rows: Array<{ ym: string; sigungu: string; amount_thousand_usd: number; sido: string }>; meta: { sido: string } } }).data;
    expect(data.rows).toHaveLength(2);
    expect(data.rows.every((r) => r.ym === "2025-05-01")).toBe(true);
    expect(data.rows.find((r) => r.sigungu.includes("밀양"))?.amount_thousand_usd).toBe(32451);
    expect(data.meta.sido).toContain("48");
  });

  it("sg-02: sigungu 필터 → 밀양만", async () => {
    mFetch.mockResolvedValue([
      _mockSigunguRow({ sgg_nm: "경상남도 밀양시", exp_usd_thousand: 32451 }),
      _mockSigunguRow({ sgg_nm: "경상남도 김해시", exp_usd_thousand: 5 }),
      _mockSigunguRow({ sgg_nm: "경상남도 창원시", exp_usd_thousand: 3 }),
    ]);
    const input = GetTradeBySigunguInputSchema.parse({
      sido: "48", hs: "190230", start_ym: "202505", end_ym: "202505", sigungu: "밀양",
    });
    const result = await executeGetTradeBySigungu(input);
    const rows = (result as { data: { rows: Array<{ sigungu: string }> } }).data.rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].sigungu).toContain("밀양");
  });

  it("sg-03: HS 10자리 → 6자리 롤업 호출 + 경고", async () => {
    mFetch.mockResolvedValue([_mockSigunguRow({ exp_usd_thousand: 100 })]);
    const input = GetTradeBySigunguInputSchema.parse({
      sido: "경남", hs: "1902301010", start_ym: "202505", end_ym: "202505",
    });
    const result = await executeGetTradeBySigungu(input);
    // fetch에 hs6="190230"로 전달됐는지
    expect(mFetch).toHaveBeenCalledWith(expect.objectContaining({ hs6: "190230" }));
    const warns = (result as { data: { warnings: string[] } }).data.warnings.join("\n");
    expect(warns).toMatch(/6단위/);
  });

  it("sg-04: direction=import → 수입 매핑", async () => {
    mFetch.mockResolvedValue([
      _mockSigunguRow({ sgg_nm: "경상남도 밀양시", exp_usd_thousand: 32451, imp_usd_thousand: 777, imp_cnt: 9 }),
    ]);
    const input = GetTradeBySigunguInputSchema.parse({
      sido: "경남", hs: "190230", start_ym: "202505", end_ym: "202505", direction: "import",
    });
    const result = await executeGetTradeBySigungu(input);
    const row = (result as { data: { rows: Array<{ amount_thousand_usd: number; count: number }> } }).data.rows[0];
    expect(row.amount_thousand_usd).toBe(777);
    expect(row.count).toBe(9);
  });

  it("sg-05: 월 순회 — 3개월 fetch 3회 + 각 월 확정", async () => {
    mFetch.mockImplementation(async ({ ym }) => [
      _mockSigunguRow({ sgg_nm: "경상남도 밀양시", exp_usd_thousand: Number(ym) }),
    ]);
    const input = GetTradeBySigunguInputSchema.parse({
      sido: "48", hs: "190230", start_ym: "202501", end_ym: "202503",
    });
    const result = await executeGetTradeBySigungu(input);
    expect(mFetch).toHaveBeenCalledTimes(3);
    const rows = (result as { data: { rows: Array<{ ym: string }> } }).data.rows;
    expect(rows.map((r) => r.ym)).toEqual(["2025-01-01", "2025-02-01", "2025-03-01"]);
  });

  it("sg-06a: hs 형식 오류(4자리) → ZodError", () => {
    expect(() => GetTradeBySigunguInputSchema.parse({
      sido: "48", hs: "1902", start_ym: "202505", end_ym: "202505",
    })).toThrow(z.ZodError);
  });

  it("sg-06b: 알 수 없는 시도 → 실행 시 에러", async () => {
    const input = GetTradeBySigunguInputSchema.parse({
      sido: "ZZ", hs: "190230", start_ym: "202505", end_ym: "202505",
    });
    await expect(executeGetTradeBySigungu(input)).rejects.toThrow();
  });

  it("sg-07: 빈 결과 → buildNoData", async () => {
    mFetch.mockResolvedValue([]);
    const input = GetTradeBySigunguInputSchema.parse({
      sido: "48", hs: "190230", start_ym: "202505", end_ym: "202505",
    });
    const result = await executeGetTradeBySigungu(input);
    expect((result as { data: unknown }).data).toBeNull();
  });
});

describe("resolveSidoCode 유닛 rs-01~02", () => {
  it("rs-01: 이름·코드 양방향", () => {
    expect(resolveSidoCode("경남")).toBe("48");
    expect(resolveSidoCode("48")).toBe("48");
    expect(resolveSidoCode("경상남도")).toBe("48");
    expect(resolveSidoCode("서울")).toBe("11");
  });
  it("rs-03: 폐지된 시도코드(강원 42·전북 45)를 현재 코드로 — 관세청이 오류를 주던 문제", () => {
    for (const s of ["강원", "강원도", "강원특별자치도", "42", "51"]) expect(resolveSidoCode(s), s).toBe("51");
    for (const s of ["전북", "전라북도", "전북특별자치도", "45", "52"]) expect(resolveSidoCode(s), s).toBe("52");
    expect(resolveSidoCode("전남광주통합특별시")).toBe("12");
    expect(resolveSidoCode("전라남도")).toBe("46");
    expect(resolveSidoCode("광주광역시")).toBe("29");
  });
  it("rs-04: 광주·전남은 2026-07부터 통합 코드 12로 조회하고 옛 구역만 남긴다 (조용히 0건이던 문제)", async () => {
    mFetch.mockReset();
    mFetch.mockImplementation(async ({ sido_code }) =>
      sido_code === "12"
        ? [_mockSigunguRow({ sgg_nm: "전남광주통합특별시 광산구" }), _mockSigunguRow({ sgg_nm: "전남광주통합특별시 여수시" }), _mockSigunguRow({ sgg_nm: "전남광주통합특별시 무안군" })]
        : [_mockSigunguRow({ sgg_nm: sido_code === "29" ? "광주광역시 광산구" : "전라남도 여수시" })],
    );
    const run = async (sido: string) => {
      const input = GetTradeBySigunguInputSchema.parse({ sido, hs: "854232", start_ym: "202606", end_ym: "202607" });
      const r = (await executeGetTradeBySigungu(input)) as { data: { rows: Array<{ ym: string; sigungu: string }>; warnings: string[] } };
      return { rows: r.data.rows.map((x) => `${x.ym.slice(0, 7)} ${x.sigungu}`), warnings: r.data.warnings.join() };
    };
    const gwangju = await run("광주");
    expect(mFetch.mock.calls.map(([o]) => [o.sido_code, o.ym])).toEqual([["29", "202606"], ["12", "202607"]]);
    expect(gwangju.rows).toEqual(["2026-06 광주광역시 광산구", "2026-07 전남광주통합특별시 광산구"]);
    expect(gwangju.warnings).toContain("전남광주통합특별시로 집계");
    expect((await run("전남")).rows).toEqual([
      "2026-06 전라남도 여수시", "2026-07 전남광주통합특별시 여수시", "2026-07 전남광주통합특별시 무안군",
    ]);
    // 시도 이름("전남광주…")에 든 글자는 시군구 필터에 걸리지 않는다
    const filtered = async (sigungu: string) => {
      const input = GetTradeBySigunguInputSchema.parse({ sido: "12", hs: "854232", start_ym: "202608", end_ym: "202608", sigungu });
      const r = (await executeGetTradeBySigungu(input)) as { data: { rows: Array<{ sigungu: string }> } | null };
      return r.data?.rows.map((x) => x.sigungu) ?? [];
    };
    expect(await filtered("광주")).toEqual([]);
    expect(await filtered("여수")).toEqual(["전남광주통합특별시 여수시"]);
    expect(await filtered("전남광주통합특별시 여수")).toEqual(["전남광주통합특별시 여수시"]);
    await expect(run("12")).rejects.toThrow(/202606은\(는\) 광주 또는 전남으로 나누어/);
  });
  it("rs-02: 인식 불가 → throw", () => {
    expect(() => resolveSidoCode("ZZ")).toThrow();
    expect(() => resolveSidoCode("99")).toThrow();
  });
});

// ============================================================
// v1.9 배치 (sg-08~11) — hs_codes[] 품목 배치
//   근거: 텔레메트리 30일 582콜(2위), 7/19 하루 477콜 = HS 순회 버스트
// ============================================================
describe("get_trade_by_sigungu 배치 sg-08~11", () => {
  beforeEach(() => mFetch.mockReset());

  it("sg-08: hs_codes 2개 × 2개월 → 호출 4회 + per_hs 메타 분리", async () => {
    mFetch.mockResolvedValue([_mockSigunguRow({ sgg_nm: "경상남도 밀양시", exp_usd_thousand: 100, exp_cnt: 1 })]);
    const input = GetTradeBySigunguInputSchema.parse({
      sido: "경남",
      hs_codes: ["190230", "854232"],
      start_ym: "202505",
      end_ym: "202506",
    });
    const result = await executeGetTradeBySigungu(input);
    assertStandardResponse(result, { allowNoData: true });

    expect(mFetch).toHaveBeenCalledTimes(4); // 2 HS × 2개월
    const meta = (result as {
      data: { meta: { mode: string; hs_requested: number; hs_completed: number; per_hs: Array<{ hs_queried: string; months_queried: number }> } };
    }).data.meta;
    expect(meta.mode).toBe("batch");
    expect(meta.hs_requested).toBe(2);
    expect(meta.hs_completed).toBe(2);
    expect(meta.per_hs.map((p) => p.hs_queried)).toEqual(["190230", "854232"]);
    expect(meta.per_hs[0].months_queried).toBe(2);
  });

  it("sg-09: 배치 중 일일 한도 → 전체 중단 + 부분 반환 + 미조회 HS 명시", async () => {
    mFetch
      .mockResolvedValueOnce([_mockSigunguRow({ exp_usd_thousand: 10, exp_cnt: 1 })])
      .mockRejectedValueOnce(new CustomsLimitError());

    const input = GetTradeBySigunguInputSchema.parse({
      sido: "경남",
      hs_codes: ["190230", "854232", "271012"],
      start_ym: "202505",
      end_ym: "202506",
    });
    const result = await executeGetTradeBySigungu(input);
    const data = (result as { data: { meta: { limit_reached: boolean }; rows: unknown[]; warnings: string[] } }).data;
    expect(data.meta.limit_reached).toBe(true);
    expect(data.rows.length).toBeGreaterThan(0); // 부분 반환 (전체 실패 아님)
    // 계정 단위 한도 → 남은 HS는 시도조차 하지 않는다
    expect(mFetch).toHaveBeenCalledTimes(2);
    expect(data.warnings.some((w) => w.includes("854232") && w.includes("미조회"))).toBe(true);
  });

  it("sg-10: 총 호출수 상한(60) 초과 → 즉시 거부", async () => {
    const input = GetTradeBySigunguInputSchema.parse({
      sido: "경남",
      hs_codes: ["190230", "854232", "271012", "390730", "281520"], // 5 HS
      start_ym: "202401",
      end_ym: "202506", // 18개월 → 5×18=90 > 60
    });
    await expect(executeGetTradeBySigungu(input)).rejects.toThrow(/요청 규모 초과/);
    expect(mFetch).not.toHaveBeenCalled(); // 한 번도 때리지 않고 사전 차단
  });

  it("sg-11: hs와 hs_codes 상호배타 / 둘 다 없으면 에러", async () => {
    const both = GetTradeBySigunguInputSchema.parse({
      sido: "경남", hs: "190230", hs_codes: ["190230", "854232"],
      start_ym: "202505", end_ym: "202505",
    });
    await expect(executeGetTradeBySigungu(both)).rejects.toThrow(/동시에 사용할 수 없습니다/);

    const neither = GetTradeBySigunguInputSchema.parse({
      sido: "경남", start_ym: "202505", end_ym: "202505",
    });
    await expect(executeGetTradeBySigungu(neither)).rejects.toThrow(/중 하나는 필수/);
  });
});
