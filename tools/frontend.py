"""Reproducibly build one local web app using its own lockfile."""

import json
import os
import subprocess


def build(directory, version=None):
    npm = "npm.cmd" if os.name == "nt" else "npm"
    # Node on Windows can retain a previous offset after deleting process.env.TZ.
    # Set a deterministic start zone so the DST test restores a specific value.
    env = dict(os.environ, TZ="UTC")
    if version:
        env["VITE_ROOTBEAT_VERSION"] = version

    def run(*args):
        subprocess.run([npm, *args], cwd=directory, env=env, check=True)

    run("ci", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline")
    if (
        "test"
        in json.loads((directory / "package.json").read_text(encoding="utf8"))[
            "scripts"
        ]
    ):
        run("test")
    extra = ["--", "--base=/admin/rootbeat/"] if version else []
    run("run", "build", *extra)
