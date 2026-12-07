---
status: superseded
---
# Teammates use the desktop app

Superseded by web-only (2026-11-25): the desktop app, the phone app and end-to-end encryption are removed; restore from the tag `archive/desktop-and-e2e-2026-11-25` (`web-only.md`).

Superseded by sign-in-first (2026-11-23): the cloud now holds agents, chats and keys, sealed so it can't read them. Teammates still use the desktop app.

## Decision
Owner, 2026-11-20: teammates install the OpenHut app and join the team's computer (a VM the owner runs), not a Slack "Builder" agent. They see and build the agents on that computer; each Mac keeps its own personal agents. Proposed roles: owner (only signer of the member list) and builder. Brief: https://claude.ai/artifact/CXCvbEz5kgQpufDpJiAntJ.

Owner, 2026-11-20, later the same day: a cloud **team directory** (the guest list) and admin-signed access (the door key). Mocks: https://claude.ai/artifact/P3rFWvY6qNCZuk1p1yADQf.
- The cloud holds team, members (name, Google email, role), invites (no secret), the team's computers and a copy of the signed list. Never agents, chats, keys or activity.
- Sign in with Google only. No email system: an admin copies an invite link `openhut.dev/join#<secret>` and pastes it (MEGA-style: the fragment never reaches the server).
- The secret proves the invite to the team computer; any admin's app (Mac or phone) then signs the new list automatically. Roles: Admin and Member.
- Each computer checks the signed list itself, so an admin's closed laptop blocks only new joins and newly shared computers.
- Anyone can add a computer as "Only you"; sharing it with the team needs an admin's signature.

Owner, 2026-11-20, v1: **encrypted OpenHut Cloud** ("we can't read your data"); a customer-run relay only when a deal needs "not a sub-processor". The team record (members, computers) is encrypted with a team key only members' devices hold; invites are admin-signed tickets plus the team key, locked with the link's secret, so joining needs no admin online. Journeys and data map: https://claude.ai/artifact/TkGHQqqA2c5896u7Viohg7. Proposed there, not yet confirmed: no sign-in at all (the device key is the login), replacing Google sign-in.

Owner, 2026-11-20, final for v1: **the Obsidian model**. Accounts stay (Google or email sign-in), because the cloud must know who is on which team and track usage; it isn't anonymous. The account opens nothing: team data is end-to-end encrypted with the team key, which arrives in the invite link or from the member's other device (six digits), never from signing in. No billing and no web app for now: free and unlimited, with usage (members, team computers, agents) counted in the cloud and shown in Settings → Team. Screens, rendered from the real app: https://claude.ai/artifact/GV4yX6R2G7YhxeHidAuAxL.

## Context
Rolling OpenHut out at Activepieces needed multiplayer: today every caller is the owner (`team/identity.ts`).

## Why
A Builder agent over the control MCP was called a poor man's version. The `person` table, roles, `owner_id` and sharing code still exist; only identity and the owner rewrite in `migrate()` collapse them.

## Consequences
- The signed list carries people (name, role, devices); the owner stays its only signer.
- A builder who can edit an agent can use its connections (connections are per bot).
- Needs a People screen and the dashboard's "Move to…" menu.
