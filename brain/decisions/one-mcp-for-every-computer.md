---
status: superseded
---
# One MCP for every computer

**Superseded 2026-11-23** (`agents-change-themselves.md`): the local MCP is gone, with Settings › MCP, the bridge and the runtime's `/mcp`.

## Decision
Owner, 2026-11-19. The app gives one MCP, `openhut`, for this Mac and every computer you added. Settings › MCP shows only Claude Code and Codex commands and an Add to Cursor button, like Craftspace's connect page. It shows no path, no per-computer rows and no "Other apps" row.

## Context
Before this, each computer had its own MCP (`openhut`, `openhut-<name>`, bridge `--computer <id>`), so the tab showed one command per computer.

## Why
"There should not be multiple MCP." One server to add is simpler, and the assistant can pick the computer itself.

## Consequences
- `packages/desktop/src/mcp-fan-out.mjs`, behind the app's `mcp.sock` `/mcp`, lists the local runtime's tools, adds an optional `computer` argument (a name or id) to each, plus `list_computers`. It sends each call to `/c/<id>/mcp`. The runtime's control MCP didn't change.
- The bridge (`bin/openhut-mcp`, `OpenHut.exe --mcp`) always talks to `mcp.sock`, so MCP works only while the app is open.
- The tools come from this Mac's runtime. A computer on an older runtime can reject a tool it doesn't have yet.
