/**
 * korea-finance-mcp — DART OpenAPI 클라이언트 (DS001/DS002/DS003/DS004/DS005)
 *
 * @see https://opendart.fss.or.kr/guide/main.do
 * @see wiki/korea-finance-mcp/stock-api-research.md §1
 * @see wiki/korea-finance-mcp/api-key-issuance-guide-stock.md Step 1
 *
 * v1.1 (WO-112): DS004 지분공시 추가 — majorstock(5% 룰) + elestock(임원/주요주주)
 *   ⚠️ 자본시장법 §147~149 (대량보유·임원 보고)는 *조회만* 합법.
 *      예측·추천·"임박" 등 해석 응답은 sanitizeDartAnalysis로 차단.
 *
 * 코드 시그니처 패턴 (realestate.ts/rone.ts와 정합):
 *   - 6 패턴 적용 (buildResponse / INFO-200 catch / KNOWN_* 정적 사전 / 캐시 1시간 / sanitize / promise+assertion 사전 래핑)
 *   - 추측 금지 양보 불가 (WO-018): corp_code는 KNOWN_COMPANIES 또는 사용자 직접 입력만 허용
 */

import { z } from "zod";
import { StringDecoder } from "node:string_decoder";
import * as zlib from "node:zlib";
import { BoundedCache } from "./bounded-cache.js";

// ============================================================
// Base URL + Endpoints
// ============================================================
export const DART_BASE_URL = "https://opendart.fss.or.kr/api";

export const DART_ENDPOINTS = {
  /** 공시 목록 (DS001) */
  disclosure_list: `${DART_BASE_URL}/list.json`,
  /** 회사 기본 정보 (DS002) */
  company_info: `${DART_BASE_URL}/company.json`,
  /** 재무제표 — 단일회사 전체 (DS003) */
  financials_single: `${DART_BASE_URL}/fnlttSinglAcntAll.json`,
  /** 재무제표 — 단일회사 주요계정 (DS003, 슬림: 매출액·영업이익 등만) */
  single_account: `${DART_BASE_URL}/fnlttSinglAcnt.json`,
  /** 재무제표 — 다중회사 주요계정 (DS003, 여러 회사 동시) */
  multi_account: `${DART_BASE_URL}/fnlttMultiAcnt.json`,
  /** 대량보유 상황 보고 (DS004, 자본시장법 §147 5% 룰) */
  major_stock: `${DART_BASE_URL}/majorstock.json`,
  /** 임원·주요주주 소유 보고 (DS004, 자본시장법 §148·149) */
  executive_stock: `${DART_BASE_URL}/elestock.json`,
  /** 회사 corpCode 매핑 (1회 다운로드, XML, KNOWN_COMPANIES 생성용) */
  corp_code_xml: `${DART_BASE_URL}/corpCode.xml`,
} as const;

// ============================================================
// 응답 타입 (DART 공식 응답 그대로)
// ============================================================
export interface DartDisclosureItem {
  corp_code: string;
  corp_name: string;
  stock_code: string;
  /** 회사 구분 — Y:KOSPI, K:KOSDAQ, N:CONEX, E:기타 */
  corp_cls: "Y" | "K" | "N" | "E";
  report_nm: string;
  /** 14자리 접수번호 (rcept_no) */
  rcept_no: string;
  flr_nm: string;
  /** 접수일자 YYYYMMDD */
  rcept_dt: string;
  rm: string;
}

export interface DartFinancialItem {
  rcept_no: string;
  reprt_code: string;
  bsns_year: string;
  corp_code: string;
  /** 재무제표 구분 — BS:재무상태표, IS:손익계산서, CIS:포괄손익, CF:현금흐름, SCE:자본변동 */
  sj_div: "BS" | "IS" | "CIS" | "CF" | "SCE";
  sj_nm: string;
  account_id: string;
  account_nm: string;
  account_detail: string;
  thstrm_nm: string;
  thstrm_dt: string;
  thstrm_amount: string;
  thstrm_add_amount: string;
  frmtrm_nm: string;
  frmtrm_dt: string;
  frmtrm_amount: string;
  frmtrm_add_amount: string;
  bfefrmtrm_nm: string;
  bfefrmtrm_dt: string;
  bfefrmtrm_amount: string;
  ord: string;
  /** 통화 단위 (KRW) */
  currency: string;
}

