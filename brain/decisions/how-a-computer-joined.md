---
status: superseded
---
# Showing how a computer joined: approved, or recovery kit

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): no signed member list or recovery kit; computers join with a one-use code.

## Ask
2026-11-24 (coordinator, after onboarding round 2): record a signed "how it joined" (faces approval or recovery kit) in the member list, and show "used your recovery kit" on the joined toast and the computer row. Old lists must still verify.

## Why a `via` field in the member list doesn't work
- **The joining device signs it, so it's self-reported.** A kit restore, a Touch ID unlock and a faces approval all end in `restoreFrom`, where the *new* device signs the list version that adds itself, with the account key. Whoever holds a stolen kit signs that version too, and can write `via: 'approved'`. The field would mislabel exactly the case it's meant to catch.
- **It breaks older versions.** `member-list.ts` `open()` accepts a list only if `JSON.stringify(MemberListBody.parse(text)) === text`. An older app or server strips the unknown key, the strings differ, and it rejects the whole list. A Mac on the new version would cut off a server still on the old one.

## Design
1. **Approver signs.** On a faces approval, the approving computer signs the list version that adds the new device, as `serverApproval` already does for servers, and sends the account letter. The new device then sees itself listed and doesn't add itself again.
2. **Read it from the signer.** A device added in a version signed by one of your other devices was approved by that device: "approved from Mohammad's MacBook Pro". A device added in a version signed by the account key used the recovery kit or Touch ID: "used your recovery kit or Touch ID". No new field, and old versions verify the list as before.
3. **Keep it.** When `roomKeys.advance` takes a new version, store `{ device: signer }` for added devices in the key store. The row and the toast read it. Devices added before the change show nothing.
4. **Later, if wanted:** make `open()` tolerate unknown keys first, so new list fields can roll out over two releases.

## Status
Accepted by the coordinator for the owner on 2026-11-24 and built in PR #422 (steps 1–3). It was checked with real runtimes on the dev cloud for faces approval ("Approved from …"), the recovery kit and Touch ID (both "Used your recovery kit or Touch ID"; both unlock with the account key, so the list can't tell them apart). The faces flow looks and feels the same: the approver's computer puts one extra list version before it sends the letter. Step 4 isn't done.
