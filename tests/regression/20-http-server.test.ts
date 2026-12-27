/**
 * 회귀 hs-01 ~ hs-10 — HTTP 서버가 클라이언트에 실제로 내보내는 것 + 운영 기록
 *
 * 실제 서버(src/http.ts)를 띄우고 가짜 저장소(Supabase REST)로 기록까지 확인한다. 외부 API 호출 없음.
 */

import { readFileSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { extractKeywords, parseClientType, requestedToolName } from "../../src/lib/metrics-input.js";
import { classifyError, countResults } from "../../src/lib/operational-metrics.js";
import { SERVER_VERSION } from "../../src/lib/version.js";
import pkg from "../../package.json" with { type: "json" };

const RATE_LIMIT = 14;
const recorded: Array<Record<string, unknown>> = [];
let store: Server;
let child: ChildProcess;
let base: string;
let session: string;
let sent = 0;
let serverLog = "";

interface Tool {
  name: string;
  inputSchema: { properties?: Record<string, Record<string, unknown>>; required?: string[] };
}

async function freePort(): Promise<number> {
  const s = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

async function post(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  sent += 1;
  return fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "user-agent": "kfin-healthcheck/test",
      ...(session && { "mcp-session-id": session }),
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

async function rpc<T>(method: string, params: unknown): Promise<T> {
  const res = await post({ jsonrpc: "2.0", id: sent + 1, method, params });
  const text = await res.text();
  const line = text.split("\n").find((l) => l.startsWith("data:"));
  return (JSON.parse(line ? line.slice(5) : text) as { result: T }).result;
}

async function waitFor(check: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`시간 초과: ${what}`);
}

beforeAll(async () => {
  store = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      recorded.push(JSON.parse(body) as Record<string, unknown>);
      res.writeHead(201).end();
    });
  }).listen(0, "127.0.0.1");
  await new Promise((r) => store.once("listening", r));

  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["--import", "tsx", "src/http.ts"], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      RATE_LIMIT_PER_MIN: String(RATE_LIMIT),
      OPERATIONAL_METRICS_ENABLED: "true",
      SUPABASE_URL: `http://127.0.0.1:${(store.address() as AddressInfo).port}`,
      SUPABASE_SERVICE_ROLE_KEY: "test",
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  child.stderr!.on("data", (d) => (serverLog += d));
  await waitFor(() => fetch(`${base}/healthz`).then((r) => r.ok, () => false), "서버 시작");

  const init = await post({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } },
  });
  session = init.headers.get("mcp-session-id")!;
  await init.text();
  await post({ jsonrpc: "2.0", method: "notifications/initialized" });
}, 20_000);

afterAll(() => {
  child?.kill();
  store?.close();
});

