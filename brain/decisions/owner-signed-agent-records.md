---
status: superseded
---
# Agent records are signed by their owner

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): sealed, signed records are deleted; records live in the plain DB.

## Decision
2026-11-24 (coordinator for the owner, after round 2 of onboarding). An agent's record (name, instructions, face, running state) and its memory, skills and routines are written only by devices of the agent's owner, or of the team's owner. The control record (model, Run code, browser, where it runs, grants) was already owner-only. Teammates chat.

## How
- `common/records/allowed.ts`, write mode: `agentMay` needs the owner or a team owner for any change, and memory, skill and routine rows need the same. The cloud (`sealed-service`, same function) refuses a teammate-signed write, and a teammate's own runtime refuses to sign one (`client.write` checks first).
- Read mode keeps the old rule, so rows a teammate wrote before this stay readable, and a shared agent doesn't vanish for anyone.
- Migration: on each run-set refresh, the owner's runtime re-signs every agent record of theirs whose latest version was signed by someone else's device (`ownAgain` in `run-set.ts`). After that, only an owner-signed version can follow it. Readers refuse older versions they've seen (`ver` check), so a teammate-signed one can't be replayed over it.

## What it doesn't cover
A reader accepts a teammate-signed agent record that it never saw newer, because read mode stays lenient for old data. A teammate who could get the cloud to store a new teammate-signed row (the cloud refuses it) would need the cloud's help.

## Scheduled: strict reads
Make read mode as strict as write mode (drop the `mode === 'read'` allowances in `agentMay` and the memory/skill/routine branch) once **both** of these hold:
1. The minimum app and runtime version (`MIN_APP_VERSION` and the server's `minAppVersion`) is at or above the release that shipped PR #421, so every runtime that writes rows runs the stricter write rule and `ownAgain`.
2. At least one release cycle has passed since then (a week of beats from every runtime, or the e2e and stats show no runtime older than #421), so every owner runtime has had a refresh to re-sign.
Until then a teammate-signed row that was never superseded still reads.
