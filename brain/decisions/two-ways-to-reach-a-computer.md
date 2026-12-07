---
status: superseded by remote-computers-only-through-the-relay.md (reinstated 2026-11-23)
---
# Two ways to reach a computer: Tailscale or OpenHut Relay

Superseded by sign-in-first (2026-11-23): Tailscale stays as the second way to reach a computer, but every computer joins with an `OPENHUT_JOIN` code and your approval. The Tailscale-without-the-cloud mode, relay off and Switch go.

## Decision
Owner, 2026-11-22 (design and real screens: https://claude.ai/artifact/GZDSJGHx3YZ1kFLhQkYzg9, reviewed by a senior engineer, an SRE, a self-hosting customer and a copywriter). Supersedes `remote-computers-only-through-the-relay.md`.
- **Add a computer** has two rows. **Tailscale**: "Use the Tailscale you already have. Nothing goes through OpenHut." **OpenHut Relay**: "The easiest way, no Tailscale needed. Encrypted, so we can't read it." The relay row needs OpenHut Cloud (the `TurnOn` button) when it's off. Each computer's note starts with Tailscale or Relay.
- **Same tunnel, different pipe.** `@openhut/tunnel`'s `sessions()` is the engine (Noise IK, frames, the signed-list check) fed by any `Pipe`; `serve()` is the relay pipe on top of it. The runtime's `relay/tailnet-link.ts` is the other pipe: a `ws` server on `OPENHUT_TAILNET_PORT` (8788), one socket per session, `strangers: 'drop'` (a key that isn't a listed client, removed ones too, is closed right after the handshake; no invitations there), 1 MiB frames, 10 s to finish a handshake, at most 16 waiting (oldest evicted) and 64 open, ping every 30 s.
- **The app side** is one function: `urlOf(computer)` in `desktop/src/reach.mjs`. A stored computer with `tailnet: { dns, ip, port }` is dialed at `ws://<ip>:<port>`; without it, through the relay. `connect()` takes an optional `url`; a socket refused before it opens is `offline`.
- **Adding over Tailscale** (`install()` in `main.mjs`): `tailscale ssh root@<host>` runs the installer with `OPENHUT_ROUTE=tailnet`, which prints `OPENHUT_KEY=<hex>` (the computer's Noise key, read from its local socket). The app saves the computer, signs it into the list, and writes the list back over a second `tailscale ssh` with `curl --unix-socket /data/app/openhut.sock -X PUT /api/access` inside `docker exec openhut` (a local-socket PUT may set the owner). No join code, no six digits: root over Tailscale SSH is the proof. It then checks the port answers ("can't reach port 8788" names the tailnet's access rules).
- **Installer**: the host half publishes `127.0.0.1:8788` on the `openhut` container (recreating it like the 8787 fix), refuses if the port is taken before touching the container, forwards `OPENHUT_ROUTE` into it, and runs `tailscale serve --bg --tcp 8788 tcp://127.0.0.1:8788` (persisted by tailscaled; other serve entries untouched). `write_env` keeps `OPENHUT_ROUTE=tailnet`, `OPENHUT_TAILNET_PORT=8788` (which also turns the relay off) across updates, and drops `OPENHUT_JOIN`; an undo restores the env from `/data/app.before-update.env`. Uninstall removes only its serve port.
- **The relay connects only when something needs it**: a join code in the env (relay computers), a waiting invitation (plus a minute's grace), a removed device to tell, or more than one client on the list (a phone or another Mac). Re-checked on `invitation.*` and `access.*` events and every minute. A Tailscale-only setup never connects to cloud.openhut.dev for the relay.
- **Switch**: a computer already on the relay shows **Switch** in the Tailscale list; it runs the same add, keeping its id, agents and data.

## Context
Open-source self-hosters don't trust a vendor relay and won't sign in, but a remote computer is the point of OpenHut for them. The relay also costs us money per active user.

## Why
- One tunnel, one owner rule, one signed list: the only new code is a pipe and a URL.
- Tailscale already authenticates the network; Noise IK and the signed list still decide who gets in, so the port is safe even to someone else on the tailnet.

## Consequences
- The relay doesn't enforce sign-in yet; the app does. A cloud-side ticket needs its own rollout (apps first, then a flag), since released apps and the Mac's runtime register without one.
- Phones only use the relay, so a Tailscale-only computer shows offline on a phone. Phones over Tailscale are later.
- Headscale should work wherever `tailscale ssh` and `serve --tcp` do; not tested yet.
