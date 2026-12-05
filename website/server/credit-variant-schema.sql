-- Randomized credit-question wording (unprimed vs idea-primed), assigned once per session at the survey.
-- Run once in the Supabase SQL editor BEFORE deploying. Safe to re-run.
begin;
alter table public.sessions add column if not exists credit_variant text check (credit_variant in ('unprimed','idea_primed'));
notify pgrst, 'reload schema';
commit;
