# Deploying OpenHut

> Partly out of date (2026-11-25): the site moved to the public repo and the Cloud is gone (`decisions/self-hosted-two-images.md`).

## openhut.dev (the installer site)
- A green `main` push runs `.github/workflows/deploy.yml`: the site's typecheck, `npm --prefix private/site run deploy`,
  and a check that `openhut.dev/` still sends curl to the stable installer and browsers to the site. `openhut.dev/` is
  **stable**: the Worker sends curl to `dl.openhut.dev/channels/stable/install.sh` (published by Promote). The edge
  channel (`openhut.dev/edge`, built from every `main` push) was removed 2026-11-25: after web-only nothing installed from
  it. Rerun the deploy by hand with `gh workflow run deploy.yml`.
- A build is numbered `<major.minor from packages/runtime/package.json>.<100 + the commits that touch install, packages/runtime, packages/common, packages/app or vendor>` (`scripts/image.sh`; the app is served by the runtime, so an app-only change is a new build too) (2026-11-18; it was the repo-wide commit count, so a site-only commit offered every runtime an update that restarted its agents; the +100 keeps it above the last such build, 0.1.95). The packaged desktop app writes its own `backend/BUILD` (`<app version>-<short commit>`), so an app update re-applies its agents once; its local runtime never offers installer updates (`latestBuild` is null in socket mode). Anything that drops commits (a squash or a history reset) makes new builds number lower than installed ones, so bump the minor first (0.2 after the first 2026-11-15 reset, 0.3 after the second, which squashed `main` to one commit).
- The repo secret `CLOUDFLARE_API_TOKEN` is the account token "openhut-site GitHub Actions deploy": Workers Scripts
  write, Workers R2 Storage write and Account Settings read and D1 edit (added 2026-11-22, so a failing D1 migration fails the deploy) on the owner's account, Workers Routes write on openhut.dev.
