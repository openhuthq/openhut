---
status: accepted
---
# Hut differs from other agents in exactly three ways

## Decision
Owner, 2026-12-07. Egghead, the chief of staff, is an ordinary agent except for three things:
1. It has its own square at the top of the sidebar, can't be deleted, and comes back if missing. Other agents can be pinned (was "featured") to the top of the list.
2. It alone knows the team: only it gets the team list and `ask_agent`, and it asks as the person talking to it.
3. Its core rules come with OpenHut; a team adds to them but can't remove them.
Everything else (name, model, channels, apps, memory, routines, tagging) works as for any agent.

## Context
SSRF incident, 2026-12-07: Log Watcher relayed through Egghead, which tagged an agent that couldn't hear in Discord. Gumloop's Gumball and Dust's @dust are a single front door with fixed core behaviour.

## Why
- One agent that asks on your behalf keeps every chain to one hop, checked with the person's permissions.
- Every extra difference is a second kind of agent to explain.

## Consequences
- Other agents get no team list and no advice to tag or not; tagging still works.
- A "Can ask" list for other agents is not planned.
- Gotcha (2026-12-08): Hut's team list was baked into its instructions with shared agents only (`plugins/chat/team.ts`), so an owner whose other agents were all personal got "No other agents yet" and Hut couldn't consolidate them. "Asks as the person" must hold for every Hut tool that picks agents: build the list per turn from the asker's `visibleIds`, not per agent.
- Owner, 2026-12-08: Hut gets primitives, not composite tools. To consolidate or split agents it uses list_agents (read, with routines), create_agent, update_agent, move_routine and delete_agent, each approved by the person. No merge_agents.
- Gotcha (2026-12-08, 0.6.1259): a partial list in an agent's instructions beats a tool. Hut had list_agents but kept answering from its shared-only team list until told to call the tool. Say a list in the prompt is partial and name the tool to call first (#1057).
