"""Build the RootBeat admin panel and its installer."""

from pathlib import Path
from version import version
import hashlib
import io
import os
import re
import tarfile
from frontend import build

root = Path(__file__).resolve().parents[1]
web = root / "web/admin"
out = root / ".build/panel"
build(web, version)

# This is a public allowlist. Operator files, API credentials, and source maps never enter it.
files = {}
html = (web / "dist/index.html").read_text(encoding="utf-8")
for icon in ("favicon.svg", "apple-touch-icon.png"):
    html = html.replace("/admin/rootbeat/" + icon, "/" + icon)
files["admin/index.html"] = html.encode()
for asset in (web / "dist/assets").iterdir():
    if not re.fullmatch(r"[a-zA-Z0-9_-]+\.(css|js)", asset.name):
        raise ValueError("Unreviewed Vite artifact")
    key = "admin/rootbeat/assets/" + asset.name
    assert "/" + key in html
    files[key] = asset.read_bytes()
files["admin/rootbeat/assets/dashboard-LICENSE.txt"] = (web / "LICENSE").read_bytes()
installer = (root / "panel/install.sh.in").read_text(encoding="utf-8")
site = os.environ.get("ROOTBEAT_SITE", "https://rootbeat.example.com").rstrip("/")
if not re.fullmatch(r"https://[A-Za-z0-9][A-Za-z0-9.-]*(?::[0-9]{1,5})?", site):
    raise ValueError("ROOTBEAT_SITE must be an HTTPS origin without a path")
installer = installer.replace("@SITE@", site)
checksums = {
    name: digest
    for digest, name in (
        line.split() for line in (root / "dist/SHA256SUMS").read_text().splitlines()
    )
}
installer = installer.replace("@VERSION@", version).replace(
    "@UNIT@", (root / "deploy/rootbeat-agent.service").read_text(encoding="utf-8").rstrip()
)
for suffix in ("service", "timer"):
    unit = root / "deploy" / f"rootbeat-fail2ban.{suffix}"
    installer = installer.replace("@BAN" + suffix.upper() + "@", unit.read_text().rstrip())
for arch, machine in (("amd64", 62), ("arm64", 183)):
    filename = "rootbeat-agent-linux-" + arch
    binary = (root / "dist" / filename).read_bytes()
    digest = hashlib.sha256(binary).hexdigest()
    if (
        digest != checksums[filename]
        or int.from_bytes(binary[18:20], "little") != machine
    ):
        raise ValueError("Build does not match the packaged Linux binary for " + arch)
    files[f"rootbeat/v{version}/{filename}"] = binary
    installer = installer.replace("@" + arch.upper() + "@", digest)
assert not re.search("@[A-Z0-9]+@", installer)
files["rootbeat/install.sh"] = installer.encode()

# Publish notices for the linked libraries together with the binaries.
with tarfile.open(root / "dist" / f"rootbeat-agent-{version}-linux.tar.gz") as archive:
    notices = []
    for member in archive:
        if member.isfile() and (
            member.name == f"rootbeat-agent-{version}/LICENSE"
            or member.name.startswith(f"rootbeat-agent-{version}/licenses/")
        ):
            notices.append(
                member.name.encode() + b"\n\n" + archive.extractfile(member).read()
            )
    assert len(notices) > 1 and (root / "LICENSE").read_bytes() in b"".join(notices)
    files[f"rootbeat/v{version}/LICENSES.txt"] = b"\n\n".join(notices)

out.mkdir(parents=True, exist_ok=True)
with tarfile.open(out / "public.tar.gz", "w:gz") as archive:
    for name, data in sorted(files.items()):
        p = out / "public" / name
        p.parent.mkdir(exist_ok=True, parents=True)
        p.write_bytes(data)
        info = tarfile.TarInfo(name)
        info.size = len(data)
        info.mode = 0o644
        archive.addfile(info, io.BytesIO(data))
        print(name, len(data), hashlib.sha256(data).hexdigest()[:16])
print("Panel and RootBeat Agent", version)
