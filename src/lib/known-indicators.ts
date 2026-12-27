/**
 * korea-finance-mcp — ECOS 지표 정적 사전 + 항목코드 해석기
 *
 * ECOS 통계표 1개에는 항목이 여러 개 들어 있다 (예: 731Y001 = 43개 통화).
 * 항목코드(ITEM_CODE1) 없이 조회하면 전 항목이 섞여 오고, "마지막 행"은 엉뚱한 항목이 된다.
 * → ECOS를 호출하는 모든 도구는 여기의 `resolveItemCode()`로 항목코드를 정한다.
 *
 * ⚠️ 양보 불가: 항목 추가 시 ECOS 응답의 STAT_NAME·ITEM_NAME1을 직접 확인할 것.
 *   추측·기억 기반 추가 금지 (CONTRIBUTING §1.1 #2).
 *   확인 방법(인증키 불필요, 10행 제한):
 *   https://ecos.bok.or.kr/api/StatisticSearch/sample/json/kr/1/10/{통계코드}/{주기}/{시작}/{종료}/{항목코드}
 *
 * @see CONTRIBUTING.md §1.1 환각 방지 5규칙
 */

import { z } from "zod";
import type { EcosCycle } from "../types.js";
import type { EcosRow } from "./ecos.js";

export interface KnownIndicatorMeta {
  code: string;
  name: string;
  cycle: EcosCycle;
  unit: string;
  keywords: ReadonlyArray<string>;
  /** item_code1 미지정 시 자동 적용할 항목코드. */
  default_item_code1: string;
  /** default_item_code1 *최근* 값의 현실 범위 [min, max]. 밖이면 응답에 경고를 표시한다. */
  expected_range: readonly [number, number];
}

/** 대표 지표 — get_dashboard가 이 목록 전체를 조회한다. */
export const KNOWN_INDICATORS: ReadonlyArray<KnownIndicatorMeta> = [
  {
    code: "722Y001",
    name: "한국은행 기준금리",
    cycle: "M",
    unit: "연%",
    keywords: ["기준금리", "정책금리", "BOK 금리", "한은 금리"],
    default_item_code1: "0101000", // ITEM_NAME1: 한국은행 기준금리
    expected_range: [0.25, 8.0],
  },
  {
    code: "731Y001",
    name: "원/달러 환율",
    cycle: "D", // 이 통계표는 일별만 제공 (월별 조회 시 INFO-200)
    unit: "원",
    keywords: ["환율", "원달러", "원/달러", "달러", "미국", "USD", "USD/KRW"],
    default_item_code1: "0000001", // ITEM_NAME1: 원/미국달러(매매기준율)
    expected_range: [800, 2000],
  },
  {
    code: "901Y009",
    name: "소비자물가지수",
    cycle: "M",
    unit: "2020=100",
    keywords: ["CPI", "소비자물가", "물가", "물가지수", "인플레이션"],
    default_item_code1: "0", // ITEM_NAME1: 총지수
    expected_range: [70, 200],
  },
  {
    // 이전 등록 코드 101Y004는 ECOS에서 조회되지 않음 (RETIRED_INDICATOR_CODES 참조)
    code: "161Y006",
    name: "M2 상품별 구성내역(평잔, 원계열)",
    cycle: "M",
    unit: "십억원",
    keywords: ["M2", "통화량", "광의통화", "통화공급", "유동성"],
    default_item_code1: "BBHA00", // ITEM_NAME1: M2(평잔, 원계열)
    expected_range: [2_000_000, 10_000_000],
  },
];

/** 상관계수 도구가 받는 거시지표 — 허용값이 클라이언트(LLM)에 그대로 전달되도록 enum으로 둔다. */
export const MACRO_CODE_SCHEMA = z.enum(KNOWN_INDICATORS.map((k) => k.code) as [string, ...string[]]);
export const MACRO_CODE_DESCRIPTION = `거시지표 — ${KNOWN_INDICATORS.map((k) => `${k.code}: ${k.name}`).join(" / ")}`;

export interface IndicatorItemMeta {
  code: string;
  item_code1: string;
  /** ECOS ITEM_NAME1 기준 명칭. */
  name: string;
  cycle: EcosCycle;
  unit: string;
  keywords: ReadonlyArray<string>;
}

