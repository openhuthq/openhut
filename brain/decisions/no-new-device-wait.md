---
status: superseded
---
# A new device acts right away

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): the signed member list is deleted.

## Decision
`YOUNG_MS` in `packages/common/src/cloud/member-list.ts` is 0 (owner, 2026-11-22). A Mac that just joined can delete the account, delete a workspace, remove devices and make a new kit at once. The checks (`youngUntil`, `newUntil`, the room's delete check) stay in the code and pass.

## Context
The 3-day wait blocked the owner from deleting a cloud account on a Mac they had just unlocked with their own kit, with no way around it but waiting.

## Why
The wait only slowed someone who already had your Google sign-in and your recovery kit. Testing and real use hit it far more often than an attacker would.

## Consequences
Someone with your Google sign-in and your kit can remove your devices or delete the account straight away. To bring the wait back, set `YOUNG_MS` to `3 * 24 * 60 * 60_000`, restore the tests that checked it, and deploy the cloud (it imports the same constant).
