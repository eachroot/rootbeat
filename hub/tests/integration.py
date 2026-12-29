"""Exercise the RootBeat Hub with real clients, isolated credentials and no remote hosts."""

import base64
import contextlib
import http.client
import json
import os
import re
import secrets
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from wire import check_protocol

root = Path(__file__).resolve().parents[2]
version = (root / "VERSION").read_text().strip()
sys.path.insert(0, str(root / "tests"))
from integration import qemu, stop  # noqa: E402
from bench import snapshot  # noqa: E402

site = "https://localhost.test"


def frame(sock):
    def read(n):
        data = b""
        while len(data) < n:
            b = sock.recv(n - len(data))
            if not b:
                raise EOFError
            data += b
        return data

    a, b = read(2)
    assert a == 129 and b < 128
    n = b if b < 126 else int.from_bytes(read(2 if b == 126 else 8), "big")
    return json.loads(read(n))


def check_transport(port, webroot, call):
    """Exercise the loopback HTTP listener with separate writes and a slow reader."""
    body = json.dumps({"text": "x" * 16000}).encode()
    for chunked in (False, True):
        with socket.create_connection(("127.0.0.1", port), timeout=8) as s:
            size = (
                "Transfer-Encoding: chunked"
                if chunked
                else f"Content-Length: {len(body)}"
            )
            s.sendall(
                (
                    f"POST /api/auth/logout HTTP/1.1\r\nHost: localhost\r\nOrigin: {site}\r\n"
                    f"Content-Type: application/json\r\n{size}\r\n\r\n"
                ).encode()
            )
            for part in (body[:2800], body[2800:]):
                time.sleep(0.03)
                s.sendall(
                    f"{len(part):x}\r\n".encode() + part + b"\r\n" if chunked else part
                )
            if chunked:
                s.sendall(b"0\r\n\r\n")
            reply = http.client.HTTPResponse(s)
            reply.begin()
            assert reply.status == 200 and json.loads(reply.read())["ok"]
    path = f"/rootbeat/v{version}/rootbeat-agent-linux-amd64"
    binary = (webroot / path[1:]).read_bytes()
    for method in ("HEAD", "GET"):
        with socket.create_connection(("127.0.0.1", port), timeout=8) as s:
            s.sendall(f"{method} {path} HTTP/1.1\r\nHost: localhost\r\n\r\n".encode())
            reply = http.client.HTTPResponse(s, method=method)
            reply.begin()
            assert reply.status == 200 and int(
                reply.getheader("Content-Length")
            ) == len(binary)
            assert call("/healthz")["ok"]
            if method == "GET":
                chunk = reply.read(1024)
                assert call("/healthz")["ok"]
                assert chunk + reply.read() == binary
            else:
                assert not s.recv(1)
    print("PASS split bodies, chunked requests, HEAD and concurrent download")


