---
status: accepted
---
# GitHub and Google apps come from one broker plugin

## Decision
Owner, 2026-12-07. Design: https://claude.ai/artifact/GJE3jWgbYeNY4pFKNJ2iak.

- **One plugin:** `packages/runtime/src/plugins/broker/` holds all GitHub App and Google client code: manifest, JWT, installation tokens, PKCE, exchange and refresh. It is a plugin folder, not a package and not a separate service.
- **Same process everywhere:** the broker runs inside every install.
- **Self-hosted:** the owner sets up the apps in Admin › Apps.
- **Cloud:** the control plane sends OpenHut's own apps at bootstrap, alongside the OpenRouter key. Admin is hidden.
- **Control plane in this repo:** it moves into this monorepo, and `openhut-cloud` stays archived.
- **Google testing mode:** OpenHut's Google client stays in testing mode, capped at 100 test users, until verification.

## Context
On Cloud, people had to make their own GitHub App and Google client before connecting.

## Why
- One code path for both setups.
- No remote broker, handoff or grant table to build.

## Consequences
- **Callback routing:** Cloud sign-ins put the org slug in `state`, and one proxy rule routes the fixed callback URL to that org.
- **Shared GitHub key:** every Cloud install holds OpenHut's GitHub App private key, so one compromised org could mint tokens for every org. If that becomes a concern, the control plane mints the tokens instead, and only `broker.token` changes.
- **Where it lives:** the control plane is `packages/cloud`, a workspace with its own `package-lock.json` for its Docker image (`docker build packages/cloud`).
- **The apps:** it hands them to each org on every wake (`machines.shareApps`). They come from its env: `OPENHUT_GITHUB_APP` (the GitHub App as JSON: id, slug, name, owner, ownerType, ownerAvatar, pem, botId) and `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, the same Google client it uses for signing in to the Cloud.
- **Callbacks:** `GET /oauth/callback` on the Cloud redirects to `/<org>/api/connection-authorizations/callback`.

