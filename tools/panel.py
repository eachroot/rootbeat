"""Build the checked-in EachRoot admin and its installer."""

from pathlib import Path
import hashlib
import io
import os
import re
import tarfile
from frontend import build

root = Path(__file__).resolve().parents[1]
web = root / "web/admin"
out = root / ".build/panel"
version = "0.2.0"
build(web, version)

# This is a public allowlist. Operator files, API credentials, and source maps never enter it.
files = {}
html = (web / "dist/index.html").read_text(encoding="utf-8")
for icon in ("favicon.svg", "apple-touch-icon.png"):
    html = html.replace("/admin/rattle/" + icon, "/" + icon)
files["admin/index.html"] = html.encode()
for asset in (web / "dist/assets").iterdir():
    if not re.fullmatch(r"[a-zA-Z0-9_-]+\.(css|js)", asset.name):
        raise ValueError("Unreviewed Vite artifact")
    key = "admin/rattle/assets/" + asset.name
    assert "/" + key in html
    files[key] = asset.read_bytes()
files["admin/rattle/assets/monitor-LICENSE.txt"] = (web / "LICENSE").read_bytes()
installer = (root / "panel/install.sh.in").read_text(encoding="utf-8")
site = os.environ.get("MONITOR_SITE", "https://monitor.example.com").rstrip("/")
if not re.fullmatch(r"https://[A-Za-z0-9][A-Za-z0-9.-]*(?::[0-9]{1,5})?", site):
    raise ValueError("MONITOR_SITE must be an HTTPS origin without a path")
installer = installer.replace("@SITE@", site)
checksums = {
    name: digest
    for digest, name in (
        line.split() for line in (root / "dist/SHA256SUMS").read_text().splitlines()
    )
}
installer = installer.replace("@VERSION@", version).replace(
    "@UNIT@", (root / "deploy/monitor-r.service").read_text(encoding="utf-8").rstrip()
)
for arch, machine in (("amd64", 62), ("arm64", 183)):
    filename = "monitor-r-linux-" + arch
    binary = (root / "dist" / filename).read_bytes()
    digest = hashlib.sha256(binary).hexdigest()
    if (
        digest != checksums[filename]
        or int.from_bytes(binary[18:20], "little") != machine
    ):
        raise ValueError("Build does not match the packaged Linux binary for " + arch)
    files[f"rattle/v{version}/{filename}"] = binary
    installer = installer.replace("@" + arch.upper() + "@", digest)
assert not re.search("@[A-Z0-9]+@", installer)
files["rattle/install.sh"] = installer.encode()

# Publish notices for the linked libraries together with the binaries.
with tarfile.open(root / "dist" / f"monitor-r-{version}-linux.tar.gz") as archive:
    notices = []
    for member in archive:
        if member.isfile() and (
            member.name == f"monitor-r-{version}/LICENSE"
            or member.name.startswith(f"monitor-r-{version}/licenses/")
        ):
            notices.append(
                member.name.encode() + b"\n\n" + archive.extractfile(member).read()
            )
    assert len(notices) > 1 and (root / "LICENSE").read_bytes() in b"".join(notices)
    files[f"rattle/v{version}/LICENSES.txt"] = b"\n\n".join(notices)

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
print("Panel and Rattle Agent", version)
