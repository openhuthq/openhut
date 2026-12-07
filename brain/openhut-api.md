# How the cloud server (`private/api`) works

> Historical (2026-11-25): `private/api` is deleted; OpenHut is self-hosted only (`decisions/self-hosted-two-images.md`).

The new OpenHut Cloud, sign-in first (2026-11-23), in our own stack: Fastify + Kysely on PGlite, one Kamal-deployed box at
`cloud.openhut.dev/api`. It replaced the old Worker (Workspace and Account Durable Objects, Better Auth on D1, the
relay); that Worker was deleted after the M2 cutover (2026-11-24). The code carries no
comments, so the reasons live here. Contracts: `packages/common/src/cloud/v1/` and `packages/common/src/records/`.

## Run it
- `npm install` in `private/api` (its own lock, not a workspace; `@openhut/common` resolves from the repo root's
  `node_modules`). `npm run dev` serves on `PORT` (default 8790) with PGlite in `OPENHUT_API_DATA` (default `.data`) and
  the dev Google sign-in. `npm test` (each file gets its own in-memory PGlite), `npm run typecheck`.
- Env, read only in `platform/config.ts`: `OPENHUT_API_DATA` (PGlite's directory; else in memory), `BETTER_AUTH_SECRET` (refuses to start
  without it, except dev), `API_URL`, `GOOGLE_CLIENT_ID/SECRET`, `DEV_SIGN_IN=1` (only with a loopback `API_URL`),
  `R2_ENDPOINT/R2_BUCKET/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY` (else files on local disk in `FILES_DIR`),
  `ADMIN_EMAILS` (comma-separated Google accounts; imported once into the `admins` setting while it's empty, then Admin ›
  Settings is the list; the image sets `owner@example.com`), `STATE_KEY` (seals provider keys in `setting`, below).
- Admin page: `GET /admin` (`admin/`) at cloud.openhut.dev/admin (S1, 2026-11-25). There is no /stats anywhere (owner, 2026-11-25). The page calls `/api/*`. It signs in
  with the same Google flow as the web App (a WebCrypto browser key, a bearer token in sessionStorage, no cookie;
  `<cloud origin>/admin` is the only admin return URL) and keeps its non-extractable Ed25519 key in IndexedDB to sign writes
  (`openhut-signature`, like every device). Routes under `/v1/admin/*`: 401 without a session, 403 for anyone not in `admins`.
  Tabs are hash routes (`#settings`; later `#people`, `#inference`, `#compute`).
- Config: all env vars are read with `env-var` in one file per app (Cloud: `api/src/platform/config.ts`; runtime:
  `packages/runtime/src/server/platform/config.ts`); nothing else reads `process.env` (a test, `test/platform/config.test.ts`,
  enforces it for the Cloud). There's no settings UI: operator keys (`OPENROUTER_PROVISIONING_KEY`, `BOAT_API_KEY`) are env, and
  each feature is off while its key is unset. Admins are `ADMIN_EMAILS`. The default credit (`DEFAULT_GRANT`, credit-service.ts)
  and the six models (`MODELS`, inference-service.ts) are constants; the OpenRouter guardrail is found by name or made at boot.
- `platform/seal.ts`: AES-256-GCM under HKDF-SHA256(`STATE_KEY`), the row's name as AAD, `v1.<iv>.<ciphertext+tag>`; it seals
  people's OpenRouter keys and inbox tokens and events.
- Credits (`credits/credit-service.ts`, S2): `ledger` rows in integer micro-dollars (`grant` +, `ai` and `computer` −), no
  foreign key so a deleted person's rows stay; balance is their sum. `open({ user })` writes the `managed` row and the one
  default grant ($5, `DEFAULT_GRANT`) in one transaction; a partial unique index (`kind = 'grant' and by is null`) keeps
  it to one. Give (`POST /v1/admin/users/:id/grants`) carries an `idem` the page makes per sheet, unique in `ledger`, so a
  retry is a no-op. `GET /v1/credits` is the signed-in person's balance; `GET /v1/admin/credits` pages people with given, AI,
  computer and this month's totals; `GET /v1/admin/users/:id/credits` is the history with a running balance. Admin › People
  (`#people`, `#people-h-<id>`, `#people-g-<id>`).
- No sync loop (Lane M, 2026-11-25): the providers meter, so `creditService.balance` reads them live. AI is the person's
  OpenRouter key `usage`; computer is their Boat machine's `GET /sandboxes/{id}/usage` dollars plus the ledger's `computer`
  rows, one per machine a reset removed (`closeBox`, idempotent on `box:<id>`). The ledger holds only grants and those rows.
  OpenRouter enforces the key's `limit` at its edge (403 `Key limit exceeded`); `inferenceService.settle` sets it to
  given − computer − $0.01 on a Give and on busy Cloud computer beats, writing only when it moves $0.01 or more (10,000 key
  writes a day per account), so at $0 it's at or under the usage. Admin › People reads usage per page: one `GET /keys` plus a Boat usage call per machine.
