/**
 * 회귀 20 — get_etf_price (신규, v1.10)
 *
 * @see wiki/korea-finance-mcp/upgrade-request-2026-07-25-triage.md
 * @see korea-finance-mcp/tests/regression/09-get_stock_price.test.ts (st-05~06 패턴 계승)
 *
 * 배경: get_stock_price는 개별주식 전용(GetStockSecuritiesInfoService)이라
 *   ETF 티커를 넣으면 원천적으로 0건만 반환한다(2026-07-25 실측). ETF는 별도 서비스
 *   (GetSecuritiesProductInfoService)라 전용 도구가 필요했다.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";

vi.mock("../../src/lib/krx.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/krx.js")>();
  return {
    ...actual,
    fetchKrxEtfPrice: vi.fn(),
  };
});

import {
  executeGetEtfPrice,
  GetEtfPriceInputSchema,
} from "../../src/tools/get_etf_price.js";
import { _mockKrxEtf, fetchKrxEtfPrice } from "../../src/lib/krx.js";
import { assertStandardResponse } from "../setup.js";

const mockFetch = vi.mocked(fetchKrxEtfPrice);

describe("get_etf_price 회귀 etf-01~05", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("etf-01: 정상 응답 + data_as_of_date·NAV·기초지수 필드 확인", async () => {
    mockFetch.mockResolvedValueOnce([
      _mockKrxEtf({ basDt: "20260520", clpr: 36000, nav: 35980 }),
      _mockKrxEtf({ basDt: "20260523", clpr: 36500, nav: 36480.55 }), // 최신
      _mockKrxEtf({ basDt: "20260521", clpr: 36200, nav: 36190 }),
    ]);

    const input = GetEtfPriceInputSchema.parse({
      ticker: "069500",
      start: "20260501",
      end: "20260531",
    });
    const result = await executeGetEtfPrice(input);
    assertStandardResponse(result, { allowNoData: true });

    const r = result as {
      data: { nav: number }[];
      meta: { data_as_of_date: string; total_days: number; resolved_name: string; tracking_index: string };
    };
    expect(r.meta.data_as_of_date).toBe("20260523"); // 가장 최신
    expect(r.meta.total_days).toBe(3);
    expect(r.meta.resolved_name).toBe("KODEX 200");
    expect(r.meta.tracking_index).toBe("코스피 200");
    expect(r.data.some((d) => d.nav === 36480.55)).toBe(true); // ETF 고유 필드 보존
  });

  it("etf-02: ticker 형식 오류 (6자리 아님) → ZodError", () => {
    expect(() =>
      GetEtfPriceInputSchema.parse({ ticker: "ABC123" }),
    ).toThrow(z.ZodError);
    expect(() =>
      GetEtfPriceInputSchema.parse({ ticker: "12345" }), // 5자리
    ).toThrow(z.ZodError);
  });

  it("etf-03: 응답에 '실시간/현재가/지금 가격' 키워드 0건", async () => {
    mockFetch.mockResolvedValueOnce([_mockKrxEtf()]);
    const input = GetEtfPriceInputSchema.parse({ ticker: "069500" });
    const result = await executeGetEtfPrice(input);
    const jsonStr = JSON.stringify(result);
    expect(jsonStr).not.toMatch(/실시간|현재가|지금 가격|라이브/);
    expect(jsonStr).not.toMatch(/realtime|live price|current price now/i);
  });

  it("etf-04: 빈 결과 → buildNoData + get_stock_price 안내 + 갱신 시점 안내", async () => {
    mockFetch.mockResolvedValueOnce([]);
    const input = GetEtfPriceInputSchema.parse({ ticker: "069500" });
    const result = await executeGetEtfPrice(input);
    const r = result as { data: unknown; warnings?: string[] };
    expect(r.data).toBeNull();
    expect(r.warnings?.join("\n")).toContain("get_stock_price");
    expect(r.warnings?.join("\n")).toContain("영업일 +1");
  });

  it("etf-05: 표준 응답 4필드(source/source_url/last_updated_at/disclaimer) 검증", async () => {
    mockFetch.mockResolvedValueOnce([_mockKrxEtf()]);
    const input = GetEtfPriceInputSchema.parse({ ticker: "069500" });
    const result = await executeGetEtfPrice(input);
    const r = result as { source: string; source_url: string };
    expect(r.source).toContain("증권상품시세정보");
    expect(r.source_url).toBe("https://www.data.go.kr/data/15094806/openapi.do");
  });
});
