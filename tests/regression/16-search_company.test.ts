/**
 * 회귀 re-21a ~ re-21g — search_company (v1.4, 19번째 도구, WO-124)
 *
 * 픽스처: tests/fixtures/corpcode-mock*.zip — Python zipfile(외부 검증 구현)로 생성.
 *   파서(unzipSingleEntry)와 생성기가 독립적이어야 자기참조 함정이 없다.
 */

import { deflateRawSync } from "node:zlib";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { z } from "zod";

import {
  unzipSingleEntry,
  loadCorpDirectory,
  searchCorpByName,
  _resetCorpDirCache,
} from "../../src/lib/dart.js";
import {
  executeSearchCompany,
  SearchCompanyInputSchema,
} from "../../src/tools/search_company.js";
import { assertStandardResponse } from "../setup.js";

// 픽스처: Python zipfile(외부 검증 구현)로 생성한 실물 zip을 base64 내장.
//   파일 의존 제거 — CI·로컬 어디서든 동일. 내용: 삼양식품(상장 003230) +
//   삼양식품판매·삼양식품그룹지원(비상장) + 삼성전자(005930), 4개사.
const ZIP_DEFLATED = Buffer.from(
  "UEsDBBQAAAAIAAJGy1xU4LGhHQEAAA4EAAAMAAAAQ09SUENPREUueG1ss7GvyM1RKEstKs7Mz7NVMtQzUFJIzUvOT8nMS7dVCg1x07VQsrfjsilKLS7NKbHjUgACm5zMYigTzE3OLyqIB2pJtTMwMDQyNDcys9FHiKGpy0vMTbV707TnzbSJb7rnvp3UAVULFkdTm5qXDhEPdvSNdPRzV3Dz93cJVnD219PxCXHRg+qEq0LoLi7JT86GOcnYyNjARh9JCKEuF+jPtMr4lMSSVDsjAyMzA0MDQxt9ZFGIh/URPsbneUsQMCTF8297JrxevoSYICDKswr08aehkZmxhQEx/mzZ+GZBy5t5E4iM5OBQYCS7+rg6hwT5+3k6g6JaRw8Y1UTGtKklXWPaiJSYfrV9x+vFO98sb3gzm6jQoGd82+hDszcAUEsBAhQDFAAAAAgAAkbLXFTgsaEdAQAADgQAAAwAAAAAAAAAAAAAAIABAAAAAENPUlBDT0RFLnhtbFBLBQYAAAAAAQABADoAAABHAQAAAAA=",
  "base64",
);
const ZIP_STORED = Buffer.from(
  "UEsDBBQAAAAAAAJGy1xU4LGhDgQAAA4EAAAMAAAAQ09SUENPREUueG1sPD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0iVVRGLTgiPz4KPHJlc3VsdD4KICAgIDxsaXN0PgogICAgICAgIDxjb3JwX2NvZGU+MDAxMjE3MjY8L2NvcnBfY29kZT4KICAgICAgICA8Y29ycF9uYW1lPuyCvOyWkeyLne2SiDwvY29ycF9uYW1lPgogICAgICAgIDxjb3JwX2VuZ19uYW1lPlNBTVlBTkcgRk9PRFMgQ08uLExURC48L2NvcnBfZW5nX25hbWU+CiAgICAgICAgPHN0b2NrX2NvZGU+MDAzMjMwPC9zdG9ja19jb2RlPgogICAgICAgIDxtb2RpZnlfZGF0ZT4yMDI2MDEwMTwvbW9kaWZ5X2RhdGU+CiAgICA8L2xpc3Q+CiAgICA8bGlzdD4KICAgICAgICA8Y29ycF9jb2RlPjAwOTk5OTkxPC9jb3JwX2NvZGU+CiAgICAgICAgPGNvcnBfbmFtZT7sgrzslpHsi53tkojtjJDrp6Q8L2NvcnBfbmFtZT4KICAgICAgICA8Y29ycF9lbmdfbmFtZT48L2NvcnBfZW5nX25hbWU+CiAgICAgICAgPHN0b2NrX2NvZGU+IDwvc3RvY2tfY29kZT4KICAgICAgICA8bW9kaWZ5X2RhdGU+MjAyNjAxMDE8L21vZGlmeV9kYXRlPgogICAgPC9saXN0PgogICAgPGxpc3Q+CiAgICAgICAgPGNvcnBfY29kZT4wMDEyNjM4MDwvY29ycF9jb2RlPgogICAgICAgIDxjb3JwX25hbWU+7IK87ISx7KCE7J6QPC9jb3JwX25hbWU+CiAgICAgICAgPGNvcnBfZW5nX25hbWU+U0FNU1VORyBFTEVDVFJPTklDUyBDTywuTFREPC9jb3JwX2VuZ19uYW1lPgogICAgICAgIDxzdG9ja19jb2RlPjAwNTkzMDwvc3RvY2tfY29kZT4KICAgICAgICA8bW9kaWZ5X2RhdGU+MjAyNjAxMDE8L21vZGlmeV9kYXRlPgogICAgPC9saXN0PgogICAgPGxpc3Q+CiAgICAgICAgPGNvcnBfY29kZT4wMDk5OTk5MjwvY29ycF9jb2RlPgogICAgICAgIDxjb3JwX25hbWU+7IK87JaR7Iud7ZKI6re466O57KeA7JuQPC9jb3JwX25hbWU+CiAgICAgICAgPGNvcnBfZW5nX25hbWU+PC9jb3JwX2VuZ19uYW1lPgogICAgICAgIDxzdG9ja19jb2RlPiA8L3N0b2NrX2NvZGU+CiAgICAgICAgPG1vZGlmeV9kYXRlPjIwMjYwMTAxPC9tb2RpZnlfZGF0ZT4KICAgIDwvbGlzdD4KPC9yZXN1bHQ+UEsBAhQDFAAAAAAAAkbLXFTgsaEOBAAADgQAAAwAAAAAAAAAAAAAAIABAAAAAENPUlBDT0RFLnhtbFBLBQYAAAAAAQABADoAAAA4BAAAAAA=",
  "base64",
);