- Clean-up (`cleanup/cleanup-service.ts`): no reconcile job. Boat's TTL stops a stray machine by itself, `keyFor` removes a
  stray key as it saves the winner, and a disk Boat let expire is found by the next wake (`snapshot_data_expired`) and
  `reset`: close the machine's meter into the ledger, remove it, clear `box_id`/`device`, set `reset_at` (the App says "Your
  Cloud was reset" from `GET /v1/credits` → `resetAt`); the person's next Use Cloud makes a new one. Deleting an account
  calls `forget` first: delete the key, stop and delete the machine; the ledger stays.
- Live checks (C5): `POST /v1/admin/checks/:name` (admin, signed) runs one M0 script (`src/ops/m0/openrouter.ts limit|guardrail`,
  `boat.ts wallet|rewake|wake|starts`) as a child Node process whose env holds only the key from the env (`config`) and
  `BOAT_API` when set, so it never opens the database and the key is never logged or returned. It answers at once with
  `state: 'running'`; `GET /v1/admin/checks` returns each run's JSON lines (kept in memory) once it ends, because some checks
  outlast kamal-proxy's request timeout. There's no button: an admin calls the API. The keys come from the env.
- `/health` answers the funnel, releases and row counts; `/up` stays the deploy healthcheck. There are no alerts (owner,
  2026-11-25): no webhook, no wallet alarm.
- First admin: with no admins at boot (no `ADMIN_EMAILS`), the server logs `admin.setup` with a `/admin?setup=<token>` link
  (32 random bytes, only its SHA-256 kept in `setting.setup`, 24 hours, a new one per restart). The page keeps the token in
  sessionStorage through Google sign-in, then `POST /v1/admin/setup`: the `setup` row is deleted with a compare-on-value (one
  winner), then `admins` is inserted only if absent. Boot runs right after migrate (`server.ts`, or `db.ts` when PGlite opens
  lazily), never on a standby container.
  There is no audit table; a person's log is rebuilt from session, device, join_request, key_box and sealed_* rows.
  Owner feedback (2026-11-24): no shadows (borders only); `GET /v1/admin/stats?page&limit` pages people (25 by default, 1-100,
  400 outside); every team lists its members by name and email (team names are sealed, so a team is "<owner>'s team"); the
  per-person log is plain sentences with a `type` (signin, computer, team, record), grouped by day on the page, repeats
  collapsed with a count, filter chips, browser/OS logos and country flags (inline SVG and emoji, so the CSP stays self-only).
- Deploy: Kamal from the repo root (`private/api/deploy/kamal.yml`). The M2 cutover runbook (`brain/decisions/m2-cutover.md`) is historical.

## Identity
- Better Auth 1.7.18 on the same database (`{ db, type: 'postgres', transaction: false }`: PGlite runs one query at a
  time, so Better Auth must never hold a transaction that our queries wait on). The `openhutDevice` plugin is the
  Worker's (`decisions/cloud-sign-in-is-better-auth.md`): only sign-in/social, the Google callback and the error page
  answer; each session is stamped with the device and the Google `sub`; the callback hands the loopback a 5-minute code.
- `POST /v1/sessions` has three grants: `google` (the code, signed by the device that started sign-in), `join_code` (a
  one-use 10-minute code a signed-in device makes with `POST /v1/join-codes`, for a server; it makes a Better Auth
  session for the same user bound to the server's key) and `refresh_token` (the session token, signed with a fresh
  time by its device). The Worker's room device sessions are gone: every device refreshes the same way.
- Access tokens: HS256 `{sub, email, device}`, 1 hour, verified with no I/O.
- Every write carries `openhut-signature: <ms>.<sig>` (proof `openhut/v1/request` over method, path with query, time
  and the body's SHA-256), checked in one preHandler; routes opt out with `config.unsigned` only where the body has its
  own signature (sessions, sealed PUT, Better Auth, the local file stand-in).
- One home workspace per account, made at the first session (`user.home_workspace`), deleted only by
  `DELETE /v1/account`, which erases it (when the account still owns it) with its rows and files, then the user
  (cascading sessions, accounts and key boxes). A genesis list is accepted only for your own home.
- Key boxes keep the Account object's rules: the first account key is trusted until a kit box is ever saved
  (`user.claimed_at`, which also blocks starting over); after that only the home workspace's kit key on your latest
  member list may write; newer `savedAt` only; the kit device itself writes nothing but member lists.

## Trust
- `member_list` keeps every signed version; `member` and `device` are projections of the newest one, rebuilt in the
  same transaction that accepts it (the workspace row is locked `for update`). `device.removed` keeps a removed key with
  the email it belonged to forever. `member.sub` binds an email to one Google `sub` on first use (genesis, invite
  join, or first listed access), as the room's `sub:<email>` did.
- `POST /v1/member-lists` is one atomic write: `{ list, letters, boxes }`. The chain check is
  `packages/common/src/cloud/member-list.ts`; the server adds: version must be current+1 (409 with the current list),
  `at` within 5 minutes, signed by the device you signed in on (or a list that adds that device), and every member
  lists `viewers`. Dropping your own devices deletes their Better Auth sessions; dropping someone else's cuts them off
  here only (403 from SQL), since their session also opens their own team.
- Viewers (phones, browsers) are listed per person (`member.viewers`), never sign a list, never become devices and
  write no records. Phones join through `/v1/join-requests`.
- Letters, invites and join requests keep the room's limits (100 unread per sender, pairing letters gone after one
  read or 15 minutes, letters to unlisted devices 7 days, invites 48 hours, one asked request per person per hour, 5
  waiting devices per person). A device that reads its letters while not listed is "waiting" (a `join_request` row
  without `asked_at`); that is what lets a pairing letter reach it. Expiry is filtered at read time; nothing sweeps.
  On top (M0, SEC3): 5 join asks per account (email) per rolling 24 hours, counted in `join_ask`; the 6th is a 429.
