#!/usr/bin/env tsx
/**
 * 라이브 스모크 — 지수시세정보(15094807)·증권상품시세정보(15094806 ETF) 활용신청 재확인.
 * 실행: npx tsx scripts/smoke-krx-index-etf.ts
 */
import { config } from "dotenv";
config();

import { fetchKrxMarketIndex } from "../src/lib/krx.js";
import { fetchKrxEtfPrice } from "../src/lib/krx.js";

function recentRange(): { bgnDt: string; endDt: string } {
  const now = new Date();
  const end = new Date(now.getTime() - 2 * 24 * 3600 * 1000);
  const start = new Date(end.getTime() - 14 * 24 * 3600 * 1000);
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  return { bgnDt: fmt(start), endDt: fmt(end) };
}

async function main() {
  const { bgnDt, endDt } = recentRange();
  console.log(`[range] ${bgnDt} ~ ${endDt}\n`);

  console.log("=== 1) get_market_index (지수시세정보 15094807) — KOSPI ===");
  try {
    const idx = await fetchKrxMarketIndex({ index_code: "KOSPI", bgnDt, endDt });
    console.log(`[OK] rows=${idx.length}`);
    if (idx[0]) console.log(JSON.stringify(idx[0], null, 2));
  } catch (err) {
    console.log(`[FAIL] ${err instanceof Error ? err.message : String(err)}`);
  }

  console.log("\n=== 2) get_etf_price (증권상품시세정보 15094806) — KODEX 200 (069500) ===");
  try {
    const etf = await fetchKrxEtfPrice({ ticker: "069500", bgnDt, endDt });
    console.log(`[OK] rows=${etf.length}`);
    if (etf[0]) console.log(JSON.stringify(etf[0], null, 2));
  } catch (err) {
    console.log(`[FAIL] ${err instanceof Error ? err.message : String(err)}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
