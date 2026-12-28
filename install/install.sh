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
  say "Downloading OpenHut. This can take several minutes."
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
for v in OPENHUT_ADMIN_TOKEN OPENHUT_MAX_TURNS OPENHUT_CLOUDFLARE_CLIENT_ID; do
  val=$(printenv "$v" || true); [ -n "$val" ] || val=$(envof "$v"); [ -z "$val" ] || printf '%s=%s\n' "$v" "$val" >> "$HOSTING_ENV"
done
host_ok() { printf '%s' "$1" | grep -Eqx '([A-Za-z0-9-]+\.)+[A-Za-z]{2,}'; }
ask() { printf '%s' "$1" >/dev/tty; read -r answer </dev/tty || answer=; printf '%s' "$answer"; }
REACH='' HOST=''
if [ $# = 0 ] && [ -z "${OPENHUT_UPDATER:-}" ] && ! exists openhut && ( : </dev/tty ) 2>/dev/null; then
  printf '\nHow will people open OpenHut?\n  1) Tailscale Funnel: a free HTTPS address, no domain needed\n  2) Cloudflare Tunnel: my domain is on Cloudflare\n  3) My own domain: its DNS points at this server, and ports 80 and 443 are open\n  4) Decide later\n' >/dev/tty
  case "$(ask 'Choose 1-4 [1]: ')" in
    2) set -- cloudflare "$(ask 'Address people will open, like openhut.example.com: ')" ;;
    3) set -- domain "$(ask 'Your domain, like openhut.example.com: ')" ;;
    4) ;;
    *) set -- funnel ;;
  esac
fi
case "${1:-}" in
  funnel) REACH=funnel; set -- proxy 8787 ;;
  cloudflare|domain)
    REACH=$1 HOST=$(printf '%s' "${2:-}" | sed 's#^https\{0,1\}://##; s#/.*##' | tr '[:upper:]' '[:lower:]')
    host_ok "$HOST" || die "give the address people will open, like: sh -s -- $1 openhut.example.com"
    if [ "$REACH" = cloudflare ]; then set -- proxy 8787; else set -- domain; fi ;;
esac
if [ "${1:-}" = proxy ]; then
  printf '%s' "${2:-}" | grep -Eqx '[1-9][0-9]{1,4}' || die "give the local port your proxy reaches OpenHut on, and optionally its Docker network: sh -s -- proxy 8787 [network]"
  PROXY=$2 PROXY_NET=${3:-}
  [ -z "$PROXY_NET" ] || $D network inspect "$PROXY_NET" >/dev/null 2>&1 || die "there's no Docker network named $PROXY_NET"
elif [ "$REACH" = domain ]; then PROXY='' PROXY_NET=''
else PROXY=$(envof OPENHUT_PROXY) PROXY_NET=$(envof OPENHUT_PROXY_NETWORK); fi

say "OpenHut $OPENHUT_BUILD ($IMAGE)"
pull "$IMAGE"
if [ $# = 0 ] && exists openhut && [ "$($D container inspect -f '{{.Image}}' openhut)" = "$($D image inspect -f '{{.Id}}' "$IMAGE")" ]; then
  echo "This release of OpenHut is already installed."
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
funnel() {
  command -v tailscale >/dev/null 2>&1 || { say "Tailscale"; curl -fsSL https://tailscale.com/install.sh | $SUDO sh >/dev/null 2>&1 || die "couldn't install Tailscale. Install it from tailscale.com/download, then run this again."; }
  if ! $SUDO tailscale status >/dev/null 2>&1; then say "Sign in to Tailscale: open the link below"; $SUDO tailscale up || die "Tailscale didn't sign in. Run this again."; fi
  say "Tailscale Funnel (if it asks, open its link to turn Funnel on)"
  $SUDO tailscale funnel --bg 8787 || die "Tailscale Funnel didn't start. Turn it on at login.tailscale.com, then run this again."
  name=$($SUDO tailscale status --json --peers=false | sed -n 's/^ *"DNSName": *"\([^"]*\)\.".*/\1/p' | head -1)
  [ -n "$name" ] || die "Tailscale gave this server no name. Turn on MagicDNS and HTTPS at login.tailscale.com, then run this again."
  ADDRESS=https://$name
}
cloudflare() {
  if ! command -v cloudflared >/dev/null 2>&1; then
    say "cloudflared"
    case "$(uname -m)" in x86_64) a=amd64 ;; aarch64|arm64) a=arm64 ;; *) die "install cloudflared from pkg.cloudflare.com, then run this again" ;; esac
    t=$(mktemp); curl -fsSL -o "$t" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$a" || die "couldn't download cloudflared"
    $SUDO install -m 755 "$t" /usr/local/bin/cloudflared; rm -f "$t"
  fi
  CF="$SUDO cloudflared"
  if ! $SUDO test -f /root/.cloudflared/cert.pem; then say "Sign in to Cloudflare: open the link below and pick your domain"; $CF tunnel login >/dev/null || die "Cloudflare didn't sign in. Run this again."; fi
  $CF tunnel info openhut >/dev/null 2>&1 || $CF tunnel create openhut >/dev/null || die "couldn't create the Cloudflare tunnel"
  id=$($CF tunnel list --name openhut --output json | tr -d ' \n' | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)
  [ -n "$id" ] || die "couldn't find the Cloudflare tunnel named openhut"
  $CF tunnel route dns --overwrite-dns openhut "$HOST" >/dev/null || die "couldn't point $HOST at the tunnel. Is $HOST in your Cloudflare account?"
  $SUDO mkdir -p /etc/cloudflared
  printf 'tunnel: %s\ncredentials-file: /root/.cloudflared/%s.json\ningress:\n  - hostname: %s\n    service: http://localhost:8787\n  - service: http_status:404\n' "$id" "$id" "$HOST" | $SUDO tee /etc/cloudflared/config.yml >/dev/null
  $CF service install >/dev/null 2>&1 || $SUDO systemctl restart cloudflared 2>/dev/null || true
  ADDRESS=https://$HOST
}
myip() { ip=$(hostname -I 2>/dev/null | awk '{print $1}'); [ -n "$ip" ] || ip=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p'); printf '%s' "${ip:-this server}"; }
case "$REACH" in
  funnel) funnel ;;
  cloudflare) cloudflare ;;
  domain) ADDRESS=https://$HOST ;;
esac
if [ -n "$REACH" ]; then $D exec openhut openhut address "$ADDRESS" >/dev/null || die "couldn't set OpenHut's address to $ADDRESS"; fi
ADDRESS=$($D exec openhut openhut address 2>/dev/null || true)
case "$ADDRESS" in
  https://*) printf '\n  Open %s to sign in. On a new install, create your account right away. The first account becomes the owner.\n' "$ADDRESS"
     [ "$REACH" != domain ] || printf '  Make sure the A record for %s points to the public IP of this server. OpenHut gets the certificate on ports 80 and 443.\n' "$HOST"
     echo ;;
  *) if [ -n "$PROXY" ]; then printf '\n  Point your proxy at %s and open its HTTPS address. On a new install, the first account becomes the owner.\n\n' "${PROXY_NET:+openhut:8787 on the $PROXY_NET network, or }127.0.0.1:$PROXY"; exit 0; fi
     printf '\n  Keep http://%s private. The first account becomes the owner.\n' "$(myip)"
     printf '  Forward port 8787 over SSH and open http://127.0.0.1:8787 to create your account or sign in.\n'
     printf '  Set your HTTPS address in Settings > Admin > Address before sharing it. See https://openhut.dev/docs/install/#private-setup\n\n' ;;
esac
