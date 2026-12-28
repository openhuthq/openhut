#!/bin/sh
# Brings OpenHut up on this image with install/compose.yml: a first install, a re-run of install.sh, or an update from Settings › Updates.
# install.sh runs it in a container of the new image, with the Docker socket and openhut-data at /data, and the settings in its env.
# The running app saves its database first (openhut backup); if the new app isn't healthy, the previous image and that database come back.
set -u
IMAGE=${1:?usage: up.sh <image@sha256:…>}
D=/data/compose
say() { echo "openhut: $*"; }
dc() { docker compose -p openhut --project-directory "$D" "$@"; }
exists() { docker container inspect "$1" >/dev/null 2>&1; }
# The browser only runs behind its fence. One started without it goes first, so nothing that fails below leaves it running.
browser() {
  [ -n "$HOST_ADDRESSES" ] || return 1
  docker run --rm -v openhut-fence:/to --entrypoint sh "$IMAGE" -c 'rm -rf /to/* && cp -a /opt/openhut-fence/. /to/' &&
    dc up -d --no-deps --force-recreate --wait --wait-timeout 180 browser >/dev/null
}
finish() { [ -z "${OPENHUT_UPDATER:-}" ] || echo "$1" > /data/update.log.exit; exit "$1"; }

mkdir -p "$D"
docker network inspect openhut >/dev/null 2>&1 || docker network create openhut >/dev/null
for v in openhut-data openhut-docker openhut-proxy openhut-browser openhut-fence; do docker volume create "$v" >/dev/null; done

# ponytail: LEGACY moves a server installed before Compose (named containers, no project); drop it once every server has updated past it.
LEGACY=; exists openhut && [ "$(docker container inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' openhut)" != openhut ] && LEGACY=1
BACKUP= COPY=
if [ -z "$LEGACY" ] && [ "$(docker container inspect -f '{{.State.Running}}' openhut 2>/dev/null)" = true ]; then
  BACKUP=$(docker exec openhut openhut backup) || { say "couldn't save the database before updating (is the disk full?), so nothing changed"; finish 1; }
elif exists openhut; then
  say "Saving a copy of the data in case the new release has to be undone"
  docker stop -t 10 openhut >/dev/null
  rm -rf /data/app.before-update
  [ ! -d /data/app ] || cp -a /data/app /data/app.before-update || { docker start openhut >/dev/null; say "couldn't keep a copy of the data (is the disk full?), so nothing changed"; finish 1; }
  COPY=1
fi

for f in .env app.env compose.yml; do rm -f "$D/$f.previous"; [ ! -f "$D/$f" ] || cp "$D/$f" "$D/$f.previous"; done
PROXY=proxy PROFILE=direct; [ -z "${OPENHUT_PROXY:-}" ] || PROXY=proxy-behind PROFILE=behind
SETUP="$PROXY ${OPENHUT_PROXY:-} ${OPENHUT_BIND:-}"
PROXY_IMAGE=$(sed -n 's/^PROXY_IMAGE=//p' "$D/.env" 2>/dev/null)
NEWPROXY=; [ -n "$PROXY_IMAGE" ] && [ -z "$LEGACY" ] && [ "$(sed -n 's/^PROXY_SETUP=//p' "$D/.env")" = "$SETUP" ] || NEWPROXY=1
[ -z "$NEWPROXY" ] || PROXY_IMAGE=$IMAGE
# The server's own addresses, public ones too: the browser must not reach what listens here.
HOST_ADDRESSES=$(docker run --rm --network host --entrypoint ip "$IMAGE" -o addr show scope global | awk '{ sub("/.*", "", $4); print $4 }' | sort -u | paste -sd, -)
(umask 077
{ echo "IMAGE=$IMAGE"; echo "PROXY_IMAGE=$PROXY_IMAGE"; echo "PROXY_SETUP=$SETUP"; echo "COMPOSE_PROFILES=$PROFILE"
  echo "OPENHUT_URL=${OPENHUT_URL:-https://openhut.dev}"; echo "PROXY_PORT=${OPENHUT_PROXY:-8787}"; echo "BIND=${OPENHUT_BIND:-127.0.0.1}"; echo "HOST_ADDRESSES=$HOST_ADDRESSES"; } > "$D/.env"
for v in OPENHUT_NAME OPENHUT_URL OPENHUT_MODEL RESOLVER OPENHUT_PROXY OPENHUT_PROXY_NETWORK OPENHUT_BIND OPENHUT_ADMIN_TOKEN OPENHUT_MAX_TURNS OPENHUT_CLOUDFLARE_CLIENT_ID; do
  val=$(printenv "$v" || true); [ -z "$val" ] || echo "$v=$val"
done > "$D/app.env")
cp /opt/openhut/install/compose.yml "$D/compose.yml"

