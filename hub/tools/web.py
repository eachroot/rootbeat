"""Build a separate panel and the pinned public theme. No runtime link to another Hub."""

from pathlib import Path
import subprocess
import os
import sys
import shutil
import tarfile
import hashlib
import io
import re
from themes import load_themes

root = Path(__file__).resolve().parents[2]
cache = root / ".build/hub-admin"
source = root / ".tools/monitor-hub-src"
if not (root / ".build/panel/public.tar.gz").is_file() or not source.is_dir():
    subprocess.run([sys.executable, "-B", root / "tools/panel.py"], check=True)
git = ["git", "-c", "core.autocrlf=false"]


def checkout(*args):
    return subprocess.check_output([*git, *args], cwd=source)


assert (
    checkout("rev-parse", "HEAD").strip() == b"0d55ea20354ccb913dfba9a8b854b37123856315"
)
assert (
    checkout("diff", "--no-ext-diff", "HEAD", "--", "web-admin")
    == (root / "panel/web-admin.patch").read_bytes()
)
cache.mkdir(exist_ok=True, parents=True)
for name in checkout("ls-files", "web-admin").decode().splitlines():
    dest = cache / Path(name).relative_to("web-admin")
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source / name, dest)
subprocess.run([*git, "apply", root / "hub/ui/hub.patch"], cwd=cache, check=True)
shutil.copyfile(root / "hub/ui/Notify.tsx", cache / "src/pages/Notify.tsx")
npm = "npm.cmd" if os.name == "nt" else "npm"
env = dict(os.environ, VITE_RATTLE_VERSION="0.1.1")
if not (cache / "node_modules/.package-lock.json").exists():
    subprocess.run(
        [npm, "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
        cwd=cache,
        check=True,
    )
for task in (["test"], ["run", "build", "--", "--base=/admin/rattle/"]):
    subprocess.run([npm, *task], cwd=cache, env=env, check=True)

files = {}
theme = root / ".tools/default-theme.tar.gz"
assert (
    hashlib.sha256(theme.read_bytes()).hexdigest()
    == (source / "web-theme.pin").read_text().split()[1]
)
load_themes(files)
with tarfile.open(root / ".build/panel/public.tar.gz") as t:
    for item in t:
        if item.isfile() and re.fullmatch(
            r"rattle/(install\.sh|v0\.1\.1/(monitor-r-linux-(amd64|arm64)|LICENSES\.txt))",
            item.name,
        ):
            files[item.name] = t.extractfile(item).read()
assert "rattle/install.sh" in files
for arch in ("amd64", "arm64"):
    name = "monitor-r-linux-" + arch
    assert files["rattle/v0.1.1/" + name] == (root / "dist" / name).read_bytes()
html = (cache / "dist/index.html").read_text(encoding="utf8")
for key in ("favicon.svg", "apple-touch-icon.png"):
    html = html.replace("/admin/rattle/" + key, "/" + key)
files["admin/index.html"] = html.encode()
for asset in (cache / "dist/assets").iterdir():
    assert re.fullmatch(r"index-[a-zA-Z0-9_-]+\.(js|css)", asset.name)
    files["admin/rattle/assets/" + asset.name] = asset.read_bytes()
files["admin/rattle/assets/monitor-LICENSE.txt"] = (source / "LICENSE").read_bytes()
files["admin/rattle/assets/emerald-LICENSE.txt"] = (
    root / "licenses/emerald-LICENSE.txt"
).read_bytes()
out = root / "hub/dist"
out.mkdir(exist_ok=True)
with tarfile.open(out / "web.tar.gz", "w:gz") as t:
    for name, data in sorted(files.items()):
        dest = root / ".build/hub/web" / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        info = tarfile.TarInfo("web/" + name)
        info.size = len(data)
        info.mode = 0o644
        t.addfile(info, io.BytesIO(data))
print("Rattle Hub clean web archive", len(files), "files")