- Join requests carry a location hint (M0, SEC3): the controller looks the asker's address up in the bundled DB-IP City
  Lite database (`@ip-location-db/dbip-city-mmdb`, CC BY 4.0, offline, read with `mmdb-lib`; GeoLite2 needs MaxMind's
  EULA and a license key, so not that) and stores only `city` and the country code on the row, never the address. The
  approval sheet must credit "IP Geolocation by DB-IP" with a link to db-ip.com (the licence asks for it). The address
  is `cf-connecting-ip` (cloud.openhut.dev is behind Cloudflare), else Fastify's `req.ip`: a hint, never proof.
  `newCountry` is true when none of the account's listed computers has refreshed a session from that country
  (`seen_country`, filled on a listed computer's or server's refresh grant; a waiting device's own sign-ins don't
  count, or an attacker could refresh once and look familiar). Deleting the account deletes both tables' rows. The two
  .mmdb files are about 135 MB on disk and load lazily per address family (about 63 MB for IPv4).

## Sealed records
- One generic module for every collection in `records/wire.ts`: tables `sealed_<collection>` (prefixed so a
  `workspace` collection never meets the trust `workspace` table), all the same shape, id unique per collection.
- PUT runs in one transaction: lock the workspace `for share` (a list change waits), load the writer's and the previous
  author's devices from the projection, the parent agent and the previous row, then call `allowed()` from
  `records/allowed.ts`, the same rules readers use, and write with `where ver = n-1` and the same parent. `verify()` from
  `records/seal.ts` checks the row's own signature first; `by` must be a listed device of the session's person.
- Reads (`GET /v1/:collection?workspace=&parent=&startingAfter=&limit=`, `GET /v1/:collection/:id`) check membership in
  SQL. Rows sort by id.

## Files and events
- `POST /v1/files` and `GET /v1/files/:blob` hand out 15-minute presigned R2 URLs (SigV4 written by hand in
  `files/presign.ts`, tested against AWS's example). Uploads sign `content-length` and `x-amz-checksum-sha256`; check R2
  enforces the checksum before relying on it. Blobs live at `<workspace>/<sha256>`; erasing a workspace lists and deletes
  that prefix.
- `/v1/events`: one websocket per device; `{type:'hello', token}` within 10 s, then notices `{object, id, ver, workspace}`
  for the workspaces the device is listed in, and `presence`/`beat` bytes forwarded to the workspace's other devices.
  In memory, single machine: a second machine needs Postgres LISTEN/NOTIFY. Reconnect means refetch.

## API routes
- Every Fastify route, here and in the runtime, validates params, query and body (headers where read) with a `zod/mini`
  schema in its `schema` option, through `fastify-type-provider-zod`: `app.ts` sets its `validatorCompiler` and
  `serializerCompiler` and `.withTypeProvider<ZodTypeProvider>()`, and controllers are `FastifyPluginAsyncZod`, so
  `req.body`, `req.query` and `req.params` are typed from the schema. No route generics, `typeof` checks or `as` casts.
  `answerErrors` (`api/src/platform/http-error.ts`, and the runtime's twin) turns the provider's error into the usual 400
  HttpError, naming the first bad field. Fastify hands a missing body to the schema as `null`, so an optional body is
  `z.nullable(X)`. A check that must run in a hook before validation (the relay's `admit`) stays in the hook.
- Routes are resources: plural nouns, the verb is the HTTP method, nesting at most one level (`/workspaces/:id/members/:email`).
  An action becomes a noun you create (`POST /change-requests/:id/approvals`, `PUT /cloud/presence`, `POST /sign-ins`).
- Schemas the App also uses live in `packages/common` (e.g. `cloud/v1/identity.ts`) and are imported, not copied.
- Example: `app.get('/v1/admin/credits', { schema: { querystring: PageQuery } }, async (req) => creditService.people(req.query))`.

## Not carried over yet
- Mail alerts (new device, role change, join request), rate limits (besides the join-ask cap), the Google OAuth connection broker (still in the
  Worker), file quota and orphan cleanup.
