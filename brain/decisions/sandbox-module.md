---
status: superseded
---
# agentd runs agents through one sandbox interface

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): the native sandbox and `OPENHUT_SANDBOX` are deleted; every agent is a Docker container, gVisor when available.

## Decision
Owner, 2026-11-17, revised 2026-11-19. agentd talks to agents only through `Sandboxes` (`packages/runtime/src/agentd/sandbox/sandbox.ts`): `ready`, `create`, `start`, `stop`, `remove`, `exec`, `run`, `list`. `OPENHUT_SANDBOX` picks one of three:
- **gvisor** (Linux servers, the curl install): Docker with `runsc`, a network per agent and the host iptables `AGENT` chain; `ready` fails when the firewall is off.
- **native** (the desktop app on Mac, Windows and Linux, `linux-app-runs-agents-natively.md`): a plain Hermes process per agent from the runtime bundled in the app, running as the user, no image, no VM and no OS sandbox (owner, 2026-11-19: use what's battle-tested, patch nothing; srt was tried and dropped: it only wraps short commands well, and needed its generated Seatbelt profile rewritten for a long-running server, and its Windows mode is alpha). Each agent gets its own home, temp folder, API port, WhatsApp bridge port, browser profile, browser stream port and socket folder, so agents don't collide; the app e2e runs five at once.
- **memory** (dev and tests): no processes, no network.

microsandbox (a libkrun microVM per agent) is deleted.

## Context
The Mac and Windows apps can't count on Docker or a hypervisor: the owner's Windows PC had none, and the 3 GB image made first runs slow. Docker everywhere was turned down for the same reason (Docker Desktop needs a hypervisor, an admin install of about 1 GB and a VM always running). OpenMausBot runs its agents unsandboxed on Mac and Windows; Claude Code uses srt on Mac and Linux. The survey is in `brain/agent-sandboxing-survey.md`; the plan with measurements is the Light Local Agents artifact.

## Why
- Consumer machines want something that works, like Claude Code and Codex; the Mac's kernel is an accepted boundary.
- Keys never enter an agent on any backend: the gateway holds them and checks the grants on every call, so a plain Windows process loses file and LAN isolation, not keys.
- One interface keeps agentd's lifecycle, file and message code the same whichever backend runs.

## Consequences
- agentd proves the fence at start on gVisor only (`packages/runtime/src/agentd/fence.ts`); native and memory report it skipped.
- Browser on native drives a browser the person already has (Google Chrome, Chromium, Edge or Brave) with a profile per agent; without one the toggle says to install Chrome, and nothing downloads (owner, 2026-11-23: "just use what's existing in the computer"). WhatsApp runs Hermes' bridge on Node: the Node shipped in the runtime on Mac and Windows, the app's own Electron (`ELECTRON_RUN_AS_NODE`) on Linux.
- The app tells people at the agent level that local agents run as them and team agents belong on a server (`DESIGN.md`, Where agents run). "Docker when it's there" is the later Strict mode.
