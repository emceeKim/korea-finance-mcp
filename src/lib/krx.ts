/**
 * korea-finance-mcp — KRX OpenAPI 클라이언트 (공공데이터포털 경유)
 *
 * @see https://www.data.go.kr/data/15094808/openapi.do (금융위원회_주식시세정보)
 * @see https://www.data.go.kr/data/15094807/openapi.do (금융위원회_지수시세정보)
 * @see https://www.data.go.kr/data/15094806/openapi.do (금융위원회_증권상품시세정보 — ETF/ETN/ELW, 이 중 ETF만 구현)
 * @see wiki/korea-finance-mcp/stock-api-research.md §2
 * @see wiki/korea-finance-mcp/api-key-issuance-guide-stock.md Step 2
 *
 * ⚠️ **실시간 호가는 영구 배제** (excluded-tools §3.3):
 *   - 증권사 라이선스 + 한국거래소 시세 사용료
 *   - 일반 사용자가 *실시간*으로 매매 의사결정 → 자본시장법 회색지대
 *
 * 갱신 시점: 장 마감 후 *영업일 기준 다음날 오후 1시* 이후. 응답에 `basDt` 명시 필수.
 */

import { z } from "zod";
import { BoundedCache } from "./bounded-cache.js";

// ============================================================
// Base URL + Endpoints (공공데이터포털 경유)
// ============================================================
// 2026-12: 버전 없는 이전 주소(…/1160100/service/…)는 폐기됨 (사유코드 12). 공식 문서의 현재 버전은 V3.
//   서비스명과 기능명 *모두* `_V3`가 붙는다 (주식·지수·ETF 동일).
export const KRX_BASE_URL = "https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V3";

export const KRX_ENDPOINTS = {
  /** 일별 주식시세정보 */
  daily_stock: `${KRX_BASE_URL}/getStockPriceInfo_V3`,
} as const;

// 시장지수는 별도 서비스 (공공데이터포털)
export const KRX_INDEX_BASE_URL = "https://apis.data.go.kr/1160100/GetMarketIndexInfoService_V3";
export const KRX_INDEX_ENDPOINTS = {
  /** 주가지수 시세 (KOSPI, KOSDAQ, KOSPI200 등) */
  index_price: `${KRX_INDEX_BASE_URL}/getStockMarketIndex_V3`,
} as const;

/** 데이터 확인용 공식 페이지 — buildResponse의 source_url. */
export const KRX_STOCK_SOURCE_URL = "https://www.data.go.kr/data/15094808/openapi.do";
export const KRX_INDEX_SOURCE_URL = "https://www.data.go.kr/data/15094807/openapi.do";

const KRX_TIMEOUT_MS = 15_000;
/** 연결 실패·시간 초과·5xx만 재시도 (4xx는 다시 불러도 결과가 같다). */
const KRX_MAX_ATTEMPTS = 3;
const KRX_PAGE_SIZE = 1000;
const KRX_MAX_PAGES = 20;

// ============================================================
// 응답 타입 (공공데이터포털 KRX 응답 그대로)
// ============================================================
export interface KrxStockPriceItem {
  /** 기준일자 YYYYMMDD */
  basDt: string;
  /** 단축코드 (6자리) */
  srtnCd: string;
  /** 표준코드 (ISIN 12자리) */
  isinCd: string;
  /** 종목명 */
  itmsNm: string;
  /** 시장구분 — KOSPI, KOSDAQ, KONEX */
  mrktCtg: "KOSPI" | "KOSDAQ" | "KONEX";
  /** 종가 (항상 존재 — 없으면 응답 오류로 처리) */
  clpr: number;
  /** 전일 대비 */
  vs: number | null;
  /** 등락률 (%) */
  fltRt: number | null;
  /** 시가 */
  mkp: number | null;
  /** 고가 */
  hipr: number | null;
  /** 저가 */
  lopr: number | null;
  /** 거래량 */
  trqu: number | null;
  /** 거래대금 */
  trPrc: number | null;
  /** 상장주식수 */
  lstgStCnt: number | null;
  /** 시가총액 */
  mrktTotAmt: number | null;
}

