---
status: superseded
---
# OpenHut Cloud: a hosted broker that stores nothing

Superseded by sign-in-first (2026-11-23): sign-in is mandatory, and the cloud API and the Google broker move to our own server at `cloud.openhut.dev/api`. The Worker this describes was deleted on 2026-11-24.

## Decision
Owner, 2026-11-18 (design: https://claude.ai/artifact/8LASSQEQBrV1pCB68zPKvK). `cloud.openhut.dev` is ours, in the old Worker (deleted 2026-11-24): one Cloudflare Worker, and we stay on Cloudflare. It also takes over the `openhut.dev` domain: every line of code in `private/site` (telemetry, stats, the curl installer on `/` and `/edge`, download counting) moves into it, and the site becomes an assets-only Worker it reaches through a `SITE` service binding, with its headers in `_headers`. It holds OpenHut's own OAuth clients for vendors with no dynamic registration, Google first, and passes tokens through without keeping them. Sign-in to a cloud account stays optional; the broker never needs one. OAuth services only, no API-key ones. No bring-your-own Google client for now. Site telemetry (events, stats, its D1) moves in too.

## Context
Google's Workspace MCP servers need a customer-made OAuth client: no dynamic registration, no client metadata documents (`openhut-gotchas.md`, Google). Craftspace solved the same thing with a token-endpoint-only broker (its decision 000129).

## Why
- One click to connect Google, like Linear.
- No database for the broker: the state is HMAC-sealed, and the redirect goes only to this computer (`127.0.0.1`, `localhost`), since a runtime has no public URL to prove.

## Consequences
- The API is resource-oriented with Stripe's shapes: `POST /v1/oauth-authorizations`, `GET /v1/oauth-authorizations/callback`, `POST /v1/oauth-tokens`, `POST /v1/events`, `GET /v1/stats`.
- URLs never break, old or new: a contract test suite calls every one under `wrangler dev`.
- Storage: the broker has none. Telemetry keeps its existing D1 database, rebound to the cloud Worker, so no data moves. Accounts, when they come, use the same D1 in their own tables (owner, 2026-11-18). Durable Objects only for the relay's live sockets.
- `openhut.dev/api/events` stays forever for shipped builds, forwarding to the cloud.
- Our Google client id is in every grant: never delete or replace it.
- Existing Google connections, made with the customer's client, need one Reconnect.
- Gmail, `drive.readonly` and universal search wait for Google's CASA assessment. Until Google verifies the app, it's capped at 100 users.
- The Google side, set up 2026-11-18: Google Cloud project `openhut` (number 1024565210881) on the owner's personal account. It is separate from Skyfleet's, because branding is per project. It has the OpenHut logo, openhut.dev links (`/privacy`, `/terms`) and the External audience, and is published to production unverified (owner: "make it public with unverified app"). The Web client "OpenHut Cloud" is marked for an AI-powered agent, with callbacks `https://cloud.openhut.dev/v1/oauth-authorizations/callback` and `http://localhost:8790/...` for `wrangler dev`. Its secret is a Worker secret, plus the old Worker's `.dev.vars` (gitignored).
- **Google's Workspace MCP servers list tools for any project, but calling one answers "requires that your Google Cloud project is enrolled in the Google Workspace Developer Preview Program".** Enrolling is a form at developers.google.com/workspace/preview: it needs a Workspace account and the project number, and takes days. Its terms forbid giving preview features to end users outside your own company before GA. Until GA, the broker's tokens work on Google's regular APIs, but customers can't run the MCP tools.
- The cloud took over the stats code and its migrations: `0001_stats.sql`, plus `0002_events.sql`, which holds raw events. If a branch carries an older copy of `stats.ts`, `/api/stats` fails with "no such table: daily". Rebase before deploying the cloud.
- The switchover lost 50 `install_script_fetched` events (12:06:46 to 12:12:53 UTC): the old code wrote to tables that no longer existed. They were restored from Workers Logs, which log every event with its request id and country (`$workers.event.request.cf.country`). The dashboard's `/api/v4/.../workers/observability/telemetry/query` works with the signed-in session (`x-atok: bootstrap.atok`); wrangler's OAuth token gets Forbidden.
- The relay (`src/relay/relay.ts`, `/v1/relay/<computerId>`) follows the phone spec's wire. Close codes it picks where the spec is silent: 4000 when a new register replaces the computer socket, 1012 for the devices then (their Noise sessions died with it), 4008 idle, 4009 a ninth device, 1009 a frame over 1 MiB. A refused socket is accepted and closed at once, so the client reads the code. The daily budget (`RELAY_DAILY_FRAMES`, default 200k) counts every received frame and is one storage row write per frame; the budget is what caps that cost. That write is what burned the free plan's daily Durable Objects limit (100k requests and 100k rows written per UTC day) on 2026-11-19/20: one owner using the dashboard through the relay made ~94k frames a day, and every frame cost one request and one row write. Check with the GraphQL `durableObjectsInvocationsAdaptiveGroups`/`durableObjectsPeriodicGroups` queries (wrangler's OAuth token works there). Keep the count in memory and write it every N frames; this isn't a reason to leave Cloudflare.
- Under `wrangler dev`, a hibernatable socket doesn't auto-reply to a client's Close frame despite the 2026-04-07 flag, so `webSocketClose` calls `ws.close()` itself. A close the relay starts reaches the client at once, but Node's `WebSocket` fires `close` only when the TCP ends, about 10 s later (when the object hibernates). The relay tests run concurrently for that.
