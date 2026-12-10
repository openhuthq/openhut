---
status: accepted
---
# Coding agents run detached and stream into a card, not tmux

## Decision
An agent hands work to Claude Code or Codex with `claude_code_run` / `codex_run` (the repo, a title and a brief). The run starts detached in the box (`claude -p --output-format stream-json`, `codex exec --json`) and writes its JSONL to `~/.openhut/coder/<run>.jsonl`. The server reads that log every 3 s, parses it (`common/src/threads/coder.ts`) into a plan, steps, files and an answer, and streams it into the chat as a `data-coder` part, drawn as a card. A follow-up passes `resume` with the earlier run id. `*_wait` keeps following a run past the tool's 20 minutes.

## Context
Owner, 2026-12-10: coding agents should be first-class teammates in the chat, not a terminal. The old guide told the agent to drive them in tmux and read `capture-pane`, so people saw "Ran a command" for minutes.

## Why
Both CLIs already emit structured events, so no ACP bridge is needed, and Boat's missing stdin doesn't matter: we only read a file. A detached run outlives Boat's 10-minute command cap and a server restart.

## Consequences
No one can type into a running coder; the agent relays. ACP comes back only for a coder that speaks nothing else. Codex reports which files changed but not line counts.
