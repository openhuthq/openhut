---
status: accepted
---
# The agent page's right panel is only for the split; threads and the computer float

## Decision
Owner, 2026-12-08. The docked overview is gone. The header has three icons: Threads (a count of threads that need you), Computer (a dot for awake or asleep) and Settings. Threads is a floating card, open by default and remembered; the chat moves left for it, and it closes when the split opens (the icon brings it back over the chat). A thread's progress is a strip on top of the composer: state, current step, PR and issue chips and n of m, opening to the plan and links. The computer is a small window you drag anywhere: it shows itself while the agent browses, its icon or – hides it, and ⤢ opens it as the split's tab with the full specs (status, runs on, CPU, memory, sandbox). Closing that tab drops it back to the floating window. The right panel only holds the split (an artifact, a file or the computer).

## Context
Supersedes `artifact-opens-in-the-overview-panel.md`. The overview column took 300px on every agent page for threads, a computer preview, progress and links. Capy shows machine specs on its Overview and in the composer. Mocks: the right-panel-v2 artifact (rounds 1 and 2).

## Why
- The chat gets its width back; each piece shows only when it is wanted.
- Progress belongs to the thread you're reading, so it sits with the composer.
- The live browser is worth watching while it moves, and draggable so it never covers what you read.

## Consequences
The specs come from `common/src/agents/box.ts` (`AGENT_BOX`), which agentd's container spec also reads. Disk isn't reported. The computer tab is the pseudo artifact id `computer` (like `file:` for files), so the split holds one thing at a time.
