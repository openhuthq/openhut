---
status: accepted
---
# Coding agents run detached and stream into a card, not tmux

## Decision
An agent hands work to Claude Code or Codex with one tool, `delegate({ cwd, args, id?, stop? })` (`plugins/delegate`, 2026-12-11; it replaced `claude_code_run`, `codex_run` and their `_status` tools): `args` is the command as the agent would type it, and each CLI's plugin (`addCli`) adds the flags the card needs (JSON output, the permission flag, `--session-id` up front for Claude so the run id is the session id). The tool returns at once. The run starts detached in the box (`claude -p --output-format stream-json`, `codex exec --json`), writing its JSONL to `~/.openhut/coder/<run>.jsonl` and its pid next to it, and gets a `coder_run` row. The card is its own chat message (`threadService.card`, a `notice` with one `data-coder` part), updated in place. A server loop (`coderRuns`, every 3 s, every org) follows each working run with no time limit: it reads the log from `read_to` with a small node reader in the box, parses the new lines onto the saved state (`runOf({ from })`), and rewrites the card when something changed or a minute passed. When the run ends, the agent gets a silent wake in that thread with the result (`coder:<run>`). `delegate` with `id` and no args reads a run's row; with `id` and args it carries on in that session on a fresh log, moving the card to the bottom of the chat; with `stop` it kills the process group (started under `setsid`) and pauses the card. A run that dies without a result is resumed once by itself (append to the log, `CLAUDE_CODE_RESUME_INTERRUPTED_TURN=1`), then pauses with a Resume button (`POST /api/delegate/:id/resume`). The finish wake goes out before the row is marked done, so a crash between the two repeats the wake (deduped by `ref`) instead of losing it. A page published with `publish_artifact({ run })` shows on the run's card (`made`), not under the reply.

Why not stop the CLI when the stream breaks: it loses the step in flight every time (Boat cuts a command at 10 minutes), the box doesn't stop the process anyway, and it would hold the agent's turn. The `terminal` tool refuses `claude -p` / `codex exec` (`BY_HAND` in `loop/library.ts`).

## Context
Owner, 2026-12-10: coding agents should be first-class teammates in the chat, not a terminal. The old guide told the agent to drive them in tmux and read `capture-pane`, so people saw "Ran a command" for minutes.

Owner, 2026-12-10, after Founding Engineer polled tmux for 40 minutes with no card: "make it streamable and bulletproof, not 20 minutes or 3 minutes". So no tool call waits on a run, and a run survives the turn, a server restart and a box restart.

## Why
Both CLIs already emit structured events, so no ACP bridge is needed, and Boat's missing stdin doesn't matter: we only read a file. A detached run outlives Boat's 10-minute command cap and a server restart.

## Consequences
- The state lives in `coder_run` (offset, parsed state, restarts), so a server restart picks up where it read. A run whose process is gone without a result is resumed in its session up to 3 times; a box that answers nothing for 30 minutes ends it as failed.
- agentd keeps only the last 60 KB of a command's output, so the reader returns whole lines up to 50 KB per read and skips tool results (`"type":"user"`) and any line over 50 KB. Before this the card read the whole log each time and lost its start (the plan) on long runs. A Write bigger than 50 KB is missing from the card's file list.
- Runs are followed one after another per round; follow them in parallel if teams start many at once.
- An agent's own skills that say "run Claude Code in tmux" now hit the terminal's refusal and get told to use the tool.

No one can type into a running coder; the agent relays. ACP comes back only for a coder that speaks nothing else. Codex reports which files changed but not line counts.

Owner, 2026-12-10: the card is the headline of the reply, not a tool row: full width, a progress bar from the coder's plan, the plan open while it works, and a panel with the current step and its last three. Codex chips show file names only (no line counts). The demo team (`packages/scenario/src/acme.ts`) has a working Claude Code run and a finished Codex run for screenshots.
