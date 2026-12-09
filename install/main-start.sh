#!/bin/sh
set -eu
J=/opt/openhut
LOG=/data/log
mkdir -p /data/app /data/log /data/caddy /data/update
chown -R openhut:openhut /data/app /data/caddy /data/update; chmod 0700 /data/app /data/caddy; chmod 0755 /data/update
touch /data/install.lock
mark() { echo "$(date -u '+%Y-%m-%dT%H:%M:%SZ') $*" >> "$LOG/boot.log"; }
supervise() { log=$1; shift; while :; do "$@" >> "$log" 2>&1 || true; sleep 2; done; }
server() { cd $J; umask 077; exec su-exec openhut node --no-node-snapshot $J/packages/runtime/src/server/app.ts; }

if [ -n "${AGENTD_BOAT_URL:-}" ]; then
  mkdir -p /data/agentd; chown -R openhut:openhut /data/agentd; chmod 0700 /data/agentd
  export AGENTD_DATA=/data/agentd
  server
fi

mkdir -p /data/agents /data/agent-conf /run/agentd-etc
chmod 0700 /data/agents /data/agent-conf
export AGENT_IMAGE="${AGENT_IMAGE:-$(cat /opt/openhut-agent/image)}" RESOLVER="${RESOLVER:-1.1.1.1}"
printf 'nameserver %s\n' "$RESOLVER" > /etc/agentd/resolv.conf
mark "boot"
"$J/install/agents-firewall.sh"
rm -f /var/run/docker.pid /var/run/docker/containerd/containerd.pid
dockerd-entrypoint.sh dockerd >> "$LOG/dockerd.log" 2>&1 &
i=0; until docker info >/dev/null 2>&1; do i=$((i+1)); [ $i -gt 120 ] && { mark "dockerd failed"; exit 1; }; sleep 1; done
"$J/install/agents-firewall.sh"; mark "dockerd up, firewall applied"
load() { docker image inspect "$AGENT_IMAGE" >/dev/null 2>&1 || zstd -dc /opt/openhut-agent/agent.tar.zst | docker load -q; }
if [ -n "$(ls -A /data/agents)" ]; then load >> "$LOG/pull.log" 2>&1; else load >> "$LOG/pull.log" 2>&1 & fi
supervise "$LOG/agentd.log" node "$J/packages/runtime/src/agentd/agentd.ts" &
i=0; until [ -S /run/agentd/agentd.sock ]; do i=$((i+1)); [ $i -gt 300 ] && { mark "agentd failed"; exit 1; }; sleep 0.2; done
mark "agentd started"

caddy() {
  i=0; until [ -s /data/app/Caddyfile ]; do i=$((i+1)); [ $i -gt 600 ] && return 1; sleep 0.2; done
  XDG_DATA_HOME=/data/caddy XDG_CONFIG_HOME=/data/caddy supervise /data/log/caddy.log su-exec openhut /usr/local/bin/caddy run --config /data/app/Caddyfile --adapter caddyfile --watch
}
[ -n "${OPENHUT_PROXY:-}${OPENHUT_CLOUD:-}" ] || caddy &
server
