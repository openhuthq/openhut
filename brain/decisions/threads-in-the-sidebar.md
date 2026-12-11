---
status: accepted
---
# Threads in the sidebar, main threads for one agent

## Decision
Owner, 2026-12-01.
- **Left sidebar:** Agents on top, one line each (face, name, time; no description). A Threads section sits below them, showing only your threads: ones you started, wrote in, were @-mentioned in, or that have an ask waiting on you. Each row has stacked faces, a title and one status pill (orange Needs you, blue Working, green Done) or the time.
- **Removed:** the thread icon and floating thread card in the chat header.
- **Main threads:** an agent's main thread is that agent's alone. Tagging another agent there, or an agent handing off there, opens a new thread and leaves a "Moved to" note.
- **Archive:** per person. Hovering a row shows Archive, with a 5-second Undo. Show all has a Mine / Everyone switch and an Archived group.
- **Done:** no turn queued or running, no ask waiting, and the last message is an agent's reply, after you last opened the thread.
- **Names:** the first sentence of the first message, cleaned of @mentions and greetings. After its first reply the lead agent renames the thread with `name_thread`. A person's rename always wins.
- **Menus, popovers and pickers:** width fits the content (200–360px), with one-line 32px rows and no descriptions. The @ picker is 320px. This replaces the "Dropdowns" rule in DESIGN.md.

## Context
Threads were hidden behind an icon in each agent's chat header, so work started by routines, webhooks and hand-offs between agents was invisible unless you opened the right agent. Nothing recorded which people were in a thread, so everyone saw every thread of every agent they could use. Research: Devin lists Bots and Sessions separately in its sidebar. Grok Bot gives each bot one chat and gives group chats their own sidebar item. T3 Code archives from the row with Undo and labels finished threads Done. GitHub's and Linear's @ pickers are about 330–340px wide with 32px one-line rows.

## Why
- A bot is one ongoing conversation. Work involving several bots, or work that runs on its own, needs a place outside any one bot's page.
- Showing only your own threads keeps a team's sidebar from filling with other people's work.
- One status style is easier to read than a dot, a spinner and a pill side by side.
- The menus felt long and wide because DESIGN.md required a description line on every option.

## Consequences
- New table `thread_member(thread_id, email, joined_at, seen_at, archived_at, mentioned_at)` and column `chat_thread.title_by`. Migrations are manual on servers.
- Main threads on live servers that already held other agents' replies are moved into new threads by hand during the release, after a `/data/app` backup.
- Full spec and mocks: the "Threads and Bots" artifact (reports/threads-bots in the JakeBox workspace).

## Update, 2026-12-11: step into an agent

Owner, after mocks on the "Sidebar: Bots mode and Threads mode" artifact. Agents and threads in one sidebar got crowded, and the per-agent threads popover in the chat header was hard to find. This replaces the layout above; the data model stays.
- Clicking an agent folds the sidebar into the face rail, and a second sidebar (`app/layout/agent-threads.tsx`) lists that agent's threads: main chat pinned, then Needs you, Working, Done, and **All threads and archived** at the end. "Inside an agent" is just the collapsed state on an agent page, so it is one saved flag, not a new mode.
- The rail switches agents. The open agent's face or the sidebar toggle (⌘\) brings the full list back. A back button next to the toggle was rejected as ugly and too close to it.
- On a phone, an agent opens `/agents/:id/threads`, a pushed page with a row of faces to switch, under the chat page.
- The chat header has no Threads button or popover. The rail and the phone's row of faces follow the sidebar's own order (`shownOrder`).