export interface DartCompanyInfo {
  corp_code: string;
  corp_name: string;
  corp_name_eng: string;
  stock_name: string;
  stock_code: string;
  /** 시장 — Y:KOSPI, K:KOSDAQ, N:CONEX */
  corp_cls: "Y" | "K" | "N" | "E";
  ceo_nm: string;
  /** 설립일 YYYYMMDD */
  est_dt: string;
  /** 결산월 MM */
  acc_mt: string;
}

// ============================================================
// DS004 — 대량보유 상황 보고 (majorstock, 5% 룰)
// ============================================================
export interface DartMajorStockItem {
  /** 공시 접수번호 */
  rcept_no: string;
  /** 회사 고유번호 */
  corp_code: string;
  /** 회사명 */
  corp_name: string;
  /** 보고자명 */
  repror: string;
  /** 보고 사유 (예: 신규보고, 변동보고) */
  report_resn: string;
  /** 주식 종류 (예: 보통주, 우선주) */
  stkqy_irds: string;
  /** 주식 등 보유 비율 (%) */
  stkrt: string;
  /** 보유 주식 등의 수 */
  stkqy: string;
  /** 보고일자 YYYYMMDD */
  rcept_dt: string;
}

// ============================================================
// DS004 — 임원·주요주주 소유 보고 (elestock)
// ============================================================
export interface DartExecutiveStockItem {
  /** 공시 접수번호 */
  rcept_no: string;
  /** 회사 고유번호 */
  corp_code: string;
  /** 회사명 */
  corp_name: string;
  /** 보고자명 */
  repror: string;
  /** 임원 등록 여부 (Y/N) */
  isu_exctv_rgist_at?: string;
  /** 임원 직위 */
  isu_exctv_ofcps?: string;
  /** 주요주주 여부 (Y/N) */
  isu_main_shrholdr?: string;
  /** 특정증권 등의 종류 (예: 보통주) */
  sp_stock_lmp?: string;
  /** 변동일자 YYYYMMDD */
  sp_stock_lmp_irds_rate?: string;
  /** 특정증권 등 소유 주식 수 */
  sp_stock_lmp_cnt?: string;
  /** 보고일자 YYYYMMDD */
  rcept_dt: string;
}

// ============================================================
// 보고서 구분 코드 (DART 공식)
// ============================================================
export const DART_REPORT_CODES = {
  /** 사업보고서 (연간) */
  annual: "11011",
  /** 반기보고서 */
  semi: "11012",
  /** 1분기보고서 */
  q1: "11013",
  /** 3분기보고서 */
  q3: "11014",
} as const;

export type DartReportType = keyof typeof DART_REPORT_CODES;

// ============================================================
// 캐시 (코드 시그니처 6 패턴 #4)
// ============================================================
const DART_TIMEOUT_MS = 15_000;
const DART_FILE_TIMEOUT_MS = 30_000; // 전체 회사 목록 zip (수 MB)
const DART_CACHE = new BoundedCache<unknown>();
const CACHE_TTL_MS = 60 * 60 * 1000; // 1시간

// ============================================================
// 입력 검증 (Zod 호환)
// ============================================================
export function validateCorpCode(corp_code: string): void {
  if (!/^\d{8}$/.test(corp_code)) {
    throw new z.ZodError([
      { code: "custom", path: ["corp_code"], message: `corp_code는 8자리 숫자 (받은 값: ${corp_code})` },
    ]);
  }
}

export function validateDartYmd(ymd: string, field: string): void {
  if (!/^\d{8}$/.test(ymd)) {
    throw new z.ZodError([
      { code: "custom", path: [field], message: `${field}는 YYYYMMDD 형식 (받은 값: ${ymd})` },
    ]);
  }
}

// ============================================================
// 공시 목록 조회 (DS001)
// ============================================================
export interface FetchDartDisclosureOpts {
  corp_code?: string;       // 8자리. 미지정 시 기간 내 *전체 공시* (제한 多)
  bgn_de: string;           // YYYYMMDD
  end_de: string;           // YYYYMMDD
  /** 공시 유형 — A:정기보고서, B:주요사항, C:발행공시, D:지분공시, E:기타 */
  pblntf_ty?: "A" | "B" | "C" | "D" | "E";
  page_no?: number;
  page_count?: number;
  api_key?: string;         // 우선순위: opts.api_key > process.env.DART_API_KEY
}

