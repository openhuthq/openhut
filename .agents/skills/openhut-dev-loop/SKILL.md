---
name: openhut-dev-loop
description: Run and prove an OpenHut change. Use before starting work, when you want to see a change working, take a screenshot for a PR, or decide whether a change needs CI. Web app first, the browser run and image smoke in CI.
---
OpenHut is a web app. You see a change in a browser in seconds.

**0. Just need the real app to look at?** (an agent comparing the site mock, docs screenshots)
- `npm install` once, then `npm run demo`. It starts the whole app with agents in memory and the test model: no Docker, no keys, no `.env`, on Linux (as any user, headless) or a Mac. It seeds Ops, Growth and Support into a throwaway data folder (deleted on Ctrl-C) and prints `Open http://127.0.0.1:<port>/`, which opens straight into the app.

**1. Start the web app (every change)**
- `npm install` once per worktree, then `npm run dev`. It prints the Vite URL (5173 or the next free port). Open it in Claude in Chrome: it opens straight into the app, no sign-in (Vite's `/api` proxy adds `Authorization: Bearer dev`).
- `npm run seed` adds sample agents to a fresh `.data`, and the sample Orders DB only with `SEED_POSTGRES_DSN` set to a database it can reach (OpenHut checks a database before saving it). On a Mac the agents are refused (firewall off), so the seed finishes only on Linux. `npm run reset` wipes it.
- A second data folder: `OPENHUT_DATA=.data-<name>` inside the worktree. Keep the path short: macOS caps Unix socket paths at about 104 characters, and a long one fails as `EADDRINUSE` on `agentd.sock`.
- Agents are Docker containers (gVisor where `runsc` works). They start only where the agents firewall applies (Linux, agentd as root), so on a Mac screens and the API work and agents stay stopped; the image smoke in CI runs real ones.
- Edit, and Vite hot-reloads. A runtime edit needs Ctrl-C and `npm run dev` again.

**2. Pick the proof by what you changed** (`git diff --name-only origin/main`)
- `packages/app/**`, `packages/runtime/**`, `packages/common/**`: the web app is the proof. Take a screenshot at the Vite URL and run `npm run check`. Done.
- `install/**`, `scripts/image*.sh`: CI's runtime image smoke proves it (Promote, or `runtime-image.yml` by hand). Don't build the image locally to check.
- `site/**`: `npm --prefix site run typecheck` and `npm --prefix site test`.

**The browser run**
- `scripts/web-e2e.sh` starts a fresh dev stack, opens the app in Chrome (playwright-core), checks the shell renders with no sign-in and Settings › Computers shows This computer, and saves screenshots. CI's gate runs it.

**3. Ship**
- Open the PR with the first push, start one background `gh run watch <id> --exit-status`, and end the turn. CI is the merge gate, not the loop: never wait inside a turn to see a change working.

**Testing chat by hand** (`npm run demo`, the test model in `gateway/test-model.ts`)
- `slow: 20 <text>` streams the echo word by word over 20 s: use it to watch streaming and to press Stop mid-reply.
- `call: {"tool":"…","args":{…}}` or `calls: [ … ]` runs tools, then replies with the result; a made-up tool name fails. `card: Title` replies with a card. The in-memory sandbox runs commands instantly, so Stop during a long tool only shows on a real box.
- Real model on a Mac: `OPENHUT_MODEL=claude npm run dev` (any value but `test`; the startup line still says test model), then the owner signs in to Claude in Settings › Models. Tools still run in the in-memory box, so commands print nothing.
- The composer's Stop ignores a press without a pointer-down and any press within 500 ms of it appearing: a script's `button.click()` does nothing, so use a real click about a second after sending.

**Gotchas**
- Two worktrees can each run `npm run dev`: ports step to the next free one. Stop your own processes by PID (`lsof -tiTCP:<port>`), never `pkill -f`.
- Dev has one user, so teammates in a thread can't be seen. To fake them, in the page's console: `(await import('/src/lib/thread-live.ts')).liveThreads.receive({ type: 'presence', thread: '<thread id>', people: [{ id: '2', name: 'Zaid Haddad', email: 'zaid@example.com', state: 'typing' }], agent: { state: 'idle' } })`. Vite serves the same module, so the app shows them until the server's next presence event.
- Raw HTML (`dangerouslySetInnerHTML`) is allowed only for art built into the app. A new file that uses it must be added to the list in `packages/app/test/lib/hostile.test.ts`, and no user data (names, emails, messages) may go inside the HTML: put names in attributes like `aria-label` and `title` instead.
- After switching branches in a worktree, the running `npm run dev` can keep serving the old files: the file watcher stops seeing edits. If a change doesn't show (check with `curl localhost:5173/src/<file>`), stop the dev server by PID and start it again.
- `npm run demo` stops (and deletes its data) when its Vite dies, so don't kill Vite to fix a stale watcher: start a second Vite on another port against the same runtime (`PORT=<runtime port> node node_modules/vite/bin/vite.js packages/app --port 5180`, with `server.watch.usePolling` in a config) and open that.
- To show an ask card in a demo thread without a real agent, call the agent's MCP tool on its gateway (`POST <gateway>/api/v1/mcp`, `authorization: Agent <token>` from `agentd/agent-conf/<id>/.env`) with `origin: { platform: 'api_server', chat_id: '<agent id>' }` in the tool's arguments; without `origin` it answers "You can only ask from a chat you're in".
- Cloud-only UI (rows gated on `cloudUrl`, `/api/cloud/*`) doesn't show in `npm run dev`. To test it: `npm --prefix packages/app run build`, then boot `packages/runtime/src/server/app.ts` once with `OPENHUT_CLOUD=http://localhost:<port> PORT=<port> OPENHUT_DATA=<dir>` to create the schema, and stop it. Insert an approved `account` and a `session` row (`token_hash` = sha256 of a test token) into `<dir>/pglite` with PGlite, restart, and `POST /api/cloud/orgs` to make an org. Google sign-in won't work locally, and Claude in Chrome blocks setting the `openhut_session` cookie from page JS, so put a few-line Node proxy in front that adds the cookie header, and open `/<slug>/` through it.
