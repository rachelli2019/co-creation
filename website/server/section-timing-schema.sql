-- Per-section timing: brainstorm start, final story submission, and seconds used per section.
-- Run once in the Supabase SQL editor BEFORE deploying. Safe to re-run.
begin;
alter table public.sessions add column if not exists brainstorm_started_at timestamptz;
alter table public.sessions add column if not exists final_submitted_at timestamptz;
alter table public.sessions add column if not exists section_seconds jsonb;
notify pgrst, 'reload schema';
select 'ok';
commit;
