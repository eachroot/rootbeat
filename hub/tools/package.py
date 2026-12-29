"""Build a dual-architecture runtime archive using an explicit file list."""

import gzip
import hashlib
import io
from pathlib import Path, PurePosixPath
import tarfile
import re
import sys
from themes import ASSET, THEMES

here = Path(__file__).resolve().parents[1]
out = here / "dist"
root = here.parent
sys.path.insert(0, str(root / "tools"))
from version import guide, version  # noqa: E402
files = {}
prefix = f"rootbeat-hub-{version}"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def put(name, data):
    assert (
        not PurePosixPath(name).is_absolute() and ".." not in PurePosixPath(name).parts
    )
    assert name not in files and "\\" not in name
    files[name] = data


bins = []
for arch, machine in (("amd64", 62), ("arm64", 183)):
    name = "rootbeat-hub-linux-" + arch
    content = (out / name).read_bytes()
    assert (
        content[:6] == b"\x7fELF\x02\x01"
        and int.from_bytes(content[18:20], "little") == machine
    )
    put(name, content)
    bins.append(name)
theme_dirs = "|".join(re.escape(t) for t in THEMES if t != "default")
with tarfile.open(out / "web.tar.gz") as archive:
    for member in archive:
        name = member.name
        assert member.isfile() and re.fullmatch(
            rf"web/(?:(?:(?:{theme_dirs})/)?(?:{ASSET})|admin/index\.html|admin/rootbeat/assets/[\w.-]+|rootbeat/(?:install\.sh|v{re.escape(version)}/(?:rootbeat-agent-linux-(?:amd64|arm64)|LICENSES\.txt)))",
            name,
        )
        put(name, archive.extractfile(member).read())
for theme in THEMES:
    prefix_dir = "web/" if theme == "default" else f"web/{theme}/"
    assert prefix_dir + "index.html" in files, f"Rebuild web assets for {theme}"
for arch in ("amd64", "arm64"):
    filename = "rootbeat-agent-linux-" + arch
    assert (
        files[f"web/rootbeat/v{version}/" + filename]
        == (root / "dist" / filename).read_bytes()
    )
put("LICENSE", (root / "LICENSE").read_bytes())
assert files["LICENSE"] in files[f"web/rootbeat/v{version}/LICENSES.txt"], (
    "Rebuild the web archive"
)


def dependency(name, member):
    with tarfile.open(root / ".tools" / (name + ".tar.gz")) as archive:
        [entry] = [
            f for f in archive if f.isfile() and f.name.partition("/")[2] == member
        ]
        return archive.extractfile(entry).read()


put("licenses/argon2-LICENSE", dependency("argon2", "LICENSE"))
put("licenses/wslay-LICENSE", dependency("wslay", "COPYING"))
# Two notices are embedded in the dependency sources instead of standalone files.
for label, source, start in (
    ("picohttpparser", dependency("picohttpparser", "picohttpparser.h"), b"/*"),
    (
        "utf8-dfa",
        dependency("wslay", "lib/wslay_event.c"),
        b"/* Copyright (c) 2008-2010",
    ),
):
    begin = source.index(start)
    notice = source[begin : source.index(b"*/", begin) + 2]
    assert b"Permission is hereby granted" in notice and b"Copyright" in notice
    put("licenses/" + label + "-LICENSE", notice + b"\n")
put("licenses/monitor-MIT.txt", (root / "licenses/monitor-MIT.txt").read_bytes())
put(
    "licenses/emerald-LICENSE.txt", (root / "licenses/emerald-LICENSE.txt").read_bytes()
)
put("licenses/default-theme-LICENSE.txt", (root / "web/default/LICENSE").read_bytes())
put("licenses/quartz-LICENSE.txt", (root / "web/quartz/LICENSE").read_bytes())
put("licenses/shared-runtime-notices.txt", files[f"web/rootbeat/v{version}/LICENSES.txt"])
put("start.sh", (here / "tools/start.sh").read_bytes())
put("nginx/rootbeat.example.conf", (here / "deploy/nginx.conf").read_bytes())
for suffix in (".md", ".zh-CN.md"):
    instructions = guide(here / ("README" + suffix)).decode()
    instructions = (
        instructions.replace("(../USAGE", "(USAGE")
        .replace(
            "(../docs/build",
            "(https://github.com/eachroot/rootbeat/blob/main/docs/build",
        )
        .replace("(../docs/", "(docs/")
        .replace("(deploy/nginx.conf)", "(nginx/rootbeat.example.conf)")
    )
    put("README" + suffix, instructions.encode())
    for stem in ("USAGE", "docs/protocol", "docs/performance", "docs/single-node"):
        name = stem + suffix
        put(name, guide(root / name))
put(
    "SHA256SUMS", "".join(f"{sha(v)}  {k}\n" for k, v in sorted(files.items())).encode()
)
package = out / (prefix + "-linux.tar.gz")
with (
    gzip.GzipFile(filename=package, mode="wb", mtime=0) as gz,
    tarfile.open(fileobj=gz, mode="w") as ar,
):
    for key, value in sorted(files.items()):
        item = tarfile.TarInfo(prefix + "/" + key)
        item.size = len(value)
        item.mode = 0o755 if key in bins + ["start.sh"] else 0o644
        ar.addfile(item, io.BytesIO(value))
with tarfile.open(package) as archive:
    assert len(archive.getmembers()) == len(files)
    for entry in archive:
        assert archive.extractfile(entry).read() == files[entry.name.split("/", 1)[1]]
(out / "SHA256SUMS").write_text(
    "".join(
        f"{sha((out / name).read_bytes())}  {name}\n"
        for name in bins + ["web.tar.gz", package.name]
    ),
    encoding="utf8",
    newline="\n",
)
print(package.name, len(files), "files verified,", package.stat().st_size, "bytes")
