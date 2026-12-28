"""A local TLS stub tests certificate rejection, upgrade validation, masking and reconnect."""

import base64
import hashlib
import json
import os
import socket
import ssl
import struct
import subprocess
import tempfile
from pathlib import Path
from integration import dist, qemu, stop
from bench import snapshot


def read_n(sock, n):
    buf = b""
    while len(buf) < n:
        b = sock.recv(n - len(buf))
        if not b:
            raise EOFError
        buf += b
    return buf


def frame(sock):
    a, b = read_n(sock, 2)
    assert a & 128 and b & 128
    n = b & 127
    if n == 126:
        n = int.from_bytes(read_n(sock, 2), "big")
    elif n == 127:
        n = int.from_bytes(read_n(sock, 8), "big")
    assert n <= 65536
    mask = read_n(sock, 4)
    return a & 15, bytes(b ^ mask[i % 4] for i, b in enumerate(read_n(sock, n)))


def send(sock, op, data):
    n = len(data)
    sock.sendall(
        bytes([op]) + (bytes([n]) if n < 126 else b"\x7e" + struct.pack(">H", n)) + data
    )


def test(arch, ctx, cert):
    cmd = ([qemu] if arch == "arm64" else []) + [dist / ("rootbeat-agent-linux-" + arch)]
    assert (
        subprocess.run(
            cmd + ["--server", "http://192.0.2.23", "--token", "unit-demo"],
            stderr=subprocess.DEVNULL,
        ).returncode
        == 2
    )
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen(3)
        listener.settimeout(8)
        origin = "https://localhost:" + str(listener.getsockname()[1])

        def client(trust):
            env = dict(os.environ, ROOTBEAT_SERVER=origin, ROOTBEAT_TOKEN="unit-demo")
            if trust:
                env["ROOTBEAT_CA_FILE"] = str(cert)
            return subprocess.Popen(cmd, env=env)

        p = client(False)
        try:
            with listener.accept()[0] as c:
                c.settimeout(5)
                try:
                    ctx.wrap_socket(c, server_side=True)
                    raise AssertionError("untrusted TLS certificate accepted")
                except (ssl.SSLError, ConnectionError):
                    pass
        finally:
            stop(p)
        p = client(True)
        try:
            for attempt in range(3):
                with ctx.wrap_socket(listener.accept()[0], server_side=True) as c:
                    c.settimeout(6)
                    req = b""
                    while b"\r\n\r\n" not in req:
                        req += read_n(c, 1)
                    assert (
                        req.startswith(b"GET /api/v1/agent/stream HTTP/1.1")
                        and b"Authorization: Bearer unit-demo\r\n" in req
                    )
                    key = req.split(b"Sec-WebSocket-Key: ")[1].split(b"\r")[0]
                    accept = base64.b64encode(
                        hashlib.sha1(
                            key + b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
                        ).digest()
                    )
                    if not attempt:
                        accept = b"bad"
                    c.sendall(
                        b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "
                        + accept
                        + b"\r\n\r\n"
                    )
                    if not attempt:
                        try:
                            assert not c.recv(1)
                        except ConnectionError:
                            pass
                        continue
                    assert json.loads(frame(c)[1])["type"] == "identify"
                    if attempt == 1:
                        c.sendall(b"\x81\x7f" + struct.pack(">Q", 65537))
                        try:
                            assert not c.recv(1)
                        except ConnectionError:
                            pass
                        continue
                    send(c, 1, b'{"type":"pro')
                    send(c, 137, b"probe")
                    send(c, 128, b'bes","data":[]}')
                    assert frame(c) == (10, b"probe")
                    a = json.loads(frame(c)[1])
                    b = json.loads(frame(c)[1])
                    assert a["type"] == b["type"] == "sample"
                    assert a["seq"] == 1 and b["seq"] == 2
                    assert len(a["data"]) == len(b["data"]) == 13
                    assert a["base"][2] > 0 and a["base"][0] and "base" not in b
                    print(
                        "PASS",
                        arch,
                        "TLS rejection, upgrade, frame cap, reconnect, fragment, pong, report",
                    )
                    if arch == "amd64":
                        print("single trusted test CA", snapshot(p.pid))
        finally:
            stop(p)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        cert = Path(tmp) / "cert.pem"
        key = Path(tmp) / "key.pem"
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
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(cert, key)
        for arch in ("amd64", "arm64"):
            test(arch, ctx, cert)
