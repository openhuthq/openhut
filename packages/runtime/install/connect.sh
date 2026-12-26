#!/bin/sh
# Connects this computer to @SERVER@, so its bots can run here. It needs root once; after that everything runs in a
# locked account with no admin rights. Run it again to finish an update. Remove it with: sudo openhut-uninstall
set -eu
SERVER='@SERVER@'
REPO='@REPO@'
SETUP=@SETUP@
BROWSER=ghcr.io/steel-dev/steel-browser@sha256:024ff01ae9f92cd953a8d287ce5dee4bbd9bf5e3453f7e472bb581362cee713d
CODE="${1:-}"
H=/var/lib/openhut
say() { printf '  %s  %s\n' "$1" "$2"; }
stop() { printf '\n  %s\n\n' "$*" >&2; exit 1; }

main() {
  [ "$(id -u)" = 0 ] || stop "Run this with sudo."
  printf '%s' "$CODE" | grep -Eqx 'ohc_[A-Za-z0-9_-]{16,64}' || stop "Copy the whole command from Settings, Computers in OpenHut."
  [ -d /run/systemd/system ] || stop "This computer doesn't use systemd, which OpenHut needs. Use Ubuntu 24.04, Debian 13 or newer."
  command -v apt-get >/dev/null || stop "OpenHut supports Ubuntu 24.04, Debian 13 or newer."
  [ "$(stat -fc %T /sys/fs/cgroup)" = cgroup2fs ] || stop "This computer is too old for OpenHut. Use Ubuntu 24.04, Debian 13 or newer."
  [ "$(df -Pk /var/lib | awk 'NR==2{print int($4/1048576)}')" -ge 10 ] || stop "OpenHut needs 10 GB of free disk space."
  echo
  say '✓' "$(. /etc/os-release; echo "$PRETTY_NAME"), $(nproc) CPUs, $(awk '/^MemTotal/{print int($2/1048576+0.5)}' /proc/meminfo) GB"
  podman_ready
  account
  join
  fence
  images
  units
  start
}

podman_ready() {
  DEBIAN_FRONTEND=noninteractive; export DEBIAN_FRONTEND
  { apt-get update -qq && apt-get install -y -qq --no-install-recommends podman crun uidmap passt slirp4netns fuse-overlayfs nftables dbus-user-session curl ca-certificates; } >/var/log/openhut-apt.log 2>&1 || { tail -5 /var/log/openhut-apt.log >&2; stop "Podman couldn't be installed."; }
  podman --version | awk '{split($3,v,"."); exit !(v[1]>4 || (v[1]==4 && v[2]>=9))}' || stop "OpenHut needs Podman 4.9 or newer. Use Ubuntu 24.04, Debian 13 or newer."
  say '✓' "Podman installed"
}

account() {
  id openhut >/dev/null 2>&1 || { install -d -m 700 $H; useradd --system --user-group --home-dir $H --shell /usr/sbin/nologin openhut; }
  [ "$(getent passwd openhut | cut -d: -f6)" = $H ] || stop "This computer already has an account called openhut that isn't ours."
  chown openhut:openhut $H; chmod 700 $H
  if ! grep -q '^openhut:' /etc/subuid || ! grep -q '^openhut:' /etc/subgid; then
    from=$(cat /etc/subuid /etc/subgid 2>/dev/null | awk -F: '{e=$2+$3; if (e>m) m=e} END {print (m>524288 ? m : 524288)}')
    usermod --add-subuids "$from-$((from+65535))" --add-subgids "$from-$((from+65535))" openhut
  fi
  U=$(id -u openhut) SUB=$(awk -F: '/^openhut:/{print $2"-"$2+$3-1; exit}' /etc/subuid)
  install -d -m 755 /etc/openhut
  cat > /usr/local/bin/openhut-as <<X
#!/bin/sh
cd $H && exec setpriv --reuid=$U --regid=$(id -g openhut) --init-groups env -i PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin HOME=$H USER=openhut XDG_RUNTIME_DIR=/run/user/$U DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$U/bus "\$@"
X
  chmod 755 /usr/local/bin/openhut-as
  openhut-as sh -c 'umask 077; mkdir -p data .config/containers' || stop "The openhut account can't use its folder."
  say '✓' "Locked account made for your bots"
}

