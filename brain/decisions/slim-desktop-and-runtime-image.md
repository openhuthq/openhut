---
status: superseded
---
# A slim native desktop app, and a runtime image for servers

Superseded by web-only (2026-11-25): the desktop app, the phone app and end-to-end encryption are removed; restore from the tag `archive/desktop-and-e2e-2026-11-25` (`web-only.md`).

## Decision
Owner, 2026-11-23, in one session:
- **The desktop app runs Hermes natively on every OS** (Mac, Windows and now Linux): a plain process per agent, no Docker. Linux was a Docker/gVisor install until PR #381.
- **The desktop app is as slim as possible and uses what the computer already has**, like running Hermes yourself: the person's installed Chrome/Chromium/Edge for the agent browser (a plain "install Chrome" message if none), the app's own Electron as Node (`ELECTRON_RUN_AS_NODE`) for the WhatsApp bridge, and no Claude Code if it's only needed for the Claude sign-in link. Nothing optional ships or downloads in the app.
- **Always-on servers run a prebuilt runtime Docker image** published with each release, built from today's server setup (Docker-in-Docker with gVisor `runsc` inside, each agent in its own gVisor container with today's flags), so install and update become pull the pinned, verified image and recreate it with data kept, instead of `install.sh` assembling it on the machine. Adding a computer (Tailscale SSH install or the copied Relay command) runs that image. Docker and gVisor belong to the server image only; the desktop app has neither (owner, same day, correcting an over-read that moved them to the host).
- **On the desktop, agentd and the server become one process**: agentd's command table is a library the server calls directly, so there's no second process to coordinate (no socket waits, no boot ordering, no "runtime didn't answer" 502s). agentd stays a standalone root helper on servers.

## Context
A friend's first run of the Linux AppImage went badly: a Docker install that took minutes, an installer that 404'd before its release was published, "still being set up" forever, and the invite lost along the way. The native AppImage then came out at 512 MB because it carried the whole agent runtime.

## Why
The desktop is where people try OpenHut, so it has to start in seconds and download little; servers are where isolation and completeness matter, so they get the full, pinned image. One process on the desktop removes a class of coordination bugs.

## Consequences
- Linux agents stop when the window closes (no tray yet), and the browser tool depends on an installed Chrome.
- Native agents have no network fence on Linux or Windows; isolation lives on servers.
- People on the old Docker Linux app sign in again; their container stays until removed.
- Work in flight (2026-11-23): #381 native Linux plus slimming and agentd in-process; a runtime-image PR; sizes and a trim plan in a research report.
