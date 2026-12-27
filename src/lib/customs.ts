/**
 * 관세청 수출입실적 API 클라이언트 (data.go.kr, 제공기관 1220000)
 *
 * 감쌀 API: 관세청_품목별 국가별 수출입실적(GW) getNitemtradeList
 * 참고 구현(검증됨): export-import-data/collectors/customs_trade.py · test_customs_api.py
 *
 * ★ 인증키 필수 규약 (양보 불가):
 *   - DATA_GO_KR_API_KEY 는 **Decoding(일반) 키**여야 한다.
 *   - Encoding 키를 쓰면 우리가 URL 인코딩을 한 번 더 얹어 *이중 인코딩*이 되고,
 *     data.go.kr WAF가 차단한다. (2026-07 실측)
 *   - 따라서 여기서는 serviceKey를 **딱 한 번만** 인코딩한다 (URLSearchParams).
 *
 * ★ 단위 확정 (검증됨, HS 8542 총계 2025.05 = $11.5B → 한국 반도체 수출 실측 일치):
 *   - expDlr = USD(달러), expWgt = kg. (impDlr/impWgt 동일 단위)
 *
 * 동작 특성:
 *   - HS 4자리로 질의하면 6자리 상세행을 반환한다.
 *   - 총계행은 year='총계' · hsCd='-'(또는 빈 값).
 *   - cntyCd 생략 시 국가별 전체행 + 총계행을 반환한다.
 *
 * @see wiki/korea-finance-mcp/tools-spec.md
 * @see CONTRIBUTING.md §환각 방지 5규칙
 */

import { BoundedCache } from "./bounded-cache.js";

// ============================================================
// 상수
// ============================================================
export const CUSTOMS_ENDPOINT =
  "https://apis.data.go.kr/1220000/nitemtrade/getNitemtradeList";
/** data.go.kr 문서(사용자 검증용) — buildResponse의 source_url. */
export const CUSTOMS_SOURCE_URL =
  "https://www.data.go.kr/data/3040461/openapi.do";
export const CUSTOMS_FETCH_TIMEOUT_MS = 10000;
export const CUSTOMS_NUM_OF_ROWS = 1000;
/** 네트워크/타임아웃/5xx 최대 재시도 횟수 (총 시도 = 1 + 재시도). 요청서: "최대 4회 재시도". */
export const CUSTOMS_MAX_RETRIES = 4;
/** 연속 월 순회 호출 사이 지연 (rate limit·일일 한도 배려). */
export const CUSTOMS_INTER_CALL_DELAY_MS = 300;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1시간 (일일 한도 절약)

// ============================================================
// 에러 타입 — 일일 트래픽 한도 초과 (resultCode 22 / LIMITED_NUMBER_OF_SERVICE_REQUESTS)
// ============================================================
export class CustomsLimitError extends Error {
  readonly code = "CUSTOMS_DAILY_LIMIT" as const;
  constructor(message = "관세청 API 일일 트래픽 한도 초과 (개발계정). 내일 재시도하거나 로컬 배치로 백필하세요.") {
    super(message);
    this.name = "CustomsLimitError";
  }
}

// ============================================================
// 타입
// ============================================================
export interface CustomsTradeRow {
  /** 상세행=응답 hsCd(6자리) / 총계행=질의 HS. */
  hs_code: string;
  /** 총계행='ALL' / 상세행=statCd(국가 2자리). */
  country: string;
  /** 품목명 한글 (statKor). 없을 수 있음. */
  stat_kor: string;
  /** 수출금액 USD. */
  exp_dlr: number;
  /** 수출중량 kg. */
  exp_wgt: number;
  /** 수입금액 USD. */
  imp_dlr: number;
  /** 수입중량 kg. */
  imp_wgt: number;
  /** 총계행 여부 (year='총계' 또는 hsCd 빈 값/'-'). */
  is_total: boolean;
}

export interface FetchCustomsOptions {
  /** HS 부호 (2/4/6/10자리). */
  hs: string;
  /** 조회월 (YYYYMM). strtYymm=endYymm=이 값으로 질의 (year 모호성 회피). */
  ym: string;
  /** 국가코드 2자리 (예: 'US','CN'). 생략 시 전체 국가 + 총계. */
  country?: string;
  /** 인증키 오버라이드 (기본: process.env.DATA_GO_KR_API_KEY). ★Decoding 키. */
  api_key?: string;
}

