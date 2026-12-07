---
status: accepted
---
# The agent's name opens its Overview; the split panel is only tasks and the browser

## Decision
Clicking the agent's name pill opens the Overview (threads, open tasks, computer preview with an enlarge arrow); there is no separate panel button. With no split panel it docks as a column that stays open; while a split panel is open it floats over the chat and closes on an outside click. The split panel holds only task details and the browser. Threads switch from the left sidebar, never in the split panel. Settings open from the Overview's gear.

## Context
Owner, 2026-12-06, after several rounds (settings popover, info icon, panel button) on openhut #931–#936. Modelled on Claude desktop's side panel behaviour and Grok Bot's panel look.

## Why
One entry point, fewer buttons, and the floating/docked split matches how Claude desktop behaves.

## Consequences
Overview and floating card use 8px radius and open/close motion (`lib/motion.ts`). Docs (`agents.mdx`) describe the name as the way in.

Follow-up (owner, 2026-12-06, #937): the sidebar's + opens Templates directly, with **From scratch** as the first featured card (Chief of Staff no longer featured). New Space is an advanced case and lives in the menu under your picture, not the + menu. A new thread shows only one quiet line, "New thread with <agent>".

Follow-up (owner, 2026-12-07, #939): every ask card uses one option component (`Option`), a soft filled row with no border, in the chat and the Inbox alike; the last row is "Something else", which opens a text box like Claude's question card (no Reply instead, no Later). No inner bands or divider lines in cards. Borders app-wide are fainter (dark: hair 7%, mid 12% white).

- 2026-12-07 (#939): Settings labels the team group "Organization", never the team name (owner asked; a long or odd name read as a heading).
- 2026-12-07 (#939): Chat layout follows the openhut.dev mock: agent replies plain 14px text with the face on the left, other people left with face, name and grey bubble, your own messages right in a bubble with no face. Composer stays ours.
- Gotcha: the demo's Vite sometimes misses edits made with sed -i or python rewrites; if a change does not show, curl the module from :5173 and restart npm run demo.
- 2026-12-07 (#940): A working agent shows its animated face, never a spinner beside it. DESIGN.md keeps generic rules only (no dates, owners or pixel specs per screen).
- 2026-12-07 (owner): No focus rings anywhere in the app; a focused input shows only a darker border.
- 2026-12-07 (owner): Approval cards are three buttons in a row (Allow once, Always allow, Deny) with no "Something else"; Inbox cards link to their chat at the card's top right.
- 2026-12-07 (owner): Dictation is one org setting picking the provider (OpenRouter, shown as OpenHut credits on Cloud, or OpenAI, or Off), on by default with the first connected one. Subscriptions can't transcribe.
- 2026-12-07 (owner): People show their Google picture when they signed in with Google, else initials on a tint; no sprite avatars.
- Gotcha (2026-12-07 release): a Cloud org's computer updates on wake only when it is 2+ releases behind; one release behind waits for its next idle pause, so smoke-test a fresh release on a new test org or after the org idles.