join() {
  name=$(hostname -s 2>/dev/null || hostname) key=$(openhut-as cat data/key 2>/dev/null | grep -Ex 'ohk_[A-Za-z0-9_-]{16,64}' || true)
  answer=$(printf '{"code":"%s","key":"%s","name":"%s","cpus":%s,"memoryGb":%s}' "$CODE" "$key" "$(printf '%s' "$name" | tr -cd 'A-Za-z0-9._-' | cut -c1-60)" "$(nproc)" "$(awk '/^MemTotal/{m=int($2/1048576+0.5); print (m<1?1:m)}' /proc/meminfo)" |
    curl -sS --max-time 30 -H 'content-type: application/json' --data-binary @- "$SERVER/connect/join") || stop "This computer can't reach $SERVER."
  key=$(printf '%s' "$answer" | sed -n 's/.*"key":"\([A-Za-z0-9_-]*\)".*/\1/p')
  [ -n "$key" ] || stop "$(printf '%s' "$answer" | sed -n 's/.*"message":"\([^"]*\)".*/\1/p' | grep . || echo "$SERVER refused this command. Copy a new one from OpenHut.")"
  printf '%s\n' "$key" | keep || stop "The key couldn't be saved."
}

# Root never writes, reads or chowns inside the account's folder: whoever got into the account could point those paths anywhere.
keep() { openhut-as sh -c 'umask 077; cat > data/key.new && mv data/key.new data/key'; }

# The account and every bot in it can reach the internet, and nothing private except OpenHut itself.
fence() {
  host=$(printf '%s' "$SERVER" | sed 's#^[a-z]*://##; s#[:/].*##') port=$(printf '%s' "$SERVER" | sed -n 's#^[a-z]*://[^/:]*:\([0-9]*\).*#\1#p')
  [ -n "$port" ] || case $SERVER in http://*) port=80 ;; *) port=443 ;; esac
  {
    echo "table inet openhut {"
    echo "  chain fence {"
    getent ahosts "$host" | awk '{print $1}' | sort -u | while read -r ip; do
      case $ip in *:*) echo "    ip6 daddr $ip tcp dport $port accept" ;; *) echo "    ip daddr $ip tcp dport $port accept" ;; esac
    done
    cat <<X
    udp dport 53 accept
    tcp dport 53 accept
    oifname "lo" ip daddr 127.0.0.1 tcp dport 3000 accept
    oifname "lo" reject
    ip daddr { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/4 } reject
    ip6 daddr { ::1, ::ffff:0:0/96, fc00::/7, fe80::/10, ff00::/8 } reject
  }
  chain out { type filter hook output priority 0; policy accept; meta skuid { $U, $SUB } jump fence; }
}
X
  } > /etc/openhut/fence.nft
  cat > /usr/local/sbin/openhut-fence <<'X'
#!/bin/sh
set -eu
[ "${1:-}" != fresh ] || nft delete table inet openhut 2>/dev/null || true
nft list chain inet openhut out 2>/dev/null | grep -q 'jump fence' && nft list chain inet openhut fence | grep -q reject || { nft delete table inet openhut 2>/dev/null || true; nft -f /etc/openhut/fence.nft; }
mkdir -p /run/openhut && touch /run/openhut/fence
X
  chmod 755 /usr/local/sbin/openhut-fence
  cat > /etc/systemd/system/openhut-fence.service <<X
[Unit]
Description=OpenHut network fence
Wants=network-online.target
Before=user@$U.service
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/openhut-fence
X
  cat > /etc/systemd/system/openhut-fence.timer <<X
[Unit]
Description=Keep the OpenHut network fence up
[Timer]
OnActiveSec=30
OnUnitActiveSec=60
AccuracySec=5
[Install]
WantedBy=timers.target
X
  mkdir -p /etc/systemd/system/user@$U.service.d
  printf '[Unit]\nRequires=openhut-fence.service\nAfter=openhut-fence.service\n[Service]\nDelegate=cpu cpuset io memory pids\n' > /etc/systemd/system/user@$U.service.d/openhut.conf
  /usr/local/sbin/openhut-fence fresh || stop "The network fence couldn't be set up."
  systemctl daemon-reload
  systemctl enable -q --now openhut-fence.timer
  say '✓' "Private network blocked"
}

# Only images from OpenHut's own repository and Steel Browser can be pulled (openhut-update).
images() {
  printf '{"default":[{"type":"reject"}],"transports":{"docker":{"%s":[{"type":"insecureAcceptAnything"}],"ghcr.io/steel-dev/steel-browser":[{"type":"insecureAcceptAnything"}]}}}\n' "$REPO" > /etc/openhut/policy.json
  chmod 644 /etc/openhut/policy.json
  printf '[engine]\nruntime = "crun"\n' > /etc/openhut/crun.conf
  chmod 644 /etc/openhut/crun.conf
}