function stubFetchZip(buf: Buffer) {
  const fn = vi.fn(async () => new Response(new Uint8Array(buf), { status: 200 }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("search_company 회귀 re-21a~j (WO-124)", () => {
  beforeEach(() => {
    process.env.DART_API_KEY = "test-dart-key";
    _resetCorpDirCache();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("re-21a: zero-dep zip 해제 — deflate(실제 DART 형식)·stored 모두", async () => {
    const unzip = async (zip: Buffer) => {
      const chunks: Buffer[] = [];
      for await (const chunk of unzipSingleEntry(zip)) chunks.push(chunk);
      return Buffer.concat(chunks).toString("utf8");
    };
    const xml1 = await unzip(ZIP_DEFLATED);
    const xml2 = await unzip(ZIP_STORED);
    expect(xml1).toContain("<corp_code>00121726</corp_code>");
    expect(xml1).toContain("삼양식품");
    expect(xml2).toBe(xml1); // 두 압축 방식 동일 원문 복원
  });

  it("re-21b: 디렉터리 로드 — 4개사 파싱 + 캐시 (2번째 호출 fetch 0회)", async () => {
    const fetchFn = stubFetchZip(ZIP_DEFLATED);
    const entries = await loadCorpDirectory();
    expect(entries).toHaveLength(4);
    expect(entries[0]).toEqual({
      corp_code: "00121726",
      corp_name: "삼양식품",
      stock_code: "003230",
    });

    await loadCorpDirectory(); // 캐시 히트
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("re-21c: 상장 우선 + 정확명 우선 정렬 — 삼양식품(상장)이 1순위", async () => {
    stubFetchZip(ZIP_DEFLATED);
    const all = await searchCorpByName("삼양식품", { listed_only: false });
    expect(all.map((e) => e.corp_name)).toEqual([
      "삼양식품", // 상장 + 최단명
      "삼양식품판매", // 비상장, 이름 짧은 순
      "삼양식품그룹지원",
    ]);

    const listedOnly = await searchCorpByName("삼양식품"); // 기본 listed_only=true
    expect(listedOnly).toHaveLength(1);
    expect(listedOnly[0]!.corp_code).toBe("00121726");
  });

  it("re-21d: 도구 응답 — 표준 4필드 + matches + corp_code 사용 안내", async () => {
    stubFetchZip(ZIP_DEFLATED);
    const result = await executeSearchCompany(
      SearchCompanyInputSchema.parse({ query: "삼양식품" }),
    );
    assertStandardResponse(result);
    const data = (result as {
      data: { meta: { match_count: number }; matches: Array<{ corp_code: string; stock_code: string }> };
    }).data;
    expect(data.meta.match_count).toBe(1);
    expect(data.matches[0]).toMatchObject({ corp_code: "00121726", stock_code: "003230" });
  });

  it("re-21e: 0건 → buildNoData + 비상장 재검색 안내 (추측 금지)", async () => {
    stubFetchZip(ZIP_DEFLATED);
    const result = await executeSearchCompany(
      SearchCompanyInputSchema.parse({ query: "없는회사명" }),
    );
    assertStandardResponse(result, { allowNoData: true });
    expect((result as { data: unknown }).data).toBeNull();
    expect((result as { warnings: string[] }).warnings.join()).toContain("listed_only=false");
  });

  it("re-21f: 인증키 오류 — zip 아닌 응답 본문을 그대로 노출 (추측 금지)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response('{"status":"010","message":"등록되지 않은 키"}', { status: 200 })),
    );
    await expect(loadCorpDirectory()).rejects.toThrow(/zip이 아님.*등록되지 않은 키/);
  });

  it("re-21h: 큰 목록도 조각 경계에서 빠짐없이 읽고, 크기 표시가 없는 zip도 읽는다", async () => {
    const names = Array.from({ length: 20_000 }, (_, i) => `한글회사이름${i}제이차유동화전문유한회사`);
    const xml = `<?xml version="1.0"?><result>${names
      .map((n, i) => `<list><corp_code>${String(i).padStart(8, "0")}</corp_code><corp_name>${n}</corp_name><corp_eng_name>Co. ${i}</corp_eng_name><stock_code> </stock_code></list>`)
      .join("\n")}</result>`;
    const body = deflateRawSync(Buffer.from(xml));
    for (const declaredSize of [body.length, 0]) {
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(8, 8);
      header.writeUInt32LE(declaredSize, 18);
      _resetCorpDirCache();
      stubFetchZip(Buffer.concat([header, body, Buffer.from("PK\x07\x08 뒤따르는 목차")]));
      const entries = await loadCorpDirectory();
      expect(entries.map((e) => e.corp_name)).toEqual(names);
      expect(entries.at(-1)).toEqual({ corp_code: "00019999", corp_name: names.at(-1), stock_code: "" });
    }
  });

  it("re-21i: 동시에 불려도 목록은 한 번만 받고, 실패는 기억하지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    await expect(Promise.all([loadCorpDirectory(), loadCorpDirectory()])).rejects.toThrow("HTTP 503");
    const fetchFn = stubFetchZip(ZIP_DEFLATED);
    const lists = await Promise.all([loadCorpDirectory(), loadCorpDirectory(), loadCorpDirectory()]);
    expect(lists.map((l) => l.length)).toEqual([4, 4, 4]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("re-21j: 목록을 통째로 풀지 않는다 — 한 조각의 크기가 작게 유지된다", async () => {
    const body = deflateRawSync(Buffer.alloc(20_000_000, "가나다라"));
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(body.length, 18);
    let total = 0;
    let largest = 0;
    for await (const chunk of unzipSingleEntry(Buffer.concat([header, body]))) {
      total += chunk.length;
      largest = Math.max(largest, chunk.length);
    }
    expect(total).toBe(20_000_000);
    expect(largest).toBeLessThan(1_000_000);
  });

  it("re-21g: 입력 검증 — 1자 query ZodError / listed_only 기본 true", () => {
    expect(() => SearchCompanyInputSchema.parse({ query: "삼" })).toThrow(z.ZodError);
    expect(SearchCompanyInputSchema.parse({ query: "삼양" }).listed_only).toBe(true);
  });
});
