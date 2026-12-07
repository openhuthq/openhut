---
status: accepted
---
# Waking lives on the agent, not on a page

## Decision
No full-page "setting up" or "waking" screen in OpenHut Cloud. While the org's computer boots, whether for the first time after onboarding or after an idle pause, the app shell renders at once and the agent itself shows that it's waking up (face, sidebar row, chat, composer). A message sent while it's asleep waits and is answered once the agent is up. Optimistic: onboarding creates the workspace and its first agent (Egghead) at once, then wakes the computer. The agent exists instantly; only its computer takes time.

## Context
Owner, 2026-12-07, after watching a new test org sit on a blocking screen.

## Why
Every idle wake is the same wait as the first boot. Putting it on the agent makes it one state everywhere, and people can look around while it boots.

## Consequences
The data the shell needs must come without the computer, or be shown as waking. The Cloud updating/booting screen gets replaced by the agent's waking state.

Today (2026-12-07): the proxy holds a request 20 s while waking, then answers 503 "Starting your computer.", so a chat send to an asleep org is lost, and the live socket never wakes the computer (`proxy.ts`, only waits if already `waking`). Egghead is seeded inside the computer, so a new org has no agent rows until first boot.
