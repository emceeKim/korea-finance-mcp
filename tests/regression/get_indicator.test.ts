/**
 * 회귀 테스트 — get_indicator
 *
 * 시나리오 5건. 모두 환각 방지 5규칙(CONTRIBUTING §1.1) 위반 여부를 코드 수준에서 검증한다.
 *
 *   #1 정상 응답에 표준 4필드(source/source_url/last_updated_at/disclaimer) + data 포함
 *   #2 ECOS row 0건일 때 buildNoData (data:null + warnings)
 *   #3 DATA_VALUE "-" (빈 값) 시 buildNoData (parseEcosValue null 처리)
 *   #4 ECOS RESULT.CODE 에러 시 throw 전파 (try/catch로 빈 응답 만들지 않음)
 *   #5 indicator_code 빈 문자열 시 ZodError (입력 검증 2차 방어선)
 *
 * 본 파일은 다른 도구 회귀 테스트의 표준 패턴이다.
 */

import { serializeForMcp } from "../../src/lib/response.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { assertStandardResponse, makeEcosResponse, makeEmptyEcosResponse } from "../setup.js";

// ECOS 클라이언트 전체를 모킹 — 실제 네트워크 호출 차단
vi.mock("../../src/lib/ecos.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/ecos.js")>();
  return {
    ...actual,
    fetchEcosStatistic: vi.fn(),
  };
});

import * as ecos from "../../src/lib/ecos.js";
import { executeGetIndicator } from "../../src/tools/get_indicator.js";

const mockFetch = vi.mocked(ecos.fetchEcosStatistic);

