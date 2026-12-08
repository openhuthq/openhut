---
status: accepted
---
# Discord mentions ping only linked people

## Decision
Owner, 2026-12-08. When an agent writes *@Name* in Discord, it becomes a real ping only if Name matches a teammate whose Discord account is linked to OpenHut (`chat_identity`): their full name, first name or email name. A name two linked people share pings nobody. Anyone else stays plain text. There is no fallback to searching the server's members. Roles and agent bots still match by exact name.

## Context
`tagsIn` used to search every member of the Discord server for an exact nickname, display name or username. Agents know people by GitHub login or first name. On the Activepieces community server that either pinged nobody ("othmanemad", "Ziyad") or could ping a stranger who shared the name.

## Why
A wrong ping is worse than no ping. A linked account is the one fact we know is true about who someone is.

## Consequences
People need to link their Discord once (today through the link the bot sends when they press a card button) before agents can ping them. Mentions inside a card still don't ping. That is a separate fix.
