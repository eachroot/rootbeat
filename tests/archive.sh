#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"/../dist
sha256sum -c SHA256SUMS
python3 - <<'PY'
import subprocess, tarfile, tempfile
from pathlib import Path
version = Path("../VERSION").read_text().strip()
with tempfile.TemporaryDirectory() as d:
    with tarfile.open(f"rootbeat-agent-{version}-linux.tar.gz") as f:
        assert all(x.isfile() and not x.name.startswith("/") and ".." not in x.name for x in f)
        f.extractall(d,filter="data")
    root=Path(d)/f"rootbeat-agent-{version}"
    for suffix in ("timer", "service"):
        unit = "rootbeat-fail2ban." + suffix
        assert (root/unit).read_bytes() == (Path("../deploy")/unit).read_bytes()
    assert (root/"docs/protocol.md").read_bytes() == Path("../docs/protocol.md").read_bytes()
    p=subprocess.run(["bash","install.sh","--check"],cwd=root,stdout=subprocess.PIPE,text=True,check=True)
    print("packaged installer:",p.stdout.strip().splitlines()[-1])
    for arch in ("amd64","arm64"):
        prog=root/("rootbeat-agent-linux-"+arch)
        assert prog.read_bytes()==Path(prog.name).read_bytes()
        assert 'INTERP' not in subprocess.check_output(["readelf","-l",prog],text=True)
        print("verified static ELF:",arch)
PY
for s in ../tools/*.sh ../deploy/*.sh ../tests/*.sh; do bash -n "$s";done
