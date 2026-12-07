# Cloud sign-in is Better Auth, bent around the device key

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): no Cloud; sign-in is email and password on the main install.

2026-11-22. Owner: "We don't want to vibe code our authentication." OpenHut Cloud's Google sign-in, sessions and
revocation run on Better Auth 1.7.18 (first in the old Worker, deleted 2026-11-24; now `private/api/src/identity/auth.ts`), with one custom plugin, `openhutDevice`, that
keeps what the hand-written HMAC sessions gave us.

## Shape

- `authOf(env)` builds one `betterAuth()` per env object (WeakMap): D1 `STATS` through Better Auth's own D1 dialect,
  `basePath /v1/auth`, Google only (`openid email`, online, `select_account`), `accountLinking: false`,
  `disableSessionRefresh`, 30-day `expiresIn`, Better Auth's limiter off (the `LIMIT` binding stays), telemetry off.
  It returns nothing without `BETTER_AUTH_SECRET` (and Google keys outside dev): `/v1/auth/*` answers 503, and access
  tokens never verify. Fail closed.
- Google's redirect is still `https://cloud.openhut.dev/v1/oauth-authorizations/callback` (`redirectURI` on the
  provider), so the Google client needs no new URI. `worker.ts` sends a callback whose `state` has a dot to the
  connection broker (its sealed state), anything else to Better Auth's `/callback/google`.
- `openhutDevice`:
  - `onRequest` allowlist: only `POST /sign-in/social`, `GET /callback/google`, `POST /openhut/session`,
    `POST /openhut/token`, `GET /error`. Everything else in Better Auth (get-session, list-sessions, update-user,
    sign-out, generic oauth2 sign-in...) is 404, so a session token in a cookie or header opens nothing.
  - before `/sign-in/social`: a strict body `{ provider, device, redirectUrl (loopback), state }`; no `idToken`
    sign-in, no client callback URLs. The device, loopback and runtime state ride the OAuth state as
    `addOAuthServerContext` (server-trusted, not `additionalData`).
  - `databaseHooks.session.create.before`: refuses a session with no device in the OAuth state, stamps
    `session.device` and `session.sub` (the Google account's `accountId`). Accounts drop Google's tokens (we never use
    them).
  - after `/callback/:id`: makes a 5-minute one-time code (verification row → session token), clears the session cookie
    in the browser, and redirects to the loopback with only `state` and `code` (or `error`).
  - `POST /openhut/session {code, signature}`: the session's device signs `openhut/session\0 | code`; the code is
    consumed once (`consumeVerificationValue`). Answers `{ token, refresh, sub, email, expiresAt }`.
  - `POST /openhut/token {session, signedAt, signature}`: the session's device signs `openhut/refresh\0 | session |
    signedAt` within 5 minutes; the row must be under 30 days old. Answers a new access token.
- Access token: Better Auth's own `signJWT`/`verifyJWT` (HS256) with `BETTER_AUTH_SECRET + "\0openhut-access"`,
  `{sub, email, device}`, 1 hour. Routes, the Account DO and the room socket verify it with no I/O, and the socket
  closes at its `exp`, as before. The session token (refresh) is never accepted as a Bearer.

## Why these choices

- `sub` stays the Google `sub`, never Better Auth's `user.id`: the Account DO name, room `meta sub:<email>`, key-box
  proofs and the key chain all use it, so accounts carry over. Linking is off so a user has exactly one Google account
  row (a different `sub` with the same email gets `account_not_linked` instead of joining someone's account).
- No `bearer()`, no `jwt` plugin, no cookie cache: the bearer plugin would make the 30-day session token a room
  credential (a stolen token would live 30 days), and the jwt plugin needs a JWKS read to verify. One signed hour-long
  token keeps a stolen token to 1 hour and room calls at zero D1 reads.
- Room-issued tokens stay a tiny room path (`room.deviceSession` → `access.mint`, 1 hour, no Better Auth row). The
  signed member list is the authority there, there is no Google sign-in to hang a session on, and the device re-signs
  every hour anyway.
- Revocation: `revoke()` deletes Better Auth sessions `WHERE device = ? AND sub = ?` through its adapter. The room
  calls it only for the signer's own dropped devices (Not me); a removal from a team room only shuts that room, as
  before. Access tokens already out live at most an hour. `revoked_key` is dropped by `0003_auth.sql`.
- Dev: `DEV_SIGN_IN=1` with a loopback `AUTH_URL` swaps Google for `genericOAuth` provider id `google` (it shadows the
  social provider, so the same `/sign-in/social` and callback run) with in-process `getToken`/`getUserInfo` on
  `dev-google.ts`. Production (`AUTH_URL` unset) never builds it, and `/v1/dev/sign-in` stays 404.

## Ops

- `BETTER_AUTH_SECRET` is a Worker secret (`npx wrangler secret put BETTER_AUTH_SECRET` in the old Worker); the deploy
  warns when it's missing. Dev passes one as `--var`, with `AUTH_URL` (override it with another `--var` when wrangler dev
  runs on another port).
- The deploy runs `wrangler d1 migrations apply openhut-stats --remote` before `wrangler deploy`. 0001 and 0002 were
  recorded remotely by hand (checked 2026-11-22). `node:sqlite` runs the same SQL in tests; the workerd test applies it
  with `wrangler d1 migrations apply --local`.
- `nodejs_compat` (Better Auth imports `node:async_hooks`) and `minify` are on: 948 KiB / 267 KiB gzip, from 297 / 68.
- Old HMAC sessions stopped working on the switch: each Mac signs in once (Offline until then).
