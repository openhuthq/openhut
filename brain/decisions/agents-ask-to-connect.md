---
status: accepted
---
# Agents ask to connect; the link carries the ask

## Decision
Owner, 2026-11-23: you give an agent an outcome and it works out what it needs. When it needs an app it can't reach, it calls the gateway tool `ask_to_connect({ app, why, url?, name?, auth? })` and puts the card it gets back in its reply. The card's button is `https://openhut.dev/open#/connections/new/<kind>?for=<agent>&…`, which opens the app's existing connect sheet with "<Agent> asked for this", the URL and name filled in, and for an MCP server the sign-in mode (`header`, `sign_in` for Cloudflare's OAuth servers, `public`). After you connect, the "Who can use" sheet has the asking agent ticked; Done grants it, goes back to its chat and sends "Connected <name>." once the agent answers again. Channels (Slack, Telegram, WhatsApp, later Discord) are never asked for: you set them up in the panel. Hermes's own `connections` toolset is off (`manage_connections` called Nous Research's gateway and always failed).

## Context
A live run (Juniper on hermes-agents, the postgres-eu outcome) answered with a to-do list in prose, asked for a webhook and a GitHub token OpenHut doesn't use, and hit `manage_connections`. Design and mocked run: the "Agents Ask to Connect" artifact.

## Why
- No table of asks or approval queue: the link is the ask, filling in the sheet is the approval, and every check (can you edit this agent, is the key good) already runs on create-connection and create-grant. A tampered link only opens a sheet you still fill in.
- `askPath`/`askedPath` in `common/asks/ask.ts` build and read the link. A link opens only a `/connections/new/<kind>?…` path: `askedPath` (cards) also checks the kind is known; `open-link.mjs` (`openhut://open#…`) and `open.html` repeat only the shape check, and the sheet ignores an unknown kind.
- The tool returns a finished card (`askCard`) instead of prompting the model to build one: fewer prompt tokens, and the button URL is always right. Cards gained an optional `brand` so the ask shows the app's real logo.
- The ask survives a sign-in round trip in `sessionStorage` (`features/connections/asked.ts`), so OAuth apps (GitHub, Cloudflare) come back to the same agent.

## Consequences
- Creating a grant reapplies the agent, which restarts Hermes for about 5 s (SOUL.md lists connected apps). The chat holds "Connected …" until the agent's health is `answering`. A server-side wait before every chat was tried and dropped: thread tests' fake agents never answer the probe, so each chat waited 30 s.
- Carrying on by itself happens only in the app's chat; in Slack or Discord the person replies "done".
- The test model answers `ask: {json}` by calling `ask_to_connect`, `call: {"tool", "args"}` by calling any tool, and replies with a card a tool handed it, so the flow runs end to end in dev with `OPENHUT_MODEL=test`.
- Verified 2026-11-23 in dev (real Hermes, native): ask → card with Cloudflare's logo → Custom MCP sheet filled in (`docs.mcp.cloudflare.com`, Public) → Connect → Juniper ticked → Done → "Connected Cloudflare." → `list_tools` shows its two tools → `mcp_search_cloudflare_documentation` allowed in the audit log.
