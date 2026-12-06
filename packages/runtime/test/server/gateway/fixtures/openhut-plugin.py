import asyncio, json, os, sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
calls = []
ANSWERS = {
    "/tools/post_message": lambda body: (200, {"send": {"target": "slack:C0PULSE001", "message": body["args"]["message"]}}) if body["args"].get("place") == "#pulse" else (400, {"error": {"type": "invalid_request", "message": "You can't post in #other. Pass place as one of: #pulse."}}),
    "/tools/list_things": lambda body: (200, {"text": "two things"}),
    "/hooks/transform_llm_output": lambda body: (200, {"result": body["args"]["response_text"].replace("CARD", "card posted") if "CARD" in body["args"]["response_text"] else None}),
    "/hooks/subagent_stop": lambda body: (200, {"result": None}),
}
class Gateway(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        calls.append((self.path, body))
        status, out = ANSWERS[self.path](body)
        self.send_response(status); self.send_header("content-type", "application/json"); self.end_headers(); self.wfile.write(json.dumps(out).encode())
server = HTTPServer(("127.0.0.1", 0), Gateway); threading.Thread(target=server.serve_forever, daemon=True).start()
os.environ["OPENHUT_GATEWAY"] = "http://127.0.0.1:%d" % server.server_port; os.environ["OPENHUT_AGENT_TOKEN"] = "t"
import openhut as m
import tools.mcp_tool_loop as loop
m.threading = type("T", (), {"Thread": lambda *a, **k: type("X", (), {"start": lambda s: None})()})
settings = {"tools": [{"name": "post_message", "description": "Post.", "parameters": {"type": "object"}}, {"name": "list_things", "description": "List.", "parameters": {"type": "object"}}], "hooks": ["transform_llm_output", "subagent_stop"]}
tools, hooks = {}, {}
class Ctx:
    def get_config(self, key, default=None): return settings.get(key, default)
    def register_tool(self, **kw): tools[kw["name"]] = kw
    def register_hook(self, name, fn): hooks[name] = fn
ctx = Ctx(); m.register(ctx)
assert sorted(tools) == ["list_things", "post_message"] and {t["toolset"] for t in tools.values()} == {"openhut-local"}, tools
assert tools["post_message"]["schema"] == settings["tools"][0]
assert sorted(hooks) == ["post_llm_call", "pre_llm_call", "pre_tool_call", "subagent_stop", "transform_llm_output"], hooks
assert hooks["pre_llm_call"](is_first_turn=True) is None
stamped = {"action": "modify", "args": {"origin": {"platform": "slack", "chat_id": "C1"}}}
assert [hooks["pre_tool_call"](tool_name=n) for n in ("mcp__openhut__list_routines", "mcp__openhut__any_new_tool", "terminal", "mcp__github__x")] == [stamped, stamped, None, None]
print("ok   ", tools["post_message"]["handler"]({"place": "#pulse", "message": "DB is healthy."}))
assert sys.modules["tools.send_message_tool"].sent == [{"action": "send", "target": "slack:C0PULSE001", "message": "DB is healthy."}]
assert calls[-1] == ("/tools/post_message", {"args": {"place": "#pulse", "message": "DB is healthy."}, "origin": {"platform": "slack", "chat_id": "C1"}}), calls[-1]
print("deny ", tools["post_message"]["handler"]({"place": "#other", "message": "hi"}))
assert tools["list_things"]["handler"]({}) == "two things"
assert len(sys.modules["tools.send_message_tool"].sent) == 1
assert hooks["transform_llm_output"](response_text="Here. CARD", platform="slack") == "Here. card posted"
assert hooks["transform_llm_output"](response_text="Plain.", platform="slack") is None
before = len(calls)
assert hooks["subagent_stop"](parent_session_id="s1", child_status="completed", tool_call_history=[{"tool": "terminal"}], duration_ms=12) is None
assert len(calls) == before and m.notices.qsize() == 1, "an observer hook returns at once and is sent from the notices thread"
class Drained(Exception): pass
queued = m.notices
m.notices = type("Q", (), {"get": lambda s: queued.get_nowait() if queued.qsize() else (_ for _ in ()).throw(Drained())})()
try:
    m.notify()
except Drained:
    pass
assert calls[-1] == ("/hooks/subagent_stop", {"args": {"parent_session_id": "s1", "child_status": "completed", "tool_call_history": [{"tool": "terminal"}], "duration_ms": 12}, "origin": {"platform": "slack", "chat_id": "C1"}}), calls[-1]
m.notices = queued
while not m.notices.empty(): m.notices.get()
assert hooks["pre_llm_call"](turn_id="tu_1", user_message="hi") is None
hooks["post_llm_call"](turn_id="tu_1", user_message="hi", assistant_response="x")
assert [m.notices.get(), m.notices.get()] == [("/turn-state", {"turn": "tu_1", "state": "start"}), ("/turn-state", {"turn": "tu_1", "state": "end"})], "each turn's start and end go to the gateway in the background"
os.environ["OPENHUT_GATEWAY"] = "http://127.0.0.1:9"
assert hooks["transform_llm_output"](response_text="CARD", platform="slack") is None
assert loop.reconnects == [], "nothing to wake while the gateway has answered"
os.environ["OPENHUT_GATEWAY"] = "http://127.0.0.1:%d" % server.server_port
hooks["pre_llm_call"](turn_id="tu_2")
assert loop.reconnects == ["openhut"], "the next turn after the gateway was unreachable wakes the parked openhut MCP server first"
hooks["pre_llm_call"](turn_id="tu_3")
assert loop.reconnects == ["openhut"], "only once"
print("openhut plugin check ok")
