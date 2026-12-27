/**
 * dart_single_account — DART 단일회사 주요계정 배치·슬림 조회 (요청 #2, 22번째 도구)
 *
 * 여러 corp_code를 한 번의 도구 호출로 순회, 매출액·영업이익만 슬림 반환.
 * fnlttSinglAcntAll(전체계정 수백 행)의 토큰 폭발을 회피 — 주요계정 + 계정 화이트리스트.
 *
 * @see src/lib/dart.ts fetchDartSingleAccount
 * @see api-request-spec.md 요청 #2
 */

import { z } from "zod";
import { buildResponse, buildNoData } from "../lib/response.js";
import {
  fetchDartSingleAccount,
  DART_REPORT_CODES,
  type DartAccountItem,
} from "../lib/dart.js";

export const DART_SOURCE = "금융감독원 전자공시 DART (OpenDART)";
export const DART_SOURCE_URL = "https://opendart.fss.or.kr/";
/** DART 호출 사이 지연 (분당 제한 배려). 테스트에서 vi.mock으로 0ms 대체. */
export const DART_INTER_CALL_DELAY_MS = 120;

export const DartSingleAccountInputSchema = z.object({
  corp_codes: z.preprocess(
    (v) => (typeof v === "string" ? v.split(/[\s,]+/).filter(Boolean) : v),
    z.array(z.string().regex(/^\d{8}$/, "corp_code는 8자리 숫자")).min(1, "corp_codes 최소 1개").max(100, "corp_codes 최대 100개"),
  ).describe("DART 회사 고유번호 8자리 목록, 최대 100개 (예: [\"00126380\"]). 모르면 search_company로 먼저 조회"),
  bsns_year: z.string().regex(/^\d{4}$/, "bsns_year는 4자리 YYYY (예: 2025)").describe("사업연도 YYYY (예: 2025)"),
  reprt_code: z
    .enum(["11011", "11012", "11013", "11014"])
    .describe("보고서 — 11013: 1분기 / 11012: 반기 / 11014: 3분기 / 11011: 사업보고서(연간)"),
  accounts: z.preprocess(
    (v) => (typeof v === "string" ? v.split(/[\s,]+/).filter(Boolean) : v),
    z.array(z.string()),
  ).optional().default(["매출액", "영업이익"]).describe("받을 계정 이름 목록 (부분 일치, 기본 매출액·영업이익)"),
  consolidated: z.boolean().optional().default(true).describe("true: 연결재무제표(기본) / false: 개별재무제표"),
});

export type DartSingleAccountInput = z.infer<typeof DartSingleAccountInputSchema>;

export const dartSingleAccountTool = {
  name: "dart_single_account",
  title: "DART Single-Company Key Accounts (batch/slim)",
  description: [
    "DART 단일회사 '주요계정'을 여러 회사코드에 대해 한 번에 슬림 조회 (매출액·영업이익만).",
    "입력: corp_codes[] (8자리 회사코드 배치), bsns_year (YYYY),",
    "      reprt_code (11013=1Q,11012=반기,11014=3Q,11011=사업보고서),",
    "      accounts (기본 ['매출액','영업이익'] — 부분일치 필터), consolidated (기본 true=연결 CFS)",
    "출력: [{corp_code, bsns_year, reprt_code, fs_div, account_nm, amount_krw, prev_amount_krw, currency}] + ALL 없음(회사별).",
    "fnlttSinglAcntAll(전체계정 수백행)의 토큰 폭발 회피용. 100개사 매출 수집에 최적.",
    "데이터 출처: 금융감독원 OpenDART fnlttSinglAcnt.",
  ].join("\n"),
  inputSchema: DartSingleAccountInputSchema,
  annotations: { readOnlyHint: true, openWorldHint: true },
} as const;

export interface AccountRow {
  corp_code: string;
  corp_name?: string;
  bsns_year: string;
  reprt_code: string;
  fs_div: string;
  account_nm: string;
  /** 당기 (분기·반기 손익=해당 분기 3개월). */
  amount_krw: number | null;
  /** 당기 누계 (분기·반기 손익의 누계 — 나우캐스트 핵심. 연간·재무상태표는 null). */
  cumulative_krw: number | null;
  /** 전기 동기(당기와 동일 기간). */
  prev_amount_krw: number | null;
  /** 전기 누계 (YoY 누계 비교용). */
  prev_cumulative_krw: number | null;
  currency: string;
}