- Member alerts send from `no-reply@openhut.dev` through Cloudflare Email Sending (binding `MAIL` on openhut-cloud, set up 2026-11-22). Its DNS lives on the zone: `cf-bounce` MX and SPF, `cf-bounce._domainkey` DKIM, `_dmarc` p=reject. Never send a test to `git config user.email`: it's the GitHub noreply address, every send bounces and the domain's sending reputation drops to At Risk (dashboard: Email Sending › openhut.dev).
- `keys.openhut.dev` is a custom domain of openhut-cloud that only serves the passkey `apple-app-site-association`. The helper's App ID `dev.openhut.app.passkey` and its Developer ID provisioning profile (committed in `packages/desktop/native/passkey/`) expire with the Developer ID certificate on 2027-02-01: renew them together.
  R2 is account-wide because wrangler uses the REST objects API, which answers 401 to a bucket-scoped "Bucket Item" grant
  (those only work on R2's S3 API).
  `CLOUDFLARE_ACCOUNT_ID` is set next to it for wrangler in `desktop.yml`.
- (Historical; the Worker was deleted 2026-11-24.) The cloud Worker's Durable Objects were `Relay`, `WorkspaceV2` and `AccountV2` (bindings `RELAY`, `WORKSPACE`, `ACCOUNT`). Migration v4 (2026-11-24) added the V2 classes, so every account and workspace started fresh. v5 (2026-11-24, owner-approved) deleted `Workspace` and `Account` with all the pre-reset data: the key boxes, rooms, members and letters of v0.5.0 and earlier are gone. The first try put the delete in v4 together with the bindings' switch to V2, and Cloudflare rejected 26 deploys in a row (code 10061, "without also removing the binding that references it"): main stayed red for a day. Deleting a class destroys its data with no trash, so it's always its own deploy. First, nothing binds or exports the class. Then a later migration lists it in `deleted_classes`. Every push to `main` deploys, so a delete in the config fires on the next merge, whatever that merge is.
- The repo secret `PRIVATE_DEPLOY_KEY` is the private half of the read-only deploy key "openhut deploy.yml" on `openhuthq/openhut-private`; the deploy job uses it to check out `private/` (`decisions/private-submodule.md`). Deploy keys are on for the org since 2026-11-18. To rotate: `ssh-keygen`, `gh repo deploy-key add`, `gh secret set PRIVATE_DEPLOY_KEY`.
- DNS for openhut.dev and www is managed by the Worker's custom domains; the zone holds no other records. Wrangler's
  OAuth login can deploy but can't edit DNS, so a record in the way has to be deleted in the dashboard. It can delete a Worker's custom domains, though: `DELETE /accounts/<id>/workers/domains/<id>` with the `oauth_token` from wrangler's config. When adding a zone, choose manual DNS entry: the automatic scan imports the registrar's parking A records, and Worker custom domains then fail with "already has externally managed DNS records" (code 100117) until they are deleted.

- openhut.dev lives in the owner's personal Cloudflare account, not the Activepieces one. Wrangler's OAuth token there can create a Cloudflare Tunnel (`wrangler tunnel create`) and set its ingress and fetch its token over the API (`connectivity: admin`), but it can't write DNS (code 10000), so a tunnel's CNAME is added in the dashboard.

## M2 cutover notes (the Cloud on cloud.openhut.dev)
- Any public main push that moves the `private` pointer deploys the Cloud to production (cloud.yml runs on CI success). During a multi-PR build, disable cloud.yml first (`gh workflow disable cloud.yml`) and re-enable it at release.
- Route `/api/v1/tunnels/*` (WebSocket upgrades) to the Node app. Since M1b the runtime and the App open tunnels at `<API URL>/v1/tunnels/:computer`, and the App's API URL is `https://cloud.openhut.dev/api`, so the old `wss://cloud.openhut.dev/v1/relay` (the Worker) is no longer used.
- Move Google's OAuth redirect URI from `/v1/auth/callback/google` to `/v1/sign-ins/callback` in the Google console and in `identity/auth.ts` together; until then `GET /v1/auth/*` stays open for the callback.

## Phone live updates
- Phones update by signed packs (R6, M5): the release-key, Rekor and age checks live in the native shell. The old Worker's update host and its manual publishing workflow are deleted.

## The internal instance
- Retired 2026-11-19 (owner: no longer needed). internal.openhut.dev ran on the Hetzner box `hermes-agents` through the Cloudflare Tunnel `openhut-internal`; the box was rebuilt as a clean Ubuntu 24.04 to test adding a computer over Tailscale, and its data is gone.

## The GitHub repo and org (openhuthq)

- Both history resets (2026-11-15) replaced the branches only. GitHub keeps every `refs/pull/<n>/head` from before a
  reset pointing at the old commits, and anyone who can read the repo can fetch them. The oldest hold the internal
  instance's addresses and account names, all of them carry the author's personal email, and the old PR bodies name
  the internal host. Git can't delete those refs: before the repo goes public, delete and recreate it (the PRs go
  too) or ask GitHub Support to purge them.
- After a reset every other checkout is still on the old history. Rebase its work onto the new `main`
  (`git rebase --onto origin/main <old base>`) before opening a PR, or the merge brings the old commits back.
- Commits are authored with the GitHub noreply address (`git config user.email` in this repo). Merges made on
  github.com use the account's own setting, so "Keep my email addresses private" has to be on there.
- The org's profile picture is `hut.svg` on the dashboard's ink tile (`#0b0b0c`), 1024px. GitHub has no API for an org
  picture, so it is uploaded on the org's settings page; name, description and URL go through `PATCH /orgs/openhuthq`.
- The docs screenshots in `packages/docs/public/screenshots/` still show the Fast Monkey name and monkey (seed data
  only, no real people).

## Release targets (2026-12-07)

