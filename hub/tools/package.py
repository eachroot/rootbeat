"""Build a dual-architecture runtime archive using an explicit file list."""

import gzip
import hashlib
import io
from pathlib import Path, PurePosixPath
import tarfile
import re

here = Path(__file__).resolve().parents[1]
out = here / "dist"
root = here.parent
files = {}
prefix = "monitor-r-hub-0.2.0"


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
    name = "monitor-r-hub-linux-" + arch
    content = (out / name).read_bytes()
    assert (
        content[:6] == b"\x7fELF\x02\x01"
        and int.from_bytes(content[18:20], "little") == machine
    )
    put(name, content)
    bins.append(name)
with tarfile.open(out / "web.tar.gz") as archive:
    for member in archive:
        name = member.name
        assert member.isfile() and re.fullmatch(
            r"web/(?:(?:emerald/)?(?:index\.html|apple-touch-icon\.png|favicon\.(?:svg|ico)|assets/(?:(?:flags|logo)/)?[\w.-]+)|admin/index\.html|admin/rattle/assets/[\w.-]+|rattle/(?:install\.sh|v0\.2\.0/(?:monitor-r-linux-(?:amd64|arm64)|LICENSES\.txt)))",
            name,
        )
        put(name, archive.extractfile(member).read())
for arch in ("amd64", "arm64"):
    filename = "monitor-r-linux-" + arch
    assert (
        files["web/rattle/v0.2.0/" + filename]
        == (root / "dist" / filename).read_bytes()
    )
put("LICENSE", (root / "LICENSE").read_bytes())
assert files["LICENSE"] in files["web/rattle/v0.2.0/LICENSES.txt"], (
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
put("licenses/shared-runtime-notices.txt", files["web/rattle/v0.2.0/LICENSES.txt"])
put("start.sh", (here / "tools/start.sh").read_bytes())
put("nginx/monitor.example.conf", (here / "deploy/nginx.conf").read_bytes())
for name in ("auth.inc", "locations.inc", "nocache.inc", "card.js", "card.css"):
    put("nginx/monitor-r-ui/" + name, (here / "ui/monitor-ssh" / name).read_bytes())
for suffix in (".md", ".zh-CN.md"):
    instructions = (here / ("README" + suffix)).read_text(encoding="utf8")
    instructions = (
        instructions.replace("(../USAGE", "(USAGE")
        .replace(
            "(../docs/build",
            "(https://github.com/eachroot/monitor/blob/main/docs/build",
        )
        .replace("(../docs/", "(docs/")
        .replace("(deploy/nginx.conf)", "(nginx/monitor.example.conf)")
    )
    put("README" + suffix, instructions.encode())
    for stem in ("USAGE", "docs/protocol", "docs/performance", "docs/single-node"):
        name = stem + suffix
        put(name, (root / name).read_bytes())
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
