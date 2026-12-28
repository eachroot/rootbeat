"""Read the local build version or select a GitHub release tag in a CI checkout."""

from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
FILE = ROOT / "VERSION"


def validate(text):
    if not re.fullmatch(r"(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}(?:-[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)?", text, re.ASCII) or len(text) > 100:
        raise SystemExit("Expected a version such as 1.2.3 or 1.2.3-rc.1")
    return text


def guide(path):
    """Update installation examples while leaving historical version notes intact."""
    data = path.read_text(encoding="utf8")
    for prefix in ("# RootBeat Agent ", "rootbeat-hub-", "rootbeat-agent-", "web/rootbeat/v"):
        data = data.replace(prefix + "0.2.0", prefix + version)
    return data.encode()


def stage(component, target):
    """Expand version literals only in temporary Rattle inputs."""
    source = ROOT / ("hub/src" if component == "hub" else "src")
    files = list(source.glob("*.rt"))
    if component == "hub":
        files.append(ROOT / "src/memory.rt")
    target.mkdir(parents=True, exist_ok=True)
    for path in files:
        data = path.read_text(encoding="utf8").replace("@ROOTBEAT_VERSION@", version)
        (target / path.name).write_text(data, encoding="utf8", newline="\n")


version = validate(FILE.read_text(encoding="ascii").strip())
if __name__ == "__main__":
    match sys.argv[1:]:
        case ["--release", tag]:
            version = validate(tag.removeprefix("v"))
            FILE.write_text(version + "\n", encoding="ascii", newline="\n")
            print(version)
        case ["--stage", "hub" | "agent" as component, folder]:
            stage(component, Path(folder))
        case []:
            print(version)
        case _:
            raise SystemExit("Use --release TAG or --stage {hub,agent} OUTPUT")
