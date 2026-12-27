/**
 * 한국부동산원 R-ONE API 클라이언트 (주택가격지수 + 전세가율)
 *
 * @see wiki/korea-finance-mcp/realestate-api-research.md §2
 * @see wiki/korea-finance-mcp/api-key-issuance-guide-realestate.md Step 4
 *
 * 양보 불가 (decisions/realestate-data-policy):
 * - KNOWN_REGIONS_RONE 정적 사전만 (추측 금지, WO-018)
 * - 지역 번호(CLS_ID)는 통계표마다 달라 하드코딩하지 않는다. 지역 *이름*(CLS_FULLNM)으로 찾고 응답에서 다시 확인한다.
 * - 인증키 없으면 *샘플 10건만* 반환 — 운영은 반드시 인증키 설정
 */

import { z } from "zod";
import { BoundedCache } from "./bounded-cache.js";

/**
 * 지역 alias → R-ONE 분류명. rone_name은 CLS_FULLNM의 마지막 조각, parent는 상위 경로에 있어야 하는 조각.
 * (예: "서울>강남지역>동남권>강남구" → rone_name "강남구", parent "서울")
 */
export const KNOWN_REGIONS_RONE: Record<string, {
  rone_name: string;
  parent?: string;
  name_ko: string;
  name_en: string;
}> = {
  national: { rone_name: "전국", name_ko: "전국", name_en: "National" },
  seoul: { rone_name: "서울", name_ko: "서울특별시", name_en: "Seoul" },
  gangnam: { rone_name: "강남구", parent: "서울", name_ko: "서울특별시 강남구", name_en: "Gangnam-gu" },
  seocho: { rone_name: "서초구", parent: "서울", name_ko: "서울특별시 서초구", name_en: "Seocho-gu" },
  songpa: { rone_name: "송파구", parent: "서울", name_ko: "서울특별시 송파구", name_en: "Songpa-gu" },
  incheon: { rone_name: "인천", name_ko: "인천광역시", name_en: "Incheon" },
  busan: { rone_name: "부산", name_ko: "부산광역시", name_en: "Busan" },
  daegu: { rone_name: "대구", name_ko: "대구광역시", name_en: "Daegu" },
  sejong: { rone_name: "세종", name_ko: "세종특별자치시", name_en: "Sejong" },
};

export type RoneRegion = keyof typeof KNOWN_REGIONS_RONE;

/** 지역 입력 스키마 — 허용값이 클라이언트(LLM)에 그대로 전달되도록 enum으로 둔다. */
export const RONE_REGION_SCHEMA = z.enum(Object.keys(KNOWN_REGIONS_RONE) as [string, ...string[]]);
export const RONE_REGION_DESCRIPTION = `지역 — ${Object.entries(KNOWN_REGIONS_RONE)
  .map(([alias, r]) => `${alias}: ${r.name_ko}`)
  .join(" / ")}`;

export function validateRoneRegion(region: string): asserts region is RoneRegion {
  if (!(region in KNOWN_REGIONS_RONE)) {
    throw new z.ZodError([
      {
        code: "custom",
        path: ["region"],
        message: `미등록 region: ${region}. KNOWN_REGIONS_RONE 등록: ${Object.keys(KNOWN_REGIONS_RONE).join(", ")}`,
      },
    ]);
  }
}

// R-ONE OpenAPI base
export const RONE_BASE_URL = "https://www.reb.or.kr/r-one/openapi/SttsApiTblData.do";

// 통계표 코드 — R-ONE 공식 통계목록 기준 (괄호 안은 공식 통계명)
export const RONE_STAT_CODES = {
  /** (월) 매매가격지수_아파트 */
  housing_index_apt_monthly: "A_2024_00045",
  /** (월) 평균 매매가격 대비 전세가격_아파트. 이전 등록값 A_2024_00033은 "평균월세보증금"이라 교체 (2026-12) */
  jeonse_ratio_monthly: "A_2024_00072",
} as const;

export type RoneStatCode = keyof typeof RONE_STAT_CODES;

// 출력 인터페이스
export interface RonePoint {
  date: string;      // ISO 8601 (YYYY-MM-01)
  value: number;
  unit: string;      // "지수" / "%" / ...
}

