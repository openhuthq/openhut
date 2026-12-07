---
status: accepted
---
# Self-hosted OpenHut: one curl install, two images, no Cloud

## Decision
Owner, 2026-11-25.
- **Self-hosted only.** There's no hosted Cloud, managed inference or managed computers for now. openhut.dev leads with `curl -fsSL https://openhut.dev | sh` again.
- **Bring back the week-old self-host on today's app:**
  - owner sign-up with email and password (public commit `83e74710`, removed by `62a9b3a2`), now without a setup code: like n8n, the first person to open the install becomes the owner (checked and created in one transaction) and sign-up closes. `docker exec -it openhut openhut reset-owner` sets a new owner password;
  - Settings › Updates with the `openhut-updater` container, fed by the Promote workflow to the stable channel (`565c8e87`, removed by `569f8c5d`).
- **Two images.**
  - `openhut`, the main install, runs the web app, sign-in, members, computers and model keys. It starts its own `openhut-runtime` container (agents in gVisor) next to it.
  - Other machines install only `openhut-runtime`, using a one-use, 10-minute join code from Settings › Computers. The install script is served by the main install and pinned to its version.
  - The code is traded for a per-computer token, which the main install stores only as a hash. The runtime connects to the relay in the main control plane: one outbound WSS that carries `common/src/tunnel/frames.ts`; `relay/forward.ts` routes requests over it.
  - Model keys and the Claude subscription stay on the main install; the model is picked per agent. Computers have no model settings.
  - Every agent is its own Docker container, under gVisor when the machine allows it (checked at startup), otherwise a plain container. The native no-container sandbox (`agentd/sandbox/native.ts`) and the `OPENHUT_SANDBOX` switch are deleted.
- **Updates.** Each main image carries the digest of its matching runtime. When the relay connects, a runtime on a different digest pulls the main's digest and swaps itself. One script, `install/swap.sh`, replaces a container and goes back to the old one if the new one fails its check. It does this for the main install too, through Update now in Settings when Promote moves the ghcr `:stable` tag.
  - Owner, 25 Nov evening: use the old updater technique from `565c8e87`, which worked well. The `openhut-updater` container reruns the install, which saves the data, moves the old container to `-previous`, starts the new one, checks health and rolls back. `install/swap.sh` (#581) is kept only if that path can't cover a case. Version-hold rules and the native systemd path are deleted.
  - Release signing (release key, Rekor) is dropped. Trust rests on the GitHub org and ghcr; image signing can come back later.
- **Delete first:** Cloud-only code, the key layer (device keys, managed signer, signed member lists, keyring, vault, sealed records, key boxes, letters), the Noise tunnel and Cloud relay rooms, `install/boat`, Tailscale leftovers (uninstall cleanup, `tailscale0` firewall rule; the relay and the HTTPS address replace it), and sleep and wake (pause/resume, wake-on-event, paused/asleep UI). Moving an agent between computers stays, done over the relay.
- **Round 5 cuts (taken):** the private repo goes (site moves to the public repo, brain becomes its own notes repo, no submodule); `packages/docs` (one install/update page on the site instead); old install scripts; Cloud, packs and signing CI; credits and the xAI provider; desktop-era README media. The join token goes straight into the command (expires unused after 10 minutes). Admin folds into Settings. M0 must keep Telegram working (it's created through the Cloud today) and rewrite connection records onto the plain DB.
- **Bring your own credentials, like n8n.** No Cloud OAuth broker, no bots we create. Google (Gmail, Drive) takes your own OAuth client ID and secret, and the connect sheet shows the redirect URL. Telegram takes your own @BotFather token. Slack, WhatsApp, GitHub, Convex, Postgres and Excalidraw follow the same pattern. Each is asked for the first time it's used and saved once on the main install. All connectors are kept.
- **Invites are copy-paste links for now**: Settings › People › Invite makes a one-use link with a role; the invitee sets a password and joins. No invite emails.
- **Greenfield.** No users and no data to keep: no data migrations or compatibility code; the schema starts fresh; existing installs are wiped, not upgraded.
- **Settings:** one Admin tab (owner/admin only) for address and certificate, Google sign-in (one OAuth client shared with the Google apps), SMTP (powers Forgot password) and usage data (off). No Security tab.
- **Integrations use the vendor's official MCP server** where one exists (Excalidraw, Convex, GitHub, PostHog, Linear, Google); our own connector code is deleted for those (#587). Postgres stays hand-written (no vendor server).
- **Site** lives in the public repo at `packages/site` (#586).
- **Rules:**
  - Self-host states its requirements and doesn't work around them. HTTPS is built into the main image (Caddy, Let's Encrypt for the address set at sign-up); ports 80 and 443 must be open.
  - The first run asks only for what's required; the rest is asked for when a feature needs it.
  - Nothing goes through our servers except usage data the owner opts into.
  - One Claude subscription per install for now.
  - Self-host always brings its own keys for every service (models, Google, Telegram, Slack …). We guide them well in each connect sheet but never run those services for them; convenience is a future Cloud offer.
- **Instances:**
  - `internal.openhut.dev` on the Hustle machine.
  - `agents.activepieces.dev` on the Activepieces Hermes agents machine (`hermes-agents` on Tailscale).
  - Each is installed once with curl and updated from Settings after that.

## Context
For a week we tried to make no trade-offs: a desktop app, E2E for everyone, a seamless self-host, then a hosted Cloud. That pulled us into per-OS sandboxing, device keys and relays through our servers. On 25 Nov a design partner, our ICP, asked for "a plug and play control pane", web and self-hostable. He disliked the desktop app and doesn't want a new vendor in his DPA. Plan, screenshots of the old screens and reviews: https://claude.ai/artifact/GodWEpnm3S4WJDMJ21C5tU (source `plan/consolidation.html` in the workspace).

## Why
- Our customer wants agents inside their own infra. Anyone who wants zero setup isn't the customer right now.
- A separate runtime image keeps agents on any machine working the same way, and the main install controls all of them.
- Deleting the key layer and Cloud code first leaves less to move.

## Consequences
- Supersedes `openhut-installs-in-one-container.md` (Tailscale/loopback access) and the Cloud, "Add a computer via the Cloud" and managed-key parts of `web-only.md`, `managed-keys.md` and `openhut-cloud.md`.
- Security fixes to carry:
  - Owner sign-up is claimed atomically (one-owner rule in the database) and closes after; open the address right after installing.
  - Password sign-in is rate-limited, and the client IP comes from the socket, not `fly-client-ip`.
  - Cookies and redirects come from the configured address.
- Accepted risk: the runtime container is privileged so it can run gVisor, so a gVisor escape reaches the host.
