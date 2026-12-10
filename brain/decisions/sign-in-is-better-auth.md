---
status: accepted
---
# Sign-in is Better Auth, on every edition

## Decision

2026-12-10, owner: "We don't want to vibe code our authentication." Sign-in on self-hosted and Cloud runs on Better Auth 1.7.30 (`team/auth.ts`, `team/auth-controller.ts`): email and password (self-hosted only), Google, email magic links (whenever an email server is set) and two-factor (TOTP plus 10 backup codes) for everyone. Our own code keeps only invites, roles, owner claim, phone sign-in and `reset-owner`.

## Context

The hand-rolled sessions and Google flow had no 2FA and no email sign-in. Better Auth runs on our PGlite through its Kysely adapter (`CamelCasePlugin`), mapped onto our tables: user → `account`, session → `session`, plus `auth_account` (password hash, Google link), `auth_verification` and `two_factor`. Passwords keep our scrypt hash, so nobody resets.

## Why

- 2FA applies to every way in: a plugin (`openhut-two-factor-everywhere`) runs the two-factor check after `/magic-link/verify` and `/callback/google` too, so a magic link or Google sign-in also asks for the code. Better Auth only checks it on the password sign-in.
- Better Auth's rate limiter is off: behind our proxy it sees one IP for everyone. Our own limits (per email and per IP) wrap `/api/auth/*`.
- The old `openhut_session` cookie is still read for one release, so nobody is signed out by the update.
- Admin "Turn off two-factor" for members and `reset-owner` (which also turns it off) are the recovery paths; no support desk.

## Consequences

- A magic link to an account whose `email_verified` is false makes Better Auth delete that account's password and Google link first (`revokeUnprovenAccountAccess`), so a mailbox owner never inherits access someone else set up. We mark verified: the owner, anyone who joined through an invite sent to that same email, Google accounts, and every account that existed at the switch. Someone who joined by a copied link and then uses an email link loses their old password and sets a new one with Forgot password.
- Turning 2FA on/off and new backup codes need the password when the account has one (Better Auth's `shouldRequirePassword`).
- The magic link's sender is the team's SMTP (Settings › Admin › Email); Cloud's is `OPENHUT_SMTP` (Resend, `sign-in@openhut.dev`).
