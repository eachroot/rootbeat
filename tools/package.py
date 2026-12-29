"""Package an explicit allowlist. Never include the checkout or local access files."""

import gzip
import hashlib
import io
import tarfile
import zipfile
from pathlib import Path
from version import guide, version

root = Path(__file__).resolve().parents[1]
out = root / "dist"
files = {}


def put(name, content):
    files[name] = content


for label, machine in [("amd64", 62), ("arm64", 183)]:
    name = "rootbeat-agent-linux-" + label
    b = (out / name).read_bytes()
    assert b[:6] == b"\x7fELF\x02\x01" and int.from_bytes(b[18:20], "little") == machine
    put(name, b)
for name in ["install.sh", "rootbeat-agent.service", "rootbeat-fail2ban.service", "rootbeat-fail2ban.timer"]:
    put(name, (root / "deploy" / name).read_bytes())
put("LICENSE", (root / "LICENSE").read_bytes())
for suffix in (".md", ".zh-CN.md"):
    for stem in ("USAGE", "docs/protocol"):
        name = stem + suffix
        put(name, guide(root / name))
put(
    "licenses/monitor-agent-MIT.txt",
    (root / "licenses/monitor-agent-MIT.txt").read_bytes(),
)
t = root / ".tools"
with zipfile.ZipFile(t / "zig.whl") as z:
    put("licenses/musl-COPYRIGHT", z.read("ziglang/lib/libc/musl/COPYRIGHT"))
    put("licenses/zig-LICENSE", z.read("ziglang/LICENSE"))
with tarfile.open(t / "mbed.tar.bz2") as m:
    put("licenses/mbedTLS-LICENSE", m.extractfile("mbedtls-3.6.8/LICENSE").read())
with tarfile.open(t / "rattle.tar.gz") as ar:
    for item in ar:
        path = item.name.removeprefix("./")
        if (
            item.isfile()
            and path.startswith("share/doc/danger-rattle/")
            and ".." not in path.split("/")
        ):
            put("licenses/" + path[10:], ar.extractfile(item).read())
assert "licenses/danger-rattle/LICENSE" in files


def digest(data):
    return hashlib.sha256(data).hexdigest()


manifest = "".join(digest(v) + "  " + k + "\n" for k, v in sorted(files.items()))
put("SHA256SUMS", manifest.encode())
target = out / f"rootbeat-agent-{version}-linux.tar.gz"
with (
    gzip.GzipFile(filename=target, mode="wb", mtime=0) as gz,
    tarfile.open(fileobj=gz, mode="w") as tg,
):
    for name, data in sorted(files.items()):
        info = tarfile.TarInfo(f"rootbeat-agent-{version}/" + name)
        info.size = len(data)
        info.mode = (
            0o755
            if name in ("rootbeat-agent-linux-amd64", "rootbeat-agent-linux-arm64", "install.sh")
            else 0o644
        )
        tg.addfile(info, io.BytesIO(data))
with (out / "SHA256SUMS").open("w", encoding="utf-8", newline="\n") as f:
    for v in (target, out / "rootbeat-agent-linux-amd64", out / "rootbeat-agent-linux-arm64"):
        f.write(digest(v.read_bytes()) + "  " + v.name + "\n")
print("archive", target.name, len(files), "files", target.stat().st_size, "bytes")
