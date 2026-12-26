#!/bin/sh
set -eu
J=/opt/openhut
LOG=/data/log
mkdir -p /data/app /data/log /data/update /data/proxy
chown -R openhut:openhut /data/app /data/update /data/proxy; chmod 0700 /data/app; chmod 0755 /data/update
export OPENHUT_CADDYFILE=/data/proxy/Caddyfile
touch /data/install.lock
mark() { echo "$(date -u '+%Y-%m-%dT%H:%M:%SZ') $*" >> "$LOG/boot.log"; }
supervise() { log=$1; shift; while :; do "$@" >> "$log" 2>&1 || true; sleep 2; done; }
server() { cd $J; umask 077; exec su-exec openhut node --no-node-snapshot $J/packages/server/src/server/app.ts; }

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
"$J/packages/runtime/install/agents-firewall.sh"
rm -f /var/run/docker.pid /var/run/docker/containerd/containerd.pid
dockerd-entrypoint.sh dockerd >> "$LOG/dockerd.log" 2>&1 &
i=0; until docker info >/dev/null 2>&1; do i=$((i+1)); [ $i -gt 120 ] && { mark "dockerd failed"; exit 1; }; sleep 1; done
"$J/packages/runtime/install/agents-firewall.sh"; mark "dockerd up, firewall applied"
load() { docker image inspect "$AGENT_IMAGE" >/dev/null 2>&1 || zstd -dc /opt/openhut-agent/agent.tar.zst | docker load -q; }
load >> "$LOG/pull.log" 2>&1
docker images --format '{{.Repository}}:{{.Tag}}' openhut/hermes-agent 2>/dev/null | grep -vxF "$AGENT_IMAGE" | xargs -r docker image rm >/dev/null 2>&1 || true
supervise "$LOG/agentd.log" node "$J/packages/runtime/src/main.ts" &
i=0; until [ -S /run/agentd/agentd.sock ]; do i=$((i+1)); [ $i -gt 300 ] && { mark "agentd failed"; exit 1; }; sleep 0.2; done
mark "agentd started"

server
