#!/bin/sh
# Only on a disposable Compose install, with no other browser sessions.
set -eu
browser() { docker exec -u 1000:1000 openhut-browser "$@"; }
app() { docker exec -e AGENT_BROWSER_NO_VERSION_CHECK=1 openhut su-exec openhut "$@"; }
api=http://openhut-browser:3000
steel() { app curl -fsS -m30 -H 'x-openhut: 1' -H 'content-type: application/json' "$@"; }
cmd() { app /opt/openhut/bin/agent-browser --session "$session" --cdp ws://openhut-browser:3000/ "$@"; }
open() {
  session=$(steel -d "{\"userDataDir\":\"/data/browser-profiles/$1\",\"persist\":true}" "$api/v1/sessions" | sed -n 's/^{"id":"\([^"]*\)".*/\1/p')
  test -n "$session"
  cmd open https://example.com
  cmd get title | grep -q 'Example Domain'
  browser test -d "/data/browser-profiles/$1/Default"
}
close() {
  steel -X POST "$api/v1/sessions/$session/release" >/dev/null
  app /opt/openhut/bin/agent-browser --session "$session" close >/dev/null 2>&1 || true
}
steel "$api/v1/health" | grep -q '"ok"'
test "$(app curl -s -o /dev/null -w '%{http_code}' "$api/v1/health")" = 403
test "$(steel -H 'Origin: https://example.com' -o /dev/null -w '%{http_code}' "$api/v1/health" 2>/dev/null || true)" = 403
open ag_trial001
steel "$api/v1/sessions/debug?interactive=true" | grep -q 'const baseWsUrl'
docker exec -i -w /opt/openhut -e "SESSION=$session" openhut su-exec openhut node --input-type=module <<'JS'
import { WebSocket } from 'ws'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const timeout = setTimeout(() => { throw new Error('No live frame') }, 10000)
const cast = query => new WebSocket('ws://openhut-browser:3000/v1/sessions/cast?' + query,
  { headers: { 'x-openhut-session': process.env.SESSION } })
const tabs = cast('tabInfo=true')
const { firstTabId } = JSON.parse(String((await once(tabs, 'message'))[0]))
assert(firstTabId)
const frames = cast('pageId=' + encodeURIComponent(firstTabId) + '&format=binary')
for (;;) {
  const [data, binary] = await once(frames, 'message')
  if (binary && data.length > 100) break
}
clearTimeout(timeout)
frames.close()
tabs.close()
console.log('Received live browser frame')
JS
cmd eval 'document.cookie="smoke=yes; Max-Age=3600; Secure"; localStorage.setItem("openhutSmoke", "saved")'
for host in 127.0.0.1:3000 127.0.0.1:9222 '[::1]:3000' openhut-browser:3000 openhut:8787; do
  if browser curl --noproxy '*' -s -m3 -o /dev/null "http://$host/"; then echo "unexpected connection to $host" >&2; exit 1; fi
done
# Check the entire private ranges without sending any traffic to metadata or LAN services.
rules=$(docker exec openhut-browser /fence/lib/ld.so --library-path /fence/lib /fence/nft list chain inet fence out)
for range in 169.254.0.0/16 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 fc00::/7; do
  echo "$rules" | grep -F "$range" | grep -q reject
done
close
open ag_trial002
cmd eval '!document.cookie.includes("smoke=yes") && localStorage.getItem("openhutSmoke") === null' | grep -q true
close
open ag_trial001
cmd eval 'document.cookie.includes("smoke=yes") && localStorage.getItem("openhutSmoke") === "saved"' | grep -q true
cmd eval 'document.cookie="smoke=; Max-Age=0"; localStorage.removeItem("openhutSmoke")'
close
echo 'Browser checks passed'
