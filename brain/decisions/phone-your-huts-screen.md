---
status: accepted
---
# On the phone, huts are switched, added and removed from one Your huts screen

## Decision
Owner, 2026-12-09. The phone's avatar menu shows the hut you're in and one **Switch hut** row, no longer the full list. Switch hut opens **Your huts** (`features/phone/huts-page.tsx`, at `/huts` on a hut and `capacitor://localhost/?huts` in the launcher): the hut you're in first, then the rest in the order they were added, a centered list with one line per hut, and **Add a hut** under it.

- Remove forgets a hut on this phone only (`forgetHut` in `lib/native.ts`). The hut and the account there are untouched; to add it back, scan a new code. If it was the hut the app opens into, the next saved hut takes its place.
- When the screen opens, every other hut is pinged with a no-cors fetch (`reachable`, 3 s). One that doesn't answer reads "Can't reach" and has a red Remove on its row. Any hut but the current one can also be removed by swiping left. Both ask "Remove <name>? Only from this phone."
- Signed out isn't a separate state: tapping such a hut opens its scan screen as before.
- The hut you're in has no Remove and no swipe; Sign out covers it.
- When the hut the app opens into doesn't answer, the shell's existing `?unreachable=<host>` launcher page reads "Can't reach <name>", with Try again, Your huts and Remove from this phone (no confirm, since you just saw it fail).

## Context
Huts that had been shut down or moved stayed in the menu forever: the only way to drop one was to open it and sign out, which a hut that doesn't load can't do.

## Why
The screen lives on the launcher too, so it works when no hut answers at all. A no-cors ping only tells whether a hut answered, not whether it is healthy; a hut answering 500 still looks fine until opened, which the shell already catches.

## Consequences
The menu no longer lists other huts, so switching takes one more tap. A host from the shell matches the first saved hut on that host, so two cloud huts on one host can't be told apart on the Can't reach screen.
