# Edit logging: setup and verification

## Data boundary
Main project: participants, session authorization, draft snapshots, canonical drafts, AI responses, surveys, completion, and all historical logs. New logging project: version-2 edit/context events only. No existing records or main schema are migrated or changed by these code changes. Normal study actions still write their usual records.

Before production deployment, verify a consistent backup of the collected data and restore it into a disposable environment. This has NOT been performed by this implementation. Do not use the live collected-data database for synthetic load tests.

## Configure staging first
1. Inspect the new logging table if it already exists. Otherwise apply `website/server/logging-schema.sql` to the NEW logging project only. It has no sessions foreign key. Do not run the old combined interaction migration.
2. Set server-only `LOGGING_SUPABASE_URL` and `LOGGING_SUPABASE_SECRET_KEY`. Keep main `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` unchanged. Never expose these keys via VITE variables.
3. `INTERACTION_LOGGING_ENABLED=false` disables uploads server-side and tells the new client to stop collecting. Otherwise missing configuration returns an optional logging error, never a main-database fallback.
4. Deploy to staging with a separate synthetic main study database. Confirm event rows appear only in the logging project and essential records only in the staging study project.
5. Disable or break logging connectivity and verify draft submission, survey/quiz progression, and completion. Confirm failure messages do not claim essential saves failed just because logs failed.
6. Test supported resume links in another browser. Main authorization is unchanged; unsent local data does not transfer across browsers. Verify no duplicate enrollment and correct server-saved draft recovery.
7. Run a full study with approximately 10 synthetic concurrent participants. Measure essential-save latency/errors, edit delivery delay, event gaps, and memory/I/O. Select larger cohorts only from measured headroom.

## Trace semantics
- DOM input events preserve per-edit capture timestamps. Programmatic changes are recorded on the React update. UTF-16 offsets and inserted/deleted text describe edits; inputType and composition status distinguish browser-reported input methods.
- Physical keys, continuous selection changes, and duplicate full-text checkpoints are omitted. AI-response text remains in existing main-database records, not copied into event payloads.
- First-visible and completed-display events share interactionId; the completed event includes the server requestNumber. Visibility is an opportunity to read, not proof of reading. Existing copy buttons log success; ordinary browser copying is not exhaustively captured.
- Payloads above 32 KB omit inserted/deleted text explicitly while preserving lengths. Complete text reconstruction is not guaranteed.
- Upload cadence is 13.5–16.5 seconds. Batches contain at most 100 events and 200 KB of event data. One request is in flight per session; retries preserve IDs and back off. Lifecycle triggers respect backoff. Memory queues are capped at 2,000 events / 1 MiB.
- Overflow is reported as droppedEventsBeforeBatch on the next accepted batch. Sequence gaps and stream changes help identify incomplete traces. Lost acknowledgments can repeat a gap report, so do not sum it blindly across retransmissions. Refresh can lose an unreported tail; exclude uncertain intervals from pause analysis.
- Pause thresholds are analytical choices (e.g. 2/5/10 seconds), not collection filters. No edits means observed inactivity, not proven thinking, copying, or AI use.
- Old localStorage queues are neither deleted nor uploaded by the new collector. Historical logs stay in the old project. Record cutover time/version for analysis.

## Rollback
Disable optional logging rather than reverting to the old high-volume uploader or pointing it at the main database. Keep essential-save fixes. Never delete historical tables as part of rollback.

## Verification performed locally
Automated tests cover routing/authentication, stalled logging versus essential requests, bounded batches/queues, retry IDs/backoff, and rejection of invalid events. Build and existing suite pass. Browser-level event capture, hosted configuration/schema, backup/restore, and the concurrent staging exercise still require verification before launch.
