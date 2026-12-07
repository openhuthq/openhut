---
status: superseded
---
# The recovery kit is one file you save, check by reading back, and drop in

Superseded by web-only (2026-11-25): the desktop app, the phone app and end-to-end encryption are removed; restore from the tag `archive/desktop-and-e2e-2026-11-25` (`web-only.md`).

## Decision
The kit is one plain-text file, `OpenHut Recovery Kit (<email>).txt`: account, date, Mac, a short kit ID (hash of the sealed kit the cloud stores), the 12 numbered words, how to restore, and a last line `openhut-kit/1 <email> <kitId>`. The Mac app saves it through the macOS save sheet and reads it back to confirm, so nothing is typed. Copy is confirmed by pasting it back; paper by typing two words. On a new Mac you drop or paste the file; typing the 12 words is a small "Don't have the file?" link. No paths, file names or Finder buttons on screen.

## Context
The old flow downloaded a .txt to Downloads and made you open it and type words 3 and 11, then type all 12 on a new Mac. Owner approved the new flow on 2026-11-22.

## Why
Reading the file back proves it was saved, which is all typing two words proved. Plain text opens anywhere and pastes into password managers. The account line and kit ID turn "wrong words" into "this kit is for anna@…" or "replaced on 22 Nov".

## Consequences
`readKit` must keep accepting old numbered .txt kits. Motion in these screens animates parts of the drawings only (eyes, mouth, key, a sparkle), once or rarely, never bouncing or floating the whole image, and none with reduced motion.
