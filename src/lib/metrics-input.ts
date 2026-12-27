/**
 * korea-finance-mcp — 운영 메트릭 입력값 추출 (stdio·HTTP 공용)
 *
 * 저장 대상은 조회 조건(지역·단지명·종목·지표·회사명·HS 부호)뿐이다. PRIVACY.md §1과 항상 일치시킬 것.
 */

const MAX_KEYWORD_LENGTH = 60;
const MAX_KEYWORDS = 50;

/** 단일 값·배열·"a, b" 문자열을 모두 목록으로 (여러 건을 한 번에 조회하는 도구용). */
const list = (v: unknown): unknown[] =>
  Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\s,]+/) : [v];

/** 도구 입력에서 메트릭용 키워드를 뽑는다. */
export function extractKeywords(toolName: string, input: unknown): string[] {
  const i = (input ?? {}) as Record<string, unknown>;
  let keys: unknown[];
  switch (toolName) {
    case "get_realestate_price":
      keys = [...list(i.region_code ?? i.region_codes), i.property_type ?? "apt"];
      break;
    case "track_apartment_trend":
      keys = [i.region_code, i.apt_name, i.property_type ?? "apt", i.area];
      break;
    case "get_housing_index":
    case "get_jeonse_ratio":
      keys = [i.region];
      break;
    case "correlate_macro_realestate":
      keys = [i.region, i.macro_code];
      break;
    case "get_indicator":
    case "get_timeseries":
      keys = [i.indicator_code, i.item_code1];
      break;
    case "compare_indicators":
      keys = Array.isArray(i.indicators)
        ? i.indicators.map((x) => (x as { code?: unknown } | null)?.code)
        : [];
      break;
    case "search_indicator":
    case "search_company":
      keys = [i.query];
      break;
    case "get_trade_by_hs":
    case "get_trade_unit_price":
      keys = [i.hs, i.country];
      break;
    case "get_trade_by_sigungu":
      keys = [i.sido, ...list(i.hs ?? i.hs_codes), i.sigungu];
      break;
    case "dart_single_account":
    case "dart_multi_account":
      keys = list(i.corp_codes);
      break;
    case "get_stock_price":
    case "get_etf_price":
      keys = [i.ticker];
      break;
    case "get_market_index":
      keys = [i.index_code];
      break;
    case "correlate_macro_stock":
      keys = [i.ticker, i.macro_code];
      break;
    case "correlate_stock_realestate":
      keys = [i.ticker, i.region];
      break;
    case "get_disclosure":
    case "get_financials":
    case "get_major_holdings":
    case "get_executive_holdings":
      keys = [i.corp_code ?? i.company_name];
      break;
    default:
      keys = [];
  }
  return keys
    .slice(0, MAX_KEYWORDS)
    .filter((k) => typeof k === "string" || typeof k === "number")
    .map((k) => String(k).trim().slice(0, MAX_KEYWORD_LENGTH))
    .filter((k) => k !== "");
}

/** user-agent → 클라이언트 종류. 자동 수집기와 자체 점검은 실사용 통계에서 구분되도록 따로 표시한다. */
export function parseClientType(ua: string | undefined): string {
  if (!ua) return "unknown";
  const s = ua.toLowerCase();
  if (s.includes("kfin-healthcheck")) return "healthcheck";
  const bot = ua.match(/[\w.-]*(?:bot|crawl|spider|scan|probe|monitor)[\w.-]*/i)?.[0];
  if (bot) return `bot:${bot.slice(0, 30)}`;
  if (s.includes("claude") || s.includes("cowork")) return "claude";
  if (s.includes("cursor")) return "cursor";
  if (s.includes("node")) return "node";
  if (s.includes("python")) return "python";
  // 제품명만 저장 — User-Agent 뒤쪽에는 연락처 이메일이 들어 있을 수 있다
  return ua.match(/^[\w.-]+(?=\/|\s|$)/)?.[0].slice(0, 40) ?? "other";
}

/** 차단된(429) 요청이 부르려던 도구명. 등록된 이름만 돌려주고 나머지는 "(other)" — 임의 문자열 저장 방지. */
export function requestedToolName(body: unknown, knownTools: ReadonlyArray<string>): string {
  const name = (body as { params?: { name?: unknown } } | null | undefined)?.params?.name;
  return typeof name === "string" && knownTools.includes(name) ? name : "(other)";
}
