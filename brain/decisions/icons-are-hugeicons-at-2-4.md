---
status: accepted
---
# Icons are HugeIcons at a 2.4 stroke

## Decision
Owner, 2026-12-09. Every line icon in the app and on the site is a HugeIcon (`@hugeicons/core-free-icons`) drawn at one stroke, `ICON_STROKE = 2.4` in `packages/app/src/components/ui/icon-svg.ts`. React code renders them with `Icon` (`components/ui/icon.tsx`) or kit's `I`, never `HugeiconsIcon` directly; the site renders them with `iconSvg()`. No hand-drawn line icons.

## Context
Icons were mostly HugeIcons already but at seven strokes (1.5 to 2.6), and 16 were hand-drawn SVGs: the status marks, the board filter and the site's arrows, globe, chevron, tick, close and trigger icons.

## Why
- One library and one stroke look like one product; the heavier 2.4 line reads better at the 13 to 16px sizes the app uses.
- One constant to change instead of a stroke in every call site.

## Consequences
- A new icon: pick a HugeIcon and render it through `Icon`, `I` or `iconSvg()`; don't pass `strokeWidth`.
- Not icons, so unchanged: brand logos (simple-icons), the hut, agent faces and illustrations, the unread dot.