/** 검색 전용 세부 항목 — search_indicator가 item_code1까지 안내한다. (ECOS 원문 확인 2026-12-25) */
export const INDICATOR_ITEMS: ReadonlyArray<IndicatorItemMeta> = [
  { code: "731Y001", item_code1: "0000002", name: "원/일본엔(100엔) 환율", cycle: "D", unit: "원", keywords: ["환율", "엔화", "원엔", "원/엔", "엔 환율", "일본", "JPY", "JPY/KRW"] },
  { code: "731Y001", item_code1: "0000003", name: "원/유로 환율", cycle: "D", unit: "원", keywords: ["환율", "유로", "유로화", "원유로", "원/유로", "유로 환율", "유럽", "EUR", "EUR/KRW"] },
  { code: "731Y001", item_code1: "0000053", name: "원/위안(매매기준율) 환율", cycle: "D", unit: "원", keywords: ["환율", "위안", "위안화", "원위안", "원/위안", "위안 환율", "중국", "CNY", "CNY/KRW"] },
  { code: "817Y002", item_code1: "010101000", name: "콜금리(1일, 전체거래)", cycle: "D", unit: "연%", keywords: ["콜금리", "시장금리"] },
  { code: "817Y002", item_code1: "010150000", name: "KORIBOR(3개월)", cycle: "D", unit: "연%", keywords: ["KORIBOR", "코리보", "시장금리"] },
  { code: "817Y002", item_code1: "010502000", name: "CD(91일) 금리", cycle: "D", unit: "연%", keywords: ["CD금리", "CD 91일", "양도성예금증서", "시장금리"] },
  { code: "817Y002", item_code1: "010200000", name: "국고채(3년) 금리", cycle: "D", unit: "연%", keywords: ["국고채", "국채", "국고채 3년", "국채 3년", "국채금리", "시장금리"] },
  { code: "817Y002", item_code1: "010200001", name: "국고채(5년) 금리", cycle: "D", unit: "연%", keywords: ["국고채", "국채", "국고채 5년", "국채 5년", "국채금리", "시장금리"] },
  { code: "817Y002", item_code1: "010210000", name: "국고채(10년) 금리", cycle: "D", unit: "연%", keywords: ["국고채", "국채", "국고채 10년", "국채 10년", "국채금리", "시장금리"] },
  { code: "817Y002", item_code1: "010300000", name: "회사채(3년, AA-) 금리", cycle: "D", unit: "연%", keywords: ["회사채", "회사채 3년", "시장금리"] },
  { code: "121Y002", item_code1: "BEABAA2", name: "예금은행 수신금리(신규취급액) — 저축성수신", cycle: "M", unit: "연%", keywords: ["예금금리", "수신금리", "정기예금"] },
  { code: "121Y006", item_code1: "BECBLA01", name: "예금은행 대출금리(신규취급액) — 대출평균", cycle: "M", unit: "연%", keywords: ["대출금리", "은행 대출금리"] },
  { code: "802Y001", item_code1: "0001000", name: "KOSPI지수", cycle: "D", unit: "1980.01.04=100", keywords: ["KOSPI", "코스피", "주가지수"] },
  { code: "802Y001", item_code1: "0089000", name: "KOSDAQ지수", cycle: "D", unit: "1996.07.01=1000", keywords: ["KOSDAQ", "코스닥", "주가지수"] },
  { code: "404Y014", item_code1: "*AA", name: "생산자물가지수(기본분류) — 총지수", cycle: "M", unit: "2020=100", keywords: ["PPI", "생산자물가", "물가"] },
  { code: "161Y005", item_code1: "BBHS00", name: "M2(평잔, 계절조정계열)", cycle: "M", unit: "십억원", keywords: ["M2 계절조정", "통화량 계절조정"] },
  { code: "200Y102", item_code1: "10111", name: "국내총생산(GDP)(실질, 계절조정, 전기비)", cycle: "Q", unit: "%", keywords: ["GDP", "GDP 성장률", "경제성장률", "성장률", "국내총생산"] },
  { code: "301Y013", item_code1: "000000", name: "경상수지", cycle: "M", unit: "백만달러", keywords: ["경상수지", "국제수지"] },
  { code: "732Y001", item_code1: "99", name: "외환보유액 — 합계", cycle: "M", unit: "천달러", keywords: ["외환보유액", "외환보유고"] },
];