export interface KrxMarketIndexItem {
  /** 기준일자 YYYYMMDD */
  basDt: string;
  /** 지수명 — "코스피", "코스닥", "코스피 200" 등 */
  idxNm: string;
  /** 지수 분류 */
  idxCsf: string;
  /** 종가 (항상 존재 — 없으면 응답 오류로 처리) */
  clpr: number;
  /** 전일 대비 */
  vs: number | null;
  /** 등락률 % */
  fltRt: number | null;
  /** 시가 */
  mkp: number | null;
  /** 고가 */
  hipr: number | null;
  /** 저가 */
  lopr: number | null;
  /** 거래량 */
  trqu: number | null;
  /** 거래대금 */
  trPrc: number | null;
}

// ============================================================
// 지수 코드 매핑 (사용자 친화 enum → KRX idxNm)
// ============================================================
export const KRX_INDEX_CODES = {
  KOSPI: "코스피",
  KOSDAQ: "코스닥",
  KOSPI200: "코스피200",
} as const;

/** API 조회용 정식 지수명 — idxNm은 *완전 일치* 검색이라 띄어쓰기까지 같아야 한다 ("코스피200"은 0건). */
const KRX_INDEX_QUERY_NAMES: Readonly<Record<KrxIndexCode, string>> = {
  KOSPI: "코스피",
  KOSDAQ: "코스닥",
  KOSPI200: "코스피 200",
};

export type KrxIndexCode = keyof typeof KRX_INDEX_CODES;

// ============================================================
// 캐시 (코드 시그니처 #4)
// ============================================================
const KRX_CACHE = new BoundedCache<unknown>();
const CACHE_TTL_MS = 60 * 60 * 1000; // 1시간 — 일별 데이터라 더 짧을 필요 없음

// ============================================================
// 입력 검증
// ============================================================
export function validateTicker(ticker: string): void {
  if (!/^\d{6}$/.test(ticker)) {
    throw new z.ZodError([
      { code: "custom", path: ["ticker"], message: `ticker는 6자리 숫자 (받은 값: ${ticker})` },
    ]);
  }
}

export function validateKrxYmd(ymd: string, field: string): void {
  if (!/^\d{8}$/.test(ymd)) {
    throw new z.ZodError([
      { code: "custom", path: [field], message: `${field}는 YYYYMMDD 형식 (받은 값: ${ymd})` },
    ]);
  }
}

// ============================================================
// 공통 요청 계층 — 재시도·사유코드·페이지·응답 형식 검사
// ============================================================
type RawItem = Record<string, unknown>;

/** 공공데이터포털 오류 본문(JSON/XML)에서 사유를 뽑는다. 인증키는 본문에 포함되지 않는다. */
export function describeDataGoKrError(body: string): string | undefined {
  const pick = (tag: string): string | undefined =>
    body.match(new RegExp(`"${tag}"\\s*:\\s*"([^"]*)"`))?.[1] ??
    body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1];
  const code = pick("returnReasonCode");
  const reason = [pick("returnAuthMsg"), pick("errMsg")].filter(Boolean).join(" / ");
  if (!code && !reason) return undefined;
  const hint =
    code === "12"
      ? " → API 주소가 바뀌었을 수 있습니다 (운영자 확인 필요)"
      : code === "20" || code === "30" || code === "31"
        ? " → 인증키 또는 활용신청 승인 상태 확인 필요 (운영자)"
        : code === "22"
          ? " → 일일 호출 한도 초과"
          : "";
  return `사유코드 ${code ?? "?"}: ${reason}${hint}`;
}

async function requestText(url: string, label: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    let failure: string;
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(KRX_TIMEOUT_MS),
      });
      const text = await res.text();
      if (res.ok) return text;
      const reason = describeDataGoKrError(text);
      failure = `[krx] HTTP ${res.status} (${label})${reason ? ` — ${reason}` : ""}`;
      if (res.status < 500) throw new KrxRequestError(failure);
    } catch (err) {
      if (err instanceof KrxRequestError) throw err;
      failure =
        err instanceof Error && err.name === "TimeoutError"
          ? `[krx] 응답 시간 초과 (${label}, ${KRX_TIMEOUT_MS / 1000}초)`
          : `[krx] 연결 실패 (${label})`;
    }
    if (attempt >= KRX_MAX_ATTEMPTS) throw new KrxRequestError(failure);
    await new Promise((r) => setTimeout(r, 400 * attempt));
  }
}

