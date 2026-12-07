---
status: superseded
---
# Servers run a prebuilt runtime image, pinned by digest

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): two images (`openhut` and `openhut-runtime`), updated by `install/swap.sh`; no release signing.

## Decision
Owner, 2026-11-23. A remote computer runs `ghcr.io/openhuthq/runtime`, one image per release that holds everything a server needs, instead of `install.sh` assembling a `docker:dind` container on the machine. Isolation stays exactly as before: one privileged container with its own dockerd, each agent in its own gVisor (`runsc`) container with the same flags, the same `AGENT`/`AGENT-IN` firewall and fence. Supersedes the install half of `openhut-installs-in-one-container.md`.

- **The image** (`install/Dockerfile`, built from the release's `openhut.tgz`): the pinned `docker:28-dind` base, Node from Alpine, gVisor, the release tree and its `node_modules`, Claude Code, agent-browser, the WhatsApp bridge (from the Hermes image, prebuilt) and the pinned Hermes agent image itself as a zstd `docker save` (`/opt/openhut-agent`), loaded into the inner Docker on the first start as `openhut/hermes-agent:<pin digest>` (`AGENT_IMAGE`). Nothing downloads on the server. Every download in the build is checked against a pin in the Dockerfile; `CLAUDE` must equal `native-runtime.json`'s.
- **The pin**: `scripts/image.sh` builds it from a release folder and writes `image@sha256:<index digest>` into that folder's `install.sh` (`RUNTIME_IMAGE`). `install.sh` is in the signed `release.json`, so the image is covered by the release signature the way `openhut.tgz`'s sha256 is, and Docker refuses any other content for that digest.
- **The run** (`runtime()` in `install.sh`): `docker run -d --name openhut --hostname openhut --restart unless-stopped --privileged --read-only --tmpfs /run:size=256m --tmpfs /tmp:size=1g -v openhut:/var/lib/docker -v openhut-data:/data -p 127.0.0.1:8787:8787 --log-opt max-size=10m --log-opt max-file=3 <image@digest>`, labelled with its build and agent image.
  - `--privileged`: dockerd and runsc need it inside (cgroups, mounts, iptables, seccomp); as before, it's not the wall. The wall is gVisor plus the firewall around each agent.
  - `--read-only` root with `/run` and `/tmp` on tmpfs: the image can't be changed from inside; state lives only in the two volumes. `/etc/openhut`, `/var/log/openhut` are symlinks into `/data`, `/etc/agentd` into `/run`.
  - `openhut` volume: the inner Docker (agent containers and the loaded agent image), the same name the old container used, so it carries over.
  - `openhut-data`: `/data` (database, agents' homes, rendered conf, env, logs, update log, install lock).
  - `127.0.0.1:8787` only, as before; the relay and the tailnet reach it from inside.
  - No memory or CPU limit on the container: it is the server's whole purpose; each agent keeps its own `--memory`, `--cpus`, `--pids-limit`.
- **Install, update, pair** are one path: on the host, `install.sh` checks Docker, pulls the pinned image and runs `install.sh swap` from that image in a throwaway container `openhut-install` with the host's Docker socket and `openhut-data`. It takes the lock (`/data/install.lock`), writes the env (the join code still only over stdin), and: no container → run it; same image → restart with the new env (pairing); another image → stop, copy `/data/app` and the env aside, rename to `openhut-previous`, run the new one, wait for a fresh `/health` (5 min, 30 when the agent image changed), and on failure remove it, put the data and env back and start the previous one. The old image is deleted after.
- **Update now**: agentd can't replace its own container, so it writes `/data/update.request` (`<installer sha256> <app version>`). `openhut-updater` (same image, entrypoint `install/updater.sh`; `--read-only --cap-drop ALL --security-opt no-new-privileges`, the host's Docker socket and `openhut-data`, nothing else) holds the install lock, runs agentd's own `UPDATE_SCRIPT` (download from `OPENHUT_URL`, run only if the sha matches) and the installer's host half. The helper writes `update.log.exit` 0 itself before it recreates the updater on the new image. At start the updater puts `openhut-previous` back if an update was cut short (a reboot during the health wait), like `recover.sh`.
- **Moving an old server** (historical; removed 2026-11-25, greenfield: an old server is reinstalled): running the install command on the host finds `openhut` without the build label, stops it, copies its `/data` and `/etc/openhut/env` into `openhut-data` (`docker cp … | tar -x`), chowns `/data/app` to the image's `openhut` user, keeps the old container stopped as `openhut-legacy` and starts the image on the same `openhut` volume. If the image doesn't come up, `openhut-legacy` is renamed back and started. A server still in an old container keeps updating the old way from Update now (`install.sh` keeps that path) and says to run the command on the host once; it can't reach the host's Docker from inside.
- **CI**: `.github/workflows/runtime-image.yml` builds linux/amd64, installs it from `install.sh` on the runner, signs in to the dev cloud (`private/api`) and runs `scripts/image-smoke.sh` (an agent in gVisor answers a chat with the test model) on PRs; called from `desktop.yml` on a tag (version tag, multi-arch amd64+arm64 with QEMU, the digest goes to `server-runtime`, which pins it into the release's `install.sh`; `publish` moves `latest` after publishing) and from `deploy.yml` on `main` (`edge`).

## Context
Owner, 2026-11-23: "the image IS the remote runtime", complete and self-contained, with the run configuration explicit. The old install downloaded Alpine packages, gVisor, Node modules, Claude Code and agent-browser on every server, then pulled the 1.1 GB Hermes image in the background, so a first install depended on five download sites and an update re-ran all of it inside the container. An option to drop dind for sibling containers on the host's Docker was considered and set aside the same day: keep today's isolation.

## Why
- One artifact per release: what CI smoke-tested is byte for byte what servers run, pinned by digest in the signed installer.
- Update = pull + recreate with the volumes kept; rollback = start the previous container, which is still there.
- The Docker socket is only in the updater and the short-lived install helper, never in the container that runs agents and the gateway.

## Consequences
- The ghcr package must be public (one switch in its settings after the first push); `runtime-image.yml` fails the release if an anonymous pull doesn't work.
- The image is about 1.5 GB compressed per architecture, most of it the bundled Hermes image (1 GB); a server holds it twice (the bundle in the image, the loaded image in the `openhut` volume). Slimming the agent rootfs (Hermes from the desktop's pack, no gcc) is the next step for size.
- Tested on Linux hosts (a dind container on Docker Desktop, Ubuntu 24.04). Without Docker, a Mac or Windows PC is pointed to the app; a Mac that already runs Docker Desktop would take the same path but wasn't tried.
- First start of a new agent image loads the 3 GB bundle (about 2 minutes) with no progress shown, and the fence that runs as agentd starts fails its gateway check until the app is listening; it re-runs on demand, as before.
- A release that can't start still costs the 5-minute health wait before the rollback.
