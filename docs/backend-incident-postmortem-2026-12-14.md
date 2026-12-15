# December 14, 2026 study backend incident

**Conclusion:** During a concentrated recruitment wave, the Nano database experienced severe memory pressure and I/O waits while database requests timed out waiting for connections. High-volume interaction logging shared resources with essential study operations. Application dependencies on logging then blocked participant progression. Logging is a strong suspected load contributor; the evidence does not establish it as the sole initiating cause or prove that Supabase enforced a Free-plan quota.

All times below are Eastern Standard Time (UTC−5).

## Sequence of events

| Time | Evidence |
| --- | --- |
| Dec 12 | Expanded interaction logging deployed across six brainstorm fields. Functional checks passed; no sustained concurrency test was documented. |
| Dec 14, 10:04–10:10 a.m. | Initial 172 sessions enrolled. This is enrollment, not proof that all 172 were typing simultaneously. Enrollment continued, reaching 285 sessions by approximately 11:00 a.m. |
| 10:14 a.m. | Dashboard showed elevated activity, including 16.65% I/O wait. |
| 10:29–10:44 a.m. | Supplied PostgREST export contains 962 HTTP 504 entries and 28 PGRST003 pool-acquisition timeout messages. Failures affected session reads, event uploads, snapshots, enrollment, draft records, and quiz operations. Entries overlap and are not unique affected participants. |
| 10:36–10:38 a.m. | Dashboard showed 665 MB in swap, 1.57 GB committed memory against displayed 1.42 GB commitment capacity, and 85.83% I/O wait. These measurements coincide with the failures. |
| 10:48 a.m. | I/O wait remained 75.45%; the limited HTTP export does not establish the full outage interval. |
| About 11:15 a.m. | Researcher upgraded Free to Pro, but compute remained Nano. This did not increase compute size; its contribution to recovery is unproven. |
| Later that morning/noon | Some saves and manual quiz recoveries succeeded. Latest local recovery export recorded 30 completed sessions out of 285. This does not establish a uniform recovery time. |

## What failed and why

**1. Shared database resources became unavailable to essential requests.** PGRST003 confirms that requests could not obtain a database connection within the allowed time. Severe memory commitment and I/O wait make resource pressure the leading explanation. High I/O wait is not the same as CPU computation saturation. Swap occupancy alone does not prove active swap thrashing.

**2. Logging generated substantial competing work.** The application captured keydown, keyup, edits, and other events; uploaded batches of up to 50; read the session before each upload; and maintained multiple event indexes. Changed full-text snapshots, quiz polling, and retries added load. Interaction events later accounted for 535 MB, or 91.66% of the displayed database size. That is stored footprint, not a measurement of incident-only writes.

**3. Application dependencies amplified the outage.** Rough-draft submission awaited an event-queue drain; completion awaited events and snapshots. Failed telemetry could therefore prevent an essential save from being attempted. Even after removing those waits, saves could still fail while sharing the overwhelmed database.

**4. Recovery and save acknowledgment were insufficient.** Final-story generation ran asynchronously while the interface advanced toward the survey. Six saved survey states had no canonical final-story record. Fixed retry/polling schedules could add pressure during failure, and interrupted quiz generation could leave pending records requiring recovery.

## Impact and limits of the diagnosis

- Latest saved recovery export: **285 distinct sessions, 30 completed, 255 unfinished**. Unfinished does not mean every participant was stopped by this incident.
- Canonical saved artifacts: **66 rough drafts, 45 final stories, 50 surveys**. Earlier exports contained additional autosaves that may support recovery. Permanent data loss is not quantified.
- The researcher saw a plan-limit warning, and the database later measured **0.57 GB**, above the nominal Free database allowance. However, supplied logs contain no identified quota-enforcement response.
- Physical disk usage was approximately **912 MB of 2 GB**. A sampled connection count was **14 of 60**; the PostgREST pool can still be busy below that global limit.
- Daily disk-I/O-budget charts showed high remaining balance on December 14, weakening sustained burst-budget exhaustion as the explanation. Daily aggregation cannot exclude a brief depletion.
- A 1.04-second relation-extension lock wait and three slow advisor queries were recorded. Neither establishes the initiating cause. Approximately 270-second checkpoints are consistent with paced background writes, not proof of a database freeze.
- The PostgREST export contains exactly 1,000 entries and does not establish complete coverage. The exact initiating query/resource constraint, outage boundaries, and effect of the subscription upgrade remain unresolved.

## Fixes, in priority order

1. **Isolate optional logging.** Write new edit/context events to a separate database; never fall back to the main database. Leave essential drafts, snapshots, surveys, and completion in the main project.
2. **Remove logging from progression.** No essential action waits for telemetry. Explicitly acknowledge canonical saves before presenting success or advancing a save-dependent step.
3. **Reduce load and retry amplification.** Remove physical keystrokes and redundant text copies; retain individual edit timestamps and AI context. Use one uploader, bounded batches/queues, stable IDs, and jittered backoff. Mark missing logs so gaps are not interpreted as thinking pauses.
4. **Validate the actual operating batch.** Roughly 10 concurrent participants previously worked with heavier logging on Nano, according to the researcher. Use that as an initial test target, not a capacity guarantee. Test logging failure and recovery before recruiting in controlled waves.
5. **Protect collected data and recovery.** No historical migration or deletion is needed. Verify a consistent backup and disposable restore before production rollout. Preserve local drafts, test resume flows, and audit the six survey-without-story cases and stuck quiz states separately.

**Implementation status:** Local logging isolation/load-reduction changes and tests are committed; 60 tests and the production build pass. Nothing has been deployed or applied to a database. Hosted configuration, backup verification, browser checks, and a concurrent staging exercise remain. Canonical final-save/progression and quiz-recovery issues require separate verification/remediation; they are not claimed fixed by the logging changes.

## Evidence

Researcher-supplied Supabase exports `supabase_logs.json` through `supabase_logs (3).json`; incident-time dashboard screenshots and subsequent daily disk-budget chart; saved recovery exports under `prolific-results.local/incident-20261214/`; application source at logging release `f7d6707` and recovery commit `1816ab0`. The fourth log export overlaps the earlier error export; counts must not be added. Historical reports of Supabase Unhealthy and approximately 6,000 Vercel errors were not independently verified from raw Vercel logs.

Reference: [PostgREST connection pools](https://docs.postgrest.org/en/latest/references/connection_pool.html), [Supabase compute and disk](https://supabase.com/docs/guides/platform/compute-and-disk), [PostgreSQL checkpoint pacing](https://www.postgresql.org/docs/15/runtime-config-wal.html).

Implementation and remaining rollout checks: [plan](../plan.md) and [rollout guide](logging-rollout.md). The earlier detailed report remains recoverable in Git history.