const RONE_CACHE = new BoundedCache<RonePoint[]>();
const CACHE_TTL_MS = 60 * 60 * 1000;
/** `통계표|지역` → CLS_ID. 분류 번호는 바뀌지 않으므로 서버가 떠 있는 동안 유지. */
const CLS_ID_CACHE = new Map<string, string>();

const RONE_TIMEOUT_MS = 15_000;
const RONE_PAGE_SIZE = 1000; // API 최대값. 전 지역 1개월 약 240건, 1개 지역은 월 1건
/** 지역 번호를 찾을 때 조회하는 월 — 두 통계표 모두 전 지역 값이 있는 확정된 과거 시점. */
const REGION_LOOKUP_PERIOD = "202401";

export interface FetchRoneOptions {
  stat_code: RoneStatCode;
  region: RoneRegion;
  start_period: string; // YYYYMM
  end_period: string;
  api_key?: string;
}

export async function fetchRoneSeries(opts: FetchRoneOptions): Promise<RonePoint[]> {
  validateRoneRegion(opts.region);

  const cacheKey = `${opts.stat_code}|${opts.region}|${opts.start_period}|${opts.end_period}`;
  const cached = RONE_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const apiKey = opts.api_key ?? process.env.RONE_API_KEY ?? "";
  if (!apiKey) {
    throw new Error(
      "[rone] RONE_API_KEY 미설정. wiki/.../api-key-issuance-guide-realestate.md Step 4 참조.",
    );
  }

  const clsId = await resolveClsId(opts.stat_code, opts.region, apiKey);
  const rows = await requestRows(apiKey, opts.stat_code, {
    CLS_ID: clsId,
    START_WRTTIME: opts.start_period,
    END_WRTTIME: opts.end_period,
  });

  const points: RonePoint[] = [];
  for (const row of rows) {
    if (!matchesRegion(row, opts.region)) {
      throw new Error(`[rone] 요청한 지역(${opts.region})과 다른 응답: ${String(row["CLS_FULLNM"])}`);
    }
    const value = toNumber(row["DTA_VAL"]);
    if (value === null) continue; // 결측은 0으로 채우지 않고 제외
    points.push({
      date: formatRoneDate(row["WRTTIME_IDTFR_ID"]),
      value,
      unit: String(row["UI_NM"] ?? ""),
    });
  }
  points.sort((a, b) => a.date.localeCompare(b.date));
  if (new Set(points.map((p) => p.date)).size !== points.length) {
    throw new Error("[rone] 같은 월의 값이 2개 이상 — 통계표에 여러 항목이 섞여 있습니다 (운영자 확인 필요)");
  }
  if (points.length === 0) {
    throw new Error("INFO-200 해당하는 데이터가 없습니다 (R-ONE)");
  }

  RONE_CACHE.set(cacheKey, { ts: Date.now(), data: points });
  return points;
}

/** 지역 이름 → 해당 통계표의 CLS_ID. 정확히 1개로 특정되지 않으면 추측하지 않고 오류. */
async function resolveClsId(
  statCode: RoneStatCode,
  region: RoneRegion,
  apiKey: string,
): Promise<string> {
  const key = `${statCode}|${region}`;
  const cached = CLS_ID_CACHE.get(key);
  if (cached) return cached;

  const rows = await requestRows(apiKey, statCode, {
    START_WRTTIME: REGION_LOOKUP_PERIOD,
    END_WRTTIME: REGION_LOOKUP_PERIOD,
  });
  const ids = new Set(rows.filter((r) => matchesRegion(r, region)).map((r) => String(r["CLS_ID"])));
  const [clsId] = ids;
  if (ids.size !== 1 || !clsId) {
    throw new Error(
      `[rone] 지역 번호를 특정할 수 없음 (${region}: 전체 ${rows.length}건 중 ${ids.size}개 일치) — 운영자 확인 필요`,
    );
  }
  CLS_ID_CACHE.set(key, clsId);
  return clsId;
}

function matchesRegion(row: RoneRow, region: RoneRegion): boolean {
  const meta = KNOWN_REGIONS_RONE[region]!;
  const path = String(row["CLS_FULLNM"] ?? row["CLS_NM"] ?? "").split(">").map((s) => s.trim());
  return path.at(-1) === meta.rone_name && (!meta.parent || path.includes(meta.parent));
}

