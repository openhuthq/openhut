---
status: accepted
---
# Memory is one list on the server

## Decision
Owner, 2026-12-09. Each agent's memory is one short list (3,600 characters) in the server's `memory` table, changed by the agent's `save_memory` tool and by people in Setup › Memory. People and Notes are merged; no memory files live in the box.

## Context
Memory was Hermes's two files (`MEMORY.md`, `USER.md`, `§`-separated) mirrored into `agent_memory`. After the move to Pi Durable, `save_memory` was gone and the mirror synced only when someone opened the Memory panel, so agents mostly couldn't remember.

## Why
The People/Notes split only existed for Hermes's budgets, and the prompt already pasted both together. A server-only list needs no sync, works while the box sleeps, and copies out as plain bullets. Other agent products (Claude, Lindy, Devin) keep memory as small readable text the person can edit.

## Consequences
The agent can't edit memory with `terminal`, only `save_memory`. No per-line source or date yet; add a column when the chat's "Remembered" line or per-line sources are built. Git-backed memory was considered and dropped.
