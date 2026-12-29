"""Build all local web applications. No external project checkouts or theme downloads."""

from pathlib import Path
import subprocess
import sys
import tarfile
import io
import re
from themes import THEMES, load_themes

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "tools"))
from version import version  # noqa: E402
from frontend import build  # noqa: E402

subprocess.run([sys.executable, "-B", root / "tools/panel.py"], check=True)
for theme in THEMES:
    build(root / "web" / theme)
files = {}
load_themes(files)
with tarfile.open(root / ".build/panel/public.tar.gz") as t:
    for item in t:
        if not item.isfile() or not re.fullmatch(
            rf"rootbeat/(install\.sh|v{re.escape(version)}/(rootbeat-agent-linux-(amd64|arm64)|LICENSES\.txt))|admin/(index\.html|rootbeat/assets/[\w.-]+)",
            item.name,
        ):
            raise ValueError("Unrecognized panel asset: " + item.name)
        files[item.name] = t.extractfile(item).read()
assert "rootbeat/install.sh" in files and "admin/index.html" in files
for arch in ("amd64", "arm64"):
    name = "rootbeat-agent-linux-" + arch
    assert files[f"rootbeat/v{version}/" + name] == (root / "dist" / name).read_bytes()
files["admin/rootbeat/assets/default-LICENSE.txt"] = (
    root / "web/default/LICENSE"
).read_bytes()
files["admin/rootbeat/assets/emerald-LICENSE.txt"] = (
    root / "licenses/emerald-LICENSE.txt"
).read_bytes()
files["admin/rootbeat/assets/quartz-LICENSE.txt"] = (
    root / "web/quartz/LICENSE"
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
print("RootBeat Hub clean web archive", len(files), "files")
