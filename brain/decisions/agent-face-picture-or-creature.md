---
status: accepted
---
# An agent's face is a creature or your own picture, set from one Customize window

## Decision
Owner, 2026-11-20. An agent's `face` is either a creature `Look` as JSON or an uploaded picture as a `data:image/jpeg` URL (256 px square, center-cropped, white behind transparency). The 8-tab face editor is gone; New agent and Customize share `features/agents/face-picker.tsx`: six faces, Shuffle, an upload tile, and the current face first. Customize (`/agents/<id>/customize`) also renames. It opens from the sidebar's right-click "Customize", the pencil badge on the panel's avatar, and the pencil after the name.

## Context
The owner found the editor had too many choices, couldn't take your own image, and was only reachable while creating an agent. Renaming was a hidden double-click.

## Why
- A data URL in the existing `face` column needs no file storage, upload route or migration; the cap went from 2,000 to 60,000 characters, and a 256 px JPEG is about 20–30 KB.
- JPEG, not WebP: Safari can't encode WebP from a canvas, and PNG of a photo blows the cap.
- Slack wants a square PNG, so `slackIcon` redraws the picture at 512 px.

## Consequences
Every agent list carries each picture inline. Fine at tens of agents; move pictures to their own route if lists get heavy.
