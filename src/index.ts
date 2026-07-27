/**
 * korea-finance-mcp — MCP Server Entry
 *
 * 모든 도구는 이 파일에서 등록한다.
 * 새 도구 추가 시:
 *   1. `src/tools/<tool_name>.ts` 작성 (`get_indicator.ts` 패턴 복제)
 *   2. 아래 imports에 추가
 *   3. `registerTools()` 함수의 배열에 추가
 *
 * @see CONTRIBUTING.md §도구 1개 추가 5단계
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { config } from "dotenv";

import { serializeForMcp } from "./lib/response.js";
import { withMetrics } from "./lib/operational-metrics.js";
import {
  getIndicatorTool,
  executeGetIndicator,
  GetIndicatorInputSchema,
} from "./tools/get_indicator.js";
import {
  searchIndicatorTool,
  executeSearchIndicator,
  SearchIndicatorInputSchema,
} from "./tools/search_indicator.js";
import {
  getTimeseriesTool,
  executeGetTimeseries,
  GetTimeseriesInputSchema,
} from "./tools/get_timeseries.js";
import {
  compareIndicatorsTool,
  executeCompareIndicators,
  CompareIndicatorsInputSchema,
} from "./tools/compare_indicators.js";
import {
  getDashboardTool,
  executeGetDashboard,
  GetDashboardInputSchema,
} from "./tools/get_dashboard.js";
import {
  getRealEstatePriceTool,
  executeGetRealEstatePrice,
  GetRealEstatePriceInputSchema,
} from "./tools/get_realestate_price.js";
import {
  getHousingIndexTool,
  executeGetHousingIndex,
  GetHousingIndexInputSchema,
} from "./tools/get_housing_index.js";
import {
  getJeonseRatioTool,
  executeGetJeonseRatio,
  GetJeonseRatioInputSchema,
} from "./tools/get_jeonse_ratio.js";
import {
  correlateMacroRealestateTool,
  executeCorrelateMacroRealestate,
  CorrelateMacroRealestateInputSchema,
} from "./tools/correlate_macro_realestate.js";
// WO-090~093: v3.0 주식 6 도구
import {
  getDisclosureTool,
  executeGetDisclosure,
  GetDisclosureInputSchema,
} from "./tools/get_disclosure.js";
import {
  getFinancialsTool,
  executeGetFinancials,
  GetFinancialsInputSchema,
} from "./tools/get_financials.js";
import {
  getStockPriceTool,
  executeGetStockPrice,
  GetStockPriceInputSchema,
} from "./tools/get_stock_price.js";
import {
  getMarketIndexTool,
  executeGetMarketIndex,
  GetMarketIndexInputSchema,
} from "./tools/get_market_index.js";
import {
  correlateMacroStockTool,
  executeCorrelateMacroStock,
  CorrelateMacroStockInputSchema,
} from "./tools/correlate_macro_stock.js";
import {
  correlateStockRealestateTool,
  executeCorrelateStockRealestate,
  CorrelateStockRealestateInputSchema,
} from "./tools/correlate_stock_realestate.js";
// WO-112: v1.1 — DART DS004 지분공시 2 도구 추가
import {
  getMajorHoldingsTool,
  executeGetMajorHoldings,
  GetMajorHoldingsInputSchema,
} from "./tools/get_major_holdings.js";
import {
  getExecutiveHoldingsTool,
  executeGetExecutiveHoldings,
  GetExecutiveHoldingsInputSchema,
} from "./tools/get_executive_holdings.js";
// v1.3: 부동산 추세 시계열 — 18번째 도구
import {
  trackApartmentTrendTool,
  executeTrackApartmentTrend,
  TrackApartmentTrendInputSchema,
} from "./tools/track_apartment_trend.js";
// v1.4 (WO-124): 회사명 → corp_code 검색 — 19번째 도구
import {
  searchCompanyTool,
  executeSearchCompany,
  SearchCompanyInputSchema,
} from "./tools/search_company.js";
// v1.5: 관세청 수출입실적 2 도구 (20·21번째) — data.go.kr 1220000
import {
  getTradeByHsTool,
  executeGetTradeByHs,
  GetTradeByHsInputSchema,
} from "./tools/get_trade_by_hs.js";
import {
  getTradeUnitPriceTool,
  executeGetTradeUnitPrice,
  GetTradeUnitPriceInputSchema,
} from "./tools/get_trade_unit_price.js";
// 요청 #2·#5 (v1.6): DART 주요계정 배치/다중 — 매출 나우캐스트
import {
  dartSingleAccountTool,
  executeDartSingleAccount,
  DartSingleAccountInputSchema,
} from "./tools/dart_single_account.js";
import {
  dartMultiAccountTool,
  executeDartMultiAccount,
  DartMultiAccountInputSchema,
} from "./tools/dart_multi_account.js";
// 요청 #1 (v1.7): 관세청 시군구별 품목별 수출입 — 밀양 kill-switch 통과
import {
  getTradeBySigunguTool,
  executeGetTradeBySigungu,
  GetTradeBySigunguInputSchema,
} from "./tools/get_trade_by_sigungu.js";
// v1.10: KRX ETF 시세 (25번째) — get_stock_price는 ETF 미포함(별도 데이터셋) 갭 해소
import {
  getEtfPriceTool,
  executeGetEtfPrice,
  GetEtfPriceInputSchema,
} from "./tools/get_etf_price.js";

// ============================================================
// 환경변수 로드 (.env)
// ============================================================
config();

// ============================================================
// 도구 레지스트리 — 새 도구는 여기에 추가
// ============================================================
interface ToolDefinition {
  name: string;
  title?: string; // WO-085: Anthropic Directory 필수
  description: string;
  inputSchema: z.ZodTypeAny;
  execute: (input: unknown) => Promise<unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    openWorldHint?: boolean;
    idempotentHint?: boolean;
  };
}

const TOOLS: ToolDefinition[] = [
  {
    name: getIndicatorTool.name,
    title: getIndicatorTool.title,
    description: getIndicatorTool.description,
    inputSchema: getIndicatorTool.inputSchema,
    annotations: getIndicatorTool.annotations,
    execute: async (input) =>
      executeGetIndicator(GetIndicatorInputSchema.parse(input)),
  },
  {
    name: searchIndicatorTool.name,
    title: searchIndicatorTool.title,
    description: searchIndicatorTool.description,
    inputSchema: searchIndicatorTool.inputSchema,
    annotations: searchIndicatorTool.annotations,
    execute: async (input) =>
      executeSearchIndicator(SearchIndicatorInputSchema.parse(input)),
  },
  {
    name: getTimeseriesTool.name,
    title: getTimeseriesTool.title,
    description: getTimeseriesTool.description,
    inputSchema: getTimeseriesTool.inputSchema,
    annotations: getTimeseriesTool.annotations,
    execute: async (input) =>
      executeGetTimeseries(GetTimeseriesInputSchema.parse(input)),
  },
  {
    name: compareIndicatorsTool.name,
    title: compareIndicatorsTool.title,
    description: compareIndicatorsTool.description,
    inputSchema: compareIndicatorsTool.inputSchema,
    annotations: compareIndicatorsTool.annotations,
    execute: async (input) =>
      executeCompareIndicators(CompareIndicatorsInputSchema.parse(input)),
  },
  {
    name: getDashboardTool.name,
    title: getDashboardTool.title,
    description: getDashboardTool.description,
    inputSchema: getDashboardTool.inputSchema,
    annotations: getDashboardTool.annotations,
    execute: async (input) =>
      executeGetDashboard(GetDashboardInputSchema.parse(input)),
  },
  {
    name: getRealEstatePriceTool.name,
    title: getRealEstatePriceTool.title,
    description: getRealEstatePriceTool.description,
    inputSchema: getRealEstatePriceTool.inputSchema,
    annotations: getRealEstatePriceTool.annotations,
    execute: async (input) =>
      executeGetRealEstatePrice(GetRealEstatePriceInputSchema.parse(input)),
  },
  {
    name: getHousingIndexTool.name,
    title: getHousingIndexTool.title,
    description: getHousingIndexTool.description,
    inputSchema: getHousingIndexTool.inputSchema,
    annotations: getHousingIndexTool.annotations,
    execute: async (input) =>
      executeGetHousingIndex(GetHousingIndexInputSchema.parse(input)),
  },
  {
    name: getJeonseRatioTool.name,
    title: getJeonseRatioTool.title,
    description: getJeonseRatioTool.description,
    inputSchema: getJeonseRatioTool.inputSchema,
    annotations: getJeonseRatioTool.annotations,
    execute: async (input) =>
      executeGetJeonseRatio(GetJeonseRatioInputSchema.parse(input)),
  },
  {
    name: correlateMacroRealestateTool.name,
    title: correlateMacroRealestateTool.title,
    description: correlateMacroRealestateTool.description,
    inputSchema: correlateMacroRealestateTool.inputSchema,
    annotations: correlateMacroRealestateTool.annotations,
    execute: async (input) =>
      executeCorrelateMacroRealestate(CorrelateMacroRealestateInputSchema.parse(input)),
  },
  // WO-090~093: v3.0 주식 6 도구 (15/15 완성)
  {
    name: getDisclosureTool.name,
    title: getDisclosureTool.title,
    description: getDisclosureTool.description,
    inputSchema: getDisclosureTool.inputSchema,
    annotations: getDisclosureTool.annotations,
    execute: async (input) =>
      executeGetDisclosure(GetDisclosureInputSchema.parse(input)),
  },
  {
    name: getFinancialsTool.name,
    title: getFinancialsTool.title,
    description: getFinancialsTool.description,
    inputSchema: getFinancialsTool.inputSchema,
    annotations: getFinancialsTool.annotations,
    execute: async (input) =>
      executeGetFinancials(GetFinancialsInputSchema.parse(input)),
  },
  {
    name: getStockPriceTool.name,
    title: getStockPriceTool.title,
    description: getStockPriceTool.description,
    inputSchema: getStockPriceTool.inputSchema,
    annotations: getStockPriceTool.annotations,
    execute: async (input) =>
      executeGetStockPrice(GetStockPriceInputSchema.parse(input)),
  },
  {
    name: getMarketIndexTool.name,
    title: getMarketIndexTool.title,
    description: getMarketIndexTool.description,
    inputSchema: getMarketIndexTool.inputSchema,
    annotations: getMarketIndexTool.annotations,
    execute: async (input) =>
      executeGetMarketIndex(GetMarketIndexInputSchema.parse(input)),
  },
  {
    name: correlateMacroStockTool.name,
    title: correlateMacroStockTool.title,
    description: correlateMacroStockTool.description,
    inputSchema: correlateMacroStockTool.inputSchema,
    annotations: correlateMacroStockTool.annotations,
    execute: async (input) =>
      executeCorrelateMacroStock(CorrelateMacroStockInputSchema.parse(input)),
  },
  {
    name: correlateStockRealestateTool.name,
    title: correlateStockRealestateTool.title,
    description: correlateStockRealestateTool.description,
    inputSchema: correlateStockRealestateTool.inputSchema,
    annotations: correlateStockRealestateTool.annotations,
    execute: async (input) =>
      executeCorrelateStockRealestate(CorrelateStockRealestateInputSchema.parse(input)),
  },
  // 🎉 v3.0 주식 6/6 완성 (2026-05-25). **15/15 도구**.
  // 시너지 2종 (correlate_macro_stock + correlate_stock_realestate ⭐⭐ 한국 유일) 포함.
  // ============================================================
  // v1.1 (2026-05-31 WO-112) — DART DS004 지분공시 2 도구 추가 = 17/17
  // 자본시장법 §147 (5% 룰) + §148·149 (임원·주요주주). *조회만*, 해석 X.
  // ============================================================
  {
    name: getMajorHoldingsTool.name,
    title: getMajorHoldingsTool.title,
    description: getMajorHoldingsTool.description,
    inputSchema: getMajorHoldingsTool.inputSchema,
    annotations: getMajorHoldingsTool.annotations,
    execute: async (input) =>
      executeGetMajorHoldings(GetMajorHoldingsInputSchema.parse(input)),
  },
  {
    name: getExecutiveHoldingsTool.name,
    title: getExecutiveHoldingsTool.title,
    description: getExecutiveHoldingsTool.description,
    inputSchema: getExecutiveHoldingsTool.inputSchema,
    annotations: getExecutiveHoldingsTool.annotations,
    execute: async (input) =>
      executeGetExecutiveHoldings(GetExecutiveHoldingsInputSchema.parse(input)),
  },
  // v1.3 — track_apartment_trend (RTMS 월 순회 시계열). 17 → 18 도구.
  // 과거 실거래 집계만, 해석·전망 0건 (자본시장법 영구 잠금).
  {
    name: trackApartmentTrendTool.name,
    title: trackApartmentTrendTool.title,
    description: trackApartmentTrendTool.description,
    inputSchema: trackApartmentTrendTool.inputSchema,
    annotations: trackApartmentTrendTool.annotations,
    execute: async (input) =>
      executeTrackApartmentTrend(TrackApartmentTrendInputSchema.parse(input)),
  },
  // v1.4 (WO-124) — search_company. 18 → 19 도구. KNOWN_COMPANIES 한계 해소.
  {
    name: searchCompanyTool.name,
    title: searchCompanyTool.title,
    description: searchCompanyTool.description,
    inputSchema: searchCompanyTool.inputSchema,
    annotations: searchCompanyTool.annotations,
    execute: async (input) =>
      executeSearchCompany(SearchCompanyInputSchema.parse(input)),
  },
  // v1.5 — 관세청 수출입실적. 19 → 21 도구.
  {
    name: getTradeByHsTool.name,
    title: getTradeByHsTool.title,
    description: getTradeByHsTool.description,
    inputSchema: getTradeByHsTool.inputSchema,
    annotations: getTradeByHsTool.annotations,
    execute: async (input) =>
      executeGetTradeByHs(GetTradeByHsInputSchema.parse(input)),
  },
  {
    name: getTradeUnitPriceTool.name,
    title: getTradeUnitPriceTool.title,
    description: getTradeUnitPriceTool.description,
    inputSchema: getTradeUnitPriceTool.inputSchema,
    annotations: getTradeUnitPriceTool.annotations,
    execute: async (input) =>
      executeGetTradeUnitPrice(GetTradeUnitPriceInputSchema.parse(input)),
  },
  // 요청 #2·#5 — DART 주요계정 배치/다중 (매출 나우캐스트). 21 → 23 도구.
  {
    name: dartSingleAccountTool.name,
    title: dartSingleAccountTool.title,
    description: dartSingleAccountTool.description,
    inputSchema: dartSingleAccountTool.inputSchema,
    annotations: dartSingleAccountTool.annotations,
    execute: async (input) =>
      executeDartSingleAccount(DartSingleAccountInputSchema.parse(input)),
  },
  {
    name: dartMultiAccountTool.name,
    title: dartMultiAccountTool.title,
    description: dartMultiAccountTool.description,
    inputSchema: dartMultiAccountTool.inputSchema,
    annotations: dartMultiAccountTool.annotations,
    execute: async (input) =>
      executeDartMultiAccount(DartMultiAccountInputSchema.parse(input)),
  },
  // 요청 #1 — 시군구별 품목별 수출 (밀양 kill-switch). 23 → 24 도구.
  {
    name: getTradeBySigunguTool.name,
    title: getTradeBySigunguTool.title,
    description: getTradeBySigunguTool.description,
    inputSchema: getTradeBySigunguTool.inputSchema,
    annotations: getTradeBySigunguTool.annotations,
    execute: async (input) =>
      executeGetTradeBySigungu(GetTradeBySigunguInputSchema.parse(input)),
  },
  // v1.10 — ETF 시세 (GetSecuritiesProductInfoService, get_stock_price와 별개 데이터셋). 24 → 25 도구.
  {
    name: getEtfPriceTool.name,
    title: getEtfPriceTool.title,
    description: getEtfPriceTool.description,
    inputSchema: getEtfPriceTool.inputSchema,
    annotations: getEtfPriceTool.annotations,
    execute: async (input) =>
      executeGetEtfPrice(GetEtfPriceInputSchema.parse(input)),
  },
];

// ============================================================
// MCP Server
// ============================================================
const server = new Server(
  {
    name: "korea-finance-mcp",
    version: "1.10.0", // v1.10 — get_etf_price 신규(ETF는 개별주식과 별개 데이터셋). 도구 24 → 25
  },
  {
    capabilities: {
      tools: {},
    },
  },
);

// list_tools 핸들러
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS.map((t) => ({
    name: t.name,
    ...(t.title && { title: t.title }), // WO-085 Anthropic Directory 필수
    description: t.description,
    inputSchema: zodToJsonSchema(t.inputSchema),
    ...(t.annotations && { annotations: t.annotations }), // WO-085
  })),
}));

// call_tool 핸들러
server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
  const tool = TOOLS.find((t) => t.name === req.params.name);
  if (!tool) {
    throw new Error(`[mcp] Unknown tool: ${req.params.name}`);
  }
  try {
    const input = req.params.arguments ?? {};
    const sid = (extra as { sessionId?: string } | undefined)?.sessionId;
    const result = await withMetrics(
      tool.name,
      extractKeywords(tool.name, input),
      () => tool.execute(input),
      { sessionId: sid, clientType: "stdio" },
    );
    // result는 ToolResponse<T> 형태 — serializeForMcp로 변환
    return serializeForMcp(result as Parameters<typeof serializeForMcp>[0]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [
        {
          type: "text" as const,
          text: `❌ 도구 실행 오류: ${message}\n\n공식 사이트에서 직접 확인 권장.`,
        },
      ],
      isError: true,
    };
  }
});

// ============================================================
// 운영 메트릭 키워드 추출 (v1.2) — 공개정보만 (지역·매물·종목·지표). 사용자 식별 정보 0.
// 규약: [[korea-finance-mcp/realestate-demand-collection-design]] §2
// ============================================================
function extractKeywords(name: string, input: unknown): string[] {
  const i = (input ?? {}) as Record<string, unknown>;
  const s = (v: unknown): string | null =>
    v === undefined || v === null || v === "" ? null : String(v);
  let keys: (string | null)[];
  switch (name) {
    case "get_realestate_price":
      keys = [s(i.region_code), s(i.property_type) ?? "apt"];
      break;
    case "track_apartment_trend":
      keys = [s(i.region_code), s(i.apt_name), s(i.property_type) ?? "apt", s(i.area)];
      break;
    case "get_housing_index":
    case "get_jeonse_ratio":
      keys = [s(i.region)];
      break;
    case "correlate_macro_realestate":
      keys = [s(i.region), s(i.macro_code)];
      break;
    case "get_indicator":
    case "get_timeseries":
      keys = [s(i.indicator_code)];
      break;
    case "search_indicator":
      keys = [s(i.query)];
      break;
    case "get_trade_by_hs":
    case "get_trade_unit_price":
      keys = [s(i.hs), s(i.country)];
      break;
    case "dart_single_account":
    case "dart_multi_account":
      keys = Array.isArray(i.corp_codes) ? (i.corp_codes as unknown[]).map((x) => String(x)) : [];
      break;
    case "get_trade_by_sigungu":
      keys = [s(i.sido), s(i.hs), s(i.sigungu)];
      break;
    case "compare_indicators":
      keys = Array.isArray(i.indicator_codes)
        ? (i.indicator_codes as unknown[]).map((x) => String(x))
        : [];
      break;
    case "get_stock_price":
    case "correlate_macro_stock":
    case "get_etf_price":
      keys = [s(i.ticker)];
      break;
    case "correlate_stock_realestate":
      keys = [s(i.ticker), s(i.region)];
      break;
    case "search_company":
      keys = [s(i.query) ?? s(i.name)];
      break;
    case "get_disclosure":
    case "get_financials":
    case "get_major_holdings":
    case "get_executive_holdings":
      keys = [s(i.corp_code) ?? s(i.corp_name) ?? s(i.company)];
      break;
    default:
      keys = [];
  }
  return keys.filter((k): k is string => Boolean(k));
}

// ============================================================
// Zod → JSON Schema (간이 변환 — MCP 표준 응답용)
// ============================================================
function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  // v0.x: Zod 스키마를 JSON Schema로 정밀 변환하는 라이브러리는 v0.2에서 도입.
  // 현재는 도구 description에 입력 설명을 충분히 담아 우회.
  if (schema instanceof z.ZodObject) {
    const shape = schema.shape as Record<string, z.ZodTypeAny>;
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [key, value] of Object.entries(shape)) {
      const inner = unwrapZod(value);
      const description = value.description ?? inner.description ?? "";
      if (inner instanceof z.ZodArray) {
        properties[key] = {
          type: "array",
          items: { type: zodTypeName(inner.element as z.ZodTypeAny) },
          description,
        };
      } else {
        properties[key] = { type: zodTypeName(inner), description };
      }
      if (!value.isOptional()) required.push(key);
    }
    return {
      type: "object",
      properties,
      required,
    };
  }
  return { type: "object" };
}

function unwrapZod(s: z.ZodTypeAny): z.ZodTypeAny {
  let cur: z.ZodTypeAny = s;
  for (let i = 0; i < 6; i++) {
    if (cur instanceof z.ZodOptional) cur = cur.unwrap();
    else if (cur instanceof z.ZodDefault) cur = cur.removeDefault();
    else if (cur instanceof z.ZodEffects) cur = cur.innerType();
    else break;
  }
  return cur;
}

function zodTypeName(s: z.ZodTypeAny): string {
  const inner = unwrapZod(s);
  if (inner instanceof z.ZodString) return "string";
  if (inner instanceof z.ZodNumber) return "number";
  if (inner instanceof z.ZodBoolean) return "boolean";
  if (inner instanceof z.ZodEnum) return "string";
  if (inner instanceof z.ZodArray) return "array";
  return "string";
}

// ============================================================
// Bootstrap
// ============================================================
async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(
    `[korea-finance-mcp] server v0.2.0 running — ${TOOLS.length} tool(s) registered\n`,
  );
}

main().catch((err) => {
  process.stderr.write(`[korea-finance-mcp] fatal: ${err}\n`);
  process.exit(1);
});