[ -z "$LEGACY" ] || { docker rm -f openhut-previous >/dev/null 2>&1; docker rename openhut openhut-previous; }
# Never let the new app talk to an earlier unprotected browser, even during startup.
if exists openhut-browser; then
  docker rm -f openhut-browser >/dev/null || { say "couldn't stop the previous browser"; finish 1; }
fi
say "Starting $IMAGE"
if dc up -d --no-deps --wait --wait-timeout 600 app; then
  [ -z "$NEWPROXY" ] || docker rm -f openhut-proxy >/dev/null 2>&1
  dc up -d "$PROXY" >/dev/null || say "couldn't start the proxy; see docker logs openhut-proxy"
  browser || say "couldn't start the browser, so bots can't browse until the next update; see docker logs openhut-browser"
  [ -z "${OPENHUT_PROXY_NETWORK:-}" ] || docker network connect --alias openhut "$OPENHUT_PROXY_NETWORK" openhut-proxy 2>/dev/null || true
  docker rm -f openhut-previous >/dev/null 2>&1
  rm -rf /data/app.before-update
  say "OpenHut is running."
  [ -z "${OPENHUT_UPDATER:-}" ] || echo 0 > /data/update.log.exit
  docker image ls -q ghcr.io/openhuthq/openhut | xargs -r docker image rm >/dev/null 2>&1
  [ -z "$LEGACY" ] || docker rm -f openhut-updater openhut-updater-old >/dev/null 2>&1
  dc up -d --no-deps updater >/dev/null
  exit 0
fi

say "The new release didn't come up. Going back to the previous one"
dc logs --no-log-prefix --tail 20 app 2>&1 | sed 's/^/  /'
dc rm -sf app >/dev/null 2>&1
owner=$(stat -c %u:%g /data/app 2>/dev/null)
if [ -n "$COPY" ]; then rm -rf /data/app && cp -a /data/app.before-update /data/app
elif [ -n "$BACKUP" ]; then
  rm -rf /data/app/pglite && mkdir /data/app/pglite && tar -xzf "$BACKUP" -C /data/app/pglite && chown -R "$owner" /data/app/pglite
  build=$(basename "$BACKUP" .tar.gz | sed 's/^pglite-//')
  echo "$build" > /data/app/pglite.version && chown "$owner" /data/app/pglite.version
  loop=/data/app/backups/loop-$build.sqlite
  [ ! -f "$loop" ] || { rm -f /data/app/loop.sqlite-wal /data/app/loop.sqlite-shm; cp "$loop" /data/app/loop.sqlite && chown "$owner" /data/app/loop.sqlite; }
fi
for f in .env app.env compose.yml; do if [ -f "$D/$f.previous" ]; then mv "$D/$f.previous" "$D/$f"; else rm -f "$D/$f"; fi; done
if [ -n "$LEGACY" ]; then
  docker rename openhut-previous openhut && docker start openhut >/dev/null
elif [ -f "$D/.env" ]; then
  dc up -d --no-deps --wait --wait-timeout 600 app >/dev/null 2>&1 || { say "the new release didn't come up, and the previous one didn't come back either; see docker logs openhut"; finish 1; }
fi
say "the new version didn't start, so OpenHut went back to the previous one"
finish 1
