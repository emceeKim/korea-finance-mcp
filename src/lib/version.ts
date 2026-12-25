/**
 * 서버 버전 — package.json이 유일한 원본. (src/·dist/ 어디서 실행해도 두 단계 위가 패키지 루트)
 */

import { createRequire } from "node:module";

export const SERVER_VERSION: string = (
  createRequire(import.meta.url)("../../package.json") as { version: string }
).version;
