/**
 * korea-finance-mcp — Tool #2: search_indicator
 *
 * ECOS 통계 코드를 한글 키워드로 검색한다. `get_indicator` 호출 전 단계.
 *
 * 정적 사전(`src/lib/known-indicators.ts`) 검색 + 미적중 시 ECOS 공식 검색 URL 안내.
 * 사전에는 ECOS 응답으로 이름·주기·단위를 확인한 항목만 있다.
 *
 * @see CONTRIBUTING.md §도구 1개 추가 5단계
 * @see CONTRIBUTING.md §1.1 환각 방지 5규칙
 */

import { z } from "zod";
import { buildResponse, buildNoData } from "../lib/response.js";
import {
  INDICATOR_ITEMS,
  KNOWN_INDICATORS,
  type KnownIndicatorMeta,
} from "../lib/known-indicators.js";
import type { ToolResponse } from "../types.js";

// ============================================================
// [1] 입력 스키마
// ============================================================
export const SearchIndicatorInputSchema = z.object({
  query: z
    .string()
    .min(1)
    .describe(
      "한글 검색어 (예: '기준금리', '원달러 환율', '국고채 3년', '코스피', 'GDP'). " +
        "결과가 없으면 ECOS 공식 검색 URL을 안내한다.",
    ),
  limit: z
    .number()
    .int()
    .positive()
    .max(50)
    .default(10)
    .describe("최대 결과 수 (1~50, 기본 10)"),
});

export type SearchIndicatorInput = z.infer<typeof SearchIndicatorInputSchema>;

// ============================================================
// [2] MCP 도구 메타데이터
// ============================================================
export const searchIndicatorTool = {
  name: "search_indicator",
  title: "Search Korea ECOS Indicator Codes",
  description:
    "한국은행 ECOS의 통계 코드를 한글 키워드로 검색한다. " +
    "결과의 code·item_code1·cycle을 `get_indicator` 또는 `get_timeseries`에 그대로 넘겨 값을 조회한다. " +
    "금리·환율·물가·통화량·GDP·주가지수·국제수지 등 검증된 지표만 등록되어 있으며, " +
    "사전에 없는 키워드는 ECOS 공식 검색 사이트로 안내한다.",
  inputSchema: SearchIndicatorInputSchema,
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
  },
} as const;

// ============================================================
// [3] 검색 결과 타입
// ============================================================
export interface IndicatorSearchResult {
  /** ECOS 통계 코드 (예: "722Y001"). */
  code: string;
  /** 항목 코드 — get_indicator/get_timeseries의 item_code1에 그대로 사용. */
  item_code1: string;
  /** 한글 통계명. */
  name: string;
  /** 추천 주기 (D/M/Q/S/Y). */
  cycle: "D" | "M" | "Q" | "S" | "Y";
  /** 단위 (예: "%", "원"). */
  unit: string;
  /** 매칭된 키워드(검색 디버깅용). */
  matched_keywords: string[];
}

// ============================================================
// [4] 정적 사전 — src/lib/known-indicators.ts (다른 도구와 공유)
// ============================================================
export { KNOWN_INDICATORS, type KnownIndicatorMeta };

// ECOS 공식 검색 페이지 URL
const ECOS_SEARCH_URL = "https://ecos.bok.or.kr/#/Short/Search";

// ============================================================
// [5] 핸들러
// ============================================================
/**
 * `search_indicator` 도구의 실행 함수.
 *
 * 흐름:
 *   1. 입력 검증 (Zod)
 *   2. 정적 사전에서 키워드 매칭 (대소문자·공백·기호 무시), 가장 구체적인 일치부터 정렬
 *   3. 매칭 0건 → `buildNoData` + ECOS 공식 검색 URL 안내
 *   4. 매칭 있으면 `buildResponse` (limit 적용)
 */
