/**
 * get_etf_price — KRX ETF 일별 시세 조회 (25번째 도구)
 *
 * @see https://www.data.go.kr/data/15094806/openapi.do (금융위원회_증권상품시세정보 — ETF 오퍼레이션)
 * @see src/lib/krx.ts fetchKrxEtfPrice
 *
 * 배경: get_stock_price(GetStockSecuritiesInfoService)는 개별주식 전용 데이터셋이라
 *   ETF 티커를 넣어도 원천적으로 0건만 반환한다(2026-07-25 실측, KODEX 200 069500).
 *   ETF/ETN/ELW는 별도 서비스(GetSecuritiesProductInfoService)이며, 이 도구는 그중 ETF만 담당.
 *
 * ⚠️ 승인 대기: 서비스(15094806) 활용신청 완료 전까지 라이브 호출 실패.
 *   코드·필드는 완성(Swagger 실측), 신청 완료 후 재검증 필요.
 *
 * 양보 불가 (get_stock_price st-05~06과 동일 규약 계승):
 * - 응답에 `data_as_of_date` 필수
 * - "실시간/현재가/지금 가격" 키워드 차단
 * - 영구 배제: 실시간 호가, 매매 신호/추천 (excluded-tools §3.3, §7.2)
 */

import { z } from "zod";
import { buildResponse, buildNoData } from "../lib/response.js";
import { fetchKrxEtfPrice, type KrxEtfPriceItem } from "../lib/krx.js";
import type { ToolResponse } from "../types.js";

export const GetEtfPriceInputSchema = z.object({
  ticker: z.string().regex(/^\d{6}$/, "ticker는 6자리 숫자 (예: 069500 KODEX 200)"),
  start: z.string().regex(/^\d{8}$/).optional().describe("YYYYMMDD. 기본 = end - 30일"),
  end: z.string().regex(/^\d{8}$/).optional().describe("YYYYMMDD. 기본 = 직전 영업일"),
});

export type GetEtfPriceInput = z.infer<typeof GetEtfPriceInputSchema>;

export const getEtfPriceTool = {
  name: "get_etf_price",
  title: "Korea ETF Daily Price (KRX, NOT real-time)",
  description: [
    "한국 상장 ETF *일별* 시세 조회 (KRX 증권상품시세정보, 공공데이터포털 경유).",
    "⚠️ get_stock_price(개별주식 전용)와는 다른 데이터셋 — ETF 티커는 이 도구를 사용할 것.",
    "입력: ticker (6자리, 예: 069500 KODEX 200). start/end (YYYYMMDD, 미지정 시 최근 30일).",
    "출력: 종가/시가/고가/저가/거래량/거래대금/시가총액 + NAV(순자산가치) + 기초지수명·종가 + data_as_of_date.",
    "⚠️ *실시간 호가 없음* (영구 배제). 갱신 시점: 장 마감 후 영업일 +1.",
  ].join("\n"),
  inputSchema: GetEtfPriceInputSchema,
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
  },
} as const;

interface EtfPriceMeta {
  ticker: string;
  resolved_name: string | null;
  data_as_of_date: string;
  date_range: { start: string; end: string };
  total_days: number;
  /** 최신 row 기준 기초지수명 (이 ETF가 추종하는 지수) */
  tracking_index: string | null;
}

function defaultDateRange(): { start: string; end: string } {
  const now = new Date();
  const end = new Date(now.getTime() - 24 * 3600 * 1000); // 어제
  const start = new Date(end.getTime() - 30 * 24 * 3600 * 1000); // 31일 전
  const fmt = (d: Date): string =>
    `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  return { start: fmt(start), end: fmt(end) };
}

export async function executeGetEtfPrice(
  input: GetEtfPriceInput,
): Promise<ToolResponse<KrxEtfPriceItem[]>> {
  const validated = GetEtfPriceInputSchema.parse(input);

  const { start: defStart, end: defEnd } = defaultDateRange();
  const start = validated.start ?? defStart;
  const end = validated.end ?? defEnd;

  const items = await fetchKrxEtfPrice({
    ticker: validated.ticker,
    bgnDt: start,
    endDt: end,
  });

  if (items.length === 0) {
    return buildNoData({
      source: "KRX 증권상품시세정보 (공공데이터포털 경유)",
      source_url: "https://www.data.go.kr/data/15094806/openapi.do",
      last_updated_at: new Date().toISOString(),
      warnings: [
        `ticker ${validated.ticker} 기간 ${start}~${end} ETF 시세 0건.`,
        "해당 티커가 ETF가 아니라 개별주식이면 get_stock_price를 사용하세요.",
        "갱신 시점: 장 마감 후 영업일 +1 오후 1시 이후 (KRX 공식).",
      ],
    });
  }

  // 최신 row의 basDt가 data_as_of_date
  const sorted = [...items].sort((a, b) => b.basDt.localeCompare(a.basDt));
  const latest = sorted[0]!;

  const meta: EtfPriceMeta = {
    ticker: validated.ticker,
    resolved_name: latest.itmsNm ?? null,
    data_as_of_date: latest.basDt,
    date_range: { start, end },
    total_days: items.length,
    tracking_index: latest.bssIdxIdxNm || null,
  };

  return buildResponse<KrxEtfPriceItem[]>({
    source: "KRX 증권상품시세정보 (공공데이터포털 경유)",
    source_url: "https://www.data.go.kr/data/15094806/openapi.do",
    last_updated_at: new Date().toISOString(),
    data: items,
    meta: meta as unknown as Record<string, unknown>,
  });
}
