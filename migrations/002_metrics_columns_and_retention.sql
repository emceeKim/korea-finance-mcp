-- korea-finance-mcp — 운영 기록 컬럼 정리 + 90일 자동 삭제
--
-- 여러 번 실행해도 안전하다. Supabase SQL Editor에서 1회 실행.
--
-- ⚠️ 2번을 실행하면 다음 예약 시각부터 90일이 지난 기록이 *영구 삭제*된다 (복구 불가).
--    오래된 기록을 남기고 싶으면 실행 전에 내보내기(Export)로 백업할 것.

-- 1) 서버가 기록하는 컬럼 중 001에 없던 것 (이미 있으면 건너뜀)
ALTER TABLE public.kfin_tool_calls ADD COLUMN IF NOT EXISTS session_hash TEXT;
ALTER TABLE public.kfin_tool_calls ADD COLUMN IF NOT EXISTS client_type TEXT;
ALTER TABLE public.kfin_tool_calls ADD COLUMN IF NOT EXISTS result_count INTEGER;
CREATE INDEX IF NOT EXISTS idx_kfin_tool_calls_session_hash
  ON public.kfin_tool_calls(session_hash);

-- 2) 매일 03:17 (한국 시간)에 90일 지난 기록 삭제 — PRIVACY.md §1의 보관 기간과 같아야 한다
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule(
  'kfin-tool-calls-retention',
  '17 18 * * *',
  $$DELETE FROM public.kfin_tool_calls WHERE created_at < now() - interval '90 days'$$
);

-- 확인: SELECT * FROM cron.job WHERE jobname = 'kfin-tool-calls-retention';
-- 중지: SELECT cron.unschedule('kfin-tool-calls-retention');

-- ============================================================
-- 운영 쿼리 — 자체 점검·자동 수집기를 뺀 실사용만 보기
-- ============================================================
-- SELECT tool_name,
--        COUNT(*) AS calls,
--        COUNT(DISTINCT session_hash) AS sessions,
--        COUNT(*) FILTER (WHERE result_code LIKE 'ERROR_INPUT%') AS bad_input,
--        COUNT(*) FILTER (WHERE result_code LIKE 'ERROR_%' AND result_code NOT LIKE 'ERROR_INPUT%') AS failures,
--        COUNT(*) FILTER (WHERE result_code = 'RATE_LIMITED') AS limited_windows,
--        COUNT(*) FILTER (WHERE result_code = 'OK' AND result_count = 0) AS empty_results
-- FROM public.kfin_tool_calls
-- WHERE created_at >= now() - interval '7 days'
--   AND COALESCE(client_type, '') <> 'healthcheck'
--   AND COALESCE(client_type, '') NOT LIKE 'bot:%'
-- GROUP BY tool_name
-- ORDER BY calls DESC;
