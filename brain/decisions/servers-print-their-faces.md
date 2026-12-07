---
status: superseded
---
# A server asking to join prints its two faces

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): no faces check; a computer joins with a one-use code.

## Decision
2026-11-24, from onboarding round 1 (blocker B2; PRs #396, #397). A server that joins with the Relay command (`OPENHUT_JOIN`) keeps the faces check. The installer waits after the server asks and, once the owner presses Review, prints the two faces by name (`faceName()` in `common/cloud/cloud.ts`, read from `/health` `join.faces`). Then it prints Joined, turned down, or the reason the join failed. The app's face picker for a `request.server` says "Tap the two faces the server printed" and names every tile.

## Context
A server has no screen, but approval asked the owner to "tap the two faces on the new computer", and the installer said "check the six digits". The owner could only guess.

## Why not skip faces for a server that used the owner's join code
The code proves only that someone had the command. It sits on the clipboard, in shell history and on a shared screen while it's pasted. If someone else runs it first, theirs is the computer that asks, the owner (expecting a request) approves it, and that computer gets the workspace key. With the faces printed where the owner ran the command, a stolen code gets nowhere: the owner's own server says "couldn't join… used already", and no faces match.

## Consequences
- `/health` carries `join: { state, error, faces? }` when `OPENHUT_JOIN` is set. It's unauthenticated on 127.0.0.1. The faces are revealed only after Review, and they aren't secret from the server itself.
- The installer blocks until the outcome, up to 30 minutes, on both the Relay and Tailscale paths. The Tailscale enrollment shows "Asking to join", then the printed faces.
- A server asks under its host's name (`OPENHUT_NAME` from `uname -n`), not under the container's hostname.
