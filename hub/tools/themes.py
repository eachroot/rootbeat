"""Metadata and static assets owned by this checkout."""

import json
from pathlib import Path
import re

web = Path(__file__).resolve().parents[2] / "web"
THEMES = ("default", "emerald", "quartz")
ASSET = r"assets/(?:(?:flags|logo)/)?[\w.-]+|index\.html|apple-touch-icon\.png|favicon\.(?:svg|ico)"


def load_themes(files=None):
    manifest = []
    for key in THEMES:
        prefix = "" if key == "default" else f"{key}/"
        source = web / key
        metadata = json.loads((source / "theme.json").read_text(encoding="utf8"))
        assert metadata["short"] == key
        metadata.update(builtin=True, selected=not prefix, preview=False)
        manifest.append(metadata)
        if files is None:
            continue
        dist = source / "dist"
        for path in sorted(dist.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(dist).as_posix()
            if (
                not re.fullmatch(ASSET, rel)
                or not path.resolve().is_relative_to(dist.resolve())
                or prefix + rel in files
            ):
                raise ValueError("Unexpected web asset: " + rel)
            files[prefix + rel] = path.read_bytes()
        assert all(
            prefix + n in files
            for n in ("index.html", "favicon.svg", "apple-touch-icon.png")
        )
    return {"themes": manifest}
