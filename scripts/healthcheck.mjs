#!/usr/bin/env node
/**
 * 운영 서버 일일 점검 — 모든 도구를 한 번씩 실제로 불러 값이 정상인지 확인한다.
 *
 *   node scripts/healthcheck.mjs [서버 주소]
 *
 * 종료 코드: 0 정상 / 1 이상 도구 있음(목록에서 사라진 도구 포함) / 2 서버 접속 불가.
 * 오류뿐 아니라 "답은 왔는데 값이 틀린" 경우(환율이 800~2000원 밖 등)도 이상으로 본다.
 * 점검 호출은 user-agent로 구분되어 운영 통계에 client_type='healthcheck'로 남는다.
 */

import { appendFileSync } from "node:fs";

const BASE = (process.argv[2] ?? process.env.HEALTHCHECK_URL ?? "https://korea-finance-mcp-divine-hillside-8872.fly.dev").replace(/\/$/, "");
/** 호출 간격 — 서버의 IP당 분당 한도(이전 배포본은 30회)를 넘지 않게 한다. */
const INTERVAL_MS = Number(process.env.HEALTHCHECK_INTERVAL_MS ?? 2200);
/** 이상이 나왔을 때 다시 확인하기까지의 대기. */
const RETRY_MS = Number(process.env.HEALTHCHECK_RETRY_MS ?? 5000);
const CALL_TIMEOUT_MS = 90_000;
const HEADERS = {
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
  "user-agent": "kfin-healthcheck/1.0",
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 날짜 (한국 시간) ─────────────────────────────────────────
const now = new Date(Date.now() + 9 * 3600 * 1000);
const day = (offset) => {
  const d = new Date(now);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
};
const month = (offset, sep = "") => {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  return `${d.getUTCFullYear()}${sep}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

// ── 값 검사 ──────────────────────────────────────────────────
const dataOf = (text) => {
  const start = text.search(/[[{]\n? *["{[\]}]/);
  return JSON.parse(text.slice(start, text.lastIndexOf("\n\n---\n")));
};
const between = (label, v, min, max) =>
  typeof v === "number" && v >= min && v <= max ? null : `${label} 값이 비정상: ${v} (정상 ${min}~${max})`;

const SAMSUNG = "00126380";
const annualYear = now.getUTCFullYear() - (now.getUTCMonth() >= 4 ? 1 : 2); // 사업보고서는 3월 말 제출

/** 도구별 점검 호출. check가 문자열을 돌려주면 이상. */
const PROBES = {
  get_indicator: { args: { indicator_code: "722Y001", cycle: "M" }, check: (d) => between("기준금리", d.value, 0.25, 8) },
  search_indicator: { args: { query: "기준금리" }, check: (d) => (d.some((r) => r.code === "722Y001") ? null : "722Y001 미검색") },
  get_timeseries: {
    args: { indicator_code: "731Y001", cycle: "D", start: day(-14), end: day(0) },
    check: (d) =>
      new Set(d.map((p) => p.period)).size !== d.length
        ? "같은 날짜가 여러 번 나옴 — 여러 통화가 섞임"
        : between("원/달러", d.at(-1).value, 800, 2000),
  },
  compare_indicators: {
    args: { indicators: [{ code: "722Y001" }, { code: "901Y009" }], start: month(-6), end: month(-1) },
    check: (d) => between("소비자물가지수", d.series[1].points.findLast((p) => p.value !== null)?.value, 100, 200),
  },
  get_dashboard: {
    args: {},
    check: (d) => {
      const byCode = new Map(d.indicators.map((i) => [i.indicator_code, i.value]));
      const missing = ["722Y001", "731Y001", "901Y009", "161Y006"].filter((c) => !byCode.has(c));
      return missing.length > 0 ? `지표 누락: ${missing.join(", ")}` : between("원/달러", byCode.get("731Y001"), 800, 2000);
    },
  },
  get_realestate_price: { args: { region_code: "11680", year_month: month(-2) } },
  get_housing_index: {
    args: { region: "seoul", start_period: month(-8), end_period: month(-2) },
    check: (d) => between("서울 아파트 매매가격지수", d.points.at(-1).value, 30, 300),
  },
  get_jeonse_ratio: {
    args: { region: "seoul", start_period: month(-8), end_period: month(-2) },
    check: (d) => between("서울 전세가율", d.points.at(-1).value, 20, 100),
  },
  correlate_macro_realestate: {
    args: { macro_code: "722Y001", region: "seoul", start: month(-26, "-"), end: month(-2, "-"), lag_months: 0 },
    check: (d) => between("상관계수", d.correlation?.pearson, -1, 1),
  },
  get_disclosure: { args: { corp_code: SAMSUNG, start: day(-60), end: day(0) } },
  get_financials: { args: { corp_code: SAMSUNG, year: annualYear } },
  get_major_holdings: { args: { corp_code: SAMSUNG } },
  get_executive_holdings: { args: { corp_code: SAMSUNG } },
  get_stock_price: { args: { ticker: "005930" }, check: (d) => between("삼성전자 종가", Number(d[0].clpr), 1000, 10_000_000) },
  // 지수명 띄어쓰기에 민감한 KOSPI200으로 점검 (KOSPI·KOSDAQ도 같은 경로)
  get_market_index: { args: { index_code: "KOSPI200" }, check: (d) => between("코스피200", Number(d[0].clpr), 50, 10_000) },
  get_etf_price: { args: { ticker: "069500" } },
  correlate_macro_stock: {
    args: { macro_code: "722Y001", ticker: "005930", start: month(-12, "-"), end: month(-1, "-"), lag_months: 0 },
    check: (d) => between("상관계수", d.correlation, -1, 1),
  },
  correlate_stock_realestate: {
    args: { ticker: "005930", region: "seoul", start: month(-14, "-"), end: month(-2, "-"), lag_months: 0 },
    check: (d) => between("상관계수", d.correlation, -1, 1),
  },
  track_apartment_trend: { args: { region_code: "11680", apt_name: "은마", start_period: month(-4), end_period: month(-2) } },
  search_company: { args: { query: "삼성전자" }, check: (d) => (d.matches.some((m) => m.corp_code === SAMSUNG) ? null : "삼성전자 미검색") },
  get_trade_by_hs: { args: { hs: "8542", start_ym: month(-3), end_ym: month(-3) } },
  get_trade_unit_price: { args: { hs: "8542", start_ym: month(-3), end_ym: month(-3) } },
  get_trade_by_sigungu: { args: { sido: "48", hs: "854232", start_ym: month(-3), end_ym: month(-3) } },
  dart_single_account: { args: { corp_codes: [SAMSUNG], bsns_year: String(annualYear), reprt_code: "11011" } },
  dart_multi_account: { args: { corp_codes: [SAMSUNG, "00164779"], bsns_year: String(annualYear), reprt_code: "11011" } },
};

// ── MCP 통신 ─────────────────────────────────────────────────
let session;
let nextId = 1;

async function post(message) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { ...HEADERS, ...(session && { "mcp-session-id": session }) },
      body: JSON.stringify({ jsonrpc: "2.0", ...message }),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    if (res.status === 429 && attempt <= 2) {
      await res.text();
      await sleep((Number(res.headers.get("retry-after")) || 60) * 1000);
      continue;
    }
    const text = await res.text();
    if (res.status === 404 && session && message.method !== "initialize") {
      // 점검 도중 재배포·재시작으로 세션이 사라짐 → 다시 연결하면 정상
      await connect();
      throw new Error("HTTP 404 (세션 재연결함)");
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    session ??= res.headers.get("mcp-session-id") ?? undefined;
    const line = text.split("\n").find((l) => l.startsWith("data:"));
    return text ? JSON.parse(line ? line.slice(5) : text) : undefined;
  }
}

async function request(method, params) {
  const reply = await post({ id: nextId++, method, params });
  if (reply?.error) throw new Error(reply.error.message);
  return reply?.result;
}

async function connect() {
  session = undefined;
  await request("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "kfin-healthcheck", version: "1.0" },
  });
  await post({ method: "notifications/initialized" });
}

async function probe(name) {
  const { args, check } = PROBES[name];
  const result = await request("tools/call", { name, arguments: args });
  const text = result.content?.[0]?.text ?? "";
  if (result.isError) return text.split("\n")[0];
  if (text.includes("(데이터 없음)")) return "데이터 없음";
  try {
    return check?.(dataOf(text)) ?? null;
  } catch (err) {
    return `응답 해석 실패: ${err.message}`;
  }
}

/** 외부 기관의 일시적 오류로 알림이 울리지 않도록 이상이면 한 번 더 확인한다. */
async function probeWithRetry(name) {
  let problem;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt > 1) await sleep(RETRY_MS);
    problem = await probe(name).catch((err) => `호출 실패: ${err.message}`);
    if (!problem) return null;
  }
  return problem;
}

// ── 실행 ─────────────────────────────────────────────────────
let tools;
for (let attempt = 1; !tools; attempt++) {
  try {
    await connect();
    tools = (await request("tools/list", {})).tools.map((t) => t.name);
  } catch (err) {
    if (attempt < 3) {
      await sleep(RETRY_MS * 2); // 서버가 잠들어 있거나 재시작 중일 수 있다
      continue;
    }
    console.error(`❌ 서버 접속 불가: ${BASE} — ${err.message}`);
    process.exit(2);
  }
}

const rows = [];
for (const name of tools) {
  await sleep(INTERVAL_MS);
  const started = Date.now();
  const problem = PROBES[name] ? await probeWithRetry(name) : "점검 시나리오 없음 (scripts/healthcheck.mjs에 추가 필요)";
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  rows.push({ name, problem, seconds });
  console.log(`${problem ? "❌" : "✅"} ${name} (${seconds}초)${problem ? ` — ${problem}` : ""}`);
}

// 있어야 할 도구가 목록에서 사라진 경우 (예: 이전 코드로 잘못 배포)
for (const name of Object.keys(PROBES).filter((n) => !tools.includes(n))) {
  rows.push({ name, problem: "서버에 도구가 없음", seconds: "0.0" });
  console.log(`❌ ${name} — 서버에 도구가 없음`);
}

const failed = rows.filter((r) => r.problem);
const summary = `${rows.length}개 도구 중 ${failed.length}개 이상`;
console.log(`\n${summary}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/[<>]/g, "");
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `## ${summary}\n\n| 도구 | 상태 | 소요(초) |\n|---|---|---|\n` +
      rows.map((r) => `| ${r.name} | ${r.problem ? `❌ ${cell(r.problem)}` : "✅"} | ${r.seconds} |`).join("\n") +
      "\n",
  );
}
process.exit(failed.length > 0 ? 1 : 0);
