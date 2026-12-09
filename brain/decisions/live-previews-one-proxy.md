---
status: accepted
---
# Live previews go through one proxy on the app's own address

## Decision
An artifact can show an agent's running dev server instead of its files (`publish_artifact` with `artifact` and `port`). The runtime serves it at `<app address>/live/<token>/` (`plugins/artifacts/live.ts`) and the agent runs its dev server with that path as its base. The proxy reaches the agent's port the same ways the runtime already reaches agents: Boat's `/host` link on Cloud (token kept server side), the computer link on other computers, the agent's address on this one. Files stay the default; publishing files ends the live preview. Boat's `/host` is called without `localhost`: agents bind 0.0.0.0, and Boat's localhost relay would hold that port instead (its docs: never `--localhost` for an app on 0.0.0.0; the preview answered 502). Boat sends its own host name, so Vite needs `server.allowedHosts`.

## Context
Owner, 2026-12-08: pick one solution that works for self-hosted and Cloud alike, tweak later. A wildcard subdomain per preview needs wildcard DNS and TLS that self-hosted installs don't have.

## Why
No DNS, TLS or Caddy change anywhere, and Boat stays replaceable behind one `hop` function. The preview runs in a CSP sandbox (an opaque origin), so the token in the path is the only key: the proxy drops the person's cookies and Authorization, strips Set-Cookie and adds `Access-Control-Allow-Origin: *` so the dev server's modules load.

## Consequences
The dev server must accept a base path (Vite `--base`, Next.js `basePath`, Astro `base`). Sites that need localStorage or cookies won't work in the sandbox. Keeping awake moves `agent.last_active_at` ahead and touches never pull it back. On Boat a sleeping box loses its dev server, so the agent starts it again after Edit live. The pane has no Publish button (owner, 2026-12-09: confusing next to live editing); to turn a preview into a static artifact, you ask the agent.