describe("HTTP 서버 hs-01~04", () => {
  it("hs-01: 버전은 package.json 하나에서 나온다", async () => {
    const health = (await (await fetch(`${base}/healthz`)).json()) as { version: string };
    expect(health.version).toBe(pkg.version);
    expect(SERVER_VERSION).toBe(pkg.version);
  });

  it("hs-02: 모든 도구의 모든 입력에 설명이 있고, 형식·허용값·기본값이 전달된다", async () => {
    const { tools } = await rpc<{ tools: Tool[] }>("tools/list", {});
    expect(tools.map((t) => t.name).sort()).toEqual([
      "compare_indicators", "correlate_macro_realestate", "correlate_macro_stock", "correlate_stock_realestate",
      "dart_multi_account", "dart_single_account", "get_dashboard", "get_disclosure", "get_etf_price",
      "get_executive_holdings", "get_financials", "get_housing_index", "get_indicator", "get_jeonse_ratio",
      "get_major_holdings", "get_market_index", "get_realestate_price", "get_stock_price", "get_timeseries",
      "get_trade_by_hs", "get_trade_by_sigungu", "get_trade_unit_price", "search_company", "search_indicator",
      "track_apartment_trend",
    ]);
    for (const t of tools) {
      for (const [name, prop] of Object.entries(t.inputSchema.properties ?? {})) {
        expect(prop.description, `${t.name}.${name} 설명`).toBeTruthy();
      }
    }
    const schemaOf = (name: string) => tools.find((t) => t.name === name)!.inputSchema;

    // .refine()을 쓰는 도구가 "입력 없음"으로 보이던 문제
    const disclosure = schemaOf("get_disclosure");
    expect(Object.keys(disclosure.properties!)).toEqual(
      expect.arrayContaining(["company_name", "corp_code", "start", "end", "report_type"]),
    );
    expect(disclosure.required ?? []).toEqual([]);
    expect(Object.keys(schemaOf("get_major_holdings").properties!)).toContain("corp_code");
    expect(Object.keys(schemaOf("get_executive_holdings").properties!)).toContain("corp_code");

    // 로컬 실행(index.ts)과 원격 서버(http.ts)가 같은 도구를 등록한다
    const registered = (file: string) =>
      [...readFileSync(new URL(`../../src/${file}`, import.meta.url), "utf8").matchAll(/name: (\w+Tool)\.name/g)].map((m) => m[1]).sort();
    expect(registered("index.ts")).toHaveLength(25);
    expect(registered("index.ts")).toEqual(registered("http.ts"));

    // 배열 인자가 문자열로 보이던 문제
    for (const [name, arg] of [
      ["dart_single_account", "corp_codes"], ["dart_multi_account", "corp_codes"], ["dart_single_account", "accounts"],
      ["get_realestate_price", "region_codes"], ["get_trade_by_sigungu", "hs_codes"],
    ] as const) {
      expect(schemaOf(name).properties![arg], `${name}.${arg}`).toMatchObject({ type: "array", items: { type: "string" } });
    }
    expect(schemaOf("get_indicator").properties!.include_delta).toMatchObject({ type: "boolean", default: false });
    expect(schemaOf("compare_indicators").properties!.indicators).toMatchObject({
      type: "array",
      items: { type: "object", required: ["code"] },
    });
    expect(schemaOf("get_market_index").properties!.index_code).toMatchObject({
      enum: ["KOSPI", "KOSDAQ", "KOSPI200"],
    });
    const regions = expect.arrayContaining(["national", "seoul", "sejong"]);
    for (const name of ["get_housing_index", "get_jeonse_ratio", "correlate_macro_realestate", "correlate_stock_realestate"]) {
      expect(schemaOf(name).properties!.region, name).toMatchObject({ enum: regions });
    }
    expect(schemaOf("correlate_macro_stock").properties!.macro_code).toMatchObject({
      enum: ["722Y001", "731Y001", "901Y009", "161Y006"],
    });
    expect(schemaOf("get_stock_price").properties!.ticker).toMatchObject({ pattern: "^\\d{6}$" });
  });

  it("hs-03: 호출이 기록된다 — 검색 결과 수, 입력 오류의 원인 인자", async () => {
    const ok = await rpc<{ content: Array<{ text: string }> }>("tools/call", {
      name: "search_indicator",
      arguments: { query: "기준금리" },
    });
    expect(ok.content[0]!.text).toMatch(/Z?\n\n⚠️[\s\S]+\n\n\[/); // 머리말과 데이터가 붙지 않는다
    await rpc("tools/call", { name: "get_stock_price", arguments: { ticker: "삼성" } });
    await waitFor(() => recorded.length >= 2, "기록 2건");
    expect(recorded[0]).toMatchObject({
      tool_name: "search_indicator",
      input_keywords: ["기준금리"],
      result_code: "OK",
      result_count: 1,
      client_type: "healthcheck",
    });
    expect(recorded[1]).toMatchObject({ tool_name: "get_stock_price", result_code: "ERROR_INPUT ticker:invalid_string" });

    // 자유 입력이 오류 코드로 저장되지 않는다
    await rpc("tools/call", {
      name: "get_timeseries",
      arguments: { indicator_code: "722Y001", cycle: "M", start: "개인정보", end: "202401" },
    });
    await waitFor(() => recorded.length >= 3, "기록 3건");
    expect(recorded[2]!.result_code).toBe("ERROR_INPUT start:custom");
  });

  it("hs-09: 깨진 JSON은 표준 오류로 답하고, 본문을 로그에 남기지 않는다", async () => {
    const res = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"q":"개인정보-홍길동"',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ jsonrpc: "2.0", error: { code: -32700 } });
    await waitFor(() => serverLog.includes("요청 거부: 400"), "거부 로그");
    expect(serverLog).not.toContain("홍길동");
  });

  it("hs-04: 한도를 넘으면 429 + 실제 한도 안내, 기록은 창마다 1건", async () => {
    const call = { jsonrpc: "2.0", id: 99, method: "tools/call", params: { name: "get_dashboard", arguments: "x" } };
    while (sent < RATE_LIMIT) await (await post(call)).text();
    const before = recorded.length;
    const blocked = await Promise.all([1, 2, 3, 4].map(() => post(call)));
    expect(blocked.map((r) => r.status)).toEqual([429, 429, 429, 429]);
    expect(await blocked[0]!.text()).toContain(`${RATE_LIMIT} req/min/IP`);
    const limited = () => recorded.filter((r) => r.result_code === "RATE_LIMITED");
    await waitFor(() => limited().length > 0, "차단 기록");
    await new Promise((r) => setTimeout(r, 200));
    expect(limited()).toHaveLength(1);
    expect(limited()[0]).toMatchObject({ tool_name: "get_dashboard", client_type: "healthcheck" });
    expect(recorded.length).toBeGreaterThan(before);
  });
});

describe("운영 기록 함수·점검 hs-05~10", () => {
  it("hs-05: 결과 건수 — 데이터 없음은 0, 중첩 목록도 센다", () => {
    expect(countResults({ data: null })).toBe(0);
    expect(countResults({ data: [1, 2] })).toBe(2);
    expect(countResults({ data: { meta: {}, trades: [1, 2, 3] } })).toBe(3);
    expect(countResults({ data: { value: 1 } })).toBe(1);
    expect(countResults("x")).toBeUndefined();
    // 여러 지역 일괄 조회는 지역 수가 아니라 거래 건수
    expect(countResults({ data: { regions: [{ data_count: 3 }, { data_count: 0 }, { data_count: 4 }] } })).toBe(7);
  });

  it("hs-06: 오류 코드에 원인이 남는다", () => {
    const err = z.object({ start: z.string() }).safeParse({}).error;
    expect(classifyError(err)).toBe("ERROR_INPUT start:invalid_type");
    expect(classifyError(new Error("[krx] HTTP 400"))).toBe("ERROR_[krx] HTTP 400");
  });

  it("hs-07: 키워드 — 비교·공시 도구 누락 수정, 긴 입력은 잘라 저장", () => {
    expect(extractKeywords("compare_indicators", { indicators: [{ code: "722Y001" }, { code: "901Y009" }, null] }))
      .toEqual(["722Y001", "901Y009"]);
    expect(extractKeywords("get_disclosure", { company_name: "삼성전자" })).toEqual(["삼성전자"]);
    expect(extractKeywords("search_company", { query: "가".repeat(500) })[0]).toHaveLength(60);
    expect(extractKeywords("get_dashboard", undefined)).toEqual([]);
    expect(extractKeywords("get_realestate_price", { region_codes: ["11680", "11650"] })).toEqual(["11680", "11650", "apt"]);
    expect(extractKeywords("get_trade_by_sigungu", { sido: "경남", hs_codes: ["190230", "854232"], sigungu: "밀양" }))
      .toEqual(["경남", "190230", "854232", "밀양"]);
    expect(extractKeywords("dart_single_account", { corp_codes: "00126380, 00164779" })).toEqual(["00126380", "00164779"]);
    expect(extractKeywords("dart_multi_account", { corp_codes: Array(80).fill("00126380") })).toHaveLength(50);
    expect(extractKeywords("get_etf_price", { ticker: "069500" })).toEqual(["069500"]);
  });

  it("hs-08: 자동 수집기·자체 점검을 실사용과 구분하고, 임의 도구명은 저장하지 않는다", () => {
    expect(parseClientType("Claude-User")).toBe("claude");
    expect(parseClientType("Mozilla/5.0 (compatible; SomeCrawler/1.0; +mailto:a@example.com)")).toBe("bot:SomeCrawler");
    expect(parseClientType("Acme (a@example.com)")).toBe("Acme");
    expect(parseClientType("a@example.com")).toBe("other");
    expect(parseClientType("kfin-healthcheck/1.0")).toBe("healthcheck");
    expect(requestedToolName({ params: { name: "get_indicator" } }, ["get_indicator"])).toBe("get_indicator");
    expect(requestedToolName({ params: { name: "<script>" } }, ["get_indicator"])).toBe("(other)");
    expect(requestedToolName(undefined, [])).toBe("(other)");
  });

  it("hs-10: 일일 점검 — 도구가 사라지거나 지표가 빠지면 실패로 끝난다", async () => {
    // 도구 1개짜리 가짜 운영 서버: 대시보드가 M2 없이 응답
    const fake = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const { id, method } = JSON.parse(body) as { id?: number; method: string };
        const data = { indicators: ["722Y001", "731Y001", "901Y009"].map((c) => ({ indicator_code: c, value: 1300 })) };
        const result =
          method === "tools/list"
            ? { tools: [{ name: "get_dashboard" }] }
            : method === "tools/call"
              ? { content: [{ type: "text", text: `📊\n\n${JSON.stringify(data, null, 2)}\n\n---\n면책` }] }
              : {};
        res.writeHead(200, { "content-type": "application/json", "mcp-session-id": "s" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
      });
    }).listen(0, "127.0.0.1");
    await new Promise((r) => fake.once("listening", r));
    try {
      const run = spawn(
        process.execPath,
        ["scripts/healthcheck.mjs", `http://127.0.0.1:${(fake.address() as AddressInfo).port}`],
        { env: { ...process.env, HEALTHCHECK_INTERVAL_MS: "1", HEALTHCHECK_RETRY_MS: "1", GITHUB_STEP_SUMMARY: "" } },
      );
      let out = "";
      run.stdout.on("data", (d) => (out += d));
      const code = await new Promise((r) => run.once("close", r));
      expect(code).toBe(1);
      expect(out).toContain("❌ get_dashboard");
      expect(out).toContain("지표 누락: 161Y006");
      expect(out).toContain("❌ get_indicator — 서버에 도구가 없음");
    } finally {
      fake.close();
    }
  });
});