units() {
  mkdir -p /etc/containers/systemd/users/$U
  cat > /etc/containers/systemd/users/$U/openhut.container <<X
[Unit]
Description=OpenHut runtime
Wants=podman.socket
After=podman.socket
ConditionPathExists=$H/applied
[Container]
Image=localhost/openhut-runtime:current
ContainerName=openhut-runtime
Pull=never
AutoUpdate=local
RunInit=true
ReadOnly=true
NoNewPrivileges=true
DropCapability=all
AddCapability=CHOWN DAC_OVERRIDE FOWNER
SecurityLabelDisable=true
HealthCmd=test -f /tmp/ready
HealthInterval=2s
HealthRetries=3
HealthStartPeriod=20s
Volume=%t/podman/podman.sock:/run/podman.sock
Volume=$H/data:$H/data
Volume=/run/openhut:/run/openhut:ro
Environment=AGENTD_DATA=$H/data OPENHUT_SERVER=$SERVER OPENHUT_SETUP=$SETUP OPENHUT_STEEL_URL=http://127.0.0.1:3000 AGENT_BROWSER_SOCKET_DIR=/tmp/openhut-browser
PodmanArgs=--network=host --sdnotify=healthy --stop-timeout=170 --tmpfs=/tmp:rw,size=64m
[Service]
Environment=CONTAINERS_CONF_OVERRIDE=/etc/openhut/crun.conf
ExecStartPre=-/usr/bin/systemctl --user stop podman.service
Restart=always
RestartSec=5
TimeoutStartSec=60
TimeoutStopSec=180
[Install]
WantedBy=default.target
X
  cat > /etc/containers/systemd/users/$U/openhut-browser.container <<X
[Unit]
Description=OpenHut Steel browser
Wants=podman.socket
After=podman.socket
[Container]
Image=$BROWSER
ContainerName=openhut-browser
Pull=never
NoNewPrivileges=true
DropCapability=all
AddCapability=NET_ADMIN SETUID SETGID CHOWN
ShmSize=2g
PublishPort=127.0.0.1:3000:3000
Volume=$H/data/browser-profiles:/data/browser-profiles
Volume=$H/fence:/fence:ro
Environment=HOST_ADDRESSES=$(ip -o addr show scope global | awk '{ sub("/.*", "", $4); print $4 }' | sort -u | paste -sd, -)
PodmanArgs=--entrypoint=/fence/start.sh --hostname=openhut-browser
[Service]
Environment=CONTAINERS_CONF_OVERRIDE=/etc/openhut/crun.conf
Restart=always
RestartSec=5
[Install]
WantedBy=default.target
X
  cat > /usr/local/bin/openhut-update <<X
#!/bin/sh
# Runs as the openhut account every 5 minutes: asks OpenHut which runtime it was released with, and switches to it.
set -eu
SERVER='$SERVER' REPO='$REPO' H=$H BROWSER='$BROWSER'
X
  cat >> /usr/local/bin/openhut-update <<'X'
G=$H/gvisor C=$H/.config/containers/containers.conf
pull() { podman image exists "$1" || podman pull -q --signature-policy /etc/openhut/policy.json "$1" >/dev/null; }
ours() { printf '%s' "$1" | grep -Eqx '[^ ]+@sha256:[0-9a-f]{64}' && [ "${1%@*}" = "$REPO" ]; }
exec 9>"$H/update.lock"; flock -n 9 || exit 0
want=$(curl -fsS --max-time 20 "$SERVER/connect/version")
ours "$want" || { echo "OpenHut named a version that isn't ours: $want" >&2; exit 1; }
if [ "$want" != "$(cat "$H/applied" 2>/dev/null || true)" ]; then
  pull "$want"
  bot=$(podman run --rm --runtime crun --network none --read-only --entrypoint cat "$want" /opt/openhut/install/agent-image 2>/dev/null ||
    CONTAINERS_CONF_OVERRIDE=/etc/openhut/crun.conf podman run --rm --network none --read-only --entrypoint cat "$want" /opt/openhut/install/agent-image)
  ours "$bot" || { echo "The runtime named a bot image that isn't ours: $bot" >&2; exit 1; }
  pull "$bot"
  box=$(podman create --network none "$want"); rm -rf "$G.new"
  podman cp "$box:/opt/gvisor" "$G.new"; podman rm -f "$box" >/dev/null
  if ! cmp -s "$G.new/runsc" "$G/runsc"; then rm -rf "$G.old"; [ ! -d "$G" ] || mv "$G" "$G.old"; mv "$G.new" "$G"; fi
  rm -rf "$G.new"
  conf() { printf '[engine]\nruntime = "%s"\n[engine.runtimes]\nopenhut-runsc = ["%s/run"]\n' "$1" "$G" > "$C.new" && mv "$C.new" "$C"; }
  conf openhut-runsc
  if ! timeout 60 podman run --rm --network none --entrypoint true "$bot" >/dev/null 2>"$H/gvisor.log"; then conf crun; echo "gVisor doesn't work here, so bots run as plain containers: $(tail -1 "$H/gvisor.log")"; fi
  podman tag "$want" localhost/openhut-runtime:current
  printf '%s\n' "$want" > "$H/applied"
  systemctl --user daemon-reload
fi
podman auto-update --format '{{.Updated}}' >/dev/null || true
# The browser starts through the fence that came with this runtime. Without it there is no browser.
fence() {
  [ "$(cat "$H/fence/from" 2>/dev/null)" != "$want" ] || return 0
  systemctl --user stop openhut-browser 2>/dev/null
  rm -rf "$H/fence" "$H/fence.new"
  box=$(podman create --network none "$want") && podman cp "$box:/opt/fence" "$H/fence.new" && podman rm -f "$box" >/dev/null &&
    printf '%s\n' "$want" > "$H/fence.new/from" && mv "$H/fence.new" "$H/fence"
}
mkdir -p "$H/data/browser-profiles"
{ fence && pull "$BROWSER"; } || echo "The browser isn't ready, so bots here can't browse yet. It tries again in 5 minutes." >&2
systemctl --user is-active -q openhut-browser || { systemctl --user reset-failed openhut-browser 2>/dev/null || true; systemctl --user start openhut-browser 2>/dev/null || true; }
systemctl --user is-active -q openhut || { systemctl --user reset-failed openhut 2>/dev/null || true; systemctl --user start openhut; }
podman image prune -f >/dev/null 2>&1 || true
X
  chmod 755 /usr/local/bin/openhut-update
  cat > /etc/systemd/user/openhut-update.service <<'X'
[Unit]
Description=Update the OpenHut runtime
ConditionUser=openhut
[Service]
Type=oneshot
ExecStart=/usr/local/bin/openhut-update
X
  cat > /etc/systemd/user/openhut-update.timer <<'X'
[Unit]
Description=Keep the OpenHut runtime up to date
ConditionUser=openhut
[Timer]
OnStartupSec=10
OnUnitInactiveSec=5min
RandomizedDelaySec=30
[Install]
WantedBy=timers.target
X
  cat > /usr/local/sbin/openhut-uninstall <<X
#!/bin/sh
# Removes OpenHut and its bots' files from this computer. Podman stays.
[ "\$(id -u)" = 0 ] || { echo "Run this with sudo."; exit 1; }
if [ "\${1:-}" != --yes ]; then printf 'This deletes OpenHut and the files your bots saved on this computer. Type yes to go on: '; read -r answer; [ "\$answer" = yes ] || exit 1; fi
systemctl --global disable -q openhut-update.timer 2>/dev/null
openhut-as systemctl --user stop openhut-update.timer openhut openhut-browser 2>/dev/null
openhut-as podman pod rm -fa -t 5 >/dev/null 2>&1; openhut-as podman system reset -f >/dev/null 2>&1
loginctl disable-linger openhut; systemctl stop user@$U.service 2>/dev/null
systemctl disable -q --now openhut-fence.timer
rm -rf /etc/containers/systemd/users/$U /etc/systemd/system/user@$U.service.d /etc/systemd/system/openhut-fence.* /etc/systemd/user/openhut-update.* /etc/openhut /run/openhut
userdel -r openhut 2>/dev/null; rm -rf $H
nft delete table inet openhut 2>/dev/null
rm -f /usr/local/bin/openhut-as /usr/local/bin/openhut-update /usr/local/sbin/openhut-fence
systemctl daemon-reload
echo "OpenHut is gone from this computer. If it's still listed in Settings, Computers, remove it there."
rm -f /usr/local/sbin/openhut-uninstall
X
  chmod 755 /usr/local/sbin/openhut-uninstall
  systemctl daemon-reload
}

start() {
  say '…' "Downloading what your bots need. This can take a few minutes."
  systemctl --global enable -q openhut-update.timer
  loginctl enable-linger openhut
  systemctl start user@$U.service
  i=0; until [ -S /run/user/$U/bus ]; do i=$((i+1)); [ $i -lt 60 ] || stop "The openhut account couldn't start."; sleep 0.5; done
  openhut-as systemctl --user daemon-reload
  openhut-as systemctl --user enable -q --now podman.socket
  again=$(openhut-as cat applied 2>/dev/null || true)
  openhut-as openhut-update || stop "OpenHut couldn't start here. It tries again every 5 minutes. To see why: sudo openhut-as journalctl --user -n 50"
  [ -z "$again" ] || { openhut-as systemctl --user restart openhut; openhut-as systemctl --user try-restart openhut-browser || true; }
  openhut-as systemctl --user start openhut-update.timer
  say '✓' "Connected to ${SERVER#*://}"
  printf '\n  Done. OpenHut keeps itself up to date here. You can close this window.\n\n'
}

main
