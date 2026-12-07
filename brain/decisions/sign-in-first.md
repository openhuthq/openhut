---
status: superseded
---
# Sign in first: always synced, always a team, end-to-end encrypted

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): no Cloud, no sign-in to it, no end-to-end encryption.

## Decision
Owner, 2026-11-23. Sign-in to OpenHut Cloud is mandatory from first launch. Every install is signed in, synced and in a
team (its own, at least), and everything is end-to-end encrypted: "Encrypted on your device. No one can read it,
including us." No cloud off, no separate backup, no enable later, no "No account needed". The cloud code stays private;
the open-source app needs it to run end to end (dev and e2e run the cloud server on PGlite). It ships in one release
with the code, as a clean break.

- **Onboarding**: sign in (Continue with Google, with the encryption promise on it), save the recovery kit (required),
  getting ready (it starts while you sign in), then the existing "Make your first agent" (name, face, Create). No starter
  agent. One gate after `useMe` covers signed out, locked, no kit and first run; `/join` is the only invite route.
  OpenHut needs the internet the first time.
- **Settings**: one flat list, no Cloud heading, in order of use: Account, Team, Computers, Models, MCP, General,
  Updates. Account holds name and email, the recovery kit, Touch ID, Sign out and Delete account.
- **One identity**: the signed-in account. The runtime's local `person` and `owner_id` go. On a runtime, `who()` is the
  caller's member email: your own devices reach every route; a teammate's device only views and chats with the shared
  agents it can see.
- **The cloud holds the data; devices decrypt it.** Apps and phones store nothing: they fetch sealed records, decrypt
  them locally and PUT sealed writes with `ver + 1` (409 means fetch and reapply). On the Mac the keys stay in the local
  runtime, which Electron forwards to like `/api`. Change notices come on one socket; reconnecting refetches. Offline is
  read-only and says Offline.
- **Runtimes keep a run set** for the agents they run: the Hermes home, decrypted keys for the broker (sealed at rest),
  grants, channel secrets, schedules and the connection log. An agent's own file system (home and work files, browser
  profile, Hermes `state.db`, the WhatsApp session) isn't backed up. Everything else is: settings, chats, memory,
  skills, routines, connections, grants, channels. On start a runtime refreshes from the cloud when it can, else starts
  from what it holds. Status rides an encrypted runner beat every 10 s, not a record.
- **Two personal keys.** `own` (all your devices, phones included) seals private agents with their chats and memory,
  connection names and your model list. `vault` (your Macs and servers only) seals connection, provider and channel
  secrets. Shared agents use the team's workspace key. Grants, `runsOn` and code execution sit in a per-agent `control`
  record only the agent owner's devices sign, and agents run only on their owner's computers.
- **Connections are account-wide**: one connection, one id, one record, usable on every computer of yours. No copies per
  computer, no "Put it on", no "This Mac only for now", no sharing a connection with the team. Provider keys are
  connection records. A token refresh takes a lease (compare-and-swap on the record's `ver`).
- **Devices**: the home room's signed member list is the one device list: Macs, servers, and viewers (phones; never
  `vault`, never sign the list). Every new device signs in and asks: Request access, then Approve on one of your Macs
  (`request-access.md`), or the recovery kit, or Touch ID. A server signs in with the one-use code from Add a computer
  (10 minutes, `OPENHUT_JOIN`) in place of Google; one approval sends all its keys. Sign out removes this device and
  wipes it. Delete account is one path, signed by a device.
- **Reaching a computer**: through the relay, or straight over Tailscale as the second way (port 8788). The relay checks
  only a valid access token; the runtime's Noise check authorizes the caller against the signed list. Tailscale SSH
  runs the same `OPENHUT_JOIN` install. The tunnel carries chat turns and their live tokens, browser frames, the
  WhatsApp QR, Codex sign-in, updates and the gateway log.
- **The cloud server** is our own stack: Fastify, Kysely and Postgres at `cloud.openhut.dev/api` (Kamal, one box), with Better Auth and
  the Google broker moved in. One generic sealed collection (id, workspace, ver, signer, signature, parent, ciphertext
  body) serves every kind; contracts live in `packages/common/src/cloud/`. The site, relay, phone updates and download
  stats stay on the Cloudflare Worker.
- **Runtime telemetry is deleted.** The cloud counts sign-ups and active devices from session refreshes; only the site's
  download counts stay.
- **Clean break**: one release bumps `MIN_APP_VERSION` and `MIN_RUNTIME_VERSION`. Accounts sign in fresh (new kit,
  re-invite teammates), each runtime uploads the agents it runs once, the Mac uploads connections once, and each server
  gets a join code over the tunnel it already has.

## Context
With the cloud optional (`cloud-v1.md`), the code carried two of everything: cloud off and on, a Tailscale-only mode,
per-computer connections with copies and fan-out, a sync engine with its own feed, an owner key and access list beside
the member list, and Backup beside sync. 23 installs exist, 2 to 6 active a day (openhut.dev/api/stats), so a clean
break costs little now.

## Why
- One path instead of two: always signed in removes the off, locked and enable-later variants from the app, the runtime
  and the docs.
- Reading sealed records replaces syncing copies: nothing to merge, and moving an agent is changing one field.
- Account-wide connections end copies that drift, like a rotated refresh token overwritten by an older copy.
- End-to-end encryption keeps the promise that makes a mandatory cloud acceptable: we store and order the data but can't
  read it.
- Fastify and Postgres is the stack the runtime already uses, with point-in-time restore.

## Consequences
- The server learns more than before: record kinds and counts, which agent a message belongs to, who writes in which
  chat and when, and which computer runs an agent (its device signs the runner's writes). Hidden: names, contents,
  connection kinds, grants. It can withhold, delay or serve an older signed version, but can't forge, relabel or add
  devices. `packages/docs/content/docs/cloud.mdx` says exactly this, and an e2e check asserts every body is ciphertext.
- Cloud down: agents, Slack, Telegram and routines keep working from the run set; apps show Offline and refuse edits.
  Every read is a billed request. Google token refresh passes through our cloud.
- Tailscale-only users must sign in now. A leaked server code only lets a server ask; you still approve it.
- Supersedes `auth-is-local-socket-or-tailscale.md`, `cloud-setup-lives-in-settings.md`,
  `two-ways-to-reach-a-computer.md`, `cloud-v1.md`, `phone-through-an-encrypted-relay.md`, `openhut-telemetry.md`,
  `home-page-cloud-is-one-value-card-section.md`, `app-aggregates-runtimes.md`, `one-mcp-for-every-computer.md` (one MCP
  stays; its `computer` argument goes), `openhut-cloud-broker.md`, `settings-are-team-first.md`,
  `teammates-use-the-desktop-app.md`, `delete-account-by-sign-in.md`, the notes `openhut-cloud-room.md` and
  `openhut-signed-list.md`, the remote-server line of `desktop-app.md`, and "Put it on" and per-computer Codex in
  `model-providers.md`. `request-access.md` stays.
- Later: the web app, with browsers as viewers like phones.
