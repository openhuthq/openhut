---
status: accepted
---
# Cloud organizations live under one address, by path

## Decision
Owner, 2026-12-06. Each organization lives at `cloud.openhut.dev/<org>/…`, as on Linear. There are no per-org subdomains and no wildcard DNS record. Slugs are unique. Every path the control plane uses is reserved, and a test reads its routes to keep it that way. Names shorter than the minimum get `-org` added.

## Context
Per-org subdomains (`<org>.cloud.openhut.dev`) needed a wildcard DNS record and certificate. The owner preferred one address with rules on the path.

## Why
- One origin, one certificate, and one DNS record.
- Name collisions are settled by the reserved list and unique slugs.

## Consequences
- The proxy strips `/<org>` and sends `X-Forwarded-Prefix`. The install sets `PUBLIC_URL=https://cloud.openhut.dev/<org>`. Cookies from an org are forced to `Path=/<org>/`.
- **The browser no longer keeps orgs apart.** Path-limited cookies don't isolate them. Untrusted HTML (agent artifacts, previews, the agent browser) must never be served on the shared origin. Sandbox it in a frame or move it to a separate origin (openhut-cloud `CONTRACT.md`).
- `internal` is reserved, so internal.openhut.dev would move to `cloud.openhut.dev/openhut`, and its webhooks and OAuth redirect URIs would need registering again.
- New orgs start from the newest row in the control plane's `release` table (a Boat snapshot). With no row, every new org ends on "Couldn't start your computer". Register a snapshot with each release.
- The install takes its base only from `PUBLIC_URL` and ignores `X-Forwarded-Prefix`. It adds `<base href="/<org>/">` to index.html, and the app reads its base from `document.baseURI`. Its OIDC client_id is the full `PUBLIC_URL`, and its session cookie is `openhut_session_<org>` with `Path=/<org>/` (openhut #919).
- Boat per-machine env only reaches commands run in the sandbox, never the `openhut` container baked into the snapshot. The control plane has to write the org's settings into the install's env file and restart the container once, when the machine is created.
- Owner, 2026-12-06: no onboarding. After Google sign-in there is one "Name your organization" step with a suggested name (the email domain, or "<Name>'s team" for personal email). Then a starting screen, then the app. Import is a link, not a step.
- Owner, 2026-12-06: internal.openhut.dev is retired. Its data folder (with its secret key) moves into the Cloud org at `cloud.openhut.dev/openhut`, and only Cloud is kept.
- Owner, 2026-12-06: only Cloud is multi-tenant. A self-hosted install is one organization; the org switcher appears only when the install has a Cloud address. Each Cloud org keeps 1 nightly snapshot.
- Boat gotchas from the first Cloud release (0.6.1093):
  - Boat's public address forwards to the box's network address, so an install bound to 127.0.0.1 gives 502.
  - Snapshot names can't contain dots.
  - The saved-snapshot list filters with `namePrefix`, not `prefix`.
- Fastify refuses a POST that sends `content-type: application/json` with an empty body.
- Cloud installs run `install.sh proxy 8787` with `OPENHUT_BIND=0.0.0.0` (openhut #924). In proxy mode, even /api/health answers without `X-OpenHut-Proxy` only from loopback, so every control-plane call to an install must send the secret.
- A machine that has never been ready is deleted and remade from the newest release on wake or Try again. A machine that was ready once is never remade, because it holds data (openhut-cloud #12).
- Boat refuses a create that reuses an idempotency key with a different body, so the key must change per attempt (env:slug:release:attempt). Fakes missed every real Boat issue, so cloud changes need a real Boat smoke test before deploy.
- Owner, 2026-12-06: no warm pool of spare machines. Make the cold start itself fast (target under 10 s from create to ready), and never block the person on it.
- On Cloud, new and seeded agents default to the OpenHut credits model (DeepSeek V4.1 Flash via OpenRouter), not `claude:sonnet`, and Cloud org logins go straight to `/api/oidc-sign-in` (no password form).
- Boat snapshots keep only images built inside the box; registry images (even re-tagged) are dropped and re-pulled by digest. Stopping Docker before saving loses everything. A first start measured 29–45 s, mostly the 284 MB image download; save snapshots with Docker running and in-box-built tags (data: `plan/deploy-evidence/cloud-fast-start/`).
- Owner, 2026-12-06: Cloud changes are proven locally first (control plane plus local Docker "Boat" driver, dev sign-in, screenshots of every screen), then shipped in one release at the end, not release-by-release on production.
- Release runs must use their own clean checkout of openhut-cloud, never a builder's worktree: on 2026-12-06 a release detached the fast-start worktree mid-work.
- Owner, 2026-12-06 (UI): Cloud sign-in, name and Starting screens are a compact card over a blurred product shell (like cloud.activepieces.com). Agent settings become a floating popover from the chat header, and the right pane becomes tabs for work (tasks, files, browser, threads), with behaviour copied from the Claude desktop app.

## Agent chat header (owner, 2026-12-06)

- Agent panel (#935): the old Overview (threads, open tasks, computer), no settings rows; settings open from its gear. Styled like Grok Bot's side panel (gear and close on top, large face and name, titled card sections) with our 8px radius everywhere, floating card included.
- The agent's name and the panel button (Claude desktop's side-panel icon) both toggle it: docked column with no split panel; floating card over a split panel, closed by an outside click.
- The split panel holds only task details and the browser; threads switch from the left sidebar.
- Cloud name step: one joined field (name over address and availability), no "Bring your OpenHut" line.
- Gotcha: auto-merge can merge a PR between a state check and a push; re-check `gh pr view --json state` right before pushing, else branch fresh from origin/main.
- Gotcha: the demo's Vite watcher can miss edits after a branch switch; `touch` the changed files and reload; if the page still loads an old `?t=` module, restart `npm run demo` (its data is throwaway).
- Gotcha: computer use can't drive the Claude desktop app it runs in; ask the user for screenshots of its behaviour.