type RoneRow = Record<string, unknown>;

async function requestRows(
  apiKey: string,
  statCode: RoneStatCode,
  filters: Record<string, string>,
): Promise<RoneRow[]> {
  const params = new URLSearchParams({
    KEY: apiKey,
    Type: "json",
    pIndex: "1",
    pSize: String(RONE_PAGE_SIZE),
    STATBL_ID: RONE_STAT_CODES[statCode],
    DTACYCLE_CD: "MM", // 월별
    ...filters,
  });

  let text: string;
  try {
    const res = await fetch(`${RONE_BASE_URL}?${params}`, {
      signal: AbortSignal.timeout(RONE_TIMEOUT_MS),
    });
    if (!res.ok) throw new RoneRequestError(`[rone] R-ONE API HTTP ${res.status}`);
    text = await res.text();
  } catch (err) {
    if (err instanceof RoneRequestError) throw err;
    // 원본 오류에는 인증키가 든 URL이 섞일 수 있어 그대로 노출하지 않는다
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    throw new RoneRequestError(timedOut ? "[rone] 응답 시간 초과 (15초)" : "[rone] 연결 실패");
  }
  return parseRoneRows(text);
}

class RoneRequestError extends Error {
  override name = "RoneRequestError";
}

/**
 * 응답: { SttsApiTblData: [ { head: [ { list_total_count }, { RESULT: { CODE, MESSAGE } } ] }, { row: [...] } ] }
 * 오류·데이터 없음: { RESULT: { CODE, MESSAGE } }
 * 모르는 형식은 "0건"으로 넘기지 않고 오류로 알린다 (형식 불일치가 '데이터 없음'으로 숨어 있던 사고 방지).
 */
export function parseRoneRows(text: string): RoneRow[] {
  let json: {
    RESULT?: { CODE?: string; MESSAGE?: string };
    SttsApiTblData?: Array<{
      head?: Array<{ list_total_count?: number; RESULT?: { CODE?: string; MESSAGE?: string } }>;
      row?: RoneRow[];
    }>;
  };
  try {
    json = JSON.parse(text);
  } catch {
    throw new RoneRequestError("[rone] 응답 형식이 예상과 다름 (JSON 아님)");
  }
  const sections = json?.SttsApiTblData;
  const head = sections?.find((s) => s.head)?.head;
  const result = json?.RESULT ?? head?.find((h) => h.RESULT)?.RESULT;
  if (result?.CODE === "INFO-200") return [];
  if (result?.CODE && result.CODE !== "INFO-000") {
    throw new RoneRequestError(`[rone] R-ONE API ${result.CODE}: ${result.MESSAGE ?? ""}`);
  }
  const rows = sections?.find((s) => s.row)?.row;
  if (!rows) throw new RoneRequestError("[rone] 응답 형식이 예상과 다름 (row 없음)");
  const total = head?.find((h) => h.list_total_count !== undefined)?.list_total_count ?? rows.length;
  if (total > rows.length) {
    throw new RoneRequestError(`[rone] 전체 ${total}건 중 ${rows.length}건만 수신 — 인증키 상태 또는 조회 기간 확인 필요`);
  }
  return rows;
}

function toNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "" || v === "-") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** WRTTIME_IDTFR_ID "202410" → ISO. (WRTTIME_DESC는 "2024년 1월"처럼 자릿수가 달라 쓰지 않는다) */
function formatRoneDate(raw: unknown): string {
  const s = String(raw ?? "");
  if (!/^\d{6}$/.test(s)) throw new Error(`[rone] 응답 형식이 예상과 다름 (기준월 "${s}")`);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-01T00:00:00Z`;
}

/** 캐시 비우기 (테스트용). */
export function clearRoneCache(): void {
  RONE_CACHE.clear();
  CLS_ID_CACHE.clear();
}

// Mock 헬퍼 (테스트용)
export function _mockRonePoint(overrides: Partial<RonePoint> = {}): RonePoint {
  return {
    date: "2024-05-01T00:00:00Z",
    value: 102.3,
    unit: "지수",
    ...overrides,
  };
}
