---
status: accepted
---
# agentd is a deep module

## Decision
Owner, 2026-11-19. agentd (root) does the machinery and the server does the meaning. Each command is defined once in `packages/runtime/src/agentd/commands.ts` (parse and run side by side; reply types come from the table), and there are 19 instead of 27:
- `apply {id, net, files, browser, running, force}` replaces create, start and apply: agentd decides to create, rebuild, start, restart, stop or do nothing and answers with the `change`. `stop` stays for stopping without files (quit, moves).
- `read`, `write`, `delete`, `stat` take a path in the agent's home and replace the ten skill, memory and upload commands plus `wa-unlink`. `home/home.ts` holds the only path grammar: `skills/<path>/SKILL.md`, `skills/<path>`, `memories/MEMORY.md|USER.md`, `home/<path>`, `home/uploads/<name>`, `platforms/whatsapp/session`. Everything else (config, `.env`, `state.db`) is refused. `skills` stays for the listing with heads.
- `wa-pair` is a line stream like `browser-live`; the WhatsApp protocol lives in the server.
- Kept apart on purpose: `health`, `ps`, `progress` and `fence` (different costs and callers), `usage` and `messages` (different `since`), and the browser's holds (agentd must keep the policy file right even if the server dies).

## Context
`agentd.ts` had grown to 662 lines with WhatsApp and browser branches spread through it, and each command was written four times (parse, handle, request type, reply type).

## Why
- Every command root accepts is something to secure and test; fewer, deeper ones mean less to check.
- The per-folder safety rules (no symlinks, existing files only, size caps) sit behind one path grammar instead of one command each.

## Consequences
- Files: `agentd.ts` (socket, queue, dispatch), `commands.ts`, `agents.ts` (lifecycle and spec), `firewall.ts`, `browser.ts`, `whatsapp.ts`, `host.ts` (env and paths), `home/` (`home.ts`, `skills.ts`, `uploads.ts`, `pack.ts`), `hermes-db.ts` (was `messages.ts`).
- The app and agentd ship as one release, so there's no old protocol to keep.
- Reconcile logs `reconcile.created|started|restarted|stopped`.
