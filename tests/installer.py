"""Real curl, TLS, Hub and Agent with disposable mounts and loopback-only networking.

Only systemctl is simulated. Each installed ELF is also run against the local Hub.
Do not use real credentials. The test never opens a registration window on the live site.
"""

import asyncio
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import time
from integration import qemu, root, stop
version = (root / "VERSION").read_text().strip()

domain = "rootbeat.example.com"
site = "https://" + domain
public = root / ".build/panel/public"
binfile = Path("/opt/rootbeat/rootbeat-agent")
conf = Path("/etc/rootbeat/agent.env")
unit = Path("/etc/systemd/system/rootbeat-agent.service")
ban_units = [unit.with_name("rootbeat-fail2ban." + kind) for kind in ("timer", "service")]
shim = Path("/opt/shim")
ca = Path("/etc/ssl/certs/ca-certificates.crt")
hubfile = root / "hub/dist/rootbeat-hub-linux-amd64"
log = Path("/run/hub.log")
corrupt = False


def namespaces():
    return [os.readlink(f"/proc/self/ns/{ns}") for ns in ("user", "mnt", "net")]


def isolate():
    for current, previous in zip(namespaces(), sys.argv[2:], strict=True):
        if current == previous:
            raise RuntimeError("missing isolation: " + current)
    assert socket.if_nameindex() == [(1, "lo")]

    def run(*args):
        subprocess.run(args, check=True)

    run("ip", "link", "set", "lo", "up")
    for mount in ["/opt", "/run", "/tmp"]:
        run("mount", "-t", "tmpfs", "-o", "size=32m", "tmpfs", mount)
    run(
        "openssl",
        "req",
        "-x509",
        "-nodes",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-days",
        "1",
        "-subj",
        "/CN=" + domain,
        "-addext",
        "subjectAltName=DNS:" + domain,
        "-keyout",
        "/run/test.key",
        "-out",
        "/run/test.crt",
    )
    run("mount", "-t", "tmpfs", "-o", "size=8m", "tmpfs", "/etc")
    for directory in [ca.parent, unit.parent, shim, Path("/run/systemd/system")]:
        directory.mkdir(parents=True, exist_ok=True)
    shutil.copyfile("/run/test.crt", ca)
    Path("/etc/hosts").write_text(f"127.0.0.1 localhost {domain}\n")
    Path("/etc/nsswitch.conf").write_text("hosts: files\n")
    Path("/etc/os-release").write_text('PRETTY_NAME="Isolated Linux"\n')
    (shim / "uname").write_text("""#!/bin/sh
if [ "$1" = -m ]; then echo "$TEST_ARCH"; else exec /usr/bin/uname "$@"; fi
""")
    (shim / "systemctl").write_text("""#!/bin/sh
set -eu
case "$*" in
  'daemon-reload') exit 0;;
  *rootbeat-agent.service) ;;
  *) exit 20;;
esac
case "$1" in
  cat) test -f /etc/systemd/system/rootbeat-agent.service;;
  is-enabled) test -f /run/enabled;;
  is-active) test -f /run/active;;
  enable) touch /run/enabled;;
  start|restart)
    test -x /opt/rootbeat/rootbeat-agent
    test -r /etc/rootbeat/agent.env
    if [ "$1" = restart ] && [ -f /run/fail ]; then exit 2; fi
    touch /run/active;;
  stop) rm -f /run/active;;
  disable) rm -f /run/active /run/enabled;;
  *) exit 21;;
esac
""")
    for cmd in shim.iterdir():
        cmd.chmod(0o755)


async def serve(reader, writer):
    """Serve the exact bundle and proxy the registration API and WebSocket to the local Hub."""

    async def pipe(src, dest):
        while data := await src.read(65536):
            dest.write(data)
            await dest.drain()

    upstream = None
    try:
        head = await reader.readuntil(b"\r\n\r\n")
        route = head.split(b" ")[1].decode()
        if route in ("/api/v1/agent/stream", "/api/v1/agent/enroll"):
            r, upstream = await asyncio.open_connection("127.0.0.1", 28080)
            upstream.write(head[:-2] + b"X-Forwarded-Proto: https\r\n\r\n")
            await upstream.drain()
            tasks = [
                asyncio.create_task(pipe(reader, upstream)),
                asyncio.create_task(pipe(r, writer)),
            ]
            done, pending = await asyncio.wait(
                tasks, return_when=asyncio.FIRST_COMPLETED
            )
            for task in pending:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
        else:
            assert route in (
                "/rootbeat/install.sh",
                f"/rootbeat/v{version}/rootbeat-agent-linux-amd64",
                f"/rootbeat/v{version}/rootbeat-agent-linux-arm64",
            )
            data = (public / route[1:]).read_bytes()
            if corrupt and "linux-" in route:
                data += b"bad"
            writer.write(
                f"HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: {len(data)}\r\n\r\n".encode()
                + data
            )
            await writer.drain()
    except (ConnectionError, asyncio.IncompleteReadError):
        pass
    finally:
        writer.close()
        if upstream:
            upstream.close()


