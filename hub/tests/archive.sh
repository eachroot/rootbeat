#!/bin/bash
# Extract only this workspace's allowlisted package; never use a live database.
set -euo pipefail
cd "$(dirname "$0")"/../..
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
(cd hub/dist && sha256sum --check --quiet SHA256SUMS)
tar -xzf hub/dist/monitor-r-hub-0.2.0-linux.tar.gz -C "$dir"
pkg=$dir/monitor-r-hub-0.2.0
(cd "$pkg" && sha256sum --check --quiet SHA256SUMS)
"$pkg/start.sh" --version | grep -Fx "monitor-r-hub 0.2.0"
for arch in amd64 arm64; do
  cmp "$pkg/monitor-r-hub-linux-$arch" "hub/dist/monitor-r-hub-linux-$arch"
  cmp "$pkg/web/rattle/v0.2.0/monitor-r-linux-$arch" "dist/monitor-r-linux-$arch"
done
work=${MONITOR_BUILD:-$HOME/.cache/monitor-r/0.1.29}
qemu=${QEMU_AARCH64:-$(command -v qemu-aarch64-static || command -v qemu-aarch64 || printf '%s' "$work/qemu/usr/bin/qemu-aarch64-static")}
"$qemu" "$pkg/monitor-r-hub-linux-arm64" --version | grep -Fx "monitor-r-hub 0.2.0"
cmp .build/hub/web/admin/index.html "$pkg/web/admin/index.html"
cmp .build/hub/web/rattle/install.sh "$pkg/web/rattle/install.sh"
cmp hub/deploy/nginx.conf "$pkg/nginx/monitor.example.conf"
for file in USAGE.md docs/protocol.md docs/performance.md docs/single-node.md; do
  cmp "$file" "$pkg/$file"
done
for name in auth.inc locations.inc nocache.inc card.js card.css; do
  cmp "hub/ui/monitor-ssh/$name" "$pkg/nginx/monitor-r-ui/$name"
done
test "$(find "$pkg/nginx" -type f | wc -l)" -eq 6
python3 -I - "$pkg" "$dir" <<'PY'
from pathlib import Path
import sys, secrets, subprocess, socket, time, http.client
pkg,dir=map(Path,sys.argv[1:])
(dir/"seed").write_text(secrets.token_hex(16))
with socket.socket() as s:
    s.bind(("127.0.0.1",0))
    port=s.getsockname()[1]
p=subprocess.Popen([pkg/"start.sh","--site","https://localhost.test",
    "--listen",f"127.0.0.1:{port}","--db","test.db","--init-password-file","seed"],cwd=dir)
try:
    for _ in range(70):
        assert p.poll() is None
        try:
            c=http.client.HTTPConnection("127.0.0.1",port,timeout=3)
            c.request("GET","/admin/nodes")
            response=c.getresponse()
            assert response.status==200 and response.read()==(pkg/"web/admin/index.html").read_bytes()
            c.close()
            break
        except ConnectionRefusedError:
            time.sleep(0.1)
    else:
        raise AssertionError("offline startup timeout")
finally:
    p.terminate()
    assert p.wait(timeout=6)==0
PY
echo "PASS archive, hashes, versions, standalone startup, panel and both installers"
