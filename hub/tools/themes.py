"""Pin the shipped themes; both run from the Rattle image, with no shared mounts."""

import hashlib
import json
from pathlib import Path
import re
import tarfile

root = Path(__file__).resolve().parents[2]
emerald = root / ".tools/emerald-1.0.9.tar.gz"
default = root / ".tools/default-theme.tar.gz"
sha = "a9f51616c8e650720dc12f9933dfcbeaf478211779818f30779ffde8fc3eb670"


def load_themes(files=None):
    if hashlib.sha256(emerald.read_bytes()).hexdigest() != sha:
        raise ValueError("Unexpected Emerald bundle")
    manifest = []
    for name, path, prefix in (
        ("default", default, ""),
        ("emerald", emerald, "emerald/"),
    ):
        with tarfile.open(path) as t:
            m = json.load(t.extractfile("theme.json"))
            assert m["short"] == name
            m.update(builtin=True, selected=name == "default", preview=False)
            manifest.append(m)
            if files is None:
                continue
            for entry in t:
                if not entry.isfile() or not entry.name.startswith("dist/"):
                    continue
                rel = entry.name[5:]
                if (
                    not re.fullmatch(
                        r"assets/(?:(?:flags|logo)/)?[a-zA-Z0-9._-]+|index\.html|apple-touch-icon\.png|favicon\.(?:svg|ico)",
                        rel,
                    )
                    or ".." in rel
                    or prefix + rel in files
                ):
                    raise ValueError(entry.name)
                files[prefix + rel] = t.extractfile(entry).read()
            assert all(
                prefix + n in files
                for n in ("index.html", "favicon.svg", "apple-touch-icon.png")
            )
    return {"themes": manifest}
