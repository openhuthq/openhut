---
status: accepted
---
# Onboarding rules

> Partly superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): the recovery kit and Google sign-in rules.

## Decision
- **No agent without a model.** The first agent is one action, "Connect Claude and create": the Claude dialog opens from the card, and nothing is created until a model is connected.
- **An invite belongs to one email.** If the signed-in Google email differs from the invite's, say "This invite is for X. You're signed in as Y." with "Sign in as X", and create no account or recovery kit for Y.
- **Teammates chat; owners change.** Only the agent's owner (or the team owner) renames it, turns Run code on or off, or sets up channels. Teammates don't see those controls.
- **A recovery kit counts as saved only when it is.** Save file, or an explicit "I've stored it safely" check, not Copy. The screen says the 12 words plus the Google account open everything.
- **Say who invited you.** The join card and join page show "Invited by <name> to <team>".
- **Invitees keep their personal team** for now, but an empty one isn't shown as if it mattered.

## Context
Owner, 2026-11-24: independent users on every platform should be impressed by onboarding, including inviting and adding people, and it should feel secure. Round 1 (tester) and round 2 (independent persona panel: Mac owner, Linux friend, Windows teammate, security admin; scores 6–7/10) found these gaps. The owner asked for no questions, so the coordinator picked these defaults.

## Why
Each rule removes a dead end a first-time user hit (an agent that can't answer, an account made for the wrong email, owner controls a teammate can't use) or makes a security promise honest (the kit, who invited you).

## Consequences
The loop runs until the panel has zero comments; changes to these rules need a new decision note.
