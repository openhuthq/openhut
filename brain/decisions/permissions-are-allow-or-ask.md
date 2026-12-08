---
status: accepted
---
# Permissions are Always allow or Ask first

## Decision
An agent's app actions have two settings: **Always allow** and **Ask first**. There is no **Never**. Deletes, destructive and high-risk actions default to Ask first.

## Context
The owner removed Never on 2026-12-08. A blocked action only stopped the agent, and the person then had to change the setting and ask again.

## Why
With Ask first, the person can approve or decline on the spot, so Never added a third state and a dead end.

## Consequences
`tool_rule.state` can still hold `deny` from before. `ruleOf` in `permissions.ts` reads it as `ask`, and agent input that sends `deny` is saved as `ask`. Blocked calls already in chat history keep their "was set to Never" text.
