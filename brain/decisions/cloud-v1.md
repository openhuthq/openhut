---
status: superseded
---
# OpenHut Cloud v1: a room that stores locked records and can't read them

Superseded by sign-in-first (2026-11-23): the cloud is mandatory and moves to our own Fastify server at `cloud.openhut.dev/api`. Apps read sealed records on demand instead of syncing slot-hashed copies. HPKE letters, Ed25519, the signed member list and the kit carry over.

## Decision
Owner, 2026-11-18 to 2026-11-22 (design: `teams-v2`, built as milestones M0 to M9). Cloud is optional and starts with Google sign-in. The room (the old Worker, deleted 2026-11-24: a Workspace Durable Object per workspace and an Account one per Google `sub`) keeps signed member lists, letters, locked records and locked file chunks. It checks what it can check without a key and refuses the rest. "We store your data, but we can't read it." The public wire format is `docs/cloud-protocol.md`; the user-facing promise is `packages/docs/content/docs/cloud.mdx`.

## The shape
- **One record per thing.** An agent, a chat message, an agent's memory, an uploaded file, a connection, a setting: each is one record `{ id, ver, seq, deleted, body }`. The closed list of kinds is `SYNCED` in the old cloud record module; grants and sandboxes never sync. Whole values, no diffs, no CRDT: a value is small, and a streamed reply is the same record PUT with ver+1 every 300 ms.
- **The slot hash.** A record's id is HMAC(HKDF(slot key, `openhut/slot`), `kind/ref`). The room can't tell which agent a record belongs to, but every device lands the same thing on the same id. The slot key doesn't change when the workspace key does, so ids stay stable across Change keys.
- **Last write wins.** A PUT must carry the next ver; a stale one gets 409. The loser catches up from its last seq, applies the winner, and its local hash then matches, so the old edit is dropped quietly (no merge UI, owner: "newest edit wins quietly"). The room's `seq` is the order; seq 0 is a full restore. A `head` record lists what a full backup should hold, so a restore can tell when it's done.
- **Key versions.** Every locked value starts with format, suite and key version, and that header is AEAD data. The member list's `keyVersion` (only an owner or admin may raise it, never lower) says which version is current. Old versions stay in the workspace box and in letters, so old records still open; new ones lock with the newest. Suite 1 is AES-256-GCM with a per-record HKDF key, HPKE (RFC 9180 auth mode) for letters, Ed25519 for signatures. Readers open any shipped suite.
- **Why the room can't read.** Keys are made on devices and travel only as HPKE letters to device keys on the signed member list, or as boxes locked by the account key (itself in a kit box under the 12 words). The member list is a signed chain whose anchor reaches each device outside the room (genesis hash in the workspace box, the letter or the invite fragment), so the room can't add a device or a member. Records are signed inside the lock, so a member can't forge another's record either. What the room sees is listed in the protocol page: emails, roles, device keys and names, workspace names, sizes, timing, IPs. The old e2e run's security check dumped the room after a full run and greps for every agent name, message and connection key: zero hits.

## Owner decisions (2026-11-21)
- **Keep encryption simple.** Keys change only on **Make a new kit** (account, kit and workspace key) and an admin's manual **Change keys** (workspace key). No automatic rotation on Remove, Leave or Not me.
- **Removal is a cloud cut-off.** Remove, Leave and Not me sign a new member list without the person or device. The room then refuses their session (403 on every route, socket closed 4003), and their runtime drops the workspace (team agents go to its trash). Whatever they already copied stays with them: an accepted insider risk. Change keys is the answer when you don't trust them.
- **No infinite review loops** (the stopping rule): a milestone is done at zero High and zero Medium comments; Lows go to the follow-ups list.

## Sign-in
Better Auth 1.7.18 with one custom plugin that binds every session to the device key that started it (`decisions/cloud-sign-in-is-better-auth.md`). Owner: "We don't want to vibe code our authentication." Access tokens last 1 hour and verify with no I/O; refresh needs the device's signature; removal revokes only the signer's own devices' sessions.

## Consequences
- A runtime server joins as a device on its owner's list (`runtimes`), never signs a list, and gets connection keys sealed to it. Its stored account has no account key, so it is marked `runtime: true` and treated as its own home room (M8 found that `isOwn` required the account key, so servers had stopped getting connections and settings since M6).
- Export: `GET /v1/workspaces/{id}/export` gives every signed list, locked record and chunk id. The apps take one base URL (`OPENHUT_CLOUD_URL`, `config.cloudUrl`), so moving off Cloudflare is copy, then repoint.
- Each release publishes `SHA256SUMS` of the renderer and backend JS (the app no longer shows a vault hash: owner, 2026-11-22, no value in Settings). Mac updates need an offline Ed25519 co-signature once its public key is pinned (`docs/release-signing.md`).
- Deferred: push notifications (APNs/FCM), passkeys in the shipped app (Apple setup), byte-for-byte reproducible builds checked by a second builder, agent-written home files syncing, per-workspace storage quota.
