"""Independent stdlib client for the RootBeat v1 contract. Loopback only."""

import base64
import json
import secrets
import socket
import struct
import time


def masked(op, payload):
    mask = secrets.token_bytes(4)
    n = len(payload)
    length = bytes([128 + n]) if n < 126 else b"\xfe" + struct.pack(">H", n)
    return (
        bytes([op])
        + length
        + mask
        + bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    )


def send(sock, value):
    sock.sendall(masked(0x81, json.dumps(value, separators=(",", ":")).encode()))


def connect(port, token):
    sock = socket.create_connection(("127.0.0.1", port), timeout=4)
    challenge = base64.b64encode(secrets.token_bytes(16)).decode()
    sock.sendall(
        (
            "GET /api/v1/agent/stream HTTP/1.1\r\n"
            f"Host: localhost:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
            f"Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {challenge}\r\n"
            f"Authorization: Bearer {token}\r\n\r\n"
        ).encode()
    )

    def read(n):
        data = b""
        while len(data) < n:
            chunk = sock.recv(n - len(data))
            assert chunk, "premature disconnect"
            data += chunk
        return data

    response = b""
    while not response.endswith(b"\r\n\r\n"):
        response += read(1)
        assert len(response) < 4096
    assert response.startswith(b"HTTP/1.1 101 ")
    op, n = read(2)
    assert op == 129 and n < 126
    assert json.loads(read(n)) == {"type": "probes", "ssh_bans": 1, "data": []}
    return sock


def check_bans(call, port, node, token, identify):
    def page(rows, index=0, last=True):
        return {"type": "ssh_bans", "data": {"page": index, "last": last, "rows": rows}}

    def sync(s):
        s.sendall(masked(0x89, b"seen"))
        assert s.recv(6, socket.MSG_WAITALL) == b"\x8a\x04seen"

    path = f"/api/nodes/{node}/ssh-bans"
    for bad in [
        [page([])],
        [identify, page([["<script>", 0]])],
        [identify, page([["192.0.2.10\x00x", 0]])],
        [identify, page([["192.0.2.11", "0"]])],
        [identify, page([["192.0.2.11", 0, "extra"]])],
        [identify, page([], 1)],
    ]:
        with connect(port, token) as s:
            for message in bad:
                send(s, message)
            assert not s.recv(1), "malformed jail accepted"

    other = call("/api/nodes", "POST", {"name": "empty-jail", "public": True})["id"]
    second = f"/api/nodes/{other}/ssh-bans"
    other_token = call(f"/api/nodes/{other}/token")["token"]
    with connect(port, token) as s, connect(port, other_token) as t:
        for sock in (s, t):
            send(sock, identify)
        send(t, page([]))
        sync(t)
        assert call(second, admin=False)["total"] == 0
        call(path, code=404)
        now = int(time.time())
        rows = [["192.0.2.31", now], ["2001:db8::42", now - 5], ["::ffff:198.51.100.2", 0]]
        send(s, page(rows))
        sync(s)
        call(path, code=404, admin=False)
        call(path + "/full", code=401, admin=False)
        complete = call(path + "/full")
        assert complete["rows"] == rows, (complete, rows)
        call(f"/api/nodes/{node}", "PUT", {"public": True})
        preview = call(path, admin=False)
        assert [row[0] for row in preview["rows"]] == ["192.0.*.*", "2001:db8:*", "198.51.*.*"]
        assert preview["recent"] == 2 and preview["unknown"] == 1
        call(path + "/full", code=401, admin=False)
        call("/api/settings", "PUT", {"public_page": "off"})
        call(path, code=401, admin=False)
        assert call(path + "/full") == complete
        call("/api/settings", "PUT", {"public_page": "on"})
        for admin in (True, False):
            data = call("/api/nodes", admin=admin)
            assert all(ip not in json.dumps(data) for ip, _ in rows)
            assert next(n for n in data["nodes"] if n["id"] == node)["ssh_bans"]["total"] == 3
        assert b"192.0.2.31" not in call("/api/db/backup", raw=True)
        send(s, page([[f"203.0.113.{i}", 1] for i in range(256)], last=False))
        sync(s)
        assert call(path, admin=False) == preview
        send(s, page(rows, 1))
        sync(s)
        assert len(call(path + "/full")["rows"]) == 259
        assert len(call(path, admin=False)["rows"]) == 4
        assert call(second)["total"] == 0
        send(t, {"type": "ssh_bans", "data": {"off": True}})
        sync(t)
        call(second, code=404)
    with connect(port, token) as s:
        send(s, identify)
        sync(s)
        call(path, code=404)
    call(f"/api/nodes/{other}", "DELETE")
    print("PASS per-node SSH jail privacy, atomic pages, zero, off and reconnect")


def check_protocol(call, port):
    node = call("/api/nodes", "POST", {"name": "wire-fixture", "public": False})["id"]
    token = call(f"/api/nodes/{node}/token")["token"]
    identify = {
        "type": "identify",
        "data": {"agent_version": "wire-test/1", "arch": "test"},
    }
    sample = {
        "type": "sample",
        "seq": 1,
        "data": [123, 1234, [0.1, 0.3, 1], 200, 0, 300, 1000, 2000, 10, 20, 1, 2, 3],
    }
    base = ["epoch-a", "eth0", 4096, 0, 8192]
    initial = {**sample, "base": base}
    call("/api/v1/agent/stream", admin=False, code=401, raw=True)
    for messages in [
        [initial],
        [{"type": "identify", "data": {}}],
        [identify, sample],
        [identify, {**initial, "seq": 2}],
        [identify, {**initial, "data": sample["data"][:-1]}],
        [identify, {**initial, "data": [123, 10001, *sample["data"][2:]]}],
        [identify, {**initial, "base": [*base[:2], -1, 0, 8192]}],
    ]:
        with connect(port, token) as s:
            for msg in messages:
                send(s, msg)
            assert not s.recv(1), "invalid v1 stream not closed"

    def await_metrics(uptime, ram):
        for _ in range(50):
            state = next(n for n in call("/api/nodes")["nodes"] if n["id"] == node)
            m = state.get("metrics") or {}
            if m.get("uptime") == uptime:
                assert m["cpu"] == 12.34 and m["load"] == [0.1, 0.3, 1]
                assert m["mem_total"] == ram and m["net_tx"] == 20
                return
            time.sleep(0.04)
        raise AssertionError("did not receive v1 sample")

    with connect(port, token) as s:
        # A control frame can arrive between fragments of a text message.
        payload = json.dumps(identify).encode()
        s.sendall(
            masked(0x01, payload[:11])
            + masked(0x89, b"ok")
            + masked(0x80, payload[11:])
        )
        assert s.recv(4, socket.MSG_WAITALL) == b"\x8a\x02ok"
        send(s, initial)
        await_metrics(123, 4096)
        for seq in (2, 3):
            time.sleep(0.30)
            update = {**sample, "seq": seq, "data": [122 + seq, *sample["data"][1:]]}
            if seq == 3:
                update["base"] = ["epoch-b", "eth1", 8192, 0, 8192]
            send(s, update)
            await_metrics(122 + seq, 8192 if seq == 3 else 4096)
        time.sleep(0.30)
        send(s, update)
        assert not s.recv(1), "duplicate seq not rejected"
    with connect(port, token) as s:
        send(s, identify)
        send(s, sample)
        assert not s.recv(1), "stale base reused after reconnect"
    check_bans(call, port, node, token, identify)
    call(f"/api/nodes/{node}", "DELETE")
    print("PASS v1 authentication, ordering, compact metrics, base changes and reset")
