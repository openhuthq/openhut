---
status: superseded
---

# The site and the brain are a private submodule of the public repo

Superseded 2026-12-07 (owner): the brain lives in this public repo under `brain/`, with names and personal details removed. openhut-private is archived. Nothing private goes in `brain/`.

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): the site moved to the public repo and this repo is only the brain, no submodule.

## Decision

Owner, 2026-11-18: `openhuthq/openhut` stays the public MIT monorepo and the place work happens. `private/` in it is the
submodule `openhuthq/openhut-private`, holding `site/` (openhut.dev, later `/ops` and cloud services) and `brain/`. This
is cal.com's layout. Both moved out with their history (`git filter-repo`); the copies in the public repo's history were
left as they were.

## Context

Three layouts were weighed (artifact: https://claude.ai/artifact/WYT5L48AVf3XWpc9iBRZC3): a private submodule in the
public repo (this), a fork that follows public, and a private monorepo mirrored out. Craftspace ran the opposite
submodule (public app inside a private ops repo) for four days in Sept 2026 and dropped it (its decision 000207): pointer
bumps, guards and CI blind to half the tree, and npm crashing on nested workspaces.

## Why

Outside pull requests land on the public repo normally, and nothing has to be synced. In this repo's history the site
never changed together with the runtime or app (0 of 20 site commits), so the pointer bump is rarely paired with public
work. Craftspace's npm crash came from listing the submodule as a workspace; here the site is a standalone package.

## Consequences

- `private/site` is its own npm package with its own lock, outside the workspaces. It reaches `@openhut/common` and
  `packages/docs` through the parent's `node_modules` and paths, so it only works checked out as `private/`.
- `npm install` runs `scripts/private.sh`: checks out `private/` if empty (fresh clone or worktree), puts it on `main`
  when that matches the pin, installs the site's deps, and sets `push.recurseSubmodules=on-demand`. Without access it
  does nothing, and the server's tarball has no `scripts/`, so installs skip it.
- `deploy.yml` in the public repo needs read access to the private repo to check out `private/`.
- Contributors can't see the brain or run the e2e (it serves releases with the site Worker). `CONTRIBUTING.md` asks for
  reasons in the PR description instead.
- Craftspace's brain-as-code connection has to point at `openhuthq/openhut-private`, where `brain/` is at the root.
