"""Measure actual UTF-8 sample lengths for the same binary, outside transport framing."""

import base64
from contextlib import ExitStack
import hashlib
import json
import socket
import statistics
import subprocess

from integration import dist, stop
from ws import frame, read_n, send


def open_agent(stack, listener, protocol):
    origin = "http://127.0.0.1:" + str(listener.getsockname()[1])
    p = subprocess.Popen(
        [
            dist / "rootbeat-agent-linux-amd64",
            "--protocol",
            protocol,
            "--server",
            origin,
            "--token",
            "unit-demo",
            "--interval",
            "1",
        ]
    )
    stack.callback(stop, p)
    sock = stack.enter_context(listener.accept()[0])
    sock.settimeout(5)
    request = b""
    while not request.endswith(b"\r\n\r\n"):
        request += read_n(sock, 1)
        assert len(request) < 16384
    key = request.split(b"Sec-WebSocket-Key: ")[1].split(b"\r")[0]
    accept = base64.b64encode(
        hashlib.sha1(key + b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest()
    )
    sock.sendall(
        b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "
        + accept
        + b"\r\n\r\n"
    )
    if protocol == "legacy":
        send(
            sock,
            129,
            b'{"method":"capabilities","params":{"sticky":["boot_id","iface","mem_total","swap_total","disk_total"]}}',
        )
        send(sock, 129, b'{"method":"ping.tasks","params":[]}')
        assert json.loads(frame(sock)[1])["method"] == "hello"
    else:
        send(sock, 129, b'{"type":"probes","data":[]}')
        assert json.loads(frame(sock)[1])["type"] == "identify"
    return sock


def measure():
    sizes = {"legacy": [], "v1": []}
    with ExitStack() as stack, socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.settimeout(6)
        listener.listen(2)
        clients = {k: open_agent(stack, listener, k) for k in sizes}
        for seq in range(1, 13):
            for protocol, sock in clients.items():
                op, payload = frame(sock)
                assert op == 1
                msg = json.loads(payload)
                if protocol == "legacy":
                    assert msg["method"] == "report"
                    assert ("boot_id" in msg["params"]) == (seq == 1)
                else:
                    assert msg["type"] == "sample" and msg["seq"] == seq
                    assert ("base" in msg) == (seq == 1)
                sizes[protocol].append(len(payload))
    for name, values in sizes.items():
        print(
            name,
            "first",
            values[0],
            "median of next 11",
            statistics.median(values[1:]),
            "bytes",
        )
    old, new = (statistics.median(v[1:]) for v in sizes.values())
    print(f"steady sample payload reduction {100 * (1 - new / old):.1f}%")


if __name__ == "__main__":
    measure()
