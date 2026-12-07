---
status: superseded
---
# OpenHut is a desktop app on Mac, Linux and Windows

Superseded by web-only (2026-11-25): the desktop app, the phone app and end-to-end encryption are removed; restore from the tag `archive/desktop-and-e2e-2026-11-25` (`web-only.md`).

Superseded in part by sign-in-first (2026-11-23): the app signs in to OpenHut Cloud, and remote Linux servers join with a one-use code and your approval, reached through the relay or over Tailscale, not with a key the app enrolls.

Superseded in part by linux-app-runs-agents-natively (2026-11-23): the Linux app runs agents natively like the Mac and Windows apps, with no Docker, no install.sh and no `keys/local.key`.

## Decision
Owner, 2026-11-17. OpenHut ships as an Electron app (`packages/desktop`) for macOS 14+ on Apple silicon (dmg, zip) and for x64 Linux (AppImage, deb). The main process serves the renderer on `app://openhut` and runs this computer's runtime (`packages/runtime`: the server and agentd) with `utilityProcess.fork`. The server runs in local mode (`OPENHUT_SOCKET`): a Unix socket in the app's folder, mode 0600, with no sign-in (`auth-is-local-socket-or-tailscale.md`). The app is a window over this runtime and the ones on computers you add (`app-aggregates-runtimes.md`). On a Mac, agents run in one microsandbox microVM each (`sandbox-module.md`), so the app needs no Docker. On Linux (owner, 2026-11-18) the app always uses gVisor and Docker: on first start it runs the curl install on this computer (the `openhut` container, `openhut-installs-in-one-container.md`) with a key it keeps as `keys/local.key`, and reaches that runtime on `http://127.0.0.1:8787` like any added computer. Remote Linux servers installed by curl stay as remote runtimes, reached over Tailscale with a key the app enrolls. Windows (owner, 2026-11-18): an x64 per-user NSIS installer, with agents in microsandbox VMs on Windows Hypervisor Platform like a Mac (named pipes instead of Unix sockets), built and tested end to end by every release on GitHub's `windows-2022` runner (first run, fence, a chat with a real agent, the `OpenHut.exe --mcp` bridge, a restart); not yet signed (`brain/openhut-gotchas.md`, The Windows app).

## Context
The curl install asked Mac users for Docker Desktop and a privileged container (`openhut-installs-in-one-container.md`), and people who just wanted agents on their own computer had no one-click path. The app also manages servers on the tailnet.

## Why
- One download, no Docker, no root: the app carries `msb` and libkrunfw and the hypervisor entitlement (`brain/openhut-gotchas.md`, The Mac app).
- One codebase: the same runtime runs on a server and in the app; only the sandbox and the auth mode (socket or enrolled key) differ.
- Linux desktops get the same app. microsandbox needed `/dev/kvm`, and laptops with virtualization off in the firmware (or VMs without nesting) couldn't run agents at all; Docker and gVisor (systrap) need no virtualization, and it is the path e2e already tests. Windows gets the Mac's path on WHP, which microsandbox supports natively; WHP is off on many PCs, so the app says how to turn it on.

## Consequences
- Supersedes `openhut-installs-in-one-container.md` for Macs and Linux desktops; the curl install stays the path for Linux servers and for a Mac that already runs Docker Desktop.
- No Intel Macs. The Linux app needs Docker that the user can run (`docker` group); without it the app says "OpenHut needs Docker" and quits. It doesn't install Docker itself (that needs sudo), and the local runtime stays on 127.0.0.1.
- On Linux the local runtime updates like a server (Update all includes it), not with the app; its data lives in the `openhut` container's volume, not in the app's folder.
- Releases are signed, notarized and published by `.github/workflows/desktop.yml` on a `v*` tag (`brain/openhut-deploy.md`): the Mac job, then a Linux job (AppImage and deb on ubuntu-latest) that publishes the draft.
- The Mac and Windows apps download the installer's pinned Linux `claude` CLI for the guest on first run (owner, 2026-11-18: it was 92 of the setup's 252 MB). `pack-backend.mjs` writes `bin/claude-linux.json` (version, sha256, URLs); `main.mjs` copies it from an older version's assets when the hash matches, else fetches `dl.openhut.dev/claude/<v>/linux-<arch>/claude.zst` (zstd -19, 97 MB) and falls back to downloads.claude.ai (294 MB, uncompressed). No internet on first run means the app says so and quits; microsandbox refuses to start an agent whose required mount is missing.
- If the system keychain can't be used and `secret.bin` exists, the app refuses to start and says so, rather than mint a new root secret.
- Closing the window on a Mac keeps agents running; on Linux it quits the app (no tray). VMs outlive the app either way.
- While the app is closed another local program can take 127.0.0.1:8081, and the running VMs would send it their calls (they carry only each agent's own gateway token, never a real key). The server treats a gateway it can't bind as fatal: it logs `gateway.bind_failed`, stops every running agent and exits, and the app's restart backoff tries again. Agents proving the gateway is ours (a challenge signed with the per-agent key) would close the window while closed too, but needs a check inside Hermes and the Claude CLI, so it waits.
