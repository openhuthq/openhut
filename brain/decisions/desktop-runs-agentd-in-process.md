---
status: superseded
---
# The desktop runs agentd inside the server

Superseded by web-only (2026-11-25): the desktop app, the phone app and end-to-end encryption are removed; restore from the tag `archive/desktop-and-e2e-2026-11-25` (`web-only.md`).

## Decision
Owner, 2026-11-23. On the desktop (Mac, Windows, Linux) the runtime is one process: the server hosts agentd's command table itself instead of a second utility process reached over a socket or a named pipe. `agentd/serve.ts` holds `boot` and `serve`; the standalone `agentd.ts` wraps them in the socket server for remote servers and the runtime image, where agentd stays a separate root helper. The server's typed client (`server/platform/agentd.ts`) uses an in-process transport, a `duplexPair` the module serves, when it has `OPENHUT_SANDBOX` and no `AGENTD_SOCK`.

## Context
The app started agentd, waited for its socket, then started the server, restarted each on its own, and could show "the runtime didn't answer" when one side was up and the other wasn't. Each had its own log. On the desktop agentd needs no privilege of its own: native agents run as the user.

## Why
- No coordination between two processes: no socket wait, no boot order, one restart, one log (`server.log`).
- `commands.ts` stays the single API, with the same framing, streams and per-agent queues in both modes, so the server path and the standalone path run the same code.

## Consequences
- An agent is still a child process; a crash in an agent doesn't take the server down. A crash in the server stops its agents (on `exit` and `SIGTERM` the native sandbox kills them), and the app's restart brings them back, as an agentd restart did.
- `duplexPair` doesn't carry `close` to the other end, so the transport destroys each side when the other closes, and clients destroy on `end`.
- `pack-backend.mjs` bundles `serve.mjs`, loaded by the server with a computed `import()` so its `import.meta.url` paths stay right.
- The first run has no fence step to ask for: native has no fence.
- `npm run dev` still runs agentd standalone on a socket.
