# Install ⇄ control plane contract

The control plane never imports runtime code. It talks to each organization's install over HTTP, like a customer would.
This is what the public `openhuthq/openhut` install must provide. Everything here is general: self-host can use it too.

## Env the control plane sets on each machine

Once, on a new machine's first wake: `sh /opt/openhut-cloud/configure.sh 8787` (written by `scripts/release.ts`; it runs `install.sh proxy 8787` on the image kept in the snapshot) as root through Boat's command API, with these
in the command's `env`. `install.sh` must pass them into the `openhut` container and keep them on later runs (updates). A machine
restored from a saved snapshot already has them. The same values are also set as Boat's sandbox `env` at create.

| Name | Value | What the install does with it |
|---|---|---|
| `OPENHUT_BIND` | `0.0.0.0` | proxy mode publishes port 8787 on all interfaces, so Boat's public address reaches it (`install.sh` default is 127.0.0.1) |
| `PUBLIC_URL` | `https://cloud.openhut.dev/<org>` | its address, with a path (sameOrigin, cookies, redirect URIs, links) |
| `OWNER_EMAIL` | the owner's Google email (create only) | the first owner, so nobody else can claim the install |
| `AUTH_ISSUER` | `https://cloud.openhut.dev` | sign in through OIDC (below) instead of the owner password |
| `CLOUD_URL` | `https://cloud.openhut.dev` | links Billing and the organization menu (below) |
| `UPDATES` | `managed` | hides Settings › Updates; updates come from `POST /api/cloud/update` |
| `OPENROUTER_LABEL` | `OpenHut credits` | the label on the OpenRouter provider |
| `CLOUD_PROXY_SECRET_SHA256` | sha256 hex of the machine secret | proxy mode: listen on 8787 without Caddy, and reject every request whose `X-OpenHut-Proxy` header doesn't hash to this (so the machine's own Boat URL can't bypass the proxy) |
| `OPENHUT_PROXY_SECRET` | the same hash | the key the install checks a held Slack event's `X-OpenHut-Received-At` with |
| `CLOUD_BOOTSTRAP_SHA256` | sha256 hex of a one-time bootstrap secret (create only) | accept exactly one `POST /api/cloud/bootstrap` |

No key or token is in Boat's metadata: only hashes. Boat's hosted port is `INSTALL_PORT`, 8787 by default: the port the install
listens on in proxy mode.

## While the computer is not awake

A member's page load gets the app from the control plane's own copy of it, under `<base href="/<org>/">`, and every API call gets
`503` with `x-openhut-waking: waking` (or `failed`), `retry-after: 2` and `{ error, waking: { state, agents: [{ id, name, profile }] } }`.
The app sends the call again until it gets through. The control plane only knows Chief of Staff (`ag_eggchief`, profile
`egghead`), so the install's seed must keep that id. A member's WebSocket wakes it too and is held up to 20 s.

## Every request from the control plane

- `X-OpenHut-Proxy: <machine secret>` (always), and `Authorization: Bearer <admin token>` once bootstrapped.
- Every organization lives under one origin: `https://cloud.openhut.dev/<org>/…`. The proxy routes by the first path segment and
  strips it, so the install sees `/api/threads`, not `/<org>/api/threads`. Every other first segment belongs to the control plane;
  those are reserved, so no organization can take them.
- Boat routes by `Host`, so proxied requests and queued webhooks carry the box's own `Host`, `X-Forwarded-Host: cloud.openhut.dev`,
  `X-Forwarded-Prefix: /<org>`, `X-Forwarded-Proto` and `X-Forwarded-For`. Whatever the browser sent in `Forwarded`,
  `X-Forwarded-*`, `X-Real-IP`, `X-OpenHut-Proxy` and `X-OpenHut-Received-At` is dropped and replaced, and the control-plane cookie
  (`oh_cloud`) is removed.
- Answers come back with every `Set-Cookie` scoped to the organization: `Domain` is dropped, and a `Path` outside `/<org>` becomes
  `/<org>/`. A cookie named `oh_cloud` is dropped. Webhooks arrive at `/<org>/inbox/…` and are queued as `/inbox/…`.

### What the install must do with the forwarded host and prefix

The browser only ever sees the organization's address. The install must never use the `Host` header or a bare `/` path for
anything a person sees or a browser checks:

1. Run behind the proxy: `CLOUD_PROXY_SECRET_SHA256` puts the install in proxy mode (`config.behindProxy`), so Caddy doesn't
   run, the server listens on 8787 and Fastify's `trustProxy` trusts the one hop.
2. Trust the forwarded headers only on requests whose `X-OpenHut-Proxy` hashes to `CLOUD_PROXY_SECRET_SHA256`, and reject every
   other request (403), so nobody can reach the box URL directly or spoof `X-Forwarded-Host`.
3. `sameOrigin()` in `server/platform/live-service.ts` compares the `Origin` with `req.headers.host`. It must compare with the
   forwarded host instead: Fastify's `req.host` (which follows `X-Forwarded-Host` under `trustProxy`), or the host of
   `publicAddress()`. Otherwise the live socket and the agent browser answer 403 on Cloud.
4. Set the address from `PUBLIC_URL` at boot (`settings.address`), so `publicAddress()`, the cookies' `Secure` flag, every redirect
   URI and the OIDC `client_id` use the organization's address (`https://cloud.openhut.dev/<org>`), never the box host.
