/**
 * get_realestate_price — 국토부 실거래가 조회 (v2.0 첫 도구)
 *
 * @see wiki/korea-finance-mcp/tools-spec.md §2.1
 * @see wiki/decisions/korea-finance-mcp-realestate-data-policy-2026-W22.md
 *
 * 양보 불가 (회귀 re-08~13):
 * - dong/ho/jibun 자동 제거 (sanitizeTrade 강제)
 * - KNOWN_REGIONS 정적 사전만 (re-16)
 * - property_type enum 검증 (re-11)
 * - INFO-200 부분 성공 (re-13)
 *
 * v1.9: region_codes[] 배치 조회 추가 (도구 수 불변 — 스키마 확장).
 *   근거: 텔레메트리 실측 30일 1,693콜(전체 33%, 최다) — 시군구를 코드별로 순회하는 패턴이 지배적.
 *   ※ 월 축 순회는 이 도구가 아니라 track_apartment_trend 담당(역할 분리 유지).
 */

import { z } from "zod";
import { buildResponse, buildNoData } from "../lib/response.js";
import {
  fetchRtmsTrades,
  rateLimitDelay,
  KNOWN_REGIONS,
  resolveRegionCode,
  RtmsDeadlineError,
  RTMS_TOTAL_DEADLINE_MS,
  RTMS_ENDPOINTS,
  type RealEstateTrade,
  type PropertyType,
} from "../lib/realestate.js";

export const GetRealEstatePriceInputSchema = z.object({
  region_code: z
    .string()
    .regex(/^\d{5}$/, "region_code는 5자리 법정동코드 (예: 11680 강남구)")
    .optional()
    .describe("법정동코드 앞 5자리 (시군구, 예: 11680 강남구). 지역 1곳 조회용 — region_codes와 동시 사용 불가."),
  region_codes: z
    .array(z.string().regex(/^\d{5}$/, "region_codes 원소는 5자리 법정동코드"))
    .min(2, "region_codes는 2개 이상 (1개면 region_code 사용)")
    .max(5, "region_codes는 최대 5개 (일일 한도·응답시간 보호)")
    .optional()
    .describe("(배치) 2~5개 법정동코드를 한 번에 조회. region_code와 동시 사용 불가."),
  year_month: z.string().regex(/^\d{6}$/, "year_month는 YYYYMM 형식 (예: 202405)").describe("계약 월 YYYYMM (예: 202405)"),
  property_type: z.enum(["apt", "villa", "house"]).optional().default("apt").describe("apt: 아파트(기본) / villa: 연립다세대 / house: 단독다가구"),
});

export type GetRealEstatePriceInput = z.infer<typeof GetRealEstatePriceInputSchema>;

export const getRealEstatePriceTool = {
  name: "get_realestate_price",
  title: "Korea Real Estate Transaction Price (RTMS)",
  description: [
    "한국 부동산 실거래가 조회 (국토부 RTMS).",
    "입력: region_code (법정동코드 앞 5자리, 전국 시군구, 단일) **또는** region_codes (2~5개 배치, 지역 순회 1콜로 축약)",
    "      year_month (YYYYMM)",
    "      property_type (apt|villa|house, default apt)",
    "출력: 단일=trades[] / 배치=regions[{region_code, region_name, data_count, trades[]}]",
    "      단지명·면적·가격·거래일·층·지번 (⚠️ 동·호수 자동 제거)",
    "⚠️ 여러 '월'을 볼 때는 이 도구 반복 대신 track_apartment_trend(월 순회 전용) 사용.",
    "데이터 출처: data.go.kr (공공 무료, 영업일 +30~60일 신고 의무)",
  ].join("\n"),
  inputSchema: GetRealEstatePriceInputSchema,
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
  },
} as const;

interface RealEstateMeta {
  region_code: string;
  region_name: string;
  year_month: string;
  property_type: PropertyType;
  data_count: number;
  data_lag_note: string;
}

const SOURCE = "국토교통부 RTMS (실거래가 공개시스템)";
const DATA_LAG_NOTE =
  "RTMS는 거래일로부터 30~60일 후 신고 의무 — 최근 1~2개월은 자료 누락 多";

function regionName(code: string): string {
  // v1.2 (WO-118): KNOWN_REGIONS 강제 검증 제거 — 미등록 코드는 RTMS API에 위임.
  return KNOWN_REGIONS[code]?.name_ko ?? `법정동 코드 ${code}`;
}

/**
 * 지역 1개 조회. INFO-200(데이터 없음)은 경고로 흡수하고, 그 외 에러는 전파한다.
 * (환각방지: 에러를 빈 응답으로 숨기지 않는다 — CONTRIBUTING §1.1 규칙 5)
 */
async function fetchOneRegion(
  regionCode: string,
  propType: PropertyType,
  yearMonth: string,
  deadlineAt: number,
): Promise<{ trades: RealEstateTrade[]; warnings: string[] }> {
  const warnings: string[] = [];
  try {
    const trades = await fetchRtmsTrades({
      property_type: propType,
      region_code: regionCode,
      year_month: yearMonth,
      deadline_at: deadlineAt,
    });
    return { trades, warnings };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // INFO-200 패턴 — 부분 성공 (회귀 re-13)
    if (/INFO-200|해당하는 데이터가 없습니다|no data/i.test(message)) {
      warnings.push(`해당 조건의 거래 없음: ${message}`);
      return { trades: [], warnings };
    }
    throw err; // 다른 에러 전파 (WO-024 패턴)
  }
}

