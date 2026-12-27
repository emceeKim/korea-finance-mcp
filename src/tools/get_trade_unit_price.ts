/**
 * get_trade_unit_price — 관세청 수출/수입 단가 시계열 (21번째 도구)
 *
 * HS × 기간(월별)의 **단가(USD/kg)** 시계열.
 *   - 기본(수출):  unit = expDlr / expWgt
 *   - imports=true: unit = impDlr / impWgt  (원재료 수입단가 — 스프레드 입력 레그)
 * ※ MC AI Labs 핵심 신호가 '반도체 수출단가'라 이 도구가 특히 중요.
 *   수출 스프레드(마진)는 여기에 입력(수입)단가를 대칭으로 얹어 계산한다.
 *
 * 단가는 국가별이 아닌 *총계행*(country='ALL', year='총계')의 총 금액/총 중량으로 계산한다
 * (= 전체 국가 평균 단가). cntyCd를 생략해 총계행을 확보한다.
 * 중량=0인 월은 나눗셈 불가 → 건너뛰고 경고 (추측·보간 금지).
 *
 * @see src/lib/customs.ts
 * @see src/tools/get_trade_by_hs.ts
 */

import { z } from "zod";
import { buildResponse, buildNoData } from "../lib/response.js";
import {
  fetchCustomsTrade,
  monthsInclusive,
  customsRateLimitDelay,
  CustomsLimitError,
  CUSTOMS_SOURCE_URL,
} from "../lib/customs.js";

export const GetTradeUnitPriceInputSchema = z.object({
  hs: z
    .string()
    .regex(/^(\d{2}|\d{4}|\d{6}|\d{10})$/, "hs는 2·4·6·10자리 숫자 (예: 8542)")
    .describe("HS 부호 2·4·6·10자리 숫자 (예: 8542 반도체)"),
  start_ym: z.string().regex(/^\d{6}$/, "start_ym은 YYYYMM (예: 202501)").describe("시작 월 YYYYMM (예: 202501)"),
  end_ym: z.string().regex(/^\d{6}$/, "end_ym은 YYYYMM (예: 202505)").describe("종료 월 YYYYMM (예: 202505)"),
  imports: z.boolean().optional().default(false).describe("false: 수출단가(기본) / true: 수입단가"),
});

export type GetTradeUnitPriceInput = z.infer<typeof GetTradeUnitPriceInputSchema>;

export const getTradeUnitPriceTool = {
  name: "get_trade_unit_price",
  title: "Korea Trade Unit Price by HS (수출/수입 단가 USD/kg)",
  description: [
    "관세청 단가(USD/kg) 시계열 = 금액(USD) ÷ 중량(kg).",
    "입력: hs (2/4/6/10자리 HS 부호), start_ym·end_ym (YYYYMM), imports (true면 수입단가, 기본 false=수출단가).",
    "출력: [{ym:'YYYY-MM-01', unit_price_usd_per_kg}] — 전체 국가 총계행 기준(평균 단가).",
    "중량=0인 월은 계산 불가로 제외(경고). ⚠️ 반도체 수출단가·원재료 수입단가(스프레드 입력 레그) 추세 탐색용.",
    "⚠️ 일일 트래픽 한도(개발계정) 있음 — 소량·월간 갱신용.",
    "데이터 출처: 관세청 (관세청_품목별 국가별 수출입실적(GW)).",
  ].join("\n"),
  inputSchema: GetTradeUnitPriceInputSchema,
  annotations: {
    readOnlyHint: true,
    openWorldHint: true,
  },
} as const;

export interface UnitPricePoint {
  ym: string; // 'YYYY-MM-01'
  unit_price_usd_per_kg: number;
}

export async function executeGetTradeUnitPrice(input: GetTradeUnitPriceInput) {
  const imports = input.imports ?? false;
  const yms = monthsInclusive(input.start_ym, input.end_ym);
  const sourceName = "관세청 품목별 국가별 수출입실적(GW)";
  const lastUpdatedAt = new Date().toISOString();
  const dirLabel = imports ? "수입" : "수출";

  const points: UnitPricePoint[] = [];
  const warnings: string[] = [];
  let limitReached = false;
  let monthsQueried = 0;

  for (const [i, ym] of yms.entries()) {
    try {
      // country 생략 → 총계행(ALL) 확보
      const trades = await fetchCustomsTrade({ hs: input.hs, ym });
      monthsQueried++;
      const total = trades.find((t) => t.is_total);
      const ymOut = `${ym.slice(0, 4)}-${ym.slice(4, 6)}-01`;

      if (!total) {
        warnings.push(`${ymOut}: 총계행 없음 — 단가 계산 생략(추측 금지)`);
        continue;
      }
      const numer = imports ? total.imp_dlr : total.exp_dlr;
      const denom = imports ? total.imp_wgt : total.exp_wgt;
      if (denom === 0) {
        warnings.push(`${ymOut}: ${dirLabel}중량 0 — 단가(÷0) 계산 불가로 생략`);
        continue;
      }
      // 소수 6자리 반올림 (부동소수 노이즈 제거, 원값 왜곡 방지)
      const unit = Math.round((numer / denom) * 1e6) / 1e6;
      points.push({ ym: ymOut, unit_price_usd_per_kg: unit });
    } catch (err) {
      if (err instanceof CustomsLimitError) {
        limitReached = true;
        if (points.length === 0) throw err;
        warnings.push(
          `⚠️ 관세청 일일 트래픽 한도 도달 — ${yms.length}개월 중 ${monthsQueried}개월만 조회됨 (${ym}부터 미조회).`,
        );
        break;
      }
      throw err;
    }
    if (i < yms.length - 1) await customsRateLimitDelay();
  }

  if (points.length === 0) {
    return buildNoData({
      source: sourceName,
      source_url: CUSTOMS_SOURCE_URL,
      last_updated_at: lastUpdatedAt,
      warnings: [`HS ${input.hs} / ${input.start_ym}~${input.end_ym} ${dirLabel}단가 계산 가능 데이터 없음`],
    });
  }

  const meta = {
    hs: input.hs,
    period: `${input.start_ym}~${input.end_ym}`,
    direction: imports ? "수입(imports)" : "수출(exports)",
    basis: `총계행(ALL) ${dirLabel}금액 ÷ ${dirLabel}중량 = 전체 국가 평균 ${dirLabel}단가`,
    unit: "USD/kg",
    months_requested: yms.length,
    months_queried: monthsQueried,
    point_count: points.length,
    limit_reached: limitReached,
  };

  return buildResponse({
    source: sourceName,
    source_url: CUSTOMS_SOURCE_URL,
    last_updated_at: lastUpdatedAt,
    data: { meta, points, warnings },
  });
}
