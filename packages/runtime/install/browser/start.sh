#!/bin/sh
# Starts Steel behind a fence in this container's own network, on a server (install/compose.yml) and on a connected computer (connect.sh).
# It runs as root with just enough rights to set the rules, then gives them up for good. Any failure ends the container: no fence, no browser.
# Why it works this way: brain/decisions/steel-browser-and-headless-computers.md
set -eu
F=/fence USER_ID=1000 STEEL=2000 PROFILES=/data/browser-profiles

# Names are looked up only on the servers this container was given. HOST_ADDRESSES are the server's own, public ones included.
dns=$(awk '$1 == "nameserver" { sub("%.*", "", $2); print ($2 ~ /:/ ? "ip6" : "ip") " daddr " $2 " meta l4proto { tcp, udp } th dport 53 accept" }' /etc/resolv.conf)
host=$(printf '%s' "${HOST_ADDRESSES:-}" | tr ',' '\n' | awk 'NF { print ($1 ~ /:/ ? "ip6" : "ip") " daddr " $1 " reject" }')

"$F/lib/ld.so" --library-path "$F/lib" "$F/nft" -f - <<RULES
add table inet fence
delete table inet fence
table inet fence {
  chain in {
    type filter hook input priority 0; policy drop;
    iifname "lo" accept
    ct state established,related accept
    meta l4proto ipv6-icmp accept
    tcp dport 3000 accept
  }
  chain out {
    type filter hook output priority -150; policy drop;
    ct state established,related accept
    icmpv6 type { nd-neighbor-solicit, nd-neighbor-advert, nd-router-solicit } accept
    oifname "lo" meta skuid 0 tcp dport 3000 accept
    oifname "lo" meta skgid $STEEL tcp dport 9222 accept
    $dns
    oifname "lo" reject
    ip daddr { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 168.63.129.16, 169.254.0.0/16, 172.16.0.0/12, 192.0.0.0/24, 192.168.0.0/16, 198.18.0.0/15, 224.0.0.0/3 } reject
    ip6 daddr { ::/96, ::ffff:0:0/96, 64:ff9b::/96, 64:ff9b:1::/48, 2002::/16, fc00::/7, fe80::/9, ff00::/8 } reject
    $host
    tcp dport { 80, 443 } accept
    reject
  }
}
RULES

node "$F/patch.mjs"
[ -x "$F/chrome.sh" ]
chown "$USER_ID:$USER_ID" "$PROFILES" /files

export CHROME_EXECUTABLE_PATH="$F/chrome.sh" DISABLE_CHROME_SANDBOX=true HOME=/home/node
cd /app
exec setpriv --reuid "$USER_ID" --regid "$STEEL" --clear-groups --no-new-privs --inh-caps=-all,+setgid --ambient-caps=-all,+setgid \
  /usr/bin/tini -- node ./api/build/index.js
