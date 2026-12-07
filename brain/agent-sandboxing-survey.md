# Agent sandboxing survey (2026-11-17)

How other agent products isolate agents, and what OpenHut needs. Full notes with every source were in a research pass on 2026-11-17; this is the summary. Decision: `decisions/sandbox-module.md`.

## Recommendation
- **Linux servers:** Docker + gVisor (`runsc`) + host iptables, gVisor required. systrap needs no KVM, so it works on a VPS ([gVisor platforms](https://gvisor.dev/docs/architecture_guide/platforms/)).
- **Desktop (2026-11-19):** native. A Hermes process per agent from the runtime in the app: inside srt (Seatbelt) on the Mac, a plain process on Windows until srt's Windows mode leaves alpha. microsandbox is gone. See `decisions/sandbox-module.md`.
- **Fallbacks:** the `docker:dind` curl install on a Mac with Docker; WSL2 on Windows.
- **Don't build** an Apple `container` backend (no egress filtering, macOS 26 only) or a Seatbelt/bubblewrap one (agent and Chromium on the host; Goose shipped an opt-in one and removed it in a cleanup with no stated reason, [PR #10900](https://github.com/aaif-goose/goose/pull/10900) only edits a blog post, so it is no evidence against Seatbelt).
- **When two backends hurt:** a bundled Linux VM running the server stack, or NVIDIA OpenShell, which has OpenHut's shape and already runs Hermes ([architecture](https://docs.nvidia.com/openshell/about/architecture.md)).
- **Next gain:** keep the model key out of the sandbox with a placeholder the gateway swaps.

## Products, one line each
- **OpenClaw:** agent on the host; Docker sandbox for tools only, off by default; keys readable by the agent; many 2026 incidents ([sandboxing](https://docs.openclaw.ai/gateway/sandboxing)).
- **DuskBot:** correction to our notes, it uses no microVMs. Its "Local VM" is a Docker, Podman or Apple `container` desktop; engines run on the host; the bubblewrap box with a public-only proxy is Linux cloud only; VPS desktops use gVisor and a host fence ([bot-box.md](https://github.com/DuskBotAI/duskbot/blob/7791c1f06691a47e8ddf057e9fc34ff191746797/docs/bot-box.md)).
- **DuskBot (re-read 2026-11-18):** runs Hermes as an ACP engine (`hermes acp`) from the user's own install, unboxed on Macs. On Linux VPS/cloud each engine process gets a bubblewrap box (mount/pid/net namespaces, 34-syscall seccomp deny, about 5 ms and 3 MB each), a loopback CONNECT proxy that refuses private ranges, and a per-process token the broker swaps for the real key via `*_BASE_URL`. No VM image ships to users.
- **Grok Bot (xAI):** one Firecracker microVM per user, shared by all their Bots ([security FAQ](https://docs.x.ai/grok-bot/security-faq)).
- **Hermes Agent:** host by default; its own SECURITY.md says wrap the whole process when input is untrusted, which OpenHut does ([SECURITY.md](https://github.com/NousResearch/hermes-agent/blob/main/SECURITY.md)).
- **Hermes multiplexing (checked 2026-11-18, main 3b421578):** one gateway now serves every profile by default, with per-profile config, memory and keys; a gateway per profile needs `--force` or `gateway.standalone`. It is still one OS process and one disk. `hermes egress` (iron-proxy) injects keys for remote sandboxes.
- **Grok Bot:** all of a user's bots share one Firecracker VM, and xAI says outright that bots are not a security boundary.
- **NanoClaw:** agent in a container per session, credential proxy, egress open unless locked down ([SECURITY.md](https://raw.githubusercontent.com/qwibitai/nanoclaw/main/docs/SECURITY.md)).
- **Claude Code, Codex, Cursor, Gemini CLI:** agent on the host, commands in Seatbelt or bubblewrap behind a proxy allowlist ([srt](https://github.com/anthropic-experimental/sandbox-runtime/blob/0bbebed0aa9a8e628dc4df8bc30293550a1988eb/README.md)).
- **Claude Cowork (re-read 2026-11-18):** one Linux VM (Virtualization.framework on Mac, HCS on Windows); the agent loop and local MCP servers moved to the host because a failed VM boot made Cowork unusable. Inside the Mac VM each session appears to get its own user and an srt bubblewrap+seccomp box (third-party teardown, not confirmed by Anthropic). The VM bundle is 9–12 GB, fetched on first use with no resume, the top user complaint. Keys stay in the host keychain; a proxy only passes the session's own token ([Anthropic](https://www.anthropic.com/research/how-we-contain-claude), [teardown](https://pluto.security/blog/inside-claude-cowork-how-anthropics-autonomous-agent-actually-works/)).
- **srt (sandbox-runtime):** bwrap on Linux can wrap a whole long-running process tree; Chromium then needs `--no-sandbox`, Ubuntu 24.04 needs `apparmor_restrict_unprivileged_userns=0` or a profile, Node ignores `HTTPS_PROXY` without `NODE_USE_ENV_PROXY=1`, and file rules are fixed at wrap time.
- **Docker Sandboxes (`sbx`):** microVM per sandbox, host proxy, credentials injected ([security](https://docs.docker.com/ai/sandboxes/security/)).
- **OpenHands:** agent server in Docker per conversation, no egress allowlist.
- **Meta Muse:** cloud VM per user, a separate agent approves all egress.

## Open items
- `runsc` systrap inside a libkrun or Lima guest (works in Docker Desktop's VM).
- RAM and start time of a microsandbox VM against a gVisor container for the Hermes image.
- Whether Hermes's `execute_code` runs in its Docker backend or on the host (its docs disagree).
- Apple `container`: LAN reachability by default. gVisor CVE-2026-96812 seen only on an aggregator.
