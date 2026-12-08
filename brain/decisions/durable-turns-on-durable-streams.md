---
status: accepted
---
# Live turns are one stored log, read through Durable Streams

## Decision
Every live reply goes into one log: the existing `turn_chunk` table in PGlite, where `seq` is the offset. The chat, sidebar, other tabs, phone and recovery all read that log through the Durable Streams HTTP protocol (served from our own server, their client in the app). No new database or service: we don't run their server and add no Postgres or Redis. `turn` and `turn_chunk` stay.

## Context
Owner, 2026-12-08, after turns vanished on refresh or tab switch, status sat on "Thinking", and server restarts lost work. Design: https://claude.ai/artifact/Px5B8Vw5UieY6TVLBCvcBJ

## Why
Today the chat reads a memory buffer, the sidebar reads presence and the table is only for `recover()`, so screens disagree and memory is gone after a restart or 60 s. One stored log with offsets lets any reader resume where it was and makes status a stored fact, not a guess.

## Consequences
Delete the in-memory chunk log in `threads/turns.ts`, `relay()`/`recover()` guesswork, transient `data-status` chunks, agent state in presence, the app's 60 s stall timer, `rows.ts` pending guesses and the three-way status in `messages.tsx`. Resuming a harness run after a restart is separate: Hermes through its Runs API (see hermes.md), Claude Code later.
