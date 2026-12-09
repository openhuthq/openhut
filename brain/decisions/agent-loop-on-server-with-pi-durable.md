---
status: accepted
---
# The agent loop runs on the server with Pi Durable; the box only runs tools

## Decision
Owner, 2026-12-09. The main agent's loop moves out of the box onto the server, inside one deep module `packages/runtime/src/loop/` that exports only `send`, `stop` and `resume`. The library is Pi Durable (`@earendil-works/pi-durable`), imported only by `loop/library.ts`, stored in SQLite on the server's `/data`. The box runs bash, files, browser, and Claude Code / Codex as detached workers (`claude -p`, `codex exec`). Hermes, the ACP bridge and the Claude Code / Codex harnesses go away once agents have moved. Not built yet: first measure, then a 3-day local spike; deepagents only if Pi fails the bar.

## Context
Content Maintainer failed about 8 of 29 turns: every box sleep, cold wake, host move or relaunch cut the turn (the "agent answered 502"). Patching each case was duct tape. Capy, Cursor, Devin, Tasklet and Anthropic Managed Agents all keep the loop off the machine.

## Why
- Pi Durable saves every model turn and tool call before showing it, and has compaction and subagents built in: we write none of that.
- Pi is the loop behind OpenClaw, the same shape as us; about 2M weekly downloads for pi-durable, 126k stars for Pi.
- deepagents needs 8 LangChain packages and its own message types; the Vercel AI SDK leaves compaction and durability to us.
- Its README still says "Experimental. The API changes without notice", so it sits behind the deep module: a break touches one file.
- Bring-your-own subscription keeps working through the official CLIs as workers, whatever the library.

## Consequences
SOUL.md becomes the system prompt built per turn; `update_self` applies from the next step with no restart. Plugins keep `tools`, `agent()`, `on` and asks; `native.hermes` goes. About 4,360 lines deleted for about 500 added. Pin Pi versions and upgrade on purpose. Full study: reports/content-maintainer-reliability.html.
