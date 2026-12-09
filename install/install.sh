#!/bin/sh
set -eu
IMAGE="${OPENHUT_IMAGE:-@OPENHUT_IMAGE@}"
OPENHUT_BUILD="@OPENHUT_BUILD@"
say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf 'openhut: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = Linux ] || die "OpenHut runs on a Linux server with Docker, not $(uname -s)"
[ "${IMAGE#@}" = "$IMAGE" ] || die "this installer has no OpenHut image pinned. Download it again from openhut.dev."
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

envof() { $D container inspect -f '{{range .Config.Env}}{{println .}}{{end}}' openhut 2>/dev/null | sed -n "s/^$1=//p"; }
NAME="${OPENHUT_NAME:-$(envof OPENHUT_NAME)}"; NAME="${NAME:-$(uname -n | tr -cd 'A-Za-z0-9._-' | cut -c1-64)}"
URL="${OPENHUT_URL:-$(envof OPENHUT_URL)}"; URL="${URL:-https://openhut.dev}"
MODEL="${OPENHUT_MODEL:-$(envof OPENHUT_MODEL)}" RESOLVER="${RESOLVER:-$(envof RESOLVER)}"
HOSTING_ENV=$(umask 077; mktemp)
trap 'rm -f "$HOSTING_ENV"' EXIT
for v in OPENHUT_ADMIN_TOKEN OPENHUT_MAX_TURNS; do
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
  echo "OpenHut is already running this release."
  exit 0
fi

BIND=${OPENHUT_BIND:-}; [ -n "$BIND" ] || [ -z "$PROXY" ] || BIND=$($D run --rm -v openhut-data:/data --entrypoint sh "$IMAGE" -c 'sed -n "s/^OPENHUT_BIND=//p" /data/hosting.env 2>/dev/null' || true); BIND="${BIND:-$(envof OPENHUT_BIND)}"
[ -z "$BIND" ] || printf '%s' "$BIND" | grep -Eqx '[0-9]{1,3}(\.[0-9]{1,3}){3}' || die "OPENHUT_BIND must be an IPv4 address, like 0.0.0.0"
# up.sh, from the new image, does the rest: compose.yml, the database saved first, and the previous release back if the new one isn't healthy.
$D rm -f openhut-up >/dev/null 2>&1 || true
$D run -d --name openhut-up --security-opt label=disable -v /var/run/docker.sock:/var/run/docker.sock -v openhut-data:/data --env-file "$HOSTING_ENV" \
  -e "OPENHUT_NAME=$NAME" -e "OPENHUT_URL=$URL" ${MODEL:+-e "OPENHUT_MODEL=$MODEL"} ${RESOLVER:+-e "RESOLVER=$RESOLVER"} \
  ${PROXY:+-e "OPENHUT_PROXY=$PROXY"} ${PROXY_NET:+-e "OPENHUT_PROXY_NETWORK=$PROXY_NET"} ${BIND:+-e "OPENHUT_BIND=$BIND"} ${OPENHUT_UPDATER:+-e OPENHUT_UPDATER=1} \
  --entrypoint /opt/openhut/install/up.sh "$IMAGE" "$IMAGE" >/dev/null || die "couldn't start the OpenHut installer container"
$D logs -f openhut-up 2>&1
code=$($D wait openhut-up); $D rm openhut-up >/dev/null 2>&1 || true
[ "$code" = 0 ] || exit "$code"
ADDRESS=$($D exec openhut openhut address 2>/dev/null || true)
case "$ADDRESS" in
  https://*) printf '\n  Open %s\n\n' "$ADDRESS" ;;
  *) if [ -n "$PROXY" ]; then printf '\n  Point your proxy at %s, then open its HTTPS address and create your account.\n\n' "${PROXY_NET:+openhut:8787 on the $PROXY_NET network, or }127.0.0.1:$PROXY"; exit 0; fi
     printf '\n  Open http://%s and create your account. The first person to open it becomes the owner.\n' "$(hostname -I 2>/dev/null | awk '{print $1}')"
     printf '  You set the HTTPS address there; point its DNS at this server first. OpenHut gets the certificate itself (ports 80 and 443).\n\n' ;;
esac
