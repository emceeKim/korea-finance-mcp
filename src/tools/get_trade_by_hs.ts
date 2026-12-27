/**
 * get_trade_by_hs — 관세청 품목별·국가별 수출입실적 조회 (20번째 도구)
 *
 * HS 부호 × 기간(월별)으로 수출(기본) 또는 수입 실적을 조회한다.
 * 월별로 질의(strtYymm=endYymm=해당 월)하여 ym을 질의값으로 확정 → 응답 year('총계'/'YYYY.MM') 모호성 회피.
 *
 * ★단위: amount_usd = USD, weight_kg = kg (검증됨).
 * 총계행 → country='ALL', 상세행 → country=statCd.
 *
 * @see src/lib/customs.ts (검증된 python 로직 포팅)
 * @see wiki/korea-finance-mcp/tools-spec.md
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

export const GetTradeByHsInputSchema = z.object({
  hs: z
    .string()
    .regex(/^(\d{2}|\d{4}|\d{6}|\d{10})$/, "hs는 2·4·6·10자리 숫자 (예: 8542 4자리 → 6자리 상세행 반환)")
    .describe("HS 부호 2·4·6·10자리 숫자 (예: 8542 반도체). 4자리로 조회하면 6자리 상세행을 반환"),
  start_ym: z.string().regex(/^\d{6}$/, "start_ym은 YYYYMM (예: 202501)").describe("시작 월 YYYYMM (예: 202501)"),
  end_ym: z.string().regex(/^\d{6}$/, "end_ym은 YYYYMM (예: 202505)").describe("종료 월 YYYYMM (예: 202505)"),
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/, "country는 영문 2자리 (예: US, CN). 생략 시 전체 국가+총계")
    .optional()
    .describe("(선택) 국가코드 영문 2자리 (예: US, CN). 생략 시 전체 국가와 총계"),
  imports: z.boolean().optional().default(false).describe("true: 수입 / false: 수출(기본)"),
});

export type GetTradeByHsInput = z.infer<typeof GetTradeByHsInputSchema>;

export const getTradeByHsTool = {
  name: "get_trade_by_hs",
  title: "Korea Customs Trade by HS Code (수출입실적)",
  description: [
    "관세청 품목별·국가별 수출입실적 조회 (data.go.kr, 제공기관 1220000).",
    "입력: hs (2/4/6/10자리 HS 부호 — 4자리로 질의 시 6자리 상세행 반환)",
    "      start_ym·end_ym (YYYYMM, 월별로 순회 질의)",
    "      country (영문 2자리, 생략 시 전체국가+총계행)",
    "      imports (true면 수입, 기본 false=수출)",
    "출력: [{ym:'YYYY-MM-01', hs_code, country('ALL'=총계|국가코드), amount_usd(USD), weight_kg(kg)}]",
    "단위(검증): amount_usd=달러, weight_kg=kg.",
    "⚠️ 일일 트래픽 한도(개발계정) 있음 — 탐색·소량·월간 갱신용. 5년 대량 백필은 로컬 배치 사용.",
    "데이터 출처: 관세청 (관세청_품목별 국가별 수출입실적(GW)).",
  ].join("\n"),
  inputSchema: GetTradeByHsInputSchema,
  annotations: {
    readOnlyHint: true,
    openWorldHint: true, // 외부 API — 일일 한도·네트워크 변동
  },
} as const;

export interface TradeRow {
  ym: string; // 'YYYY-MM-01'
  hs_code: string;
  country: string;
  amount_usd: number;
  weight_kg: number;
}

export async function executeGetTradeByHs(input: GetTradeByHsInput) {
  const imports = input.imports ?? false;
  const yms = monthsInclusive(input.start_ym, input.end_ym); // 형식·범위 검증 포함
  const sourceName = "관세청 품목별 국가별 수출입실적(GW)";
  const lastUpdatedAt = new Date().toISOString();

  const rows: TradeRow[] = [];
  const warnings: string[] = [];
  let limitReached = false;
  let monthsQueried = 0;

  for (const [i, ym] of yms.entries()) {
    try {
      const trades = await fetchCustomsTrade({ hs: input.hs, ym, country: input.country });
      monthsQueried++;
      const ymOut = `${ym.slice(0, 4)}-${ym.slice(4, 6)}-01`;
      for (const t of trades) {
        const amount = imports ? t.imp_dlr : t.exp_dlr;
        const weight = imports ? t.imp_wgt : t.exp_wgt;
        // 금액 0인 행은 노이즈(무거래) — 제외. 추측이 아니라 원문 0 필터.
        if (amount === 0 && weight === 0) continue;
        rows.push({
          ym: ymOut,
          hs_code: t.hs_code,
          country: t.country,
          amount_usd: amount,
          weight_kg: weight,
        });
      }
    } catch (err) {
      if (err instanceof CustomsLimitError) {
        // 요청서 규약: 한도초과는 명확히 알린다.
        // 이미 수집한 데이터가 있으면 부분 반환 + 경고, 없으면 에러 전파.
        limitReached = true;
        if (rows.length === 0) throw err;
        warnings.push(
          `⚠️ 관세청 일일 트래픽 한도 도달 — ${yms.length}개월 중 ${monthsQueried}개월만 조회됨 (${ym}부터 미조회). 내일 재시도하거나 로컬 배치로 백필하세요.`,
        );
        break;
      }
      throw err; // 그 외 에러는 전파
    }
    // 마지막 월이 아니면 rate limit 지연
    if (i < yms.length - 1) await customsRateLimitDelay();
  }

  if (rows.length === 0) {
    return buildNoData({
      source: sourceName,
      source_url: CUSTOMS_SOURCE_URL,
      last_updated_at: lastUpdatedAt,
      warnings: [`HS ${input.hs} / ${input.start_ym}~${input.end_ym} ${imports ? "수입" : "수출"} 실적 없음`],
    });
  }

  const meta = {
    hs: input.hs,
    period: `${input.start_ym}~${input.end_ym}`,
    direction: imports ? "수입(imports)" : "수출(exports)",
    country: input.country ? input.country.toUpperCase() : "전체(ALL 총계 포함)",
    months_requested: yms.length,
    months_queried: monthsQueried,
    row_count: rows.length,
    limit_reached: limitReached,
    unit_note: "amount_usd=USD(달러), weight_kg=kg. country='ALL'은 총계행, 그 외는 국가코드(statCd).",
  };

  return buildResponse({
    source: sourceName,
    source_url: CUSTOMS_SOURCE_URL,
    last_updated_at: lastUpdatedAt,
    data: { meta, rows, warnings },
  });
}
