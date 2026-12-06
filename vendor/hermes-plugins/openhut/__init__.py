import dataclasses
import enum
import json
import os
import queue
import sys
import threading
import urllib.error
import urllib.request

from gateway.session_context import get_session_env

OURS = "mcp__openhut__"
ORIGIN_FIELDS = ("platform", "chat_id", "chat_type", "chat_name", "thread_id", "parent_chat_id", "user_id", "user_name", "scope_id")
LOCAL_TOOLSET = "openhut-local"
MCP_SERVER = "openhut"
ANSWERED = ("pre_", "transform_")
NOTIFY_SECONDS = 5
lost = threading.Event()
warned = {}
notices = queue.Queue()


def register(ctx):
    for tool in ctx.get_config("tools", []) or []:
        ctx.register_tool(name=tool["name"], toolset=LOCAL_TOOLSET, schema=tool, handler=local(tool["name"]))
    ctx.register_hook("pre_tool_call", stamp)
    ctx.register_hook("pre_llm_call", turn("start"))
    ctx.register_hook("post_llm_call", said)
    for name in ctx.get_config("hooks", []) or []:
        ctx.register_hook(name, forward(name))
    threading.Thread(target=notify, name="openhut-notices", daemon=True).start()


def origin():
    found = {field: get_session_env("HERMES_SESSION_" + field.upper()) for field in ORIGIN_FIELDS}
    return {key: value for key, value in found.items() if value}


def stamp(tool_name="", **_):
    if not str(tool_name).startswith(OURS):
        return None
    return {"action": "modify", "args": {"origin": origin()}}


def local(name):
    def run(args, **_):
        try:
            found = gateway("/tools/" + name, {"args": args or {}, "origin": origin()})
        except urllib.error.HTTPError as err:
            return json.dumps({"error": json.load(err).get("error", {}).get("message", "OpenHut refused that.")})
        if "send" in found:
            from tools.send_message_tool import send_message_tool
            return send_message_tool({"action": "send", **found["send"]})
        return found["text"]
    return run


def forward(name):
    def hook(**kwargs):
        try:
            body = {"args": plain(kwargs), "origin": origin()}
            if not name.startswith(ANSWERED):
                notices.put(("/hooks/" + name, body))
                return None
            return gateway("/hooks/" + name, body).get("result")
        except Exception:
            return None
    return hook


def notify():
    while True:
        path, body = notices.get()
        try:
            gateway(path, body, timeout=NOTIFY_SECONDS)
        except Exception as err:
            warn(path, describe(err))


def plain(value, depth=0):
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, enum.Enum):
        return plain(value.value, depth)
    if depth > 4:
        return None
    if isinstance(value, dict):
        return {str(key): plain(item, depth + 1) for key, item in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [plain(item, depth + 1) for item in value]
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return {field.name: plain(getattr(value, field.name), depth + 1) for field in dataclasses.fields(value) if not field.name.startswith("_")}
    return None


def revive():
    if not lost.is_set():
        return
    lost.clear()
    try:
        from tools.mcp_tool_loop import reconnect_mcp_server
        reconnect_mcp_server(MCP_SERVER)
    except Exception as err:
        warn("mcp reconnect", describe(err))


def turn(state):
    def hook(turn_id="", **_):
        if state == "start":
            revive()
        if turn_id and os.environ.get("OPENHUT_GATEWAY"):
            notices.put(("/turn-state", {"turn": str(turn_id), "state": state}))
    return hook


def warn(key, message):
    if warned.get(key) == message:
        return
    warned[key] = message
    print("openhut: " + key + ": " + message, file=sys.stderr, flush=True)


def describe(err):
    if isinstance(err, urllib.error.HTTPError):
        try:
            return "gateway answered " + str(err.code) + ": " + json.load(err).get("error", {}).get("message", "")
        except Exception:
            return "gateway answered " + str(err.code)
    return type(err).__name__ + ": " + str(err)


def said(turn_id="", **_):
    turn("end")(turn_id=turn_id)


def gateway(path, body=None, timeout=15):
    request = urllib.request.Request(
        os.environ["OPENHUT_GATEWAY"] + path,
        data=None if body is None else json.dumps(body).encode(),
        headers={"authorization": "Agent " + os.environ["OPENHUT_AGENT_TOKEN"], "content-type": "application/json"},
        method="GET" if body is None else "POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except urllib.error.HTTPError:
        raise
    except OSError:
        lost.set()
        raise
