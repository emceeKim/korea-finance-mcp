/**
 * 회귀 18 — DART 주요계정 배치/다중 (dart_single_account · dart_multi_account)
 *
 * 양보 불가:
 *  - 슬림: 매출액·영업이익만 (account 화이트리스트 부분일치)
 *  - fs_div 필터 (consolidated true→CFS / false→OFS)
 *  - 금액 파싱(콤마 제거) → number, 빈/'-'→null (추측 금지)
 *  - 배치: single은 corp_codes 순회, multi는 1회 호출
 *  - corp_codes 문자열 강제(클라이언트) → 배열 정규화 (v1.6.1)
 *  - 표준 응답 4필드 + 환각 금지어 0건
 *  - AT-1(스펙): 삼양 매출액 1,714,106,512,699
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";

vi.mock("../../src/lib/dart.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/dart.js")>();
  return { ...actual, fetchDartSingleAccount: vi.fn(), fetchDartMultiAccount: vi.fn() };
});

import {
  executeDartSingleAccount,
  DartSingleAccountInputSchema,
  parseKrwAmount,
} from "../../src/tools/dart_single_account.js";
import {
  executeDartMultiAccount,
  DartMultiAccountInputSchema,
} from "../../src/tools/dart_multi_account.js";
import { fetchDartSingleAccount, fetchDartMultiAccount, _mockDartAccount } from "../../src/lib/dart.js";
import { assertStandardResponse } from "../setup.js";

const mSingle = vi.mocked(fetchDartSingleAccount);
const mMulti = vi.mocked(fetchDartMultiAccount);

describe("dart_single_account 회귀 da-01~06", () => {
  beforeEach(() => { mSingle.mockReset(); });

  it("da-01: 배치 2사 + 매출액·영업이익 슬림 + CFS", async () => {
    mSingle.mockImplementation(async ({ corp_code }) => [
      _mockDartAccount({ corp_code, account_nm: "매출액", fs_div: "CFS", thstrm_amount: "1,000,000" }),
      _mockDartAccount({ corp_code, account_nm: "영업이익", fs_div: "CFS", thstrm_amount: "100,000" }),
      _mockDartAccount({ corp_code, account_nm: "자산총계", fs_div: "CFS", thstrm_amount: "9,999" }),
      _mockDartAccount({ corp_code, account_nm: "매출액", fs_div: "OFS", thstrm_amount: "888" }),
    ]);
    const input = DartSingleAccountInputSchema.parse({
      corp_codes: ["00126955", "00109718"], bsns_year: "2025", reprt_code: "11014",
    });
    const result = await executeDartSingleAccount(input);
    assertStandardResponse(result, { allowNoData: true });
    const d = (result as { data: { rows: Array<{ corp_code: string; account_nm: string; amount_krw: number; fs_div: string }> } }).data;
    expect(mSingle).toHaveBeenCalledTimes(2);
    expect(d.rows).toHaveLength(4);
    expect(d.rows.every((r) => r.fs_div === "CFS")).toBe(true);
    expect(d.rows.find((r) => r.account_nm === "매출액")?.amount_krw).toBe(1000000);
    expect(d.rows.some((r) => r.account_nm === "자산총계")).toBe(false);
  });

  it("da-02: AT-1 — 삼양 3분기 누계 매출 1,714,106,512,699 (cumulative_krw)", async () => {
    // 실측: 2025 3분기 → thstrm_amount=632B(분기 3M), thstrm_add_amount=1,714B(9개월 누계)
    mSingle.mockResolvedValueOnce([
      _mockDartAccount({ corp_code: "00126955", account_nm: "매출액", fs_div: "CFS",
        thstrm_amount: "632,015,696,590", thstrm_add_amount: "1,714,106,512,699" }),
    ]);
    const input = DartSingleAccountInputSchema.parse({
      corp_codes: ["00126955"], bsns_year: "2025", reprt_code: "11014",
    });
    const result = await executeDartSingleAccount(input);
    const row = (result as { data: { rows: Array<{ amount_krw: number; cumulative_krw: number }> } }).data.rows[0];
    expect(row.amount_krw).toBe(632015696590);      // 해당 분기(3M)
    expect(row.cumulative_krw).toBe(1714106512699); // 9개월 누계 = AT-1
  });

  it("da-03: consolidated=false → OFS 필터", async () => {
    mSingle.mockResolvedValueOnce([
      _mockDartAccount({ account_nm: "매출액", fs_div: "CFS", thstrm_amount: "111" }),
      _mockDartAccount({ account_nm: "매출액", fs_div: "OFS", thstrm_amount: "222" }),
    ]);
    const input = DartSingleAccountInputSchema.parse({
      corp_codes: ["00126955"], bsns_year: "2025", reprt_code: "11011", consolidated: false,
    });
    const result = await executeDartSingleAccount(input);
    const rows = (result as { data: { rows: Array<{ amount_krw: number; fs_div: string }> } }).data.rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].fs_div).toBe("OFS");
    expect(rows[0].amount_krw).toBe(222);
  });

  it("da-04: 계정 부분일치 — '수익(매출액)' ⊇ '매출액'", async () => {
    mSingle.mockResolvedValueOnce([
      _mockDartAccount({ account_nm: "수익(매출액)", fs_div: "CFS", thstrm_amount: "500" }),
    ]);
    const input = DartSingleAccountInputSchema.parse({
      corp_codes: ["00126955"], bsns_year: "2025", reprt_code: "11014",
    });
    const result = await executeDartSingleAccount(input);
    expect((result as { data: { rows: unknown[] } }).data.rows).toHaveLength(1);
  });

  it("da-05: 매칭 계정 0 → buildNoData + 경고", async () => {
    mSingle.mockResolvedValueOnce([
      _mockDartAccount({ account_nm: "자산총계", fs_div: "CFS" }),
    ]);
    const input = DartSingleAccountInputSchema.parse({
      corp_codes: ["00126955"], bsns_year: "2025", reprt_code: "11014",
    });
    const result = await executeDartSingleAccount(input);
    const r = result as { data: unknown; warnings?: string[] };
    expect(r.data).toBeNull();
    expect(r.warnings?.join("\n")).toMatch(/매칭 계정 없음/);
  });

  it("da-05b: 받은 값 없이 실패(인증키·한도·연결)가 있으면 '데이터 없음'이 아니라 오류, 일부 성공이면 나머지는 반환", async () => {
    const input = DartSingleAccountInputSchema.parse({
      corp_codes: ["00126955", "00109718"], bsns_year: "2025", reprt_code: "11014",
    });
    mSingle.mockRejectedValue(new Error("[dart] single_account status=020: 요청 제한을 초과하였습니다."));
    await expect(executeDartSingleAccount(input)).rejects.toThrow(/2개 회사 중 2개 조회 실패: .*요청 제한을 초과/);
    // 한 곳은 정상적으로 자료 없음, 나머지는 한도 초과 — 이것도 "데이터 없음"이 아니다
    mSingle.mockReset();
    mSingle.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("status=020: 요청 제한을 초과"));
    await expect(executeDartSingleAccount(input)).rejects.toThrow(/2개 회사 중 1개 조회 실패: .*요청 제한/);
    expect(() => DartSingleAccountInputSchema.parse({ ...input, corp_codes: Array(101).fill("00126955") })).toThrow("최대 100개");

    mSingle.mockReset();
    mSingle.mockRejectedValueOnce(new Error("일시 오류")).mockResolvedValueOnce([_mockDartAccount({ corp_code: "00109718" })]);
    const r = (await executeDartSingleAccount(input)) as { data: { rows: unknown[]; warnings: string[] } };
    expect(r.data.rows).toHaveLength(1);
    expect(r.data.warnings.join("\n")).toContain("00126955 조회 실패: 일시 오류");
  });

  it("da-06a: corp_code 형식 오류 → ZodError", () => {
    expect(() => DartSingleAccountInputSchema.parse({
      corp_codes: ["123"], bsns_year: "2025", reprt_code: "11014",
    })).toThrow(z.ZodError);
  });

  it("da-06b: reprt_code enum 외 값 → ZodError", () => {
    expect(() => DartSingleAccountInputSchema.parse({
      corp_codes: ["00126955"], bsns_year: "2025", reprt_code: "9999",
    })).toThrow(z.ZodError);
  });
});

describe("dart_multi_account 회귀 dm-01~03", () => {
  beforeEach(() => { mMulti.mockReset(); });

  it("dm-01: 3사 1회 호출 + corp_name + 정렬", async () => {
    mMulti.mockResolvedValueOnce([
      _mockDartAccount({ corp_code: "00126955", corp_name: "삼양식품", account_nm: "매출액", fs_div: "CFS", thstrm_amount: "1,714,106,512,699" }),
      _mockDartAccount({ corp_code: "00109718", corp_name: "농심", account_nm: "매출액", fs_div: "CFS", thstrm_amount: "2,500,000,000,000" }),
      _mockDartAccount({ corp_code: "00114756", corp_name: "오뚜기", account_nm: "매출액", fs_div: "CFS", thstrm_amount: "2,300,000,000,000" }),
    ]);
    const input = DartMultiAccountInputSchema.parse({
      corp_codes: ["00126955", "00109718", "00114756"], bsns_year: "2025", reprt_code: "11014",
    });
    const result = await executeDartMultiAccount(input);
    assertStandardResponse(result, { allowNoData: true });
    expect(mMulti).toHaveBeenCalledTimes(1);
    const rows = (result as { data: { rows: Array<{ corp_name: string; amount_krw: number }> } }).data.rows;
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.corp_name)).toContain("삼양식품");
    expect(rows.find((r) => r.corp_name === "농심")?.amount_krw).toBe(2500000000000);
  });

  it("dm-02: 응답 누락 corp_code 경고", async () => {
    mMulti.mockResolvedValueOnce([
      _mockDartAccount({ corp_code: "00126955", corp_name: "삼양식품", account_nm: "매출액", fs_div: "CFS", thstrm_amount: "1,000" }),
    ]);
    const input = DartMultiAccountInputSchema.parse({
      corp_codes: ["00126955", "00109718"], bsns_year: "2025", reprt_code: "11014",
    });
    const result = await executeDartMultiAccount(input);
    const w = (result as { data: { warnings: string[] } }).data.warnings.join("\n");
    expect(w).toContain("00109718");
  });

  it("dm-03: corp_codes 51개 → ZodError (최대 50)", () => {
    const many = Array.from({ length: 51 }, (_, i) => String(10000000 + i));
    expect(() => DartMultiAccountInputSchema.parse({
      corp_codes: many, bsns_year: "2025", reprt_code: "11014",
    })).toThrow(z.ZodError);
  });
});

describe("배열 입력 강건성 da-07 (클라이언트 문자열 강제 대응)", () => {
  beforeEach(() => { mSingle.mockReset(); mMulti.mockReset(); });

  it("da-07a: corp_codes 콤마 문자열 → 배열 정규화 (single)", async () => {
    mSingle.mockImplementation(async ({ corp_code }) => [
      _mockDartAccount({ corp_code, account_nm: "매출액", fs_div: "CFS", thstrm_amount: "1,000" }),
     ]);
    const input = DartSingleAccountInputSchema.parse({
      corp_codes: "00126955,00109718", bsns_year: "2025", reprt_code: "11014",
    });
    expect(input.corp_codes).toEqual(["00126955", "00109718"]);
    const result = await executeDartSingleAccount(input);
    expect(mSingle).toHaveBeenCalledTimes(2);
    expect((result as { data: { rows: unknown[] } }).data.rows).toHaveLength(2);
  });

  it("da-07b: corp_codes 공백 구분 문자열 → 배열 (multi)", async () => {
    mMulti.mockResolvedValueOnce([
      _mockDartAccount({ corp_code: "00126955", corp_name: "삼양식품", account_nm: "매출액", fs_div: "CFS", thstrm_amount: "1,000" }),
    ]);
    const input = DartMultiAccountInputSchema.parse({
      corp_codes: "00126955 00109718", bsns_year: "2025", reprt_code: "11014",
    });
    expect(input.corp_codes).toEqual(["00126955", "00109718"]);
    await executeDartMultiAccount(input);
    expect(mMulti).toHaveBeenCalledTimes(1);
  });

  it("da-07c: 문자열이어도 형식 검증 유지 (잘못된 코드 → ZodError)", () => {
    expect(() => DartSingleAccountInputSchema.parse({
      corp_codes: "123,456", bsns_year: "2025", reprt_code: "11014",
    })).toThrow(z.ZodError);
  });
});

describe("parseKrwAmount 유닛 pk-01~02", () => {
  it("pk-01: 콤마·부호 처리", () => {
    expect(parseKrwAmount("1,714,106,512,699")).toBe(1714106512699);
    expect(parseKrwAmount("-50,000")).toBe(-50000);
  });
  it("pk-02: 빈/'-'/undefined → null", () => {
    expect(parseKrwAmount("")).toBeNull();
    expect(parseKrwAmount("-")).toBeNull();
    expect(parseKrwAmount(undefined)).toBeNull();
  });
});