class KrxRequestError extends Error {
  override name = "KrxRequestError";
}

interface KrxPage {
  items: RawItem[];
  totalCount: number;
}

function parsePage(text: string, label: string): KrxPage {
  const unexpected = (what: string): KrxRequestError =>
    new KrxRequestError(`[krx] 응답 형식이 예상과 다름 (${label}: ${what})`);

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    const reason = describeDataGoKrError(text);
    throw reason ? new KrxRequestError(`[krx] (${label}) ${reason}`) : unexpected("JSON 아님");
  }
  if (json === null || typeof json !== "object") throw unexpected("객체 아님");
  const outer = json as { response?: unknown };
  const root = (outer.response ?? json) as {
    header?: { resultCode?: string | number; resultMsg?: string };
    body?: { items?: { item?: RawItem[] | RawItem } | RawItem[] | string; totalCount?: number | string };
  };

  const resultCode = String(root.header?.resultCode ?? "00");
  if (resultCode === "03") return { items: [], totalCount: 0 }; // NODATA_ERROR
  if (!/^0+$/.test(resultCode)) {
    throw new KrxRequestError(`[krx] API ${resultCode}: ${root.header?.resultMsg ?? ""}`.trim());
  }
  if (!root.body) {
    const reason = describeDataGoKrError(text);
    throw reason ? new KrxRequestError(`[krx] (${label}) ${reason}`) : unexpected("body 없음");
  }

  const container = root.body.items;
  const raw = Array.isArray(container)
    ? container
    : typeof container === "object" && container !== null
      ? container.item
      : undefined;
  const items = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const totalCount = Number(root.body.totalCount ?? items.length);
  if (items.length === 0 && totalCount > 0) throw unexpected(`totalCount ${totalCount}인데 항목 없음`);
  return { items, totalCount };
}

/** 전 페이지를 모은다. 일부만 받은 채로 돌려주지 않는다. */
async function fetchAllItems(
  endpoint: string,
  query: Record<string, string>,
  label: string,
): Promise<RawItem[]> {
  const all: RawItem[] = [];
  let expected = 0;
  for (let page = 1; page <= KRX_MAX_PAGES; page++) {
    const params = new URLSearchParams({
      ...query,
      resultType: "json",
      numOfRows: String(KRX_PAGE_SIZE),
      pageNo: String(page),
    });
    const { items, totalCount } = parsePage(await requestText(`${endpoint}?${params}`, label), label);
    all.push(...items);
    expected = Math.max(expected, totalCount);
    if (all.length >= expected) return all;
    if (items.length === 0) {
      throw new KrxRequestError(`[krx] ${label} ${expected}건 중 ${all.length}건만 수신 — 다시 시도하세요.`);
    }
  }
  throw new KrxRequestError(`[krx] ${label} 조회 결과가 너무 많습니다. 기간을 줄여 다시 조회하세요.`);
}

function resolveApiKey(override?: string): string {
  // KRX 직접 발급 키 또는 공공데이터포털 키 모두 가능
  const apiKey = override || process.env.KRX_API_KEY || process.env.DATA_GO_KR_API_KEY;
  if (!apiKey) {
    throw new Error(
      "[krx] KRX_API_KEY (또는 DATA_GO_KR_API_KEY) 미설정. wiki/.../api-key-issuance-guide-stock.md Step 2 참조.",
    );
  }
  return apiKey;
}

/** "71,500"·"71500"·71500 → 71500. 빈 값·"-"·숫자 아님 → null (0으로 채우지 않는다). */
function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.replace(/,/g, "").trim();
  if (s === "" || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const toText = (v: unknown): string => (v === undefined || v === null ? "" : String(v).trim());

/** 기준일자·종가는 필수. 없으면 필드명이 바뀐 것이므로 조용히 넘기지 않고 오류로 알린다. */
function requireDateAndClose(raw: RawItem, label: string): { basDt: string; clpr: number } {
  const basDt = toText(raw.basDt);
  const clpr = toNumber(raw.clpr);
  if (!/^\d{8}$/.test(basDt) || clpr === null) {
    throw new KrxRequestError(`[krx] 응답 형식이 예상과 다름 (${label}: basDt/clpr 없음)`);
  }
  return { basDt, clpr };
}

/** endBasDt는 "검색값보다 *작은*" 날짜만 돌려준다(공식 문서) → 종료일을 포함하려면 하루 뒤를 넘긴다. */
function dayAfter(ymd: string): string {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) + 1));
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

