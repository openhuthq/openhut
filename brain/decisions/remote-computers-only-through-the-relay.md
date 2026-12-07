---
status: accepted
---
# Remote computers only through the relay

> Partly superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): the relay is the main install's own; Tailscale and the Cloud relay are gone.

Reinstated by the owner 2026-11-23 (#376): "remove tailscale transporter, just keep the relay like it was before, where tailscale for initial ssh but then it's always relay". The Tailscale SSH install no longer sets `OPENHUT_ROUTE=tailnet`; `install.sh` has no route, port 8788 or `tailscale serve`; the runtime has no `tailnet-link.ts` or `OPENHUT_TAILNET_PORT`. A computer added over the old route must be added again. The same PR fixed `install.sh` to accept the cloud's join code (`randomBytes(24)` base64url): since sign-in first it only took `openhut://join?…`, so every Add a computer failed.

## Decision
Owner, 2026-11-19. The app reaches every computer you add through the OpenHut relay (`phone-through-an-encrypted-relay.md`), after it joins with a code. Tailscale is only a way onto the machine: "over Tailscale" runs `curl … | sh` with `OPENHUT_JOIN` over `tailscale ssh root@<host>`, then the app accepts the join itself (no six digits) and names the computer after its tailnet host. There is no direct tailnet path any more: no `tailscale serve`, no `Admin.tailnetUrl`, no "by its address", no per-computer key file. `OPENHUT_CLIENT_KEY_SHA256` stays only for the Linux app's own runtime and the e2e.

## Context
Adding over Tailscale used to store `{url, keyFile}` and fetch `https://<host>` with a bearer key, beside the relay path that join codes use: two ways to reach a computer, a migration (`moveToRelay`) and `tailscale serve` in the installer. Nobody used the Tailscale path yet, so it was cut without a migration.

## Why
- One way to reach a computer: one thing to test, secure and explain.
- The join code is the same flow whether a person pastes it or the app runs it over SSH; only who runs the command changes.

## Consequences
- The code goes over stdin (SSH, then `docker exec -i`), never argv: it's accepted without digits, so whoever reads it first could join.
- A join code lives 5 minutes from when the app makes it, before the install starts. A slow first install can outlive it; the row then says to try again.
- If cloud.openhut.dev is down, every added computer is unreachable, and browser live view's bandwidth goes through it.
- Connection sign-ins on an added computer return to its own `127.0.0.1`, as join-code computers already did; a relay callback is still to build.
- Plain SSH (non-root, sudo) isn't a way in yet; add it when someone without Tailscale asks.
