/**
 * get_trade_by_sigungu — 관세청 시군구별 품목별 수출입실적 (요청 #1, 24번째 도구)
 *
 * 시도(sido) 지정 → 그 안 시군구별 분해를 월별로 순회 반환.
 * ★ 수출 지역 귀속 = 제조장소 우편번호 → 밀양공장 생산분이 밀양시로 잡힘(kill-switch 검증됨:
 *   경남 190230 2025.05 밀양=32,451천USD, 마스킹 없음·경남 1위).
 *
 * ⚠️ 이 API의 제약 (요청서 대비):
 *   - HS는 **6단위만** (10자리 불가) → 10자리 입력 시 앞 6자리로 롤업(190230 라면·기타 조제파스타).
 *   - **중량(weight) 없음** — 금액(천USD)·건수만. 물량 3분해는 get_trade_by_hs(전국 raw USD+kg)로 보완.
 *   - 단위 expUsdAmt는 **천USD 추정** — 절대금액 비교 시 get_trade_by_hs와 교차검증 권장.
 *
 * @see src/lib/customs.ts fetchSigunguTrade
 * @see api-request-spec.md 요청 #1
 */

import { z } from "zod";
import { buildResponse, buildNoData } from "../lib/response.js";
import {
  fetchSigunguTrade,
  matchesSigungu,
  resolveSidoCode,
  sidoQueryFor,
  monthsInclusive,
  customsRateLimitDelay,
  CustomsLimitError,
  SIGUNGU_SOURCE_URL,
  KNOWN_SIDO,
} from "../lib/customs.js";

export const GetTradeBySigunguInputSchema = z.object({
  sido: z.string().min(2, "sido는 2자리 코드(예: 48) 또는 이름(예: 경남)").describe("시도 코드 2자리 또는 이름 (예: 48, 경남)"),
  hs: z
    .string()
    .regex(/^(\d{6}|\d{10})$/, "hs는 6 또는 10자리 (10자리는 앞 6자리로 롤업 — 이 API는 6단위만)")
    .optional()
    .describe("단일 HS (6 또는 10자리). hs_codes와 동시 사용 불가."),
  hs_codes: z
    .array(z.string().regex(/^(\d{6}|\d{10})$/, "hs_codes 원소는 6 또는 10자리"))
    .min(2, "hs_codes는 2개 이상 (1개면 hs 사용)")
    .max(5, "hs_codes는 최대 5개 (일일 한도·응답시간 보호)")
    .optional()
    .describe("(배치) 2~5개 HS를 한 번에 조회. hs와 동시 사용 불가."),
  start_ym: z.string().regex(/^\d{6}$/, "start_ym은 YYYYMM").describe("시작 월 YYYYMM (예: 202501)"),
  end_ym: z.string().regex(/^\d{6}$/, "end_ym은 YYYYMM").describe("종료 월 YYYYMM (예: 202505)"),
  direction: z.enum(["export", "import"]).optional().default("export").describe("export: 수출(기본) / import: 수입"),
  sigungu: z.string().optional().describe("시군구 이름 필터 (부분 일치, 예: 밀양). 생략하면 시도 전체"),
});

/** 배치 상한 — (HS 개수 × 개월 수) 총 호출 가드. 초과 시 즉시 거부(타임아웃·한도 소진 방지). */
export const SIGUNGU_MAX_TOTAL_CALLS = 60;

export type GetTradeBySigunguInput = z.infer<typeof GetTradeBySigunguInputSchema>;

