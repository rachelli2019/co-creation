
### Live preview and data cohorts

Apply `data-kind-schema.sql` after `random-noun-schema.sql`.
`STUDY_MODE=preview` enables real AI/storage with page-through controls and no invitation.
Use `?condition=rough`, `final`, `both`, or `random-noun`; the preview dropdown starts a new session when changed.
`STUDY_MODE=test` with `STUDY_DATA_KIND=pilot` is the timed lab pilot. Omit that label for technical tests.
`STUDY_MODE=prolific` assigns `main` after Prolific verification.

The server stores `sessions.data_kind` as `preview`, `pilot`, `test`, or `main`.
Join other data tables by `session_id` to filter exports. Client input cannot select the label.
Legacy non-main records remain `test`; their original purpose cannot be reliably inferred.
Preview noun allocation is separate from pilot and main noun pools. Only previews skip duration checks.

### Interaction timeline (logging version 1)

Apply `interaction-schema.sql` before deploying interaction logging. `interaction_events`
contains brainstorm/draft/chat keydown and keyup, text-edit deltas, selections, focus, visibility,
shortcut clicks, chat submissions, response-display markers, and phase checkpoints.
For existing databases, apply `brainstorm-interaction-schema.sql` before deploying
brainstorm logging. New databases can use the updated `interaction-schema.sql`.
The brainstorm and rough/final writing interfaces are instrumented. Brainstorm events
use phase `brainstorm` and targets `quick_ideas`, `main_char`, `setting`, `conflict`,
`resolution`, and `plot`. No keystrokes outside these fields and the draft/chat
textareas are recorded. Local previews do not log. Snapshots remain in `snapshots`.

Use `(session_id, stream_id, sequence)` for exact ordering within a page load.
`elapsed_ms` is monotonic time since that page loaded; `client_at` spans reloads
(subject to the participant's clock). `received_at` is upload time, not action time.
A reload creates a new stream. Simultaneous tabs have separate streams; do not infer
an exact cross-tab order from wall-clock timestamps alone. Event IDs deduplicate retries.
Pending events are backed up locally until acknowledged; a browser closed permanently
before successful upload can still lose events. Sequence gaps and checkpoints aid audits.

Edit offsets are UTF-16 code units (JavaScript textarea positions). Replay each
`edit` by replacing `deleted.length` characters at `start` with `inserted`.
Checkpoints provide full text on each phase mount. Native edit metadata records
input type/composition and prior selection where supplied by the browser; application
edits include shortcut insertions and prompt clearing. Keyboard events and text edits
are different event types: do not count both as characters produced.

`chat_response_displayed.payload.requestNumber` links to `ai_requests.request_number`
within the same session. `ai_requests.response_at` is the server completion time;
the browser display marker is recorded in an animation-frame callback after the
response is put into chat state. It indicates presentation timing, not proof of reading.
`Add to draft` shortcut events carry the same request number for newly logged replies.
Inspect subsequent events to describe behavior following that response; temporal
ordering alone does not establish causality.

Example timeline export (replace the session UUID):

```sql
select e.*, s.data_kind, s.condition, s.assigned_noun
from public.interaction_events e
join public.sessions s on s.id=e.session_id
where e.session_id='00000000-0000-0000-0000-000000000000'
order by e.client_at,e.stream_id,e.sequence;
```

### Participant-facing deployment addresses

- Pilot: `https://creative-writing-pilot.vercel.app` (timed pilot, real backend, pilot data).
- Main study: `https://creative-writing-study.vercel.app` (production; not ready for recruitment as of 2026-11-20).
- Share these neutral addresses instead of generated team-named deployment URLs.
- After each timed pilot deployment, update its alias with `vercel alias set <deployment-url> creative-writing-pilot.vercel.app --scope rachel-research`. Do not point it at a page-through preview.
- The study domain follows production deployments; do not promote pilot settings to production.

Personal pilot links use `?pilot=<opaque-token>`. Preview/main branch secret `PILOT_INVITATIONS` maps tokens to `{id, condition}`. Only timed pilot deployments accept them. The assigned ID is stored in `sessions.prolific_id` and `participants.prolific_id`; other records join through `session_id`. Reopening a valid invitation reuses its existing unexpired session, and another participant's browser session cannot be silently reused. Names and the private assignment table are retained locally in ignored `pilot-links.local/`, not published in the repository. `LAB-QA-*` IDs are verification sessions; exclude these from pilot analysis.

### Survey v26: idea-level attribution after recall

**Apply `commitment-schema.sql` to the private study database before deploying v26.** It adds two nullable JSONB fields to the existing protected `recall_generations` table; old records are unchanged. New installs already have them in `recall-schema.sql`.

The server uses the canonical commitment extraction prompts (verbatim copies in `commitment-prompts.mjs`, checked by unit tests), model `gpt-6.2-sol` with low reasoning effort, and only the immutable final story. Extraction begins independently after recall generation is ready while the participant completes the survey and quiz. It is claimed once per session and never exposes sampled content until the recall score is stored. The five recall questions and their bonus are unchanged. Four commitments are sampled uniformly without replacement over all extracted commitment IDs, with a random presentation order. If fewer than four exist, all are shown. No DAG is run online.

- `recall_generations.commitment_extraction`: status, full six-field extraction exactly as returned (including commitment IDs, evidence, reasoning, and plot order), requested and provider-reported model, prompt hash and exact prompt templates, sample IDs in presentation order, sampling policy, timestamps. Use `commitment_extraction.commitments` as the fixed input to offline DAG construction, not a fresh extraction.
- `recall_generations.commitment_attribution`: immutable answer records keyed by the sampled IDs, in presentation order, plus the submission time and status. The final submission also contains this field under `survey_responses.commitmentAttribution`. These are self-reports, not scored quiz responses.
- A failed extraction, a stale pending extraction (>75 seconds), or an empty extraction produces an explicit `unavailable` record after recall submission. The participant can still finish with the earned recall bonus. New v26 completions require this record or actual answers (except page-through preview skipping the recall).
- Reload restores the same sampled IDs and saved responses. Locally simulated walkthroughs use fixed sample ideas and do not save production data.

Run `npm test` for offline coverage; run the opt-in hosted E2E test only after applying the migration to the intended test instance. Production deployment remains via the `study-release` branch.
