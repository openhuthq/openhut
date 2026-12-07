---
status: superseded
---
# The phone reaches your computers through an end-to-end encrypted relay

Superseded by web-only (2026-11-25): the desktop app, the phone app and end-to-end encryption are removed; restore from the tag `archive/desktop-and-e2e-2026-11-25` (`web-only.md`).

Superseded by sign-in-first (2026-11-23): a phone signs in, taps Request access, and a Mac approves it and sends its keys. It reads the cloud directly and uses the relay only for chat and live views. No six-digit invitations, owner key or per-computer list. The Capacitor shell, the native key and live updates carry over.

## Decision
Owner accepted 2026-11-18, after over-engineering, security and principal-engineer reviews reached zero comments. Owner's calls the same day: Android 13 minimum; live updates in v1, each signed bundle approved by the owner on GitHub (environment `phone-release`); bundle id `dev.openhut.app` on iOS and Android (Apple team 59SL6MZZ8F); `noise-handshake` is used from npm as it is (its `opts.curve` lets the phone hand it static-key DH results the native key computed beforehand: `ss` before message 1, `se` from message 2's first 32 bytes), so nothing is patched or vendored. Progress lives in the artifact's Checklist tab. Design, real screenshots, test plan and code tree: https://claude.ai/artifact/XQhaYY4V1BfhfTNkuFgfkJ. Prototype screens on branch `phone-mocks`.
- **The phone is the dashboard.** The same renderer in a Capacitor shell (`packages/phone`: config plus generated `ios/`, `android/`); native calls only in `renderer/src/lib/native.ts` (scan, device key, Back). Same Inter type, DESIGN.md unchanged. New screens: Settings › Devices (add with QR, Allow with six digits, Remove in the row) and Join (Welcome, Scan, numbers, "You're in!" with creatures popping out of the hut, Removed), steps in state like FirstRun.
- **No phone concept in the runtime.** Owner is decided per connection: the local socket; a relay session tagged with a device key that is on the signed list (checked on every request); or, during the move off Tailscale, TCP with the bearer key. Install kind becomes its own setting.
- **One signed list per computer**: `{ owner, version, clients, computers, signature }`, signed by an owner key only the Mac app holds; newest version wins, other owners and older versions refused. Only `clients` keys open sessions. A computer takes an owner key only when it has none, or from a command on its local socket (lost Mac: `join <code>` run on the server).
- **Invitations** add phones, second Macs and servers the same way: one-time secret, Noise IK to the computer, then `HMAC(secret, handshake hash)` as the first message (no JS library has IKpsk2, checked 2026-11-18), six digits from the handshake, nothing reaches a route before Allow.
- **`@openhut/tunnel`**: `connect({ key: { publicKey, agree }, computer })` returns the client's existing `Transport`; `serve({ key, devices, invited, handle })` hands sessions to the runtime's HTTP server as in-memory connections. Every renderer request goes through `openhut.fetch` (no `/c/:id` URLs).
- **Relay**: one Durable Object per computer in the old Worker (now `private/api/src/relay`), hibernation API only, per-IP limits before any object, per-object daily budget, $50 Durable Objects hard cap.
- The phone's private key never reaches JS (Keychain generic password with `.biometryCurrentSet`; Android Keystore XDH, so Android 13+, with a few-minute biometric window), native `agree()`, strict CSP. No request rides in Noise message 1. A device wipes only on an authenticated `removed` answer.
- **Private holds only what we host** (owner, 2026-11-18): the relay, the phone-update host and the release signing. The tunnel library, runtime and both apps are public, with no build tricks.
- **Live updates** (owner asked for chat improvements to reach phones fast): signed web bundles through a live-update plugin (since replaced by signed packs, R6), a signed manifest with a sequence that only goes up, a signing job behind approval that installs nothing. Fixes and existing screens only, because App Review 2.5.2 is stricter than the licence's §3.3.1(B); new features and native changes go through the stores.
- **Plan** (Plan tab of the artifact): M0 spikes, M1 one `openhut.fetch` seam, M2 identity by connection, M3 signed list, M4 tunnel + relay + invitations, M5 phone, M6 live updates, M7 a development build on the owner's iPhone over USB-C (Developer Mode, automatic signing; the real flow with Face ID), M8 the stores (TestFlight, Play internal testing, the 12-tester closed test, submission). Blockers needing the owner: accept this, install Xcode, App Store Connect record and Apple Distribution certificate, a Google Play account, the $50 Durable Objects cap, Android 13 as the minimum.

## Context
The owner wanted to talk to agents from a phone with no account, no Tailscale and the same design as the Mac (2026-11-18). T3 Code's T3 Connect uses Clerk accounts and a Cloudflare Tunnel per computer, which costs $4.50 per tunnel past 1,000 and decrypts at Cloudflare's edge (`remote-access-survey.md`).

## Why
- One UI and one owner rule keep the phone almost free to maintain: a dashboard change ships to both.
- A signed list with one writer is simpler and safer than syncing or merging lists between devices.
- The relay costs about 7¢ per active user a month and nothing for idle computers.

## Consequences
- Supersedes this file's earlier draft (optional account, offline snapshot, phone-only routes).
- A phone is as powerful as the Mac app; adding or removing devices needs the Mac.
- Not in the first version: push notifications, reading chats while a computer sleeps, the live browser and connection sign-ins on the phone.
- Spikes first: S1 `noise-handshake` IK with a native-key curve and our own run of the `Noise_IK_25519_ChaChaPoly_BLAKE2b` vectors; S2 streaming through `serve()`; S3 signed self-hosted live updates refusing older bundles; S4 the native device key.
