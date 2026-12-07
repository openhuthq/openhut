---
status: accepted
---
# The app is live through emit()

## Decision
Owner, 2026-11-20. A runtime pushes "this changed" over one WebSocket, `GET /api/events`, and the app refetches what's on screen. The push is a third listener on the runtime's `emit()` (`platform/live-service.ts`), next to the log and telemetry, so anything a service already emits is live. An event carries only `{ type, data: { object, id } }`. The app (`renderer/src/lib/live.ts`) maps `object` to TanStack Query keys and invalidates them. On every reconnect it invalidates them all instead of replaying.

## Context
The open chat never showed messages sent from the phone, agent status lagged, and the update notice took up to 6 hours. The app had a 5 s poll that re-read agents, connections and providers on every computer. Through the relay that is about 518k frames a day for one remote computer, past the relay's 200k daily budget (the relay then closes every socket until midnight UTC).

## Why
- One pattern for every screen: a feature is live as soon as its service emits.
- Invalidation over patching the cache (TkDodo's pattern): no ordering bugs, and only mounted queries refetch.
- WebSocket over server-sent events: the tunnel can't cancel a request, but a socket has a close frame, and the browser live view already proved the socket path on Mac and phone.
- No sync engine (Zero, Electric, PowerSync): they need Postgres logical replication, which PGlite lacks.

## Consequences
- Liveness is our own, because ws pings never cross the tunnel (relay-service's in-process client answers them). The runtime sends `hello` on open and `beat` every 60 s, and the app echoes each beat. The runtime terminates a socket that missed an echo. The app reconnects when it has heard nothing for 150 s, with full-jitter backoff (30 s cap after a hello, 5 min for a computer that never said hello, such as an old runtime). It gives up on 4401, 4403 and 4404.
- Events are coalesced in the app for 250 ms, so a burst refetches each key once.
- `agent.health_changed` comes from a 5 s watch that runs only while an app is following, and fires only when status or health actually changes.
- The client's poll is now 60 s. It still carries `account.sync` and `access.sync` and keeps the relay's 10-minute idle sweep away.
- The open chat takes its thread query's messages whenever it isn't streaming, because `useChat` reads `messages` only once.
- The updater checks at launch, then quietly every 30 minutes and on window focus, at most once per 30 minutes.
- Not pushed yet: WhatsApp, Slack and Telegram messages (no screen shows them), and the main process's own 5 s thread poll for notifications.
