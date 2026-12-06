# Design

How the dashboard (`packages/app`) looks and why. The look lives in the shared components in `packages/app/src/components/ui/` (Tailwind and cva variants over Base UI) and the tokens in `packages/app/src/index.css`; this file is the rules behind them.

## Buttons

Status: in the code since 2026-11-13.

### Why the bordered white button goes

The old secondary was a white fill with a grey border and black text. The border existed only because the fill matched the card behind it, and next to an input it read as a second field. The brand is monochrome (`--primary` is ink black), so "primary-coloured text, no border, white fill" would be a plain label with nothing to say it can be clicked. The secondary instead gets a fill that differs from every surface: `--soft` (black at 6%). It reads as a quiet grey chip on the canvas, on cards and in dialogs, and needs no border.

Rejected: adding an accent colour so borderless accent text could carry the secondary. It rebrands a deliberately monochrome product to fix one button.

### Four tiers (owner, 2026-11-18)

Every labelled button is one of four tiers, loudest first. Pick by what the action does for the row or view, not by where it sits. Red is a tone over tiers 1 to 3, never a fifth tier.

| Tier | `Button` | Looks like | Use for |
|---|---|---|---|
| 1 Primary | `variant="primary"` | ink fill, white text | the one commit of a layer: Test and connect, Add, Start again, New agent |
| 2 Secondary | `variant="secondary"` | `--soft` grey fill | what a view or row needs next outside Settings rows: Update, Restart to update, Download, Try again; and Cancel |
| 3 Ghost | `variant="ghost"` | surface background (transparent), ink text, soft fill on hover | every Settings row action (owner, 2026-11-26): Edit, Set up, Sign in, Add key, Connect, Manage; and Show folder, Check now, Refresh, Copy, I've installed it; red text (`danger`) for Remove, Disconnect |
| 4 Text | `variant="text"` | coloured text only, no padding or fill, hover underline | a quiet way onward: Show all N, + Add, 2 connected ›, Edit beside a value |

Icon-only buttons sit outside the tiers. They are ghost squares, ink by default. Delete's trash is red at rest and Stop/Start are tinted (rule 13). The test for 2 against 3 is state: a row that still needs setting up gets a secondary; once it's set up, its action drops to ghost so the rows that need you stand out. Settings rows are the exception (owner, 2026-11-26): every row action there is ghost, set up or not, and the row's note carries the state. Tier 4 replaces the hand-styled `variant="bare"` text buttons (`connections-view.tsx` "N connected", `agent-connections.tsx` "+ Add"). Settings page by page: see the table under "Settings, by tier".

### Variants

| Variant | `Button` | Rest | Hover | Use for | Never for |
|---|---|---|---|---|---|
| Primary | `variant="primary"` | fill `--primary`, white text | fill `--primary-hover` | the one action the view exists for: create, save, connect, allow | navigation, row actions |
| Secondary | `variant="secondary"` | fill `--soft`, text `--ink`, no border | fill `--mid` | every other action that should look like a button: Cancel, Chat, Stop/Start, Retry, external links, labelled Copy | destructive actions |
| Ghost | default | transparent, text `--ink` | fill `--soft` | row actions, toolbar actions, the close X | the only action in a view |
| Danger | `variant="danger"` | transparent, text `--fail` | fill `--fail` at 8% | the trigger of a destructive action | anything not behind a confirm |
| Danger fill | `variant="destructive"` | fill `--fail`, white text | same, slightly darker | only the final button of a confirm whose action loses data for good (Delete agent, Delete connection) | everywhere else |
| Icon-only | `size="icon"` or `"icon-sm"` | square, transparent, icon in `--mute` | soft fill, icon in `--ink` (red with `danger`) | Close, Toggle sidebar, Rename, More (⋯), Send/Stop, and the one repeated action of a table row | any action without a universally known glyph |
| Link | `a`, `variant="link"` | underlined, inherited colour | none | an action inside a sentence | standalone actions |
| Overflow menu | `DropdownMenu` | ghost icon trigger (⋯) | `--tint` highlight | two or more rare actions in a header | a single item, or the primary |

All variants share: active `scale(.96)`, the global 2px focus ring (shown only once Tab is pressed; a click hides it again, and typing never brings it back), disabled at 50% opacity with no hover change.

Two sizes. 32px (default) in page headers, dialog and popover footers, empty states. 28px (`sm`) inside cards, rows, tables, inline forms, setup steps and chat. Both use 14px text. The 32px composer send button (`variant="send"`, radius 10px) is the only exception.

### Rules

