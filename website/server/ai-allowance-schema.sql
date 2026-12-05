-- Per-participant AI token allowance (250k input / 150k output incl. reasoning; set in code), enforced in server/study.mjs.
-- Run once in the Supabase SQL editor BEFORE deploying the allowance code. Safe to re-run.
begin;
alter table public.ai_requests drop constraint if exists ai_requests_request_number_check;  -- removes the 15-request limit
alter table public.ai_requests drop constraint if exists ai_requests_positive_number;
alter table public.ai_requests add constraint ai_requests_positive_number check (request_number > 0);
alter table public.ai_requests add column if not exists input_tokens bigint check (input_tokens >= 0);
alter table public.ai_requests add column if not exists output_tokens bigint check (output_tokens >= 0);
alter table public.ai_requests add column if not exists settled_at timestamptz;
notify pgrst, 'reload schema';
commit;
-- Requests made before this migration have null token counts and are not charged.
-- To reset a participant stuck on an unsettled request (rare: server crash mid-request):
--   update public.ai_requests set output_tokens = 0, settled_at = now()
--   where settled_at is null and session_id in (select id from public.sessions where prolific_id = 'LAB-...');
