# Brainstorm logging release — December 12, 2026

The researcher requested adding brainstorm interaction logging after reporting that recruitment had begun with 10 of the intended 200 Prolific participants. This count is researcher-reported; participant records and outcome data were not inspected for this deployment. This note documents the software change, not a determination of conformity with the preregistration.

The release extends existing writing-stage interaction logging to the six brainstorm textareas: quick ideas, main character, setting, conflict, resolution, and plot. Events include keydown/keyup, text-edit deltas, selections, focus/blur, and initial text checkpoints, using the existing timestamped upload and retry system. The database phase constraint now accepts `brainstorm` in addition to `rough` and `final`.

Participant-facing wording and formatting, prompts, models, timers, condition assignment, outcomes, and exclusion logic are unchanged. The proposed bolding of the external-AI instruction was reverted before deployment. No analysis or exclusion procedure was added using the new logs.

Production was promoted on December 12, 2026, and verified at **19:38:19 UTC (2:38:19 p.m. Eastern)**. New page loads receive logging; already-open pages may continue running the previous client until reload. Therefore, deployment time alone does not guarantee logging coverage for a particular session. Earlier missing brainstorm events must not be interpreted as inactivity. Existing snapshots remain available; this release does not reconstruct missing keystrokes.

- Live address: https://creative-writing-study.vercel.app
- New deployment: `dpl_6nzf5JyTd82JU4eRiA6cCudDtqtj`
- Deployment URL: https://co-creation-study-46g2rrlop-rachel-research.vercel.app
- Previous deployment: `dpl_J89kL8sSzpVPNit1pwyyW1QDHUHq`
- Base source: `b72895a238b926508ebbebf748cc1b460905a4ba`, confirmed to match previous production; only the logging changes were included in the application release.
- Applied migration: `website/server/brainstorm-interaction-schema.sql`.
- Checks: production build and 53 automated tests passed. Hosted checks saved 24 synthetic events across all six fields, verified retry deduplication, and rejected an unrelated field, both before promotion and through the live address afterward.
- The two retained verification sessions are labeled `test`, use researcher test IDs, and do not consume main-study allocations. No model calls were made by the hosted logging check.

The initial release was deployed directly through Vercel without a source commit. That was a release-process error: production must be deployed through the `study-release` Git branch. The same application changes, applied database migration, tests, and this record are now included in the corrective `study-release` commit so the Git-triggered deployment can supersede the manual deployment. The manual deployment identifiers above are retained as history. This note has not been posted to a preregistration registry.
