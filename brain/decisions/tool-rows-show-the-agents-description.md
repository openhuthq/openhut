---
status: accepted
---
# Tool rows show the agent's own description

## Decision
Owner, 2026-12-08: each tool row in a chat shows the one-line description the agent wrote for that call ("Run the runtime tests") instead of a fixed label ("Ran a command"). The description is required where OpenHut owns the schema (`call_tool`, every ask: 3–120 chars, starts with a verb). Tools without one keep the fixed label from `BUILT_IN` / `labelOf` in `threads/work.ts`. Shipped in openhut#1012.

## Context
Rows read as a wall of "Ran a command" / "Used GitHub". `call_tool` already made agents write a `description`, but it only reached the `tool_call.reason` column, never the row.

## Why
- The text already existed, so no new prompt cost and no extra model call to summarise calls.
- One place decides the row: `said()` in `work.ts`, used by live chips (from `progress.description`) and recorded app calls (from `AppCall.reason`).

## Consequences
- Claude Code's `Bash`/`Task` `description` is optional in its own schema, so `CLAUDE.md` tells Claude Code agents to always set it; nothing enforces it.
- Hermes's `hermes.tool.progress` payload is upstream and carries no description, so Hermes built-ins (`terminal`, `patch`…) keep fixed labels. App calls made by Hermes agents still get the description through the call journal.