export async function fetchDartDisclosure(
  opts: FetchDartDisclosureOpts,
): Promise<DartDisclosureItem[]> {
  if (opts.corp_code) validateCorpCode(opts.corp_code);
  validateDartYmd(opts.bgn_de, "bgn_de");
  validateDartYmd(opts.end_de, "end_de");

  const apiKey = opts.api_key ?? process.env.DART_API_KEY ?? "";
  if (!apiKey) {
    throw new Error(
      "[dart] DART_API_KEY 미설정. wiki/korea-finance-mcp/api-key-issuance-guide-stock.md Step 1 참조.",
    );
  }

  const params = new URLSearchParams({
    crtfc_key: apiKey,
    bgn_de: opts.bgn_de,
    end_de: opts.end_de,
    page_no: String(opts.page_no ?? 1),
    page_count: String(opts.page_count ?? 100),
  });
  if (opts.corp_code) params.set("corp_code", opts.corp_code);
  if (opts.pblntf_ty) params.set("pblntf_ty", opts.pblntf_ty);

  const url = `${DART_ENDPOINTS.disclosure_list}?${params.toString()}`;
  // 캐시 키에 API 키 노출 X (코드 시그니처 #6)
  const cacheKey = `disclosure|${opts.corp_code ?? "all"}|${opts.bgn_de}|${opts.end_de}|${opts.pblntf_ty ?? ""}|${opts.page_no ?? 1}|${opts.page_count ?? 100}`;

  const cached = DART_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data as DartDisclosureItem[];
  }

  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(DART_TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`[dart] HTTP ${res.status} ${res.statusText} (disclosure)`);
  }
  const json = (await res.json()) as {
    status: string;
    message: string;
    list?: DartDisclosureItem[];
  };

  // DART 상태 코드: 000=정상, 013=데이터없음, 그 외=에러
  if (json.status === "013") {
    // INFO-200 패턴 (코드 시그니처 #3) — 빈 배열 반환, 호출자에서 buildNoData
    const empty: DartDisclosureItem[] = [];
    DART_CACHE.set(cacheKey, { ts: Date.now(), data: empty });
    return empty;
  }
  if (json.status !== "000") {
    throw new Error(`[dart] API status=${json.status}: ${json.message}`);
  }

  const list = json.list ?? [];
  DART_CACHE.set(cacheKey, { ts: Date.now(), data: list });
  return list;
}

// ============================================================
// 재무제표 조회 (DS003)
// ============================================================
export interface FetchDartFinancialsOpts {
  corp_code: string;
  bsns_year: string;        // 4자리 YYYY
  reprt_code: string;       // DART_REPORT_CODES.* 중 하나
  /** fs_div — OFS:개별, CFS:연결. default OFS */
  fs_div?: "OFS" | "CFS";
  api_key?: string;
}

export async function fetchDartFinancials(
  opts: FetchDartFinancialsOpts,
): Promise<DartFinancialItem[]> {
  validateCorpCode(opts.corp_code);
  if (!/^\d{4}$/.test(opts.bsns_year)) {
    throw new z.ZodError([
      { code: "custom", path: ["bsns_year"], message: `bsns_year는 4자리 YYYY (받은 값: ${opts.bsns_year})` },
    ]);
  }

  const apiKey = opts.api_key ?? process.env.DART_API_KEY ?? "";
  if (!apiKey) {
    throw new Error("[dart] DART_API_KEY 미설정");
  }

  const params = new URLSearchParams({
    crtfc_key: apiKey,
    corp_code: opts.corp_code,
    bsns_year: opts.bsns_year,
    reprt_code: opts.reprt_code,
    fs_div: opts.fs_div ?? "OFS",
  });

  const url = `${DART_ENDPOINTS.financials_single}?${params.toString()}`;
  const cacheKey = `financials|${opts.corp_code}|${opts.bsns_year}|${opts.reprt_code}|${opts.fs_div ?? "OFS"}`;

  const cached = DART_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data as DartFinancialItem[];
  }

  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(DART_TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`[dart] HTTP ${res.status} (financials)`);
  }
  const json = (await res.json()) as {
    status: string;
    message: string;
    list?: DartFinancialItem[];
  };

  if (json.status === "013") {
    const empty: DartFinancialItem[] = [];
    DART_CACHE.set(cacheKey, { ts: Date.now(), data: empty });
    return empty;
  }
  if (json.status !== "000") {
    throw new Error(`[dart] API status=${json.status}: ${json.message}`);
  }

  const list = json.list ?? [];
  DART_CACHE.set(cacheKey, { ts: Date.now(), data: list });
  return list;
}