export async function executeSearchIndicator(
  input: SearchIndicatorInput,
): Promise<ToolResponse<IndicatorSearchResult[]>> {
  const validated = SearchIndicatorInputSchema.parse(input);
  const normalizedQuery = normalizeKeyword(validated.query);

  const entries = [
    ...KNOWN_INDICATORS.map((k) => ({ ...k, item_code1: k.default_item_code1 })),
    ...INDICATOR_ITEMS,
  ];
  const scored: Array<{ score: number; leftover: string; result: IndicatorSearchResult }> = [];
  for (const item of entries) {
    const hits = [...item.keywords, item.name]
      .map((kw) => ({ kw, score: matchScore(normalizeKeyword(kw), normalizedQuery) }))
      .filter((h) => h.score > 0);
    if (hits.length === 0) continue;
    const best = Math.max(...hits.map((h) => h.score));
    // 검색어 일부만 맞은 경우: 여러 키워드가 덮은 글자 수의 합 ("엔화 환율" → 엔화+환율인 원/엔이 환율만 맞은 원/달러보다 위)
    const leftover = best >= 1000 ? "" : uncovered(normalizedQuery, hits.map((h) => normalizeKeyword(h.kw)));
    scored.push({
      score: best >= 1000 ? best : normalizedQuery.length - leftover.length,
      leftover,
      result: {
        code: item.code,
        item_code1: item.item_code1,
        name: item.name,
        cycle: item.cycle,
        unit: item.unit,
        matched_keywords: hits.map((h) => h.kw),
      },
    });
  }
  // 동점이면 사전 순서 유지 (대표 지표 우선)
  scored.sort((a, b) => b.score - a.score);
  const matches = scored.map((s) => s.result);
  const unmatched = (scored[0]?.leftover ?? "").replace(FILLER_WORDS, "");

  // 결과 0건 → buildNoData
  if (matches.length === 0) {
    return buildNoData({
      source: "한국은행 ECOS API (정적 사전)",
      source_url: ECOS_SEARCH_URL,
      last_updated_at: new Date().toISOString(),
    });
  }

  // limit 적용
  const limited = matches.slice(0, validated.limit);

  return buildResponse<IndicatorSearchResult[]>({
    source: "한국은행 ECOS API (정적 사전)",
    source_url: ECOS_SEARCH_URL,
    // 정적 사전은 외부 API가 last_updated_at을 안 주므로 현재 시각 사용
    // (CONTRIBUTING §1.1 #4 예외 조항: API가 안 주는 경우)
    last_updated_at: new Date().toISOString(),
    data: limited,
    warnings: [
      ...(unmatched
        ? [
            `'${unmatched}'에 해당하는 등록 지표가 없어 나머지 단어로 찾은 결과입니다. ` +
              "찾는 지표가 맞는지 이름을 확인하세요.",
          ]
        : []),
      `검증된 지표 ${entries.length}건 안에서 찾은 결과입니다. ` +
        `찾는 지표가 없으면 ECOS 공식 검색에서 직접 확인: ${ECOS_SEARCH_URL}`,
      "통계 코드는 ECOS 운영에 따라 변경될 수 있음 — 공식 사이트 확인 권장.",
    ],
    meta: {
      total_matches: matches.length,
      returned: limited.length,
      dictionary_size: entries.length,
      query_normalized: normalizedQuery,
    },
  });
}

// ============================================================
// [6] 헬퍼
// ============================================================
/** 지표를 가리키지 않는 말 — "일치하지 않은 단어" 안내에서 제외. */
const FILLER_WORDS = /한국|국내|우리나라|최근|현재|오늘|최신|추이|조회|알려줘|보여줘|지표|통계|얼마/g;

/** 검색어에서 어느 키워드에도 걸리지 않은 부분. 긴 키워드부터 지운다. */
function uncovered(query: string, keywords: string[]): string {
  return [...keywords]
    .sort((a, b) => b.length - a.length)
    .reduce((rest, kw) => rest.split(kw).join(""), query);
}

/** 검색 키워드 정규화 — 공백·구분 기호 제거 + 소문자화 ("USD/KRW" ≒ "usdkrw"). */
function normalizeKeyword(s: string): string {
  return s.replace(/[\s/·,()\-]+/g, "").toLowerCase();
}

/**
 * 일치 점수. 0이면 불일치.
 *   완전 일치 > 키워드가 검색어를 포함 > 검색어가 키워드를 포함 ("원달러 환율 알려줘" ⊃ "원달러").
 * 같은 등급에서는 더 많은 글자가 겹칠수록 높다. 한 글자 키워드는 오탐이 많아 역방향 매칭에서 제외.
 */
function matchScore(keyword: string, query: string): number {
  if (query === "") return 0;
  if (keyword === query) return 2000;
  if (keyword.includes(query)) return 1000 + query.length;
  if (keyword.length >= 2 && query.includes(keyword)) return keyword.length;
  return 0;
}
