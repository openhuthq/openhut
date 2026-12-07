# How the OpenHut server works

The code carries no comments (Skyfleet's coding style), so the reasons live here.

## Processes and ports
- `:8787` is for the app: the JSON API, and the web app; there is no control MCP (`decisions/agents-change-themselves.md`). `:8081` is for agents only: the
  gateway. The firewall drops everyone else on 8081.
- The app never touches Docker. agentd does, as root, on a Unix socket with a fixed command set, one command at a
  time per agent.
- Agents have no Docker restart policy, so nothing starts them before the firewall. The app keeps the ones marked
  running running (reconcile, every 30 s). At start it re-renders every agent's files, so a new release, model mode
  or seat reaches agents created before it. A new release (`BUILD`) restarts every running agent once, so each
  mounts the new plugin and CLI; the build is recorded only when every agent took it, so a failed restart is retried
  at the next start.
- `/health` is 503 unless agentd answers and its firewall check passes. `started` tells the installer this process
  from the one it replaced.

## Data and secrets
- PGlite (Postgres in WASM) in `OPENHUT_DATA`, through Kysely's own PGlite dialect, which runs one query or
  transaction at a time (PGlite is single-user). `install_setting` is created at import time because settings and the
  auth secret load then.
- To read a running server's database, copy `$OPENHUT_DATA/pglite` (default `/data/app/pglite`) to a temp dir and open
  the copy with `PGlite.create(dir)` from `/opt/openhut/packages/runtime`. Don't open the live dir, because the server
  holds it single-user. The one owner is in `person`.
- `auth_secret` is created once; it keys every seal (AES-256-GCM) and every agent token.
- Agent token: `<id>.<hmac>` = HMAC(auth_secret, id), or HMAC(auth_secret, `id:epoch`) once `agent.token_epoch` was bumped
  by a revoke. Nothing else is stored; a deleted agent's token matches no row. The token is the gateway's only check
  (`decisions/auth-is-local-socket-or-tailscale.md`) and the stand-in for every brokered key (`decisions/credentials-broker.md`).
- `connection_event` has no foreign keys: calls stay in the audit after their agent or connection is deleted.

## Identity
- `team/identity.ts` (`decisions/app-aggregates-runtimes.md`). There are no people: every request is the one owner,
  a `person` row created on first use from `os.userInfo().username` (a partial unique index on `role='owner'` keeps it
  one even if two first requests race). `owner_id` and `person_id` columns stay and point at it; `migrate()` moves rows a
  removed teammate owned from before 2026-11-17 to the owner.
- Local (`OPENHUT_SOCKET`): every request on the 0600 socket is the owner.
- Remote: the server refuses to start without `OPENHUT_CLIENT_KEY_SHA256` (64 hex). A request is the owner only with
  `Authorization: Bearer <key>` whose SHA-256 (of the key string as sent) matches, compared with `timingSafeEqual`;
  otherwise 401. The server binds `OPENHUT_HOST` (127.0.0.1, or 0.0.0.0 inside the curl install's container so the
  host's published 127.0.0.1:8787 reaches it). An added computer is reached through the relay, never over the tailnet (`decisions/remote-computers-only-through-the-relay.md`).
- The connection sign-in callback carries its own state, not the key. Its address is `http://127.0.0.1:<port>`, which the Mac app turns into `app://openhut`.
- Telemetry never carries an email (`withoutEmails` on every event): the owner's `email` is only a Unix username now.

## Connections and the gateway
- An agent reaches a connection only while it holds a grant and its owner can use it, checked live on every call;
  grants need no restart.
- Agents are told which apps they can reach (owner, 2026-11-16): `SOUL.md` ends with one line naming the granted
  connections and pointing at `list_tools`. Without it an agent asked for an Excalidraw drawing never looked at its
  tools and wrote its own upload code. Only names and kinds go in, read from the database, so rendering needs no
  network and the file changes only when a grant does. A grant or its removal reapplies the agent's files, which
  restarts a running agent once so Hermes reads the new line; the gateway check itself is still live.
- `list_tools` matches its `app` filter against a connection's kind or name, in any letter case. It compared the kind
  exactly, so an agent that read "Excalidraw" in `SOUL.md` and asked for that app was told nobody had granted it a
  connection, and it drew an SVG by hand instead (2026-11-16).
- Editing an agent needs edit rights on it and access to every connection it holds, so nobody borrows a teammate's
  login through an agent.
- The gateway is plain `node:http`, so its limits are explicit: 8 requests in flight per agent, 1 MB bodies, headers
  within 10 s, 60 s per request; at most 2 calls per agent per connection at once.
- `/u/<name>/*` is the broker (`gateway/broker.ts`): the Claude seat, Codex, the OpenRouter, OpenAI and xAI keys and Telegram reach their APIs only through it,
  with the real key added there. It streams with a 120 s idle timeout instead of the 1 MB / 60 s caps, inside the same
  8-per-agent limit. The outside origins (Anthropic, Telegram, Slack, OpenRouter, OpenAI, xAI, Codex) are constants in `config.ts`, with no env var (2026-11-22, owner: no faking in dev); a unit test that needs a stub sets the `config` field before importing the module that reads it. Model providers, their keys, model lists and the one model per agent: `decisions/model-providers.md`.
- Postgres DSNs are parsed into explicit fields; any query parameter but `sslmode` is refused, because `pg` lets them
  override the host (`?host=`) or read local files (`?sslrootcert=`). `sslmode` keeps libpq's meanings, `prefer` by
  default: `pg` has no prefer/allow, so the connector tries TLS without verification, then plain (`allow` the other way).
- The address guard (`BlockList`, IPv4-mapped forms too) refuses loopback, "this host", link-local and agent networks.
  The gateway connects to the address it checked, but checks TLS against the DSN's name. Every HTTP integration
  (Convex, MCP servers, Google, OAuth discovery) goes through `guardedFetch`, an undici connector that checks the
  address of every socket it opens, so redirects and IP-literal URLs are covered too.
- Each kind is a `Connector` (`integrations/connector.ts`): `tools` and `call`. Tool lists are cached per connection
  for 5 minutes. Calls to signed-in connections run one at a time per connection, so a rotated refresh token is never
  used twice. Connection decisions: `decisions/openhut-connections.md`.
- A read-only transaction doesn't stop `COPY … TO PROGRAM` or server-file access, so roles that are superusers,
  members of one, or hold `pg_execute_server_program` / `pg_*_server_files` are refused. Each query runs through a
  cursor in the extended protocol: one SELECT/VALUES statement, at most 1001 rows in memory, 8 MB on the wire, and a
  reply over 64 KB is an error rather than a silently cut one.
- `OPENHUT_MODEL=test` serves a deterministic OpenAI-compatible model on the gateway port: `sql: <query>` makes it call
  `call_tool` with `postgres_query`, a tool result is echoed back, anything else is echoed. Runs are free and repeatable.

## Channels
- Slack: each agent is its own Slack app in Socket Mode, so nothing reaches into the server. The app checks the bot
  token (`auth.test`) and the app-level token (`apps.connections.open`) with Slack before saving them. Channels need
  an @mention; strangers' messages are dropped without a reply.
- WhatsApp: each agent gets its own number in bot mode. The bridge drops anyone not allowed before Hermes sees them.
  agentd runs the bridge's pairing mode inside the agent's container and keeps the latest QR payload; only people who
  can edit the agent see it. Approvers are compared as `<digits>@s.whatsapp.net`.
- Telegram: each agent is its own BotFather bot, run by Hermes's Telegram gateway (no relay of ours). The app checks the token with `getMe` before sealing it; people are numeric user IDs. Groups need an @mention.
- An agent anyone can message uses Hermes's `smart` approvals; approvals go to the owner (email, Slack ID, WhatsApp, Telegram ID).

## Skills
- The agent page shows an agent's skills (`GET /api/skills?agentId=`, learned first) as a full-width grid of cards under the two columns, filtered to Built in by default. Icons come from each skill's Hermes category folder; the rules are in `DESIGN.md`, Agent page. A skill opens in the same dialog as the instructions and saves with `PATCH /api/skills/:id`; ids are `<agentId>~<folder>~<folder>`. Anyone who can see the agent can read a skill; saving needs the right to change the agent. Skills can't be created from the dashboard. A learned skill can be deleted from its dialog (`DELETE /api/skills/:id`, behind a confirm); built-in ones can't, since they come with Hermes (owner, 2026-11-15).
- The files are the agent's own, so agentd (root) treats them as hostile (`packages/runtime/src/agentd/home/skills.ts`, reached through `home/home.ts`): it opens with `O_NOFOLLOW`, then checks through `/proc/self/fd` that the open file is a plain, singly-linked file at exactly that path under `/data/agents/<id>/skills`, and only then reads or rewrites it in place (never creates). A symlinked file or folder, a hard link, or a swapped `skills` folder reads as "gone". The tests need Linux, so they are skipped on a Mac and run in CI. To run them from a Mac: `docker run --rm --user node -v "$PWD":/repo:ro -w /repo/packages/runtime node:24 node --test test/agentd/home/uploads.test.ts` (and the other files in `test/agentd/home/`). Run them as a normal user: as root three symlink tests fail, on `main` too, and the swap-race tests need python3, which the full `node` image has and `-slim` doesn't.
- Deleting a skill runs `rm -rf` inside a throwaway `docker run --rm` of the agent image (runsc, uid 10000, no network, only the agent's home mounted). agentd can't delete the folder itself safely: every agent is uid 10000 on the host, so a `skills` folder the agent swapped for a symlink could point root, or uid 10000, at another agent's files. Inside the container a symlink can only resolve within that agent's own home.

## Memory
- Hermes's memory is two files in the agent's home: `memories/MEMORY.md` (shown as Notes) and `memories/USER.md` (shown as About people). Entries are separated by `\n§\n`, and the limits are 2,200 and 1,375 characters (Hermes defaults; we don't override them). `GET`/`PATCH /api/agents/:id/memory` read and rewrite them; the agent page shows them under Skills (owner, 2026-11-15).
- Hermes re-reads the file under its own lock before every memory change, so dashboard edits stick as long as each entry and the total stay under the limit; the service refuses anything else. It freezes memory into the system prompt when a session starts, so edits apply from the agent's next conversation.
- agentd rewrites a memory file in place with the same `O_NOFOLLOW` + `/proc/self/fd` checks as skills and never creates one, so a file the agent never saved can't be edited. It doesn't take Hermes's `.lock`, because Node has no `flock`; a dashboard edit racing an agent write could drop one of the two.

## Chat (threads)
- One chat per person per agent: `POST /api/threads {agentId}` returns that person's thread, creating it the first time. `POST /api/threads/:id/chat` takes only the new user message (or a retry, which drops our stored last answer and resends the message).
- Hermes keeps the history: each turn sends `X-Hermes-Session-Id: openhut-<thread id>` and only the new message, so Hermes loads the session from its own `state.db` and its compression sticks (sending the whole thread made it summarize again every turn, and sessions derived from the first message collided). Our `thread.messages` is only what the dashboard shows. Research: https://claude.ai/artifact/SVAPXrNB9c78UUspB3M7KG
- The reply is relayed as the AI SDK UI message stream: text parts, `data-tool` for each `hermes.tool.progress` event, then `data-calls` with the `connection_event` rows the agent wrote during the turn (allowed, denied, failed). The answer is saved in `onEnd`, also when the person stops it.
- `health` comes from `GET /v1/models` on the agent (3 s timeout, cached 5 s, re-probed by reconcile every 30 s). Starting until it has failed for 3 minutes in a row, then not answering. `status` stays the container state, which the e2e run checks.
- Admin › Containers › View opens a dialog of cards with `docker ps -a` for agent containers (agentd's read-only `containers` command) next to each agent's wanted state; rows that disagree are tinted. Agents with no container show as `none`, and reconcile recreates the container for one that should run. In Claude mode with no seat, health is not answering: Hermes is up but its model can't sign in.
- Every agent gets 1 GB and 1 CPU (4 GB with Browser on); agentd hardcodes it (`AGENT_MEMORY_MIB`, `AGENT_CPUS`) and the API takes no size. The per-agent "Computer" size (owner, 2026-11-13: Standard, Large, Extra large) was removed on 2026-11-17 (owner): the `agent.size` column stays in the database unread, an old move bundle's `size` is ignored, and `SPEC` went to `4` so a sandbox made Large or Extra large is recreated at 1 GB on its next `apply`.
- `OPENHUT_AGENT_API` points every agent at one URL; dev (`scripts/dev.ts` serves a fake Hermes on :18642) and the unit tests use it. `PORT` moves the app off 8787.

## Claude seat from the browser
- Admin › Claude seat › Set up opens a blank tab on the click (so the popup isn't blocked), then runs the bundled Claude Code's `setup-token` on the server (`admin/seat-sign-in.ts`), the way Skyfleet runs `claude auth login` (`skyfleet brain/decisions/sign-in-to-claude-from-the-web.md`). The dashboard opens its claude.ai link; the pasted code is typed into it and the 1-year token it prints becomes the seat, as if pasted.
- `setup-token` prints nothing without a terminal, so it runs under `script -qfec` (util-linux) on Linux, `expect` on a Mac, and on Windows the bundled Hermes Python with `pywinpty` (a Hermes dependency there, so it ships in `runtime/site`) running ConPTY, all 4000 columns wide so the token stays on one line. ConPTY passes the OSC 8 link through. Before that, Windows spawned `script`, got ENOENT as an unhandled `error` event and crashed the server (the dashboard said ECONNRESET); a spawn error now ends the sign-in instead. The link comes from the OSC 8 hyperlink, not the wrapped text. The code and Enter go in two writes 0.5 s apart: in one write, a full-length code plus `\r` is taken as a paste and the Enter never submits (a 48-character fake code didn't show it; the real ~87 did). A code is matched to its sign-in by the `#state` it ends with. An open sign-in lives in memory for 10 minutes in a temp `CLAUDE_CONFIG_DIR`.

## Conventions the code relies on
- Wording (owner, 2026-11-13): status text, notes and error messages don't repeat "OpenHut"; they say "the app", "this server" or "it". The name stays on the logo, page titles, sign-in and invite, and in text an outside app or assistant reads (the setup prompt, MCP and OAuth messages, the Slack manifest).
- Every agentd reply is validated with a Zod schema per command (`platform/agentd.ts`); a reply that doesn't match is a
  502 that says agentd and the app may be different releases. agentd's own
  follow-up work (the restart after WhatsApp pairing) goes through the same per-agent queue as a closure, not a
  socket command.
- `findRow` (`platform/db.ts`) is a raw `select *`: Kysely's builder can't take the table as a type parameter. It
  refuses ids not shaped `<prefix>_<8 chars>` before querying. Connections keep their own lookup so it never loads the
  sealed config.
- Updates pass the parsed patch straight to `.set()`: Kysely skips undefined fields, and `atLeastOneField` runs on the
  parsed body (unknown keys already stripped), so an empty patch is a 400 and never reaches SQL.
- Audit events go through `record({ action, actor, target })` (evlog), e.g. `person.removed`, `agent.created`,
  `connection.shared`. Background work logs structured fields (`build.applied {from, to}`,
  `reconcile.started {agent}`), never free text; tests match on those fields.
- Errors use the Stripe error shape.

