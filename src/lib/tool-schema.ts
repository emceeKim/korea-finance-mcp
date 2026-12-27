/**
 * korea-finance-mcp — Zod 입력 스키마 → MCP 도구 inputSchema (JSON Schema)
 *
 * 클라이언트(LLM)는 여기서 나간 스키마만 보고 인자를 채운다. 필수 여부·허용값·형식·기본값·배열 구조가
 * 빠지면 잘못된 호출로 이어지므로 직접 변환하지 않고 검증된 라이브러리를 쓴다.
 */

import type { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";

export function toInputSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const { $schema: _omit, ...json } = zodToJsonSchema(schema, {
    $refStrategy: "none",
    // Zod는 모르는 인자를 무시한다 → 스키마도 거부로 표시하지 않는다
    removeAdditionalStrategy: "strict",
  }) as Record<string, unknown>;
  return json;
}
