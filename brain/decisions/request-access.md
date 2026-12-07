---
status: superseded
---
# A new computer gets in by asking, and someone taps Approve

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): no key letters or approvals; computers join with a one-use code, people with an invite link.

## Decision
Owner, 2026-11-22: "sign in, tap Request access, someone approves, you're in." No QR, no typed code, no 4 words, for your own new computer and for a teammate's.

- The locked computer's one primary action is **Request access** (recovery kit and Touch ID stay as the other ways in). It posts `POST /requests` (`{name, os}` only) in your home room, when your entry there lists a real device besides the kit key and runtimes, and in every team room that has an owner or admin other than you. It shows **Requires approval** with its name and your email, and a Cancel.
- Your own other computers see it as a row in **Settings › Computers** (Approve / Deny), and a toast "<name> wants to join" (a desktop notification when the window isn't focused) that opens it. Team admins see it under your name in **Settings › Team** (People), with the same toast.
- Approve on your own computer: `keysService.accountLetter` seals the account key as an `account-key` letter, HPKE to the new device's key, bound to the home workspace id, posted through `roomKeys.post` (queued and resent on failure). The new computer opens it with `openLetter`, accepts it only from a device listed under its own email (`listedUnder`), restores like a kit (`restoreWith`: home box, team boxes, list n+1 adding itself signed by the account-device key) and `joinWith` PUTs that list. The cloud never holds a key that opens the letter.
- Approve as a team admin: unchanged except the words check is gone. `roomKeys.approve` signs list n+1 adding the device to that person and seals the shared secret as a `workspace-key` letter.
- The room (`requests/requests.ts`, table `join_request`): only a `waiting` device (same email and recorded Google `sub`, not listed, not removed) may ask; one pending request per person; it expires after one hour (`REQUEST_MS`); Deny is the device itself, another listed device of the same person, or an admin; a list that adds or removes the device clears it and fans out `request`, so approvers' rows go away.
- Gone: the nonce/commit/reveal routes and fields, `deviceWords`/`askCommit`, the `words` proof, `ApproveDevice`, and the whole code pairing (QR and 21-character code: `startPairing`, `allow`, `POST /api/cloud/pairings`, `POST /api/cloud/devices`, the `AddMac` dialog, `?open=add-mac`, `newPairing`, `longCode`, `pairingWorkspace`, `pairProof`, the `pair` vector). Phones never needed it: a phone pairs with a computer through the tunnel invitation (six digits, `@openhut/tunnel`), and it reaches the cloud only through that computer's runtime, so a phone approves a request in Computers like the Mac does. The `pairing` letter purpose stays in `LETTER_PURPOSES` (the room still expires such letters after 15 minutes) but nothing sends one.

## Why
Typing a code or comparing 4 words was the step people got stuck on, and the owner wants it to feel like approving a sign-in.

## Consequences
- The words were the only thing that tied the request an approver sees to the computer in front of the person. Without them a breached cloud could swap in its own device key under your email and Google `sub` (it would also need a session for that account), and an approver who taps Approve hands that key the account key or the team key. Approvers now go by the device name and when it asked; the toast and row say both, and Not me / Remove still cut a device off afterwards. To bring the check back, show a short code from both device keys on both screens before Approve.
- A request lives an hour, then the new computer shows Not approved and can request again.
- An old app that still sends `commit` works (the room ignores extra fields); an old admin app waits for a nonce that never comes, so it can't approve until it updates.

## Update 2026-11-23: two faces and Touch ID (unlock step 5)
- The check is back, without typing. With its request the new computer sends `commit` = sha256(`<device>.<nonce>`); it reveals the nonce (`POST /v1/join-requests/nonces`) only after an approver opens Review (`POST /v1/join-requests/:device/reviews`), so a breached cloud can't grind keys to match faces. Both computers show `facesOf(device, nonce)` (`@openhut/common/cloud/faces.ts`): 2 of 12 faces. The approver sees 8 and taps two (1 in 28 for a guess, weaker than the old 44-bit words, stated plainly). The approver's runtime checks the commit and refuses Approve unless the tapped faces match.
- A wrong tap denies with `why=mismatch`: the row stays, `missed` shows on the new computer ("Those faces didn't match"), and two misses in a day lock Ask on that device for an hour (429). Not me (`why=not-me`) also deletes the asking device's sessions and locks it for the hour, so a stolen Google session can't keep the one request slot.
- Approve asks for Touch ID first (`systemPreferences.promptTouchID`, not gated on `canPromptTouchID`; "not available" lets it through so a Mac mini isn't stuck). That stops someone at your unlocked desk, not malware running as you.
- Requests without `commit` (remote servers, older apps) still get the plain Approve.
