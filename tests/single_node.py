"""One AMD64 Agent per Hub. Isolated SQLite, loopback transport, no live credentials."""

import argparse
import asyncio
import base64
from contextlib import ExitStack
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import ssl
import statistics
import subprocess
import tempfile

from bench import compare
from integration import root, stop

HOST = "127.0.0.1"
SITE = "https://localhost.test"


def tls_context(d):
    cert, key, ca = (d / x for x in ("cert.pem", "key.pem", "ca.pem"))
    subprocess.run(
        [
            "openssl",
            "req",
            "-newkey",
            "rsa:2048",
            "-x509",
            "-nodes",
            "-out",
            cert,
            "-keyout",
            key,
            "-days",
            "1",
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=DNS:localhost",
        ],
        check=True,
        stderr=subprocess.DEVNULL,
    )
    ca.write_bytes(
        Path("/etc/ssl/certs/ca-certificates.crt").read_bytes()
        + b"\n"
        + cert.read_bytes()
    )
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(cert, key)
    return ctx


async def relay(reader, writer, port):
    async def copy(src, dst):
        while chunk := await src.read(65536):
            dst.write(chunk)
            await dst.drain()

    try:
        rx, tx = await asyncio.open_connection(HOST, port)
        jobs = {
            asyncio.create_task(copy(reader, tx)),
            asyncio.create_task(copy(rx, writer)),
        }
        try:
            await asyncio.wait(jobs, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for job in jobs:
                job.cancel()
            await asyncio.gather(*jobs, return_exceptions=True)
            tx.close()
    finally:
        writer.close()


async def panel(port, cookie, pushes):
    reader, writer = await asyncio.open_connection(HOST, port)
    try:
        nonce = base64.b64encode(os.urandom(16)).decode()
        writer.write(
            (
                f"GET /api/ws HTTP/1.1\r\nHost: localhost.test\r\nOrigin: {SITE}\r\n"
                f"Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {nonce}\r\n"
                f"Sec-WebSocket-Version: 13\r\nCookie: {cookie}\r\n\r\n"
            ).encode()
        )
        assert (await reader.readuntil(b"\r\n\r\n")).startswith(b"HTTP/1.1 101 ")
        while True:
            op, n = await reader.readexactly(2)
            assert n < 128
            if n >= 126:
                n = int.from_bytes(
                    await reader.readexactly(2 if n == 126 else 8), "big"
                )
            assert n < 65536
            data = await reader.readexactly(n)
            if op == 137:
                mask = secrets.token_bytes(4)
                writer.write(
                    bytes([138, 128 + n])
                    + mask
                    + bytes(x ^ mask[i % 4] for i, x in enumerate(data))
                )
                await writer.drain()
            else:
                assert op == 129
                state = json.loads(data)
                assert state["admin"] and len(state["nodes"]) == 1
                pushes.append(state["nodes"][0]["metrics"]["uptime"])
    finally:
        writer.close()


def reads(proc):
    return int(
        dict(
            line.split(":")
            for line in Path(f"/proc/{proc.pid}/io").read_text().splitlines()
        )["syscr"]
    )


async def measure(d, binaries, mode, seconds, ca, guard):
    # Separate inodes avoid shared executable pages changing PSS between paired tests.
    def launch(label, args, **env):
        name = ("rootbeat-hub" if label == "hub" else "rootbeat-agent") + "-linux-amd64"
        src = binaries or (root / "hub/dist" if label == "hub" else root / "dist")
        path = d / label
        shutil.copyfile(src / name, path)
        path.chmod(0o700)
        log = guard.enter_context((d / (label + ".log")).open("w"))
        proc = subprocess.Popen(
            [path, *args], cwd=d, env=dict(os.environ, **env), stdout=log, stderr=log
        )
        guard.callback(stop, proc)
        return proc

    with socket.socket() as s:
        s.bind((HOST, 0))
        port = s.getsockname()[1]
    seed = secrets.token_hex(24)
    (d / "seed").write_text(seed)
    hub = launch(
        "hub",
        [
            "--listen",
            f"{HOST}:{port}",
            "--site",
            SITE,
            "--db",
            "test.db",
            "--init-password-file",
            "seed",
        ],
    )
    headers = {
        "Host": "localhost.test",
        "Origin": SITE,
        "Sec-Fetch-Site": "same-origin",
        "X-Forwarded-Proto": "https",
        "Content-Type": "application/json",
    }

    def api(path, body=None):
        con = http.client.HTTPConnection(HOST, port, timeout=5)
        try:
            con.request(
                "GET" if body is None else "POST",
                "/api/" + path,
                None if body is None else json.dumps(body),
                headers,
            )
            reply = con.getresponse()
            assert reply.status == 200, (path, reply.status)
            if reply.getheader("Set-Cookie"):
                headers["Cookie"] = reply.getheader("Set-Cookie").split(";")[0]
            return json.loads(reply.read())
        finally:
            con.close()

    for _ in range(150):
        assert hub.poll() is None, "Hub stopped during startup"
        if "listening on" in (d / "hub.log").read_text():
            break
        await asyncio.sleep(0.05)
    api("auth/login", {"password": seed})
    node = api("nodes", {"name": "one", "public": False})["id"]
    token = api(f"nodes/{node}/token")["token"]
    origin = f"http://{HOST}:{port}"
    if mode != "plain":
        proxy = await asyncio.start_server(
            lambda r, w: relay(r, w, port), HOST, 0, ssl=ca
        )
        guard.callback(proxy.close)
        origin = f"https://localhost:{proxy.sockets[0].getsockname()[1]}"
    agent = launch(
        "agent",
        [],
        ROOTBEAT_SERVER=origin,
        ROOTBEAT_TOKEN=token,
        ROOTBEAT_CA_FILE=str(d.parent / "ca.pem"),
        ROOTBEAT_INTERVAL="1",
        ROOTBEAT_IFACE="",
        ROOTBEAT_PROTOCOL="v1",
    )
    await asyncio.sleep(3.5)

    def check():
        nodes = api("nodes")["nodes"]
        assert len(nodes) == 1 and nodes[0]["online"] and nodes[0]["last_seen_ago"] <= 2
        n = nodes[0]
        assert n["interval"] == 1 and n["metrics"]["procs"] > 0
        assert n["metrics"]["disk_total"] > 0 and n["metrics"]["mem_total"] > 0
        assert 0 <= n["metrics"]["cpu"] <= 100 and len(n["metrics"]["load"]) == 3
        assert n["metrics"]["tcp"] > 0 and n["metrics"]["mem_used"] > 0
        return n["last_seen"], n["metrics"]["uptime"]

    first = check()
    pushes = []
    viewer = None
    if mode == "panel":
        viewer = asyncio.create_task(panel(port, headers["Cookie"], pushes))
        guard.callback(viewer.cancel)
        await asyncio.sleep(0.5)
    procs = {"agent": agent, "hub": hub}
    start_reads = {k: reads(p) for k, p in procs.items()}
    stats = await asyncio.to_thread(
        compare, {k: p.pid for k, p in procs.items()}, seconds
    )
    for k, p in procs.items():
        stats[k]["reads_s"] = round((reads(p) - start_reads[k]) / stats["seconds"], 2)
    if viewer:
        if viewer.done():
            viewer.result()
        assert len(pushes) >= seconds // 3 and pushes[-1] - pushes[0] >= seconds - 4
        stats["pushes"] = len(pushes)
    assert all(b - a >= seconds - 1 for a, b in zip(first, check()))
    assert (d / "agent.log").read_text().count("rootbeat-agent: connected") == 1
    log = (d / "hub.log").read_text()
    assert "SQLite" not in log and "flush failed" not in log
    assert stats["hub"]["cpu_sched_pct"] > 0 and stats["agent"]["cpu_sched_pct"] > 0
    return stats


def check_improvement(results):
    """Require both a lower median and a majority of paired wins."""
    before, after = results["baseline"], results["current"]
    for service in ("agent", "hub"):
        for field in ("cpu_sched_pct", "rss"):
            a = [r[service][field] for r in before]
            b = [r[service][field] for r in after]
            wins = sum(y < x for x, y in zip(a, b, strict=True))
            if statistics.median(b) >= statistics.median(a) or wins <= len(a) / 2:
                raise AssertionError(
                    (service, field, "no consistent improvement", a, b)
                )


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        ca = tls_context(base) if set(args.modes) != {"plain"} else None
        for mode in args.modes:
            results = {}
            for run in range(args.runs):
                choices = {"current": None}
                if args.baseline:
                    choices["baseline"] = args.baseline.resolve()
                order = list(choices)
                if run % 2 == 0:
                    order.reverse()
                with ExitStack() as guard:
                    tasks = []
                    for label in order:
                        d = base / f"{mode}-{run}-{label}"
                        d.mkdir()
                        tasks.append(
                            measure(d, choices[label], mode, args.seconds, ca, guard)
                        )
                    pair = await asyncio.gather(*tasks)
                    for k, item in zip(order, pair):
                        results.setdefault(k, []).append(item)
                        print(
                            json.dumps(dict(mode=mode, run=run + 1, build=k, **item)),
                            flush=True,
                        )
            for k, rows in results.items():
                for name in ("agent", "hub"):
                    medians = {
                        key: statistics.median(r[name][key] for r in rows)
                        for key in (
                            "cpu_sched_pct",
                            "rss",
                            "pss",
                            "anonymous",
                            "reads_s",
                        )
                    }
                    print(mode, k, name, "median", medians, flush=True)
            if args.check:
                check_improvement(results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds", type=int, default=60)
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument(
        "--check",
        action="store_true",
        help="require lower CPU and RSS medians and a majority of paired wins",
    )
    parser.add_argument(
        "--baseline", type=Path, help="directory containing both previous binaries"
    )
    parser.add_argument(
        "--modes",
        nargs="+",
        choices=["plain", "tls", "panel"],
        default=["plain", "tls", "panel"],
    )
    args = parser.parse_args()
    if args.check and (not args.baseline or args.runs < 3):
        parser.error("--check requires --baseline and at least three paired runs")
    assert args.seconds >= 6 and args.runs > 0
    asyncio.run(main(args))