// ============================================================
// 검증
// ============================================================
export function validateHs(hs: string): void {
  if (!/^(\d{2}|\d{4}|\d{6}|\d{10})$/.test(hs)) {
    throw new Error(`[customs] hs는 2·4·6·10자리 숫자여야 합니다 (입력: "${hs}"). 예: 8542(4자리) / 854232(6자리)`);
  }
}

export function validateYm(ym: string): void {
  if (!/^\d{6}$/.test(ym)) {
    throw new Error(`[customs] 연월은 YYYYMM 6자리여야 합니다 (입력: "${ym}"). 예: 202505`);
  }
  const mm = Number(ym.slice(4, 6));
  if (mm < 1 || mm > 12) {
    throw new Error(`[customs] 월(MM)이 01~12 범위를 벗어났습니다 (입력: "${ym}").`);
  }
}

export function validateCountry(country: string): void {
  if (!/^[A-Za-z]{2}$/.test(country)) {
    throw new Error(`[customs] 국가코드는 영문 2자리여야 합니다 (입력: "${country}"). 예: US, CN, JP`);
  }
}

// ============================================================
// 월 순회 헬퍼 (start~end 포함, YYYYMM)
// ============================================================
export function monthsInclusive(startYm: string, endYm: string): string[] {
  validateYm(startYm);
  validateYm(endYm);
  if (Number(startYm) > Number(endYm)) {
    throw new Error(`[customs] start_ym(${startYm})가 end_ym(${endYm})보다 큽니다.`);
  }
  const out: string[] = [];
  let y = Number(startYm.slice(0, 4));
  let m = Number(startYm.slice(4, 6));
  const ey = Number(endYm.slice(0, 4));
  const em = Number(endYm.slice(4, 6));
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

// ============================================================
// 숫자 파싱 — 콤마 제거, 빈 값/'-'/공백 → 0. 추측 금지(원문 그대로 정규화만).
// ============================================================
function parseNum(raw: string | undefined): number {
  if (raw === undefined) return 0;
  const s = raw.replace(/,/g, "").trim();
  if (s === "" || s === "-") return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

// ============================================================
// URL 빌더 — ★단일 인코딩 (테스트 가능하도록 export)
//   URLSearchParams는 serviceKey의 '+','/','=' 를 정확히 1회 인코딩한다 (%2B,%2F,%3D).
//   Decoding 키에는 리터럴 '%'가 없으므로 이중 인코딩이 발생하지 않는다.
// ============================================================
export function buildCustomsUrl(
  apiKey: string,
  opts: { hs: string; ym: string; country?: string },
): string {
  const params = new URLSearchParams({
    serviceKey: apiKey,
    strtYymm: opts.ym,
    endYymm: opts.ym,
    hsSgn: opts.hs,
    numOfRows: String(CUSTOMS_NUM_OF_ROWS),
    pageNo: "1",
  });
  if (opts.country) params.set("cntyCd", opts.country.toUpperCase());
  return `${CUSTOMS_ENDPOINT}?${params.toString()}`;
}

// ============================================================
// fetch (타임아웃)
// ============================================================
/** 제한 시간은 본문을 다 받을 때까지 적용된다. */
function fetchOnceWithTimeout(url: string): Promise<Response> {
  return fetch(url, {
    signal: AbortSignal.timeout(CUSTOMS_FETCH_TIMEOUT_MS),
    headers: { "User-Agent": "korea-finance-mcp/customs" },
  });
}

// ============================================================
// XML <item> 파서 (realestate.ts WO-122 패턴 — 래퍼 벗기고 내부만 파싱)
// ============================================================
function parseItems(xml: string): Record<string, string>[] {
  const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
  const out: Record<string, string>[] = [];
  for (const block of itemMatches) {
    const inner = block.slice("<item>".length, -"</item>".length);
    const fields = inner.match(/<([^>\s/]+)>([\s\S]*?)<\/\1>/g) ?? [];
    const raw: Record<string, string> = {};
    for (const f of fields) {
      const m = f.match(/<([^>\s/]+)>([\s\S]*?)<\/\1>/);
      if (m?.[1] !== undefined && m[2] !== undefined) raw[m[1]] = m[2].trim();
    }
    out.push(raw);
  }
  return out;
}

// ============================================================
// 캐시
// ============================================================
/**
 * HTTP 200 본문의 결과코드 판정. 정상 코드(00)가 확인되지 않으면 모두 오류로 알린다 —
 * 인증키 오류(returnReasonCode)나 점검 안내 페이지가 "실적 없음"으로 보이지 않게.
 */
function assertCustomsOk(body: string, label: string): void {
  const code = body.match(/<(?:resultCode|returnReasonCode)>([^<]*)</)?.[1]?.trim();
  if (code === "22" || /LIMITED_NUMBER_OF_SERVICE_REQUESTS/i.test(body)) throw new CustomsLimitError();
  if (!code) throw new Error(`[${label}] 응답 형식이 예상과 다름 (결과코드 없음)`);
  if (/^0+$/.test(code)) return;
  const reason = body.match(/<(?:returnAuthMsg|resultMsg)>([^<]*)</)?.[1]?.trim() ?? "";
  throw new Error(`[${label}] resultCode=${code} ${reason}`.trim());
}

const CUSTOMS_CACHE = new BoundedCache<CustomsTradeRow[]>();

// ============================================================
// 핵심: 단일 (hs, ym[, country]) 호출 → 파싱 → CustomsTradeRow[]
// ============================================================
export async function fetchCustomsTrade(opts: FetchCustomsOptions): Promise<CustomsTradeRow[]> {
  validateHs(opts.hs);
  validateYm(opts.ym);
  if (opts.country) validateCountry(opts.country);

  const cacheKey = `${opts.hs}|${opts.ym}|${opts.country ?? "*"}`;
  const cached = CUSTOMS_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const apiKey = opts.api_key ?? process.env.DATA_GO_KR_API_KEY ?? "";
  if (!apiKey) {
    throw new Error(
      "[customs] DATA_GO_KR_API_KEY 미설정. korea-finance-mcp/.env에 ★Decoding(일반) 키를 넣으세요.",
    );
  }

  const url = buildCustomsUrl(apiKey, opts);

  // 네트워크/타임아웃/5xx 재시도 (4xx·서비스 로직 에러는 재시도 무의미 → 즉시 전파)
  let body = "";
  let lastErr: unknown;
  for (let attempt = 0; attempt <= CUSTOMS_MAX_RETRIES; attempt++) {
    try {
      const res = await fetchOnceWithTimeout(url);
      if (res.status >= 500) {
        throw new Error(`[customs] HTTP ${res.status}`);
      }
      if (!res.ok) {
        // 4xx는 재시도 무의미
        throw new Error(`[customs] HTTP ${res.status} (재시도 불가)`);
      }
      body = await res.text();
      lastErr = undefined;
      break;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/재시도 불가/.test(msg)) throw err; // 4xx 즉시 전파
      if (attempt === CUSTOMS_MAX_RETRIES) throw err;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1))); // 점증 backoff
    }
  }
  if (lastErr) throw lastErr;

  assertCustomsOk(body, "customs");

  const rows: CustomsTradeRow[] = [];
  for (const d of parseItems(body)) {
    const isTotal = d.year === "총계" || d.hsCd === "" || d.hsCd === "-" || d.hsCd === undefined;
    rows.push({
      hs_code: isTotal ? opts.hs : (d.hsCd || opts.hs),
      country: isTotal ? "ALL" : (d.statCd || "ALL"),
      stat_kor: d.statKor ?? "",
      exp_dlr: parseNum(d.expDlr),
      exp_wgt: parseNum(d.expWgt),
      imp_dlr: parseNum(d.impDlr),
      imp_wgt: parseNum(d.impWgt),
      is_total: isTotal,
    });
  }

  CUSTOMS_CACHE.set(cacheKey, { ts: Date.now(), data: rows });
  return rows;
}

