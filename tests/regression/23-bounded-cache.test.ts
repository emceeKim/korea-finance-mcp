/**
 * 회귀 bc-01 ~ bc-03 — 응답 캐시의 크기 상한
 *
 * 여러 지역·기간을 조회할수록 캐시가 끝없이 늘어 256MB 운영 기기의 메모리를 채울 수 있었다.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { BoundedCache } from "../../src/lib/bounded-cache.js";
import { fetchRtmsTrades } from "../../src/lib/realestate.js";

const entry = (rows: number) => ({ ts: Date.now(), data: Array.from({ length: rows }, (_, i) => i) });

describe("응답 캐시 상한 bc-01~03", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("bc-01: 행 수가 상한을 넘으면 오래된 것부터 버리고, 방금 넣은 것은 남긴다", () => {
    const c = new BoundedCache<number[]>(100);
    c.set("a", entry(40));
    c.set("b", entry(40));
    c.set("a", entry(40)); // 다시 저장하면 최근 항목이 된다
    c.set("c", entry(40));
    expect([...c.keys()]).toEqual(["a", "c"]);
    c.set("big", entry(500));
    expect([...c.keys()]).toEqual(["big"]);
    c.set("d", entry(10));
    expect([...c.keys()]).toEqual(["d"]);
  });

  it("bc-02: 빈 결과만 계속 쌓여도, 지우거나 비운 뒤에도 상한이 맞는다", () => {
    const c = new BoundedCache<number[]>(100);
    for (let i = 0; i < 1000; i++) c.set(`k${i}`, entry(0));
    expect(c.size).toBe(100);
    c.clear();
    for (let i = 0; i < 5; i++) { c.set("x", entry(90)); c.delete("x"); }
    c.set("y", entry(90));
    expect([...c.keys()]).toEqual(["y"]);
  });

  it("bc-03: 실거래 조회는 상한 안에서는 재사용하고, 밀려난 지역은 다시 조회한다", async () => {
    const page = `<response><header><resultCode>000</resultCode></header><body><items>${
      "<item><aptNm>시험</aptNm><dealAmount>10,000</dealAmount><dealDay>5</dealDay><dealMonth>5</dealMonth><dealYear>2026</dealYear><excluUseAr>84.9</excluUseAr><floor>3</floor></item>".repeat(999)
    }</items></body></response>`;
    let calls = 0;
    vi.stubEnv("DATA_GO_KR_API_KEY", "k");
    vi.stubGlobal("fetch", async () => (calls++, new Response(page)));
    const get = (month: number) =>
      fetchRtmsTrades({ property_type: "apt", region_code: "11110", year_month: String(200001 + month) });
    await get(0);
    await get(0);
    expect(calls, "같은 조건은 재사용").toBe(1);
    for (let m = 1; m <= 20; m++) await get(m); // 1,000 × 21 > 20,000
    await get(0);
    expect(calls, "밀려난 항목은 다시 조회").toBe(22);
  });
});