/**
 * 조회 기간 기본값 — 종료일은 어제(KRX는 다음 영업일에 갱신), 시작일은 *종료일* 30일 전.
 * 종료일만 지정한 과거 조회도 그 종료일 기준으로 계산한다.
 */
export function resolveKrxRange(start?: string, end?: string): { start: string; end: string } {
  const shift = (ymd: string, days: number): string => {
    const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) + days));
    return d.toISOString().slice(0, 10).replace(/-/g, "");
  };
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const to = end ?? shift(today, -1);
  return { start: start ?? shift(to, -30), end: to };
}

/** "20261223" → ISO 8601 (응답 기준일). */
export const krxDateToIso = (ymd: string): string =>
  `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}T00:00:00Z`;

const inRange = (basDt: string, opts: { bgnDt: string; endDt: string }): boolean =>
  basDt >= opts.bgnDt && basDt <= opts.endDt;

function readCache<T>(key: string): T | undefined {
  const cached = KRX_CACHE.get(key);
  return cached && Date.now() - cached.ts < CACHE_TTL_MS ? (cached.data as T) : undefined;
}

// ============================================================
// 일별 주식시세 조회
// ============================================================
export interface FetchKrxStockOpts {
  ticker: string;       // 6자리
  bgnDt: string;        // YYYYMMDD (포함)
  endDt: string;        // YYYYMMDD (포함)
  api_key?: string;     // 우선순위: opts > process.env.KRX_API_KEY
}

export async function fetchKrxStockPrice(
  opts: FetchKrxStockOpts,
): Promise<KrxStockPriceItem[]> {
  validateTicker(opts.ticker);
  validateKrxYmd(opts.bgnDt, "bgnDt");
  validateKrxYmd(opts.endDt, "endDt");
  const serviceKey = resolveApiKey(opts.api_key);

  const cacheKey = `stock|${opts.ticker}|${opts.bgnDt}|${opts.endDt}`;
  const cached = readCache<KrxStockPriceItem[]>(cacheKey);
  if (cached) return cached;

  const raws = await fetchAllItems(
    KRX_ENDPOINTS.daily_stock,
    { serviceKey, likeSrtnCd: opts.ticker, beginBasDt: opts.bgnDt, endBasDt: dayAfter(opts.endDt) },
    "stock",
  );
  const list = raws
    .map((raw): KrxStockPriceItem => ({
      ...requireDateAndClose(raw, "stock"),
      srtnCd: toText(raw.srtnCd),
      isinCd: toText(raw.isinCd),
      itmsNm: toText(raw.itmsNm),
      mrktCtg: toText(raw.mrktCtg) as KrxStockPriceItem["mrktCtg"],
      vs: toNumber(raw.vs),
      fltRt: toNumber(raw.fltRt),
      mkp: toNumber(raw.mkp),
      hipr: toNumber(raw.hipr),
      lopr: toNumber(raw.lopr),
      trqu: toNumber(raw.trqu),
      trPrc: toNumber(raw.trPrc),
      lstgStCnt: toNumber(raw.lstgStCnt),
      mrktTotAmt: toNumber(raw.mrktTotAmt),
    }))
    .filter((item) => inRange(item.basDt, opts));
  KRX_CACHE.set(cacheKey, { ts: Date.now(), data: list });
  return list;
}

// ============================================================
// 시장지수 조회
// ============================================================
export interface FetchKrxIndexOpts {
  index_code: KrxIndexCode;
  bgnDt: string;
  endDt: string;
  api_key?: string;
}

