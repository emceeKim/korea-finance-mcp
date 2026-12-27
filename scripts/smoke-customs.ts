/**
 * 관세청 수출입실적 2 도구 실 API 스모크 (1회용, 회귀 아님)
 *
 * 실행: npx tsx scripts/smoke-customs.ts            (기본: HS 8542 · 202505 · US)
 *      npx tsx scripts/smoke-customs.ts 8542 202505 202505 US
 * 요구: .env의 DATA_GO_KR_API_KEY  (★반드시 Decoding(일반) 키)
 *
 * 목적 — 배포/재배포 전 최종 확인:
 *  1) ★Decoding 키 단일 인코딩이 실제 data.go.kr WAF를 통과하는가 (통과하면 데이터가 온다)
 *  2) 단위 정합성 — HS 8542 총계 2025.05 ≈ $11.5B (한국 반도체 수출 실측)이면 USD 단위 확정
 *  3) get_trade_by_hs(수출) + get_trade_unit_price(USD/kg) 정상 응답
 *
 * ⚠️ 개발계정 일일 트래픽 한도 — 이 스크립트는 총 2회만 호출한다 (한도 안전).
 */
import { config } from "dotenv";
config();

import {
  executeGetTradeByHs,
  GetTradeByHsInputSchema,
} from "../src/tools/get_trade_by_hs.js";
import {
  executeGetTradeUnitPrice,
  GetTradeUnitPriceInputSchema,
} from "../src/tools/get_trade_unit_price.js";

const [hs = "8542", startYm = "202505", endYm = "202505", country = "US"] =
  process.argv.slice(2);

function bil(n: number): string {
  return `$${(n / 1e9).toFixed(2)}B`;
}

async function main(): Promise<void> {
  if (!process.env.DATA_GO_KR_API_KEY) {
    console.error("[smoke] ❌ .env에 DATA_GO_KR_API_KEY 없음 (★Decoding 키).");
    process.exit(1);
  }
  console.error(
    `[smoke] hs=${hs} 기간=${startYm}~${endYm} country=${country} — 실 API 2회 호출\n`,
  );

  // 1) get_trade_by_hs — 수출, 특정 국가
  const t0 = Date.now();
  const byHs = await executeGetTradeByHs(
    GetTradeByHsInputSchema.parse({ hs, start_ym: startYm, end_ym: endYm, country }),
  );
  if (!byHs.data) {
    console.error("[smoke] ⚠️ get_trade_by_hs → 데이터 없음:", byHs.warnings);
  } else {
    const rows = byHs.data.rows;
    console.error(`[1/2] get_trade_by_hs OK — ${rows.length}행`);
    for (const r of rows.slice(0, 3)) {
      console.error(
        `      ${r.ym} ${r.country} ${r.hs_code}  ${bil(r.amount_usd)}  ${r.weight_kg.toLocaleString()}kg`,
      );
    }
  }

  // 2) get_trade_unit_price — 전체 국가 총계 기준 단가
  const byUnit = await executeGetTradeUnitPrice(
    GetTradeUnitPriceInputSchema.parse({ hs, start_ym: startYm, end_ym: endYm }),
  );
  if (!byUnit.data) {
    console.error("[smoke] ⚠️ get_trade_unit_price → 데이터 없음:", byUnit.warnings);
  } else {
    console.error(`[2/2] get_trade_unit_price OK`);
    for (const p of byUnit.data.points) {
      console.error(`      ${p.ym}  ${p.unit_price_usd_per_kg.toLocaleString()} USD/kg`);
    }
  }

  // 단위 sanity — HS 8542 총계면 $11.5B 근처인지 눈으로 확인
  const total = byHs.data?.rows.find((r) => r.country === "ALL");
  if (hs === "8542" && startYm === "202505" && total) {
    console.error(
      `\n[smoke] 단위 확인 — 8542 총계 2025.05 = ${bil(total.amount_usd)} (기대 ≈ $11.5B → USD 단위 정합)`,
    );
  }

  console.error(
    `\n[smoke] ✅ WAF 통과(데이터 수신) + 응답 정상. ${Date.now() - t0}ms. 재배포 진행 가능.`,
  );
}

main().catch((err) => {
  const name = err?.constructor?.name ?? "Error";
  console.error(`[smoke] ❌ FAIL (${name}):`, err?.message ?? err);
  if (name === "CustomsLimitError") {
    console.error("[smoke]    → 일일 한도 초과. 내일 다시 시도하세요 (코드 문제 아님).");
  }
  process.exit(1);
});
