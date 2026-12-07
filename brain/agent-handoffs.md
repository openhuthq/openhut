# Agent hand-offs in channels

- In a Discord, Slack or Telegram thread, a tag from one agent to another only lands if the tagged agent has its own connected channel there (`mayReach` in `runtime/src/server/chat/index.ts`). Otherwise the tag was dropped with no message (SSRF incident, 2026-12-07: Egghead tagged Log Watcher in Discord and nobody heard).
- Each channel place is its own OpenHut thread, so an agent posting to Discord starts with none of the history of the thread it came from. Two agents then report different facts in public (22 vs 25 configs).
- Direction (post-mortem, not yet decided): the agent that owns the work talks to people itself; agents ask each other privately inside OpenHut; channels are only doors. Grok Bot works this way, and Tasklet makes a new agent only when its access must differ.