export async function fetchKrxMarketIndex(
  opts: FetchKrxIndexOpts,
): Promise<KrxMarketIndexItem[]> {
  validateKrxYmd(opts.bgnDt, "bgnDt");
  validateKrxYmd(opts.endDt, "endDt");

  const idxNm = KRX_INDEX_QUERY_NAMES[opts.index_code];
  if (!idxNm) {
    throw new z.ZodError([
      { code: "custom", path: ["index_code"], message: `index_code는 KOSPI/KOSDAQ/KOSPI200 (받은 값: ${opts.index_code})` },
    ]);
  }
  const serviceKey = resolveApiKey(opts.api_key);

  const cacheKey = `index|${opts.index_code}|${opts.bgnDt}|${opts.endDt}`;
  const cached = readCache<KrxMarketIndexItem[]>(cacheKey);
  if (cached) return cached;

  const raws = await fetchAllItems(
    KRX_INDEX_ENDPOINTS.index_price,
    { serviceKey, idxNm, beginBasDt: opts.bgnDt, endBasDt: dayAfter(opts.endDt) },
    "index",
  );
  const list = raws
    .map((raw): KrxMarketIndexItem => ({
      ...requireDateAndClose(raw, "index"),
      idxNm: toText(raw.idxNm),
      idxCsf: toText(raw.idxCsf),
      vs: toNumber(raw.vs),
      fltRt: toNumber(raw.fltRt),
      mkp: toNumber(raw.mkp),
      hipr: toNumber(raw.hipr),
      lopr: toNumber(raw.lopr),
      trqu: toNumber(raw.trqu),
      trPrc: toNumber(raw.trPrc),
    }))
    .filter((item) => inRange(item.basDt, opts));
  KRX_CACHE.set(cacheKey, { ts: Date.now(), data: list });
  return list;
}

/** 캐시 비우기 (테스트용). */
export function clearKrxCache(): void {
  KRX_CACHE.clear();
}

// ============================================================
// ETF 시세 조회 (금융위원회_증권상품시세정보 15094806)
//   개별주식(15094808)과 **별개 서비스** — get_stock_price에 ETF 티커를 넣으면 0건만 나온다
//   (2026-07-25 실측, KODEX 200 069500). ETF/ETN/ELW 3개 기능 중 ETF만 구현.
// ============================================================
export const KRX_ETF_BASE_URL = "https://apis.data.go.kr/1160100/GetSecuritiesProductInfoService_V3";
export const KRX_ETF_ENDPOINTS = {
  /** ETF 일별 시세 */
  etf_price: `${KRX_ETF_BASE_URL}/getETFPriceInfo_V3`,
} as const;
export const KRX_ETF_SOURCE_URL = "https://www.data.go.kr/data/15094806/openapi.do";

export interface KrxEtfPriceItem {
  /** 기준일자 YYYYMMDD */
  basDt: string;
  /** 단축코드 (6자리) */
  srtnCd: string;
  /** 표준코드 (ISIN 12자리) */
  isinCd: string;
  /** 종목명 */
  itmsNm: string;
  /** 종가 (항상 존재 — 없으면 응답 오류로 처리) */
  clpr: number;
  /** 전일 대비 */
  vs: number | null;
  /** 등락률 (%) */
  fltRt: number | null;
  /** 순자산가치(NAV) — ETF 고유 지표. 괴리율(clpr vs nav) 판단에 사용 가능 */
  nav: number | null;
  /** 시가 */
  mkp: number | null;
  /** 고가 */
  hipr: number | null;
  /** 저가 */
  lopr: number | null;
  /** 거래량 */
  trqu: number | null;
  /** 거래대금 */
  trPrc: number | null;
  /** 시가총액 */
  mrktTotAmt: number | null;
  /** 순자산총액 */
  nPptTotAmt: number | null;
  /** 상장좌수 */
  stLstgCnt: number | null;
  /** 기초지수 지수명 (예: "코스피 200") — 이 ETF가 추종하는 지수 */
  bssIdxIdxNm: string;
  /** 기초지수 종가 */
  bssIdxClpr: number | null;
}

