---
status: accepted
---
# OpenHut v1 scope

## Decision

- Name: OpenHut, at openhut.dev; code at github.com/openhuthq/openhut. Sidebar: Agents and Connections, with People and Admin at the bottom; no Settings page.
- Design: Skyfleet's layout and components (one navy primary, creature avatars) in Capy's light theme: light grey ground, near-white panel, white cards, one text colour, Inter 14px, 6–8px corners, chip tabs. Connections is a marketplace like Capy's Explore page. Clay, Mercury and Cursor were tried and dropped. The isolation plan page alone uses Cursor's design in white only. Code style stays Skyfleet's.
- Connections is a catalog like Skyfleet's integrations page, with real brand icons and no "Who has access" matrix.
- One gVisor container per agent. Shell and file tools stay on for every agent.
- Model: Claude subscription only, through Hermes's official `claude-subscription-directsdk` plugin. The customer buys a dedicated Claude seat for the agents and pastes one `claude setup-token` in Admin. Each agent picks Opus, Sonnet or Haiku.
- Channels: a native Hermes Slack app per agent, a QR-linked WhatsApp number per agent, and (owner, 2026-11-13) a native Hermes Telegram bot per agent, with no relay of ours. A channel can be open to anyone. Email (AgentMail) was dropped from v1 on 2026-11-12, so agents get no mail ports either: outbound is DNS and HTTPS only.
- Sign-up (superseded 2026-11-17 by `auth-is-local-socket-or-tailscale.md`, then 2026-11-23 by `sign-in-first.md`: everyone signs in to OpenHut Cloud with Google on first launch): the installer prints a one-time link (`/setup?code=…`); whoever opens it first becomes the owner with just an email and password (email since 2026-11-13, owner's call; it is only the sign-in name, nothing is mailed or verified). Then sign-up closes, and people join only by invite link (one use, 7 days, member or admin), made in People or by the `create_invite` tool. No open registration, no email.
- Accounts (owner, 2026-11-23, `sign-in-first.md`): sign-in to OpenHut Cloud is mandatory from first launch. Always synced, always a team, end-to-end encrypted; connections are account-wide. The cloud code stays private, and its API is `cloud.openhut.dev/api`.
- Approvals go to the agent's owner. Agents with an open channel use Hermes `smart` approvals.
- Activity is a tool-call log only. Schedules and agent-to-agent handoff are later.
- Cut on 2026-11-13: the `openhut` CLI, the AWS template, the release console (and Admin's update check) and agent recipes.
- Back the same day (owner): Admin shows the running and the latest build and has an **Update now** button. Never automatic; a person clicks it. How it works: `brain/openhut-gotchas.md`.

## Context

Decided in a scoping session on 2026-11-12. Plans: claude.ai artifacts "OpenHut blueprint" and "Hermes Agent Isolation".

## Why

- A Slack bot per agent keeps Hermes's native Slack features and isolation. A shared bot needs one Hermes process (no isolation) or our own relay against Hermes's experimental contract.
- (Dropped) AgentMail would have given each agent an address over IMAP/SMTP; it can come back as a later channel.
- The subscription avoids per-token billing for the first customers.
- OpenHut is one curl command on one server, managed from the dashboard and the control MCP. A second client, a cloud template, an update registry and agent templates were more to maintain than they were worth.

## Consequences

- Anthropic's terms risk: plan limits "assume ordinary, individual usage", and "developers may not collect, store, or intermediate Claude.ai credentials". The plugin is experimental. Check with Anthropic before selling. Owner, 2026-11-18: considered done; it no longer blocks the launch (adoption checklist, https://claude.ai/artifact/YSEzAm75mFh1NJqKqKggV8).
- All agents share one 5-hour plan window. Hermes waits out a limit for up to 600 s per retry; `api_max_retries` is raised.
- On an open channel a stranger can approve their own command, because Hermes always lets the requester approve.
