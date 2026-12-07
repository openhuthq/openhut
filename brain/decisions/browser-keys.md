---
status: superseded
---
# A browser is a remote screen with its own non-exportable key

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): no device keys or tunnel; browsers sign in to the main install.

## Decision
Owner, 2026-11-24 ("Accept, start W1"). The web app (app.openhut.dev, "Continue in web") is a remote screen for one of your computers. Each browser makes its own device key with WebCrypto (X25519 for the tunnel, Ed25519 to sign), created non-extractable and kept in IndexedDB. A computer approves each browser with Touch ID. The browser never holds the team key: every `/api` call goes through the end-to-end encrypted tunnel to that computer's runtime, which decrypts for it. The page is served from our Worker with a strict CSP and hashed, immutable assets. Browser access ends after 30 days unused or when removed.

## Context
"One local seam" (2026-11-23) removed the dashboard's relay client; the runtime still serves through the relay and admits only listed devices. Browsers can't set WebSocket headers, so a device sends its access token as the second WebSocket subprotocol after `openhut` (the relay answers `openhut`); computers keep `x-openhut-token`.

## Why
- Code served by a website can change under the user, so the browser holds as little as possible: a key it can't export and no team key.
- Reuses the runtime's relay serving and device list instead of moving cloud crypto into the browser.

## Consequences
- A computer must be online for the web app to do anything; with none online the web app says so and offers Download.
- `@openhut/tunnel` `connect` runs in browsers (`webKey`, `newWebKeyPair`); a Chromium test proves it (`packages/tunnel/test/browser.test.ts`, skipped on Linux without a display).
- Sign-in (W2): the API lets sign-in return to `WEB_ORIGINS` (default `https://app.openhut.dev`) and answers CORS for them (and for loopback origins in dev). A browser joins with the phones' Request access, with `os: 'web'`; the Mac's approval adds its key to the member list and sends no account-key letter (`cloud-service.ts` approve). Tests: `private/api/test/identity/web.test.ts`, `packages/runtime/test/server/cloud/web-browser.test.ts`.
- Next, the dashboard over the tunnel (W3), app.openhut.dev and invites (W4).