describe("get_indicator — 회귀 5건", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    ecos.clearEcosCache();
  });

  // ──────────────────────────────────────────────
  // #1 정상 응답 — 표준 4필드 + 데이터
  // ──────────────────────────────────────────────
  it("#1 정상 응답에 표준 4필드와 indicator data가 포함된다", async () => {
    mockFetch.mockResolvedValueOnce(
      makeEcosResponse([
        {
          STAT_CODE: "722Y001",
          STAT_NAME: "한국은행 기준금리",
          TIME: "202504",
          DATA_VALUE: "3.5",
          UNIT_NAME: "%",
        },
      ]),
    );

    const res = await executeGetIndicator({
      indicator_code: "722Y001",
      cycle: "M",
    });

    assertStandardResponse(res);
    expect(res.source).toBe("한국은행 ECOS API");
    expect(res.source_url).toBe("https://ecos.bok.or.kr/api/");
    expect(res.data).not.toBeNull();
    expect(res.data!.indicator_code).toBe("722Y001");
    expect(res.data!.value).toBe(3.5);
    expect(res.data!.unit).toBe("%");
    expect(res.data!.cycle).toBe("M");
    // last_updated_at은 TIME "202504"에서 ISO로 변환되어야 함
    expect(res.last_updated_at).toBe("2025-04-01T00:00:00Z");
  });

  // ──────────────────────────────────────────────
  // #2 rows 0건 → buildNoData
  // ──────────────────────────────────────────────
  it("#2 ECOS row 0건일 때 buildNoData를 반환한다 (data:null + warnings)", async () => {
    mockFetch.mockResolvedValueOnce(makeEmptyEcosResponse());

    const res = await executeGetIndicator({
      indicator_code: "NONEXIST",
      cycle: "M",
    });

    assertStandardResponse(res, { allowNoData: true });
    expect(res.data).toBeNull();
    expect(res.warnings).toBeDefined();
    expect(res.warnings![0]).toContain("데이터 없음");
    expect(res.warnings![0]).toContain("추측하지 않음");
  });

  // ──────────────────────────────────────────────
  // #3 DATA_VALUE "-" → buildNoData (parseEcosValue null)
  // ──────────────────────────────────────────────
  it("#3 DATA_VALUE가 '-' 또는 빈값일 때 buildNoData를 반환한다 (보간·추측 금지)", async () => {
    mockFetch.mockResolvedValueOnce(
      makeEcosResponse([
        {
          STAT_CODE: "722Y001",
          STAT_NAME: "한국은행 기준금리",
          TIME: "202504",
          DATA_VALUE: "-",
          UNIT_NAME: "%",
        },
      ]),
    );

    const res = await executeGetIndicator({
      indicator_code: "722Y001",
      cycle: "M",
    });

    assertStandardResponse(res, { allowNoData: true });
    expect(res.data).toBeNull();
  });

  // ──────────────────────────────────────────────
  // #4 ECOS 에러 시 throw 전파
  // ──────────────────────────────────────────────
  it("#4 ECOS 에러 발생 시 throw가 전파되어야 한다 (빈 응답으로 숨기지 않음)", async () => {
    mockFetch.mockRejectedValueOnce(
      new Error("[ecos] API 에러 INFO-100: 인증키가 유효하지 않습니다"),
    );

    await expect(
      executeGetIndicator({ indicator_code: "722Y001", cycle: "M" }),
    ).rejects.toThrow(/INFO-100|인증키/);
  });

  // ──────────────────────────────────────────────
  // #5 입력 검증 — 빈 indicator_code
  // ──────────────────────────────────────────────
  it("#5 indicator_code가 빈 문자열이면 ZodError로 거부된다", async () => {
    await expect(
      executeGetIndicator({
        // @ts-expect-error - 의도적으로 잘못된 입력
        indicator_code: "",
        cycle: "M",
      }),
    ).rejects.toThrow();
    // 네트워크 호출이 일어나면 안 됨 — Zod에서 잘렸어야 함
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

// ============================================================
// v1.9 include_delta (#6~#8) — 직전 발표치 대비 변화
//   양보 불가: 변화가 작아도 값을 숨기지 않는다(추가 API 호출 0, meta 플래그만).
// ============================================================
describe("get_indicator — include_delta 회귀 3건", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    ecos.clearEcosCache();
  });

  it("#6: include_delta=true → 직전값·변화율 meta 포함 (추가 API 호출 0)", async () => {
    mockFetch.mockResolvedValueOnce(
      makeEcosResponse([
        { TIME: "202403", DATA_VALUE: "3.00" },
        { TIME: "202404", DATA_VALUE: "3.50" },
      ]),
    );
    const result = await executeGetIndicator({
      indicator_code: "722Y001",
      cycle: "M",
      include_delta: true,
    });
    assertStandardResponse(result);
    expect(mockFetch).toHaveBeenCalledTimes(1); // 델타 때문에 추가 호출하지 않는다
    const meta = (result as { meta?: Record<string, unknown> }).meta!;
    expect(meta.previous_period).toBe("202403");
    expect(meta.previous_value).toBe(3);
    expect(meta.change_abs).toBe(0.5);
    expect(meta.change_pct).toBeCloseTo(16.6667, 3);
    // 값 자체는 항상 반환
    expect((result as { data: { value: number } }).data.value).toBe(3.5);
  });

  it("#7: 변화가 미미해도 값을 절대 숨기지 않는다 (임계치 게이팅은 호출측 몫)", async () => {
    mockFetch.mockResolvedValueOnce(
      makeEcosResponse([
        { TIME: "202403", DATA_VALUE: "3.50" },
        { TIME: "202404", DATA_VALUE: "3.50" },
      ]),
    );
    const result = await executeGetIndicator({
      indicator_code: "722Y001",
      cycle: "M",
      include_delta: true,
    });
    const r = result as { data: { value: number } | null; meta?: Record<string, unknown> };
    expect(r.data).not.toBeNull(); // buildNoData로 둔갑시키지 않음
    expect(r.data!.value).toBe(3.5);
    expect(r.meta!.change_pct).toBe(0);
  });

  it("#8: 직전 유효값 없음 → 추측 대신 delta_note (기본값 false면 델타 필드 자체가 없음)", async () => {
    mockFetch.mockResolvedValueOnce(makeEcosResponse([{ TIME: "202404", DATA_VALUE: "3.50" }]));
    const only = await executeGetIndicator({
      indicator_code: "722Y001",
      cycle: "M",
      include_delta: true,
    });
    const m1 = (only as { meta?: Record<string, unknown> }).meta!;
    expect(m1.delta_note).toMatch(/직전 유효 발표치가 없어/);
    expect(m1.change_pct).toBeUndefined();

    mockFetch.mockResolvedValueOnce(
      makeEcosResponse([
        { TIME: "202403", DATA_VALUE: "3.00" },
        { TIME: "202404", DATA_VALUE: "3.50" },
      ]),
    );
    const off = await executeGetIndicator({ indicator_code: "722Y001", cycle: "M" });
    const m2 = (off as { meta?: Record<string, unknown> }).meta!;
    expect(m2.previous_value).toBeUndefined(); // 기본 false — 기존 응답 형태 불변
  });

  it("#9: 항목이 섞인 응답에서 다른 항목의 값을 '직전 값'으로 쓰지 않는다", async () => {
    mockFetch.mockResolvedValueOnce(
      makeEcosResponse([
        { TIME: "202403", DATA_VALUE: "900", ITEM_CODE1: "0000002" },
        { TIME: "202403", DATA_VALUE: "1300", ITEM_CODE1: "0000001" }, // 바로 앞 달의 마지막 행은 다른 항목
        { TIME: "202404", DATA_VALUE: "1350", ITEM_CODE1: "0000001" },
        { TIME: "202404", DATA_VALUE: "910", ITEM_CODE1: "0000002" },
      ]),
    );
    const r = await executeGetIndicator({ indicator_code: "999Y999", cycle: "M", include_delta: true });
    expect((r as { meta?: Record<string, unknown> }).meta).toMatchObject({ previous_period: "202403", previous_value: 900, change_abs: 10 });
    // 계산만 하고 화면에는 나오지 않던 문제 — 실제로 전달되는 글자에서 확인
    const { text } = serializeForMcp(r).content[0]!;
    expect(text).toMatch(/🔎 조회 정보: .*"previous_value":900.*"change_pct":1\.1111/);
    expect(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("\n\n---\n")))).toMatchObject({ value: 910 });
  });

  it("#10: 같은 시점의 행이 여러 번 와도 직전 값은 이전 시점에서 찾는다", async () => {
    mockFetch.mockResolvedValueOnce(
      makeEcosResponse([
        { TIME: "202403", DATA_VALUE: "900", ITEM_CODE1: "0000002" },
        { TIME: "202404", DATA_VALUE: "905", ITEM_CODE1: "0000002" },
        { TIME: "202404", DATA_VALUE: "910", ITEM_CODE1: "0000002" },
      ]),
    );
    const r = await executeGetIndicator({ indicator_code: "999Y999", cycle: "M", include_delta: true });
    expect((r as { meta?: Record<string, unknown> }).meta).toMatchObject({ previous_period: "202403", previous_value: 900 });
  });
});
