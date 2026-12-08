---
status: accepted
---
# Cloud is one multi-tenant OpenHut

## Decision
cloud.openhut.dev is one OpenHut server and one PGlite for every org, not a plane plus one install per org. Every table has an `org_id` that a Kysely plugin (`platform/org-scope.ts`) adds to each query, from the org the URL slug sets in AsyncLocalStorage. Self-host is the same code with one fixed org. Cloud adds managed options next to bring-your-own, never instead of it: the `credits` model provider beside the team's own subscriptions and keys, and a managed "Cloud" computer (one Boat box per agent) beside computers the org joins itself.

## Context
The plane (`packages/cloud`) ran sign-in, orgs and credits, and each org got its own install on its own Boat machine. That meant two apps, machine wake and sleep, and usage synced between them.

## Why
- All orgs share the same tables and schema, not a schema per org (owner, 2026-12-07), so most queries stay unchanged.
- Credits need no ledger or sync. Each org's credits key is its own OpenRouter key: limit = granted, usage = spent, and a 402 means out of credits.
- Teams keep their own subscriptions, keys and machines, as on self-host.

## Consequences
- A query with no org fails closed in Cloud, and `onSend` blocks a response that carries another org's row.
- Install-wide tables are `org`, `account` and `session` only. `computer` was install-wide until 2026-12-08, which let every org list (and place agents on) computers another org joined; it is now per org. A joining computer has no org in its URL, so `admit` finds its row by token across orgs (`orgScope.everywhere`) and the rest of its link runs in that row's org. A computer that existed before takes the org of the agents that run on it when `org_id` is first added; one with no agents stays in `org_home`. Boot loops run once per org (`orgScope.each`), and durable jobs carry `org_id`.
- `agent.net` is unique across orgs, which caps all orgs together at 250 agents.
- Credits belong to an org, not to the owner of several orgs.
