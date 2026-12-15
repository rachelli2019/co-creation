# Backend incident postmortem — December 14, 2026

**Status: evidence-based preliminary postmortem.** The application failure mechanisms and saved participant outcomes are established. The precise infrastructure trigger, full outage interval, permanent data loss, and final recovery status remain unresolved. All times below are Eastern Standard Time (UTC−5), with UTC supplied for correlation.

# Executive assessment

The study suffered a database availability incident during a concentrated recruitment wave. The researcher-supplied PostgREST export directly confirms **28 PGRST003 connection-pool timeout messages and 962 HTTP 504 access-log entries**. Failures affected session checks, telemetry, enrollment, draft records, and quiz operations. The earlier incident chat also recorded Supabase reporting **Unhealthy**, direct database reads timing out, and widespread Vercel timeouts. The researcher separately confirmed seeing a Supabase message that the plan limit had been reached. The initiating infrastructure constraint remains unresolved.

The strongest supported explanation is that database requests could not obtain connections quickly enough, while frequent interaction uploads, snapshots, and retries competed with essential study operations. The application then amplified this availability problem: it required optional interaction uploads to finish before rough-draft submission and final completion; it advanced participants toward the survey before confirming final-story persistence; and its recovery depended on the same struggling database.

**The immediate failure was connection acquisition timeout, concurrent with severe memory commitment and I/O stalls on Nano.** At 10:36 a.m., swap occupancy was 665.45 MB and committed memory was 1.57 GB against a displayed 1.42 GB commitment capacity; at 10:38 a.m., I/O wait was 85.83%. These measurements overlap the logged pool failures. Memory-related I/O is a strong causal hypothesis, but active swap thrashing, exhausted disk burst budget, and the initiating queries are not yet distinguished. The database subsequently measured 0.57 GB, above the nominal Free database allowance; enforcement of that quota is not established.

The latest local compensation export contains **285 distinct participant sessions, of which 30 were marked finished and 255 were not**. This is broader than the initial 172-session wave. Those 255 are an unfinished count, not a verified count of people stopped exclusively by the outage.

Upgrading capacity is sensible before another large study, but it is not a sufficient fix. Essential saves must be independent of telemetry; retries need one bounded scheduler; final stories need a durable acknowledgment; and the exact production configuration needs concurrent, failure-injection testing before reopening recruitment.

# Evidence and confidence

**Directly verified in this review:** source code at the December 12 logging-release commit `f7d6707`; current commit `1816ab0`; the four pre-existing uncommitted recovery edits; local incident CSVs and intervention records; the four researcher-supplied Supabase JSON log exports; the supplied resource-dashboard and pricing screenshots; the December 12 release note; current official Supabase and PostgREST documentation.

**Historical evidence:** the earlier incident chat recorded the Unhealthy status at approximately 10:36 a.m. and reported approximately 6,000 Vercel error entries in the preceding 30 minutes. The Vercel raw export remains unavailable, so that number is an approximate historical observation, not a deduplicated request count. PGRST003 is now independently verified in the supplied PostgREST export; it no longer rests solely on that earlier chat.

**Researcher-reported:** the project was on Supabase Free with Nano compute, displayed a plan-limit warning, and was upgraded to the $25/month tier at approximately **11:15 a.m. Eastern / 16:15 UTC**, based on recollection. The researcher subsequently confirmed that the project **is still on Nano**. The subscription upgrade therefore did not provide a sustained compute-size/RAM increase. The precise upgrade time, quota warning, and any restart remain unverified.

**Not established:** peak simultaneous active typists, incident-generated telemetry row/byte counts, the initiating slow queries or locks, swap-in/out rates, disk burst-budget exhaustion, quota enforcement, exact outage boundaries, and which local fixes reached production. The new timestamped screenshots establish memory pressure and I/O stalls during the logged failure interval, and identify interaction logging as the dominant stored database object. No production data or deployment was changed for this investigation.

The 172 figure is supported as sessions starting before 10:10 a.m. in the saved export. It does not prove that all 172 were typing simultaneously or that each held a database connection. This app uses the Supabase REST API, whose connection pool serves requests across participants.

# Timeline

- **December 12, 2:38:19 p.m. / 19:38:19 UTC:** production verification of expanded logging across all six brainstorm fields. The release note reports 53 automated tests, a production build, and a hosted synthetic check with 24 events. It does not document a sustained concurrency test.
- **December 14, 10:04:18 a.m. / 15:04:18 UTC:** earliest session in the saved incident status export. The first 172 recorded sessions started before 10:10 a.m.; another 113 started afterward, through 11:00:24 a.m. These are application enrollment times, not exact Prolific place-release times.
- **10:06:54 a.m. / 15:06:54 UTC:** the earlier chat reported 84 new entrants that day and balanced condition counts. This checked assignment correctness, not capacity under sustained writing load.
- **By 10:32:48 a.m. / 15:32:48 UTC:** the earlier chat received a participant report that starting the study failed. Subsequent messages described widespread final-draft problems. The outage may have begun earlier.
- **Approximately 10:33–10:36 a.m. / 15:33–15:36 UTC:** historical investigation reported widespread Vercel timeouts, failed direct database reads, Supabase Unhealthy, and PGRST003 connection-pool acquisition timeout.
- **Approximately 11:15 a.m. / 16:15 UTC (researcher recollection):** upgraded the Free subscription to the $25/month tier. The researcher confirms Nano was used and remains the current compute size. A restart and exact upgrade timestamp are not confirmed; no causal recovery claim is made.
- **11:21 a.m. / 16:21 UTC:** intervention log records two revoked sessions being restored after survey and final-story data had saved.
- **11:24:25 a.m. / 16:24:25 UTC:** status collection timestamp: 285 sessions; 28 finished; 132 at rough draft; 16 at final draft; 22 at quiz/completion; 39 at brainstorm; 48 at instructions/attention checks.
- **11:52:14 a.m. / 16:52:14 UTC:** Git records commit `1816ab0`, adding a quiz recovery link. Commit time does not establish deployment time.
- **12:01:37–12:06:59 p.m. / 17:01:37–17:06:59 UTC:** intervention log records another unban and two successful quiz regenerations. Resuming those sessions extended their expiry by two hours. One quiz had remained pending since approximately 10:27 a.m.; another had failed at 10:28:09 a.m.
- **Latest local export named 12:18:56 p.m. / 17:18:56 UTC:** 30 finished sessions. This file is a collection across many requests, not an atomic database snapshot. Its timestamp is captured before collection begins.

