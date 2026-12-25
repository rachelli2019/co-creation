-- Apply before deploying survey v26. Existing records remain valid.
-- Both fields are on the existing private, RLS-protected recall_generations table.
alter table public.recall_generations
  add column if not exists commitment_extraction jsonb,
  add column if not exists commitment_attribution jsonb;