// ============================================================
// DS003 — 주요계정 (fnlttSinglAcnt / fnlttMultiAcnt)
//
// fnlttSinglAcntAll(전체계정, 수백 행)과 달리 *주요계정*만 반환 (BS 9 + IS 4~5).
// 매출액·영업이익만 뽑으면 100개사도 토큰 슬림. fs_div 파라미터 없음 —
// 응답의 fs_div(OFS 개별 / CFS 연결)로 필터한다.
// ============================================================
export interface DartAccountItem {
  rcept_no: string;
  reprt_code: string;
  bsns_year: string;
  corp_code: string;
  stock_code?: string;
  /** OFS:개별, CFS:연결 */
  fs_div: "OFS" | "CFS";
  fs_nm?: string;
  /** BS:재무상태표, IS:손익계산서 (주요계정은 CIS 없음) */
  sj_div: string;
  sj_nm?: string;
  /** 계정명 (예: 매출액, 영업이익) — 지주·금융사는 '영업수익'일 수 있음 */
  account_nm: string;
  thstrm_nm?: string;
  thstrm_dt?: string;
  /** 당기 금액 (분기·반기 손익계산서는 *해당 분기 3개월*, 연간·재무상태표는 그 기간 값) */
  thstrm_amount: string;
  /** 당기 누계금액 (분기·반기 손익계산서의 누계. 재무상태표·연간은 빈 값) */
  thstrm_add_amount?: string;
  frmtrm_nm?: string;
  frmtrm_amount?: string;
  /** 전기 누계금액 (전년 동기 누계 — YoY 누계 비교용) */
  frmtrm_add_amount?: string;
  bfefrmtrm_nm?: string;
  bfefrmtrm_amount?: string;
  ord?: string;
  currency?: string;
  /** 다중회사(fnlttMultiAcnt) 응답에만 존재 */
  corp_name?: string;
}

export interface FetchDartAccountOpts {
  bsns_year: string; // YYYY
  reprt_code: string;
  api_key?: string;
}

/** 단일회사 주요계정 (fnlttSinglAcnt) — corp_code 1개. */
export async function fetchDartSingleAccount(
  opts: FetchDartAccountOpts & { corp_code: string },
): Promise<DartAccountItem[]> {
  validateCorpCode(opts.corp_code);
  if (!/^\d{4}$/.test(opts.bsns_year)) {
    throw new z.ZodError([
      { code: "custom", path: ["bsns_year"], message: `bsns_year는 4자리 YYYY (받은 값: ${opts.bsns_year})` },
    ]);
  }
  const apiKey = opts.api_key ?? process.env.DART_API_KEY ?? "";
  if (!apiKey) throw new Error("[dart] DART_API_KEY 미설정");

  const params = new URLSearchParams({
    crtfc_key: apiKey,
    corp_code: opts.corp_code,
    bsns_year: opts.bsns_year,
    reprt_code: opts.reprt_code,
  });
  const url = `${DART_ENDPOINTS.single_account}?${params.toString()}`;
  const cacheKey = `singleacnt|${opts.corp_code}|${opts.bsns_year}|${opts.reprt_code}`;
  const cached = DART_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data as DartAccountItem[];
  }

  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(DART_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`[dart] HTTP ${res.status} (single_account)`);
  const json = (await res.json()) as { status: string; message: string; list?: DartAccountItem[] };

  if (json.status === "013") {
    DART_CACHE.set(cacheKey, { ts: Date.now(), data: [] });
    return [];
  }
  if (json.status !== "000") {
    throw new Error(`[dart] single_account status=${json.status}: ${json.message}`);
  }
  const list = json.list ?? [];
  DART_CACHE.set(cacheKey, { ts: Date.now(), data: list });
  return list;
}

