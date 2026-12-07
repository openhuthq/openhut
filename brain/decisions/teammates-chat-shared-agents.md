---
status: accepted
---
# Teammates chat with shared agents; only the owner changes them

## Decision
2026-11-24, onboarding round 2 (coordinator default for the owner; PR #413). Only an agent's owner, or the team's owner, changes an agent: its name, instructions, face, running state, memory, skills and routines. Teammates chat with a shared agent and read its chat. Controls (model, Run code, browser, where it runs, sharing) were already owner-only and owner-signed.

## Why
A teammate who could rename, stop or reconfigure someone else's agent surprised both sides, and the panel asked whether a member could turn on Run code on the owner's agent. One rule ("the owner changes it, the team chats with it") is easy to say on screen.

## Consequences
- `mayEdit` in `agent-service.ts` is the agent's owner, or a member whose role in that team is `owner`. It checks the caller's role, not this runtime's account.
- The app gates on `canEdit`/`canManage`. A teammate sees "Shared by Sam. You can chat with it, and only they can change it." The share dialog says "Only you can change it."
- The rule is enforced by the teammate's own runtime (UI and API). Record-level enforcement for non-control fields would need owner-signed agent records, as controls have.
