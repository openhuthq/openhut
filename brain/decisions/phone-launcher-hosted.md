---
status: accepted
---
# The phone's launcher is served from openhut.dev/phone/

## Decision
The iPhone shell rewrites its built-in launcher (`capacitor://localhost/`, scan, Your huts, Can't reach) to `https://openhut.dev/phone/` with the same query. If openhut.dev fails or answers 4xx/5xx, it loads the built-in copy.

## Context
A phone saved on a dead hut (internal.openhut.dev) was stuck on a screen only an App Store release could fix (owner, 2026-12-09).

## Why
The site deploy builds the App into `/phone/`, so launcher fixes ship with each release, not through App Review. Saved huts live in Capacitor Preferences, which every origin can reach.

## Consequences
The native rewrite reaches phones only with the next store build. `/phone/` has its own CSP in `packages/site/src/worker.ts`, which lets it ping any hut. Android still uses the built-in copy until MainActivity gets the same rewrite.
