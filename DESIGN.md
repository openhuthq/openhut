---
version: 1
name: OpenHut
description: A calm, monochrome work app for a team of AI agents. One near-black ink on white (or one near-white ink on near-black), every grey an alpha of that ink, Inter at a few sizes, hairlines instead of boxes. Personality comes only from the things that identify something — agent faces, the hut, brand logos and status marks.

colors:
  ink: "#111111"            # dark: "#f5f5f5"
  body: "#363636"           # ink 84% · dark "#f5f5f5d1"
  mute: "#6f6f6f"           # ink 60% · dark "#f5f5f5ad"
  mute-2: "#a6a6a6"         # ink 38% · dark "#f5f5f580"
  canvas: "#fcfcfc"         # dark "#161616" — chat and page surface
  sidebar: "#f5f5f5"        # dark "#0e0e0e" — sidebar and right panel
  card: "#ffffff"           # dark "#1f1f1f" — anything raised
  raised: "#ffffff"         # dark "#2c2c2c" — picked pill in a segmented control
  hover: "#0000000a"        # ink 4%
  picked: "#00000012"       # ink 7%
  soft: "#0000000d"         # ink 5% · dark ink 8% — secondary button, bot bubble
  mid: "#e4e4e4"            # ink 11% · dark ink 12% — pressed, switch off
  hair: "#ebebeb"           # ink 8% · dark ink 7% — every line
  primary: "#1e3a8a"        # hover "#172f72" · dark "#2a4a9a", hover "#34559f"
  on-primary: "#ffffff"
  pass: "oklch(61.7% .208 142.85)"
  fail: "oklch(55% .185 27)"
  unread: "#1680f3"
  wait: "#D9824A"

typography:
  xs:      { class: text-xs,   fontSize: 12px, lineHeight: 1.5, use: "counts, badges, group labels" }
  caption: { class: "text-[13px]", fontSize: 13px, lineHeight: 18px, use: "row notes, hints, row buttons" }
  sm:      { class: text-sm,   fontSize: 14px, lineHeight: 1.5, use: "UI text: rows, menus, buttons, sidebar" }
  base:    { class: text-base, fontSize: 15px, lineHeight: 1.5, use: "chat messages, composer, dialog titles; the body default" }
  title:   { class: "text-[24px] font-semibold", fontSize: 24px, lineHeight: 32px, use: "settings page title, entry dialogs" }
  mono:    { family: Geist Mono, fontSize: 12.5px, use: "code, commands, tool chips" }
  family: "Inter Variable, weight 450 body, 500 medium, 600 semibold"

rounded:
  md: 6px       # chips, inline buttons
  lg: 8px       # rows, cards, buttons, inputs, menus
  xl: 12px      # dialogs, chat bubbles
  full: 9999px  # faces, dots, switches

spacing:
  unit: 4px
  row-gap: 4px
  row: 32px      # menu row; 44px on a phone
  field: 32px    # input and default button; 40px on entry screens
  button-sm: 28px

shadows:
  menu: "0 6px 18px ink/6%, 0 1px 1px ink/5%"
  pop: "0 12px 32px ink/10%, 0 1px 2px ink/6%"
  dialog: "0 10px 15px -3px ink/10%, 0 4px 6px -4px ink/10%"

components:
  button-primary:   { bg: primary, text: on-primary, height: 32px, rounded: lg, type: sm }
  button-secondary: { bg: soft, text: ink, hover: mid, height: 32px, rounded: lg, type: sm }
  button-ghost:     { bg: transparent, text: ink, hover: soft, height: 32px, rounded: lg, type: sm }
  button-link:      { text: ink, hover: underline, padding: 0 }
  input:            { bg: transparent, border: "1px mid", height: 32px, rounded: lg, padding: "0 10px" }
  card:             { bg: card, border: "0.5px hair", rounded: lg, shadow: none }
  dialog:           { bg: card, rounded: xl, shadow: dialog, backdrop: "black 32%, blur 3px" }
  menu:             { bg: card, border: "1px hair", rounded: lg, shadow: menu, inset: 4px, row: 32px }
  settings-row:     { icon: 20px, title: sm, note: caption mute, min-height: 48px }
  bubble-you:       { bg: primary, text: on-primary, rounded: "12 12 4 12", max-width: 78% }
  composer:         { border: "1px ink 12%", focus: "ink 24%", rounded: 10px, type: base }
