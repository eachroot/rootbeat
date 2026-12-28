"""Check bilingual navigation and examples in the repository and offline archives."""

import argparse
import hashlib
import json
from pathlib import Path
import posixpath
import re
import subprocess
import tarfile
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
version = (ROOT / "VERSION").read_text().strip()


def check(pages, exists):
    for path, text in pages.items():
        chinese = path.endswith(".zh-CN.md")
        peer = path[:-9] + ".md" if chinese else path[:-3] + ".zh-CN.md"
        assert peer in pages, f"Missing translation for {path}"
        switch = "English" if chinese else "简体中文"
        assert f"[{switch}]({posixpath.basename(peer)})" in text[:180], path
        assert text.count("```") % 2 == 0, path
        for href in re.findall(r"\[[^\]\n]*\]\(([^)\s]+)\)", text):
            url = urlsplit(href)
            if url.scheme or url.netloc:
                assert url.scheme == "https", href
                continue
            dest = path
            if url.path:
                dest = posixpath.normpath(
                    posixpath.join(posixpath.dirname(path), unquote(url.path))
                )
            assert not dest.startswith(("/", "../")) and exists(dest), (path, href)
            if dest.endswith(".md") and dest != peer:
                assert dest.endswith(".zh-CN.md") == chinese, (path, href)
            if url.fragment:
                anchors = {
                    re.sub(r"[^\w -]", "", title.lower()).replace(" ", "-")
                    for title in re.findall(r"^#+ (.+)$", pages[dest], re.M)
                }
                assert unquote(url.fragment) in anchors, (path, href)
        for snippet in re.findall(r"```(?:bash|sh)\n(.*?)```", text, re.S):
            subprocess.run(["bash", "-n"], input=snippet, text=True, check=True)

    def samples(body):
        return [json.loads(s) for s in re.findall(r"```json\n(.*?)```", body, re.S)]

    examples = samples(pages["docs/protocol.md"])
    assert examples and examples == samples(pages["docs/protocol.zh-CN.md"])
    print(
        f"PASS {len(pages)} guides, language switches, links, shell and protocol examples"
    )


def archive(path):
    with tarfile.open(ROOT / path) as ar:
        files = {}
        for member in ar:
            prefix, _, name = member.name.partition("/")
            assert prefix == path.name.removesuffix("-linux.tar.gz")
            assert member.isfile() and name not in files
            files[name] = ar.extractfile(member).read()
    assert files["LICENSE"] == (ROOT / "LICENSE").read_bytes()
    for suffix in (".md", ".zh-CN.md"):
        usage = files["USAGE" + suffix].decode()
        assert usage.startswith(f"# RootBeat Agent {version}\n")
        assert f"rootbeat-agent-{version}-linux.tar.gz" in usage
        if "start.sh" in files:
            assert f"rootbeat-hub-{version}-linux.tar.gz" in files["README" + suffix].decode()
    for line in files["SHA256SUMS"].decode().splitlines():
        digest, name = line.split("  ", 1)
        assert hashlib.sha256(files[name]).hexdigest() == digest, name
    if "start.sh" in files:
        assert files["LICENSE"] in files[f"web/rootbeat/v{version}/LICENSES.txt"]
        for lib in ("picohttpparser", "wslay", "utf8-dfa"):
            assert b"Copyright" in files[f"licenses/{lib}-LICENSE"]
    # Keep bundled dependency notices and changelogs in their original form.
    pages = {
        name: data.decode()
        for name, data in files.items()
        if name.endswith(".md") and not name.startswith("licenses/")
    }
    required = {"USAGE.md", "docs/protocol.md"}
    if "start.sh" in files:
        required.update({"README.md", "docs/performance.md", "docs/single-node.md"})
    assert required <= pages.keys()
    check(pages, files.__contains__)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--archives", action="store_true")
    args = parser.parse_args()
    docs = {
        p.relative_to(ROOT).as_posix(): p.read_text(encoding="utf-8")
        for folder in (ROOT, ROOT / "hub", ROOT / "docs")
        for p in folder.glob("*.md")
    }
    check(docs, lambda name: (ROOT / name).exists())
    if args.archives:
        archive(Path(f"dist/rootbeat-agent-{version}-linux.tar.gz"))
        archive(Path(f"hub/dist/rootbeat-hub-{version}-linux.tar.gz"))
