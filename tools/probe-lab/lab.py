#!/usr/bin/env python3
"""MotionTV probe lab: a server with known behaviour for the TV's connectivity tests.

Run it on a computer on the same network as the TV, then enter the address it prints in the app's
Setup ("Lab address"). Python 3.7 or later, standard library only.

    python3 tools/probe-lab/lab.py              # ports 8765 and 8766
    python3 tools/probe-lab/lab.py --port 9000  # ports 9000 and 9001

It answers like an IPTV provider would, with the variations the test plan needs: a playlist with and
without CORS headers, behind HTTP authentication, behind a required header, behind redirects, slow or
refused; and a pretend Xtream Codes panel (on the second port, a second origin). Every request is
printed with the headers that matter (User-Agent, Referer, Origin) and kept by its "rid" so the app can
ask afterwards whether a request reached the server at all, which is what tells CORS apart from a
network failure. POST /results saves what the app exports, as JSON lines, under results/.

Nothing here is a relay: the lab never fetches anything on the TV's behalf.
"""

import argparse
import base64
import collections
import datetime
import json
import os
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlsplit

REFERENCE_HLS = "https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8"
SEEN = collections.deque(maxlen=5000)
LOCK = threading.Lock()
HERE = os.path.dirname(os.path.abspath(__file__))
OPTIONS = {"results": os.path.join(HERE, "results"), "app": None, "first_port": 8765}

USERS = {
    "probe": ("probe", "Active"),
    "expired": ("expired", "Expired"),
    "banned": ("banned", "Banned"),
}


def playlist(base):
    """A small M3U: the public reference stream, and the lab panel's channels."""
    return (
        "#EXTM3U\n"
        '#EXTINF:-1 tvg-id="reference.hls" group-title="Reference",Reference HLS (H.264, AAC)\n'
        + REFERENCE_HLS + "\n"
        '#EXTINF:-1 group-title="Lab",Lab channel 1 (redirect to the reference)\n'
        + base + "/live/probe/probe/1.m3u8\n"
        '#EXTINF:-1 group-title="Lab",Lab channel 3 (404, a channel gone)\n'
        + base + "/live/probe/probe/3.m3u8\n"
    )


def panel_streams():
    return [
        {"num": 1, "name": "Reference HLS", "stream_type": "live", "stream_id": 1, "stream_icon": "",
         "epg_channel_id": "reference.hls", "is_adult": "0", "category_id": "1"},
        {"num": 2, "name": "Reference HLS, second copy", "stream_type": "live", "stream_id": "2",
         "stream_icon": "", "epg_channel_id": None, "is_adult": "0", "category_id": "1"},
        {"num": 3, "name": "Gone channel (404)", "stream_type": "live", "stream_id": 3,
         "is_adult": "0", "category_id": "2"},
        {"num": 4, "name": "Adult channel, left out", "stream_type": "live", "stream_id": 4,
         "is_adult": "1", "category_id": "2"},
    ]


def model_of(text):
    """The TV model named in an export, made safe for a file name."""
    for line in text.splitlines():
        try:
            record = json.loads(line)
        except ValueError:
            continue
        model = isinstance(record, dict) and (record.get("tvModel") or (record.get("device") or {}).get("tvModel"))
        if model:
            return "".join(c if c.isalnum() or c in "-_" else "_" for c in str(model))[:40]
    return "unknown-tv"


