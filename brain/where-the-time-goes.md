# Where the time goes (measured, week to 2026-11-24)

From 77 sessions, 424 subagents and 633 CI runs; scripts and raw data in the session's scratchpad `session-analysis/`. M = measured.

- Model steps are fast (median 3–4 s per reply, M). Time goes to the number of steps and to waiting.
- Ranked losses per week: CI used as the inner test loop (18 session-h + 73 runner-h, 36% of Desktop app runs failed late in the packaged e2e, none flaky, M); review loops with no exit (193 subagents, 37 h, up to "round 19", M); release churn (17 releases in 7 days, v0.6.2 tagged 7 times, 17 cancelled tag runs, 14 runner-h, M); VM loops that rebuild on the VM (7 h, M); 1,076 polling loops (6 h, M); multiple-choice questions waiting on the owner (8 h, M).
- How to work instead:
  - Don't watch CI inside a turn: `gh pr merge --auto`, move on, react to a failure notification.
  - One parallel review and one fix round, gated on blockers; then stop.
  - One release a day, cut only from a green main; never cancel a release to add fixes, the next one takes them.
  - Warm VMs that run the CI-built artifact; never build on the VM.
  - Wait for completion notifications (or Monitor with an end condition) instead of sleep/until loops.
  - Pick a sensible default instead of asking a multiple-choice question; the owner batches feedback instead of steering mid-turn.
- CI changes: the Fast Test Cycle plan (https://claude.ai/artifact/8wKKMcdB51mpH79DbgG4uw), being rolled out from 2026-11-24.

## Persona panel loops (2026-11-24)
Eight judge-and-fix rounds took about 11 h of wall clock (23:30–10:10 UTC), from PR timestamps: each panel round took 13–42 min and each fix round 18–92 min, so 1–2 h per round. Comments went 32 → 13 → 6 → 3 → 1 → 4 → 1; "zero comments" as the bar kept the loop going. In the fix phase, a PR took 17 min from open to merged at p50 (p90 52, max 81, n=48), mostly the required CI check; the panel also waited 15–30 min for a fully green main build before installing. The biggest single losses were the Windows e2e breaking after 0.6.3 shipped (~40 min) and two security investigations. (An agent's `duration_ms` in task notifications is cumulative across resumes, not per round; don't read it as round time.) Rules: releases never wait on a panel round, and later rounds re-check only what changed. (A scripted screenshot run, `prove --flows onboarding`, was tried in #444 and dropped by the owner on 2026-11-24.)

### Measured from the transcripts (2026-11-24)
Across the tester, panel and fixer (1202 agent-minutes): 51% was one agent idle waiting for the coordinator, 15% model thinking, 15% CI waits (including the panel's timers for the CI Linux build), 10% VM/download/install, 4% local build/test, 3% browser. The panel worked a steady 30–40 min per round; the fixer went from 83 min of work (R2) to under 10 (R7–R8). A fix took ~3 min to open as a PR and 18 min (max 81) to merge, and the coordinator waited for every merge plus a green main build before starting the next panel round, so panel and fixer ran in strict turns (they overlapped only 87 min). Rule: pipeline the rounds — the panel judges each PR from its own CI build or branch as soon as it opens, merging happens in the background, and the panel and fixer message each other directly. Script and full tables: `tb.py` / `time-breakdown.md` (session scratch).
