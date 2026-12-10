---
status: accepted
---
# The logo is a block hut; Hut is the mascot

## Decision
Owner, 2026-12-10: the logo is a hut built from square blocks: a stepped 1/3/5/7 roof with one last block sitting on top, 2-block walls and a 1-block door, black and white only. The lockup is the mark plus lowercase "openhut" in Inter 600. The cartoon hut with a face is retired. The mascot for empty states, updates and the phone screens is Hut, the team's main agent as the app draws him (cream body, round glasses, crown, red bow tie). His moods (`app/src/lib/hut.ts`) use the avatar's own eyes and mouths plus one prop. A new character may replace him later; the drafts are in the JakeBox workspace's `plan/logos/mascot/`.

## Context
The old logo was a cartoon hut with a face, a thatched roof and a flag. It doubled as the mascot and read as childish.

## Why
Blocks say "build" and "hut" at once and hold up as a 16px favicon. Whole pixels only: 2px blocks at 16px, 4px at 32px, 16 units in the 180 tile. A mascot that is already a character in the product gives the empty states a face people know.

## Consequences
The brand mark is `app/src/mark.svg` (`currentColor`, the `Mark` component: org-logo fallback, "Made with OpenHut"). Favicons are `favicon.svg` (32 tile) in the app, site and docs; `site/public/hut.svg` is the 180 tile. Downloads are in `site/public/brand/`. Every PNG (site icons, Android and iOS icons and splash screens, the logo on `og.jpg`) comes from one script, `plan/logos/ship.py` in the JakeBox workspace. The blog illustration `self-improving.svg` still shows the old roof as a hat, as art.
