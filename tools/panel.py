"""Build only the monitor-r admin and its installer, pinned to the verified Hub tag."""

from pathlib import Path
import hashlib
import io
import os
import re
import subprocess
import tarfile

root = Path(__file__).resolve().parents[1]
src = root / ".tools/monitor-hub-src"
web = src / "web-admin"
patch = root / "panel/web-admin.patch"
out = root / ".build/panel"
version = "0.1.1"
hub_revision = "0d55ea20354ccb913dfba9a8b854b37123856315"
assert re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version)
git = ["git", "-c", "core.autocrlf=false"]
if not src.is_dir():
    subprocess.run(
        [
            *git,
            "clone",
            "--depth",
            "1",
            "--branch",
            "v1.6.1",
            "https://github.com/monitor-probe/monitor.git",
            src,
        ],
        check=True,
    )


def source(*cmd):
    return subprocess.check_output([*git, *cmd], cwd=src)


if source("rev-parse", "HEAD").strip().decode() != hub_revision:
    raise ValueError("Wrong official Hub checkout")
if not source("diff", "HEAD", "--", "web-admin"):
    source("apply", str(patch))
if source("diff", "--no-ext-diff", "HEAD", "--", "web-admin") != patch.read_bytes():
    raise ValueError("Unexpected admin changes in the cached checkout")
npm = "npm.cmd" if os.name == "nt" else "npm"
env = dict(os.environ, VITE_RATTLE_VERSION=version)
if not (web / "node_modules/.package-lock.json").is_file():
    subprocess.run(
        [npm, "ci", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=web, check=True
    )
for cmd in (["test"], ["run", "build", "--", "--base=/admin/rattle/"]):
    subprocess.run([npm, *cmd], cwd=web, env=env, check=True)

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
files["admin/rattle/assets/monitor-LICENSE.txt"] = (src / "LICENSE").read_bytes()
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
        if member.isfile() and member.name.startswith(f"monitor-r-{version}/licenses/"):
            notices.append(
                member.name.encode() + b"\n\n" + archive.extractfile(member).read()
            )
    assert notices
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
