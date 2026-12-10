#!/bin/sh
# Cloud's updater: runs as openhut-cloud-updater beside openhut-cloud-server, with the Docker socket and the server's volume at /data.
# Settings › Updates writes /data/update/request; this swaps the server to the image that install.sh pins, has the old server save its database first, and goes back if the new one isn't healthy.
set -u
cd /tmp || exit 1
C=${OPENHUT_CLOUD_CONTAINER:-openhut-cloud-server}
REQUEST=/data/update/request LOG=/data/update.log EXIT=/data/update.log.exit
say() { echo "openhut: $*"; }
healthy() { i=0; until docker exec "$1" curl -fsS http://127.0.0.1:8787/health 2>/dev/null | grep -q '"ok":true'; do i=$((i+1)); [ $i -gt 200 ] && return 1; sleep 3; done; }

swap() { # <sha256 the server checked>
  d=$(mktemp -d)
  curl -fsSL --retry 3 "$OPENHUT_URL" -o "$d/install.sh" || { rm -rf "$d"; say "couldn't download the new version from $OPENHUT_URL"; return 2; }
  printf '%s  %s\n' "$1" "$d/install.sh" | sha256sum -c - >/dev/null 2>&1 || { rm -rf "$d"; say "a newer version came out after this update was checked. Check for updates again."; return 3; }
  img=$(sed -n 's/^IMAGE="${OPENHUT_IMAGE:-\(.*\)}"$/\1/p' "$d/install.sh") build=$(sed -n 's/^OPENHUT_BUILD="\(.*\)"$/\1/p' "$d/install.sh")
  rm -rf "$d"
  case "$img" in ghcr.io/*@sha256:*) ;; *) say "the new installer has no image pinned"; return 2 ;; esac
  c=$(mktemp -d); echo '{}' > "$c/config.json"
  docker --config "$c" pull -q "$img" >/dev/null || { rm -rf "$c"; say "couldn't download $img"; return 2; }
  rm -rf "$c"
  env=$(mktemp); chmod 600 "$env"
  docker inspect "$C" -f '{{range .Config.Env}}{{println .}}{{end}}' | grep -v '^$' > "$env"
  mem=$(docker inspect "$C" -f '{{.HostConfig.Memory}}')
  net=$(docker inspect "$C" -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' | cut -d' ' -f1)
  vol=$(docker inspect "$C" -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}')
  backup=$(docker exec "$C" openhut backup) || { rm -f "$env"; say "couldn't save the database before updating (is the disk full?), so nothing changed"; return 1; }
  docker rm -f "$C-old" >/dev/null 2>&1
  docker rename "$C" "$C-old" && docker stop -t 10 "$C-old" >/dev/null
  docker run -d --name "$C" --env-file "$env" --memory "$mem" --restart unless-stopped -v "$vol:/data" --network "$net" "$img" >/dev/null
  rm -f "$env"
  if healthy "$C"; then
    docker rm "$C-old" >/dev/null
    rm -rf /data/app.before-[0-9]*
    docker image ls -q ghcr.io/openhuthq/openhut | sort -u | xargs -r docker image rm >/dev/null 2>&1
    return 0
  fi
  docker rm -f "$C" >/dev/null 2>&1
  owner=$(stat -c %u:%g /data/app) old=$(basename "$backup" .tar.gz | sed 's/^pglite-//')
  rm -rf /data/app/pglite && mkdir /data/app/pglite && tar -xzf "$backup" -C /data/app/pglite && echo "$old" > /data/app/pglite.version
  [ ! -f "/data/app/backups/loop-$old.sqlite" ] || { rm -f /data/app/loop.sqlite-wal /data/app/loop.sqlite-shm; cp "/data/app/backups/loop-$old.sqlite" /data/app/loop.sqlite; }
  chown -R "$owner" /data/app/pglite /data/app/pglite.version /data/app/loop.sqlite 2>/dev/null
  docker rename "$C-old" "$C" && docker start "$C" >/dev/null
  say "the new release didn't come up, so the previous one is running again"; return 1
}

exec 9>/data/install.lock
while :; do
  if [ -s "$REQUEST" ] && flock -n 9; then
    sha='' version=''
    read -r sha version < "$REQUEST" || true
    rm -f "$REQUEST" "$EXIT"
    if printf '%s' "$sha" | grep -Eqx '[0-9a-f]{64}'; then swap "$sha" > "$LOG" 2>&1; echo $? > "$EXIT"
    else say "ignored an update request that isn't a sha256" > "$LOG"; echo 4 > "$EXIT"; fi
    flock -u 9
  fi
  sleep 2
done
