---
status: accepted
---
# Tool steps stack as colored squares, quiet while running

## Decision
Owner, 2026-12-08: the work line above a reply leads with one rounded square per step, colored by kind (web and find blue, files amber, code green, memory pink, tasks teal, apps and others grey with the app's logo; failed or blocked red). Back-to-back finished repeats of the same tool and label share one square with a count. At most five squares show (three on a phone, under 640px); older ones fold into a `+N` chip. While a step runs it is the line's label, with three pulsing dots, and nothing else moves: no shimmer, sweep, glow or spinning ring ("Quiet", picked over fill-up, glow and hop on the design canvas). Opening the line shows the timeline; more than 8 steps show the last 5 behind an "N earlier steps" row.

## Context
The old line showed up to three deduped marks and a text summary, with the running step on a second row under an orb. It never showed new steps arriving.

## Why
- One square per step makes progress visible at a glance without opening the line.
- Squares overlap by 6px with a 2px ring in the canvas color, so their tints are mixed with `--canvas` to stay opaque; translucent tints blended into each other.
- `stackOf` (`features/threads/steps.ts`) holds the grouping and folding so it is tested without a browser.

## Consequences
- Asked calls never reach the line (`withoutCards`), so there is no "waiting" square; the ask is its own card.
- The timeline merges repeats too (`runsOf`, shared with the stack): one row with ×N that opens to each call. The count sits after the label, not in the square, so labels stay aligned.
