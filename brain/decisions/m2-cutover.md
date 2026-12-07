# M2 cutover runbook: the Cloud onto PGlite, then delete the old Worker

**Historical (2026-11-25).** The cutover is done and the production database was wiped (greenfield). The migration and
rehearsal tooling it names (`src/ops/pg-to-pglite.ts`, `deploy/m2/`, `deploy/kamal.rehearsal.yml`, `src/compat/v062.ts`)
is deleted; `deploy/m2/test-release.ts` moved to `deploy/test-release.ts` (CI only). Don't run these steps.

Source of truth: card M2 on the Plan tab (and R5). This is the ordered command sequence; every step says how to undo it.
Nothing here runs until the owner says yes. Steps marked **OWNER** need that yes again at that step.

## Where things stand (2026-11-24, read-only checks)
- `cloud.openhut.dev` is Cloudflare-proxied to the Kamal box `<server-ip>`. In the container, Caddy sends `/api/*` to
  Node (on Postgres, `openhut-postgres`) and `/v1/*` to the `openhut-cloud` Worker. `GET /api/health` answers from Node.
- `openhut.dev`, `www.openhut.dev` and `keys.openhut.dev` are custom domains **of the `openhut-cloud` Worker**, which
  forwards the site (and `install.sh`) to `openhut-site` through its `SITE` binding, and serves `/v1/events`, `/v1/stats`,
  `/v1/updates/*`, the AASA file and the `MAIL` binding. So `wrangler delete openhut-cloud` before those move would take
  `openhut.dev/install.sh` down. Step 6 moves them first.
- The `Cloud` workflow (Kamal on every `private/` change on main) was red since M1b: the image didn't ship
  `@openhut/tunnel`. M3 fixed that (the tunnel now lives in `packages/common`). The workflow is now **disabled**
  (`gh workflow disable cloud.yml`, 2026-11-24): production stays on 07aea0ea (pre-M1b, healthy) and nothing deploys
  until the owner approves this cutover. Step 4 re-enables it.