---

## Overview

OpenHut is where a team works with its agents: a sidebar of agents and threads, a chat in the middle, a quiet panel on the right. The chrome stays out of the way. Text is ink at a few sizes, surfaces are white or light grey, and pieces sit apart on hairlines, not inside boxes. Colour appears only where it names something: an agent's face, an app's logo, a status mark, the hut.

**Key characteristics**
- One ink, and every grey is that ink at an alpha, so text, fills and lines stay one family in light and dark.
- Inter at five sizes: 12, 13, 14, 15, and 24 for titles. No display font, no uppercase labels, no mono body copy.
- Hairlines (`hair`, 0.5–1px) separate; shadows are only for things that float.
- No focus rings, no tinted backgrounds, no nested borders.
- Calm empty states: faded shapes and one line, never a scene or a button that repeats the header.

## Colors

Tokens live in `packages/app/src/index.css` and are redefined under `:root[data-theme='dark']`. Use the token class (`bg-soft`, `text-mute`, `border-hair`); never a literal colour.

- **Surfaces.** `canvas` behind the chat, `sidebar` for the sidebar and right panel, `card` for anything raised.
- **Text.** `ink` by default; `body` for previews and secondary copy; `mute` for times, counts and hints; `mute-2` for placeholders.
- **Primary.** `primary` is navy (`#1e3a8a`, `#2a4a9a` in dark) with white text: the one main button in a dialog or form, and the send button.
- **Fills.** `hover` on hover, `picked` for the open row, `soft` for secondary buttons and bot bubbles, `mid` when pressed.
- **Identity hues.** Settings icons each take one calm `hue-*` stroke (slate, sky, blue, violet, teal, green, amber, red). Nowhere else.
- **Status.** `pass` green, `fail` red, `wait` amber, `unread` blue. A dot or a mark plus ink text, never coloured text.

## Typography

| Class | Size / line | Use |
|---|---|---|
| `text-xs` | 12 / 1.5 | counts, badges, group labels |
| `text-[13px]` | 13 / 18 | row notes, hints, row buttons |
| `text-sm` | 14 / 1.5 | all UI text: rows, menus, buttons, sidebar |
| `text-base` | 15 / 1.5 | chat messages, composer, dialog titles; the page default |
| `text-[24px] font-semibold` | 24 / 32 | settings page title, entry dialog title |
| `font-mono` 12.5 | — | code, commands, tool-call chips |

- Use the class, not a pixel value: `text-base`, not `text-[15px]`.
- Weights: 450 body, 500 for titles and names, 600 only for page titles.
- On a phone, `text-xs`, `text-[13px]`, `text-sm` and `text-base` step up (13.5, 15, 16, 17; `index.css`), except inside a thread.
- Headings in agent replies are barely above body: 15px semibold.

## Layout

- **Spacing** is Tailwind's 4px scale. Rows in a list sit 4px apart.
- **Shell.** Sidebar 260px, fixed · chat column at most 840px, shared with the composer · right panel on `sidebar`.
- **Dialogs.** Settings and Setup are one window size (1040 × 780) so nothing jumps between tabs; a 220px nav at 14px; page title 24px over a 14px subtitle.
- **Rows.** 32px menu rows (44px on a phone), 48px settings rows: a 20px icon, a 14px title over a 13px muted note, the action flush right.

## Elevation & Depth

| Level | Treatment | Use |
|---|---|---|
| 0 | flat, hairline edges | panes, cards, rows, the composer |
| 1 | `shadow-menu` | menus, hover cards |
| 2 | `shadow-pop` | popovers, toasts, the scroll-down button |
| 3 | `shadow-dialog` + 32% scrim | dialogs and sheets |

