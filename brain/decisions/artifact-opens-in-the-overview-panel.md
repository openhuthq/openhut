---
status: superseded
---
# An artifact opens in the agent's overview panel, not as a second panel

## Decision
Superseded on 2026-12-08 by `right-panel-is-only-for-split.md`.

Owner, 2026-12-08. The agent page has one right panel. Opening an artifact replaces the overview there (the overview closes as the artifact slides in), × closes the panel, and the agent's name pill at the top of the chat shows the overview when an artifact is open and closes the panel when the overview is already showing. There is no separate panel-toggle button. Settings stays a dialog. Switching what the panel shows (overview, artifact, another artifact, shrinking from full width) is instant; only opening or closing the whole panel slides, because two width animations at once read as the layout jumping.

## Context
The overview and the artifact were two panels: opening an artifact closed one and opened the other beside the chat, which felt like the layout jumping. Mocks compared one shared panel, a floating sheet, and Grok Bot's Pages (the page takes over the chat area).

## Why
- One panel whose content changes reads as one place, and the chat moves at most once.
- The name pill already toggled the overview, so a second toggle was redundant.
- Settings has many sections and sub-dialogs; the owner kept it as a dialog.

## Consequences
`AgentView` keeps the overview `Dock` mounted and closed while an artifact is open, so the two animate as one. The artifact keeps its resizable split width and its full-width enlarge.
