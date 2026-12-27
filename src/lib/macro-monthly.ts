/**
 * korea-finance-mcp — 거시지표 월별 시계열 (상관계수 도구 공용)
 *
 * 사전 지표를 대표 항목코드로 조회해 월별 값으로 돌려준다.
 * 일별로만 제공되는 지표(환율)는 주가와 같은 방식으로 월평균을 낸다.
 *
 * @see src/tools/correlate_macro_stock.ts
 * @see src/tools/correlate_macro_realestate.ts
 */

import { fetchEcosStatistic, isEcosNoDataError, parseEcosValue } from "./ecos.js";
import type { KnownIndicatorMeta } from "./known-indicators.js";

export interface MonthlyPoint {
  /** YYYY-MM */
  date: string;
  value: number;
}

/** 일별 지표를 월평균으로 바꿔 썼다는 안내 (월별 지표면 빈 배열). */
export function aggregationNotice(indicator: KnownIndicatorMeta): string[] {
  return indicator.cycle === "D"
    ? [`${indicator.name}은(는) 일별 자료라 월평균으로 바꿔 계산했습니다.`]
    : [];
}

/** @param startYm·endYm YYYYMM */
export async function fetchMacroMonthly(
  indicator: KnownIndicatorMeta,
  startYm: string,
  endYm: string,
): Promise<MonthlyPoint[]> {
  const daily = indicator.cycle === "D";
  if (!daily && indicator.cycle !== "M") {
    throw new Error(`[macro] ${indicator.code}은(는) 월별 비교를 지원하지 않는 주기(${indicator.cycle})입니다.`);
  }
  let raw;
  try {
    raw = await fetchEcosStatistic({
      statCode: indicator.code,
      cycle: indicator.cycle,
      startDate: daily ? `${startYm}01` : startYm,
      endDate: daily ? `${endYm}31` : endYm,
      itemCode1: indicator.default_item_code1,
    });
  } catch (err) {
    if (isEcosNoDataError(err)) return []; // 호출자가 "겹치는 기간 부족"으로 안내
    throw err;
  }
  const rows = raw.StatisticSearch?.row ?? [];
  const total = raw.StatisticSearch?.list_total_count ?? rows.length;
  if (total > rows.length) {
    // 뒷부분이 잘린 채로 상관계수를 내면 틀린 값이 된다 → 부분 계산 대신 중단
    throw new Error(
      `[macro] ${indicator.code} 조회 결과 ${total}건 중 ${rows.length}건만 받을 수 있습니다. 기간을 줄여 다시 조회하세요.`,
    );
  }

  const buckets = new Map<string, number[]>();
  for (const row of rows) {
    const value = parseEcosValue(row.DATA_VALUE);
    if (value === null || !/^\d{6}(\d{2})?$/.test(row.TIME)) continue;
    const month = `${row.TIME.slice(0, 4)}-${row.TIME.slice(4, 6)}`;
    const bucket = buckets.get(month);
    if (bucket) bucket.push(value);
    else buckets.set(month, [value]);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, values]) => ({
      date,
      value: values.reduce((sum, v) => sum + v, 0) / values.length,
    }));
}