/** 다중회사 주요계정 (fnlttMultiAcnt) — corp_code 여러 개를 콤마로 1회 호출. */
export async function fetchDartMultiAccount(
  opts: FetchDartAccountOpts & { corp_codes: string[] },
): Promise<DartAccountItem[]> {
  if (!opts.corp_codes || opts.corp_codes.length === 0) {
    throw new z.ZodError([
      { code: "custom", path: ["corp_codes"], message: "corp_codes는 최소 1개" },
    ]);
  }
  for (const c of opts.corp_codes) validateCorpCode(c);
  if (!/^\d{4}$/.test(opts.bsns_year)) {
    throw new z.ZodError([
      { code: "custom", path: ["bsns_year"], message: `bsns_year는 4자리 YYYY (받은 값: ${opts.bsns_year})` },
    ]);
  }
  const apiKey = opts.api_key ?? process.env.DART_API_KEY ?? "";
  if (!apiKey) throw new Error("[dart] DART_API_KEY 미설정");

  const joined = opts.corp_codes.join(",");
  const params = new URLSearchParams({
    crtfc_key: apiKey,
    corp_code: joined,
    bsns_year: opts.bsns_year,
    reprt_code: opts.reprt_code,
  });
  const url = `${DART_ENDPOINTS.multi_account}?${params.toString()}`;
  const cacheKey = `multiacnt|${joined}|${opts.bsns_year}|${opts.reprt_code}`;
  const cached = DART_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data as DartAccountItem[];
  }

  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(DART_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`[dart] HTTP ${res.status} (multi_account)`);
  const json = (await res.json()) as { status: string; message: string; list?: DartAccountItem[] };

  if (json.status === "013") {
    DART_CACHE.set(cacheKey, { ts: Date.now(), data: [] });
    return [];
  }
  if (json.status !== "000") {
    throw new Error(`[dart] multi_account status=${json.status}: ${json.message}`);
  }
  const list = json.list ?? [];
  DART_CACHE.set(cacheKey, { ts: Date.now(), data: list });
  return list;
}

/** 테스트용 주요계정 mock. */
export function _mockDartAccount(overrides: Partial<DartAccountItem> = {}): DartAccountItem {
  return {
    rcept_no: "20251114000001",
    reprt_code: "11014",
    bsns_year: "2025",
    corp_code: "00126955",
    stock_code: "003230",
    fs_div: "CFS",
    fs_nm: "연결재무제표",
    sj_div: "IS",
    sj_nm: "손익계산서",
    account_nm: "매출액",
    thstrm_nm: "제 3 기 3분기",
    thstrm_amount: "632,015,696,590",
    thstrm_add_amount: "1,714,106,512,699",
    frmtrm_amount: "438,969,526,997",
    frmtrm_add_amount: "1,180,000,000,000",
    currency: "KRW",
    ...overrides,
  };
}

// ============================================================
// 회사 기본 정보 조회 (DS002 보조)
// ============================================================
export async function fetchDartCompanyInfo(
  corp_code: string,
  api_key?: string,
): Promise<DartCompanyInfo | null> {
  validateCorpCode(corp_code);
  const apiKey = api_key ?? process.env.DART_API_KEY ?? "";
  if (!apiKey) throw new Error("[dart] DART_API_KEY 미설정");

  const url = `${DART_ENDPOINTS.company_info}?crtfc_key=${apiKey}&corp_code=${corp_code}`;
  const cacheKey = `company|${corp_code}`;

  const cached = DART_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data as DartCompanyInfo | null;
  }

  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(DART_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`[dart] HTTP ${res.status} (company)`);
  const json = (await res.json()) as { status: string; message: string } & Partial<DartCompanyInfo>;

  if (json.status === "013") {
    DART_CACHE.set(cacheKey, { ts: Date.now(), data: null });
    return null;
  }
  if (json.status !== "000") {
    throw new Error(`[dart] company status=${json.status}: ${json.message}`);
  }

  const info: DartCompanyInfo = {
    corp_code: json.corp_code ?? corp_code,
    corp_name: json.corp_name ?? "",
    corp_name_eng: json.corp_name_eng ?? "",
    stock_name: json.stock_name ?? "",
    stock_code: json.stock_code ?? "",
    corp_cls: (json.corp_cls ?? "E") as DartCompanyInfo["corp_cls"],
    ceo_nm: json.ceo_nm ?? "",
    est_dt: json.est_dt ?? "",
    acc_mt: json.acc_mt ?? "",
  };
  DART_CACHE.set(cacheKey, { ts: Date.now(), data: info });
  return info;
}