- A release goes to agents.activepieces.dev (Settings › Updates) and cloud.openhut.dev (Boat snapshot + `release` row). internal.openhut.dev is no longer a release target (owner).
- Cloud release: `BOAT_API_KEY=<from /etc/openhut-cloud/env on the plane> node packages/cloud/scripts/release.ts https://dl.openhut.dev/channels/stable/install.sh` builds the snapshot (~5 min). As of 2026-12-09 the plane runs `openhut-cloud-server` + `openhut-cloud-updater` and no `openhut-cloud-db` container, so the old `release` row insert no longer applies; check `/api/health` reports the new build. The cloud doesn't pick up a release by itself: click the update button in Settings on the org named by `OPENHUT_CLOUD_UPDATES` (`abuaboud`), which writes `/data/update/request` for `openhut-cloud-updater`. agents.activepieces.dev is on Tailscale (100.90.139.33); its SSH needs a one-time Tailscale browser check by the owner. On the host the data is the docker volume `/var/lib/docker/volumes/openhut-data/_data`, not `/data`. For the schema check, run the PGlite copy as the owner of its `pglite` folder (`stat -c %u:%g`); it moved from 100:101 to 101:102, and a hard-coded user fails with `ErrnoError 2`. Since 0.6.1311 (compose updates) a server adds missing columns and tables at boot (`db.column_added` in `docker logs openhut`), so the schema check before an update only reports gaps; it makes no new `app.before-<version>` copy, so there are none to prune. Right after an update the proxy fetches a new certificate and the site gives TLS errors for ~20s. New orgs start on it; running orgs move only once they're 2 releases behind. The plane's disk is small (38 GB, shared with craftblocks): before 2026-12-10 the cloud updater never removed old OpenHut images, so 42 of them filled the disk and an update crash-looped (`ENOSPC` in the boot backup, then `PGlite failed to initialize properly`, Cloudflare 502). It now removes unused `ghcr.io/openhuthq/openhut` images after a healthy swap, but `openhut-cloud-updater` itself keeps the image it was started from until it is recreated by hand, so check `df -h /` before a cloud update.

## No CI (owner, 2026-12-07)

- There is no CI workflow: `ci.yml` and its `gate` job are gone, and Promote builds main's tip without running tests.
  Checks run locally (`npm run check`) before a PR merges.
- The ruleset `main: gate` (id 27949186) must not require the `gate` check, or no PR can merge (nothing reports it now).
  On 2026-12-08 it required it again (#1005 sat BLOCKED with no checks; `--auto` waits forever): drop the rule in the ruleset, don't route around it per PR.
  Changing it is the owner's call in GitHub › Settings › Rules.
- Agent `MEDIA:` lines upload files from the agent's home (`/opt/data/home`) or the Hermes cache (`/opt/data/cache`,
  where screenshots land); any other path is posted as text.
- The control plane (`packages/cloud`) deploys by hand: `git archive <sha>:packages/cloud` piped to the plane over SSH,
  `docker build` there, then `sh /opt/openhut-cloud/plane-deploy.sh <tag>`. Env lives in `/etc/openhut-cloud/env`.

## CI: the gate, main and releases (2026-11-24)

Decision: `decisions/gated-main-and-tag-versioned-releases.md`. Plan and review: https://claude.ai/artifact/8wKKMcdB51mpH79DbgG4uw.

