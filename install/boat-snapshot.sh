#!/bin/sh
# Bakes the OpenHut Cloud snapshot on a fresh Boat box, as root. Save the box as a snapshot afterwards.
# One snapshot for both kinds of box:
#   org box:   the server and agentd under systemd in /opt/org; they start once Boat writes /home/user/openhut/hosting.env
#   agent box: Hermes's own filesystem in /opt/agent; agentd's boat.ts starts it with chroot
# No Docker at boot: images are unpacked to plain files, then Docker and containerd are turned off and their data deleted.
set -eu
IMAGE="${1:?usage: boat-snapshot.sh <openhut image>}"
unpack() { rm -rf "$2"; mkdir -p "$2"; c=$(docker create "$1"); docker export "$c" | tar -x -C "$2"; docker rm "$c" >/dev/null; cp -L /etc/resolv.conf "$2/etc/resolv.conf"; }
conf=$(mktemp -d); echo '{}' > "$conf/config.json"
docker --config "$conf" pull -q "$IMAGE" >/dev/null
unpack "$IMAGE" /opt/org
HERMES=$(cat /opt/org/opt/openhut/install/agent-image)
docker --config "$conf" pull -q "$HERMES" >/dev/null
unpack "$HERMES" /opt/agent

mkdir -p /opt/org/data/app /home/user/openhut && chown user:user /home/user/openhut
chroot /opt/org chown -R openhut:openhut /data/app && chmod 0700 /opt/org/data/app
for dir in '' /.claude /home /platforms /scripts /skills; do mkdir -p "/opt/agent/opt/data$dir"; done
chown -R 10000:10000 /opt/agent/opt/data
grep -q ' /opt/agent/proc ' /etc/fstab || printf 'proc /opt/agent/proc proc defaults 0 0\n/dev /opt/agent/dev none rbind 0 0\n' >> /etc/fstab

unit() {
  cat > "/etc/systemd/system/$1.service" <<EOF
[Unit]
After=network-online.target
${3:-}
ConditionPathExists=/home/user/openhut/hosting.env
StartLimitIntervalSec=0
[Service]
RootDirectory=/opt/org
MountAPIVFS=yes
BindReadOnlyPaths=/home/user/openhut:/etc/openhut
EnvironmentFile=-/home/user/openhut/$1.env
Environment=OPENHUT_DATA=/data/app OPENHUT_INSTALL_DIR=/data OPENHUT_HOSTING_FILE=/etc/openhut/hosting.env AGENTD_DATA=/data AGENTD_SOCK=/data/agentd.sock
Environment=OPENHUT_HOST=0.0.0.0 PORT=8787
WorkingDirectory=/opt/openhut
ExecStart=$2
Restart=always
RestartSec=1
EOF
}
unit openhut-agentd '/usr/bin/node /opt/openhut/packages/runtime/src/agentd/agentd.ts'
unit openhut '/sbin/su-exec openhut /usr/bin/node --no-node-snapshot /opt/openhut/packages/runtime/src/server/app.ts' 'Wants=openhut-agentd.service'
printf '[Path]\nPathExists=/home/user/openhut/hosting.env\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/openhut.path
systemctl daemon-reload
systemctl enable openhut.path

docker rm -f $(docker ps -aq) >/dev/null 2>&1 || true
systemctl disable --now docker.socket docker.service containerd.service >/dev/null 2>&1 || true
systemctl mask docker.socket docker.service containerd.service >/dev/null
rm -rf /var/lib/docker /var/lib/containerd /usr/local/rustup /usr/local/cargo /usr/local/go /opt/actions-runner /usr/lib/dotnet /usr/lib/jvm /opt/gradle-* /opt/sbt /opt/cmake-* /opt/kimi-code /usr/lib/erlang /root/.prime /opt/agent/opt/hermes/uv-cache
apt-get clean
sync