/** 월 순회 호출 사이 지연 (테스트에서 vi.mock으로 0ms 대체 가능). */
export async function customsRateLimitDelay(): Promise<void> {
  await new Promise((r) => setTimeout(r, CUSTOMS_INTER_CALL_DELAY_MS));
}

/** 테스트용 mock row 생성기 (realestate _mockRtmsTrade 패턴). */
export function _mockCustomsRow(overrides: Partial<CustomsTradeRow> = {}): CustomsTradeRow {
  return {
    hs_code: "854232",
    country: "US",
    stat_kor: "메모리",
    exp_dlr: 1_000_000,
    exp_wgt: 500,
    imp_dlr: 200_000,
    imp_wgt: 100,
    is_total: false,
    ...overrides,
  };
}

// ============================================================
// 시군구별 품목별 수출입실적 (요청 #1) — data.go.kr 1220000 sigunguperprlstperacrs
//   ★ 시도(sidoCd) 지정 → 그 안 시군구(sggNm)별 분해. HsSgn은 6단위. 중량 없음(금액·건수만).
//   ★ 단위: expUsdAmt는 '천USD' 추정(밀양 190230 2025.05=32,451 ≈ $32.45M). get_trade_by_hs(전국 raw USD)와 교차검증 권장.
//   지역 귀속: 수출=제조장소 우편번호 기준 → 밀양공장 생산분이 밀양시로 잡힘(kill-switch 검증됨).
// ============================================================
export const SIGUNGU_ENDPOINT =
  "https://apis.data.go.kr/1220000/sigunguperprlstperacrs/getSigunguPerPrlstPerAcrs";