- `desktop.yml` runs on every push. On a branch, `changes` diffs against the merge base with main and picks the jobs.
  Only docs, `*.md`, `packages/docs`, `packages/phone`, `.agents`, `private/{site,brain}` and the deploy, cloud and
  phone workflows skip the three desktops. Server paths (install, runtime, common, tunnel, vendor, the lockfile,
  release.sh, image.sh, `private/api`) also run boat-boot. The runtime-image smoke test no longer runs in CI (2026-11-25,
  openhut#566): main pushes the image without it, and Promote runs it on the commit it releases before signing. A `private/` pointer bump runs the private/api
  typecheck and tests and the site typecheck (the `private` job). main and tags run everything and never path-skip.
  Runs on main are never cancelled (the newest waits); branch runs cancel older ones. `gate` needs every job:
  success or skipped passes, failure or cancelled fails. Ruleset `main: gate` (id 27949186, 2026-11-24) requires it
  from GitHub Actions on the default branch, blocks deletion and force-push, and has no bypass actors (admins and
  agents included). Repo auto-merge is on: `gh pr merge --auto --merge`. openhut-cloud has auto-merge off (2026-12-07), so its PRs are merged by hand once green; deploy the plane only after the matching openhut version is stable. A branch cut before #387 has no `gate` job and
  can't merge until it takes main.
- The app e2e also runs the invite (#394): Sam invites alex@example.com. A second app (its own home, CDP port and
  gateway port) opens the `openhut-dev://join#…` link from argv, quits before joining and still shows the invite after
  a relaunch. It then signs in as alex and joins, and shows "You’re in Sam’s team." Sam's running app sends the team key
  by itself; the test waits for it. The dev cloud's log is in `home/logs/cloud-api.log` in the artifact.
- E2e waits fail fast (#389): an exited app, a 401/403, or an agent that's `not_answering` or `no_seat` ends the wait
  at once. Limits are max(60 s, 2× the measured p95). Each wait's seconds, limit and outcome go into
  `evidence.json` `waits`, so re-measure from the artifacts, not by guessing. An app that dies at launch now fails in
  1 s; it used to wait 120 s.
- The agents' browser step opens a page the test serves on 127.0.0.1, not example.com, so a network blip isn't a red run.
- The Linux job runs app-e2e from `/tmp/e2e`: under the runner's workspace path, Chrome's `SingletonSocket` in the
  agent's own tmp passed the 108-byte Unix socket limit. Same reason the Mac runs want a short `--out`.
- **Linux auto-update is tested** (#391, 2026-11-24): every branch build makes a 0.0.1 AppImage and runs
  `update-test.mjs` on ubuntu (libfuse2t64, xvfb), by Restart and by quit, against a local feed with a test release key.
  It checks that the file on disk becomes the new AppImage (sha512), the version after relaunch, and that the agent
  survived. The feed needs the deb too, since `latest-linux.yml` names it.
- **The Mac update test runs on every branch build** (#392, 2026-11-24) with a throwaway self-signed "OpenHut CI"
  identity (`scripts/ci-identity.sh`). The script trusts it for code signing with `sudo security add-trusted-cert`, and
  makes a CI keychain with a known password as the default. Squirrel.Mac accepts 0.0.1 → new between two builds signed
  with it. The catch: safeStorage's Keychain item has a cdhash-bound partition list for a non-Apple identity, so the
  relaunched new build stopped on a Keychain password prompt, which blocks the main thread (no window, and the test
  timed out). With `CI_KEYCHAIN_PASSWORD` set, `update-test.mjs` sets the item's partition list to the new build's
  cdhash after the swap, which is what the Developer ID team id gives a release. Tags still run the real thing with
  Developer ID. A failed Mac update test leaves `update-test-<via>-failure.png` in the artifact. The macos job with
  update test and e2e takes about 16 min.
- **Releases take their version from the tag** (#388): nothing is committed. The tag run's build, server-runtime
  and image jobs run `scripts/set-version.ts <tag>` on their own checkout (desktop and runtime package.json plus the
  lockfile; the runtime reads its package.json at run time). Cut a release checks the version, then tags main's newest
  commit with a successful Desktop app push run, using `RELEASE_TAG_KEY`. No bump commit, no `release/vX` branch, so
  the main ruleset needs no bypass actor. main keeps the last committed version (0.6.2), so dev builds and edge show
  it; edge numbering is unchanged.
- **Deploys ship only green main commits** (#390): Deploy (site, edge, cloud Worker, the `:edge` image) and Cloud
  (Kamal) start on `workflow_run: Desktop app completed` on main and check out that run's `head_sha`. A dispatch
  (`publish` runs one) deploys main's newest green commit. Cloud runs Kamal only when `private/`, `packages/common`
  or `cloud.yml` changed since its last successful run, and its run name records the sha it deployed.
- Environments: `release` (main and `v*`) and `deploy` (main, made 2026-11-24). The signing, notary, Cloudflare and
  `CLOUD_SSH_KEY` secrets are still repo-level, readable by any branch that edits a workflow. Moving them needs their
  values, so the owner sets them in the environments (`gh secret set NAME --env release|deploy`) and then deletes the
  repo-level copies. The workflows already run those jobs in the environments, so nothing breaks in between.
- `node scripts/ci-stats.ts [--days N] [--branch b]` prints, per job, pass and fail p50/p90, queue p50/p90 and pass
  rate, plus the PR gate time (from push to a green gate). It costs about one API call per run, and the account's
  limit is 5000/h. Watch runs with `gh run watch <id> --exit-status --interval 60` or longer: on 2026-11-24, the
  default 3 s interval across several watchers plus ci-stats hit the limit and every `gh` call failed for 9 minutes.
- Baseline (2026-11-21 to 23, 212 runs): pass p50 is macos 9.9, windows 11.7, checks 3.6 min; fail p50 is macos 23.1,
  windows 24.4 min (the stacked 120–900 s waits); macOS queue p90 6.1 min. After the gate (2026-11-24, 17 gated
  branch runs): PR gate p50 10.7 min, p90 13.4 min from push to a green gate; pass p50 macos 9.2, windows 9.9,
  linux 5.3 (p90, with the Linux update test), checks 3.0, server smoke 3.4 min.
- The first real catch (2026-11-24, #398): the gate's e2e flaked "locked after sign-in" on all three OSes. It was two
  product races in sign-in (`openhut-gotchas.md`), not CI noise; the diagnostics added under the flaky policy (last
  `/api/cloud` body, `cloud.room_refused`/`cloud.locked` logs, the dev cloud's log in the artifact) found it.

### Reviewer loop

- Reviewers start when the PR opens, in parallel with CI, and get the run and evidence links.
- Every finding is a **blocker** or a **follow-up**. A blocker is a correctness, security or data-loss issue, or a
  missing test for the changed behavior, with a concrete scenario that fails. Follow-ups go to one tracking issue and
  never hold a merge.
- Two rounds at most. A third needs a new blocker that the fix itself introduced. Set `gh pr merge --auto --merge`
  after the first round with no open blocker: auto-merge doesn't look at labels, so a `review:blocked` label wouldn't
  stop it.
- The verification plan's "three reviewers, zero comments" applies to the v1 verification run, not to every PR.

### Flaky tests

- No blanket retries on test steps. Runner and infrastructure failures get one `gh run rerun <id> --failed`: queued
  then cancelled, a lost runner, a download error from npm, nodejs.org, PyPI, GitHub releases or electron.
- A test that fails and then passes on the same SHA is flaky. Open an issue that day. Fix it, or within 24 h move it
  to a non-blocking main-only job with the issue linked in the job name. It goes back into the gate after 20 green
  main runs.
- Never quarantined: install, sign-in, first agent answering, restart survival, the update tests, invite, the
  designated-requirement check. These are the release promises; if one is flaky, fix it first.
- Targets: main at least 98% green, PR gate p90 under 20 min (check with ci-stats.ts weekly).

## Releases (the app and the server runtime together)

Decision: `decisions/one-release-for-app-and-runtime.md`. A `v*` tag runs `.github/workflows/desktop.yml`:
- It stops unless the secrets `CSC_LINK` (the Developer ID Application `.p12`, base64), `CSC_KEY_PASSWORD`,
  `NOTARY_KEY_P8_BASE64`, `NOTARY_KEY_ID` and `NOTARY_ISSUER_ID` are set. There is no ad-hoc fallback: v0.1.2 (2026-11-18)
  was the first CI build, the repo had no signing secrets (0.1.0 and 0.1.1 were signed by hand on a Mac), and its ad-hoc
  signature made Squirrel.Mac refuse it on every 0.1.1 install while the app kept saying "Up to date". It also stops if the
  tag is already published: a published release never changes.
- `notarize.sh` always runs (Gatekeeper on the app and a quarantined DMG) and rebuilds the zip's blockmap after re-zipping
  the stapled app. Then the app must pass `codesign --verify -R "=<the previous release's designated requirement>"`,
  the same check Squirrel makes, and `packages/desktop/scripts/update-test.mjs` updates a 0.0.1 build to it twice (Restart
  button and quit) through a local feed, checking the relaunched version, its runtime and that an agent survived.
- There is no `compat` job or `scripts/compat.sh` any more (greenfield, 2026-11-25: no backward compatibility with old apps,
  runtimes or data). Still, an app parses `/api/admin` and lists with its own release's schemas, which are strict, so a runtime must never drop a field an older app requires: #197 removed `google` from Admin and v0.1.1 apps showed every updated runtime as offline (fixed in #204 by sending it again, optional in the schema). A new enum value, like a connection kind, breaks an old app's parse of that list.
- The Linux job adds the AppImage, deb and the server runtime of the same commit (`install.sh` and `openhut.tgz`, built with
  `BUILD=<version>` and its tarball URL on the release) to the draft, checks every file is there, adds the Windows `windows` job's `OpenHut-Setup-x64.exe` and `latest.yml`, then publishes. Publishing
  is the one switch: the app feed (GitHub `latest`) and `curl openhut.dev | sh` (a 302 to the latest release's `install.sh`)
  move together.
- Downloads (2026-11-18): the R2 bucket `openhut-releases` behind `dl.openhut.dev` (a custom domain, so the edge caches it).
  `scripts/r2.sh release` puts every app file under `v<version>/` (immutable), the four installers under `latest/` (5
  minutes) for openhut.dev's `/download/*` 302s, and `latest*.yml` at the root (1 minute) with their URLs rewritten to
  `v<version>/`, so updaters keep each version's blockmap for differential updates. Apps from 0.3.1 update from there
  (`publish: [generic, github]`; the first is the feed); older ones keep reading GitHub, which still gets every file.
  `scripts/r2.sh claude` mirrors the guest's `claude` (the `claude` job, before the Mac and Windows jobs). `r2 object put` caps a file at 300 MiB, so `r2.sh` sends bigger ones (the 0.4 Mac zip is ~470 MiB) with `aws s3 cp` to R2's S3 endpoint, using the same `CLOUDFLARE_API_TOKEN` as S3 credentials (key id = the token's id from `tokens/verify`, secret = SHA-256 of the token). A tag checks that first (`r2.sh check`). The OAuth wrangler login can't edit the zone's cache rules.
- **The runtime image** (2026-11-23, `decisions/runtime-image.md`): the tag's `runtime-image` job (`.github/workflows/runtime-image.yml`, called from `desktop.yml`) smoke-tests linux/amd64, then pushes `ghcr.io/openhuthq/runtime:<version>` for amd64 and arm64 (QEMU) and hands the index digest to `server-runtime`, which builds `install.sh` pinned to it; `publish` waits for it and moves `:latest` only after publishing. `deploy.yml` pushes `:edge` for openhut.dev/edge the same way. The package must be public, or servers can't pull: after the first push, set ghcr.io/openhuthq/runtime public in the org's package settings (the workflow checks an anonymous pull and fails until then). The smoke signs in to `private/api` (dev sign-in), so it needs `PRIVATE_DEPLOY_KEY`.
- **Pull a bad release:** `gh release edit vX --draft=true`, then `gh workflow run deploy.yml`
  so openhut.dev follows, and `gh release download <previous tag> --dir r2 && scripts/r2.sh release <previous version> r2` so
  dl.openhut.dev does (if the release before it has no `install.sh`, the deploy puts the main build back at the root). New
  installs and updates go back to the previous release; anyone already on the bad one stays there (downgrades are off), so ship
  the fix as the next version. Publishing a release runs the deploy itself.
- **No beta channel** (owner, 2026-11-25: "remove the beta release channel entirely"; betas ran 2026-11-22 to 11-25). One
  channel, stable. Main CI builds packs and pushes the runtime image per commit but publishes nothing; Promote
  (`promote.yml`, `promote`) signs main's newest green CI run's packs as stable, logs them in Rekor, announces them and serves
  `channels/stable/` (then the Cloud deploys); `halt` and `rollback` re-sign as before. `release-key.ts` refuses any channel
  but stable; `scripts/r2.sh release` writes only `latest*.yml` and `latest/`. The app pins electron-updater's `channel` to
  `latest` (and puts `allowDowngrade` back to false, which setting `channel` turns on), so an app still on a 0.5.0-beta.N
  reads the stable feed and moves at the next newer stable. The old `channels/beta/*` and `beta*.yml` on dl.openhut.dev are
  left as they are, never written again.
- **The version comes from the tag** (2026-11-24; before, a bump commit went to main or `release/vX`). In 2026-11-18,
  merging a bump to 0.2 made openhut.dev's root serve 0.2.151, so the v0.2.0 tag failed "servers will see it as newer"
  and went out as v0.3.0. A macOS arm64 job can sit queued and get cancelled when GitHub is short of runners;
  `gh run rerun <id> --failed` picks it up again.
- **The version must be above what openhut.dev serves.** Servers installed from the root before the first stable release run
  main builds numbered `0.1.1xx`, so the first tag is v0.2.0 or higher; the workflow refuses a lower one (it would never be
  offered to them).
- **No release is ever unsigned** (owner, 2026-11-18). The unsigned v0.1.2 release was deleted (its tag stays). The v0.1.3
  tag was pushed with the old workflow; its run was cancelled before it published. That run and the four older Desktop runs
  were deleted, because re-running any of them would use the old workflow and its ad-hoc fallback.
- **Except Windows, for now** (owner, 2026-11-18, v0.2.0): the Windows installer ships unsigned, so SmartScreen warns, until
  there is an Authenticode certificate (Azure Trusted Signing or EV). The Mac app is always signed and notarized.
- **The signing secrets** were set on 2026-11-18 for v0.2.0: `CSC_LINK` and `CSC_KEY_PASSWORD` from the Developer ID `.p12`
  the owner keeps outside the repo (same certificate as the login keychain's, SHA-1 `4827995B…`), and the three `NOTARY_*`
  from the App Store Connect team key "OpenHut" (`98ZYY47Q85`), whose issuer ID is on Users and Access, Integrations.
  Before a tag, run the workflow on the release branch (`gh workflow run desktop.yml --ref <branch>`): it does every check
  and uploads nothing, so a failing tag never leaves a half-made draft.
- Run `npm -w @openhut/desktop run dist` locally, then `update-test.mjs --from <old .app> --feed <dir with latest-mac.yml and
  the zip>` to see an update before tagging; it uses `OPENHUT_TEST_HOME` and never touches the real app's data.
- The Developer ID certificate expires on 1 Feb 2027; renew it in January and re-export `CSC_LINK`.
- Spending limits (Billing › Spend limits, set 2026-11-20 on Workers Paid): $10 a month each on Workers and on Durable Objects, both blocking, with emails at 80% and 100% to the account's email. Both count only usage past what the plan includes. When the Workers limit trips, every Worker on the account stops: openhut.dev, the installer, telemetry, the OAuth broker and the relay. To restore service, raise the limit above current spend; it resets on the billing day (the 20th). Wrangler's OAuth token has no billing scope, so change the limits in the dashboard or with `cf billing spend-policies`.
- Releases (before R4/R9): cut from Actions › Cut a release, a workflow since replaced by Promote (`promote.yml`). GitHub refuses the Actions app as a ruleset bypass actor on this repo (422 "must be part of the ruleset source or owner organization"), so the `v*` tag is pushed with a deploy key (secret `RELEASE_TAG_KEY` in the `release` environment; the tag ruleset lets deploy keys bypass). A tag pushed with GITHUB_TOKEN would not start desktop.yml; one pushed with the deploy key does.
- GitHub releases (2026-12-09): one per major version (0.6, 0.7), for self-hosters. Promote's `github-release` job, when the build's major.minor differs from the Latest release's, tags the promoted commit `v<OPENHUT_BUILD>` with the deploy key (`RELEASE_TAG_KEY`, `release` environment) and publishes a release with that `install.sh`. The `release tags` ruleset refuses `v*` tags from GITHUB_TOKEN, which is why releases silently stopped at v0.6.4 (24 Nov) until then.
- Before cutting, check `git ls-remote --tags origin 'v*'`: several sessions cut releases, and a version someone already tagged fails the run's first step ("vX is not higher than vX", 2026-11-22).
- Re-cutting a version that is still a draft: cancel its desktop.yml run, `gh release delete vX --yes --cleanup-tag`, then run Cut a release again; it tags main's newest green commit. A published release is never re-cut: bump the version.
- v0.5.0-beta.4 never published: its Mac app e2e failed (agents' browser step "isn't answering"); the draft stays. v0.5.0-beta.5 was cut 2026-11-23, then cancelled and re-cut the same night from main at c60077da (the invite and Request access fixes, verified on boxes) using the draft re-cut steps above; it needs the owner's offline signature (docs/release-signing.md) and the release-environment approval for `publish`.
- v0.6.0 (stable) cut 2026-11-23 never published: its Windows app e2e still drove the removed `OpenHut --mcp` bridge (fixed in #373); the draft stays. v0.6.1 cut from main right after. v0.6.0-beta.1 was cut first, then cancelled on the owner's switch to stable. A stable can't be re-cut with the same version once its bump is on main: the bump step's `git commit -am` has nothing to commit, so bump to the next patch.
- v0.6.1 failed the same Windows e2e differently: since sign-in first the app opens on Sign in and the first run makes no agent, so it waited 15 min. #374: desktop.yml checks out `private/` (PRIVATE_DEPLOY_KEY) and `app-e2e --cloud ../../private/api` boots a dev cloud, signs in as mo@example.com, saves the kit, makes Juniper and waits for `health: answering`. Run it on a Mac with a short `--out` (the agentd socket path caps at 104 bytes) and a free `OPENHUT_GATEWAY_PORT` when a dev runtime holds 8091. v0.6.2 cut after.
- Release tests that make data must sign in first (2026-11-23): since sign-in first, `POST /api/agents` fails without a session. `update-test.mjs` didn't check the reply, so v0.6.2's Mac job passed the update itself but failed on `kept=false`. Both `app-e2e.mjs` and `update-test.mjs` now take `--cloud ../../private/api` and sign in through `scripts/dev-cloud.mjs` (#382). Any new release check that creates records needs the same.
- When removing an app feature, grep `packages/desktop/scripts/app-e2e.mjs` and `update-test.mjs`. The app e2e runs on every branch push on all three OSes, and on every main commit. Until 2026-11-24, merges didn't wait for it (28 of 30 PRs merged within a minute, no branch protection, `desktop.yml` skipped `main`), so its failures only showed up at release. Now the `gate` check holds the merge (CI above). The Linux update test runs on every branch build; the Mac one runs on tags.
- v0.5.0 (stable) published 2026-11-23 09:14 UTC from main at c60077da, superseding beta.5 (its publish was cancelled before signing). Signed with the pinned release key (checked against `RELEASE_KEY` first), `publish` approved on the owner's say-so; latest-mac.yml serves 0.5.0.
- **Signed by GitHub** (owner, 2026-11-23, "keep the whole release process using GitHub" and "no need to manually approve things"): `publish` signs `release.json` with the `release` environment's secret `RELEASE_SIGNING_KEY` and publishes; no offline drive, no approval click (the environment keeps only its `main`/`v*` policy, no reviewers). Tradeoff: a GitHub compromise could now ship an update; accepted pre-release. The old offline key (`MCowBQYDK2VwAyEAs5x8…`) is retired, so apps up to 0.5.0 never accept a newer update and need a fresh download. `SHA256SUMS` in a release lists the files inside `openhut.tgz`, not the release's own downloads.
- First beta out: v0.5.0-beta.3 (2026-11-22), co-signed with the pinned release key and notarized; beta.1 and beta.2 were never published (beta.1 predated fixes, beta.2 failed the Mac update test).
- One session owns a release from tag to install. On 2026-11-22 v0.5.0-beta.4 was tagged twice: a second push moved the tag to a newer commit (admins bypass the tag rule), which started a new run and left the first run's Mac job cancelled mid-notarize. Check `gh run list --workflow desktop.yml` and `git ls-remote origin refs/tags/vX` before tagging, and never move a release tag; cut the next number instead.
- v0.6.2 published 2026-11-23 23:22 UTC from main at c4092f43 (Clear chat, adding a computer, Linux install errors, connections in the browser, Stop/Delete, Touch ID and faces on Approve). It took 7 tag pushes; see where-the-time-goes.md.
- Fixed 2026-11-24 by the fast-cycle rollout (CI section above): the version bump on main, the untested `cloud.yml` and private/api, deploys of untested main commits. Still open: moving the repo-level secrets into the environments (owner, needs the values).

- 2026-11-24: Deploy on main green again (run 45312732522) after the owner made `ghcr.io/openhuthq/runtime` public: the cloud Worker runs the add-only v4 (WorkspaceV2/AccountV2 live, old classes kept until the approved v5 delete), and openhut.dev/join serves the one-button page. v0.6.3 cut with "Cut a release" from the newest green main commit (version from the tag, no bump commit), run 45314266626, tag run 45314316845.
- v0.6.3 published 2026-11-24 03:12 UTC on the first try (tag run 45314316845, about 30 min from tag to published), cut by "Cut a release" from the newest green main with the version from the tag. Contains: native Linux app, agentd in the app, slim app, the one-button invite carried into the app, "Where should it run?", the prebuilt server runtime image, the sign-in "locked" races fix (#398), teammates chatting with shared agents (#395), servers printing their faces and reporting their real join result (#396, #397), and onboarding round-1 fixes.
- v0.6.4 published 2026-11-24 10:40 UTC on the first try (tag run 45371556367) from main b2d57b04: onboarding rounds 2–7 fixes, owner-signed agent records, how a computer joined, device removal (leaves every list, owner rotates team keys, removed tokens refused, removed computer notices), Linux .deb updates from Restart only with one pkexec. #443 (removed-from-team notice persists) landed after and ships next.
