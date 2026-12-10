---
status: accepted
---
# Claude Code and Codex are plugins the agent asks to turn on

## Decision
`claude-code` and `codex` are two core plugins, each with its own `openhut-<name>` skill. Both are off by default (`agent.coders`, empty). An agent that needs one asks with `use_claude_code` / `use_codex`, and the owner approves. The order of `coders` is the preference (first = preferred for code). In the box, the CLI signs in with the agent's own token as its API key, and the gateway's `/u/anthropic` or `/u/codex` swaps it for the seat or ChatGPT sign-in.

## Context
Owner, 2026-12-09: the agent orchestrates a coding agent on its own computer (since 2026-12-10 as a detached run drawn as a card, `coding-agents-stream-to-a-card.md`; tmux before that). Settings › General got a Capabilities block. The Run code toggle went away, since code always runs.

## Why
The agent token adds no new secret to the box (it already holds `OPENHUT_AGENT_TOKEN`) and Revoke token kills it. A fixed placeholder token only works self-hosted, where each agent has its own subnet; Boat boxes reach the gateway over the internet.

## Consequences
The CLIs install on first use into `~/.local`, not into the image. On Cloud a leaked token works until it is revoked. Next: tie the token to its agent's subnet when self-hosted, and give Cloud short-lived tokens. The new `agent.coders` column must be added by hand on each server at release.
