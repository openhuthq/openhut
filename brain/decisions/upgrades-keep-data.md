---
status: accepted
---
# Upgrades keep the data

## Decision
A new version never drops a team's database. Every boot on a new build first saves a gzip dump of PGlite to `/data/app/backups/pglite-<previous build>.tar.gz` (the last 2 kept). A schema change ships as a migration in `platform/upgrade.ts` or as `create`/`alter ... if not exists` in `migrate()`, never as a wipe.

## Context
0.6.1176 dropped every table when it found the old `install_setting` table, which would have wiped agents.activepieces.dev on update (owner, 2026-12-07: "make it safe").

## Why
Self-hosted teams update from Settings › Updates without a person watching. A failed upgrade has to leave the old data as it was, so the updater's rollback to the previous container works.

## Consequences
The pre-0.6.1176 upgrade moves the old schema to `legacy`, builds the new tables, copies rows over in one transaction and drops `legacy` only after it commits; on any error it puts the old schema back and the boot fails. Chat history (messages, turns) is not carried over (owner: not needed). Every boot sets each serial sequence past its column's max, so copied ids never collide with new rows (a missed one broke tool-call logging on agents.activepieces.dev). `test/server/platform/upgrade.test.ts` runs it on a real 0.6.1160 database.