export async function fetchKrxEtfPrice(
  opts: FetchKrxStockOpts,
): Promise<KrxEtfPriceItem[]> {
  validateTicker(opts.ticker);
  validateKrxYmd(opts.bgnDt, "bgnDt");
  validateKrxYmd(opts.endDt, "endDt");
  const serviceKey = resolveApiKey(opts.api_key);

  const cacheKey = `etf|${opts.ticker}|${opts.bgnDt}|${opts.endDt}`;
  const cached = readCache<KrxEtfPriceItem[]>(cacheKey);
  if (cached) return cached;

  const raws = await fetchAllItems(
    KRX_ETF_ENDPOINTS.etf_price,
    { serviceKey, likeSrtnCd: opts.ticker, beginBasDt: opts.bgnDt, endBasDt: dayAfter(opts.endDt) },
    "etf",
  );
  const list = raws
    .map((raw): KrxEtfPriceItem => ({
      ...requireDateAndClose(raw, "etf"),
      srtnCd: toText(raw.srtnCd),
      isinCd: toText(raw.isinCd),
      itmsNm: toText(raw.itmsNm),
      vs: toNumber(raw.vs),
      fltRt: toNumber(raw.fltRt),
      nav: toNumber(raw.nav),
      mkp: toNumber(raw.mkp),
      hipr: toNumber(raw.hipr),
      lopr: toNumber(raw.lopr),
      trqu: toNumber(raw.trqu),
      trPrc: toNumber(raw.trPrc),
      mrktTotAmt: toNumber(raw.mrktTotAmt),
      nPptTotAmt: toNumber(raw.nPptTotAmt),
      stLstgCnt: toNumber(raw.stLstgCnt),
      bssIdxIdxNm: toText(raw.bssIdxIdxNm),
      bssIdxClpr: toNumber(raw.bssIdxClpr),
    }))
    .filter((item) => inRange(item.basDt, opts));
  KRX_CACHE.set(cacheKey, { ts: Date.now(), data: list });
  return list;
}

// ============================================================
// Sanitize — 실시간/현재가 키워드 차단 (회귀 st-06 대응)
// ============================================================
const FORBIDDEN_REALTIME_KEYWORDS = [
  "실시간", "현재가", "지금 가격", "라이브",
  "realtime", "live price", "current price now",
];

export function sanitizeKrxRealtime(text: string): string {
  let cleaned = text;
  for (const kw of FORBIDDEN_REALTIME_KEYWORDS) {
    cleaned = cleaned.replace(new RegExp(kw, "gi"), "[일별 데이터, 실시간 X]");
  }
  return cleaned;
}

// ============================================================
// Mock helpers (회귀 테스트용)
// ============================================================
export function _mockKrxStock(
  overrides: Partial<KrxStockPriceItem> = {},
): KrxStockPriceItem {
  return {
    basDt: "20260523",
    srtnCd: "005930",
    isinCd: "KR7005930003",
    itmsNm: "삼성전자",
    mrktCtg: "KOSPI",
    clpr: 80000,
    vs: 500,
    fltRt: 0.63,
    mkp: 79500,
    hipr: 80500,
    lopr: 79300,
    trqu: 15000000,
    trPrc: 1200000000000,
    lstgStCnt: 5969782550,
    mrktTotAmt: 477582604000000,
    ...overrides,
  };
}

export function _mockKrxEtf(
  overrides: Partial<KrxEtfPriceItem> = {},
): KrxEtfPriceItem {
  return {
    basDt: "20260523",
    srtnCd: "069500",
    isinCd: "KR7069500007",
    itmsNm: "KODEX 200",
    clpr: 36500,
    vs: 120,
    fltRt: 0.33,
    nav: 36480.55,
    mkp: 36400,
    hipr: 36600,
    lopr: 36350,
    trqu: 3200000,
    trPrc: 116800000000,
    mrktTotAmt: 6800000000000,
    nPptTotAmt: 6795000000000,
    stLstgCnt: 186000000,
    bssIdxIdxNm: "코스피 200",
    bssIdxClpr: 365.12,
    ...overrides,
  };
}

export function _mockKrxIndex(
  overrides: Partial<KrxMarketIndexItem> = {},
): KrxMarketIndexItem {
  return {
    basDt: "20260523",
    idxNm: "코스피",
    idxCsf: "KOSPI시리즈",
    clpr: 2580.5,
    vs: 12.3,
    fltRt: 0.48,
    mkp: 2570.2,
    hipr: 2585.0,
    lopr: 2568.5,
    trqu: 450000000,
    trPrc: 7800000000000,
    ...overrides,
  };
}