export const SIGUNGU_SOURCE_URL = "https://www.data.go.kr/data/15134343/openapi.do";

/** 전남광주통합특별시(12) 출범 월. 관세청 공지: 이 달부터 새 코드, 이전 달은 옛 코드(광주 29·전남 46)로 조회. */
const JEONNAM_GWANGJU_FROM_YM = "202607";

/** 행정표준 시도코드(2자리) → 명칭. */
export const KNOWN_SIDO: Record<string, string> = {
  "11": "서울특별시", "12": "전남광주통합특별시", "26": "부산광역시", "27": "대구광역시", "28": "인천광역시",
  "29": "광주광역시", "30": "대전광역시", "31": "울산광역시", "36": "세종특별자치시", "41": "경기도",
  "43": "충청북도", "44": "충청남도", "46": "전라남도", "47": "경상북도", "48": "경상남도",
  "50": "제주특별자치도", "51": "강원특별자치도", "52": "전북특별자치도",
};
const SIDO_NAME_TO_CODE: Record<string, string> = {
  "전남광주": "12", "광주전남": "12",
  "서울": "11", "부산": "26", "대구": "27", "인천": "28", "광주": "29", "대전": "30", "울산": "31",
  "세종": "36", "경기": "41", "강원": "51", "충북": "43", "충남": "44", "전북": "52", "전남": "46",
  "경북": "47", "경남": "48", "제주": "50", "전라북도": "52",
};
/** 폐지된 시도코드 → 현재 코드. 관세청은 옛 코드에 "존재하지 않는 시도코드" 오류를 준다 (2026-12-27 실측). */
const RETIRED_SIDO: Record<string, string> = { "42": "51", "45": "52" };

/** 시도 입력(2자리 코드 또는 이름) → 코드. */
export function resolveSidoCode(sido: string): string {
  const s = sido.replace(/\s+/g, "");
  if (/^\d{2}$/.test(s)) {
    const code = RETIRED_SIDO[s] ?? s;
    if (!KNOWN_SIDO[code]) throw new Error(`[sigungu] 알 수 없는 시도코드 "${s}" (예: 48=경남)`);
    return code;
  }
  if (SIDO_NAME_TO_CODE[s]) return SIDO_NAME_TO_CODE[s];        // 약칭(경남·서울)
  for (const [code, name] of Object.entries(KNOWN_SIDO)) {      // 정식명(경상남도)
    if (name === s) return code;
  }
  for (const [abbr, code] of Object.entries(SIDO_NAME_TO_CODE)) { // 약칭 접두(경남도 등)
    if (s.startsWith(abbr)) return code;
  }
  throw new Error(`[sigungu] 시도 인식 불가: "${sido}". 2자리 코드(예: 48) 또는 이름(예: 경남/경상남도) 사용.`);
}

/**
 * 그 달에 실제로 조회할 시도코드와, 응답에서 남길 시군구 조건.
 * 광주·전남은 2026-07부터 한 시도(12)로 합쳐졌으므로 옛 광주(자치구)와 옛 전남(시·군)을 이름 끝 글자로 나눈다.
 */
