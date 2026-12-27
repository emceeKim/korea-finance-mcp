/**
 * 회귀 dt-01 — DART 호출의 제한 시간
 *
 * 제한 시간이 없어 상류가 멈추면 도구가 끝나지 않았다. 모든 DART 요청에 제한 시간이 붙는지 고정한다.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import * as dart from "../../src/lib/dart.js";

describe("DART 제한 시간", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    dart._resetCorpDirCache();
  });

  it("dt-01: DART로 나가는 모든 요청에 제한 시간이 있다", async () => {
    const calls: Array<{ path: string; limited: boolean }> = [];
    vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
      calls.push({ path: new URL(u).pathname.split("/").pop()!, limited: init?.signal instanceof AbortSignal });
      return new Response('{"status":"013","message":"조회된 데이타가 없습니다."}');
    });
    const k = { api_key: "k", corp_code: "00126380" };
    const y = { bsns_year: "2025", reprt_code: "11011" } as const;
    await Promise.allSettled([
      dart.fetchDartDisclosure({ ...k, bgn_de: "20260101", end_de: "20260131" }),
      dart.fetchDartFinancials({ ...k, ...y }),
      dart.fetchDartSingleAccount({ ...k, ...y }),
      dart.fetchDartMultiAccount({ api_key: "k", corp_codes: ["00126380"], ...y }),
      dart.fetchDartCompanyInfo("00126380", "k"),
      dart.fetchDartMajorStock(k),
      dart.fetchDartExecutiveStock(k),
      dart.loadCorpDirectory("k"),
    ]);
    expect(calls.map((c) => c.path).sort()).toEqual([
      "company.json", "corpCode.xml", "elestock.json", "fnlttMultiAcnt.json", "fnlttSinglAcnt.json",
      "fnlttSinglAcntAll.json", "list.json", "majorstock.json",
    ]);
    expect(calls.filter((c) => !c.limited)).toEqual([]);
  });
});
