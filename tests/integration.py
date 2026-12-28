"""Exercise both wire formats using the local Hub and Agent. No stored tokens or production writes."""

import contextlib
import http.client
import json
import os
import secrets
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from bench import compare

root = Path(__file__).resolve().parents[1]
dist = root / "dist"
qemu = (
    os.getenv("QEMU_AARCH64")
    or shutil.which("qemu-aarch64-static")
    or shutil.which("qemu-aarch64")
    or (
        Path(os.getenv("ROOTBEAT_BUILD", str(Path.home() / ".cache/rootbeat/0.1.29")))
        / "qemu/usr/bin/qemu-aarch64-static"
    )
)


def stop(proc):
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=4)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def test(seconds, probes):
    hubfile = root / "hub/dist/rootbeat-hub-linux-amd64"
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    site = f"127.0.0.1:{port}"
    with tempfile.TemporaryDirectory() as d, contextlib.ExitStack() as stack:
        logs = stack.enter_context(open(Path(d) / "hub.log", "w+"))
        argv = [hubfile, "--listen", site, "--db", str(Path(d) / "rootbeat.db")]
        password = secrets.token_hex(24)
        (Path(d) / "seed").write_text(password)
        argv += ["--site", "https://localhost.test", "--init-password-file", "seed"]
        hub = subprocess.Popen(argv, cwd=d, stdout=logs, stderr=logs)
        stack.callback(stop, hub)
        for _ in range(100):
            if "listening on" in (Path(d) / "hub.log").read_text():
                break
            assert hub.poll() is None, "Hub failed"
            time.sleep(0.1)
        else:
            raise RuntimeError("Hub startup timed out")
        headers = {
            "Host": "localhost.test",
            "Origin": "https://localhost.test",
            "X-Forwarded-Proto": "https",
            "Content-Type": "application/json",
            "Sec-Fetch-Site": "same-origin",
        }

        def call(path, body=None):
            con = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            con.request(
                "GET" if body is None else "POST",
                "/api/" + path,
                None if body is None else json.dumps(body),
                headers,
            )
            res = con.getresponse()
            data = res.read()
            if res.status != 200:
                raise RuntimeError((path, res.status, data[:140]))
            if res.getheader("Set-Cookie"):
                headers["Cookie"] = res.getheader("Set-Cookie").split(";")[0]
            con.close()
            return json.loads(data)

        time.sleep(0.25)
        call("auth/login", {"password": password})
        ids = {}
        agents = {}

        def start(name, cmd):
            nid = call("nodes", {"name": name, "public": False})["id"]
            token = call(f"nodes/{nid}/token")["token"]
            ids[name] = nid
            env = dict(
                os.environ,
                ROOTBEAT_SERVER="http://" + site,
                ROOTBEAT_TOKEN=token,
                ROOTBEAT_PROTOCOL="v1",
                ROOTBEAT_INTERVAL="1",
            )
            proc = subprocess.Popen(cmd, cwd=d, env=env, stdout=subprocess.DEVNULL)
            stack.callback(stop, proc)
            agents[name] = proc

        start("legacy", [dist / "rootbeat-agent-linux-amd64", "--protocol", "legacy"])
        start("v1", [dist / "rootbeat-agent-linux-amd64"])
        if probes:
            start("arm", [qemu, dist / "rootbeat-agent-linux-arm64"])
        time.sleep(5)

        def check():
            nodes = call("nodes")["nodes"]
            for n in nodes:
                label = n["name"]
                metrics = n.get("metrics") or {}
                print(
                    label,
                    n.get("agent_version"),
                    n.get("arch"),
                    n.get("online"),
                    {
                        k: metrics.get(k)
                        for k in (
                            "mem_total",
                            "cpu",
                            "disk_total",
                            "procs",
                            "uptime",
                            "tcp",
                        )
                    },
                    "PID status",
                    agents[label].poll(),
                    flush=True,
                )
                assert (
                    n["online"]
                    and not n["public"]
                    and metrics["mem_total"] > 0
                    and metrics["disk_total"] > 0
                )
                assert (
                    len(metrics["load"]) == 3
                    and 0 <= metrics["cpu"] <= 100
                    and metrics["procs"] > 0
                )
                assert (n["arch"] == "aarch64") == (label == "arm")
                assert 0 <= n["last_seen_ago"] <= 4
            assert len(nodes) == len(agents)
            return nodes

        first = check()
        if probes:
            call(
                "ping-tasks",
                {
                    "name": "test-local",
                    "target": site,
                    "interval": 5,
                    "nodes": list(ids.values()),
                },
            )
        if seconds:
            print(
                json.dumps(
                    compare(
                        {k: p.pid for k, p in agents.items() if k != "arm"}, seconds
                    )
                ),
                flush=True,
            )
        else:
            time.sleep(8)
        last = check()
        assert min(n["last_seen"] for n in last) > max(n["last_seen"] for n in first)
        for p in agents.values():
            stop(p)
        time.sleep(1)
        if probes:
            con = sqlite3.connect(Path(d) / "rootbeat.db")
            print(
                "ping fields",
                [r[1] for r in con.execute("pragma table_info(ping_record)")],
            )
            rows = con.execute(
                "select node_id,count(*) from ping_record group by node_id"
            ).fetchall()
            print("persisted TCP results", rows, flush=True)
            assert len(rows) == len(ids)
            assert (
                con.execute(
                    "select count(*) from ping_record where latency<0"
                ).fetchone()[0]
                == 0
            )
        msg = (Path(d) / "hub.log").read_text()
        assert "reports without" not in msg
        print("PASS both protocols", flush=True)


if __name__ == "__main__":
    test(
        int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 0,
        "--probes" in sys.argv,
    )