// ============================================================
// DS004-1 — 대량보유 상황 보고 (majorstock, 5% 룰)
// ============================================================
// 자본시장법 §147 — 어떤 종목 5% 이상 보유자는 *공시 의무*.
// 우리 도구는 *공시된 데이터 조회만*. 예측·해석·"임박" 응답 X.
// ============================================================
export interface FetchDartMajorStockOpts {
  corp_code: string;
  api_key?: string;
}

export async function fetchDartMajorStock(
  opts: FetchDartMajorStockOpts,
): Promise<DartMajorStockItem[]> {
  validateCorpCode(opts.corp_code);

  const apiKey = opts.api_key ?? process.env.DART_API_KEY ?? "";
  if (!apiKey) {
    throw new Error(
      "[dart] DART_API_KEY 미설정. wiki/korea-finance-mcp/api-key-issuance-guide-stock.md Step 1 참조.",
    );
  }

  const url = `${DART_ENDPOINTS.major_stock}?crtfc_key=${apiKey}&corp_code=${opts.corp_code}`;
  const cacheKey = `majorstock|${opts.corp_code}`;

  const cached = DART_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data as DartMajorStockItem[];
  }

  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(DART_TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`[dart] HTTP ${res.status} ${res.statusText} (majorstock)`);
  }
  const json = (await res.json()) as {
    status: string;
    message: string;
    list?: DartMajorStockItem[];
  };

  // INFO-200 패턴 (코드 시그니처 #3) — 데이터 없음 = 빈 배열
  if (json.status === "013") {
    const empty: DartMajorStockItem[] = [];
    DART_CACHE.set(cacheKey, { ts: Date.now(), data: empty });
    return empty;
  }
  if (json.status !== "000") {
    throw new Error(`[dart] majorstock status=${json.status}: ${json.message}`);
  }

  const list = json.list ?? [];
  DART_CACHE.set(cacheKey, { ts: Date.now(), data: list });
  return list;
}

// ============================================================
// DS004-2 — 임원·주요주주 소유 보고 (elestock)
// ============================================================
// 자본시장법 §148·149 — 임원·주요주주(10% 이상) 보유 변동 *공시 의무*.
// 우리 도구는 *공시된 데이터 조회만*. 예측·해석 응답 X.
// ============================================================
export interface FetchDartExecutiveStockOpts {
  corp_code: string;
  api_key?: string;
}

export async function fetchDartExecutiveStock(
  opts: FetchDartExecutiveStockOpts,
): Promise<DartExecutiveStockItem[]> {
  validateCorpCode(opts.corp_code);

  const apiKey = opts.api_key ?? process.env.DART_API_KEY ?? "";
  if (!apiKey) {
    throw new Error("[dart] DART_API_KEY 미설정");
  }

  const url = `${DART_ENDPOINTS.executive_stock}?crtfc_key=${apiKey}&corp_code=${opts.corp_code}`;
  const cacheKey = `elestock|${opts.corp_code}`;

  const cached = DART_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data as DartExecutiveStockItem[];
  }

  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(DART_TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`[dart] HTTP ${res.status} ${res.statusText} (elestock)`);
  }
  const json = (await res.json()) as {
    status: string;
    message: string;
    list?: DartExecutiveStockItem[];
  };

  if (json.status === "013") {
    const empty: DartExecutiveStockItem[] = [];
    DART_CACHE.set(cacheKey, { ts: Date.now(), data: empty });
    return empty;
  }
  if (json.status !== "000") {
    throw new Error(`[dart] elestock status=${json.status}: ${json.message}`);
  }

  const list = json.list ?? [];
  DART_CACHE.set(cacheKey, { ts: Date.now(), data: list });
  return list;
}

