---
status: accepted
---
# Web first, Electron last

## Decision
Owner, 2026-11-24. OpenHut is developed as a web app: `npm run dev` (runtime, local cloud, Vite on localhost) is the everyday loop and its screenshot is proof for renderer, runtime and cloud changes. Unpackaged Electron (`npm run app`, `npm run e2e:app`) is the endgame, for `main.mjs`, `preload` and native features. Packaged builds run only in CI, as the merge gate. The dashboard reaches Electron only through `renderer/src/lib/desktop.ts`; new work goes into runtime `/api` routes before it goes into a `desktop` call. Procedure: `.agents/skills/openhut-dev-loop`.

## Context
Agents proved changes on packaged builds and CI: the 2026-11-24 onboarding loop spent 35 of 1,202 agent-minutes using the app and waited 12–18 min a round for CI's Linux build (`where-the-time-goes.md`).

## Why
- A survey of 11 desktop apps (VS Code, AFFiNE, Element, Mattermost, Jan, Hoppscotch, AnythingLLM, Bitwarden, Insomnia, Bruno, Signal): 7 develop the UI in a browser, all 11 keep native calls behind one seam, none uses the packaged app as the loop, and none runs the full packaged matrix on every PR. Write-up: https://claude.ai/artifact/9m4PXsozdTFCvAXrMQevGh
- The desktop app is already the dashboard plus the runtime in a thin shell, so the browser sees almost everything.

## Consequences
- Root scripts are `dev`, `seed`, `reset`, `check`, `test`, `typecheck`, `build`, `app`, `e2e:app`, `release`.
- Flows that live in the main process (first run, kit save, invite keep, prefs, computer enrollments) can't be seen in the browser until they move to the runtime; that's the next step.
- Bugs that only exist between the main process and the socket (a DELETE without `content-length`) still need `e2e:app` or CI. Next: Vite proxies to the same socket the app uses.
