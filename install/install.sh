#!/bin/sh
set -eu
IMAGE="${OPENHUT_IMAGE:-@OPENHUT_IMAGE@}"
RUNTIME="${RUNTIME_IMAGE:-@OPENHUT_RUNTIME_IMAGE@}"
OPENHUT_BUILD="@OPENHUT_BUILD@"
say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf 'openhut: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = Linux ] || die "OpenHut runs on a Linux server with Docker, not $(uname -s)"
[ "${RUNTIME#@}" = "$RUNTIME" ] || die "this installer has no OpenHut image pinned. Download it again from openhut.dev."
SUDO=; [ "$(id -u)" = 0 ] || SUDO=sudo
if [ -n "$SUDO" ] && ! docker info >/dev/null 2>&1 && ! sudo -n true 2>/dev/null && ! ( : </dev/tty ) 2>/dev/null; then
  die "sudo needs a password and there's no terminal to type it in. Run this yourself: curl -fsSL https://openhut.dev | sudo sh"
fi
if ! command -v docker >/dev/null 2>&1; then
  say "Docker"
  if command -v apt-get >/dev/null 2>&1; then $SUDO apt-get update -qq && $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io >/dev/null
  elif command -v apk >/dev/null 2>&1; then $SUDO apk add -q docker && $SUDO rc-update add docker default >/dev/null && $SUDO service docker start >/dev/null
  else die "install Docker, then run this again"; fi
fi
D=docker; docker info >/dev/null 2>&1 || D="$SUDO docker"
i=0; until $D info >/dev/null 2>&1; do i=$((i+1)); [ $i -gt 30 ] && die "Docker isn't running. Start it, then run this again."; sleep 1; done

exists() { $D container inspect "$1" >/dev/null 2>&1; }
# OpenHut's images are public: pull them with an empty Docker config, so a saved login for ghcr.io (another org's) isn't sent and denied
pull() {
  case "$1" in *@sha256:*) ! $D image inspect "$1" >/dev/null 2>&1 || return 0 ;; esac
  c=$(mktemp -d); echo '{}' > "$c/config.json"; n=0
  until $D --config "$c" pull -q "$1" >/dev/null; do n=$((n+1)); [ $n -ge 4 ] && { rm -rf "$c"; die "couldn't download $1"; }; echo "  retrying the download ($n)"; sleep 5; done
  rm -rf "$c"
}

# After a good update: remove every OpenHut image (main, runtime, updater) no container uses, except this release's pins
prune() {
  used=" $($D ps -aq | xargs -r $D inspect -f '{{.Image}}' | tr '\n' ' ') $($D image inspect -f '{{.Id}}' "$IMAGE" "$RUNTIME" 2>/dev/null | tr '\n' ' ') "
  before=$($D system df --format '{{if eq .Type "Images"}}{{.Size}}{{end}}' | tr -d '\n') gone=''
  for id in $($D image ls -q --no-trunc | sort -u); do
    case "$used" in *" $id "*) continue ;; esac
    for ref in $($D image inspect -f '{{join .RepoTags " "}} {{join .RepoDigests " "}}' "$id" 2>/dev/null); do
      repo=${ref%@*}; [ "$repo" != "$ref" ] || repo=${ref%:*}
      case "$repo" in ghcr.io/openhuthq/openhut|ghcr.io/openhuthq/openhut-runtime) $D image rm "$ref" >/dev/null 2>&1 && gone="$gone $ref" ;; esac
    done
  done
  [ -n "$gone" ] || return 0
  echo "Removed old OpenHut images:$gone"
  echo "Docker images now take $($D system df --format '{{if eq .Type "Images"}}{{.Size}}{{end}}' | tr -d '\n') (were $before)"
}

