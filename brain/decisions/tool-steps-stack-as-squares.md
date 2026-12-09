---
status: accepted
---
# Tool steps stack as colored squares, quiet while running

## Decision
Owner, 2026-12-08: the work line above a reply leads with one rounded square per step, colored by kind (web and find blue, files amber, code green, memory pink, tasks teal, apps and others grey with the app's logo; failed or blocked red). Back-to-back finished repeats of the same tool and label share one square with a count. At most five squares show (three on a phone, under 640px); older ones fold into a `+N` chip. While a step runs it is the line's label, and nothing else moves. Owner, 2026-12-09 (#1108): the label gets a light sweep (`.shimmer`, 1.6s) instead of three dots, the same sweep as Thinking and the live status, and the squares lose their tinted backgrounds: just the colored icon on the canvas color. Opening the line shows the timeline; more than 8 steps show the last 5 behind an "N earlier steps" row.

## Context
The old line showed up to three deduped marks and a text summary, with the running step on a second row under an orb. It never showed new steps arriving.

## Why
- One square per step makes progress visible at a glance without opening the line.
- Squares overlap by 6px with a 2px ring in the canvas color, so their tints are mixed with `--canvas` to stay opaque; translucent tints blended into each other.
- `stackOf` (`features/threads/steps.ts`) holds the grouping and folding so it is tested without a browser.

## Consequences
- Asked calls never reach the line (`withoutCards`), so there is no "waiting" square; the ask is its own card.
- The timeline merges repeats too (`runsOf`, shared with the stack): one row with ×N that opens to each call. The count sits after the label, not in the square, so labels stay aligned.
- A blocked step with no app behind it shows its reason as a plain line under the step, never a framed card (owner, 2026-12-09); the card stays only for an app's tool, where it holds the permission control.
- Text an agent writes before its first tool call stays in the reply, above the step row, and the rest goes below it (owner, 2026-12-09): folding it into the step list made long text vanish the moment a tool started, and putting the row above it pushed text down while it was being read.