export function sidoQueryFor(sidoCode: string, ym: string): { code: string; keep: (sggNm: string) => boolean } {
  const all = (): boolean => true;
  if (ym >= JEONNAM_GWANGJU_FROM_YM) {
    if (sidoCode === "29") return { code: "12", keep: (nm) => nm.trim().endsWith("구") };
    if (sidoCode === "46") return { code: "12", keep: (nm) => !nm.trim().endsWith("구") };
  } else if (sidoCode === "12") {
    throw new Error(
      `[sigungu] 전남광주통합특별시는 2026년 7월부터 조회할 수 있습니다. ${ym}은(는) 광주 또는 전남으로 나누어 조회하세요.`,
    );
  }
  return { code: sidoCode, keep: all };
}

/**
 * 시군구 이름 필터. 시도 이름은 빼고 비교한다 —
 * "전남광주통합특별시 여수시"가 "광주" 검색에 걸리지 않게. 시도까지 적은 입력("경상남도 밀양")은 전체 이름과 비교한다.
 */
export function matchesSigungu(sggNm: string, filter: string): boolean {
  const f = filter.trim();
  const local = sggNm.trim().replace(/^\S+\s+/, "");
  return local.includes(f) || (/\s/.test(f) && sggNm.includes(f));
}

export interface SigunguTradeRow {
  sgg_nm: string;         // 시군구명 (예: "경상남도 밀양시")
  hs_code: string;        // 6자리
  product_nm: string;     // korePrlstNm (한글 품목명)
  period: string;         // priodTitle (예: "2025.05")
  exp_usd_thousand: number; // expUsdAmt (★천USD 추정)
  imp_usd_thousand: number;
  exp_cnt: number;
  imp_cnt: number;
  trade_balance_thousand: number; // cmtrBlncAmt
}

/** 단일 (sido, hs6, ym) 호출 → 시군구별 행. customs 내부 헬퍼(parseItems/parseNum/fetchOnceWithTimeout) 재사용. */
export async function fetchSigunguTrade(opts: {
  sido_code: string;
  hs6: string;
  ym: string;
  api_key?: string;
}): Promise<SigunguTradeRow[]> {
  validateYm(opts.ym);
  const apiKey = opts.api_key ?? process.env.DATA_GO_KR_API_KEY ?? "";
  if (!apiKey) {
    throw new Error("[sigungu] DATA_GO_KR_API_KEY 미설정 (★Decoding 키).");
  }
  const params = new URLSearchParams({
    serviceKey: apiKey,
    strtYymm: opts.ym,
    endYymm: opts.ym,
    HsSgn: opts.hs6,
    sidoCd: opts.sido_code,
    numOfRows: String(CUSTOMS_NUM_OF_ROWS),
    pageNo: "1",
  });
  const url = `${SIGUNGU_ENDPOINT}?${params.toString()}`;

  let body = "";
  for (let attempt = 0; attempt <= CUSTOMS_MAX_RETRIES; attempt++) {
    try {
      const res = await fetchOnceWithTimeout(url);
      if (res.status >= 500) throw new Error(`[sigungu] HTTP ${res.status}`);
      if (!res.ok) throw new Error(`[sigungu] HTTP ${res.status} (재시도 불가)`);
      body = await res.text();
      break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/재시도 불가/.test(msg)) throw err;
      if (attempt === CUSTOMS_MAX_RETRIES) throw err;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }

  assertCustomsOk(body, "sigungu");

  const rows: SigunguTradeRow[] = [];
  for (const d of parseItems(body)) {
    rows.push({
      sgg_nm: d.sggNm ?? "",
      hs_code: d.hsSgn || opts.hs6,
      product_nm: d.korePrlstNm ?? "",
      period: d.priodTitle ?? opts.ym,
      exp_usd_thousand: parseNum(d.expUsdAmt),
      imp_usd_thousand: parseNum(d.impUsdAmt),
      exp_cnt: parseNum(d.expCnt),
      imp_cnt: parseNum(d.impCnt),
      trade_balance_thousand: parseNum(d.cmtrBlncAmt),
    });
  }
  return rows;
}

export function _mockSigunguRow(overrides: Partial<SigunguTradeRow> = {}): SigunguTradeRow {
  return {
    sgg_nm: "경상남도 밀양시",
    hs_code: "190230",
    product_nm: "그 밖의 파스타",
    period: "2025.05",
    exp_usd_thousand: 32451,
    imp_usd_thousand: 112,
    exp_cnt: 439,
    imp_cnt: 5,
    trade_balance_thousand: 32446,
    ...overrides,
  };
}
