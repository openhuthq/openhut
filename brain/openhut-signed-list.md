---
status: superseded
---
# The signed access list

Superseded by sign-in-first (2026-11-23): the access list and the owner key go. The home room's signed member list is the one device list (`decisions/sign-in-first.md`). Kept as history.

Owner, 2026-11-18. Which devices may reach your computers is one list, signed by an Ed25519 owner key that only the Mac app holds (sealed with safeStorage). Computers don't trust each other or the app's transport for this; they trust the signature. So any copy can carry the list, a computer that was offline catches up from whoever has a newer version, and a stale computer can never bring back a removed device: same owner and a higher version is the only way forward. Each computer also remembers keys an earlier version dropped, so a removed phone hears "removed" and wipes its key instead of just being ignored.

Changing the owner needs a local request (the computer's own socket), so a hijacked computer or app can't take over the others. One exception, for the move from bearer keys: a computer with no list yet takes its first owner from a request carrying the bearer key the app enrolled, because until now that key was the proof of ownership. Once a computer has an owner, the bearer key can't replace it. It goes when the bearer key goes.

Identity is decided per connection (M2): the local socket is the owner; a relay session is the owner only while its device key is listed, checked on every request; TCP needs the bearer key. In-process MCP calls carry a per-boot inner key instead of replaying Authorization, because injected requests have no socket to tag.
