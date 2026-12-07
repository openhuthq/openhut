---
status: superseded
---
# The Linux app runs agents natively, like the Mac and Windows apps

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): no desktop app and no native sandbox.

## Decision
Owner, 2026-11-23. The desktop app runs agents natively on every platform: Mac, Windows and Linux. Each agent is a plain Hermes process that runs as the user, from the runtime bundled in the app (`OPENHUT_SANDBOX=native`, `sandbox-module.md`). The Linux app starts agentd and the server from `resources/backend` like the Mac app, on Unix sockets in `~/.config/OpenHut`. It needs no Docker, fetches no `install.sh`, and keeps no `keys/local.key` or `openhut` container. gVisor in Docker stays only on the computers you add from the app (the curl `install.sh` servers).

## Context
Since 2026-11-18 (`desktop-app.md`) the Linux app ran the curl install in Docker on first launch and reached that runtime on 127.0.0.1:8787 with a key it enrolled. It needed Docker and the `docker` group, took minutes on a first run, answered every `/api` call with 503 while it installed, and gave a run of bad first runs: "OpenHut needs Docker", the gate falling back to sign-in during the install, a hung "Setting up agents" after an empty `docker exec` reply, and invites that couldn't land while the install ran.

## Why
- One path for every desktop: the same boot, the same first run and the same app e2e on Mac, Windows and Linux. The Mac and Windows apps have run native agents since 0.4.0.
- A first run takes seconds, not minutes, and needs nothing installed but the app.
- Keys never enter an agent on any backend: the gateway holds them and checks grants on every call. A native agent loses file and LAN isolation, not keys, the same trade the Mac and Windows apps already make. Team agents that need isolation belong on a computer you add.

## Consequences
- Supersedes the Linux parts of `desktop-app.md`. `pack-backend.mjs` packs the Linux x64 backend like the others (Hermes and Python, agent-browser for `linux-x64`), slimmed the same day: no Node (Electron runs as Node), no Claude Code (downloaded on the first Claude sign-in), no `.pyc`. AppImage 259 MB, deb 204 MB (`brain/openhut-gotchas.md`, The Linux app).
- Closing the window on Linux quits the app, as on Windows, so this computer's agents stop until it opens again (there is no tray on Linux). Open at login starts them in the background.
- Browser drives an installed Chrome, Chromium, Edge or Brave; without one the toggle says to install Chrome (`sandbox-module.md`).
- The local runtime updates with the app on Linux too; Update all no longer includes it.
- Someone who ran the Docker build keeps the old `openhut` container running until they remove it (`docker rm -f openhut && docker volume rm openhut`); the new app is a new device and signs in again.
- The release's Linux leg runs `app-e2e.mjs` on `release/linux-unpacked` under Xvfb, as the Mac and Windows legs do.