Successful later saves and recoveries show that some operations worked again; they do not establish a complete recovery time or uniformly healthy service.

# Participant impact and recoverability

The latest export, `compensation-20261214T171856Z.csv`, has 285 unique session IDs and 285 unique participant IDs.

| Furthest recorded state | Sessions |
| --- | ---: |
| Finished; completion recorded | 30 |
| Survey saved; quiz not completed | 20 |
| Final story saved; survey not completed | 1 |
| Final drafting reached; final story not saved | 15 |
| Rough drafting reached; rough draft not saved | 132 |
| Brainstorm reached; rough drafting not reached | 41 |
| Instructions/attention checks; brainstorm not reached | 46 |
| **Total** | **285** |

These are saved-state classifications. They do not prove the exact last browser screen or why someone stopped. In particular, “rough draft not saved” does not prove a participant clicked Submit, and no recorded brainstorm does not prove the participant was unaffected.

Separate saved-artifact counts in this export are **66 rough drafts, 45 final-story records, 50 surveys, and 30 finished sessions**. The counts overlap and must not be added.

Of the 20 survey-saved but unfinished sessions, six have **no final-story/quiz-generation record**, four have a ready quiz, seven are pending, and three are failed. The additional final-story-saved/survey-missing session has a ready quiz. A “pending” or “failed” quiz record still contains a saved final story.

At the earlier 11:24:25 a.m. collection, **101 of the 132 rough-stage sessions had rough autosaves**, and **14 of the 16 final-stage sessions had final autosaves**. These are recovery candidates, not proof that the last submitted version was saved. Counts from the earlier `affected-groups.csv` differ; its collection time is not encoded, so it should not be substituted for a timestamped snapshot.

The latest export labels **59 sessions as revoked: 43 after brainstorm began and 16 at attention checks**. The intervention log documents three restored sessions. Revocation during this incident warrants contextual review, but it would be incorrect to classify all bans as outage-caused or all as participant misconduct.

For the 172-session launch cohort, the earlier status collection showed 11 finished, 83 at rough draft, 14 at final draft, 21 at quiz/completion, 19 at brainstorm, and 24 at instructions/checks. Later arrivals also encountered incomplete states. Enrollment continued into the incident window; the exact recruitment-pause time is unknown.

**Data loss is not yet quantified.** Existing autosaves and local drafts can preserve work without a canonical submission. Conversely, a browser saying “retained on this page” is not server durability. The report excludes participant identifiers and story text; those remain in the local recovery records.

# What failed technically

## 1. Database connection acquisition failed