// ============================================================
// Sanitize — 가공 분석 키워드 차단 (회귀 st-04 대응)
// ============================================================
/**
 * DART 응답에 *직접 가공 분석 키워드*가 포함될 일은 없으나, *우리 부가 description에*
 * 실수로 들어가는 것 차단. 회귀 #st-04에서 사용.
 */
const FORBIDDEN_ANALYSIS_KEYWORDS = [
  "좋다", "나쁘다", "투자 적합", "투자 부적합", "사야 한다", "팔아야 한다",
  "good buy", "good sell", "investment grade", "junk",
];

export function sanitizeDartAnalysis(text: string): string {
  let cleaned = text;
  for (const kw of FORBIDDEN_ANALYSIS_KEYWORDS) {
    cleaned = cleaned.replace(new RegExp(kw, "gi"), "[분석 제거]");
  }
  return cleaned;
}

// ============================================================
// Mock helper (회귀 테스트용)
// ============================================================
export function _mockDartDisclosure(
  overrides: Partial<DartDisclosureItem> = {},
): DartDisclosureItem {
  return {
    corp_code: "00126380",
    corp_name: "삼성전자",
    stock_code: "005930",
    corp_cls: "Y",
    report_nm: "사업보고서 (2024.12)",
    rcept_no: "20250318000001",
    flr_nm: "삼성전자",
    rcept_dt: "20250318",
    rm: "",
    ...overrides,
  };
}

// ============================================================
// WO-124: corpCode 디렉터리 — 회사명 → corp_code 검색 (search_company용)
//
// 배경: KNOWN_COMPANIES 30개 밖의 회사(예: 삼양식품)는 사용자가 corp_code를
//   수동으로 zip 다운로드해 찾아야 했음. 서버가 corpCode.xml(전체 ~10만 기업)을
//   1회 받아 24h 캐시하면 어떤 회사든 회사명 부분일치로 즉시 해결.
// zero-dep zip 해제: corpCode.zip은 단일 엔트리 — zlib.inflateRawSync로 충분.
// ============================================================

export interface CorpEntry {
  corp_code: string;
  corp_name: string;
  /** 6자리 종목코드 (비상장은 빈 문자열) */
  stock_code: string;
}

/**
 * 단일 엔트리 zip 해제 (corpCode.zip 전용, 의존성 0). 내용을 조각으로 나누어 돌려준다 —
 * 풀면 수십 MB라 한 번에 메모리에 올리면 256MB 운영 기기가 메모리 부족으로 강제 종료된다 (2026-12-27 실측).
 */
export async function* unzipSingleEntry(buf: Buffer): AsyncGenerator<Buffer> {
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error("[dart] zip 형식 아님 (PK 로컬 헤더 없음)");
  }
  const method = buf.readUInt16LE(8);
  const compSize = buf.readUInt32LE(18); // data descriptor 사용 시 0
  const fnLen = buf.readUInt16LE(26);
  const exLen = buf.readUInt16LE(28);
  const start = 30 + fnLen + exLen;
  const data = compSize > 0 ? buf.subarray(start, start + compSize) : buf.subarray(start);

  if (method === 0) {
    if (compSize === 0) throw new Error("[dart] stored + data descriptor 조합 미지원");
    yield data;
    return;
  }
  if (method === 8) {
    // compSize=0(descriptor)이어도 Z_SYNC_FLUSH로 유효 스트림 끝에서 정상 종료
    const inflate = zlib.createInflateRaw({ finishFlush: zlib.constants.Z_SYNC_FLUSH });
    inflate.end(data);
    yield* inflate as AsyncIterable<Buffer>;
    return;
  }
  throw new Error(`[dart] 지원하지 않는 zip 압축 방식: ${method}`);
}

let CORP_DIR_CACHE: { ts: number; entries: CorpEntry[] } | null = null;
/** 받는 중인 요청. 동시에 여러 번 불려도 목록을 한 번만 받는다. */
let CORP_DIR_LOADING: Promise<CorpEntry[]> | null = null;
const CORP_DIR_TTL_MS = 24 * 60 * 60 * 1000; // 24h — corpCode는 일 단위 갱신 자료

