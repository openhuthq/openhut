---
status: accepted
---
# Channel setup sheets show one step at a time, with no IDs to type

## Decision
Owner, 2026-11-23, from the channel setup review (https://claude.ai/artifact/KgH8dZaZnhS9qTBsTxzWVC). Each agent keeps its own bot.
- **Telegram:** paste the BotFather token (the channel is `linking`), then tap Start on `t.me/<bot>?start=<code>` (QR or link). The first tap owns the bot. Anyone else joins with a one-time invite link. No user IDs.
- **Discord:** paste the token (Public Bot must be off, Message Content on, or it's refused). OpenHut builds the invite link (`client_id` from the token, permissions `309237713920`), waits for the bot to join, then lists the servers' text channels to tick. It greets each new channel.
- **Slack:** create the app from the manifest, paste the app and bot tokens into one box (sorted by `xapp-`/`xoxb-`), then pick channels; shared channels get a warning. No configuration token: the face is an optional drag onto App icon.

## Why
The old sheets showed every field at once and asked for numeric IDs, permission names and a powerful Slack configuration token. Tapping Start proves who the owner is better than a typed ID, which a typo could hand to a stranger.

## Consequences
- Telegram codes live in `telegram_code`: 128-bit, single use, claim 10 minutes, invite 24 hours. The claim code is sealed so the same QR survives a restart, invite codes are stored hashed, and claims resume on boot. While a channel is `linking` the runtime polls `getUpdates` itself and Hermes doesn't get the channel, so the two never poll one token at once.
- Invites reach the gateway (`POST /telegram/joins`) through the openhut-ui plugin's `pre_gateway_dispatch` hook, which runs before Hermes' allow-list.
- Gotcha: a gateway long poll (Hermes' Telegram `getUpdates` through the broker) must not count as activity, or "restart once the agent is quiet" waits its full 10 minutes. `gateway-server.ts` skips it.
- Approval decisions for app chats are marked told only after the agent hears them, retried every 30 s for 10 minutes, and resent on boot.
- Slack is brokered (owner, 2026-11-23): Hermes gets `xoxb-oh-<agent token>` and `xapp-oh-<agent token>`, the openhut-ui plugin points slack_sdk's `base_url` at `<gateway>/u/slack/api/` and replaces the Slack adapter's file download with one through `<gateway>/u/slackfiles` (files.slack.com only), and the gateway knows the agent from the stand-in and swaps in the real bot or app token. Socket Mode's websocket still goes straight to Slack with its short-lived ticket. Enterprise Grid file hosts aren't covered.
- Discord isn't brokered yet (owner: later): its live connection sends the token in the websocket IDENTIFY, which the gateway would have to proxy and rewrite.