class Lab(BaseHTTPRequestHandler):
    server_version = "MotionTVProbeLab/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # replaced by note()
        pass

    # ---- plumbing ----

    def split(self):
        parts = urlsplit(self.path)
        return parts.path, parse_qs(parts.query, keep_blank_values=True)

    def own_port(self):
        return self.server.server_address[1]

    def base(self, second=False):
        host = (self.headers.get("Host") or "127.0.0.1").split(":")[0]
        port = OPTIONS["first_port"] + (1 if second else 0)
        return "http://%s:%d" % (host, port)

    def note(self, status):
        path, query = self.split()
        rid = (query.get("rid") or [""])[0]
        entry = {
            "t": datetime.datetime.now().strftime("%H:%M:%S.%f")[:-3],
            "port": self.own_port(),
            "method": self.command,
            "path": path,
            "rid": rid,
            "status": status,
            "ua": self.headers.get("User-Agent"),
            "referer": self.headers.get("Referer"),
            "origin": self.headers.get("Origin"),
            "authorization": bool(self.headers.get("Authorization")),
            "token": self.headers.get("X-Probe-Token") == "motiontv",
            "preflightHeaders": self.headers.get("Access-Control-Request-Headers"),
        }
        if path not in ("/seen",):
            with LOCK:
                SEEN.append(entry)
        sys.stdout.write("%s :%d %-7s %-3s %s%s  UA=%s  Origin=%s  Referer=%s\n" % (
            entry["t"], entry["port"], self.command, status, path, " rid=" + rid if rid else "",
            entry["ua"], entry["origin"], entry["referer"]))
        sys.stdout.flush()

    def send(self, status, body, ctype="text/plain; charset=utf-8", cors=False, extra=None):
        data = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        # A header no CORS-bound page may read: seeing it tells the app it is not filtered by CORS.
        self.send_header("X-Probe-Marker", "visible")
        if cors:
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Expose-Headers", "X-Probe-Marker")
        for name, value in (extra or {}).items():
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)
        self.note(status)

    def send_json(self, status, value, cors=False):
        self.send(status, json.dumps(value), "application/json", cors)

    # ---- methods ----

    def do_OPTIONS(self):
        path, _ = self.split()
        if path.startswith(("/m3u/open/", "/hello", "/seen", "/results", "/echo/open")):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            requested = self.headers.get("Access-Control-Request-Headers")
            if requested:
                self.send_header("Access-Control-Allow-Headers", requested)
            self.send_header("Content-Length", "0")
            self.end_headers()
            self.note(204)
        else:
            # As most IPTV servers do: an answer without any CORS header.
            self.send(200, "")

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        path, _ = self.split()
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else b""
        if path != "/results":
            self.send(404, "not found")
            return
        os.makedirs(OPTIONS["results"], exist_ok=True)
        text = body.decode("utf-8", "replace")
        name = datetime.datetime.now().strftime("%Y%m%d-%H%M%S") + "-" + model_of(text) + ".jsonl"
        target = os.path.join(OPTIONS["results"], name)
        with LOCK, open(target, "a", encoding="utf-8") as out:
            out.write(text if text.endswith("\n") else text + "\n")
        lines = len([l for l in text.splitlines() if l.strip()])
        sys.stdout.write("    saved %d records to %s\n" % (lines, target))
        self.send_json(200, {"saved": lines, "file": os.path.join("results", name)}, cors=True)

    def do_GET(self):
        path, query = self.split()
        try:
            self.route(path, query)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def route(self, path, query):
        if path == "/":
            return self.index()
        if path == "/hello":
            return self.send_json(200, {"lab": "motiontv-probe-lab", "port": self.own_port()}, cors=True)
        if path == "/seen":
            rid = (query.get("rid") or [""])[0]
            with LOCK:
                found = [e for e in SEEN if rid and e["rid"] == rid]
            return self.send_json(200, {"rid": rid, "requests": found}, cors=True)
        if path == "/m3u/open/playlist.m3u":
            return self.send(200, playlist(self.base(True)), "audio/x-mpegurl", cors=True)
        if path == "/m3u/none/playlist.m3u":
            return self.send(200, playlist(self.base(True)), "audio/x-mpegurl")
        if path == "/auth/basic/playlist.m3u":
            expected = "Basic " + base64.b64encode(b"probe:probe").decode()
            if self.headers.get("Authorization") != expected:
                return self.send(401, "authentication required", extra={"WWW-Authenticate": 'Basic realm="MotionTV probe lab"'})
            return self.send(200, playlist(self.base(True)), "audio/x-mpegurl")
        if path == "/auth/token/playlist.m3u":
            if self.headers.get("X-Probe-Token") != "motiontv":
                return self.send(403, "X-Probe-Token header required")
            return self.send(200, playlist(self.base(True)), "audio/x-mpegurl")
        if path == "/auth/ua/playlist.m3u":
            if "MotionTV" not in (self.headers.get("User-Agent") or ""):
                return self.send(403, "a MotionTV User-Agent is required")
            return self.send(200, playlist(self.base(True)), "audio/x-mpegurl")
        if path == "/auth/referer/playlist.m3u":
            if "motiontv.example" not in (self.headers.get("Referer") or ""):
                return self.send(403, "Referer http://motiontv.example/ required")
            return self.send(200, playlist(self.base(True)), "audio/x-mpegurl")
        if path.startswith("/redirect/"):
            return self.redirect(path, query)
        if path.startswith("/slow/"):
            ms = min(int(path.split("/")[2] or 0), 60000)
            time.sleep(ms / 1000.0)
            return self.send(200, "slow answer after %d ms" % ms)
        if path.startswith("/status/"):
            code = int(path.split("/")[2])
            return self.send(code, "status %d from the lab" % code)
        if path in ("/echo/open", "/echo/none"):
            return self.send_json(200, {k: v for k, v in self.headers.items()}, cors=path.endswith("open"))
        if path in ("/player_api.php", "/get.php"):
            return self.panel(path, query)
        if path.startswith("/live/"):
            return self.live(path)
        if path.startswith("/app/") and OPTIONS["app"]:
            return self.static(path[len("/app/"):])
        return self.send(404, "not found")

    # ---- pieces ----

    def redirect(self, path, query):
        code = int(path.split("/")[2])
        target = (query.get("to") or ["/m3u/none/playlist.m3u"])[0]
        if target.startswith("@second"):
            target = self.base(True) + target[len("@second"):]
        elif target.startswith("/"):
            target = self.base(self.own_port() != OPTIONS["first_port"]) + target
        rid = (query.get("rid") or [""])[0]
        if rid and target.startswith(self.base().rsplit(":", 1)[0]):
            target += ("&" if "?" in target else "?") + "rid=" + quote(rid)
        self.send(code, "moved", extra={"Location": target})

    def panel(self, path, query):
        user = (query.get("username") or [""])[0]
        password = (query.get("password") or [""])[0]
        known = USERS.get(user)
        if not known or known[0] != password:
            return self.send_json(200, {"user_info": {"auth": 0}})
        status = known[1]
        now = int(time.time())
        if path == "/get.php":
            base = self.base(True)
            lines = ["#EXTM3U"]
            for s in panel_streams():
                if s["is_adult"] == "1":
                    continue
                lines.append('#EXTINF:-1 tvg-id="%s" group-title="Lab",%s' % (s.get("epg_channel_id") or "", s["name"]))
                lines.append("%s/live/%s/%s/%s.ts" % (base, user, password, s["stream_id"]))
            return self.send(200, "\n".join(lines) + "\n", "audio/x-mpegurl")
        action = (query.get("action") or [""])[0]
        if action == "get_live_categories":
            return self.send_json(200, [{"category_id": "1", "category_name": "Reference", "parent_id": 0},
                                        {"category_id": 2, "category_name": "Lab", "parent_id": 0}])
        if action == "get_live_streams":
            return self.send_json(200, panel_streams())
        if action:
            return self.send_json(200, [])
        expires = now + 365 * 86400 if status != "Expired" else now - 30 * 86400
        return self.send_json(200, {
            "user_info": {"username": user, "password": password, "message": "MotionTV probe lab", "auth": 1,
                          "status": status, "exp_date": str(expires), "is_trial": "0", "active_cons": "0",
                          "created_at": str(now - 86400), "max_connections": "1", "allowed_output_formats": ["m3u8"]},
            "server_info": {"url": self.base(True).split("//")[1].split(":")[0], "port": str(OPTIONS["first_port"] + 1),
                            "server_protocol": "http", "timezone": "UTC", "timestamp_now": now},
        })

    def live(self, path):
        parts = path.strip("/").split("/")
        if len(parts) != 4 or USERS.get(parts[1], ("",))[0] != parts[2]:
            return self.send(403, "not this account")
        stream, _, ext = parts[3].partition(".")
        if stream in ("1", "2") and ext == "m3u8":
            return self.send(302, "moved", extra={"Location": REFERENCE_HLS})
        if stream in ("1", "2"):
            return self.send(404, "the lab has no MPEG-TS media yet (test plan phase 2)")
        return self.send(404, "channel gone")

    def static(self, rel):
        root = os.path.realpath(OPTIONS["app"])
        target = os.path.realpath(os.path.join(root, rel or "index.html"))
        if not target.startswith(root + os.sep) or not os.path.isfile(target):
            return self.send(404, "not found")
        types = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
                 ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png"}
        with open(target, "rb") as f:
            data = f.read()
        self.send(200, data, types.get(os.path.splitext(target)[1], "application/octet-stream"))

    def index(self):
        with LOCK:
            recent = list(SEEN)[-60:]
        rows = "".join(
            "<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>" % tuple(
                (str(x) if x is not None else "").replace("&", "&amp;").replace("<", "&lt;")
                for x in (e["t"], e["port"], e["method"], e["status"], e["path"] + (" rid=" + e["rid"] if e["rid"] else ""), e["ua"], e["origin"]))
            for e in reversed(recent))
        page = """<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="refresh" content="5">
<title>MotionTV probe lab</title><style>body{font:14px sans-serif;margin:24px}td,th{padding:3px 8px;border-bottom:1px solid #ddd;text-align:left}</style>
<h1>MotionTV probe lab</h1><p>Enter <b>%s</b> as the lab address in the app's Setup. Exported results go to <code>%s</code>.</p>
<h2>Latest requests</h2><table><tr><th>time</th><th>port</th><th>method</th><th>status</th><th>path</th><th>User-Agent</th><th>Origin</th></tr>%s</table>""" % (
            self.base(), OPTIONS["results"], rows)
        self.send(200, page, "text/html; charset=utf-8")


def lan_addresses():
    found = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("192.0.2.1", 9))  # no packet is sent: this only picks the outgoing interface
        found.append(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    return found or ["127.0.0.1"]


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--port", type=int, default=8765, help="first port; the second origin is port + 1")
    parser.add_argument("--bind", default="0.0.0.0")
    parser.add_argument("--results", default=OPTIONS["results"], help="where exported results are saved")
    parser.add_argument("--serve-app", default=None, help="also serve this folder at /app/ (to try the app in a desktop browser)")
    args = parser.parse_args()
    OPTIONS["results"] = args.results
    OPTIONS["app"] = args.serve_app
    OPTIONS["first_port"] = args.port
    servers = [ThreadingHTTPServer((args.bind, p), Lab) for p in (args.port, args.port + 1)]
    for s in servers:
        s.daemon_threads = True
        threading.Thread(target=s.serve_forever, daemon=True).start()
    for ip in lan_addresses():
        print("MotionTV probe lab: enter http://%s:%d as the lab address (second origin :%d)" % (ip, args.port, args.port + 1))
    print("Results are saved to %s. Ctrl+C stops.\n" % args.results)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
