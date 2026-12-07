---
status: accepted
---
# Every channel gets the web's reply, sent when the turn ends

## Decision
Owner, 2026-12-07 (https://claude.ai/artifact/4foi9UcoNLbLBcHDiNqnMN#stream). When a turn ends, the reply the web shows is sent to Discord (and later Slack and Telegram) through the Chat SDK adapter: text split at 2,000 characters, cards through `toCard` from `@json-render/chat`, and `MEDIA:` lines as file uploads. There is no live streaming. A progress line shows the work while the turn runs.

## Context
Answers went out through our own REST code per channel, while typing and reactions went through the adapter. The agent's prompt carried per-channel rules, so it guessed what to write for each place, and it rambled in Discord.

## Why
One output with an adapter per channel means one thing for the agent to learn and one code path to fix. Waiting for the end of the turn avoids edit rate limits, text cut mid-stream and half-built cards.

## Consequences
The prompt has no channel rules. `discord.post` and `discord-card.ts` are gone: every Discord post goes through the Chat SDK adapter (`send` in `chat/bots.ts`), and a card's buttons come back through `onAction`. Slack and Telegram move to adapters only if agents use them; otherwise their code is deleted. We keep message splitting, @Name tags with `allowed_mentions`, starting a thread on the first reply, and durable delivery with retries.
