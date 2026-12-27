/**
 * dart_multi_account — DART 다중회사 주요계정 (요청 #5, 23번째 도구)
 *
 * fnlttMultiAcnt로 여러 회사코드를 콤마 결합해 *1회 호출*로 동시 비교.
 * 동일 업종 N개사(라면 3사·화장품 N사) 매출·영업이익 상대비교용.
 *
 * @see src/lib/dart.ts fetchDartMultiAccount
 * @see api-request-spec.md 요청 #5
 */

import { z } from "zod";
import { buildResponse, buildNoData } from "../lib/response.js";
import { fetchDartMultiAccount, type DartAccountItem } from "../lib/dart.js";
import { DART_SOURCE, DART_SOURCE_URL, parseKrwAmount } from "./dart_single_account.js";

export const DartMultiAccountInputSchema = z.object({
  corp_codes: z.preprocess(
    (v) => (typeof v === "string" ? v.split(/[\s,]+/).filter(Boolean) : v),
    z.array(z.string().regex(/^\d{8}$/, "corp_code는 8자리 숫자")).min(1, "corp_codes 최소 1개").max(50, "corp_codes 최대 50개 (DART 권장 ~20)"),
  ).describe("DART 회사 고유번호 8자리 목록 (예: [\"00126380\"]). 모르면 search_company로 먼저 조회"),
  bsns_year: z.string().regex(/^\d{4}$/, "bsns_year는 4자리 YYYY").describe("사업연도 YYYY (예: 2025)"),
  reprt_code: z
    .enum(["11011", "11012", "11013", "11014"])
    .describe("보고서 — 11013: 1분기 / 11012: 반기 / 11014: 3분기 / 11011: 사업보고서(연간)"),
  accounts: z.preprocess(
    (v) => (typeof v === "string" ? v.split(/[\s,]+/).filter(Boolean) : v),
    z.array(z.string()),
  ).optional().default(["매출액", "영업이익"]).describe("받을 계정 이름 목록 (부분 일치, 기본 매출액·영업이익)"),
  consolidated: z.boolean().optional().default(true).describe("true: 연결재무제표(기본) / false: 개별재무제표"),
});

export type DartMultiAccountInput = z.infer<typeof DartMultiAccountInputSchema>;

export const dartMultiAccountTool = {
  name: "dart_multi_account",
  title: "DART Multi-Company Key Accounts (compare)",
  description: [
    "DART 다중회사 '주요계정'을 1회 호출로 동시 조회 (동일 업종 N개사 비교).",
    "입력: corp_codes[] (8자리, 최대 50·권장 ~20), bsns_year (YYYY),",
    "      reprt_code (11013=1Q,11012=반기,11014=3Q,11011=사업보고서),",
    "      accounts (기본 ['매출액','영업이익'] 부분일치), consolidated (기본 true=연결)",
    "출력: [{corp_code, corp_name, account_nm, amount_krw, prev_amount_krw}] — 회사별 정렬.",
    "라면 3사·화장품 N사 업종 비교에 최적. 데이터 출처: 금융감독원 OpenDART fnlttMultiAcnt.",
  ].join("\n"),
  inputSchema: DartMultiAccountInputSchema,
  annotations: { readOnlyHint: true, openWorldHint: true },
} as const;

export interface MultiAccountRow {
  corp_code: string;
  corp_name: string;
  account_nm: string;
  /** 당기 (분기·반기 손익=해당 분기 3개월). */
  amount_krw: number | null;
  /** 당기 누계 (분기·반기 손익의 누계. 연간·재무상태표는 null). */
  cumulative_krw: number | null;
  prev_amount_krw: number | null;
  prev_cumulative_krw: number | null;
}

function matchAccount(accountNm: string, whitelist: string[]): boolean {
  const a = accountNm.replace(/\s+/g, "");
  return whitelist.some((w) => a.includes(w.replace(/\s+/g, "")));
}

export async function executeDartMultiAccount(input: DartMultiAccountInput) {
  const accounts = input.accounts ?? ["매출액", "영업이익"];
  const consolidated = input.consolidated ?? true;
  const wantFsDiv = consolidated ? "CFS" : "OFS";
  const lastUpdatedAt = new Date().toISOString();

  let items: DartAccountItem[] = [];
  const warnings: string[] = [];
  try {
    items = await fetchDartMultiAccount({
      corp_codes: input.corp_codes,
      bsns_year: input.bsns_year,
      reprt_code: input.reprt_code,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`[dart_multi_account] 조회 실패: ${msg}`);
  }

  const rows: MultiAccountRow[] = items
    .filter((it) => it.fs_div === wantFsDiv && matchAccount(it.account_nm, accounts))
    .map((it) => ({
      corp_code: it.corp_code,
      corp_name: it.corp_name ?? "",
      account_nm: it.account_nm,
      amount_krw: parseKrwAmount(it.thstrm_amount),
      cumulative_krw: parseKrwAmount(it.thstrm_add_amount),
      prev_amount_krw: parseKrwAmount(it.frmtrm_amount),
      prev_cumulative_krw: parseKrwAmount(it.frmtrm_add_amount),
    }))
    // 회사코드 → 매출액 우선 정렬 (비교 가독성)
    .sort((a, b) => a.corp_code.localeCompare(b.corp_code) || a.account_nm.localeCompare(b.account_nm, "ko"));

  // 요청 회사 중 응답 누락 통지 (추측 아님, 사실)
  const returned = new Set(rows.map((r) => r.corp_code));
  const missing = input.corp_codes.filter((c) => !returned.has(c));
  if (missing.length > 0) {
    warnings.push(`응답에 없는 corp_code(${wantFsDiv} 기준): ${missing.join(", ")} — consolidated 반대값 재시도 또는 해당 분기 미제출 가능`);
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
    returned_corps: returned.size,
    bsns_year: input.bsns_year,
    reprt_code: input.reprt_code,
    fs_div: wantFsDiv === "CFS" ? "연결(CFS)" : "개별(OFS)",
    accounts_filter: accounts,
    row_count: rows.length,
  };

  return buildResponse({
    source: DART_SOURCE,
    source_url: DART_SOURCE_URL,
    last_updated_at: lastUpdatedAt,
    data: { meta, rows, warnings },
  });
}
