---
status: accepted
---
# OpenHut Cloud: credits, Cloud computers, managed keys

> Partly superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): no Cloud, credits, Cloud computers or managed keys.

Owner, 2026-11-25. Design: https://claude.ai/artifact/XviLwY8hFRc3k9V1QonGTV (tabs Sign-in, Compute, Inference, Plan), with the
research in the workspace's `reports/credits-admin.md`, `reports/web-first-keys.md` and `reports/wake-on-event.md`. The old
decision that had this name (the hosted Google broker, superseded) is now `openhut-cloud-broker.md`.

## Decision
- The Cloud computer provider (Boat) is the isolation abstraction: it owns everything machine-specific, including building and finding its base image; callers only ask for a machine. No admin UI for images. (`cloud-computer/boat.ts` builds `openhut-cloud` from `install/boat/snapshot.sh` on the first create that finds it missing, once, behind a lock: `boat-image.ts`.)
- Use Boat and OpenRouter features instead of our own loops: Boat's TTL is the idle stop, balance is computed live, no reconcile jobs (owner, 2026-11-25).
- One credit balance per person, in integer micro-dollars, covering AI and computer. No global monthly limit: each person's
  balance is the only spending rule, and anyone can sign up. The ledger holds grants (and a removed machine's final meter); the balance is grants less the providers' live usage.
- AI runs on one OpenRouter key per person, minted through the Management API. OpenRouter enforces the key's `limit`; we set
  it to `given − computer − $0.01` on a Give and on busy beats, so at $0 OpenRouter refuses. Models are the OpenHut list (DeepSeek V4.1 Flash
  default, GPT-6 Luna, Grok 4.7, Gemini 4 Neon, Claude Opus 5.5, GLM 5.3 Flash), 200k context, 8,192 output tokens.
- The Cloud computer ("Cloud" in the UI) is one Boat VM per person running the runtime directly. It stops 2 to 3 minutes
  after its last busy beat: Boat's TTL is the idle stop. Telegram and routines wake it through our servers (an inbox it drains on wake); Slack, Discord and WhatsApp hold a
  socket, so an agent on them keeps it awake.
- Keys are managed by default: our servers are a listed key holder (the `managed` signer in the member list), so a new
  browser or teammate is in without Touch ID. End-to-end encryption is opt-in (recovery key plus Touch ID); turning it on
  drops the managed signer and the escrow. One code path: the app asks `useEncryption()`, the list decides.
- The admin panel is cloud.openhut.dev/admin, stats only (overview, people, history, Give). Admins are `ADMIN_EMAILS`;
  provider keys are env (`OPENROUTER_PROVISIONING_KEY`, `BOAT_API_KEY`); there's no settings UI (owner, 2026-11-25).
- Greenfield (25 Nov): the production database was wiped; there's no backward compatibility with old apps, runtimes or data,
  and the 0.6.2 compat layer and migration scripts are removed.

## Context
- Friends should be able to try OpenHut with no computer and no API key: sign in, pick Cloud, talk to an agent.
- The production database is wiped before release (owner, 2026-11-25), so every account starts managed with End-to-end
  encryption off, and nothing migrates.

## Why
- The providers already meter: OpenRouter counts tokens and enforces a key's limit before calling a model, Boat reports
  dollars per sandbox and stops a sandbox at its TTL. Reading them live leaves no sync loop, cursors or reconcile job to keep
  right; Boat has no idle timer and no wake on a request (docs.boat.dev/faq), so the busy beat and the resume stay ours.
- One VM per person keeps isolation simple and the bill per person; a 2-minute idle pause makes $5 last months.
- Managed keys by default removes the Touch ID step that stopped people on a second browser; opting in keeps the old promise
  for those who want it.

## Consequences
- Installed 0.6.2 apps stop working; people reinstall or use the web.
- Our servers hold an escrowed key while End-to-end encryption is off: we can read what managed accounts sync. The settings
  copy says so.
- A Boat or OpenRouter outage makes the balance unreadable: the credits page and Use Cloud fail until it's back. No alerts (owner, 2026-11-25).
- Private merges deploy production, but credits and Cloud stay off until the Boat and OpenRouter keys are saved in Admin.
- Gotchas:
  - Boat bills starts past the plan (12/min, 60/h, 200/day on $20) from the wallet unless extra starts are set to fail; with
    that set, Boat answers 429 `rate_limited` and we keep no start counter of our own.
  - Boat's wallet isn't a hard cap: at $0 there's a 24-hour grace, machines keep running and the wallet goes negative
    (https://docs.boat.dev/billing.md#running-out), so we alert when it's under $10.
  - Boat writes create-time `files` only under `/home/user` or `/tmp`, so the join code goes to `/home/user/.openhut/env`
    with the create and `openhut-boot` moves it into `/etc/openhut/env`.
  - A stopped Boat disk is kept at least 14 days; Boat doesn't delete after that yet (docs.boat.dev/billing). If it starts, a
    resume fails with `snapshot_data_expired` and the Cloud is re-created ("Your Cloud was reset"). A saved snapshot per person
    would keep it ($0.056/day); deferred (owner, 2026-11-25).
  - OpenRouter `PATCH /keys/{hash}` writes count toward 10,000 a day per account, so the limit is written only when it moves
    $0.01 or more.
  - Today's `rotateKeys` carries old keys forward (old records still open with them), so a fresh key on turning End-to-end
    encryption on protects new data only; the escrow must be dropped in the same step.
