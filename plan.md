# Edit-level logging plan

## Goal
Preserve individual edit timing, revisions, and AI-response context at roughly 10 concurrent participants. Logging is optional and must not block essential saves. Pauses are observable inactivity, not proof of thinking; typing patterns do not establish AI use.

## Implementation
1. Store new events only in a separate logging project; reuse existing session validation. No new token lifecycle or main-database migration.
2. Capture each DOM text edit with original timestamp, position, inserted/deleted text and lengths, input type, and composition status. Remove physical keys, continuous selection events, and redundant full-text checkpoints.
3. Keep phase/focus/visibility and AI submit/display/copy/add context. Reference saved AI responses; do not duplicate their text. Distinguish first-visible from fully displayed streaming responses.
4. Use one jittered 15-second scheduler, bounded batches, one in-flight request, exponential backoff, and stable IDs. Keep a bounded memory queue with explicit gap accounting. Refresh can lose an unsent tail; never interpret missing events as a thinking pause.
5. Remove event-upload waits from submissions/completion. Keep essential draft autosaves and existing recovery behavior unchanged.
6. Test routing, authentication, failure isolation, event timing, batching, retry/deduplication, overflow, and existing functionality; build and lint.

## Data safety and rollout
- Never modify/delete/migrate existing collected records or existing database schemas. Leave old logs and browser queues untouched.
- New schema is for the logging project only. Missing configuration never falls back to the main database.
- Verify a consistent backup and disposable restore before any production rollout; no deployment is authorized by this local implementation.
- Configure staging, test about 10 concurrent synthetic participants and a logging outage, then review before deploying. No production load test.
- Disable logging rather than route it back to the main database if it fails.

## Status
Local implementation complete: edit-level capture, dedicated logging destination, bounded uploader, nonblocking event delivery, schema and setup documentation, and automated tests. Build passes. Existing lint failures remain. Browser/staging verification, hosted schema/configuration, backup/restore, concurrency testing, and deployment are NOT completed; follow docs/logging-rollout.md before launch. No existing database data was touched.