- Installed apps (v0.6.2 and the rest of 0.6.x) still call the pre-M1b routes: `/api/v1/member-lists`, `letters`,
  `invites`, `join-requests`, `key-boxes`, `/api/v1/<collection>` records, `DELETE /api/v1/account`,
  `POST /api/v1/auth/sign-in/social`, `wss://…/api/v1/events`, and, without `/api`, `/v1/oauth-*` (today the Worker)
  and `wss://cloud.openhut.dev/v1/relay/<id>` (today the Worker's relay). See "v0.6.x compatibility" below.

## What the rehearsal proved (deploy/m2/rehearse.sh, a Docker-in-Docker box on a laptop)
Kamal 2.12 with kamal.yml + kamal.rehearsal.yml (the same shape as kamal.m2.yml), kamal-proxy in front:
the dump loads with equal counts and every member-list chain verifies; two `kamal deploy`s in a row under a 1-second
probe and a real `@openhut/tunnel` computer tunnel; a SIGUSR2 backup restores into a fresh container with equal counts.
Numbers are on the Plan tab's M2 card.

## How the zero-downtime deploy works (src/platform/writer.ts)
One PGlite writer per volume. A new container boots in standby: `/up` (kamal-proxy's healthcheck) answers without the
database. kamal-proxy switches traffic to it; its first query writes `handoff` in the volume. The old container sees it
within 50 ms, closes every WebSocket with 1012 "moving", closes PGlite and removes `writer.lock`; the new one takes the
lock, opens PGlite, migrates, and serves the held requests. Tunnels reconnect by themselves (serve() retries at 250 ms).
Behind kamal-proxy, clients never see that 1012: kamal-proxy closes the old target's WebSockets itself the moment it
switches (before the handoff), so a client sees 1006 (abnormal close, no close frame). The app's 1012 "moving" only
reaches clients connected straight to the container. The client reconnects the same way on either code: 258 ms twice
in the rehearsal. R5's "reconnect on a moving close" holds as "reconnect on the proxy's close".
A lock with no heartbeat for 30 s is taken as dead (a crashed holder). With `DATABASE_URL` set none of this runs.

## v0.6.x compatibility (REMOVE IN M6, once M5 has updated the fleet)
M1b removed the routes every installed app calls, so M2 without this breaks every install.
- `src/compat/v062.ts` maps the old record routes onto `recordsService`, so each goes through the same rules check as
  `/v1/teams/:team/:kind`. `app.ts` also mounts the relay at `/v1/relay` and the events socket at `/v1/events`.
- Routing: kamal.m2.yml sends the whole `cloud.openhut.dev` and `app.openhut.dev` hosts to Node (M3: the App is served
  on its own host). The app drops a leading `/api` itself (`rewriteUrl`), so signed paths match, and v0.6.x's
  `/v1/relay` and `/v1/oauth-*` (no `/api`) land on Node as they are.
- `test/compat/v062.test.ts` replays 0.6.2's calls: sign-in start, join code, me, member lists, letters, invites, join
  requests (ask, review, deny), key boxes, sealed records (unsigned PUT as 0.6.2 sends it), relay at `/v1/relay`,
  events at `/v1/events`, `DELETE /v1/account`, and `/api/*` paths.
- M6 removes: `src/compat/`, the `/v1/relay` and `/v1/events` mounts, and this test.

## Steps

### 0. Dry run (no production change)
1. `npm --prefix private/api test`, which includes `test/compat/v062.test.ts` (v0.6.2's calls against this Cloud).
2. On a laptop, from main: `private/api/deploy/m2/rehearse.sh <dump>` with a synthetic dump
   (`deploy/m2/seed.ts` into a throwaway Postgres, then `pg_dump -Fc`). Expect `MIGRATION OK`, `PROBE OK`,
   `restore: counts match`, the `v0.6.x paths reach Node` line with Node's answers (4xx JSON, not a proxy 404), and
   the `App host` line (`/config.json` answers, `/v1/*` is 404 there).
3. Optional, closest to the fleet: an installed v0.6.2 on a spare Mac with `OPENHUT_API_URL=http://localhost:8088/api`,
   `OPENHUT_CLOUD_URL=http://localhost:8088` against the rehearsal box: sign in, add a computer, relay on.
- Undo: nothing to undo.

### 1. Prepare the box (no traffic change) — **OWNER**
1. `ssh root@<server-ip>`; make the M2 env file from today's, without Postgres:
   `grep -v -E '^(DATABASE_URL|POSTGRES_)' /etc/openhut-cloud/cloud.env > /etc/openhut-cloud/cloud-m2.env && chmod 600 /etc/openhut-cloud/cloud-m2.env`
   (`API_URL=https://cloud.openhut.dev/api` stays; `OPENHUT_API_DATA` and `FILES_DIR` come from the image.)
   The OAuth broker moves from the Worker to Node here (v0.6.x's `/v1/oauth-*`): put the Worker's
   `GOOGLE_CLIENT_SECRET` and `STATE_KEY` into `cloud-m2.env` (today's `cloud.env` has `GOOGLE_CLIENT_SECRET=` empty).
   **OWNER** has the values.
2. Google console (**OWNER**): add `https://cloud.openhut.dev/api/v1/oauth-authorizations/callback` to the broker's
   authorized redirect URIs (Node builds it from `API_URL`); keep the Worker's URI until step 8.
3. `docker volume create openhut-cloud-db`.
4. Off-box backup target: decide where the nightly `backups/pglite-*.tar.gz` go (e.g. an R2 bucket via `rclone`) and add
   the host cron that copies `/var/lib/docker/volumes/openhut-cloud-db/_data/backups/` there. **OWNER** picks the target.
- Undo: `rm /etc/openhut-cloud/cloud-m2.env; docker volume rm openhut-cloud-db`.

### 2. Freeze writes and dump Postgres — **OWNER**
1. `kamal app stop -c private/api/deploy/kamal.yml` (the Caddy container; `/api/*` answers 502/503 from here on, which is
   the maintenance window; the Worker's `/v1/*` paths are unaffected).
2. `docker exec openhut-postgres pg_dump -U openhut -Fc openhut > /var/backups/openhut/m2-cutover.dump`
   and copy it off the box. This dump is the archive; nothing reads the old schema afterwards.
- Undo: `kamal app boot -c private/api/deploy/kamal.yml` (Postgres untouched).

### 3. Load the dump into PGlite
1. Build and push the M2 image without switching traffic: `kamal build push -c private/api/deploy/kamal.yml -d m2`.
2. On the box: `private/api/deploy/m2/dump-to-pglite.sh /var/backups/openhut/m2-cutover.dump openhut-cloud-db ghcr.io/openhuthq/openhut-cloud:<sha>`.
   It must print `member-list chains: N verify, 0 don't` and `MIGRATION OK`, and leaves
   `backups/after-migration.tar.gz` in the volume (the way back, step 7). Copy that snapshot off the box.
3. Files: the Node app already keeps files in the `openhut-cloud-files` volume, which M2 mounts unchanged. The Worker's
   R2 `openhut-files` blobs: copy to that volume only if `wrangler r2 object list openhut-files` shows any (M1b moved
   files to Node). **OWNER** confirms.
- Undo: `docker volume rm openhut-cloud-db && docker volume create openhut-cloud-db`, then step 2's undo.

### 4. Deploy M2 (the Cloud on PGlite) — **OWNER**
1. DNS (**OWNER**): `app.openhut.dev` has no record yet. Add it, Cloudflare-proxied, pointing at the box like
   `cloud.openhut.dev`, before this deploy (kamal-proxy gets its certificate on the first deploy). Undo: delete it.
2. `kamal deploy -c private/api/deploy/kamal.yml -d m2` (no Caddy; kamal-proxy sends `cloud.openhut.dev` and
   `app.openhut.dev` to Node: `/api/*` with tunnels, v0.6.x's `/v1/relay` and `/v1/oauth-*`, and the App; healthcheck `/up`).
3. Checks: `curl https://cloud.openhut.dev/api/health` shows `rows` equal to step 3's table;
   `curl -I https://cloud.openhut.dev/api/v1/tunnels/<64 hex>` answers from Node (400/401, not the Worker's 404);
   `curl -X POST https://cloud.openhut.dev/v1/oauth-tokens` and `curl -I https://cloud.openhut.dev/v1/relay/<64 hex>`
   answer from Node; `https://app.openhut.dev/` loads the App; an installed v0.6.2 Mac still syncs, shows "relay on",
   and connects Gmail.
4. From a laptop: `BETTER_AUTH_SECRET=<the box's> node deploy/m2/probe.ts https://cloud.openhut.dev 120` while running
   `kamal deploy -c private/api/deploy/kamal.yml -d m2` once more: expect `PROBE OK` (zero failed, reconnect ≤ 2 s).
5. A real installed Mac shows "relay on", and a browser tunnels to it.
6. Make it the default: replace `kamal.yml` with the M2 shape (merge kamal.m2.yml into it, delete `Caddyfile`,
   `start.sh`, `deploy/Dockerfile`, `setup.sh`'s Postgres part) in one PR. Merge it, then re-enable the workflow as part
   of this approved step: `gh workflow enable cloud.yml`. Never re-enable it while `kamal.yml` is still the Caddy shape:
   its next run would redeploy the Caddy image over M2.
- Undo (before step 6): `kamal app stop -c private/api/deploy/kamal.yml -d m2`, then `kamal deploy -c private/api/deploy/kamal.yml`
  (the Caddy + Postgres image; Postgres still holds everything up to the freeze). Writes made on PGlite since step 4
  are lost on this path, so decide within the window.

### 5. Google's OAuth callback — **OWNER** (Google console)
Only after step 4 is live, since the callback must land on Node: in the Google Cloud console, add
`https://cloud.openhut.dev/api/v1/sign-ins/callback` as an authorized redirect URI, deploy the `identity/auth.ts` change
that sends it, check a fresh Google sign-in, then remove `/v1/auth/callback/google`. Until then `GET /v1/auth/*` stays open.
- Undo: put the old redirect URI back in the console (keep both listed during the switch, so either works).

### 6. Move the rest off the Worker (DNS / custom domains) — **OWNER**
1. Deploy `openhut-site` with the routes the Worker serves today: custom domains `openhut.dev`, `www.openhut.dev`,
   `keys.openhut.dev` (AASA), the D1 `openhut-stats` binding with `/v1/events` and `/v1/stats`, and the `MAIL` binding.
   Moving a custom domain between Workers is the DNS switch: in the dashboard, detach it from `openhut-cloud`, attach
   it to `openhut-site` (seconds of 522s at most).
2. Phone updates: none were ever published (M2 card), so `/v1/updates/*` moves to `dl` with no redirect.
3. Checks: `curl -fsSI https://openhut.dev/install.sh` (200), `curl -fsS https://keys.openhut.dev/.well-known/apple-app-site-association`,
   `curl -fsS https://openhut.dev/` serves the site, a test event lands in `openhut-stats`.
- Undo: re-attach the custom domains to `openhut-cloud` (it is still deployed).

### 7. Watch for a day
`/api/health` rows grow, nightly backup lands off the box and restores (`src/ops/restore.ts` into a fresh volume, then a
container on it shows the same `/health` rows). Way back to the cutover moment: restore `after-migration.tar.gz` into a fresh
`openhut-cloud-db` and `kamal app boot -d m2`.

### 8. Delete the old Worker — **OWNER, explicit confirmation required**
Irreversible: Durable Object data and the Worker are gone for good. Ask the owner in chat, quoting the three commands, and
wait for a yes.
1. Deploy the migration listing `Relay`, `WorkspaceV2` and `AccountV2` under `deleted_classes` (its own deploy, after nothing
   binds or exports them; see openhut-deploy.md on code 10061).
2. `npx wrangler delete openhut-cloud`. Check: `npx wrangler deployments list --name openhut-cloud` finds nothing.
3. Once copied (step 3.3) and unused: `wrangler r2 bucket delete openhut-phone-updates` and `openhut-files`.
4. Then the rename decided 2026-11-24: `private/api` becomes `private/cloud`. Stop `openhut-postgres` and archive its volume.
- Undo: none. That's why it's last and needs the explicit yes.