export const getTradeBySigunguTool = {
  name: "get_trade_by_sigungu",
  title: "Korea Customs Trade by Sigungu (시군구별 품목별)",
  description: [
    "관세청 시군구별 품목별 수출입실적 (data.go.kr #15134343).",
    "★ 수출은 제조장소 기준 집계 → 공장 소재 시군구로 잡힘(목적지 국가 무관, 전세계향 포착).",
    "입력: sido (시도코드 2자리 또는 이름, 예: 48/경남),",
    "      hs (6 또는 10자리 — 10자리는 6으로 롤업) **또는** hs_codes (2~5개 배치, 품목 순회 1콜로 축약),",
    "      start_ym·end_ym (YYYYMM, 월별 순회), direction (export 기본/import), sigungu (선택 시군구명 필터 예:'밀양')",
    "출력: [{ym:'YYYY-MM-01', sido, sigungu, hs_code, product_nm, amount_thousand_usd, count, trade_balance_thousand}]",
    "⚠️ 제약: HS 6단위만(10자리 불가), 중량 없음(금액·건수만), 금액 단위=천USD(추정).",
    "⚠️ 일일 트래픽 한도(개발계정 1만/일). 데이터 출처: 관세청.",
  ].join("\n"),
  inputSchema: GetTradeBySigunguInputSchema,
  annotations: { readOnlyHint: true, openWorldHint: true },
} as const;

export interface SigunguOutRow {
  ym: string; // 'YYYY-MM-01'
  sido: string;
  sigungu: string;
  hs_code: string;
  product_nm: string;
  amount_thousand_usd: number;
  count: number;
  trade_balance_thousand: number;
}