1. A layer (page, dialog, popover, open inline form) has at most one primary.
2. A row never holds a primary. Row actions are ghost `sm`.
3. Every button in one toolbar has the same anatomy: all icon + label, or all label only.
4. Header buttons are icon + label. Row, footer and inline-form buttons are label only, except the external-link and copy icons.
5. Icon-only is for Close, Toggle sidebar, Rename, More, Send/Stop, and a table row's single repeated action (trash to remove a person, × to take a connection off an agent), so a long table isn't a column of the same word. Each has `aria-label` and `title`.
6. An action is red if and only if it opens a confirm, and it gets a confirm if and only if one click cannot undo it.
7. The trigger is red text. The button inside the confirm is red fill only when the action loses data for good (Delete an agent or a connection). An action that can be done again (Remove a computer, whose agents move back here; Disconnect a model) keeps red text on the surface's background in its confirm too, no fill (owner, 2026-11-18). Red fill appears nowhere else.
8. A copy button confirms in place: `CopyButton` swaps its icon for a checkmark for 1.5s, no toast. Only a failed copy toasts.
8. On the page that manages an object (agent, connection), Delete is visible in the header, last, after a separator.
9. On a page that is not for managing the object (chat), destructive actions live in the ⋯ menu, last, after a separator, in red.
10. A header shows at most three buttons. A fourth sends everything but the primary and one secondary into ⋯. A ⋯ menu holds at least two items.
11. The trash icon means the thing is gone for good (Delete, Remove a person). Disconnect, Revoke and Unlink never use it.
12. Dialog footers: Cancel (secondary) left, the committing action (primary or danger fill) rightmost.
13. A state toggle (Stop/Start) is one button named for what it will do, with a swapping icon. As an icon in a header its glyph is tinted for what it does (owner, 2026-11-18): Stop in `--hue-red` (owner, 2026-11-27, was amber), Start in `--hue-green`.
14. A button that fires a mutation is disabled while it is pending. One that waits on an outside service also changes its label to "Connecting…".
15. Actions inside a sentence are links, never buttons.
16. **Banned: confirming in a popover** (owner, 2026-11-18). A confirm never floats over the trigger. A small action (an icon in a header, a row's pill) confirms in place, as Settings › Computers does: the trigger turns into a grey Cancel and a red action pill where it stood (red text, no fill, unless rule 7 calls for the fill), the line under it says what happens, and Esc or a click elsewhere cancels (`useConfirming` and `ConfirmIcon` in `components/confirm-button.tsx`). Where the line can't fit beside the pills (the agent panel), the status line under the name says it instead. Bigger destructive actions keep the `AlertDialog`.

### What changes, by page

| Page | Control | Before | After |
|---|---|---|---|
| Everywhere | Cancel, and every secondary button | white, grey border | soft grey fill, no border |
| Everywhere | confirm dialog action | white, bordered, red text (same as its trigger) | red fill |
| Everywhere | ghost buttons (close X, sidebar toggle, row actions) | no hover state | soft fill on hover |
| Everywhere | labelled copy chips (Copy SQL, Copy manifest) | mono bordered chip | secondary `sm`; a chip that shows the copied value stays |
| Agents | Copy prompt | primary (second primary on the page) | secondary |
| Agent | Chat | white bordered | secondary |
| Agent | Stop / Start | white bordered, amber or green text | secondary, no colour |
| Agent | Delete | white bordered, red text | red text, no border |
| Agent | skill Edit / View | bordered `sm` | none: the whole skill card opens it (2026-11-14) |
| Agent | channel Set up / Edit, Disconnect | `btn row` 30px | ghost `sm` 28px, Disconnect red |
| Chat | Clear | visible ghost button | "Clear chat" in the ⋯ menu |
| Chat | Delete agent | not on this page | red item in the ⋯ menu, same confirm as the agent page |
| Chat | Settings | ghost 28px | ghost 32px, stays visible |
| Chat | composer Stop | white with ink border | ink fill, white square |
| Chat | "Open agent settings" (empty state) | secondary | primary, labelled "Settings" |
| Connection | Delete | white bordered, red text | red text, no border |
| Agent | Connections | a checkbox per connection | only the agent's connections, × to remove, an Add menu for the rest |
| Connection | Remove (grant) | black word | × icon |
| Admin | row Set up / Edit / View | `btn row` 30px | ghost `sm` 28px |
| Admin | inline Cancel | white bordered beside a white bordered input | soft fill |
| Admin | Update now | primary `sm` (a second primary when a form is open) | secondary `sm` |

### Settings, by tier

Today every Settings action is a secondary pill, so Sign in and Manage look the same. Target:

| Page | Button | Today | Tier |
|---|---|---|---|
| General | Show folder | secondary | 3 ghost |
| General › Updates | Check now | secondary | 3 ghost |
| General › Updates | Download, Restart to update, Update | secondary | 2 secondary |
| Computers | Update (computer row) | secondary | 2 secondary |
| Computers | Remove (opens the confirm) | secondary | 3 ghost, red |
| Computers | inline confirm Cancel / Remove | secondary / destructive | 2 secondary / 3 ghost, red (no fill: a computer can be added again) |
| Models › provider | inline confirm Cancel / Disconnect | secondary / destructive | 2 secondary / 3 ghost, red |
| Computers | enrolment Try again / Remove | secondary / secondary | 2 secondary / 3 ghost |
| Models | Sign in, Add key (not set up) | secondary | 3 ghost (primary while nothing is connected) |
| Models | Manage (signed in or connected) | secondary | 3 ghost |
| Models › provider | Refresh models | secondary | 3 ghost |
| Models › provider | Disconnect / Sign out (opens confirm) | secondary | 3 ghost, red |
| Models › provider | Show all N | secondary | 4 text |
| Models › key form | Cancel / Connect | secondary / primary | 2 / 1 |
| Models › sign-in | Copy code / Open host | secondary / secondary | 3 ghost / 2 secondary |
| MCP | Copy (command, path) | secondary | 3 ghost |
| Admin | Edit, Set up | secondary | 3 ghost |
| Apps | Connect | secondary | 3 ghost |
| Settings | Back, Close | icon | icon (ghost) |

Outside Settings the same test holds: agent panel channels "Set up" is secondary until set up, then "Edit" is ghost; "+ Add" and "N connected ›" become text.

### Code

Every variant and size is in `components/ui/button.tsx` (`buttonVariants` for links styled as buttons). A destructive trigger is `ConfirmButton`, which opens the `AlertDialog`; overflow menus are `DropdownMenu` with `DropdownMenuItem variant="destructive"`.

### Menus, popovers and pickers (owner, 2026-12-01, shadcn)

Measured against shadcn's Select and DropdownMenu (new-york): one-line 32px rows, nothing but the option's name.

1. A picker whose trigger is a field is the field's width: it opens below, start-aligned, never wider (New agent's Model, Harness, Runs on and Access, a permission, webhook Threads, a connection's Who can use it). A picker opened from a full settings row (Setup › Model, Harness, Runs on, Who can use it, Archive idle threads) hugs its content (200–280px) and aligns to the row's right edge. The Model menu's OpenRouter submenu is 280px.
2. An action menu (⋯, the You menu, long-press) hugs its content, 160 to 280px.
3. Rows are one line: 32px (44px on a phone), 14px text, 16px muted icons, 8px gap, 8px side padding, 6px radius, a tint on hover. Rows in a list sit 4px apart, the standard everywhere (owner, 2026-12-06). The check sits on the right in a 16px slot that stays when the row is unchecked, so nothing moves; checkbox menus too.
4. No sentences in rows. A muted 12px detail after the name is allowed only when it is data that tells options apart (an email, a provider, "Offline", a count, a price), three words at most. No descriptions, no footer helper lines; a hint that prevents a mistake goes under the field, outside the menu.
5. Group labels only when there are two or more groups, 12px muted, with a hairline between groups. Never a title that repeats the field's label.
6. One shell: 4px inset, 8px radius, hairline border, card background, `shadow-menu`. Popovers use the same shell with 12px padding, 240 to 320px wide.
7. Triggers are the secondary button at `sm`: soft fill, no border, chevron pinned right, text truncates. Pickers in one form share one width. A settings row that opens a picker (Setup › Runs on) is the trigger itself, with the value and chevron on the right.
8. A ⋯ menu holds two or more items; with one, it is an icon button.

In code: `menuPopupClass` (action menus), `FIELD_MENU` (field pickers), `ROW_MENU` (settings-row pickers, `MenuCard row`), `menuItemVariants`, `MenuCheck` and `DropdownMenuCheckboxItem` in `components/ui/dropdown-menu.tsx`; `MenuCard` and `Choice` in `components/kit.tsx` build every value picker; `PopoverContent` in `components/ui/popover.tsx`; `ComboboxContent` in `components/ui/combobox.tsx`; and `PickList` in `features/threads/components/mention-picker.tsx`.

### Person avatars (owner, 2026-11-26)

Every person, everywhere (People, the sidebar, chat, Access, New agent, Telegram), is `PersonFace` (`components/custom/person-face.tsx`), never a hand-made circle or initials: a sprite drawn by `spriteFace` (`lib/sprite-face.ts`) from the email, so a person looks the same on every screen (owner, 2026-11-27). Sprites are little spirits made of an element (water drop, leaf, flame, cloud, star, pebble, snowball, sprouting seed, bubble, crystal) with tiny arms, some holding a matching item, in the agents' own style: saturated swatch colours with their shades, the 3px ink outline, white highlights, the same eyes, mouths and blush, on a light tint of a contrasting swatch. They have no hair, skin or animal features, so a face never says anything about gender, race or religion, and no costume hats, so a person never looks like an agent.

People faces (owner, 2026-11-27): a person must never be mistaken for an agent, and a face says nothing about gender, race, religion or culture. Drawn humans failed every way: coloured faces read as aliens, detailed faces as creepy, hairstyles as boy or girl, so people are sprites, never humans or animals.

### Tabs and filters (owner, 2026-11-26)

Tabs and filters use the line style by default (shadcn's `line` tabs, https://ui.shadcn.com/docs/components/base/tabs#line): words on no background, `--mute` at rest and `--ink` on hover and when picked, with a 2px ink line under the picked one. This is `ToggleGroup`'s default variant. The grey segmented control (`variant="segmented"`) is kept only for choosing a value inside a form (a person's role, how a connection signs in). A list that has a filter doesn't also get a search field unless it can grow past a few dozen rows.

### Checks before merging UI

- Labels, buttons and titles are short words, never sentences, and don't repeat the agent's name: "Delete", "What it does", "Memory", not "Delete Ops" or "What Ops does" (owner, 2026-11-27). The name goes in the `aria-label` ("Delete Ops"). Drop helper lines under a title or a field unless they prevent a mistake; the one place for a full sentence is a confirm's consequence line ("Delete Ops? Its chats, memory and skills go with it.").
- Pickers in one form share one fixed width; content left-aligned, text truncates, chevron pinned right.
- No layout shift: choosing an option, toggling a mode or adding items never changes the size of the row, card or popover (reserve check/icon slots, keep one-line subtitles).
- Loading never shows an empty state: while an agent or a thread loads, the panel and the composer hold their place as empty shapes, and "nothing here yet" copy waits until the data says so. The panel's browser preview appears only once a page is on screen.
- A preview shows the real state (the Access row shows exactly the picked people), never placeholders.
- One line of help at most; prefer a sensible default over explanatory text.
- No shadows, no nested borders.
- Popovers keep their side and size while open.
- One button per action on a screen — no empty-state button that repeats a header button.
- Moving between views inside a dialog swaps content; the dialog never closes and reopens. A dialog family (Settings and its Apps, Add a computer and its steps) renders one `Dialog` whose children change with the route; a dialog opened from inside another opens on top of it.
- Esc steps back one view before it closes anything: on a sheet inside a dialog (an app's connect sheet, a Models step) it clicks the view's back control (`data-back`) and returns to the list; only at the top view does it close the dialog. A dialog on top of another (Add key over New agent, Add a computer over Settings) closes alone.
- One icon per concept, same set, size and stroke everywhere: Hugeicons; a device is `deviceIcon` / `DEVICE_ICONS` from `lib/computers.ts` (laptop, server, browser, phone) in the Settings nav's blue, 20px in rows.

### Known trade-off

A ghost button at rest is bare text. In a row ("Set up", "Remove") that is the convention and the hover fill confirms it, but it is the weakest affordance in the system. If rows test badly, promote row actions to secondary `sm` rather than bringing the border back.

## Icons and type

- Every UI icon is Hugeicons (`@hugeicons/react` + `@hugeicons/core-free-icons`, free stroke set) through `components/icons.tsx` and `status-badge.tsx`; brand marks for other apps stay in `brand-icons.ts`. Don't hand-draw an SVG icon (owner, 2026-11-14). Computers too are plain line icons: a laptop for This Mac, a server for a Linux computer, a plus for Add a computer (owner, 2026-11-17).
- Statuses in a list are Linear-style circle icons, not coloured dots. The shape carries the state, so it reads without colour: running `Loading02Icon` (amber, spinning, so every status keeps the circle shape), done `CheckmarkCircle02Icon` (green), nothing to do `CircleIcon` (grey), skipped or paused `DashedLineCircleIcon` (grey), failed `CancelCircleIcon` (red). They live with the badges in `status-badge.tsx` (owner, 2026-11-15).
- Text is 14px across the app, sidebar included. Only small labels and counts (12px), code and tool-call chips (12.5px) and headings differ.

## Agent page

Status: in the code since 2026-11-14.

- The avatar stays large (64px) with the name beside it at 18px, in a tight row: 10px above it, 12px between avatar and name, 10px before the two columns (owner, 2026-11-16, chosen over moving both into the breadcrumb).
- Two columns on top that end on the same line: Instructions stretches to the rail's height (the preview text is absolutely placed, so long instructions never make the row taller). Skills sit below, full width.
- No scroll box inside the page. A nested scroller ended below the fold, trapped the wheel and, with classic scrollbars, put a 15px track inside the box's border. If a list is too long, fold it, don't scroll it.
- Skills are the Agents page's grid of tile `Card`s, so every card has the same width and a two-line description. A segmented filter (All / Learned / Built in, Learned selected) sits in the section head, and 12 cards show until "Show all" (12 fills 1, 2, 3 or 4 columns evenly).
- A skill's icon: a learned skill gets the ink sparkle tile; a built-in one gets the brand mark when its name starts with a brand in `brand-icons.ts` (github, google, claude), else the Hugeicon for its Hermes category, the folder in `skill.path` (`skillIcon` in `icons.tsx`), else the bolt.
- Memory is one row in the facts box ("5 entries · Manage") that opens a sheet with one list of everything the agent saved, people first.
- Detail that belongs to one thing on a page (an agent's memory) opens in a `Sheet` (`components/ui/sheet.tsx`): the same Base UI dialog as `Dialog`, pinned to the right edge, full height, 560px, sliding in 2.5rem with a fade over 200ms and a light blurred backdrop, like shadcn's Sheet. Which sheet is open lives in the URL.

## Chat (owner, 2026-12-06)

Status: in the code since 2026-12-06. Readability target: ChatGPT; cards and inline icons from Grok Bot.

- Your messages sit on the right in a dark bubble (ink in light mode, a soft grey in dark mode), radius 12px with a 4px bottom-right corner, 14px text, no face. Someone else's message sits on the left like an agent's: their face (28px), their name above, a grey bubble with a 4px top-left corner (owner, 2026-12-07, the openhut.dev mock). Agent replies have no bubble: plain 14px text, like the sidebar (owner, 2026-12-07).
- Agent text has no bubble: plain 16px text on the canvas, one 768px column that the composer shares, 28px between turns.
- Panels: the chat and the right panel are white with 1px hairlines on both sides of the chat (chosen over a white chat floating on grey).
- The tab's favicon is the agent's face without its coloured square behind it.
- The message list reserves scrollbar space on both sides (`scrollbar-gutter: stable both-edges`), so its centred column keeps the composer's left edge; without it the scrollbar shifts messages half its width left.
- One card shell for every card in a thread (`components/chat-card.tsx`): one bordered card, 8px radius (the Radius rule), no shadow, header (state tile, title, coloured status line) in a band of ink 3% over `--card` when a body follows, markdown body, footer with actions under one hairline (no tint; secondary buttons are `--soft` fills, no border). A table in a card runs the card's full width with hairline rows only: no border, no corners, no header fill, number columns right-aligned with their header. Never a box inside a box.
- Questions use one ask card in both the chat and the Inbox (agent face, the question, options as rows with hints, Reply instead / Later). Never build a second ask card style.
- Markdown renders everywhere people read text (`components/markdown.tsx`): messages, card titles and bodies, ask details, task details. Links to known apps show as a chip with the app's icon.
- The browser tab shows the open agent's face as its icon, with a dot when that agent needs you.

## Tasks

Status: in the code since 2026-11-29 (owner). Screens: the "OpenHut Tasks" artifact.

The agent keeps its own task list through its tools; people look, leave notes, and cancel or reopen. A pull request is part of its task, the way GitHub links pull requests to issues.

- **Where.** A checklist icon in the chat header, beside Browser, opens the list in a popup (`FloatingCard`: 360 by 520, 12px from the edge under the header, Esc or × closes it). A red dot and "Tasks · 1 needs you" when a task waits on someone; nothing otherwise.
- **List.** "Tasks · 7 open" (12px muted) and ×. Groups are full-width `--soft` bands (32px, 8px corners, 13px medium name, muted count, chevron on the right), all open by default, folded ones remembered per agent: Needs you, In review, In progress, To do, Done this week; older done and canceled tasks behind one "Show N older" row. Rows sort by last change, newest first: the state circle, the title, a chip per pull request (GitHub's icon coloured by state, `#812`; no checks dot), the age. A task that needs you shows its one-line reason under the title. Clicking a row closes the popup and opens the task in the split pane (`?task=<id>`).
- **Split pane motion.** Every split (tasks, artifacts, PDFs) opens by widening from 0 in 200ms and closes in 150ms on `cubic-bezier(0.2, 0, 0, 1)` while the chat narrows with it; the content keeps its final width, so nothing reflows mid-slide. No animation under reduced motion (`lib/motion.ts`).
- **Detail.** In the split pane. Breadcrumb "Tasks › title" ("Tasks" closes the split and opens the popup), "2 / 9" with ↓ ↑, ⋯ with Cancel task or Reopen, ×. One column: the title (22px), state · "Added by Dev yesterday · from #general", the description, Pull requests (state chip, a 16px checks slot, ↗ on hover), then Activity, laid out like a GitHub pull request timeline (owner, 2026-11-30): one thin line down the left; each event is a compact row with a 32px badge on the line holding the event's icon (plus for added, the state icon, the pull request icon in GitHub's green, purple or red, the tracker's mark), then a 16px face, the actor in semibold, the action and the time muted ("Moved to In review" has no actor, since only a pull request moves a task there); each note is a full-width bordered card with a header bar (20px face, name, an "Agent" badge for agents, "commented 4h ago") over its markdown body; and "Leave a note…", whose send button stays faded until there is text, closes the line. The actor's face is never the badge. Over 760px wide, Pull requests and State move to a right column.
- **Chat.** One card per reply lists the tasks it changed ("Added a task · In progress", "In review · #812"); a click opens that task in the pane.
- **Setup.** General › Abilities has "Tasks · 4 tools", a view with Back listing them in plain words.
- **Empty.** "No tasks yet" and "Dev adds tasks as it works." with the calm hut.
- **Tasks board.** `/tasks`, from the kanban button in the sidebar's bottom row, beside Apps and Settings. Header "Tasks" with a filter icon (one agent or all); no search and no summary row. Needs you always shows, even empty, and its count turns the warning colour when anything waits; To do, Working on it, In review and Done (7 days) show only when they have tasks. As on Linear, each column is a full-height 312px lane (6px corners, the `sidebar` colour, 12px gap; the board scrolls sideways when they don't fit) and its header (state mark, label, count) sits on the lane. Every card is the same size and one step lighter than its lane (white with a soft shadow in light), no border, 4px corners, 12–14px padding, about 100px tall: face, name, "· 1h" and the state mark, then the title, 14px on 20px, held to two lines. Groups of faces anywhere use `AgentFaces`: side by side, none hidden, the agent's name on hover. Clicking a card opens `/tasks/<task>`: a full page whose top bar is "[icon] Tasks / <title>", with Tasks leading back; the body is the task detail. Read-only: no create, no drag. One `GET /api/tasks?state=…` without `agent` feeds it.

## Inbox

Status: in the code since 2026-12-04 (owner). One list of everything that waits on you, at `/inbox`, first in the sidebar with its count.

- **One open card.** A 592px column; one card is open on `sidebar` (16px corners) and the rest are 56px lines: an app ask shows the app's logo or the ask's icon, the title and the agent's face; a card from an agent (`send_card`) shows only the agent's face on the left and the title. The body under the line is full width. Answering opens the next one. Cards keep their place while the page is open, and new ones join at the end.
- **A card is one plain question** (owner, 2026-12-06). The agent's face and one question a person understands, a line of why, then the answers. No app logo, no task line, no ticket or PR ids in the card. When the agent gives each option a hint, the card is one 8px box: the question in a header band (ink 3% over `--card`, 24px face, 15px semibold title, the why under it), then the options as full-width rows split by hairlines (14px medium answer, one 13px muted line of what happens if you pick it, 12px 16px padding, a tint on hover), then a hairline and the Reply instead / Later footer; never a bordered box inside the card (owner, 2026-12-06), with a small blue **Recommended** pill (hue-blue text on a 14% tint) on at most one; without hints they stay pills, the first one black.
- **Every card can be finished there.** Under the answers, words, not icons: **Reply instead** on the left, **Later** on the right with a menu of Tonight, Tomorrow, Monday and a muted **Dismiss** last. Outside the Inbox a card shows **Reply instead** and **Dismiss**.
- **Undo.** An answer closes its card in 240ms and waits 5 seconds behind one dark pill at the bottom: the agent's face, the exact reply ("You: Merge it.") and **Undo**. Nothing is sent before that. A refused answer brings its card back, open, with the reason.
- **Empty.** Linear-calm: three faded, still ask cards with your agents' faces and a done check, then "Nothing needs you right now" (15px medium) and one muted line, about a fifth of the way down; a 150ms fade in, nothing else (owner, 2026-12-06: calm and SaaS-like, no scene).

## Routines

Status: in the code since 2026-11-20 (owner). Screens: the "OpenHut Routines" artifact. Reviewed by UI, product, SRE, over-engineering and security reviewers to zero comments.

The agent owns its routines; the person looks (owner: "preferably the user would not interact with them"). No duplication, no yapping, concise, playful.

- **Panel.** One row under Skills: a clock icon, "Routines", and what's coming up ("3", "None yet"); stopped ones add "· [red dot] 1 stopped" (dot and ink text, never red text).
- **Dialog.** The Memory dialog's split layout. Header: face and "Routines", nothing else. Left: only what's coming up (no Done list), each a status circle (grey; amber spinner while running; red cross when the last run failed or it stopped), the name and one muted line: the next run ("Tomorrow at 10:00"), "Last check failed" or the stopped line. Right: the name over one line, "Weekdays at 10:00 · [brand glyph] #finance · until Dec 20"; the plan in the agent's own words beside its 28px face, no label; then, once it has run, "Last time · Today, 13:45" and what it said in the plan's column. No run history: a log is overkill. A failed run's text is neutral ("No answer in time."), with a red cross before it and ink text, since it sits beside the agent's face.
- **Actions.** Footer: "Want it different? Tell Dev." (a link inside a sentence) and one red **Stop** that confirms in place ("Dev won't run it again."). A stopped routine says "Want it running again?" and its button is **Clear** ("Takes it off the list."). No pause, no edit form, no "who asked".
- **Empty.** "No routines yet", nothing more. No example prompts: the agent sets them up, the person doesn't.

## The App

Status: in the code since 2026-11-17. Surface values are DuskBot's Daylight skin (`styles.css`, `[data-skin="daylight"]`), its Settings sheet (`styles/settings.css`) and Connect apps (`connect-apps.css`), translated to our tokens in `index.css`.

### Dark theme (owner, 2026-11-29)

Settings › Appearance picks System (default), Light or Dark, saved per browser (`lib/theme.ts`, `localStorage` `theme`); a script in `index.html` sets `data-theme` on `<html>` before first paint. Every colour is a token in `index.css`, redefined under `:root[data-theme='dark']`: neutral near-black, never pure black (chat `--canvas` #161616, raised `--card` #1f1f1f, `--sidebar` #0e0e0e), light-on-dark alpha for hover, picked, soft and hairlines, `--ink` #f5f5f5. Values: see **Colour palette**. The primary turns light, so text on it is `text-primary-foreground` and text on an ink fill is `text-card`, never `text-white`. `--raised` is the picked pill in a segmented control (white in light, lighter grey in dark). Shadows can't be retinted through tokens (Tailwind inlines them), so in dark floating surfaces get a hairline ring from `index.css`. Agent faces, brand logos, the hut and status colours keep their colours. Use the `dark:` variant only where a light rule would glare (the composer's ink border on focus).

### Direction: playful identity, calm chrome

DuskBot's look (owner, 2026-11-17). Text and chrome are calm: ink text at a few sizes, small sentence-case titles, grey pill actions, white and light-grey surfaces, faint hairlines, no shadows except floating surfaces, no display font, no uppercase labels, no mono body copy. Personality comes from the things that identify something: agent faces, full-colour brand logos, status dots.

### Colour is for identity, not decoration

Owner, 2026-11-17, after a fully coloured pass read as too much.

- Colour only for identity: brand logos (Slack, Telegram, Discord, Gmail, Claude, OpenAI, every app in Connections), agent faces, status dots (green running, amber starting, red failing, grey off). The Claude sparkle beside a model name is a brand mark and stays.
- Actions are plain: Stop/Start, Clear chat, Delete and every other icon button are 16px Hugeicons in ink at 1.6 stroke, 28 to 32px hit area, hover fill only. Two exceptions carry colour at rest (owner, 2026-11-18): Delete's trash is `--fail` (destructive red), and Stop/Start are amber/green as in rule 13. Every other icon button stays ink.
- Settings icons carry one soft tint each; everywhere else colour is identity only (owner, 2026-11-17). In the Settings nav and Settings rows each line icon's stroke takes one calm hue from the `--hue-*` tokens in `index.css` (about 65% of the bright brand chroma): General slate, Updates sky, Computers blue, Models violet, MCP teal; open at login green, keep awake and notifications amber, failures red, the data folder blue, usage violet. One colour per icon, no fills, no tiles. Each hue has a lighter dark-theme value in `index.css`.
- Everywhere else row icons are plain line icons in `--mute`: the panel's rows (Model, Runs on, Memory, Skills, Browser, Run code), the chat and the sidebar.
- **No tinted backgrounds** (owner, 2026-11-19: "they look very sloppy"). No pastel row, card or icon-tile fills, no tinted pills, no coloured boxes behind a note. Surfaces are white or the grey `--soft` of a secondary button; a state like Added is a disabled ghost pill with a green tick, never a green fill.
- **Switches** (owner, 2026-12-01): on is the green `--pass` track with a white thumb, off is `--mid`, in both themes, so the state reads without the thumb position (an ink track turned white in dark).
- **The hut has moods** (owner, 2026-11-19), and a dialog that has a moment shows the one that fits it: `<Hut mood>` from `lib/hut.ts`: looking (finding computers), key (needs access), building (setting up), asleep (offline), worried (something stopped), party (it worked). The brand page lists the same six. The hut itself never floats or bobs: its eyes blink and its prop moves (the wrench turns, the key jiggles, the Zs rise), nothing else.

| Thing | Rule | Token / value |
|---|---|---|
| Panes | The sidebar and the agent's right panel share one tint; the chat between them is a near-white, so white cards and pills stand off it. | `--sidebar` #f5f5f5, chat `--canvas` #fcfcfc (Grok Bot) |
| Pane edges | One hairline between panes, no shadow. | `--hair` black 8% at 0.5px (Dusk `--color-edge` #1c1c1c14, 0.5px) |
| Hover / selected | Rows hover with a fill, the selected row is a darker fill: no white card, no shadow. | `--hover` ink 6%, `--picked` ink 8% (Grok Bot) |
| Surfaces on the tint | The Connections pill and the gear: white, hairline border, hover tints the white. | `SURFACE` in `kit.tsx` (Dusk `bg-composer` + `border-ink/[0.08]`) |
| Shadows | Only floating surfaces lift: dialogs, menus, popovers, tooltips, toasts. Cards, rows, panels and the composer have none. | `shadow-dialog`, `shadow-menu`, `shadow-pop` |
| Radius | 6px small (chips, inline buttons), 8px rows, cards, buttons, inputs, selects, alerts and tiles, 12px dialogs and chat bubbles. Nothing rounder, except circles for avatars, dots and switches, and the pill actions inside dialogs. | `rounded-md`, `rounded-lg`, `rounded-xl` |
| Text | Text is ink by default; muted only for timestamps, counts, hints, labels and placeholders. Secondary copy that stays is `--body` or the darker `--mute`. | `--mute` 45%, `--mute-2` 56% lightness |
| Status chips | A coloured dot and ink text ("Running", "Up to date", "Signed in"), never coloured text. A thread's status is the one exception: a labelled pill in its colour (see **Threads**). | `Status` in `kit.tsx` |
| Scrollbars | Thin, no track, shown on hover. Dialog panes hide theirs (`no-scrollbar`) and fade 16px at the bottom (`fade-b`); the chat fades 24px under its header (`fade-t`). The right panel keeps `scrollbar-gutter: stable` so its edge never moves. | global rule and utilities in `index.css` |
| Focus | Rings only for keyboard (`:focus-visible`), never with a pointer, and none on anything behind an open dialog. | `index.css` |
| Motion | The sidebar slides with DuskBot's spring (240ms width, content fades and moves 8px in 160ms); everything stops under reduced motion. | `--ease-spring` in `index.css` |

### Colour palette (owner, 2026-12-06, Grok Bot)

The neutrals are Grok Bot's (v1.7.0, its `--sand-*` tokens, read from the running app): one ink, `#1c1c1c` in light and `#f5f5f5` in dark, and every grey is that ink at an alpha, so text, fills and hairlines stay one family on any surface. No warm or cool tint. Status, hue and brand colours are unchanged.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--sidebar` | `#f5f5f5` | `#0e0e0e` | sidebar, right panel |
| `--card` | `#ffffff` | `#1f1f1f` | cards, pills, composer, hover cards: anything raised |
| `--canvas` | `#fcfcfc` | `#161616` | the chat and page surface behind them |
| `--raised` | `#ffffff` | `#2c2c2c` | picked pill in a segmented control |
| `--ink` | `#1c1c1c` | `#f5f5f5` | text, icons, the ink fill |
| `--body` | ink 68% (`#1c1c1cad`) | ink 66% (`#f5f5f5a8`) | secondary text: previews, sender names |
| `--mute` | ink 56% (`#1c1c1c8f`) | ink 54% (`#f5f5f58a`) | times, counts, hints |
| `--mute-2` | ink 40% (`#1c1c1c66`) | ink 38% (`#f5f5f561`) | placeholders, disabled |
| `--hover` | ink 6% | ink 6% | row hover |
| `--picked` | ink 8% | ink 8% | open row |
| `--soft` | ink 6% | ink 8% | secondary button, bot bubble |
| `--mid` | ink 18% | ink 20% | pressed secondary, switch off |
| `--hair` | ink 8% | ink 10% | pane edges, card borders |
| `--primary` | `#1c1c1c`, hover `#363636` | `#f5f5f5`, hover `#dbdbdb` | primary button, your bubble |

Chat bubbles follow it: yours is the ink fill with `--on-primary` text in light; in dark Grok uses ink 18% (`#f5f5f52e`) with ink text instead of a white bubble. A bot's bubble is ink 6% in light and 4% in dark. Grok's sizes beside it: sidebar rows 14/20 medium name, 13/18 `--body` preview, 36px faces, 8px padding, 12px corners; chat text 15/22, bubbles 7px 12px padding, 18px corners.

Chat widgets (owner, 2026-12-06, Grok Bot; mocks on the Chief of Staff canvas). Grok's colours, our shapes (owner, 2026-12-06: keep our radius, a lighter shadow, our composer and our header icons). Raised things are `--card` with a 0.5px `--hair` border and a light `0 1px 2px` ink 5% shadow: the header name pill, approval and status cards (8px corners, the Radius rule; an approval card's buttons 8px, the primary an ink fill on the right) and the sidebar's 32px header buttons (8px corners). Bubbles keep 12px corners with the tail corner at 4px. The composer stays ours (see **Chat**), and so do the header's right icons (Browser, Tasks, Setup; plus Members in a group). In a group, an agent's message has its name in the agent's colour (13/18 medium) above the bubble and a 24px face at the bubble's bottom left; one-on-one has neither. A handoff is one centred 13px `--body` line ("Chief of Staff handed off to [face] CI Fixer ›") that opens the exchange. Bubbles are at most 78% of the column.

Sidebar, Grok style: pinned agents are tiles at the top, three across (92px tall, 8px corners, `--picked` when open, a 56px face over a 12/16 name that ends in "…"), Chief of Staff first with an orange star badge; no pin limit, extra tiles wrap. Unread is a 12px blue dot (`#1680f3`) on a tile's face, or an 8px dot at a row's right; no orange "!" badges. Hovering a tile shows a 260px hover card (`HoverCard`, `--card`, 12px corners, 10px padding, a hairline and `shadow-peek`): a 20px face (with its blue dot when unread) and the name at 15/20 in ink, then the latest message in 14/20 `--body`, two lines. Under the tiles, every other conversation, newest agent reply first (sending doesn't reorder; pinned tiles never move), no times. A working agent's row says what it's on in ink. When the list overflows, tiles and rows scroll together with faded edges, and a blue pill "↓ More unreads" (13/18 medium, white on `#1680f3`) floats above the footer. Footer: your face and a `--card` "Connect apps" button (8px corners).

- **Sidebar** (owner, 2026-12-06, Grok style; see **Sidebar, Grok style** above for the look). A fixed 290px (`SIDEBAR_WIDTH` in `components/sidebar-row.tsx`), no scrollbar. Header: Hide sidebar (panel icon, ⌘\) on the left; Search, Inbox (a red dot while asks wait) and New (a menu: New thread, New agent, From a template) on the right as 32px raised buttons. Search filters tiles and rows by name, title and latest message. Pinned agents are the agents' `featured` flag, team-wide (Pin / Unpin in the right-click menu, Featured in Setup); Chief of Staff (`ag_eggchief`) is always first and can't be unpinned; the order is `app/layout/sidebar-order.ts`. A tile's name truncates inside the tile, centred under the face. The hover card opens to the tile's right after a short delay, overlapping its right edge. Rows (`ConvoRow`) are 54px: a 36px face (a thread's agents clustered), the name 14/20 medium and the latest message 13/18 `--body` (what it's doing, in ink, while it works), an 8px blue dot when unread. Threads and unpinned agents share the list, sorted by the newest agent reply (`repliedAt`, from the thread's `ends`). **All threads ›** ends the list and opens the threads dialog. Footer: your face (menu: Tasks, Settings, Sign out) and **Connect apps**, above the update card. Hidden, the sidebar is gone entirely (no rail) and a panel button sits at the top left of the page; the state is kept in `localStorage` (`openhut.sidebar.collapsed`). ⌘1–9 opens the nth agent, pins first.
- **Update card** (owner, 2026-11-19: prominent, playful, not technical). Above the gear, a white card with a hairline (`UpdateEverything` in `update-pill.tsx`). The hut is its face, the one colour on it. While this Mac downloads, the hut hops along an ink `Meter` fed by the update's progress, titled in plain words ("Packing a few things", "Fixing up the hut", "Nearly there") over "0.4.0 · your agents keep working". Once ready: "All fixed up", "Version 0.4.0 is ready" and a full-width primary Restart ("Update and restart" when other computers are behind too; "Something new for you" and Update when only they are). Version only, no MB or percentage on screen; the full list of what updates is the button's tooltip.
- **Chat** (owner, 2026-11-27: no right panel). The chat takes the full width. Its header is 116px: centred at the top, the agent's 56px face over its name in a `--soft` pill (14px medium), which opens Setup; on the left the thread's title for any thread but the main one; on the right, 28px icons with tooltips, kept compact: Browser (globe), Tasks and Setup (gear). A reply that ran one step shows that step as its own row (label, command, duration), not a summary over a single row. Messages, tool rows, cards, the date divider and the composer share one column, at most 840px wide, and flow from the top down. Every chat starts with a welcome from the agent, written like a reply: "Hey! I’m <name>." and what it does (or "Ask me anything, or tell me what my job is."); an empty chat is that welcome and the composer, with a muted line under the welcome when the agent can't answer yet (no model, offline, starting) and the raw error behind "Details". The composer is a soft box like AI Elements' prompt input (owner, 2026-12-06): a 1px ink-12% border (15% in dark, 24% on focus), a faint ink-4.5% fill in dark, 10px corners and a hairline shadow: the text on top (15px, two lines tall, growing to 240px; on a phone 16px so iOS doesn't zoom, one line tall when empty, growing as you type), and under it attach and Clear chat (the eraser, only once there are messages, confirming in a dialog) on the left, and on the right who else is here (28px faces side by side, never overlapping, up to three then a `--soft` "+N"; clicking lists everyone) and the round filled ink send button with a white arrow (faded until there is text). While the agent works on a reply with nothing written yet, the reply shows a live status instead of an empty face: a 20px Thinking Orb, what it is doing (the current step, e.g. "Browsing openhut.dev", else Thinking, Working, Writing or Waiting) in `--body`, and a ticking `--mute` timer (owner, 2026-11-27: it must never look stuck). Scrolled up from the latest message, a 36px round `--card` button with a down arrow (hairline, `shadow-pop`) floats 12px above the composer, centred, and scrolls back down. A teammate typing shows as one small `--mute` 12.5px line just above the composer, on the left: up to three 18px faces, then the words ("Mona is typing…", first names; "Mona and Zaid are typing…"; "3 people are typing…"), outside the layout so nothing shifts; nothing appears in the message list (owner, 2026-11-27). User bubbles are the ink fill (`bg-primary`, ink 18% in dark), 12/12/4/12 corners, at most 78% wide; an agent's reply is a `--soft` bubble with 12/12/12/4 corners and no face one-on-one. Files picked, dropped or pasted show as grey 28px chips above the row inside the composer; sent files are the same chips above the user's bubble, and a home path the agent writes in backticks renders as a chip too. An attached PNG, JPEG, GIF or WebP shows an 18px thumbnail in place of the icon (never SVG). Clicking any image in the chat (an attached one, one the agent sent, one in a card) opens it full size over a near-black scrim (`ImageViewer` in `features/threads/components/image-viewer.tsx`), fitted to the window, with round Download and × buttons top right; Esc, ×, or a click on the scrim closes it. Other files still download on click.
- **Agent at work** (owner, 2026-12-01). Every place that shows an agent's live state uses a Thinking Orb (`Orb` in `components/orb.tsx`, the free states of the MIT `thinking-orbs`, loaded lazily in its own chunk): thinking is Solving, a running step is Working (Searching for a web, browser or search step), writing the reply is Composing, and waiting for an earlier task, queued or starting is Connecting. The words stay short: Thinking…, Working…, Searching…, Writing…, Waiting…. It is 20px in the reply's status line and step rows (with -3px side margins so the text lines up with finished steps' 14px icons), 16px in thread rows and 14px in the sidebar badge, the library's 20px design scaled down; nothing uses the 64px size yet. The dots are grey ink that follows the theme by itself, and under reduced motion the orb is a still frame. Plain spinners stay for everything that isn't an agent at work (buttons, page loads, uploads).
- **Agent replies** are GFM in `.msg-t` (`index.css`), quiet like the rest of the chat: 14px/1.5 ink, 8px after paragraphs and lists, 12px around blocks (code, tables, quotes, images), 4px between list items. Headings are barely above body: 15px (h1, h2) or 14px, semibold, 16px above and 4px below; bold is semibold too. Lists sit 20px in with `--mute` markers. A task list is a 14px read-only box per item (`--mid` hairline; done is an ink box with the app's tick, and the item goes `--mute` and struck through), never a greyed native checkbox. Tables are the app's table (`card.tsx`): 13px, tabular numbers, `--hair` row dividers only, a 12px `--mute` medium header with no fill, 6px 12px cells with the first column flush with the text; they fit their content and scroll sideways (on a phone cells don't wrap). Quotes are `--mute` text after a 2px `--mid` rule. Links are the Link variant: underlined, inherited colour, no hover change; a bare URL shows shortened with a 12px muted `ArrowUpRight01Icon`. Inline code is a 12.5px mono chip on `--soft` with 6px corners, in tables too. Images fit the column with 8px corners. A fenced block is `CodeBlock` (`features/threads/components/code.tsx`): a white card with a `--hair` border and 8px corners (no dark panel), a 36px head with the language as a 12px `--mute` label and a ghost `sm` Copy in `--mute`, then 12.5px mono highlighted by Shiki (loaded on first use, JavaScript engine, `github-light`, or `github-dark` in the dark theme), plain until its tokens arrive so only colour changes. No literal colours anywhere in it. While a reply streams, `settled` (`features/threads/markdown.ts`) holds back a table until its delimiter row is in, so the header never flashes as a line of pipes, and lines an agent starts with "•" are read as list items.
- **Threads** (owner, 2026-12-06: one list with the agents, see **Sidebar**). Clicking an agent opens its main thread. Every other thread of yours (you started it, wrote in it, were tagged in it, or an ask in it waits on you; routine and webhook threads for the agent's owner) is a row in the sidebar's list, by newest agent reply. The title drops the emoji or symbols it starts with, everywhere in the app. Right-click or long-press: Rename, Archive (for you only, with a 5-second Undo toast), Copy link; on a phone, swipe to archive. In Show all and the thread header a thread's agents are one square, the way Grok Bot shows a group: the leader fills most of it, and the corner holds the other agent's small face, or a small `+N` for two or more others (40px in the header, 36px in the sidebar); Show all rows keep the status icon, the title, a small face stack and the age. A thread's header (not the main thread's) is its faces, the title (click to rename) and one 12.5px muted line naming the leader, "Ops leads, with Growth · started by you" (a message with no tag goes to the leader; others answer only when tagged), plus "Archived" and a text **Unarchive** when you archived it, with a `--soft` source chip for a routine, webhook or Discord thread ("Routine · Mondays 9:00"). The draft is the one start page (owner, 2026-12-01, like Capy's home): `/` opens `/threads/new`, as does New thread: the first five agents' 44px faces overlapping, then "What should we work on?" (26px medium) over the composer, centred in the page, with the first pinned agent (Chief of Staff) already tagged (`@Egghead `, caret after it) and one 12.5px muted line under it, "Sending starts a new thread. Tag more agents with @."; Send stays off until there is text and at least one agent is tagged. On a phone, home is the sidebar. The agents @-mentioned in the message, in order, are the thread's agents (the first leads) and people mentioned are tagged, and the thread is created when you send. Opening a thread, or having it open while a message arrives, marks it seen.
- **Show all** is a dialog (568px, 96px from the top): **Threads** with Mine / Everyone line tabs, then 12px muted groups Needs you, Today, Earlier and Archived, rows like the sidebar's; in Everyone a teammate's thread shows who started it, muted, before its pill or age; Archived rows have a secondary **Unarchive**.
- **@ picker.** Typing @ in a composer opens a 320px list over it: 32px rows, 14px names, agents' faces at 28px, people's at 20px with their email muted inline, groups **In this thread**, **Add to this thread** and **People** with 12px muted headers and space (no lines) between groups, names at regular weight and no status (owner, 2026-12-01: calm, status doesn't change who you can tag), at most 6 rows. Picking a person tags them, so the thread shows in their sidebar. Every `@Name` of an agent or person is one `Mention` badge, the same in the composer and the chat (owner, 2026-12-06): a 9% ink fill, 7px corners, 6px padding at the sides and 3px above and below, ink text, and the face at 18px in place of the `@`. Picking from the @ picker inserts two figure spaces before the `@` and one after the name, so the badge has real room (a 3px margin each side) while the composer's `MentionLayer` stays exactly the width of the text; sending turns that room back into one plain space. A typed `@Name` that was not picked gets a plain badge without a face. A mention is one unit: Backspace right after it (or its trailing space) or Delete right before it removes all of it, and Undo brings it back.
- **Browser** (owner, 2026-11-27). A globe in the chat header (when the agent has a browser) opens the browser as a floating card on the right, the same place and width as Tasks; only one of the two is open at a time. The card: **Browser** · the site (12px muted) with a green live dot while the agent browses, Open full size and ×, then the live page (16:10, 8px corners) and a 12px caption of the agent's last action; when the agent isn't browsing, "Not browsing right now". It opens by itself when the agent starts browsing (unless Tasks is open) and stays until you close it. The globe shows a live dot while the agent browses, and is `--picked` while its card is open. Open full size is the Take over dialog.
- **Setup dialog** (owner, 2026-11-27: the same window as Settings). The gear and the agent's name open it (`/agents/:id/setup/<tab>`), sized like Settings (`Dialog size="window"`). Its nav matches Settings': 198px `--sidebar`, items 7px 9px, 13px/18px, a coloured 18px icon each (General slate, Connections red, Channels blue, Memory violet, Skills amber, Routines green, Webhooks sky, Vault amber, Activity blue), no title above them. Each pane follows Settings: a 15px medium title over a 12.5px muted subtitle (a short phrase, no sentence), then a row with the count on the left (12px muted) and the pane's one primary on the right (ink pill with a + : Add app, Add for memory, Add webhook), aligned with the rows below. Rows are 42px, 13.5px, a 15px muted icon, the value or a switch on the right; row actions are ghost `sm` (Connect). General (owner, 2026-11-27: few sections): the agent itself first (its 44px face, the name in 15px medium over "Name and picture", Edit ›, opening Customize on top), then three sections with a 12px medium muted label: **Agent** (What it does, Model, Runs on, Who can use it), **Abilities** (Run code, Browser) and **Stop or delete** (Stop/Start with the state on the right, rule 13; a red Delete that confirms in place). **Vault** (the agent's keys) and **Activity** (Notify me, then the log of what it did with your apps) are their own tabs. Connections: every team connection as a 54px row with a switch, and Add app over Setup as its own 440px dialog. Channels: Slack, Discord, Telegram with a switch once connected, else Connect. Memory and Skills are one column (owner, 2026-11-27, no split views): the list fills the pane, and opening an item shows it full width with the pane title as a breadcrumb ("Memory › Note", "Skills › <skill>"; the first part goes back). A note has its text, then Remove, Discard and Save; a skill has Formatted / Plain text, Copy path and Delete over its text. Empty shows one "Nothing saved yet" / "No skills yet". Routines and Webhooks list what the agent has. Empty tabs (Connections, Memory, Skills, Routines, Webhooks, Vault, Activity) show a small scene with the hut (`EmptyScene` in `components/empty-art.tsx`, 160 by 112: waiting by a mailbox, asleep by an alarm clock, thinking over a notebook, by a bookshelf, beside a safe, with binoculars, holding an unplugged cable), a 15px semibold title and one muted line (owner, 2026-11-27: playful, not an icon tile).
- **Add an app** opens on top of Setup as its own 440 by 500 dialog over a lighter scrim (black at 18%, no blur): "Add an app" (17px semibold) and ×, one 40px search field on `--soft`, then the apps not connected yet as 54px rows (28px logo, name, one-liner, a ghost Connect). No filter tabs.
- **Skills and Memory dialogs** (owner, 2026-11-18; designs Skills B and Memory C on claude.ai/artifact/HPBKsBMj7Qvve2ZLDCiN1j): both are one wide split dialog, min(1080px, 100vw − 32px) by min(720px, 100vh − 48px). Skills: the list on the left (All / Learned / Built in, no search) and the picked skill on the right. Its header says the name once (15px), a "Built in · read-only" chip on built-ins, then Rendered / Source, a trash icon that confirms in place (learned only) and ×; under it the description and, only when it differs from the name, the path with Copy. Rendered drops the frontmatter and a first heading that repeats the name, with headings capped at 17px. Source is a borderless editor. The footer shows only while editing a learned skill: character count, Discard, Save. Drafts are kept per skill, so picking another skill never loses typing, and an unsaved one gets a dot in the list. Memory: People and Notes in one list on the left, never tabs and no search, and the picked entry in a roomy editor on the right. No usage meters or progress bars in Memory: the owner found them confusing. Entries are plain text, so grouping People by person would need a change to how memory is stored.
- **Settings and Connections are dialogs** over the app, never pages, one fixed size so nothing jumps between tabs: DuskBot's sheet, min(900px, 100vw − 32px) by min(700px, 100vh − 96px), 12px corners, the app dimmed behind, Esc or the round × (32px, 10px from the corner) closes and returns to the agent that was open. The URL keeps `/settings/:tab` and `/connections/*`. Inside, the type is DuskBot's: 13px/18px body.
- **Final wording (settled in design review, 2026-11-18; don't reword).** General, "An agent stops or fails": "The Dock icon counts them either way." (Mac only, from `badgeNote` in `lib/platform.ts`; no line on Linux). "Keep this Mac awake": "The screen can still turn off. Agents can't answer while the Mac sleeps." ("the computer" on Linux).
- **Brand glyphs at one optical size.** In Settings rows every brand glyph is drawn at 20px; every provider uses its real logo, and Codex's mark carries a tighter `vb` in `brand-icons.ts` so it fills the box like the others.
- **Pane intros.** A pane opens with one full sentence ending in a full stop, only where it adds something the rows don't say. Computers: "Your agents run on these computers." MCP: "Let Claude Code or another app manage your agents." General and Models have none (Models starts at its Subscriptions label). Use `Intro` in `settings/kit.tsx`, nothing else; the first row sits 6px under it, the same as under a section label. A note that belongs to a list ("Keys stay on the computer you add them to.") is `ListNote`: 12px muted, about 11px under the last row's text, starting at the row-text edge.
- **Settings.** A 198px nav (16px 12px padding, 2px gaps, items 7px 9px, 8px corners, 13px/18px, `--picked` when selected) with General, Computers, Models, MCP. The pane title sits above the scroller (26px top, 34px in, 15px/22px medium); the pane scrolls with 18px 24px 40px padding and 36px between sections. Every tab uses one row (`Row` in `settings/kit.tsx`): a 24px icon slot, 16px gap, a 13px/18px title over a 12px/16px muted line, the trailing item flush to the same right edge (a chevron too), 48px minimum, 9px 10px padding. The icon and the trailing item centre on the title and its first line, so a row with a longer note keeps them at the top. Section labels are 12px muted, 10px in. Row actions are grey pills (26px, 12px text, 10px padding). Computers is one list, no detail pages and no expanding rows: each computer's line icon (laptop or server, soft blue) with its status dot, "Online · 4 agents · OpenHut 0.3.0" ("No agents" at none), "✓ Current" on This Mac and a grey "Remove" pill on the others, which confirms in the row itself: the second line becomes "Its agents stop and leave this list." and the pills become Cancel and a red Remove; Esc or a click elsewhere cancels. Updates live on the same rows: This Mac shows "Restart to update" once the app has downloaded one, and another computer that's behind shows an "Update" pill before Remove; "Add a computer" is a row with a plain plus in soft green. It opens the pairing dialog (below). Adding never blocks: picking a computer returns to the list at once, where it is one plain row: the server icon, its name, one word for where it is (Connecting…, Installing…, Starting…, Almost ready…) and a 14px spinner. No dot, no steps, no timer, no versions; the installer's output stays in the log. The install keeps running with Settings closed (main keeps its state); when it finishes the row becomes the normal Online computer. A failure gets a red dot, one plain sentence and a Try again pill beside Remove. An update in progress is the same plain row with "Updating…". Models: two sections of the same rows, Subscriptions (Claude, Codex) and API keys (OpenRouter, OpenAI, xAI), each with a brand glyph, a note ("On This Mac and beelink", or "24 models · 10 on · On This Mac" for a key), then "Signed in" or "Connected" with a Manage pill, or a Sign in / Add key pill. Add key and Codex's sign-in open a step inside the pane (`?open=<provider>`, back arrow, the Connections sheet's header and footer): a password field and "Put it on" ticks for a key, the device code with Copy and an Open link for Codex. Manage is the title with a back arrow, one head row (the masked key, where it is, when it updated, Refresh models and Disconnect or Sign out, which confirms in the row), a search field with an All / On segmented filter, and a switch per model (10 shown until Show all). The Model picker is a menu of providers: one row per connected provider (its logo, its name, and the model this slot uses or "3 models on", with a tick on the provider in use), and unconnected providers greyed under Not set up. Each provider's models open in a submenu beside it on hover, click or →: one 30px line per model with the model's own logo (the lab's, for OpenRouter), its name, its prices on the right ($ in / $ out, two significant digits under a dollar) or the plan's note for a subscription, and a tick; a hairline between labs; a search field pinned on top once more than 8 models are on; a footer saying prices are per million tokens. The submenu is 330px wide and grows to fit, up to the window's height; only its list scrolls, never the search or the footer. The panel has one Model row: an agent has one model for everything, its background jobs included (owner, 2026-11-20); there is no Fallback and no helper models. New agent has Model. "Claude this week" appears only once an agent has used it, with the 5-hour and weekly usage beside the label. MCP: one row per computer, named like on Computers (the suggested server name is the computer's name, prefixed with "openhut-" only when it doesn't already say openhut), its command as a 12px muted mono line that wraps only between arguments (a quoted path stays whole with the "--" before it, and a flag with its value; never truncated, mono never above 12px) and a text-only "Copy" pill; Other apps shows the bridge path the same way with its sentence 4px under it; a computer reached through this one adds "Works while OpenHut is open on this Mac." Models: the Claude row's second line is only where it is signed in ("On This Mac and beelink"); General ends its first list with "OpenHut 0.1.1" over "Updates download on their own." ("Ready to install." once one has downloaded) and a green "Up to date" status or the "Restart to update" pill. A home folder shows as ~, outside any quotes (~/"Library/…"), so a shown command still works when typed; Copy always copies the full path.
- **Settings › Phone** (owner, 2026-12-01). Its own tab after Computers: a 200px QR code on white beside three numbered steps ("Get OpenHut on your iPhone", "Open it and tap Scan QR code", "Point the camera at this code"), one muted line ("It signs in as you, once, within 5 minutes · 4:51 left") and a ghost **New code**; under it **Signed in** lists your phones (iPhone or iPad icon, "Signed in today at 14:02") with a red **Sign out** that confirms in the row. The code is the install's public address plus a one-time token; making a new one ends the old one.
- **Channel setup** (Slack, Telegram, Discord) uses the same sheet as a connection: brand logo, a 15px sentence-case title, one 13px line, flat numbered steps with one line of instruction and the action each, grey pills, and at most one muted line in the footer. No mock chats or transcripts, no mono except tokens and IDs. Who can message an agent is one field of IDs or numbers (the first is the owner); there is no "anyone" mode in the app.
- **GitHub setup is one dialog** (owner, 2026-11-26). Set up opens the owner (its GitHub avatar shows as you type) and a prefilled name; Continue on GitHub opens one popup where GitHub creates the app and goes straight on to installing it, while the dialog advances in place: "Creating app…", "Installing…", then the Manage view. Manage is the app's avatar, "<slug>[bot]" and "on <owner>", one line "Installed on N repositories" linking to GitHub (one primary Install on GitHub at 0), a red Remove that confirms, and a small "Add an avatar on GitHub"; × closes it. Progress uses skeletons, not spinners, and the dialog keeps its top edge while its height changes. A blocked popup shows an Open GitHub link; a closed one says "GitHub closed before it finished." with Try again.
- **Connections.** DuskBot's Connect apps: 22px 32px 28px padding, a 17px/24px title 52px from the top (below the ×) with a 12px muted "N connected ›" on the right (shown at 0 too; it filters to the connected ones), a search field ("Search apps"), a search field, category chips (28px, 13px, 10px padding, 8px apart, selected one black), 12px muted group labels with 28px under them, and a two-column grid of 64px rows (24px logo, 13px medium name over one 13px muted noun line with no full stop and no "as you", a 96px grey "Connect" pill centred on the text). With more than one computer, each connection is listed once with a small chip per computer (grey dot when offline). A connection's sheet replaces the dialog's body with a back arrow; a sheet that creates something asks "Put it on" (computers with agents ticked) right under its name field.

## Where agents run

Status: in the code since 2026-11-19 (owner). Screens: the "Where agents run" artifact. The Linux app runs agents the same way since 2026-11-23, so it shows the same words.

From 0.4.0, agents on This Mac (or a Windows or Linux PC) are plain processes that run as the person: they can open what the person can open, the home network included. Agents on a Linux server each run in their own sandbox. The app says so where people look at an agent first (owner, 2026-11-19: "maybe at the agent level?"), then on the computer, at first run and once after the update. The words are calm and factual: no warning colour, no "unsafe", no "sandbox off".

### Words

| Where | This Mac / this PC | A server |
|---|---|---|
| Line under Runs on (agent panel) | Runs on this computer like any app, with your access. | Runs on beelink, sealed in its own box. |
| Runs on menu, option detail | Offline, when it is | Offline, when it is |
| Settings › Devices, row note | Agents have your access · 2 agents · OpenHut 0.4.0 | Each agent sealed in its own box · 1 agent · OpenHut 0.4.0 |
| Add a computer, row note | A Linux computer that stays on seals each agent in its own box and keeps answering while this computer sleeps. | |
| Getting ready | Agents run on this computer like any app you install, with your access. | |
| Getting ready, the three marks | With your access · Keys in the macOS Keychain · Add a computer anytime | |
| First run, third step | Setting up agents · ready | |

"Mac" follows `WORDS.here` ("computer" on Windows and Linux).

### Rules

1. Every agent says where it runs and what that means, in one 12px muted line under its Runs on row. It is the only place the agent page talks about this.
2. The Runs on menu lists computers by name only, with "Offline" after one that is (Menus rule 4); the line under Runs on says what the choice means.
3. An agent on This Mac that is connected to Slack gets one note under that line: a `--tint` box with 12.5px `--body` text, "Dev is in your team's Slack. For team use, run it on a server.", and one tier-4 text action: "Move to beelink" when a server is online (it moves the agent in place, like the menu), else "Add a computer". No dismiss and no colour; it goes away when the agent moves or Slack is disconnected. Telegram is a personal chat and doesn’t show it.
4. The sidebar doesn’t say where an agent runs; Setup › General › Runs on does.
5. Settings › Your devices puts the trade in each computer's note instead of "Online": the status dot already says online, and an offline row still says "Offline".
6. Never in user copy: sizes, "srt", "Seatbelt", "gVisor", "unsafe", "risk", "exposed". "Sandbox" is fine for the server side.

### What changes, by page

| Page | Control | Before | After |
|---|---|---|---|
| Agent panel | under Runs on | nothing | one muted line, rule 1 |
| Agent panel | Runs on menu | Only while this Mac is awake / Always on | Computer name, "Offline" when it is |
| Agent panel | agent on This Mac in Slack | nothing | tinted note with Move to beelink or Add a computer, rule 3 |
| Settings › Your devices | This Mac note | Online · 2 agents · OpenHut 0.3.2 | Agents run as you · 2 agents · OpenHut 0.4.0 |
| Settings › Your devices | server note | Online · 1 agent · OpenHut 0.3.2 | Each agent in its own sandbox · 1 agent · OpenHut 0.4.0 |
| Settings › Your devices | Add a computer note | An always-on Linux computer keeps agents answering while this Mac sleeps. | A Linux server gives each agent its own sandbox and keeps answering while this Mac sleeps. |
| Welcome | line | Each agent gets its own sealed computer. … | Agents run on this Mac, as you, like any app you install. … |
| Welcome | marks | Sealed per agent · Keys in the Keychain · About 1 GB of memory per agent | Runs as you · Keys in the Keychain · Add a server anytime |
| First run | third step | Agent runtime and network fence · 6 of 6 checks passed | Agent runtime · ready (Mac and Windows) |
| After updating from 0.3.x | dialog | none | rule 6 |

## The phone app

Status: in the code since 2026-12-01 (owner). Screens: `plan/deploy-evidence/phone-app/` in the workspace.

The iPhone app (`packages/phone`, Capacitor) is a native shell over the same React app: it opens the team's own OpenHut in its WebView, so every screen is the web app's phone layout (`phone:` variant, under 640px). No second UI codebase.

- **Sign-in.** The first screen (from the app's own bundle; a signed-in app opens the saved address directly) is the hut, "Welcome to OpenHut", "Scan the code in Settings › Phone on your computer." and a 52px **Scan QR code** at the bottom. A bad or used code shows the worried hut and "This code expired" with **Scan again**; **Sign in with a password** asks for the OpenHut address, then opens its sign-in page; a camera that can't open says so with **Open Settings**. When the saved address can't be reached or answers with a server error, the app comes back here as "Couldn’t reach <host>" (the asleep hut), "Check your connection, then try again.", **Try again** and **Scan a new code**, never a WebKit error page. A saved hut whose sign-in has ended (signed out from Settings › Phone, or expired) stays in the list and opens as "Sign in again to <hut>", "You’re signed out of <host>. Scan the code in Settings › Phone there.", **Scan QR code**, **Sign in with a password** and **Back** to the hut you came from, never a bare Welcome. Signing out (it confirms first) forgets the instance and returns here. The native splash stays until the first screen has drawn.
- **Home** is the web sidebar itself: the company row, then **Agents** and **Threads** as the same section labels, and You, Apps and Settings at the bottom.
- **Sheets** (Settings, Setup, Templates, menus): one 25% scrim, no blur, a grabber and no ×; dragging the grabber or the content (when scrolled to the top) down closes them. Tabs inside sheets are line tabs. Settings and Setup are grouped: grey sheet, white cards (lighter grey in dark).
- **Setup and Settings** on a phone are grouped lists (`PushList` in `components/push-list.tsx`: the agent's face and name, or a large "Settings" title, then one 44px row per section), each pushing its page (`PushPage`) with a "‹ Setup" or "‹ Settings" back button; swiping from the left edge goes back too.
- **Long-press** is one pattern everywhere (messages, thread rows, the Threads sheet): the screen dims except the pressed item, which lifts (white, 2% larger, menu shadow), and its menu opens anchored under it. A stopped agent says "Stopped" on its row and in the @ list.
- **Not on the phone:** Settings › Computers, Phone, Updates and Admin (`tabsFor({ phone })`), the composer's Clear chat.
- **Chat** keeps the web's type sizes (the phone's larger text scale skips the thread view), except the composer's 16px text so iOS doesn't zoom. Long-press a message lifts it and opens its menu under it; long-press a thread opens Rename, Archive, Copy link, and Rename is a small centred dialog.
- **No motion on a touch screen** (owner, 2026-12-02): WebKit holds back a tap's click while anything on the page is animating or transitioning, so a tap right after a push, a back or a menu opening did nothing. On `pointer: coarse` every animation and transition runs in zero time (`index.css`), pages and sheets appear at once, and an edge swipe still follows the finger. Hover never changes what is shown on touch: Tailwind's `hover:` only applies where `hover: hover`, and no hover handler reveals anything. There is no tap-replaying layer; do not add one. The one exception is the Inbox: its cards fold (`data-moves`) and its beach plays (`data-moves-inside`) on touch too, until the first touch anywhere stops it, so a tap never waits.
- **Page loads go behind a cover.** Opening another hut or page shows the native "Opening…" cover at once, sized to the window before its first layout pass. A tap that starts or ends while the cover (or the launch splash) is up is held and replayed on the new page. After 3 seconds the cover shows **Cancel**, which stops the load and returns to the page you were on. A refused or unreachable address goes straight to "Couldn’t reach <host>".
- **One action colour on the phone** (owner, 2026-12-02): an action on a list row or in a page header (Connect, Add key, Sign in, Manage, + Add app, + Invite, Unarchive) is a tint text button in the iOS style, `TINT` in `components/kit.tsx`, all in the same blue. Filled buttons are only for a form's main action at the bottom of a sheet.
- **One back style** (owner, 2026-12-02): a pushed page shows `‹ <previous title>` (`PhoneTitle` in `components/push-list.tsx`). The floating circle back button is only on the chat screen. Menus, popovers and sheets open and close without opacity or scale changes on touch, and tooltips never show on touch.
- **Phone sheets and forms** (owner, 2026-12-02): a pushed page in a sheet has back and Done, never Cancel (`data-cancel` hides it). Edge-swipe back works on every pushed page and completes past 30% of the width or on a flick. A form's submit looks disabled until its required fields are filled; tapping it anyway focuses the first empty field with one line under it. Toasts sit at the bottom above the bar. Buttons dim to 60% while pressed.
- **Failed threads and quiet focus** (owner, 2026-12-02): a thread whose last reply failed is Failed, a red alert icon, on web and phone; it never settles or counts as caught up, and every failed reply shows its error upright with a red icon and its own Retry. On the phone the composer's focus is a thin line (ink at 40%), never a heavy black ring; placeholders are muted sans with an "e.g." prefix; list dividers start at the text column.
- **Touch.** Text buttons are 44px tall on a phone; icon buttons keep their look with a 44px hit area. Toasts sit below the header. The keyboard never covers the composer or a dialog, and dragging the messages closes it.
- **Copy** says phone where the web says browser or computer ("On this phone", "the agent list").

