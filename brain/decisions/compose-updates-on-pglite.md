---
status: accepted
---
# Updates are `docker compose up --wait` on PGlite

## Decision
Owner, 2026-12-09. OpenHut stays on PGlite (no SQLite, no second database). A server is one Compose project (`install/compose.yml`); install and every update run `install/up.sh` from the new image: the running app saves its database (`openhut backup`), `docker compose up --wait` swaps the app, and a failed health check brings back the previous image and that copy. Each boot adds any column a table lacks, so releases need no manual schema check.

## Context
Updates copied all of `/data/app` with the app stopped, kept three kinds of backup, and swapped containers by hand in three scripts. Each release compared tables by hand after a missed `chat_thread.archived_at` broke a server. The plan and review: https://claude.ai/artifact/7JsEa8DhSTSQQmab9QcRTR

## Why
- PGlite has one writer, and agents run inside the app container, so true zero downtime needs Postgres and agents outside it; a short restart held by the proxy is the target (measured locally: about 5 s held, 0 failed requests, against 9 s before on a tiny database; the old copy grew with the data).
- Compose already does pull, recreate and wait for health; Kamal, Coolify, Home Assistant and Immich all accept a short restart.
- The column check is root-caused: `migrate()` builds every table in a scratch `wanted` schema, and adds what an existing table lacks. Plugins load before the scratch pass so their start-up queries never land there.

## Consequences
- A server installed before this moves under Compose on its next update (the data is copied once, the old way); `LEGACY` in up.sh can go once every server has moved.
- `cloud-updater.sh` saves with `openhut backup` too, but runs from its own container's image: the change reaches the plane when that container is recreated.
- A new serial column on an existing table still needs its own statement (migrate refuses it). Renames and drops are by hand, as before.
