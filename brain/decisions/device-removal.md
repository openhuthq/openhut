---
status: superseded
---
# Removing a device: off every list, keys rotate, the cloud and the device both notice

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): device keys, key lists and key rotation are deleted.

## Decision
2026-11-24 (owner, via the coordinator, after onboarding round 6). When a device is removed:
- **Not mine** takes its key off your home list and off every team it's listed on under you. Each change is signed by a computer you still have, and each step catches up and retries on a 409, so a team that moved at the same moment can't keep the device (openhut #438).
- **Your home keys** change only with **Reset encryption**: a new account key, workspace key and recovery kit, with the old kit key dropped. The kit-join notice goes straight to it (#437).
- **A teammate's device leaving your team** (they removed it, or they left) makes the team **owner's** runtime rotate that team's key with no prompt, the next time it sees the list change. If the owner is offline, it happens on reconnect. Removals of your own devices don't trigger it, since Reset covers those (#440).
- **The cloud** refuses account-level requests from a device that isn't on the account's home list, unless it signed in within the last 10 minutes (a new Mac restoring, a server joining). That covers join codes, every key-box route and account deletion. Access tokens live an hour and aren't revoked, so this check is what closes that hour (`listedOrFresh` in `api/src/identity/user.ts`).
- **The removed device itself** treats a 403 on its home list as removed. It reads the list once more, then locks and shows "This computer was removed." It checks on the member-list notice and on every reconnect (#439).

## Context
Round 6 found a kit-joined Mac removed with Not mine. A review asked: does it leave every list, do keys rotate, does a teammate's team drop it, and can it still act during its token's last hour? It turned out that a Not mine racing a team change left the device on the teammate's team. The token still made join codes after removal. The removed app kept saying "on".

## Why
- The member list is the trust root, so a removed key must leave every list, not just home.
- The cloud refusing a device doesn't help if that device already holds the key and the ciphertext reaches it some other way, so the team key has to change. Only the owner can change it, so the owner's runtime does it without asking.
- Resetting home keys automatically would mean a new recovery kit every time, so home stays a deliberate Reset.

## Consequences
- An owner with two computers may rotate twice for one removal. That's harmless: the second gets a 409, catches up and signs one more version.
- A Mac restoring with the kit has 10 minutes from sign-in to read its key boxes. After that it has to sign in again, which is already the rule for account deletion.
- Tests: `runtime/test/server/cloud/not-me.test.ts`, `cloud-events-rotate.test.ts`, `cloud-events-removed.test.ts`, and `api/test/identity/session.test.ts` (the removed device's token).

## Joined notices (2026-11-24)
A computer announces "X joined your account · Not mine · Remove" only for devices that joined after it, and only once it sees itself on the account's list. Before #442 a freshly approved laptop could announce the existing Mac, one click from removing the owner's main computer. A teammate whose device a team owner removed is sent to their own team with "<owner> removed this computer from <team>".
