# Runtime weight (measured 2026-11-23)

Full page: https://claude.ai/artifact/E8Pn7oK1o5MvK5qmaY58mx. MB = 10^6 bytes; M measured, E estimated.

- Mac dmg 460 MB (M). Compressed share by part: Claude Code 120.7, Electron 115.9, Hermes source + bridge 70.3, Python packages 67.8, Node 39.4, Python interpreter 26.5, bridge modules 9.5, PGlite 8.5, agent-browser 7.9, app 3.3 (M). Installed 1,274 MB (M). 57 MB of it is shipped `.pyc` (M).
- Windows installer 415 MB, v0.5.0 (M). Native Linux AppImage from PR #381: 513 MB first build, 396 MB after `.pyc`, libpython, Tcl/Tk and Node were dropped (M).
- **Claude Code is needed at run time**, not only at sign-in: `claude-subscription-directsdk` starts `claude` for every Claude reply (`directsdk.py:695,851`; `providers/claude.ts:26-30`). The safe cut is downloading it on the first Claude sign-in (linux-x64 zst 102.2 MB on dl.openhut.dev).
- **Electron as Node** (`ELECTRON_RUN_AS_NODE`) only on Linux: on the Mac the `runAsNode` fuse would let any program run code under OpenHut's signature and macOS privacy (TCC) permissions; on Windows Hermes looks for `node.exe` by name.
- No `.pyc` in the bundle: first Hermes start 3.26 s cold vs 0.87 s (M), once.
- Most big Python packages load on demand at run time (nemo_relay, openai, anthropic, PIL, pillow_heif); a startup import check loaded 78 of 242 MB. "Only imported packages" needs a trace taken while the app e2e runs.
- Targets after trimming (E): Mac dmg ~213–224 MB, Windows ~225–235, AppImage ~246–257, deb ~195–203.
- Remote server today: first install downloads ~1.85 GB and keeps 4 GB+ on disk; the Hermes agent image alone is 1,120.8 MB compressed, ~3.2 GB unpacked (M). A self-contained Debian trixie-slim runtime image is ~650 MB compressed (E), with the same gVisor flags as `gvisor.ts:90-93`.
