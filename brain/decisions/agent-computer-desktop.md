---
status: accepted
---
# The agent's computer is a small desktop streamed over VNC

## Decision
With Browser on, the box runs a real screen: Xvnc (1440×900) and websockify, Openbox and a tint2 taskbar with a Browser launcher and a clock, and agent-browser drives headed Chromium on it. The server relays the screen to noVNC in the app (`plugins/computer`). A person clicks the screen, confirms **Take over**, and the agent is paused until **Hand back**, closing the dialog or 2 minutes without input. The packages are baked into the agent image (`install/agent.Dockerfile`); on Boat an older snapshot installs them once in the chroot.

## Context
Owner, 2026-12-11: chose the light desktop (B) over browser-only (A) and Boat's own desktop (C, Cloud only, untried). Evidence and measurements: https://claude.ai/artifact/6hB8eZCCHkxeFdWTbqb2Fq.

## Why
- Browser-only left a black screen once the browser closed. The taskbar reopens it with one click for 36 MB of memory and 61 MB of image.
- XFCE needs a D-Bus session and xfconf to start in a locked-down box; Openbox and tint2 don't.
- Keypress to pixels is about 21 ms on 1 CPU, against seconds with the JPEG stream.

## Consequences
- The launcher runs `OPENHUT_PERSON=1 agent-browser open`, which points the browser at an allow-all policy for that one command: agent-browser keeps the last policy path it was given, and the agent's next command hands its own back.
- After each agent command that can change tabs, the wrapper brings the agent's tab to the front (`agent-browser tab tN`), so a person never watches a tab the agent isn't using. Its case must not use `:` as a separator: `DISPLAY` is `:1`.
- Chromium's last session is deleted when no Chromium runs, so a box stopped uncleanly doesn't reopen every old tab.
- Chromium runs with `--no-sandbox` (hidden by `--test-type`); the box is the boundary.
