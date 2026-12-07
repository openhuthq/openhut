# OpenHut Cloud control plane

`cloud.openhut.dev`: sign-in, organizations, credits, OpenRouter keys and Boat machines. It runs no agents.
Each organization is one unchanged, single-team OpenHut install (the public image) on its own Boat `small` machine at
`cloud.openhut.dev/<org>`. The plan is `plan/cloud-edition.html` (Operations #1–37 are the requirements).

## Files

| File | Job |
|---|---|
| `src/auth.ts` | Google sign-in, the `oh_cloud` session cookie (host-only, `Path=/`), and the OIDC issuer every install trusts (audience = the organization's address) |
| `src/orgs.ts` | create (approved people only, at most 3 owned, reserved names), list, delete, members pushed by the install, lookup by path |
| `src/ledger.ts` | grants (SQL inserts), usage rows charged to the current owner, balance = grants − usage, the Billing statement |
| `src/keys.ts` | the OpenRouter Management API client and the key-limit split |
| `src/boat.ts` | the Boat API client |
| `src/machines.ts` | the machine state machine (asleep → waking → awake → pausing → updating), wake, idle pause, update, snapshots, orphan sweep, boot reconcile |
| `src/proxy.ts` | `cloud.openhut.dev/<org>/…` → its machine (prefix stripped, cookies scoped to the path), the wake allowlist and the durable webhook queue |
| `src/sync.ts` | every 5 min and on turn-end signals: usage → ledger → key limits; $0 disables keys and pauses machines |
| `src/alerts.ts` | the 1-minute checks to the ops channel and the uptime heartbeat |
| `src/pages/` | sign-in, waitlist, organizations, Billing, and the asleep / Out of credits / Couldn't start pages |
| `CONTRACT.md` | what each install serves and calls |
| `SPIKE.md`, `scripts/spike.ts` | the week-1 Boat and OpenRouter spike |
| `docs/` | runbooks and the internal.openhut.dev move |

## Run it

```
npm ci
npm run demo     # sample people and organizations, fake Boat/OpenRouter, on http://cloud.localhost:8790
npm run check    # typecheck and tests (PGlite in memory, about 3 s)
```

`npm start` is production. Without `DATABASE_URL` it uses PGlite (in memory, or `PGLITE_DIR`); production uses Postgres.

## The cloud screens

Sign-in, Name your organization and Billing are the `cloud` entry of openhut's `packages/app`. The image copies the
built app (`/opt/openhut/packages/app/dist`) out of the published OpenHut image named by `OPENHUT_IMAGE` in the `Dockerfile`, the
one place its version is set (`docker build --build-arg OPENHUT_IMAGE=ghcr.io/openhuthq/openhut:<commit> .` for a given release).
The control plane serves `dist/cloud/index.html` at `/`, `/new` and `/billing`, and `dist/assets` and `dist/cloud`
at `/assets/` and `/cloud/`. When that build has no `cloud/index.html` (or `CLOUD_APP_DIR` points nowhere), the server-rendered
pages stay. Their JSON API: `GET /api/me`, `GET /api/slugs/:slug`, `POST /api/orgs` (answers at once; the computer starts in the background), `GET /api/billing`; POSTs need `Origin` = `CLOUD_URL`.

## Env

Secrets come from env only: `DATABASE_URL`, `CLOUD_SECRET` (seals admin tokens, machine secrets and the signing key),
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OPENROUTER_PROVISIONING_KEY`, `BOAT_API_KEY`.
Also: `CLOUD_ENV` (the Boat label and key tag; staging uses its own Boat account), `CLOUD_URL`, `PORT`, `INSTALL_PORT`, `CLOUD_APP_DIR` (default `/opt/openhut-app`),
`OPS_WEBHOOK_URL` (Slack-style `{ text }`), `HEARTBEAT_URL`, `WEBHOOK_PATHS`, `SLACK_PATHS`, `SPEND_PER_HOUR_ALERT_USD`.

## Operating it by SQL (no admin page)

```sql
update person set approved = true where email = 'sam@acme.com';                 -- lets them in; a trigger adds the $5 grant
insert into ledger (person_id, kind, micros, note, by) select id, 'grant', 10000000, 'Asked for more', 'mo' from person where email = 'sam@acme.com';
update org set disabled = true where slug = 'abuser';                             -- kill switch: the next sync disables the key and pauses
insert into release (version, snapshot) values ('0.6.800', 'openhut-0.6.800');    -- new machines start from it; idle ones update to it
select * from webhook where dead_at is not null order by id desc;                 -- the dead-letter list
```

Money is in micros (1 dollar = 1,000,000). Rows in `ledger` are never edited.