In dark, menus and popovers add a 1px light ring so their edge reads; dialogs don't.

## Shapes

| Token | Value | Use |
|---|---|---|
| `rounded-md` | 6px | chips, inline buttons, code |
| `rounded-lg` | 8px | rows, cards, buttons, inputs, menus |
| `rounded-xl` | 12px | dialogs, chat bubbles |
| `rounded-full` | — | faces, dots, switches |

Nothing rounder, except circles.

## Components

**Buttons** come in four tiers, loudest first; red is a tone over the first three, never a fifth.
1. **Primary** (`default`) — navy `primary` fill, white text. The one commit of a layer. At most one per page, dialog or open form; never in a row.
2. **Secondary** — `soft` fill, no border. What a view needs next, and Cancel.
3. **Ghost** — transparent, `soft` on hover. Every row action and toolbar action.
4. **Link** (`link`) — ink text, underline on hover. A quiet way onward ("Show all", "+ Add").

Sizes: `xs` 24px, `sm` 28px in rows, cards and chat, `default` 32px, `lg` 36px; 14px text, 13px at `sm`, 12px at `xs`; 44px on a phone. Icon-only buttons are ghost squares at the same steps (`icon-xs`, `icon-sm`, `icon`, `icon-lg`) with `aria-label` and `title`. A destructive action is the `destructive` variant (red text on a faint red tint) and opens a confirm. No focus rings.

**Inputs** are 32px, transparent with a 1px `mid` border, 8px corners, 10px padding; no focus ring.

**Menus and pickers** follow shadcn: one shell (4px inset, 8px radius, hairline, `shadow-menu`), one-line 32px rows with nothing but the option's name, the check on the right in a reserved slot. A field's picker is the field's width.

**Dialogs** are 12px, `shadow-dialog`, over a 32% blurred scrim. Footer: Cancel left, the committing action right. Confirms never float over their trigger.

**Chat.** Your messages are navy `primary` bubbles on the right (ink 13% in dark); agents reply in plain text on the left with their face. An agent at work shows a Thinking Orb and one short word (Thinking…, Writing…). The composer is a soft bordered box: text on top, attach and clear on the left, send on the right.

**Status marks** are Linear-style circles: Needs you (amber question), Working (blue dashed circle, still), In review (green eye), Done (grey check). Shape carries the state, so it reads without colour.

**Empty states** are calm: three faded cards or one dashed slot per column, a 15px medium title and one muted line. No scenes, no repeated buttons.

## Do's and Don'ts

### Do
- Use token classes for every colour and size.
- Keep one primary per layer and put every row action in ghost.
- Separate with a hairline or space, not a box.
- Keep loading shapes in place until data says the screen is empty.
- Write labels as short words; one line of help at most.
- Make every action optimistic, instant and smooth (owner, 2026-12-09): show the result or the next state on the tap, before the server answers (`setQueryData`, then roll back on error), and move things with a short fade or slide, never a jump or a frozen pause.

### Don't
- Don't hardcode a size or colour the theme already names.
- Don't add focus rings, tinted backgrounds, or shadows on cards.
- Don't put a box inside a box.
- Don't spin an icon that isn't an agent at work.
- Don't use colour that doesn't identify something.

## Responsive Behavior

| Name | Width | Key changes |
|---|---|---|
| Desktop | > 900px | sidebar, chat and right panel |
| Mobile | ≤ 900px | right panel hides |
| Phone | ≤ 640px | sidebar is home; dialogs become sheets; text one step larger; 44px targets |

On touch, animations and transitions run in zero time and hover never reveals anything.

## Checks before merging UI

- Every screenshot is checked by eye in light and dark.
- No layout shift when an option changes, a mode toggles or items arrive.
- Loading never shows an empty state.
- One button per action on a screen; labels don't repeat the agent's name.
- Moving inside a dialog swaps its content; the dialog never closes and reopens. Esc steps back one view first.
- One icon set (Hugeicons), one size per place.