if [ "${1:-}" = join ]; then
  rdata() { $D run --rm -v openhut-runtime-data:/data --entrypoint sh "$RUNTIME" -c "$@"; }
  NAME="${OPENHUT_NAME:-$(uname -n | tr -cd 'A-Za-z0-9._-' | cut -c1-64)}"
  NET="${OPENHUT_NETWORK:-$($D container inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}' openhut-runtime 2>/dev/null || true)}"
  case "$NET" in bridge|default) NET= ;; esac
  say "OpenHut runtime ($RUNTIME)"
  pull "$RUNTIME"
  if [ $# -ge 3 ]; then
    printf '%s' "$2" | grep -Eqx 'https?://[A-Za-z0-9.-]+(:[0-9]+)?' || die "give the main install's address and code: sh -s -- join https://agents.example.com ohj_..."
    printf '%s' "$3" | grep -Eqx 'ohj_[A-Za-z0-9_-]{20,100}' || die "that code doesn't look right. Copy the whole command from Settings › Computers again."
    rdata 'umask 077; printf "%s %s\n" "$1" "$2" > /data/link' sh "$2" "$3"
  elif ! rdata '[ -s /data/link ]'; then die "join needs the main install's address and a code from Settings › Computers › Add a computer"
  elif exists openhut-runtime && [ "$($D container inspect -f '{{.Image}}' openhut-runtime)" = "$($D image inspect -f '{{.Id}}' "$RUNTIME")" ]; then echo "The OpenHut runtime is already running this release."; exit 0; fi
  if [ $# -ge 3 ] && exists openhut-runtime && [ "$($D container inspect -f '{{.Image}}' openhut-runtime)" = "$($D image inspect -f '{{.Id}}' "$RUNTIME")" ]; then
    $D restart -t 10 openhut-runtime >/dev/null
    i=0; until $D exec openhut-runtime test -f /run/openhut-linked 2>/dev/null; do i=$((i+1)); [ $i -gt 1200 ] && die "the runtime didn't connect to the main install in 5 minutes; see docker logs openhut-runtime"; sleep 0.25; done
    echo "This computer runs agents for $2."
    exit 0
  fi
  linked() { i=0; until $D exec openhut-runtime test -f /run/openhut-linked 2>/dev/null; do i=$((i+1)); [ $i -gt 100 ] && return 1; printf .; sleep 3; done; }
  PREVIOUS=
  if exists openhut-runtime; then
    $D stop -t 10 openhut-runtime >/dev/null
    $D rm -f openhut-runtime-previous >/dev/null 2>&1 || true
    $D rename openhut-runtime openhut-runtime-previous
    PREVIOUS=1
  fi
  undo() { $D rm -f openhut-runtime >/dev/null 2>&1 || true; $D rename openhut-runtime-previous openhut-runtime && $D start openhut-runtime >/dev/null; }
  $D run -d --name openhut-runtime --hostname "$NAME" --restart unless-stopped --privileged --read-only --tmpfs /run:size=256m --tmpfs /tmp:size=1g \
    -v openhut-runtime:/var/lib/docker -v openhut-runtime-data:/data -v /var/run/docker.sock:/host/docker.sock ${NET:+--network "$NET"} \
    -e "OPENHUT_RUNTIME_IMAGE=$RUNTIME" -e "OPENHUT_NAME=$NAME" ${RESOLVER:+-e "RESOLVER=$RESOLVER"} --log-opt max-size=10m --log-opt max-file=3 "$RUNTIME" >/dev/null ||
    { [ -z "$PREVIOUS" ] || undo; die "couldn't start the OpenHut runtime container"; }
  printf 'Connecting to the main install'
  if ! linked; then
    printf '\n'
    [ -n "$PREVIOUS" ] || die "the runtime didn't connect to the main install in 5 minutes; see docker logs openhut-runtime and check that this machine can reach its address"
    undo
    die "the new version didn't connect, so this computer went back to the previous one"
  fi
  printf '\n'
  [ -z "$PREVIOUS" ] || $D rm -f openhut-runtime-previous >/dev/null
  prune || true
  echo "This computer runs agents for $(rdata 'cut -d" " -f1 /data/link'). Manage it in Settings › Computers there."
  exit 0
fi
[ "${IMAGE#@}" = "$IMAGE" ] || die "this installer has no OpenHut image pinned. Download it again from openhut.dev."
envof() { $D container inspect -f '{{range .Config.Env}}{{println .}}{{end}}' openhut 2>/dev/null | sed -n "s/^$1=//p"; }
updater() {
  [ "$($D container inspect -f '{{.Config.Image}}' openhut-updater 2>/dev/null || true)" != "$IMAGE" ] || return 0
  $D rm -f openhut-updater-old >/dev/null 2>&1 || true
  ! exists openhut-updater || $D rename openhut-updater openhut-updater-old
  $D run -d --name openhut-updater --restart unless-stopped --read-only --tmpfs /tmp:size=64m \
    --cap-drop ALL --security-opt no-new-privileges --security-opt label=disable \
    -v /var/run/docker.sock:/var/run/docker.sock -v openhut-data:/data -e "OPENHUT_URL=$URL" \
    --log-opt max-size=1m --log-opt max-file=2 --entrypoint /usr/local/lib/openhut-updater.sh "$IMAGE" >/dev/null
}
NAME="${OPENHUT_NAME:-$(envof OPENHUT_NAME)}"; NAME="${NAME:-$(uname -n | tr -cd 'A-Za-z0-9._-' | cut -c1-64)}"
URL="${OPENHUT_URL:-$(envof OPENHUT_URL)}"; URL="${URL:-https://openhut.dev}"
MODEL="${OPENHUT_MODEL:-$(envof OPENHUT_MODEL)}" RESOLVER="${RESOLVER:-$(envof RESOLVER)}"
HOSTING_ENV=$(umask 077; mktemp)
trap 'rm -f "$HOSTING_ENV"' EXIT
for v in PUBLIC_URL AUTH_ISSUER CLOUD_URL UPDATES OPENROUTER_LABEL OWNER_EMAIL CLOUD_PROXY_SECRET_SHA256 OPENHUT_PROXY_SECRET CLOUD_BOOTSTRAP_SHA256 OPENHUT_ADMIN_TOKEN OPENHUT_MAX_TURNS; do
  val=$(printenv "$v" || true); [ -n "$val" ] || val=$(envof "$v"); [ -z "$val" ] || printf '%s=%s\n' "$v" "$val" >> "$HOSTING_ENV"
done
if [ "${1:-}" = proxy ]; then
  printf '%s' "${2:-}" | grep -Eqx '[1-9][0-9]{1,4}' || die "give the local port your proxy reaches OpenHut on, and optionally its Docker network: sh -s -- proxy 8787 [network]"
  PROXY=$2 PROXY_NET=${3:-}
  [ -z "$PROXY_NET" ] || $D network inspect "$PROXY_NET" >/dev/null 2>&1 || die "there's no Docker network named $PROXY_NET"
else PROXY=$(envof OPENHUT_PROXY) PROXY_NET=$(envof OPENHUT_PROXY_NETWORK); fi

say "OpenHut $OPENHUT_BUILD ($IMAGE)"
pull "$IMAGE"
if [ $# = 0 ] && exists openhut && [ "$($D container inspect -f '{{.Image}}' openhut)" = "$($D image inspect -f '{{.Id}}' "$IMAGE")" ]; then
  updater
  echo "OpenHut is already running this release."
  exit 0
fi

data() { $D run --rm -v openhut-data:/data --entrypoint sh "$IMAGE" -c "$1"; }
BIND=${OPENHUT_BIND:-}; [ -n "$BIND" ] || [ -z "$PROXY" ] || BIND=$(data 'sed -n "s/^OPENHUT_BIND=//p" /data/hosting.env 2>/dev/null' || true); BIND="${BIND:-$(envof OPENHUT_BIND)}"
[ -z "$BIND" ] || printf '%s' "$BIND" | grep -Eqx '[0-9]{1,3}(\.[0-9]{1,3}){3}' || die "OPENHUT_BIND must be an IPv4 address, like 0.0.0.0"
PORTS="-p 80:80 -p 443:443 -p 127.0.0.1:8787:8787"; [ -z "$PROXY" ] || PORTS="-p ${BIND:-127.0.0.1}:$PROXY:8787"
start() {
  $D network inspect openhut >/dev/null 2>&1 || $D network create openhut >/dev/null
  $D run -d --name openhut --hostname openhut --network openhut --restart unless-stopped --read-only --tmpfs /run:size=64m --tmpfs /tmp:size=1g \
    --sysctl net.ipv4.ip_unprivileged_port_start=80 -v /var/run/docker.sock:/var/run/docker.sock -v openhut-data:/data \
    $PORTS --log-opt max-size=10m --log-opt max-file=3 \
    -e "OPENHUT_NAME=$NAME" -e "OPENHUT_URL=$URL" ${MODEL:+-e "OPENHUT_MODEL=$MODEL"} ${RESOLVER:+-e "RESOLVER=$RESOLVER"} \
    ${PROXY:+-e "OPENHUT_PROXY=$PROXY"} ${PROXY_NET:+-e "OPENHUT_PROXY_NETWORK=$PROXY_NET"} ${BIND:+-e "OPENHUT_BIND=$BIND"} --env-file "$HOSTING_ENV" "$IMAGE" >/dev/null &&
    { [ -z "$PROXY_NET" ] || $D network connect "$PROXY_NET" openhut; }
}
up() { i=0; until $D exec openhut curl -fsS http://127.0.0.1:8787/health 2>/dev/null | grep -q '"ok":true'; do i=$((i+1)); [ $i -gt 2400 ] && return 1; [ $((i % 12)) -ne 0 ] || printf .; sleep 0.25; done; }

PREVIOUS='' FROM=''
if exists openhut; then
  FROM=$($D exec openhut cat /opt/openhut/BUILD 2>/dev/null || true)
  say "Saving a copy of the data in case the new release has to be undone"
  $D stop -t 10 openhut >/dev/null
  data 'rm -rf /data/app.before-update; [ ! -d /data/app ] || cp -a /data/app /data/app.before-update' || { $D start openhut >/dev/null; die "couldn't keep a copy of the data (is the disk full?), so nothing changed"; }
  $D rm -f openhut-previous >/dev/null 2>&1 || true
  $D rename openhut openhut-previous
  PREVIOUS=1
fi
say "Starting"
undo() {
  $D rm -f openhut >/dev/null 2>&1 || true
  data '[ ! -d /data/app.before-update ] || { rm -rf /data/app && cp -a /data/app.before-update /data/app; }'
  $D rename openhut-previous openhut && $D start openhut >/dev/null
}
start || { [ -z "$PREVIOUS" ] || undo; die "couldn't start the OpenHut container"; }
printf 'Waiting for OpenHut'
if ! up; then
  printf '\n'
  [ -n "$PREVIOUS" ] || die "not up after 10 minutes; see docker logs openhut"
  say "The new release didn't come up. Going back to the previous one"
  undo
  up || die "the new release didn't come up, and the previous one didn't come back either; see docker logs openhut"
  printf '\n'
  die "the new version didn't start, so OpenHut went back to ${FROM:-the previous one}"
fi
printf '\n'
[ -z "$PREVIOUS" ] || $D rm -f openhut-previous >/dev/null
[ -z "${OPENHUT_UPDATER:-}" ] || echo 0 > /data/update.log.exit
prune || true
updater
echo "OpenHut is running."
ADDRESS=$($D exec openhut openhut address 2>/dev/null || true)
case "$ADDRESS" in
  https://*) printf '\n  Open %s\n\n' "$ADDRESS" ;;
  *) if [ -n "$PROXY" ]; then printf '\n  Point your proxy at %s, then open its HTTPS address and create your account.\n\n' "${PROXY_NET:+openhut:8787 on the $PROXY_NET network, or }127.0.0.1:$PROXY"; exit 0; fi
     printf '\n  Open http://%s and create your account. The first person to open it becomes the owner.\n' "$(hostname -I 2>/dev/null | awk '{print $1}')"
     printf '  You set the HTTPS address there; point its DNS at this server first. OpenHut gets the certificate itself (ports 80 and 443).\n\n' ;;
esac
