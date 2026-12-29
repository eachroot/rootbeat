#!/bin/bash
# Extract only this workspace's allowlisted package; never use a live database.
set -euo pipefail
cd "$(dirname "$0")"/../..
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
(cd hub/dist && sha256sum --check --quiet SHA256SUMS)
version=$(cat VERSION)
tar -xzf "hub/dist/rootbeat-hub-${version}-linux.tar.gz" -C "$dir"
pkg=$dir/rootbeat-hub-${version}
(cd "$pkg" && sha256sum --check --quiet SHA256SUMS)
"$pkg/start.sh" --version | grep -Fx "rootbeat-hub ${version}"
for arch in amd64 arm64; do
  cmp "$pkg/rootbeat-hub-linux-$arch" "hub/dist/rootbeat-hub-linux-$arch"
  cmp "$pkg/web/rootbeat/v${version}/rootbeat-agent-linux-$arch" "dist/rootbeat-agent-linux-$arch"
done
work=${ROOTBEAT_BUILD:-$HOME/.cache/rootbeat/0.1.29}
qemu=${QEMU_AARCH64:-$(command -v qemu-aarch64-static || command -v qemu-aarch64 || printf '%s' "$work/qemu/usr/bin/qemu-aarch64-static")}
"$qemu" "$pkg/rootbeat-hub-linux-arm64" --version | grep -Fx "rootbeat-hub ${version}"
cmp .build/hub/web/admin/index.html "$pkg/web/admin/index.html"
cmp web/quartz/dist/index.html "$pkg/web/quartz/index.html"
cmp web/quartz/LICENSE "$pkg/licenses/quartz-LICENSE.txt"
cmp web/quartz/LICENSE "$pkg/web/admin/rootbeat/assets/quartz-LICENSE.txt"
cmp .build/hub/web/rootbeat/install.sh "$pkg/web/rootbeat/install.sh"
cmp hub/deploy/nginx.conf "$pkg/nginx/rootbeat.example.conf"
for file in docs/protocol.md docs/performance.md docs/single-node.md; do
  cmp "$file" "$pkg/$file"
done
for guide in USAGE.md USAGE.zh-CN.md; do
  grep -Fxq "# RootBeat Agent $version" "$pkg/$guide"
  grep -Fq "rootbeat-agent-$version-linux.tar.gz" "$pkg/$guide"
  grep -Fq "web/rootbeat/v$version/" "$pkg/$guide"
done
test "$(find "$pkg/nginx" -type f | wc -l)" -eq 1
grep -Fq 'rootbeat-fail2ban.timer' "$pkg/web/rootbeat/install.sh"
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
