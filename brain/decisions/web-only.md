---
status: accepted
---
# Web only for now

> Partly superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): the Cloud and "Add a computer via the Cloud"; the web App stays.

## Decision
Owner, 2026-11-25. OpenHut is the web App for now. The desktop app (`packages/desktop`, Electron, Mac, Windows and Linux), the phone app (`packages/phone`) and end-to-end encryption are removed from both repos. What stays: the web App, served by the Cloud on app.openhut.dev; Cloud computers; your own Linux servers, added with install.sh ("Add a computer → run this command on your server"); the runtime, its pack and the Linux image; W1's managed signer, escrow and the keyring and member lists, which sign-in and join depend on; basic security (Google sign-in, validation, env secrets, VM isolation, credit limits, admins).

## Context
The desktop app, the phone app and end-to-end encryption (W2's opt-in, W3's teams, Touch ID and passkeys, the recovery kit, the knock and faces approval) each had their own release path, CI jobs and screens. Since W1 every account starts managed, with End-to-end encryption off, so most people never used the encrypted path.

## Why
- Owner: the desktop app and E2E slow development and take design attention. Make the app lightweight.
- One way in (the browser) and one key model (managed) means one sign-in flow, one release, one set of screens to design and test.
- Nothing is lost: everything is archived at a tag and can come back from history.

## Consequences
- Archived at the annotated tag `archive/desktop-and-e2e-2026-11-25`, on openhuthq/openhut (origin/main) and on openhuthq/openhut-private (main), pushed before anything was removed.
- Removed: the desktop app and its installers, notarization, shell update feed, channels and e2e harness; the phone app and its packs; W2 (End-to-end encryption opt-in, #550); W3 (#553 and private#65, closed with a pointer to the tag); Touch ID and passkeys; the recovery kit; the knock and faces approval UI; the site's download pages, links and download pill (Continue in web only), the security page that promised E2E, and `keys.openhut.dev`'s passkey association.
- openhut.dev/join redirects to app.openhut.dev/join (the fragment carries over); openhut.dev/open opens the web App.
- The release key and pack code moved from `packages/desktop` to `packages/release` (R3, R5 and install.sh still use them).
- PRs: openhut#565, openhut-private#68.
- To restore a part: `git checkout archive/desktop-and-e2e-2026-11-25 -- <paths>` in the repo it came from, for example `packages/desktop`, `packages/phone`, `.github/workflows/shell.yml`, `packages/app/src/features/settings/encryption.tsx`, `packages/app/src/features/cloud/unlock.tsx`, `packages/app/src/features/cloud/knock.tsx`, and here `site/public/security.html`, `site/public/join.html`; or revert the two PRs above. Expect to redo the wiring the removal PRs cut (routes, Settings rows, CI jobs).
