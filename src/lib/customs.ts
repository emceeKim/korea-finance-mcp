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
async function fetchOnceWithTimeout(url: string): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CUSTOMS_FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "korea-finance-mcp/customs" },
    });
  } finally {
    clearTimeout(timer);
  }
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
const CUSTOMS_CACHE = new Map<string, { ts: number; data: CustomsTradeRow[] }>();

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

  // resultCode 판정 (검증된 python 로직 포팅)
  const rcMatch = body.match(/<resultCode>([^<]*)<\/resultCode>/);
  const code = rcMatch?.[1]?.trim() ?? "00";
  if (code === "22" || /LIMITED_NUMBER_OF_SERVICE_REQUESTS/i.test(body)) {
    throw new CustomsLimitError();
  }
  if (code !== "00" && code !== "0") {
    const msgMatch = body.match(/<resultMsg>([^<]*)<\/resultMsg>/);
    throw new Error(`[customs] resultCode=${code} ${msgMatch?.[1]?.trim() ?? ""}`.trim());
  }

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