5. Serve the app under `X-Forwarded-Prefix` (the path of `PUBLIC_URL`): links, assets, the API base, websocket URLs and redirects
   all start with `/<org>`, and cookies are set with `Path=/<org>/`.

Every organization shares the cloud.openhut.dev origin, so the browser's same-origin policy does not separate one organization's
pages from another's or from the control plane's. Path-scoped cookies keep cookies apart; they are not a security boundary. The
install must not serve untrusted HTML or scripts (agent output, uploaded files) as pages on that origin.

## Endpoints the install serves (admin token unless noted)

| Call | Answer | Notes |
|---|---|---|
| `GET /api/health` (no admin token, but `X-OpenHut-Proxy` like every call: in proxy mode only loopback gets in without it) | `{ ok: true, version, build }` | a DB round trip; `build` (e.g. `0.6.1093`) is what the control plane compares with its `release` table's `version` |
| `GET /api/idle` | `{ idle, nextRoutineAt }` | idle = no turn running, every agent asleep, no socket with input in the last 15 min. `nextRoutineAt` ISO or null |
| `POST /api/cloud/bootstrap` (no admin token) | 204, else 403 | body `{ bootstrap, adminToken, openrouterKey, openrouterLabel }`. Only if `sha256(bootstrap) == CLOUD_BOOTSTRAP_SHA256` and never before; store the admin token and key encrypted |
| `PUT /api/cloud/secrets` | 204 | body `{ adminToken?, openrouterKey? }`, rotation: mint new, push, delete old |
| `POST /api/cloud/flush` | 204 | `CHECKPOINT` the database and `sync` the disk; called before every pause and nightly snapshot |
| `POST /api/cloud/update` | 202 `{ status, to }` | body `{ version }`: run the install's normal update to that release. `status: 'current'` when it already runs it; 409 when `version` isn't the latest release |
| `GET /api/export` (admin token, or a signed-in owner or admin) | a `.tar.gz` of the database | what "Export" on the Out of credits page opens (the owner wakes the machine for it even at $0) |

## Calls the install makes to the control plane (admin token as Bearer)

| Call | Body | When |
|---|---|---|
| `PUT /api/installs/members` | `{ address, name, members: [{ email, role }] }` | at boot and every time a person joins, leaves or changes role, or the team is renamed. `members` replaces the list the proxy lets wake the machine; a non-empty `name` becomes the organization's name on Cloud |
| `POST /api/installs/turns` | `{ agent?: { id, name }, usd? }` | at the end of each turn. `usd` is how much the credits key's OpenRouter usage (`GET /api/v1/key`) grew since the last report: overlapping turns share it loosely, the total is exact; absent before the first reading. Starts a sync |
| `POST /api/installs/refused` | none | OpenRouter answered the credits key with 401, 402 or 403. Answers `{ retry, balance }`; when `retry` is false the install raises `credits.out` so the app shows Out of credits |

## Calls the install's app makes to the control plane (browser, with the `oh_cloud` cookie)

Same origin as the install's app, so no CORS. `url` in answers is the organization's path address.

| Call | Answer |
|---|---|
| `GET /api/me` | `{ email, name, approved, balance, orgs: [{ slug, name, state }], suggestion: { name, slug }, organizations: [{ id, name, url, website }], owned, ownLimit }`; `balance` in dollars, `ownLimit` 0 while on the waitlist; 401 when signed out |
| `POST /api/organizations` | body `{ name }` (JSON). `201 { id, name, url }`; the address comes from the name. Same rules as the Organizations page: waitlist, 3 owned, reserved names. Accepted only with `Origin: https://cloud.openhut.dev` |

## Sign-in (OIDC)

Discovery at `${AUTH_ISSUER}/.well-known/openid-configuration`. Authorization code flow:

- `client_id` = the install's own address (`PUBLIC_URL`, `https://cloud.openhut.dev/<org>`), `redirect_uri` under `<client_id>/`, `response_type=code`, `state`, `nonce`; PKCE S256 optional.
- Token call: `POST /oauth/token` (form) with `client_secret` = the admin token, or with `code_verifier`.
- The ID token (RS256, keys at `/oauth/jwks`) has `iss`, `aud` = the install's address (`PUBLIC_URL`), `sub`, `email`, `email_verified`, `name`, `nonce`, and lives 5 minutes.
  It says only who you are. Membership stays the install's own person table: only invited people get in.

## Queued webhooks

Paths in `WEBHOOK_PATHS` (default `POST /inbox/`, `POST /api/slack/events`, `POST /api/telegram/`), matched after the `/<org>`
prefix (so `POST /<org>/inbox/…` from outside), always go through the
control plane's durable queue, answered `202` to the sender, and are delivered at least once, in order, once the machine is awake.
Each delivery carries `X-OpenHut-Received-At: t=<ms>,v1=<hex hmac-sha256(machine secret, "<ms>." + sha256hex(body))>`.
The install accepts an old Slack timestamp only with a valid header and dedupes by Slack `event_id`, Telegram `update_id` and
the inbox fingerprint. A 2xx marks it delivered; a 4xx (other than 408 and 429) or the 10th failure moves it to the dead-letter list.
Slack's `url_verification` is answered by the proxy and never reaches the install.
