---
status: accepted
---
# Gated main, and releases versioned by their tag

> Partly superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): the desktop gate, signing and Cloud deploys.

## Decision
Every PR must pass one required `gate` check in `desktop.yml` (Mac, Windows, Linux app e2e; the server image when server paths change). The `main` ruleset has no bypass actors, agents included. Every `main` commit runs the full matrix (`cancel-in-progress: false`, nothing skipped on main). Cloud, edge and image deploys run only from a green main run (`workflow_run`, checking out its `head_sha`). A release tags any green main commit; its version comes from the tag (tag-time jobs edit desktop/runtime `package.json` and the lockfile on their checkout and commit nothing). Signing and notary secrets live in the `release` environment (tags and main); Cloudflare in `release` and `deploy`.

## Context
v0.6.x took 7 h and 9 tag runs on 2026-11-23: 29 of 30 PRs merged while CI was still running, `desktop.yml` skipped main, so the first test of merged code was a tag. Plan and four rounds of independent review: https://claude.ai/artifact/8wKKMcdB51mpH79DbgG4uw (GREEN 2026-11-24).

## Why
Failures land on the PR in minutes instead of 30 min into a release. A committed version bump would need a ruleset bypass (GitHub refuses Actions as one here, 422) and would leave main's head rarely green.

## Consequences
Every main run can read the signing keys (accepted: only gated code runs there). Edge builds keep main's older major.minor after a release; harmless, servers compare only against their own install URL. Agents open the PR with the first push, leave a background `gh run watch --exit-status`, and set `--auto` after one review round. At most one release a day, never cancelled to add a fix.

Live since 2026-11-24: ruleset 27949186 "main: gate" (required check `gate` from GitHub Actions, strict off, no bypass actors, no deletion or force-push); `allow_auto_merge` on. A branch cut before #387 has no `gate` job and can't merge until it merges or rebases `main`.

`gh pr merge --admin` does not get past it either (tried 2026-11-24: "Required status check \"gate\" is expected"). The only override is editing or disabling the ruleset, which only the owner does.

Owner override, when the owner explicitly asks for a merge before the gate is green: `gh api -X PUT repos/openhuthq/openhut/rulesets/27949186 -f enforcement=disabled`, merge, then `-f enforcement=active` in the same command, and check `enforcement` is `active` with 0 bypass actors after. First used for #443 on 2026-11-24, at the owner's request.
