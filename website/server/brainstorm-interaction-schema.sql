-- Apply to databases that already have interaction-schema.sql, before deploying brainstorm logging.
begin;
set local lock_timeout = '5s';
alter table public.interaction_events drop constraint if exists interaction_events_phase_check;
alter table public.interaction_events add constraint interaction_events_phase_check
 check (phase in ('brainstorm','rough','final'));
notify pgrst,'reload schema';
commit;