export async function executeGetRealEstatePrice(
  input: GetRealEstatePriceInput,
  deadlineMs: number = RTMS_TOTAL_DEADLINE_MS,
) {
  const deadlineAt = Date.now() + deadlineMs;
  const propType = input.property_type ?? "apt";
  const sourceUrl = RTMS_ENDPOINTS[propType];
  const lastUpdatedAt = new Date().toISOString();

  // 상호배타 검증 — 최상위 z.refine()을 쓰면 스키마가 ZodEffects가 되어
  // index.ts의 간이 zodToJsonSchema가 파라미터를 광고하지 못한다(v1.6.1 배열버그 동류).
  // 따라서 스키마는 평범한 ZodObject로 두고 여기서 런타임 검증한다.
  const batch = input.region_codes;
  if (batch && input.region_code) {
    throw new Error(
      "[get_realestate_price] region_code와 region_codes는 동시에 사용할 수 없습니다. 하나만 지정하세요.",
    );
  }
  if (!batch && !input.region_code) {
    throw new Error(
      "[get_realestate_price] region_code(단일) 또는 region_codes(2~5개 배치) 중 하나는 필수입니다.",
    );
  }

  // ============================================================
  // 단일 모드 — 기존 동작 100% 보존 (회귀 re-08~13 불변)
  // ============================================================
  if (!batch) {
    const { code: regionCode, note } = resolveRegionCode(input.region_code!);
    const { trades, warnings } = await fetchOneRegion(regionCode, propType, input.year_month, deadlineAt);
    if (note) warnings.push(note);

    if (trades.length === 0) {
      return buildNoData({
        source: SOURCE,
        source_url: sourceUrl,
        last_updated_at: lastUpdatedAt,
        warnings,
      });
    }

    const meta: RealEstateMeta = {
      region_code: regionCode,
      region_name: regionName(regionCode),
      year_month: input.year_month,
      property_type: propType,
      data_count: trades.length,
      data_lag_note: DATA_LAG_NOTE,
    };

    return buildResponse({
      source: SOURCE,
      source_url: sourceUrl,
      last_updated_at: lastUpdatedAt,
      data: { meta, trades, warnings },
    });
  }

  // ============================================================
  // 배치 모드 — 지역별 결과를 분리 보존 (어느 지역이 0건인지 식별 가능해야 환각 방지)
  // ============================================================
  const regions: Array<{
    region_code: string;
    region_name: string;
    data_count: number;
    trades: RealEstateTrade[];
  }> = [];
  const warnings: string[] = [];
  let totalTrades = 0;
  let notQueried: string[] = [];

  // 옛 코드와 새 코드를 함께 넣어도 같은 지역을 두 번 세지 않는다
  const targets: string[] = [];
  for (const requested of batch) {
    const { code, note } = resolveRegionCode(requested);
    if (note) warnings.push(note);
    if (targets.includes(code)) warnings.push(`지역 ${code}이(가) 중복되어 한 번만 조회했습니다.`);
    else targets.push(code);
  }

  for (const [i, regionCode] of targets.entries()) {
    let r: Awaited<ReturnType<typeof fetchOneRegion>>;
    try {
      if (i > 0 && Date.now() > deadlineAt) throw new RtmsDeadlineError();
      r = await fetchOneRegion(regionCode, propType, input.year_month, deadlineAt);
    } catch (err) {
      if (!(err instanceof RtmsDeadlineError) || i === 0) throw err;
      notQueried = targets.slice(i);
      warnings.push(
        `⏱ 실행 시간 제한(${Math.round(deadlineMs / 1000)}초)으로 ${notQueried.join(", ")}은(는) 조회하지 못했습니다 (거래 없음이 아님). 이 지역만 다시 조회하세요.`,
      );
      break;
    }
    for (const w of r.warnings) warnings.push(`[${regionCode}] ${w}`);
    totalTrades += r.trades.length;
    regions.push({
      region_code: regionCode,
      region_name: regionName(regionCode),
      data_count: r.trades.length,
      trades: r.trades,
    });
    if (i < targets.length - 1) await rateLimitDelay();
  }

  if (totalTrades === 0) {
    return buildNoData({
      source: SOURCE,
      source_url: sourceUrl,
      last_updated_at: lastUpdatedAt,
      warnings: [
        ...warnings,
        `조회한 ${regions.length}개 지역 모두 ${input.year_month} ${propType} 거래 없음`,
      ],
    });
  }

  return buildResponse({
    source: SOURCE,
    source_url: sourceUrl,
    last_updated_at: lastUpdatedAt,
    data: {
      meta: {
        mode: "batch",
        region_codes: batch,
        year_month: input.year_month,
        property_type: propType,
        regions_requested: batch.length,
        ...(notQueried.length > 0 && { regions_not_queried: notQueried }),
        regions_with_data: regions.filter((r) => r.data_count > 0).length,
        total_data_count: totalTrades,
        data_lag_note: DATA_LAG_NOTE,
      },
      regions,
      warnings,
    },
  });
}
