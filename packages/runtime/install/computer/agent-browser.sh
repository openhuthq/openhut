#!/bin/sh
export AGENT_BROWSER_EXECUTABLE_PATH="$(cat /etc/hermes/chromium-executable-path)"
export AGENT_BROWSER_CONFIG=/opt/computer/config.json
export AGENT_BROWSER_PROFILE=/opt/data/home/browser-profile
export AGENT_BROWSER_ACTION_POLICY=/opt/data/browser-policy.json
export AGENT_BROWSER_STREAM_PORT=9223
export AGENT_BROWSER_NO_VERSION_CHECK=1
export AGENT_BROWSER_ARGS=--no-sandbox,--test-type,--no-startup-window,--hide-crash-restore-bubble,--disable-dev-shm-usage,--disable-blink-features=AutomationControlled,--window-size=1440,900
AB=/usr/local/lib/agent-browser
# One session, so one Chrome: a second session launches Chrome on the same profile, which hands off to the running
# Chrome as one more empty window.
export AGENT_BROWSER_SESSION=default
skip=
for arg; do
  shift
  if [ -n "$skip" ]; then skip=; continue; fi
  case $arg in --session) skip=1 ;; --session=*) ;; *) set -- "$@" "$arg" ;; esac
done
me=$(id -u)
up() { pgrep -u "$me" -x "$1" >/dev/null; }
start() { setsid -f "$@" </dev/null >>/tmp/computer.log 2>&1 9>&-; }
screen() {
  up Xvnc && up websockify && { ! command -v openbox >/dev/null || { up openbox && up tint2; }; } && return 0
  exec 9>/tmp/.computer.lock
  flock -w 10 9 || return 1
  if ! up Xvnc; then
    rm -f /tmp/.X1-lock /tmp/.X11-unix/X1
    start Xvnc :1 -geometry 1440x900 -depth 24 -SecurityTypes None -localhost -AlwaysShared -rfbport 5901
  fi
  up websockify || start websockify 6080 127.0.0.1:5901
  n=0
  while [ ! -S /tmp/.X11-unix/X1 ] && [ "$n" -lt 50 ]; do sleep 0.1; n=$((n + 1)); done
  python3 -c 'import socket, time; end = time.monotonic() + 5
for p in (5901, 6080):
  while time.monotonic() < end:
    try:
      with socket.create_connection(("127.0.0.1", p), 0.2): break
    except OSError: time.sleep(0.05)' 2>/dev/null || true
  if command -v openbox >/dev/null; then
    sed -e '/<context name="Root">/,/<\/context>/d' -e 's#</applications>#<application class="*" type="normal"><maximized>yes</maximized></application></applications>#' /etc/xdg/openbox/rc.xml >/tmp/openbox.xml
    up openbox || DISPLAY=:1 start openbox --config-file /tmp/openbox.xml
    up tint2 || DISPLAY=:1 start tint2 -c /opt/computer/tint2rc
  fi
  exec 9>&-
  [ -S /tmp/.X11-unix/X1 ]
}
front() {
  id=$("$AB" tab list 2>/dev/null | sed -n 's/^→ \[\(t[0-9]*\)\].*/\1/p')
  [ -n "$id" ] && "$AB" tab "$id" >/dev/null 2>&1
}
if [ "$1" = --screen ]; then command -v Xvnc >/dev/null && screen; exit $?; fi
up chrome || rm -rf "$AGENT_BROWSER_PROFILE"/Singleton* "$AGENT_BROWSER_PROFILE/Default/Sessions"
if command -v Xvnc >/dev/null && screen; then
  export DISPLAY=:1 AGENT_BROWSER_HEADED=1 AGENT_BROWSER_ARGS="$AGENT_BROWSER_ARGS,--start-maximized"
fi
# The taskbar launcher is the person, who may open the browser while the agent is paused; the agent's next command
# hands its own policy file back to the browser.
[ "$OPENHUT_PERSON" = 1 ] && AGENT_BROWSER_ACTION_POLICY=/opt/computer/person-policy.json
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
"$AB" "$@" >"$out/stdout" 2>"$out/stderr"
code=$?
esc=$(printf '\033')
if [ "$code" -ne 0 ] && sed "s/$esc\[[0-9;]*m//g" "$out/stderr" | grep -Eq "^✗ Action '[a-z_]+' denied by policy"; then
  echo 'A person is using this browser in OpenHut right now. Wait a minute, then try again.' >&2
  exit 1
fi
cat "$out/stdout"
cat "$out/stderr" >&2
# A person can switch tabs only while the agent is paused, so the agent's tab comes back to the front once after each
# pause, when the policy file is newer than the last time it did.
if [ "$code" = 0 ] && [ -n "${DISPLAY:-}" ] && [ "$1" != close ] && [ "$AGENT_BROWSER_ACTION_POLICY" -nt /tmp/.computer.front ]; then
  front && touch /tmp/.computer.front
fi
exit "$code"
