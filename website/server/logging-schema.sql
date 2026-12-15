-- NEW LOGGING PROJECT ONLY. Do not run on the main study database.
-- If the table already exists, inspect its schema instead of recreating it.
begin;
create table public.interaction_events (
 event_id uuid primary key,
 session_id uuid not null,
 stream_id uuid not null, sequence bigint not null check(sequence>0),
 client_at timestamptz not null, elapsed_ms double precision not null,
 received_at timestamptz not null default now(),
 phase text not null check(phase in ('brainstorm','rough','final')),
 type text not null, target text not null, payload jsonb not null default '{}',
 version integer not null default 1,
 unique(session_id,stream_id,sequence)
);
create index interaction_events_timeline on public.interaction_events(session_id,client_at);
alter table public.interaction_events enable row level security;
revoke all on public.interaction_events from public,anon,authenticated;
grant select, insert on public.interaction_events to service_role;
notify pgrst,'reload schema';
commit;
