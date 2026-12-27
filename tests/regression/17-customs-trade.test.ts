/**
 * 회귀 17 — 관세청 수출입실적 2 도구 (get_trade_by_hs · get_trade_unit_price)
 *
 * 양보 불가:
 *  - ym은 질의 월로 확정 ('YYYY-MM-01'), 응답 year 모호성 미의존
 *  - 단위: amount_usd=USD, weight_kg=kg / 단가=expDlr÷expWgt
 *  - 총계행 → country='ALL' / 상세행 → statCd
 *  - 일일 한도(CustomsLimitError): 부분데이터 있으면 경고 후 반환, 없으면 throw
 *  - ★단일 인코딩(이중 인코딩 WAF 차단 회피) — buildCustomsUrl 검증
 *  - 표준 응답 4필드 + 환각 금지어 0건
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";

vi.mock("../../src/lib/customs.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/customs.js")>();
  return {
    ...actual,
    fetchCustomsTrade: vi.fn(),
    customsRateLimitDelay: vi.fn().mockResolvedValue(undefined), // 테스트 0ms
  };
});

import {
  executeGetTradeByHs,
  GetTradeByHsInputSchema,
} from "../../src/tools/get_trade_by_hs.js";
import {
  executeGetTradeUnitPrice,
  GetTradeUnitPriceInputSchema,
} from "../../src/tools/get_trade_unit_price.js";
import {
  fetchCustomsTrade,
  buildCustomsUrl,
  monthsInclusive,
  CustomsLimitError,
  _mockCustomsRow,
} from "../../src/lib/customs.js";
import { assertStandardResponse } from "../setup.js";

const mockFetch = vi.mocked(fetchCustomsTrade);

describe("get_trade_by_hs 회귀 cu-01~05", () => {
  beforeEach(() => mockFetch.mockReset());

  it("cu-01: 정상 — ym 질의값 확정 + 수출 기본 + ALL/statCd 매핑 + USD/kg", async () => {
    mockFetch.mockResolvedValue([
      _mockCustomsRow({ country: "US", exp_dlr: 5_000_000, exp_wgt: 250, is_total: false }),
      _mockCustomsRow({ hs_code: "8542", country: "ALL", exp_dlr: 11_500_000_000, exp_wgt: 500_000, is_total: true }),
    ]);
    const input = GetTradeByHsInputSchema.parse({ hs: "8542", start_ym: "202505", end_ym: "202505" });
    const result = await executeGetTradeByHs(input);
    assertStandardResponse(result, { allowNoData: true });

    const data = (result as { data: { rows: Array<{ ym: string; country: string; amount_usd: number; weight_kg: number }>; meta: { direction: string } } }).data;
    expect(data.rows).toHaveLength(2);
    expect(data.rows.every((r) => r.ym === "2025-05-01")).toBe(true); // 질의 월로 확정
    expect(data.rows.find((r) => r.country === "ALL")?.amount_usd).toBe(11_500_000_000); // 총계=USD
    expect(data.rows.find((r) => r.country === "US")?.weight_kg).toBe(250); // kg
    expect(data.meta.direction).toContain("수출");
  });

  it("cu-02: imports=true → impDlr/impWgt 사용", async () => {
    mockFetch.mockResolvedValue([
      _mockCustomsRow({ country: "CN", exp_dlr: 9_999, exp_wgt: 9, imp_dlr: 777, imp_wgt: 3, is_total: false }),
    ]);
    const input = GetTradeByHsInputSchema.parse({ hs: "8542", start_ym: "202505", end_ym: "202505", imports: true });
    const result = await executeGetTradeByHs(input);
    const row = (result as { data: { rows: Array<{ amount_usd: number; weight_kg: number }> } }).data.rows[0];
    expect(row.amount_usd).toBe(777); // 수입금액
    expect(row.weight_kg).toBe(3); // 수입중량
  });

  it("cu-03: 월별 순회 — 3개월이면 fetch 3회 + 각 월 ym 확정", async () => {
    mockFetch.mockImplementation(async ({ ym }) => [
      _mockCustomsRow({ country: "ALL", exp_dlr: Number(ym), exp_wgt: 1, is_total: true }),
    ]);
    const input = GetTradeByHsInputSchema.parse({ hs: "8542", start_ym: "202501", end_ym: "202503" });
    const result = await executeGetTradeByHs(input);
    expect(mockFetch).toHaveBeenCalledTimes(3);
    const rows = (result as { data: { rows: Array<{ ym: string }> } }).data.rows;
    expect(rows.map((r) => r.ym)).toEqual(["2025-01-01", "2025-02-01", "2025-03-01"]);
  });

  it("cu-04a: 일일 한도 — 부분 데이터 있으면 경고 후 반환", async () => {
    mockFetch
      .mockResolvedValueOnce([_mockCustomsRow({ country: "ALL", exp_dlr: 100, exp_wgt: 1, is_total: true })])
      .mockRejectedValueOnce(new CustomsLimitError());
    const input = GetTradeByHsInputSchema.parse({ hs: "8542", start_ym: "202501", end_ym: "202503" });
    const result = await executeGetTradeByHs(input);
    const r = result as { data: { rows: unknown[]; meta: { limit_reached: boolean; months_queried: number } } };
    expect(r.data.rows.length).toBeGreaterThan(0);
    expect(r.data.meta.limit_reached).toBe(true);
    expect(r.data.meta.months_queried).toBe(1);
  });

  it("cu-04b: 일일 한도 — 데이터 0건이면 throw (명확한 에러)", async () => {
    mockFetch.mockRejectedValueOnce(new CustomsLimitError());
    const input = GetTradeByHsInputSchema.parse({ hs: "8542", start_ym: "202501", end_ym: "202501" });
    await expect(executeGetTradeByHs(input)).rejects.toBeInstanceOf(CustomsLimitError);
  });

  it("cu-05a: hs 형식 오류(3자리) → ZodError", () => {
    expect(() => GetTradeByHsInputSchema.parse({ hs: "854", start_ym: "202505", end_ym: "202505" })).toThrow(z.ZodError);
  });

  it("cu-05b: 빈 결과 → buildNoData", async () => {
    mockFetch.mockResolvedValue([]);
    const input = GetTradeByHsInputSchema.parse({ hs: "8542", start_ym: "202505", end_ym: "202505" });
    const result = await executeGetTradeByHs(input);
    expect((result as { data: unknown }).data).toBeNull();
  });
});

describe("get_trade_unit_price 회귀 cu-06~08", () => {
  beforeEach(() => mockFetch.mockReset());

  it("cu-06: 단가 = 총계행 expDlr ÷ expWgt", async () => {
    mockFetch.mockResolvedValue([
      _mockCustomsRow({ country: "US", exp_dlr: 1, exp_wgt: 1, is_total: false }), // 상세행 무시
      _mockCustomsRow({ hs_code: "8542", country: "ALL", exp_dlr: 11_500_000_000, exp_wgt: 500_000, is_total: true }),
    ]);
    const input = GetTradeUnitPriceInputSchema.parse({ hs: "8542", start_ym: "202505", end_ym: "202505" });
    const result = await executeGetTradeUnitPrice(input);
    assertStandardResponse(result, { allowNoData: true });
    const pt = (result as { data: { points: Array<{ ym: string; unit_price_usd_per_kg: number }> } }).data.points[0];
    expect(pt.ym).toBe("2025-05-01");
    expect(pt.unit_price_usd_per_kg).toBe(23000); // 11.5B / 500k = 23,000 USD/kg
  });

  it("cu-07: 수출중량 0 → ÷0 회피(생략) + 경고", async () => {
    mockFetch.mockResolvedValue([
      _mockCustomsRow({ country: "ALL", exp_dlr: 100, exp_wgt: 0, is_total: true }),
    ]);
    const input = GetTradeUnitPriceInputSchema.parse({ hs: "8542", start_ym: "202505", end_ym: "202505" });
    const result = await executeGetTradeUnitPrice(input);
    expect((result as { data: unknown }).data).toBeNull(); // 계산 가능 포인트 0
  });

  it("cu-08: 총계행 없으면 생략(추측 금지)", async () => {
    mockFetch.mockResolvedValue([
      _mockCustomsRow({ country: "US", exp_dlr: 100, exp_wgt: 2, is_total: false }),
    ]);
    const input = GetTradeUnitPriceInputSchema.parse({ hs: "8542", start_ym: "202505", end_ym: "202505" });
    const result = await executeGetTradeUnitPrice(input);
    expect((result as { data: unknown }).data).toBeNull();
  });

  it("cu-12: imports=true → 수입단가 = 총계행 impDlr ÷ impWgt (스프레드 입력 레그)", async () => {
    mockFetch.mockResolvedValue([
      _mockCustomsRow({ country: "US", imp_dlr: 1, imp_wgt: 1, is_total: false }), // 상세행 무시
      _mockCustomsRow({ hs_code: "1001", country: "ALL", imp_dlr: 4_620_000, imp_wgt: 10_000, exp_dlr: 0, exp_wgt: 0, is_total: true }),
    ]);
    const input = GetTradeUnitPriceInputSchema.parse({ hs: "1001", start_ym: "202505", end_ym: "202505", imports: true });
    const result = await executeGetTradeUnitPrice(input);
    assertStandardResponse(result, { allowNoData: true });
    const data = (result as { data: { points: Array<{ unit_price_usd_per_kg: number }>; meta: { direction: string; basis: string } } }).data;
    expect(data.points[0].unit_price_usd_per_kg).toBe(462); // 4.62M / 10k = 462 USD/kg
    expect(data.meta.direction).toContain("수입");
    expect(data.meta.basis).toContain("수입단가");
  });

  it("cu-13: imports=true인데 수입중량 0 → ÷0 회피(생략)", async () => {
    mockFetch.mockResolvedValue([
      _mockCustomsRow({ country: "ALL", imp_dlr: 100, imp_wgt: 0, is_total: true }),
    ]);
    const input = GetTradeUnitPriceInputSchema.parse({ hs: "1001", start_ym: "202505", end_ym: "202505", imports: true });
    const result = await executeGetTradeUnitPrice(input);
    expect((result as { data: unknown }).data).toBeNull();
  });
});

describe("customs lib 유닛 cu-09~11", () => {
  it("cu-09: ★단일 인코딩 — Decoding 키 '+/=' 는 1회만 인코딩(이중 인코딩 X)", () => {
    const url = buildCustomsUrl("ab+c/d=eF", { hs: "8542", ym: "202505", country: "us" });
    expect(url).toContain("serviceKey=ab%2Bc%2Fd%3DeF"); // %2B %2F %3D (단일)
    expect(url).not.toContain("%252B"); // %25.. = 이중 인코딩 → 절대 금지
    expect(url).toContain("cntyCd=US"); // 대문자화
    expect(url).toContain("strtYymm=202505");
    expect(url).toContain("endYymm=202505");
  });

  it("cu-10: monthsInclusive 연말 넘김", () => {
    expect(monthsInclusive("202411", "202502")).toEqual(["202411", "202412", "202501", "202502"]);
  });

  it("cu-11: monthsInclusive start>end → throw", () => {
    expect(() => monthsInclusive("202505", "202501")).toThrow();
  });
});
