---
status: superseded
---
# Your Google sign-in alone deletes your cloud account

Superseded by sign-in-first (2026-11-23): with the cloud as the only copy, Delete account needs a request signed by one of your devices. A Google sign-in alone can't wipe it.

## Decision
`DELETE /v1/account` no longer needs a proof signed by the account key (owner, 2026-11-22). Sent with no proof (a locked Mac's Delete account), the Worker also wipes your home room through an internal `x-openhut-erase: account` header that it strips from outside requests, so the room only accepts it from this route and only when you are its sole owner. A signed delete (an unlocked Mac) still deletes its rooms itself, as before.

## Context
Someone who lost their kit and every device could never delete their backup; a locked Mac showed Delete account but couldn't do it.

## Why
You should always be able to delete your own data. The backup is end-to-end encrypted, so a thief with your Google session can wipe it but still can't read it.

## Consequences
A stolen Google session can delete your cloud backup. Teams you share with others aren't touched by a locked delete (other admins can remove you), and owning a team with other people still blocks the unlocked delete.