/** ECOS에서 더 이상 조회되지 않는 코드 → 안내 문구. (2026-12-25, 2023-12·2026-10 구간 모두 INFO-200) */
const RETIRED_INDICATOR_CODES: Readonly<Record<string, string>> = {
  "101Y004":
    "101Y004는 ECOS에서 더 이상 조회되지 않습니다. M2(평잔, 원계열)는 161Y006 (item_code1 'BBHA00')으로 조회하세요.",
};

export function findKnownIndicator(code: string): KnownIndicatorMeta | undefined {
  return KNOWN_INDICATORS.find((k) => k.code === code);
}

/** 조회에 쓸 항목코드. 사용자가 지정하면 그대로, 비어 있으면(빈 문자열 포함) 사전의 대표 항목. */
export function resolveItemCode(code: string, itemCode1?: string): string | undefined {
  return itemCode1?.trim() || findKnownIndicator(code)?.default_item_code1;
}

/** 세부 항목명 — 2단 항목 통계는 "실업률 / 계절조정"처럼 둘 다 표시. */
export function itemName(row: EcosRow): string | undefined {
  return [row.ITEM_NAME1, row.ITEM_NAME2].filter(Boolean).join(" / ") || undefined;
}

/** 사전에 등록된 통계표의 제공 주기. 미등록이면 undefined. */
export function knownCycle(code: string): EcosCycle | undefined {
  return (
    findKnownIndicator(code)?.cycle ??
    INDICATOR_ITEMS.find((i) => i.code === code)?.cycle
  );
}

/**
 * 대표 항목 값이 현실 범위를 벗어나면 경고 문구. 값은 숨기지 않는다 (CONTRIBUTING §1.1 #5).
 * 범위는 최근 값 기준이라 3년보다 오래된 시점에는 적용하지 않는다 (예: 2000년 물가지수 62는 정상).
 */
export function rangeWarning(
  code: string,
  itemCode1: string | undefined,
  value: number,
  period: string,
): string | undefined {
  const known = findKnownIndicator(code);
  if (!known || itemCode1 !== known.default_item_code1) return undefined;
  if (Number(period.slice(0, 4)) < new Date().getUTCFullYear() - 3) return undefined;
  const [min, max] = known.expected_range;
  if (value >= min && value <= max) return undefined;
  return (
    `${code} 값 ${value}은(는) ${known.name}의 통상 범위(${min}~${max}) 밖입니다. ` +
    "항목 코드나 단위가 바뀌었을 수 있으니 인용 전 원문 확인이 필요합니다."
  );
}

/** 항목 식별자. 2단 항목은 "코드1/코드2"를 item_code1에 그대로 넣어 조회할 수 있다 (ECOS 경로 형식). */
export const itemKey = (r: EcosRow): string => [r.ITEM_CODE1, r.ITEM_CODE2].filter(Boolean).join("/");

/** 한 응답에 서로 다른 항목이 섞여 있으면 경고 문구 (항목코드 미지정 다항목 통계). */
export function mixedItemsWarning(
  code: string,
  rows: ReadonlyArray<EcosRow>,
): string | undefined {
  const names = new Map<string, string>();
  for (const r of rows) {
    const key = itemKey(r);
    if (!names.has(key)) names.set(key, `${key || "?"}=${itemName(r) ?? ""}`);
  }
  if (names.size <= 1) return undefined;
  const sample = [...names.values()].slice(0, 8).join(", ");
  return (
    `${code}에는 항목이 ${names.size}개 섞여 있어 특정 지표의 값으로 인용할 수 없습니다. ` +
    `item_code1에 아래 코드를 넣어 다시 조회하세요 (예: ${sample}).`
  );
}

const PERIOD_FORMAT: Readonly<Record<EcosCycle, string>> = {
  D: "20260102",
  M: "202601",
  Q: "2026Q1",
  S: "2026S1",
  Y: "2026",
};

/** 데이터 없음일 때 원인 안내 — 폐기 코드 / 제공 주기 불일치. */
export function noDataHints(code: string, cycle: EcosCycle): string[] {
  const hints: string[] = [];
  const retired = RETIRED_INDICATOR_CODES[code];
  if (retired) hints.push(retired);
  const provided = knownCycle(code);
  if (provided && provided !== cycle) {
    hints.push(
      `${code}은(는) 주기 '${provided}' 자료인데 '${cycle}'로 조회했습니다. ` +
        `주기 '${provided}'로 다시 조회하세요 (기간을 직접 넣는다면 ${PERIOD_FORMAT[provided]} 형식).`,
    );
  }
  return hints;
}