PGRST003 means a REST request waited for a database connection and reached the pool-acquisition timeout. It identifies a service bottleneck, not its underlying cause. Excessive request volume, slow execution, locks, resource pressure, and insufficient pool capacity can produce the same symptom. [PostgREST connection-pool documentation](https://docs.postgrest.org/en/latest/references/connection_pool.html)

Because session validation itself queries Supabase, a pool bottleneck affects entry, telemetry, phase changes, draft saves, quiz status, and completion. The supplied PostgREST export directly shows 449 session-read 504 entries and 140 quiz-record-read 504 entries, so this was not a narrowly isolated insert failure.

Simply extending request timeouts can retain more waiting work. Increasing the pool without checking memory, CPU, I/O, and query behavior can also move the bottleneck rather than resolve it.

## 2. Telemetry competed with essential participant data

A normal typed character can produce keydown, keyup, and edit events, plus additional selection/focus events. Events are stored as individual rows with JSON payloads, a primary key, a unique session/stream/sequence index, and a session/time index. Logging is already batched, with up to 50 events per upload; it is not literally one HTTP request per keystroke.

The editor schedules uploads every three seconds, while the root study component also flushes every three seconds. A per-session pending-request guard prevents concurrent event uploads within one loaded module, so two timers do not automatically mean twice as many network requests. They do create redundant scheduling and complicate retry control.

Each event-upload request first reads the session, then inserts events. Changed full-text snapshots are also queued every five seconds, and each snapshot upload similarly validates the session. Quiz polling, phase changes, AI requests, and completion add work on the same backend.

**Illustrative load, not measured traffic:** if 172 active editors each have one event batch ready every three seconds, that is approximately 57 event-upload requests per second and 115 REST database requests per second for validation plus insertion. One snapshot batch per five seconds per editor adds about 34 app requests and 69 REST requests per second. Together that is about **92 application requests and 183 REST database requests per second**, before other operations, extra event batches, or retries.

At an assumed three typed characters per second and three events per character, 172 continuously typing participants would produce approximately 1,548 event rows per second, or 2.79 million rows over 30 minutes. This is a workload illustration, not an estimate of what these participants actually wrote. Actual typing duty cycle, bytes per row, index size, existing data, and WAL must be measured.

Returning complete inserted events via `return=representation` also consumed response bandwidth and serialization work even though the browser needed only acknowledgment. A local change to `return=minimal` addresses that overhead, but not the row count, indexes, validation reads, or shared-resource contention.

## 3. Optional logging blocked required progress

In the December 12 release, `saveRough` awaited a complete interaction-queue drain before calling the rough-draft save. A failed event batch therefore prevented the canonical rough save from even being attempted. Final completion similarly awaited interactions and snapshots before calling `finish`.

This creates a direct causal path from telemetry failure to inability to continue. A larger backlog also increases delay: with 50 events per batch and upload duration D seconds, one serialized uploader drains at approximately 50/D events per second. If incoming events exceed that rate, waiting for the queue to become empty may not finish while the participant remains active.

This dependency is established from source. It is consistent with the large rough-stage group, but individual request traces are still needed to attribute every incomplete session.

## 4. The final-story flow advanced before durable save confirmation

When a participant finishes final writing, the client starts quiz generation asynchronously and immediately moves to the survey introduction. The generation endpoint saves the immutable final story first and then invokes the model. That server ordering is useful, but the client does not wait for the story-save acknowledgment before advancing.

As a result, participants can complete and save a survey while the final-story request fails before persistence. **Six such survey-without-final-story states exist in the latest export.** Their existence is confirmed; individual failure timing remains unknown.

Fix this by separating final-story persistence from quiz generation. A successful, idempotent story-save acknowledgment should establish the durable submission before advancing. Quiz generation can then run as a recoverable background job while the survey proceeds.

## 5. Retries and recovery can prolong the incident

The released event uploader retried on fixed three-second timers without exponential backoff or jitter. It drains all remaining batches immediately after success. Quiz-status polling runs every five seconds without a pending-request guard, allowing overlapping checks when requests take longer than the interval. Snapshot retries use a fixed schedule.

The pre-existing local patch adds exponential backoff up to 60 seconds to the editor’s background uploader. **However, the root timer still calls `flushInteractions` directly every three seconds, bypassing that backoff.** Cleanup and explicit flushes bypass it too. The patch therefore does not establish a global retry policy.

The local three-second `Promise.race` lets rough saves/completion proceed without waiting indefinitely, but it does not cancel the original upload or its subsequent drain. That can preserve backlog recovery while still competing with the urgent save.

Use a single uploader with per-session state, exponential backoff plus jitter, explicit prioritization, bounded drain work, and consistent handling across timers, online events, unmounts, and manual retries. Permanent validation failures need quarantine or batch splitting; blindly retrying the same rejected batch cannot recover.

## 6. Quiz generation lacked an independent durable worker

The quiz record is first saved as pending, then the request calls the model and updates the record. If the request dies, or if saving ready/failed status fails, pending records can remain. The code already supports reclaiming failed or stale pending attempts after 90 seconds with a compare-and-swap guard, but recovery still needs a client or researcher to trigger it.

The recall function is configured for 60 seconds. Its model request can consume 45 seconds, and several database calls occur before and after it, with 10- or 15-second individual timeouts. Those budgets can exceed the function’s total time under degradation. No provider execution trace yet proves that this timeout occurred in a particular case.

The long-pending and failed records, plus two logged regenerations, establish that quiz recovery was required. Separate story receipt, job execution, and status retrieval; preserve attempt history and use bounded retries with a worker that can recover without the participant staying online.

## 7. Browser storage was helpful but not a complete safety net

Interaction queues are serialized into localStorage on every event. As an outage backlog grows, repeatedly serializing the whole queue increases main-thread work and risks storage exhaustion. The code warns on a failed write but continues in memory.

Draft recovery uses sessionStorage, which is scoped to the browser tab and is not durable across all tab/browser-loss scenarios. Its write failures are silently ignored. Snapshot queues are in memory, and snapshot writes have no stable client-generated deduplication ID. A lost response followed by retry can duplicate snapshot rows even if the first write committed.

Use a tested durable browser outbox, incremental storage such as IndexedDB, explicit quota/error states, stable identifiers, and recovery verification before asking participants to refresh. Preserve scientific event detail where required; changes to sampling or logging coverage should be documented rather than silently discarding research data.

## 8. Study rules made outage recovery harder

Attention scoring continues during study steps even when progress is stalled. Fullscreen/focus violations can revoke sessions, and the backend then rejects their requests. The current implementation has no outage-specific exemption. Repeated focus events and moving away to contact the researcher can therefore complicate recovery.

An additional dependency affects AI conditions: the editor can remain disabled until the first successful AI interaction. Database failure can make the AI unavailable even if the model provider itself is healthy, leaving participants unable to write. AI requests reserve the remaining token allowance before contacting the model; a failed settlement can leave a reservation consuming the budget. This is a code-confirmed recovery risk, not a measured count of affected participants.

Define an incident state that preserves work and suspends automated enforcement while the participant is blocked by the service. Any alternate AI/no-AI experience must be treated as a study-protocol decision, with deviations recorded.

# Findings from the supplied Supabase logs

The researcher supplied two JSON exports during this investigation:

- `supabase_logs.json`: **78 entries**, from **10:27:32.519 a.m. to 12:06:50.077 p.m. Eastern** (15:27:32.519–17:06:50.077 UTC). All are gateway (“edge”) records.
- `supabase_logs (1).json`: **105 entries**, from **10:27:34.267 a.m. to 12:06:50.312 p.m. Eastern** (15:27:34.267–17:06:50.312 UTC). These comprise 100 PostgreSQL records and five gateway records.

The 183 entries have distinct log IDs across both files. They are **not 183 distinct failed requests**: one request can appear in both the gateway and database logs, and these filtered exports do not establish complete coverage or a denominator of successful requests. The earliest exported error is not necessarily the outage onset.

| Exported evidence | Count | Interpretation |
| --- | ---: | --- |
| Gateway 409 on participant insertion | 39 | Duplicate participant insertion; investigate enrollment retries and partial enrollment |
| PostgreSQL 23505 on participants primary key | 41 | Confirms participant uniqueness conflicts; may overlap gateway entries |
| Gateway 409 on quiz-generation insertion | 34 | Often expected during the implemented generation-retry flow |
| PostgreSQL 23505 on quiz session uniqueness | 48 | Confirms quiz uniqueness conflicts; may overlap gateway entries |
| PostgreSQL 57014, statement timeout | 5 | Direct evidence of queries exceeding their execution time limit |
| Gateway 500 on diagnostic reads | 5 | Reads of interaction/snapshot tables failed |
| PostgreSQL 42703, nonexistent column | 4 | Invalid diagnostic query shapes |
| PostgreSQL 23502, missing event ID | 2 | Invalid interaction inserts |
| Gateway 400 on diagnostic requests | 5 | Bad requests; overlaps some of the database errors above |

## Direct evidence of slow or blocked diagnostic reads

Five PostgreSQL messages say **“canceling statement due to statement timeout”**, at 10:42:09, 10:46:07, 10:46:37, 10:55:21, and 10:56:06 a.m. Eastern. Five gateway 500 records show these query shapes:

- Interaction events filtered and globally ordered by `received_at`.
- Latest snapshot globally ordered by `timestamp`.
- A cross-session snapshot export filtered by timestamp.
- Latest interaction event globally ordered by `received_at`.
- An interaction-event read with **offset 900,000** and limit 200.

These gateway requests identify `curl` or `Python-urllib`, consistent with scripts or diagnostic tooling rather than the normal browser-through-Node study path. The timeout records occur near the failed reads, but the provided fields do not contain a shared request/statement ID sufficient to prove every one-to-one pairing.

The checked-in indexes are `interaction_events(session_id, client_at)` and `snapshots(session_id, timestamp)`; they do not directly match those global timestamp queries. An offset of 900,000 can also require substantial work. This makes inefficient diagnostic reads a **credible additional contributor during recovery**, especially on a small instance. It does not prove they initiated the incident, and the offset does not prove that 900,000 rows existed.

Review actual production indexes and query plans on a safe copy. Prefer bounded, session-specific reads and keyset pagination. Add a global timestamp index only if measurement and the required access pattern justify its write/storage cost. Do not benchmark large scans against a struggling production database.

## Several errors were invalid diagnostic requests

The logs identify queries for columns that are absent from the checked-in schema: `study_records.id`, `sessions.session_id`, `interaction_events.id`, and `recall_generations.error`. Two interaction inserts omit required `event_id`. Gateway entries for several of these show `curl`.

The normal event-save code supplies `event_id`; these entries therefore do **not** establish that participants’ ordinary keystroke uploads omitted it. Treat these as diagnostic-query defects unless an exact request trace shows otherwise. Correct the diagnostic tooling and keep its errors separate from participant failures.

## Duplicate quiz records are not automatically application failures

The generation endpoint intentionally attempts an insert and, on 409, reads the existing record. It can return a ready quiz or reclaim a stale/failed attempt. The gateway conflicts at **12:02:38 and 12:06:50 p.m.** align closely with the two successful researcher regenerations recorded in the intervention log. Their associated uniqueness errors are therefore consistent with the designed recovery flow, not proof that those recoveries failed.

Do not remove the unique constraint to suppress these errors: it protects against multiple canonical quiz records. Evaluate the outcome of the subsequent read/reclaim/update, not the initial conflict alone.

Participant duplicate errors are different. They run from approximately **10:27:32 through 10:59:53 a.m.** and match a known risky enrollment path: a participant row can commit before session creation fails, leaving a retry unable to resume a session. Concurrent starts/retries can also produce uniqueness conflicts. The exports omit participant keys and session outcomes, so **orphan enrollment is a supported hypothesis, not yet a confirmed participant count**. A bounded read-only reconciliation of participants without sessions, combined with enrollment request logs, will distinguish these cases.

## What these exports cannot establish

The first two exports contain no HTTP 429, PGRST003, SQLSTATE 25006 (read-only), or SQLSTATE 53100 (disk full). The third export directly establishes PGRST003 and widespread 504 responses, but still contains no explicit rate-limit, read-only, or disk-full error. Absence from these extracts does not prove such conditions never occurred. Storage exhaustion or a provider-imposed request rate cap remains unconfirmed.

Nano before the incident and Nano after the subscription upgrade are researcher-confirmed. The zoomed resource views now establish incident-time correlation in America/New_York. The next discriminating evidence is Disk IO Balance for 10:00–11:15 a.m. Eastern, swap-in/out and disk-latency measurements if retained, and unfiltered Postgres logs in smaller windows covering 10:00–10:50 a.m. Preserve the exact plan-limit notice and upgrade timestamp. Export PostgREST in smaller slices because the supplied file contains exactly 1,000 entries; parse response codes from message bodies rather than exported level labels.

## PostgREST export: direct confirmation of the availability failure

The third file, `supabase_logs (2).json`, contains **exactly 1,000 entries with unique log IDs**, dated **10:29:27.527–10:56:06.421 a.m. Eastern** (15:29:27.527–15:56:06.421 UTC). An exactly 1,000-row extract may reflect an export/result limit; completeness cannot be assumed. The first observed error is not necessarily the outage onset.

All rows have `level: success` and an empty top-level `status`. Those labels do not describe the HTTP outcomes. Parsing `event_message` yields **967 access-log entries: 962 HTTP 504 and five HTTP 500**, plus **28 PGRST003 error-body entries and five statement-timeout error-body entries**. Error bodies and access entries can describe the same request; do not add them as distinct failed requests. Repeated access messages have different log IDs, but without request IDs these are entry counts, not a proven unique-request count or error rate.

The 504 entries break down as follows:

- **449 GET /sessions**: session lookups, including authentication checks.
- **177 POST /interaction_events**: keystroke/interaction uploads.
- **145 POST /snapshots**: progress snapshots.
- **140 GET /recall_generations**: quiz-record reads.
- **13 PATCH /sessions**: session-state updates.
- **11 POST /participants**: participant enrollment.
- **8 POST /recall_generations**: final-story/quiz-record creation.
- **5 POST /sessions** and **5 POST /rpc/enroll_random_noun_v2**: session enrollment paths.
- **3 GET and 3 POST /study_records**: study-record reads/writes.
- **1 each** for GET /participants, GET /submissions, and PATCH /recall_generations.

The 504 access-entry dates run from **10:29:27.527 to 10:44:04.608 a.m. Eastern**. Explicit PGRST003 messages run from **10:29:29.157 to 10:44:07.959 a.m.** Failures were observed across this approximately 15-minute span; gaps do not establish recovery, nor does the last recorded timeout establish the outage end. Some timestamps inside access messages differ from their exported dates. These ranges use the exported dates and should not be interpreted as request-duration measurements.

Of the 962 timeout access entries, **961 identify the client as node**, consistent with the application backend, and one identifies Python-urllib. This directly distinguishes the widespread application failure from the diagnostic-query errors in the earlier exports. There are 322 failed interaction/snapshot upload entries, but their share of this failure extract is not a measure of their share of all traffic or proof that telemetry initiated saturation.

The five HTTP 500 entries are the same diagnostic query shapes seen in the earlier exports: three interaction-table reads and two snapshot-table reads. The earliest of those reads was logged in the earlier gateway export at 10:41:48 a.m.; the supplied PostgREST pool failures are already visible at 10:29 a.m. **Those particular diagnostic reads therefore cannot explain the initial pool failures shown here**, though they may have prolonged pressure later. Earlier unexported diagnostics remain unknown.

**Updated conclusion:** connection acquisition failures affected both reads and writes during measured memory pressure and I/O stalls. The source code establishes how database unavailability blocked progress and how telemetry/retries could amplify it. The remaining causal distinction is whether swap activity, disk burst-budget exhaustion, query/lock pressure, or a combination initiated the stalls; the plan warning is a separate unresolved enforcement question. The upgrade’s contribution to recovery has not been isolated.

# Resource screenshot and late plan upgrade

The researcher reports Nano compute and a Free-to-$25/month subscription upgrade at approximately **11:15 a.m. Eastern / 16:15 UTC**. This recollected upgrade time follows the 10:29–10:44 a.m. pool-timeout interval captured in the supplied extract; the extract does not cover the upgrade itself. The attached resource screenshot spans approximately December 13 at 3:20 p.m. through December 14 at 3:20 p.m.; it does not show a timezone, hover timestamps, an upgrade marker, or the project compute-size setting. The screenshot filename gives capture time, not failure time. Headline values must not be assumed to be incident peaks.

## What the screenshot establishes

- **Memory commitment is marked “Severe.”** The displayed value is 1.22 GB, and the plotted peak is approximately 1.46 GB near the dashed upper reference. This is a memory-allocation risk signal, not a measurement of 1.22 GB of physical RAM consumed. Supabase defines commitment as memory promised to processes, including allocations not yet backed by physical pages. [Memory-report definitions](https://supabase.com/docs/guides/observability/reports)
- **Swap is already occupied before the spike and increases during it.** The pink line rises from roughly 0.4 GB to roughly 0.5 GB. The Total RAM reference appears below the 476.84 MB tick, consistent with a small instance, but the hardware size cannot be verified from that line alone. Occupied swap is not a swap-in/out rate; the graph does not prove continuous thrashing.
- **The CPU-chart spike is dominated by I/O wait.** The initial 24-hour chart understated the short peak. The newer timestamped view shows 85.83% I/O wait at 10:38 a.m., with user CPU 3.85% and system CPU 8.10%. Another hover shows 75.45% I/O wait at 10:48 a.m. The latter is after the last 504 in the limited export; it demonstrates continuing I/O pressure, not a proven extension of the HTTP failure interval. Different cards have different hover times and must not be treated as simultaneous.
- **Network traffic spikes at roughly the same plotted position.** This supports a burst of activity, but instantaneous throughput does not establish that the monthly egress allowance was exhausted.
- **Disk fullness and the displayed connection ceiling are not supported as the bottleneck.** The new screenshots show 911.64 MB disk usage on a provisioned 2 GB disk, and 14 connections against a displayed maximum of 60 at 10:22 a.m. PostgREST accounts for 11 of those connections. Its own pool can be busy below the database-wide connection limit. Low completed disk activity does not rule out high I/O latency or a compute-level constraint.

The combination is consistent with a database instance under memory and I/O pressure: increased concurrency and writes could increase memory demand and I/O; slower queries could then hold connections longer, producing PGRST003. This is the leading causal hypothesis, not a fully demonstrated sequence. Direct swap activity, I/O latency, connection occupancy, and timestamps are needed to distinguish cause from consequence. Supabase describes swap as disk-backed memory and recommends examining I/O alongside memory pressure. [Memory and swap explanation](https://supabase.com/kb/troubleshooting/memory-and-swap-usage-explained-aPNgm0)

## The $25 subscription left the database on Nano

**Subscription tier and project compute size are separate.** Supabase explicitly documents that an existing Nano instance can remain Nano after moving from Free to a paid organization: compute is not automatically upgraded because changing it incurs downtime. Its listed memory is up to 0.5 GB for Nano, 1 GB for Micro, and 2 GB for Small. [Compute and Disk](https://supabase.com/docs/guides/platform/compute-and-disk)

**The researcher confirms the project is still on Nano.** The subscription upgrade changed the paid plan but left the database compute size at Nano, so it did not supply the RAM increase needed to test the memory-pressure hypothesis. This also fits the small Total RAM reference visible in the screenshot. Later recovery cannot be attributed to a sustained compute upgrade; changes to workload, other plan allowances, and any restart still require correlation.

Do not attribute later recovery solely to the billing change. Recruitment/load reduction, retries draining, resource recovery, and any restart or actual compute change may also have contributed. No change to billing or compute was made during this investigation.

# What the Free-plan warning does and does not prove

Supabase’s current pricing lists Free with **500 MB database size, shared CPU, 500 MB RAM, 5 GB egress, and unlimited API requests**. File storage is a separate allowance. These keystrokes are PostgreSQL rows, so an object-storage allowance should not be assumed to be the relevant limit. [Supabase pricing](https://supabase.com/pricing)

The current database-size documentation distinguishes the 500 MB database billing quota from a **2 GB fixed Free disk**, including WAL and system files. It describes read-only protection at 95% disk use and identifies read-only errors such as SQLSTATE 25006. It explicitly says the 500 MB billing quota is not itself that disk-read-only trigger. [Database and disk size](https://supabase.com/docs/guides/platform/database-size)

Consequently, “we exceeded storage and hit a rate limit” is too specific for the evidence. The researcher’s warning is evidence of a plan constraint, while PGRST003 is evidence of a pool wait timeout. Neither proves HTTP 429 throttling, a full disk, or read-only mode. Supabase documents resource under-provisioning as a cause of timeouts and 5xx responses. [Diagnosing HTTP API issues](https://supabase.com/kb/troubleshooting/http-api-issues)

The researcher confirms an upgrade to the $25 tier toward the end of the incident. Obtain the exact warning, upgrade timestamp, actual compute configuration, and aligned resource measurements to determine what changed. A paid subscription does not by itself establish that the database instance gained RAM or that the upgrade caused recovery.

# Additional engineering risks found

These are source-confirmed weaknesses, not proven causes of this incident:

- **Partial enrollment:** non-random-noun enrollment inserts the participant and session in separate calls. A successful participant insert followed by failed session insertion can leave an orphan participant; a retry then encounters “already started.” Make enrollment atomic and idempotent.
- **Assignment races:** condition selection reads counts before enrollment. Concurrent arrivals can choose the same least-filled condition. Use transactional allocation; do not infer this caused the outage or that assignments were materially imbalanced.
- **Partial completion:** writing the final submission and setting `finished_at` are separate calls. Retry behavior helps, but a partial success can leave a durable submission without completion acknowledgment. Make finalization atomic.
- **Lost phase timing:** brainstorm-start errors are swallowed; writing-phase errors leave a local timer running. A later rough-start repair can stamp a delayed server start, after which the five-minute minimum check can reject a save despite time already spent writing. Use an acknowledged phase state and preserve outage timing explicitly.
- **Oversized event batches:** validation allows each event payload up to 150,000 characters, but the whole request limit is 500,000. A batch of otherwise valid large checkpoints can be permanently rejected. Bound batches by serialized bytes as well as event count.
- **Weak diagnostic preservation:** generic database errors discard upstream status/body details; the outer HTTP handler can return a generic 503 without logging the cause. This makes a pool timeout, constraint error, capacity restriction, and invalid request harder to distinguish.
- **Version uncertainty:** the December 12 release note documents a manual deployment followed by a corrective Git release. Four recovery edits were already uncommitted when this review began. Source present on disk is not proof of code running in participants’ already-open tabs.

# Remediation plan

The roles below are proposed owners, not assigned people.

## Before another recruitment wave — P0

1. **Research lead: reconcile the cohort and preserve evidence.** Keep a versioned copy of the incident exports, intervention log, relevant source revisions, and provider logs. Reconcile Prolific outcomes separately from app completion. Review outage-period bans and compensation using the actual policy; do not automatically exclude all incomplete participants.
2. **Backend owner: address capacity and verify the constraint.** The researcher confirms that the project remains on Nano despite the paid subscription. Move to an appropriately sized compute instance before relaunch and verify headroom with representative load tests; Micro is a step up, not a guarantee that this workload fits. Correlate memory commitment, swap activity, I/O, connections, and lock waits with the timeouts; retain disk/WAL, egress, and the exact quota warning. Coordinate any compute change because it can cause downtime. No resize is authorized or performed by this report. Do not delete research logs as the first response.
3. **Frontend owner: remove telemetry from critical saves.** Save the rough draft and essential completion artifacts without requiring event or snapshot drains. Explicitly acknowledge the canonical save and retain independent telemetry recovery.
4. **Frontend/backend owners: require durable final-story receipt.** Add an idempotent story-save operation; begin quiz work only after it succeeds. Prevent “survey saved but no final story” states in the normal flow.
5. **Frontend owner: finish retry control.** Replace competing timers with one scheduler; ensure every background path honors backoff and jitter; prevent overlapping quiz polls; limit backlog draining so urgent saves retain capacity.
6. **Research lead and application owner: define outage recovery behavior.** Suspend punitive enforcement during confirmed service stalls, preserve drafts, provide a recoverable save state, and audit the effects on study timing and conditions.
7. **Release owner: deploy a traceable release and verify both old and new clients.** Record commit, migrations, configuration, deployment ID, and timestamps. Plan how already-open sessions recover without losing browser-only work.

## Next engineering cycle — P1

- Move telemetry ingestion behind a durable queue or otherwise isolate its resource budget from essential submissions. Moving it to another table in the same saturated database is not sufficient isolation.
- Revisit event schema/indexes and retain only necessary response payloads; measure rows and bytes per participant and cumulative study retention.
- Add durable browser outbox storage, byte-bounded batches, deduplicated snapshots, and visible persistence failures.
- Run quiz generation in a recoverable job workflow with explicit states, leases, attempt history, and alerts for stale work.
- Make enrollment, phase transitions where appropriate, and completion atomic and idempotent.
- Capture structured errors with action, request/deployment identifier, duration, upstream HTTP/SQLSTATE/PostgREST code, queue size, and retry count. Exclude story text, keystroke content, credentials, and unnecessary participant identifiers.
- Separate pilot/test environments from production resource budgets, and run recovery exports conservatively. The compensation script uses eight concurrent workers and many reads per participant; that is avoidable additional load during degradation, not evidence that it initiated the outage.

# Verification and relaunch gate

Functional smoke tests already existed and caught basic correctness problems. They did not establish that the service could sustain a synchronized cohort plus retries. The earlier reassurance about readiness exceeded what those checks demonstrated.

Use an isolated, production-like environment with synthetic participants and representative text, chat, snapshots, event volume, and model latency. Test **at least the intended peak concurrency of 172**, plus a proposed **2× headroom case of 344**; concurrency is active sessions, not total enrollments. Exercise a full study cycle and a recovery period rather than only a short login burst.

Inject telemetry failures, slow database responses, dropped acknowledgments, temporary read-only behavior, model failures, expired/revoked sessions, browser reloads, and storage-quota failures. Validate:

- Event uploads failing for ten minutes do not prevent essential rough/final/survey/completion saves when the essential-save backend is available.
- A survey cannot advance through the normal workflow before durable final-story receipt.
- Retried saves create one canonical artifact and preserve the participant’s content.
- All background upload paths honor the same retry policy; no overlapping quiz poll accumulation.
- Backlog recovery remains bounded and does not starve current submissions.
- Pending quiz jobs recover within a defined service target without researcher intervention.
- Timers and enforcement behave correctly during server delays.
- Both a fresh browser and a client opened before deployment behave safely.

Proposed initial acceptance targets: zero lost or duplicated canonical submissions in the test cohort; essential-save p95 below two seconds and p99 below five seconds at intended load; no sustained pool-acquisition errors; sufficient measured memory, connection, disk and I/O headroom through the full cycle. These are proposed targets to validate, not claims about current performance.

After this gate passes, reopen in small, observed waves—for example 10, 25, then 50 concurrent participants—with a named operator and stop criteria before returning to the full cohort. Monitor essential-save errors and latency separately from telemetry errors. Alert on PGRST003, abnormal queue age, stale quiz jobs, capacity headroom, and divergence between phase starts and durable saves.

# Evidence needed to close the root-cause investigation

Export the original provider interval, starting before 10:04 a.m. and continuing through recovery:

1. Exact Supabase plan-limit message, quota name/value, billing restriction state, and upgrade/restart timestamps.
2. PostgreSQL logs for read-only/disk-full errors, lock waits, statement timeouts, restart/crash messages, and connection exhaustion.
3. Complete PostgREST coverage before and after the supplied 1,000-row extract, including request identifiers and timing where available. PGRST003 is already confirmed; broader coverage is needed for onset, recovery, and total impact.
4. Database CPU, memory, disk/WAL, IOPS/throughput, connection occupancy, and slow-query evidence at the incident time.
5. Vercel request logs by action/deployment, including function duration and timeout causes; distinguish error entries from unique requests.
6. Telemetry row/byte growth and existing baseline size, plus query/index statistics. Current measurements can explain capacity but cannot reconstruct historical peaks on their own.
7. A fresh reconciled participant export after recovery, joined to Prolific outcomes and intervention history.

Do not treat the incident as fully diagnosed merely because a quota is raised or requests begin succeeding. Closure requires identifying the initiating constraint, verifying critical-save isolation, reconciling participant outcomes, and passing the relaunch gate.

# Source register

- **Resource evidence:** screenshots supplied by the researcher, named “Screenshot 2026-12-14 at 3.20.40 PM.png” (24-hour resource charts) and “Screenshot 2026-12-14 at 3.21.02 PM.png” (pricing comparison). The researcher reports Nano compute and a Free-to-$25 subscription upgrade at approximately 11:15 a.m. Eastern (16:15 UTC). The researcher additionally confirms the project is still on Nano after that subscription upgrade. Exact upgrade time remains unverified.

All repository paths below are relative to the co-creation repository; local incident files contain sensitive participant-level records and are not embedded here.

- **Release baseline:** commit `f7d6707`; `docs/brainstorm-logging-release-2026-12-12.md`.
- **Incident history:** chat “Configure study-release for Vercel,” December 14 turns starting 15:32:48 and 15:36:04 UTC. Historical source for dashboard health and the approximate Vercel error volume; PGRST003 is independently corroborated by the supplied PostgREST export.
- **Supabase exports:** researcher-supplied `/Users/rachelli/Downloads/supabase_logs.json` (SHA-256 `668fa0542656135bab31906adddf9d287bbf1c84b9c73c81812360c596b01b60`) and `/Users/rachelli/Downloads/supabase_logs (1).json` (SHA-256 `d302f9f334d6bc689c3990fed39189486c9d5ba1b733c33d11821e07daa50aa4`). The third file, `/Users/rachelli/Downloads/supabase_logs (2).json`, has SHA-256 `f0f0e4eed4877fccd0a29cd8f1b37e00c3508363d7a3e58943d2705eea59d677`. All entries parsed and grouped by source, embedded response/error code, query, and timestamp.
- **Impact:** `prolific-results.local/incident-20261214/status-20261214T162425Z.csv`; `compensation-20261214T171856Z.csv`; `interventions.csv`. Collection logic reviewed in `incident-status-log.py` and `compensation-diagnosis.py`.
- **Telemetry:** `website/src/interactionLog.ts` (queue, persistence, flush); `website/src/useWritingLog.ts` (event capture and timer); `website/server/interaction-schema.sql` (rows/indexes).
- **Progression and recovery:** `website/src/App.tsx` (snapshot queue, saveRough, root retry timer, phase timing, final-story transition, completion, bans); `website/src/useSessionDraft.ts`; `website/src/useWritingAttention.tsx`; `website/src/useComplianceGuard.tsx`.
- **Database operations:** `website/server/study-auth.mjs` (REST access and session validation); `website/server/study.mjs` (enrollment, events, snapshots, AI reservation, completion); `website/server/recall.mjs` (story persistence and generation); `website/server/http.mjs` (authentication, timing checks, request size).
- **Execution budgets:** `website/api/recall.mjs`, `website/api/study.mjs`, and `website/src/apiClient.ts`.
- **Local patch status:** pre-existing changes to `website/src/App.tsx`, `website/src/interactionLog.ts`, `website/src/useWritingLog.ts`, and `website/server/study.mjs`; deployment unverified. This investigation did not edit those files.

## Timestamped resource evidence supplied at 3:28–3:29 p.m.

The six new screenshots display America/New_York. Their selected measurements are:

- **10:14 a.m.:** I/O wait 16.65%; network traffic 8.2 MB/s total; disk operations 139/s (7 reads, 132 writes).
- **10:22 a.m.:** 14 database connections, including 11 PostgREST, against a displayed database maximum of 60.
- **10:24 a.m.:** disk throughput 3.9 MB/s (1.4 write, 2.5 read).
- **10:36 a.m.:** total RAM 431.88 MB; used memory 311.92 MB; cache/buffers 112.77 MB; their sum 424.69 MB (98.3% of RAM). Swap occupancy is separately 665.45 MB. Cache can be reclaimable, so this is not proof that 98.3% of RAM was unavailable. Swap is not added to physical RAM usage.
- **10:36 a.m.:** committed memory 1.57 GB, above the displayed full commitment capacity of 1.42 GB, with a Severe label. Commitment represents promised allocations, not 1.57 GB of resident physical memory and not proof of an out-of-memory kill.
- **10:38 a.m.:** I/O wait 85.83%, while completed disk operations are only 27/s. This aligns with PGRST003/504 failures in the export.
- **10:48 a.m.:** I/O wait remains 75.45%. The network hover in the preceding screenshot is at 10:30 a.m.; it is not a simultaneous 10:38 reading.

These observations strongly support a database slowed by I/O while under memory pressure. They do not prove active swap thrashing: swap occupancy measures stored pages, whereas swap-in/out rates measure current movement. Disk-latency and historical query/lock evidence are also missing.

The chart’s 3,000 IOPS and 125 MB/s reference lines do not establish Nano’s sustained capacity. Supabase documents Nano baselines of 250 IOPS and 5 MB/s, with temporary bursting; effective performance also depends on the provisioned disk. Consequently, being below the chart lines does not rule out compute-level throttling. [Compute and disk](https://supabase.com/docs/guides/platform/compute-and-disk)

Check **Observability → Overview → Database → Disk IO Balance** for the incident interval, or **Custom Reports → Instance health → Disk IO % Remaining / Consumed**. A depleted budget would support burst exhaustion; a healthy budget would weaken that hypothesis. These charts do not by themselves prove whether swap or database queries consumed the I/O. [Supabase disk-I/O troubleshooting](https://supabase.com/kb/troubleshooting/exhaust-disk-io)

The database-size card shows **0.57 GB** and identifies `public.interaction_events` as **535.21 MB / 91.66%**. The separate index rows are 96.09 MB, 65.42 MB, and 36.93 MB; snapshots are 19.12 MB. Do not add the event-table figure to its index rows: the overlapping percentages suggest inclusive relation accounting, which should be checked with relation-size queries. These are stored sizes at inspection, not the bytes generated solely during this incident.

The database exceeds the nominal 500 MB Free allowance, but physical disk usage is only 911.64 MB of 2 GB. A billing allowance and a physically full disk are different conditions. The precise warning, enforcement timestamp, and corresponding rejected responses remain necessary before attributing the outage to a hard plan restriction.

**Working causal account:** the concentrated workload stressed a small Nano instance; severe memory commitment and I/O stalls coincided with database requests waiting for connections; telemetry and retries competed with essential saves; application dependencies on telemetry converted backend delays into blocked participant progress. The middle failure mechanism and application amplification are established; the first resource trigger remains a hypothesis requiring the measurements above.

## Additional Postgres export: checkpoint, lock, and advisor evidence

The fourth export, `supabase_logs (3).json`, contains **143 unique log IDs**, covering **10:08:01.162–11:58:02.511 a.m. Eastern / 15:08:01.162–16:58:02.511 UTC**. SHA-256: `e5dd8bf6674d43ce9f0a7e096351c54e223b5f0ff250fb3cf3326faf85fca338`. All 98 error entries overlap the second export by ID; they must not be counted as new failures. The 45 additional entries are 40 checkpoint messages, two messages about one lock wait, and three slow-query plans. Export completeness is not established: there are 21 checkpoint completions but only 19 starts.

**One relation-extension lock wait is directly confirmed at 10:30:50 a.m.** Process 3007812 waited on an ExclusiveLock for extension of relation OID 25937 in database OID 5, then acquired it after **1,040.386 ms**. This is contention while growing a database relation, not evidence of a deadlock or a lock held throughout the outage. The export does not identify the relation name or blocking query. Resolve OID 25937 against the incident database catalog before attributing it to interaction events; do not assume that mapping.

**Three advisor queries were slow:** 13.317 seconds logged at 10:38:00.763 a.m.; 22.079 seconds at 10:43:02.590 a.m.; and 15.771 seconds at 10:50:22.887 a.m. Their query text identifies `advisor lints` and scans database metadata. This confirms additional slow administrative work during degradation, but not that it initiated the outage. Each plan message is truncated at 80,003 characters. The embedded security/performance warning strings are definitions of checks, not returned findings; they do not establish that every listed issue exists in this project.

**Checkpoint timing must not be mistaken for a database freeze.** Many completed checkpoints report approximately 269–270 seconds of elapsed write time, with observed starts around five minutes apart. That pattern is consistent with PostgreSQL deliberately spreading writes across 90% of a checkpoint interval. The actual project settings were not exported. Reported checkpoint sync times range from 0.002 to 0.253 seconds; these do not measure every foreground write or swap operation. Do not change checkpoint settings solely because these elapsed durations look long. [PostgreSQL checkpoint configuration](https://www.postgresql.org/docs/15/runtime-config-wal.html)

The largest reported checkpoint wrote 18,211 buffers and reported a WAL distance of 176,964 kB at 10:27:31 a.m. This supports substantial database write activity before the first supplied pool errors, but does not attribute those writes to a particular table or equal permanent database growth. Checkpoints continue across the approximate 11:15 a.m. subscription upgrade; the file contains no restart/recovery sequence.

The error subset is 87 uniqueness violations (41 participants, 46 quiz-generation records), five statement timeouts, four missing-column errors, and two missing event-ID errors. These are the previously analyzed errors, with two later quiz conflicts outside this file’s time range. No explicit out-of-memory kill, disk-full error, read-only rejection, or quota-enforcement message appears in this export. Absence from this file cannot rule out an infrastructure event logged elsewhere.

**Effect on the diagnosis:** the export adds a confirmed short lock wait and slow advisor activity to the contributing conditions. It does not identify the initiating memory/I/O mechanism. The highest-value remaining evidence is the historical Disk IO Balance and swap-in/out activity, followed by the exact plan warning. If those metrics were not retained, Supabase support should be asked to check host-level memory/OOM events, disk throttling, and quota enforcement for 15:00–16:15 UTC on December 14. A retrospective deterministic root cause cannot be guaranteed when the necessary measurements were not recorded.
