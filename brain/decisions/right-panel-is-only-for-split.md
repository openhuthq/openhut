---
status: accepted
---
# The agent page's right panel is only for the split; threads float, the computer is a tab

## Decision
Owner, 2026-12-08. The docked overview is gone. The header has three icons: Threads (a count of threads that need you), Computer (a dot for awake or asleep) and Settings. Threads is a floating card, open by default and remembered; the chat moves left for it, and it closes when the split opens (the icon brings it back over the chat). A thread's progress is a strip on top of the composer: state, current step, PR and issue chips and n of m, opening to the plan and links. The computer always opens as a tab in the split, specs on top (status, runs on, CPU, memory, sandbox), then the live browser. The split shows Capy-sized tabs (44px header, 160px tabs, × on hover) for every artifact, file and the computer you open; the far-right × closes them all. The right panel only holds the split. (Revised the same day: the first build had the computer as a draggable floating window.)

## Context
Supersedes `artifact-opens-in-the-overview-panel.md`. The overview column took 300px on every agent page for threads, a computer preview, progress and links. Capy shows machine specs on its Overview and in the composer. Mocks: the right-panel-v2 artifact (rounds 1 and 2).

## Why
- The chat gets its width back; each piece shows only when it is wanted.
- Progress belongs to the thread you're reading, so it sits with the composer.
- Tabs keep several things a click apart without covering the chat; a floating window covered what you read.

## Consequences
The specs come from `common/src/agents/box.ts` (`AGENT_BOX`), which agentd's container spec also reads. Disk isn't reported. The computer tab is the pseudo artifact id `computer` (like `file:` for files), and tabs live in the page's state, not the URL (the URL holds the active one).
