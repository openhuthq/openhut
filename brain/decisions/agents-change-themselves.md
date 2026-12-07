---
status: accepted
---
# Agents change themselves, with the owner's approval

## Decision
Owner, 2026-11-23. No local MCP: Settings › MCP, the app's bridge (`bin/openhut-mcp`, `mcp.sock`, fan-out) and the runtime's control MCP on `/mcp` are gone. You manage an agent in the app, or by asking the agent. Its gateway has `get_self` and five tools that ask for a change: `update_self` (name, instructions), `add_channel` (WhatsApp, Telegram), `update_channel`, `remove_channel` and `request_connection` (an existing connection). Model, code execution, browser and face stay app-only.

## Context
"We don't like the local MCPs on this experience." The owner wanted the agent to configure itself from the chat, with each change approved like a tool call whose result the person decides.

## Why
- An agent works for whoever writes in its chat, so nothing applies until the owner approves it in OpenHut.
- The call returns at once and the request is a `change_request` row, so nothing waits or polls and it survives refreshes and restarts.
- Hermes keeps the conversation itself and has no API for editing a stored message. Rewriting the "waiting" tool result through the `pre_api_request` hook would mean mutating shared dicts behind an observer-only hook on every call, so the decision comes back as the agent's next turn instead.

## Consequences
- `agents/change-request-service.ts` validates, stores, applies on approval (as the approver) and delivers the decision. An app thread gets the turn through `threadService.runRoutine`. Slack, WhatsApp and Telegram get it through the plugin's existing `/routines/due` feed (ids `chg_…`, picked like a run).
- The openhut-ui plugin stamps the chat's origin on these tools, as it does for `schedule_routine`.
- The chat stream adds a `data-changes` part for requests raised in that turn. The app draws it as a card with Approve, Edit (name and instructions) and Don't approve. Pending requests from other chats show at the end of the agent's chat.
- A change that restarts the agent (instructions, channels, grants) holds `agentService.reapply` until the agent has made no gateway call for 10 s, so it doesn't cut off its own reply (`gateway/activity.ts`).
- Slack can't be added from the chat (it needs a Slack app). No badge or notification for a pending request yet.
