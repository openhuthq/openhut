---
status: accepted
---
# Routines: agents schedule their own follow-ups; the runtime runs them

## Decision
Owner, 2026-11-20: agents are proactive. An agent sets up, runs and clears its own **routines** through three gateway MCP tools (`schedule_routine`, `list_routines`, `cancel_routine`); the person only sees them (agent panel row and a read-only dialog with Stop). A routine is one `routine` row: a name, a plan the agent wrote to itself, `at` (once) or `cron` (repeating) with `until`. The runtime owns the schedule: a 60 s tick over `next_run_at`, `croner` for cron and the owner's time zone. A run goes back to the chat it was set up in: our Hermes plugin stamps that origin onto `schedule_routine` (`pre_tool_call` modify), pulls due runs (`GET /routines/due`), injects them with `inject_message`, and reports the reply (`post_llm_call`); dashboard-origin runs the server runs itself in the thread. Replaces `openhut-automations.md`.

## Context
The owner wanted follow-ups the agent manages (invoice chasing, reminders, watchers), not a form a person fills in. Design reviewed by UI, SRE, over-engineering, security and product reviewers to zero comments; screens and spec: the "OpenHut Routines" artifact.

## Why
- Outside Hermes, so Hermes can later be paused while idle and the runtime still knows what's due. Hermes's own `cronjob` stays off.
- No job-queue library: pg-boss and graphile-worker need a real Postgres server (LISTEN/NOTIFY, advisory locks); we run PGlite in-process with a few hundred rows.
- The gateway's origin check is the control, not the plugin stamp: the origin must be one of the agent's own chats (an allowed Slack channel or a DM, its WhatsApp/Telegram allowlist, only the owner's chat on an open number, or one of its dashboard threads), checked again at every run.
- A routine can't schedule another while the agent has a picked, unreported run, so a prompt-injected plan can't copy itself; caps bound cost, not persistence.

## Consequences
- Limits: 20 active routines and 100 runs a day per agent (in memory), every 15 min at most, `until` at most 90 days.
- A run not picked up in 5 min, or not reported in 30, fails ("Not picked up." / "No answer in time."; neutral words, never the agent's voice). Three failures in a row, or a failed once routine, stop it in red until the owner clears it. `failed` means OpenHut couldn't run it; anything the agent says is a told run.
- The server runs app-origin wakes one at a time per agent, so a wake stops retrying once its 30-minute report window has passed (`plugins/chat/wakes.ts`); otherwise one failing run (gateway ECONNRESET, ~15 min a try) held the agent for hours and its later runs failed "Not picked up.".
- Overdue runs (sleep, restart) fire once and the next time is counted from now. A routine whose agent is stopped stays due. Waking an idle agent comes with idle pause.
- Ended routines are deleted; the evlog line `routine.ended` keeps why. The latest run lives on the routine row; there's no run history.
- Routines move with the agent (`Moved.routines`, dashboard thread ids remapped).
- Proven end to end on 2026-11-20 with a real Hermes 0.23.1 native agent and the test model (a `routine: {json}` message makes it call `schedule_routine`), both paths: from the dashboard chat, and from Telegram through a fake Telegram API (`OPENHUT_TELEGRAM_API` points the gateway's Telegram broker at it; Hermes's real Telegram adapter long-polls it). Hermes logged "Plugin message injection admitted" into the same DM session and the reply went out with `sendMessage`. To rerun: agentd with `OPENHUT_SANDBOX=native` and `AGENTD_HERMES` set to an installed app's `Contents/Resources/backend/runtime`, the server with `OPENHUT_INSTALL_KIND=server OPENHUT_MODEL=test OPENHUT_AGENT_HOST_NET=1 OPENHUT_AGENT_GATEWAY=http://127.0.0.1:<gw>` and short `AGENTD_SOCK`/`OPENHUT_SOCKET` paths (macOS caps Unix socket paths near 104 bytes); keep agents off nets the installed app uses (its Hermes listens on 18600+net, and a clash shows as "Hermes answered 401").
