---
status: accepted
---
# Each agent has a soul

## Decision
An agent has a `soul` field next to its instructions: who it is and how it sounds, in every chat. It goes first in the prompt (base plugin), and an empty soul means `DEFAULT_SOUL` (`common/src/agents/soul.ts`, OpenClaw-style). People edit it in Setup › General › Soul; the agent changes it itself with `update_self({ soul })`, applied at once with Undo.

## Context
The Twitter agent post-mortem (2026-12-10): replies were short and stiff because our prompt had no personality, a template rule ("No threads") beat the person's request, and pi ran with thinking off and low Codex verbosity. OpenClaw and Grok Bot sounded human mostly because of their SOUL.md.

## Why
A field, not a file: it lives on the agent record like instructions, so it syncs, shows in the app and can be undone like any self-change.

## Consequences
"Their words come first" sits in the default soul, so a template's rules are defaults the person can override. The Codex CLI ignores `OPENAI_BASE_URL`: it needs a `model_providers` entry in its config to reach `/u/codex`.
