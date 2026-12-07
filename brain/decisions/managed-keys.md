# Managed keys by default (W1, 2026-11-25)

> Partly superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): managed keys, the managed signer and escrow are deleted.

Every new account starts managed: sign in with Google and you're in, on any device, with End-to-end encryption off. It is the same keyring and member list; our servers are one more listed key holder.

- **Our key.** One identity from `MANAGED_KEY` (32 random bytes, base64) in the Cloud's environment. Its public key goes out in `GET /v1/me` as `managed`. Unset or empty means accounts start with End-to-end encryption on (the old Touch ID and faces path). Dev and tests use a fixed dev key; the runtime's real-cloud tests set it empty unless they ask for managed.
- **Signer.** The member list carries it as the top-level `managed` key, never as a device. While listed it may only add devices to people already listed and turn a pending invite into that person, with the invite's role (`managedAdds` in `common/src/cloud/member-list.ts`). It can't remove anyone, change a role, add runtimes, move the key version, or change `managed`. Only an owner's device may add, replace or drop `managed`. Teams made later copy it from the home list.
- **Escrow.** When the first computer opens the account it saves an `escrow` key box: the account key in an `account-key` letter from the kit to our key, signed like the kit box. Only our key opens it.
- **What it approves** (`private/api/src/keys/managed-signer.ts`, run when a join request is made):
  - a browser of someone listed, or of someone invited: our key signs the list that adds it. Browsers get no keys.
  - a new computer of the owner, on the home team: we open the escrow and send it an `account-key` letter from the kit. The computer restores itself as with a recovery kit, so a Cloud computer joins an existing account with no approval.
  - nothing else (a teammate's computer still needs an owner or admin).
- **Turning End-to-end encryption on** (W2) drops `managed` with an owner's device and deletes the escrow box.