def exercise():
    global corrupt
    headers = {
        "Host": domain,
        "Origin": site,
        "Sec-Fetch-Site": "same-origin",
        "X-Forwarded-Proto": "https",
        "Content-Type": "application/json",
    }

    def api(path, data=None, method=None):
        conn = http.client.HTTPConnection("127.0.0.1", 28080, timeout=5)
        conn.request(
            method or ("POST" if data is not None else "GET"),
            "/api/" + path,
            json.dumps(data) if data is not None else None,
            headers,
        )
        reply = conn.getresponse()
        body = reply.read()
        if reply.getheader("Set-Cookie"):
            headers["Cookie"] = reply.getheader("Set-Cookie").split(";", 1)[0]
        conn.close()
        assert reply.status in (200, 204), (path, reply.status)
        return json.loads(body) if body else None

    def install(arch, *args, fail=False):
        env = {
            "PATH": str(shim) + ":/usr/bin:/bin:/usr/sbin",
            "TEST_ARCH": arch,
            "CURL_CA_BUNDLE": str(ca),
        }
        # Exercise exactly the pipe used by the panel. Keep synthetic credentials out of output.
        cmd = "curl -qfsS --max-time 60 " + site + '/rootbeat/install.sh | sh -s -- "$@"'
        res = subprocess.run(
            ["sh", "-c", cmd, "test", *args], env=env, capture_output=True, timeout=15
        )
        assert (res.returncode != 0) == fail, (
            arch,
            res.returncode,
            res.stderr.decode()[-300:],
        )
        if not fail:
            assert b"RootBeat Agent" in res.stdout or b"not installed" in res.stdout

    def online(arch, label):
        jail = Path("/run/rootbeat-fail2ban")
        jail.mkdir(exist_ok=True)
        state, ok = jail / "bans", jail / "ok"
        state.write_text("192.0.2.22 \t2025-01-01 11:22:33 + -1 = 9999-01-01 12:00:00\n"
                         "2001:db8::4 \t2025-01-02 11:22:33 + -1 = 9999-01-01 12:00:00\n")
        state.chmod(0o640)
        ok.touch()
        settings = dict(
            line.split("=", 1) for line in conf.read_text().splitlines() if line
        )
        cmd = ([qemu] if arch == "arm64" else []) + [binfile]
        proc = subprocess.Popen(
            cmd, env=settings, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        try:
            for _ in range(50):
                time.sleep(0.2)
                data = api("nodes")["nodes"]
                n = next((n for n in data if n["name"] == label), None)
                if n and n["online"] and (n.get("metrics") or {}).get("mem_total"):
                    assert n["agent_version"] == f"rootbeat-agent/{version}"
                    assert n["arch"] == ("x86_64" if arch == "amd64" else "aarch64")
                    # The Hub first reports a cadence once two samples arrive.
                    if n["interval"] is None:
                        continue
                    assert n["interval"] == 2
                    path = f"nodes/{n['id']}/ssh-bans"
                    assert n["ssh_bans"]["total"] == 2
                    assert api(path)["rows"][0][0] == "2001:db8:*"
                    assert api(path + "/full")["rows"] == [
                        ["2001:db8::4", 1735816953], ["192.0.2.22", 1735730553],
                    ]
                    if arch == "amd64":
                        # Unchanged snapshots do not retransmit. Older clients
                        # can omit timestamps. A failed reader eventually hides.
                        rev = n["ssh_bans"]["rev"]
                        time.sleep(16)
                        assert api(path)["rev"] == rev
                        state.write_text("192.0.2.23 2001:db8::3\n")
                        time.sleep(16)
                        assert api(path)["unknown"] == 2
                        state.write_text("\n")
                        time.sleep(16)
                        assert api(path)["total"] == 0
                        os.utime(ok, (1, 1))
                        time.sleep(16)
                        current = next(x for x in api("nodes")["nodes"] if x["id"] == n["id"])
                        assert current["online"] and not current.get("ssh_bans")
                    return
            raise RuntimeError("installed client did not report: " + arch)
        finally:
            stop(proc)

    for _ in range(100):
        if "listening on" in log.read_text():
            break
        time.sleep(0.1)
    else:
        raise RuntimeError("Local Hub startup failed")
    api("auth/login", {"password": Path("/run/seed").read_text()})
    nid = api("nodes", {"name": "single", "public": False})["id"]
    token = api(f"nodes/{nid}/token")["token"]
    single = ["--server", site, "--token", token]
    for arch in ["amd64", "arm64", "x86_64", "aarch64"]:
        install(arch, "--check")
    install("riscv64", *single, fail=True)
    install("amd64", *single, "--interval", "0", fail=True)
    install("amd64", *single, "--iface", "--eth0", fail=True)
    install("amd64", "--server", "https://other.invalid", "--token", token, fail=True)
    install("amd64", "--server", site, "--token", "1" * 64, fail=True)
    install("amd64", "--upgrade", fail=True)
    assert not binfile.exists()
    print(
        "PASS architecture aliases, unknown CPU, server, interval, iface, invalid token, upgrade guard"
    )
    for arch, machine in [("amd64", "x86_64"), ("arm64", "aarch64")]:
        if arch == "arm64":
            key = api("register-window", {})["register_key"]
            args = ["--server", site, "--register", key, "--name", "batch"]
        else:
            args = single
        install(machine, *args, "--interval", "2", "--iface", "eth0,-eth1")
        assert (
            binfile.read_bytes()
            == (root / "dist" / ("rootbeat-agent-linux-" + arch)).read_bytes()
        )
        assert unit.read_bytes() == (root / "deploy/rootbeat-agent.service").read_bytes()
        for helper in ban_units:
            assert helper.read_bytes() == (root / "deploy" / helper.name).read_bytes()
        assert conf.stat().st_mode & 0o777 == 0o600
        assert "ROOTBEAT_IFACE=eth0,-eth1\n" in conf.read_text()
        online(arch, "single" if arch == "amd64" else "batch")
        if arch == "arm64":
            api("register-window", method="DELETE")
        prev = conf.read_bytes()
        install(arch, *args)
        assert len(api("nodes")["nodes"]) == (1 if arch == "amd64" else 2)
        assert conf.read_bytes() == prev
        corrupt = True
        install(arch, "--upgrade", fail=True)
        corrupt = False
        assert conf.read_bytes() == prev and Path("/run/active").exists()
        Path("/run/fail").touch()
        install(arch, "--upgrade", "--interval", "7", fail=True)
        Path("/run/fail").unlink()
        assert conf.read_bytes() == prev and Path("/run/active").exists()
        install(arch, "--upgrade", "--iface", "")
        assert (
            "ROOTBEAT_IFACE=" not in conf.read_text()
            and "ROOTBEAT_INTERVAL=2" in conf.read_text()
        )
        install(arch, "--uninstall")
        assert not any(x.exists() for x in [conf, unit, binfile, *ban_units, Path("/run/active")])
        print(
            "PASS",
            arch,
            "install, live TLS reports, idempotence, integrity, rollback, upgrade, uninstall",
        )
    print("PASS local registration window closed, no duplicate nodes")


async def main():
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(ca, "/run/test.key")
    listener = await asyncio.start_server(serve, "127.0.0.1", 443, ssl=ctx)
    Path("/run/seed").write_text(secrets.token_hex(24))
    with log.open("w") as out:
        proc = subprocess.Popen(
            [
                hubfile,
                "--site",
                site,
                "--listen",
                "127.0.0.1:28080",
                "--db",
                "/run/rootbeat.db",
                "--init-password-file",
                "/run/seed",
            ],
            cwd="/run",
            stdout=out,
            stderr=out,
        )
        try:
            async with listener:
                await asyncio.to_thread(exercise)
        finally:
            stop(proc)


def hosted_test():
    # A user namespace mapped by sudo cannot traverse the private runner home.
    # Stage only public inputs in /var/tmp. The test mounts its own /tmp.
    with tempfile.TemporaryDirectory(prefix="rootbeat-test-", dir="/var/tmp") as tmp:
        stage = Path(tmp)
        for name in (
            "VERSION",
            "tests/installer.py",
            "tests/integration.py",
            "tests/bench.py",
            "deploy/rootbeat-agent.service",
            "deploy/rootbeat-fail2ban.service",
            "deploy/rootbeat-fail2ban.timer",
            "dist/rootbeat-agent-linux-amd64",
            "dist/rootbeat-agent-linux-arm64",
            "hub/dist/rootbeat-hub-linux-amd64",
        ):
            dest = stage / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(root / name, dest)
        assets = ".build/panel/public/rootbeat"
        shutil.copytree(root / assets, stage / assets)
        stage.chmod(0o755)
        subprocess.run(
            [
                "sudo", "-n", "--", "unshare", "-Urnm", "--propagation", "private",
                sys.executable, "-Bu", "tests/installer.py", "--inner", *namespaces(),
            ],
            cwd=stage,
            check=True,
        )


if __name__ == "__main__":
    if sys.argv[1:2] == ["--inner"]:
        isolate()
        asyncio.run(main())
    elif sys.argv[1:] == ["--sudo-unshare"]:
        hosted_test()
    else:
        cmd = [
            "unshare",
            "-Urnm",
            "--propagation",
            "private",
            sys.executable,
            "-Bu",
            __file__,
            "--inner",
            *namespaces(),
        ]
        os.execvp(cmd[0], cmd)