export async function executeGetTradeBySigungu(input: GetTradeBySigunguInput) {
  const direction = input.direction ?? "export";
  const sidoCode = resolveSidoCode(input.sido); // 인식 불가 시 throw
  const sidoName = KNOWN_SIDO[sidoCode] ?? sidoCode;

  // 상호배타 검증 — 최상위 z.refine()은 zodToJsonSchema가 파라미터를 못 읽으므로 런타임 검증.
  const batch = input.hs_codes;
  if (batch && input.hs) {
    throw new Error("[get_trade_by_sigungu] hs와 hs_codes는 동시에 사용할 수 없습니다. 하나만 지정하세요.");
  }
  if (!batch && !input.hs) {
    throw new Error("[get_trade_by_sigungu] hs(단일) 또는 hs_codes(2~5개 배치) 중 하나는 필수입니다.");
  }
  const hsInputs = batch ?? [input.hs!];

  const yms = monthsInclusive(input.start_ym, input.end_ym);
  const sourceName = "관세청 시군구별 품목별 수출입실적";
  const lastUpdatedAt = new Date().toISOString();

  // 총 호출수 가드 — HS×월이 곱으로 늘어 타임아웃·일일한도 소진을 유발할 수 있다.
  const totalCalls = hsInputs.length * yms.length;
  if (totalCalls > SIGUNGU_MAX_TOTAL_CALLS) {
    throw new Error(
      `[get_trade_by_sigungu] 요청 규모 초과: HS ${hsInputs.length}개 × ${yms.length}개월 = ${totalCalls}회 호출 ` +
        `(상한 ${SIGUNGU_MAX_TOTAL_CALLS}). 기간을 줄이거나 HS를 나눠 호출하세요.`,
    );
  }

  const rows: SigunguOutRow[] = [];
  const warnings: string[] = [];
  if ((sidoCode === "29" || sidoCode === "46") && input.end_ym >= "202607") {
    warnings.push(
      "2026년 7월부터 광주·전남은 전남광주통합특별시로 집계됩니다. 이후 달은 통합 자료에서 " +
        (sidoCode === "29" ? "자치구(옛 광주)" : "시·군(옛 전남)") + "만 골라 보여 드립니다.",
    );
  }
  const perHs: Array<{ hs_input: string; hs_queried: string; months_queried: number; row_count: number }> = [];
  let limitReached = false;
  let totalMonthsQueried = 0;

  for (const [h, hsRaw] of hsInputs.entries()) {
    const hs6 = hsRaw.slice(0, 6); // 10자리 → 앞 6자리 롤업
    if (hsRaw.length === 10) {
      warnings.push(`HS 10자리(${hsRaw}) → 이 API는 6단위만 지원, ${hs6}으로 조회(기타 조제파스타 노이즈 포함 가능).`);
    }
    let monthsQueried = 0;
    const rowsBefore = rows.length;

    for (const [i, ym] of yms.entries()) {
      try {
        const { code, keep } = sidoQueryFor(sidoCode, ym);
        const sgg = (await fetchSigunguTrade({ sido_code: code, hs6, ym })).filter((r) => keep(r.sgg_nm));
        monthsQueried++;
        totalMonthsQueried++;
        const ymOut = `${ym.slice(0, 4)}-${ym.slice(4, 6)}-01`;
        for (const r of sgg) {
          if (input.sigungu && !matchesSigungu(r.sgg_nm, input.sigungu)) continue;
          const amount = direction === "export" ? r.exp_usd_thousand : r.imp_usd_thousand;
          const count = direction === "export" ? r.exp_cnt : r.imp_cnt;
          if (amount === 0 && count === 0) continue; // 무거래 시군구 제외
          rows.push({
            ym: ymOut,
            sido: sidoName,
            sigungu: r.sgg_nm,
            hs_code: r.hs_code,
            product_nm: r.product_nm,
            amount_thousand_usd: amount,
            count,
            trade_balance_thousand: r.trade_balance_thousand,
          });
        }
      } catch (err) {
        if (err instanceof CustomsLimitError) {
          // 일일 한도는 *계정 단위* — 남은 HS를 더 시도해도 확정 실패이므로 전체 중단.
          limitReached = true;
          if (rows.length === 0) throw err;
          warnings.push(
            `⚠️ 일일 한도 도달 — HS ${hsRaw} ${yms.length}개월 중 ${monthsQueried}개월만 조회됨 (${ym}부터 미조회).` +
              (h < hsInputs.length - 1 ? ` 남은 HS ${hsInputs.slice(h + 1).join(",")}는 미조회.` : ""),
          );
          break;
        }
        throw err;
      }
      if (i < yms.length - 1) await customsRateLimitDelay();
    }

    perHs.push({
      hs_input: hsRaw,
      hs_queried: hs6,
      months_queried: monthsQueried,
      row_count: rows.length - rowsBefore,
    });

    if (limitReached) break;
    if (h < hsInputs.length - 1) await customsRateLimitDelay();
  }

  // 단일 모드 호환을 위한 대표값 (기존 meta 키 유지)
  const hs6 = perHs[0]?.hs_queried ?? hsInputs[0]!.slice(0, 6);
  const monthsQueried = batch ? totalMonthsQueried : (perHs[0]?.months_queried ?? 0);

  if (rows.length === 0) {
    return buildNoData({
      source: sourceName,
      source_url: SIGUNGU_SOURCE_URL,
      last_updated_at: lastUpdatedAt,
      warnings: [
        ...warnings,
        `${sidoName} / HS ${hs6} / ${input.start_ym}~${input.end_ym} ${direction === "export" ? "수출" : "수입"} 데이터 없음${input.sigungu ? ` (시군구 필터: ${input.sigungu})` : ""}`,
      ],
    });
  }

  // 표시된 시군구 합 (마스킹 제외 — 참고용, 총계행 아님)
  const shownTotal = rows.reduce((s, r) => s + r.amount_thousand_usd, 0);

  const meta = {
    sido: `${sidoName} (${sidoCode})`,
    hs_queried: hs6,
    hs_input: input.hs ?? hsInputs.join(","),
    ...(batch
      ? {
          mode: "batch",
          hs_codes: hsInputs,
          hs_requested: hsInputs.length,
          hs_completed: perHs.filter((p) => p.months_queried === yms.length).length,
          per_hs: perHs,
        }
      : {}),
    period: `${input.start_ym}~${input.end_ym}`,
    direction: direction === "export" ? "수출(export)" : "수입(import)",
    sigungu_filter: input.sigungu ?? "(전체 시군구)",
    months_requested: yms.length,
    months_queried: monthsQueried,
    row_count: rows.length,
    limit_reached: limitReached,
    shown_sum_thousand_usd: shownTotal,
    unit_note: "amount_thousand_usd·trade_balance_thousand = ★천USD 추정(신고미화금액). 절대금액은 get_trade_by_hs(전국 raw USD)와 교차검증 권장. 중량 미제공.",
    region_basis: "수출=제조장소 우편번호 기준(공장 소재지 귀속) / 수입=납세의무자 주소지 기준.",
  };

  return buildResponse({
    source: sourceName,
    source_url: SIGUNGU_SOURCE_URL,
    last_updated_at: lastUpdatedAt,
    data: { meta, rows, warnings },
  });
}