def run(arch, soak=False):
    with tempfile.TemporaryDirectory() as tmp, contextlib.ExitStack() as guard:
        d = Path(tmp)
        key = secrets.token_hex(18)
        (d / "seed").write_text(key)
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        listen = f"127.0.0.1:{port}"
        cmd = ([qemu] if arch == "arm64" else []) + [
            root / "hub/dist" / ("rootbeat-hub-linux-" + arch),
            "--site",
            site,
            "--listen",
            listen,
            "--db",
            "local.db",
            "--init-password-file",
            "seed",
            "--www",
            root / ".build/hub/web",
        ]
        cookie = ""

        def call(
            path, method="GET", body=None, code=200, admin=True, headers=None, raw=False
        ):
            nonlocal cookie
            hdr = {
                "Origin": site,
                "Sec-Fetch-Site": "same-origin",
                "Content-Type": "application/json",
            }
            if admin and cookie:
                hdr["Cookie"] = cookie
            if headers:
                hdr.update(headers)
            c = http.client.HTTPConnection("127.0.0.1", port, timeout=12)
            c.request(
                method,
                path,
                json.dumps(body) if body is not None and not raw else body,
                hdr,
            )
            r = c.getresponse()
            data = r.read()
            c.close()
            if code == 200 and (
                "/rootbeat-agent-linux-" in path or path == "/api/db/backup"
            ):
                assert r.getheader("Content-Type") == "application/octet-stream"
            assert r.status == code, (
                method,
                path,
                r.status,
                len(data),
                data[:110] if r.status >= 400 else "",
            )
            if r.getheader("Set-Cookie"):
                assert "Secure" in r.getheader(
                    "Set-Cookie"
                ) and "HttpOnly" in r.getheader("Set-Cookie")
                cookie = r.getheader("Set-Cookie").split(";")[0]
            return data if raw or code >= 400 or not data else json.loads(data)

        def start():
            p = subprocess.Popen(cmd, cwd=d)
            guard.callback(stop, p)
            for _ in range(160):
                assert p.poll() is None
                try:
                    if call("/healthz")["ok"]:
                        return p
                except OSError:
                    time.sleep(0.1)
            raise RuntimeError("startup timeout")

        def client(name, exe, protocol="v1"):
            nid = call(
                "/api/nodes",
                "POST",
                {"name": name, "public": False, "remark": "secret-only"},
            )["id"]
            token = call(f"/api/nodes/{nid}/token")["token"]
            p = subprocess.Popen(
                [exe],
                env=dict(
                    os.environ,
                    ROOTBEAT_PROTOCOL=protocol,
                    ROOTBEAT_SERVER="http://" + listen,
                    ROOTBEAT_TOKEN=token,
                ),
                cwd=d,
                stderr=subprocess.DEVNULL,
            )
            guard.callback(stop, p)
            return nid, token, p

        def nodes(admin=True):
            return call("/api/nodes", admin=admin)["nodes"]

        def wait_for_metrics():
            for _ in range(65):
                time.sleep(0.25)
                state = nodes()
                if len(state) == 2 and all(
                    n["online"] and n["metrics"] and n.get("interval") == 1
                    for n in state
                ):
                    for n in state:
                        m = n["metrics"]
                        assert (
                            m["mem_total"] > 0
                            and m["disk_total"] > 0
                            and len(m["load"]) == 3
                            and m["uptime"] > 0
                            and n["last_seen_ago"] <= 4
                        )
                        assert "token" not in n and "boot_id" not in m
                    print(
                        "PASS",
                        arch,
                        "v1 and legacy online",
                        [(n["agent_version"], n["interval"]) for n in state],
                    )
                    return
            raise AssertionError(
                [
                    (n["agent_version"], n["online"], n["interval"], bool(n["metrics"]))
                    for n in nodes()
                ]
            )

        hub = start()
        webroot = root / ".build/hub/web"
        check_transport(port, webroot, call)
        for url, file in [
            ("/", "index.html"),
            ("/admin/nodes", "admin/index.html"),
            ("/install.sh", "rootbeat/install.sh"),
            ("/rootbeat/install.sh", "rootbeat/install.sh"),
        ]:
            assert call(url, raw=True) == (webroot / file).read_bytes(), url
        for f in list((webroot / "admin/rootbeat/assets").glob("*.js")) + list(
            (webroot / f"rootbeat/v{version}").glob("rootbeat-agent-linux-*")
        ):
            url = "/" + str(f.relative_to(webroot))
            assert call(url, raw=True) == f.read_bytes(), url
        call("/assets/../local.db", code=404)
        print("PASS standalone admin, public frontend and agent downloads")
        assert not call("/api/me")["authed"]
        call("/api/settings", code=401)
        call(
            "/api/auth/login",
            "POST",
            {"password": key},
            code=403,
            headers={"Origin": "https://example.invalid"},
        )
        call("/api/auth/login", "POST", {"password": "wrong"}, code=401)
        assert call("/api/auth/login", "POST", {"password": key})["ok"]
        assert call("/api/me")["authed"]
        assert call("/api/sessions")[0]["current"]
        assert call("/api/events") == []
        info = call("/api/version")
        assert info["implementation"] == "Rattle" and info["protocol"] == "rootbeat/1"
        assert info["hub"] == info["hub_latest"] == version
        assert info["agent_latest"] == f"rootbeat-agent/{version}"
        check_protocol(call, port)
        def check_theme(key):
            themes = call("/api/themes")["themes"]
            assert [t["short"] for t in themes] == ["default", "emerald", "quartz"]
            assert [t["short"] for t in themes if t["selected"]] == [key]
            assert call("/api/settings")["theme"] == key
            page = webroot if key == "default" else webroot / key
            index = (page / "index.html").read_bytes()
            for path in ["/", "/node/1"]:
                assert call(path, raw=True) == index, (key, path)
            assert call("/admin/nodes", raw=True) == (webroot / "admin/index.html").read_bytes()
            assert call("/rootbeat/install.sh", raw=True) == (webroot / "rootbeat/install.sh").read_bytes()
            assets = re.findall(r'(?:src|href)="(/assets/[^"]+)"', index.decode())
            assert any(path.endswith(".js") for path in assets), key
            assert any(path.endswith(".css") for path in assets), key
            if key == "quartz":
                details = list((page / "assets").glob("NodeDetail-*.js"))
                assert details
                assets.extend("/assets/" + p.name for p in details)
            for path in ["/favicon.svg", "/favicon.ico", "/apple-touch-icon.png", *assets]:
                assert call(path, raw=True) == (page / path[1:]).read_bytes(), (key, path)

        check_theme("default")
        call("/api/settings", "PUT", {"theme": "../data"}, code=400)
        configs = {"emerald": {"earthViewMode": "cards"}, "quartz": {"show_summary": False}}
        for key, config in configs.items():
            path = f"/api/themes/{key}/config"
            call("/api/settings", "PUT", {"theme": key}, code=401, admin=False)
            call("/api/settings", "PUT", {"theme": key})
            check_theme(key)
            assert call(path, admin=False) == {}
            call(path, "PUT", config, admin=False, code=401)
            call(path, "PUT", config)
            assert call(path, admin=False) == config
        call("/api/settings", "PUT", {"theme": "default"})
        check_theme("default")
        for key, config in configs.items():
            assert call(f"/api/themes/{key}/config", admin=False) == config
        assert call("/api/themes/default/config", admin=False) == {}
        print("PASS Default, Emerald and Quartz assets, settings and isolation")
        assert call("/api/settings")["retention_days"] == "30"
        print("PASS", arch, "auth, sessions, origin, settings, theme")
        r, t, p = client("rattle", root / "dist/rootbeat-agent-linux-amd64")
        a, other, old = client("legacy", root / "dist/rootbeat-agent-linux-amd64", "legacy")
        assert nodes(False) == []
        call(f"/api/nodes/{r}/metrics", code=401, admin=False)
        call(f"/api/nodes/{r}/token", code=401, admin=False)
        assert (
            call(
                "/api/v1/agent/enroll",
                "POST",
                b"",
                admin=False,
                headers={"X-Node-Token": t},
                raw=True,
            ).decode()
            == t
        )
        call("/api/agent/register", "POST", b"", admin=False, code=403, raw=True)
        wait_for_metrics()
        call(
            f"/api/nodes/{r}", "PUT", {"public": True, "group": "servers", "price": 2.0}
        )
        public = nodes(False)
        assert len(public) == 1 and public[0]["name"] == "rattle"
        assert set(public[0]).isdisjoint(
            {
                "addresses",
                "ip",
                "hostname",
                "remark",
                "ipv4",
                "ipv6",
                "token",
                "notify",
                "interval",
            }
        )
        assert "iface" not in public[0]["metrics"]
        assert "secret-only" not in json.dumps(public)
        call("/api/nodes/batch", "PUT", {"ids": [r, a], "patch": {"group": "test"}})
        call("/api/nodes/order", "PUT", {"ids": [a, r]})
        assert nodes()[0]["id"] == a and nodes()[1]["group"] == "test"
        call("/api/nodes/order", "PUT", {"ids": [r, r]}, code=400)
        call(f"/api/nodes/{r}", "PUT", {"traffic_base": 5}, code=400)
        call(f"/api/nodes/{r}/traffic", "PUT", {"total_rx": 999})
        assert nodes()[1]["total_rx"] >= 999
        print("PASS privacy, editing, transaction rollback and sorting")
        task = call(
            "/api/ping-tasks",
            "POST",
            {"target": listen, "nodes": [r, a], "interval": 5, "name": "local"},
        )["id"]
        assert call("/api/ping-tasks")["tasks"][0]["id"] == task

        def browser(admin):
            sk = socket.create_connection(("127.0.0.1", port), timeout=6)
            guard.callback(sk.close)
            nonce = base64.b64encode(os.urandom(16)).decode()
            auth = f"Cookie: {cookie}\r\n" if admin else ""
            sk.sendall(
                f"GET /api/ws HTTP/1.1\r\nHost: {listen}\r\nOrigin: {site}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {nonce}\r\nSec-WebSocket-Version: 13\r\n{auth}\r\n".encode()
            )
            head = b""
            while b"\r\n\r\n" not in head:
                chunk = sk.recv(1)
                assert chunk
                head += chunk
            assert b"101 " in head
            return sk

        def check_public(snapshot):
            assert not snapshot["admin"] and [n["id"] for n in snapshot["nodes"]] == [r]
            public = snapshot["nodes"][0]
            assert "hostname" not in public and "addresses" not in public
            assert "iface" not in public["metrics"] and "secret-only" not in json.dumps(
                public
            )

        with browser(True) as sk, browser(False) as guest:
            first = frame(sk)
            assert first["admin"] and len(first["nodes"]) == 2
            check_public(frame(guest))
            for _ in range(2):
                update = frame(sk)
                assert update["admin"] and len(update["nodes"]) == 2
                assert "iface" in update["nodes"][0]["metrics"]
                check_public(frame(guest))
            assert (
                update["nodes"][0]["metrics"]["uptime"]
                > first["nodes"][0]["metrics"]["uptime"]
            )
        # Allow the Hub to see both disconnects and release the push statement.
        assert call("/api/me")["authed"]
        with browser(False) as guest:
            check_public(frame(guest))
        print("PASS WebSocket push, concurrent visibility and resubscribe")
        if soak:
            print("Sampling native Hub for 65s")
            before = snapshot(hub.pid)
            time.sleep(65)
            after = snapshot(hub.pid)
            print(
                "Native stats",
                before["rss"],
                after["rss"],
                "KiB, CPU",
                round((after["cpu_ns"] - before["cpu_ns"]) / 650000000, 4),
                "%",
            )
        for node in (r, a):
            hist = call(f"/api/nodes/{node}/metrics?hours=1&points=60")
            assert (
                hist["ping"]
                and hist["probes"][str(task)] == "local"
                and hist["ping"][0]["latency"] >= 0
            )
            if soak:
                assert hist["metrics"] and hist["metrics"][0]["minutes"] >= 1
        print("PASS real TCP latency history", "and minute history" if soak else "")
        # Known samples in a local database exercise long-window folding without a week-long wait.
        old = (int(time.time()) // 3600 - 192) * 3600
        with sqlite3.connect(d / "local.db") as c:
            for i, value in enumerate((2, 8)):
                c.execute(
                    "INSERT INTO metric VALUES(?,?,?,40,0,20,5,9,3,4,5,10,11,?)",
                    (r, old + i * 60, value, value + 1),
                )
            for i, value in enumerate((-1, 6, 11)):
                c.execute(
                    "INSERT INTO ping_record VALUES(?,?,?,?)",
                    (r, task, old + i * 60, value),
                )
        call("/api/db/vacuum", "POST", {})
        counts = call("/api/db")["rows"]
        assert counts["metric_hour"] == 1 and counts["ping_hour"] == 1
        long = call(f"/api/nodes/{r}/metrics?hours=240&points=240")
        hour = long["metrics"][0]
        assert (
            hour["ts"] == old
            and hour["cpu"] == 5
            and hour["cpu_max"] == 9
            and hour["minutes"] == 2
        )
        probe = long["ping"][0]
        assert (
            probe["ts"] == old
            and probe["latency"] == 8
            and probe["band"] == [6, 11]
            and probe["loss"] == 34
        )
        print("PASS hourly retention, means, peaks, latency median and loss")
        call(f"/api/nodes/{a}/ping-tasks", "PUT", {"tasks": [], "base": [task]})
        assert call("/api/ping-tasks")["tasks"][0]["nodes"] == [r]
        call(f"/api/ping-tasks/{task}", "DELETE")
        assert not call("/api/ping-tasks")["tasks"]
        k = call("/api/register-window", "POST")["register_key"]
        registration = {"Authorization": "Bearer " + k}
        batch = call(
            "/api/v1/agent/enroll",
            "POST",
            b"machine",
            admin=False,
            headers=registration,
            raw=True,
        )
        assert len(batch) == 64
        call("/api/register-window", "DELETE")
        assert (
            call(
                "/api/v1/agent/enroll",
                "POST",
                b"",
                admin=False,
                headers={"X-Node-Token": batch.decode()},
                raw=True,
            )
            == batch
        )
        assert len(nodes()) == 3 and len(nodes(False)) == 1
        call(
            "/api/nodes/"
            + str(next(n["id"] for n in nodes() if n["name"] == "machine")),
            "DELETE",
        )
        assert len(nodes()) == 2
        assert call("/api/db")["rows"]["node"] == 2
        data = call("/api/db/backup", raw=True)
        assert data.startswith(b"SQLite format 3")
        (d / "backup.db").write_bytes(data)
        with sqlite3.connect(d / "backup.db") as c:
            assert c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
            assert c.execute("select count(*) from node").fetchone()[0] == 2
        print("PASS probe reassignment, enrollment, deletion and SQLite backup")
        call(
            "/api/settings",
            "PUT",
            {
                "retention_days": "10",
                "theme": "quartz",
                "public_page": "off",
                "site_name": "example",
                "timezone": "UTC",
            },
        )
        call("/api/nodes", admin=False, code=401)
        call("/api/themes/emerald/config", admin=False, code=401)
        call("/api/themes/quartz/config", admin=False, code=401)
        stop(hub)
        with sqlite3.connect(d / "local.db") as c:
            assert (
                c.execute(
                    "SELECT count(*) FROM (SELECT node_id FROM metric UNION SELECT id FROM hub_pending)"
                ).fetchone()[0]
                == 2
            )
            cut = int(time.time()) // 60 * 60 - 600
            c.execute(
                "INSERT INTO metric VALUES(?,?,12,4,0,20,5,9,3,4,5,10,11,12)", (r, cut)
            )
            c.execute(
                "INSERT INTO hub_pending VALUES(?,?,18,4,0,20,5,9,3,4,5)", (r, cut + 31)
            )
        (d / "seed").unlink()
        hub = start()
        assert call("/api/me")["authed"] and call("/api/me")["history_days"] == 10
        check_theme("quartz")
        assert call("/api/themes/quartz/config") == {"show_summary": False}
        call("/api/themes/quartz/config", admin=False, code=401)
        call("/api/settings", "PUT", {"theme": "default"})
        print("PASS Quartz selection and private configuration survive restart")
        with sqlite3.connect(d / "local.db") as c:
            rows = c.execute(
                "SELECT ts,cpu FROM metric WHERE node_id=? AND ts BETWEEN ? AND ? ORDER BY ts",
                (r, cut, cut + 60),
            ).fetchall()
            assert rows == [(cut, 12), (cut + 60, 18)]
        print("PASS minute boundary and recovery of incomplete samples")
        wait_for_metrics()
        token2 = call(f"/api/nodes/{r}/token", "POST")["token"]
        assert token2 != t
        call(
            "/api/v1/agent/enroll",
            "POST",
            b"",
            admin=False,
            headers={"X-Node-Token": t},
            code=403,
            raw=True,
        )
        time.sleep(0.5)
        assert not next(n for n in nodes() if n["id"] == r)["online"]
        call("/api/auth/logout", "POST", {})
        assert not call("/api/me")["authed"]
        print("PASS", arch, "restart, client reconnect, credential rotation and logout")


if __name__ == "__main__":
    run(sys.argv[1], "--soak" in sys.argv)
