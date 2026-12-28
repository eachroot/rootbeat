"""Verify that link changes invalidate the Agent's interface filter before its timer."""

from contextlib import ExitStack
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile

from payload import open_agent
from ws import frame


def isolated():
    return [os.readlink("/proc/self/ns/" + ns) for ns in ("user", "net", "mnt")]


def main():
    if sys.argv[1:2] != ["--inner"]:
        os.execvp(
            "unshare",
            [
                "unshare",
                "-Urnm",
                "--propagation",
                "private",
                sys.executable,
                "-B",
                __file__,
                "--inner",
                *isolated(),
            ],
        )
    if len(sys.argv) != 5 or any(a == b for a, b in zip(isolated(), sys.argv[2:])):
        raise RuntimeError("missing private namespaces")
    assert socket.if_nameindex() == [(1, "lo")]
    os.environ["ROOTBEAT_IFACE"] = ""

    def run(*cmd):
        subprocess.run(cmd, check=True)

    run("ip", "link", "set", "lo", "up")
    run("ip", "link", "add", "test0", "type", "dummy")
    with (
        tempfile.TemporaryDirectory() as tmp,
        ExitStack() as stack,
        socket.socket() as listener,
    ):
        # The private sysfs view lets the test toggle lower-device metadata
        # without touching any host interface. A real link event invalidates it.
        device = Path(tmp) / "test0"
        device.mkdir()
        (device / "type").write_text("1\n")
        run("mount", "--bind", tmp, "/sys/class/net")
        stack.callback(run, "umount", "/sys/class/net")
        listener.bind(("127.0.0.1", 0))
        listener.settimeout(5)
        listener.listen(1)
        client = open_agent(stack, listener, "v1")

        def sample(seq):
            op, data = frame(client)
            payload = json.loads(data)
            assert op == 1 and payload["type"] == "sample" and payload["seq"] == seq
            return payload

        first = sample(1)
        assert "base" not in sample(2)
        lower = device / "lower_test"
        lower.touch()
        run("ip", "link", "set", "test0", "up")
        assert sample(3)["base"][0] != first["base"][0]
        lower.unlink()
        run("ip", "link", "set", "test0", "down")
        assert sample(4)["base"][0] == first["base"][0]
        assert sample(5)["data"][0] > first["data"][0]
    print("PASS live interface filter invalidation and fresh procfs uptime")


if __name__ == "__main__":
    main()
