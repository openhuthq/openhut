---
status: accepted
---
# Agents show cards with json-render, written inside their reply

## Decision
Owner, 2026-11-19. An agent adds at most one card to a reply as a ```` ```spec ```` block of JSON Patch lines (json-render's inline format), built only from the catalog in `packages/common/src/cards/card.ts`. Its short prompt (`CARD_PROMPT`, ~500 tokens) goes into every agent's `SOUL.md`.
- **Desktop:** `thread-service.ts` pipes the chat stream through `pipeJsonRender`, so the card streams in as `data-spec` parts; on save they fold into one flat part where the card started. `features/threads/card.tsx` draws it with our own components (`createRenderer`). A button sends its label as the person's reply.
- **Slack:** the `openhut-ui` Hermes plugin's `transform_llm_output` hook sends the finished reply to the gateway's `POST /cards/render`, which posts Block Kit (`integrations/slack/slack-card.ts`) in the turn's thread and returns the words. Buttons come back through `register_slack_action_handler` and `inject_message`.
- **Telegram, WhatsApp and the rest:** the card is replaced by a text version. No buttons.

## Context
Markdown alone breaks in Slack (tables) and can't offer choices. json-render (Vercel) has a typed catalog, a streaming spec format and a React renderer.

## Why
- A block in the reply, not a tool call: Hermes streams only a short preview of tool arguments, so a tool's card never reached the desktop app; reply text arrives in full.
- Our own catalog and prompt instead of `@json-render/chat`'s: its generated prompt was ~3,800 tokens on every turn and its catalog check doesn't validate each component's props, so `parseCard` does.
- Our own Block Kit converter instead of `@chat-adapter/slack`: that package pulls the Slack SDK, Socket Mode and the Chat SDK's markdown stack for one function.
- Rendering in the gateway keeps the Slack token and the converter in TypeScript; the plugin is one HTTP call.

## Consequences
- json-render's stream transform emits one frame per character; `joinText` in `thread-service.ts` merges them back.
- Slack cards appear when the reply ends (Hermes doesn't stream to chat apps), at most 50 blocks; a second table becomes a code block.
- A malformed card is dropped (or replaced by a sentence), never sent raw. If the gateway is down, the plugin strips the block.
- Hermes loads non-provider plugins only when listed in `plugins.enabled`; `hermes-files.ts` writes the one `plugins:` section (providers pass `pluginSettings` instead of their own YAML).
- Look (owner, 2026-11-19): the plain components (black bars, black primary button) on the sidebar's light gray (`bg-sidebar`), so the card stands off the white chat. A restyle tinted with the agent's face color was tried and dropped (#224, #225).