/** 테스트 전용 — 캐시 리셋 */
export function _resetCorpDirCache(): void {
  CORP_DIR_CACHE = null;
  CORP_DIR_LOADING = null;
}

export async function loadCorpDirectory(apiKey?: string): Promise<CorpEntry[]> {
  if (CORP_DIR_CACHE && Date.now() - CORP_DIR_CACHE.ts < CORP_DIR_TTL_MS) {
    return CORP_DIR_CACHE.entries;
  }
  const key = apiKey ?? process.env.DART_API_KEY ?? "";
  if (!key) {
    throw new Error("[dart] DART_API_KEY 미설정");
  }
  CORP_DIR_LOADING ??= downloadCorpDirectory(key).finally(() => {
    CORP_DIR_LOADING = null;
  });
  return CORP_DIR_LOADING;
}

async function downloadCorpDirectory(key: string): Promise<CorpEntry[]> {
  const res = await fetch(`${DART_ENDPOINTS.corp_code_xml}?crtfc_key=${key}`, {
    signal: AbortSignal.timeout(DART_FILE_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`[dart] corpCode 다운로드 HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  // 인증키 오류 시 zip이 아니라 XML/JSON 에러 본문이 옴 — 그대로 노출 (추측 금지)
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) {
    const head = buf.subarray(0, 200).toString("utf8").replace(/\s+/g, " ");
    throw new Error(`[dart] corpCode 응답이 zip이 아님 — ${head}`);
  }

  const entries: CorpEntry[] = [];
  const decoder = new StringDecoder("utf8"); // 조각 경계에서 잘린 한글을 이어 붙인다
  let pending = "";
  for await (const chunk of unzipSingleEntry(buf)) {
    pending += decoder.write(chunk);
    const end = pending.lastIndexOf(CORP_ENTRY_END);
    if (end === -1) continue;
    const complete = pending.slice(0, end + CORP_ENTRY_END.length);
    pending = pending.slice(end + CORP_ENTRY_END.length);
    for (const m of complete.matchAll(CORP_ENTRY_RE)) {
      entries.push({
        corp_code: ownCopy(m[1]!),
        corp_name: ownCopy(m[2]!.trim()),
        stock_code: ownCopy(m[3]!.trim()),
      });
    }
  }
  if (entries.length === 0) {
    throw new Error("[dart] corpCode 파싱 0건 — XML 형식 변경 가능성. 추측하지 않음.");
  }
  CORP_DIR_CACHE = { ts: Date.now(), entries };
  return entries;
}

const CORP_ENTRY_END = "</stock_code>";
const CORP_ENTRY_RE =
  /<corp_code>(\d{8})<\/corp_code>\s*<corp_name>([^<]*)<\/corp_name>(?:\s*<corp_eng_name>[^<]*<\/corp_eng_name>)?\s*<stock_code>([^<]*)<\/stock_code>/g;

/** 독립된 문자열로 복사. 잘라 낸 문자열은 원문 전체를 메모리에 붙잡아 둘 수 있다 (V8). */
function ownCopy(s: string): string {
  return Buffer.from(s, "utf8").toString("utf8");
}

/** 회사명 부분일치 검색 — 상장 우선 → 이름 짧은 순(정확 일치 우선) */
export async function searchCorpByName(
  query: string,
  opts: { listed_only?: boolean; limit?: number; api_key?: string } = {},
): Promise<CorpEntry[]> {
  const q = query.replace(/\s+/g, "").toLowerCase();
  const limit = opts.limit ?? 10;
  const listedOnly = opts.listed_only ?? true;
  const entries = await loadCorpDirectory(opts.api_key);
  return entries
    .filter((e) => e.corp_name.replace(/\s+/g, "").toLowerCase().includes(q))
    .filter((e) => !listedOnly || /^\d{6}$/.test(e.stock_code))
    .sort((a, b) => {
      const al = /^\d{6}$/.test(a.stock_code) ? 0 : 1;
      const bl = /^\d{6}$/.test(b.stock_code) ? 0 : 1;
      if (al !== bl) return al - bl;
      if (a.corp_name.length !== b.corp_name.length) return a.corp_name.length - b.corp_name.length;
      return a.corp_name.localeCompare(b.corp_name, "ko");
    })
    .slice(0, limit);
}