/** DART 금액 문자열(콤마·부호 포함) → number. 빈/'-'는 null (추측 금지). */
export function parseKrwAmount(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const s = raw.replace(/,/g, "").trim();
  if (s === "" || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** account_nm이 화이트리스트 항목을 부분포함하는가 (예: '수익(매출액)' ⊇ '매출액'). */
function matchAccount(accountNm: string, whitelist: string[]): boolean {
  const a = accountNm.replace(/\s+/g, "");
  return whitelist.some((w) => a.includes(w.replace(/\s+/g, "")));
}

function toRows(items: DartAccountItem[], wantFsDiv: string, accounts: string[]): AccountRow[] {
  return items
    .filter((it) => it.fs_div === wantFsDiv && matchAccount(it.account_nm, accounts))
    .map((it) => ({
      corp_code: it.corp_code,
      ...(it.corp_name ? { corp_name: it.corp_name } : {}),
      bsns_year: it.bsns_year,
      reprt_code: it.reprt_code,
      fs_div: it.fs_div,
      account_nm: it.account_nm,
      amount_krw: parseKrwAmount(it.thstrm_amount),
      cumulative_krw: parseKrwAmount(it.thstrm_add_amount),
      prev_amount_krw: parseKrwAmount(it.frmtrm_amount),
      prev_cumulative_krw: parseKrwAmount(it.frmtrm_add_amount),
      currency: it.currency ?? "KRW",
    }));
}

export async function executeDartSingleAccount(input: DartSingleAccountInput) {
  const accounts = input.accounts ?? ["매출액", "영업이익"];
  const consolidated = input.consolidated ?? true;
  const wantFsDiv = consolidated ? "CFS" : "OFS";
  const lastUpdatedAt = new Date().toISOString();

  const rows: AccountRow[] = [];
  const warnings: string[] = [];
  const failures: string[] = [];

  for (let i = 0; i < input.corp_codes.length; i++) {
    const corp = input.corp_codes[i]!;
    try {
      const items = await fetchDartSingleAccount({
        corp_code: corp,
        bsns_year: input.bsns_year,
        reprt_code: input.reprt_code,
      });
      const companyRows = toRows(items, wantFsDiv, accounts);
      if (companyRows.length === 0) {
        // 요청 fs_div에 데이터 없음 — 반대편(개별↔연결) 존재 여부 힌트 (추측 아님, 사실 통지)
        const other = items.length > 0
          ? ` (해당 회사는 ${wantFsDiv === "CFS" ? "개별(OFS)" : "연결(CFS)"} 재무제표만 존재할 수 있음 — consolidated 반대값 재시도)`
          : "";
        warnings.push(`corp_code ${corp}: ${wantFsDiv} 기준 매칭 계정 없음${other}`);
      }
      rows.push(...companyRows);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failures.push(msg);
      warnings.push(`corp_code ${corp} 조회 실패: ${msg}`);
    }
    if (i < input.corp_codes.length - 1) {
      await new Promise((r) => setTimeout(r, DART_INTER_CALL_DELAY_MS));
    }
  }

  // 받은 값이 없는데 실패(인증키·한도·연결 문제)가 있으면 "데이터 없음"으로 보이지 않게 오류로 알린다
  if (rows.length === 0 && failures.length > 0) {
    throw new Error(
      `[dart_single_account] ${input.corp_codes.length}개 회사 중 ${failures.length}개 조회 실패: ${failures[0]}`,
    );
  }

  if (rows.length === 0) {
    return buildNoData({
      source: DART_SOURCE,
      source_url: DART_SOURCE_URL,
      last_updated_at: lastUpdatedAt,
      warnings,
    });
  }

  const meta = {
    corp_count: input.corp_codes.length,
    bsns_year: input.bsns_year,
    reprt_code: input.reprt_code,
    fs_div: wantFsDiv === "CFS" ? "연결(CFS)" : "개별(OFS)",
    accounts_filter: accounts,
    row_count: rows.length,
    note: "⚠️ 분기·반기 손익: amount_krw=해당 분기(3M), cumulative_krw=누계(나우캐스트 핵심). 연간(11011): amount_krw=연간, cumulative_krw=null. 단위 KRW.",
  };

  return buildResponse({
    source: DART_SOURCE,
    source_url: DART_SOURCE_URL,
    last_updated_at: lastUpdatedAt,
    data: { meta, rows, warnings },
  });
}
