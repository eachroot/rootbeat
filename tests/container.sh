#!/bin/bash
# Run the actual container entrypoint with private, short-lived state and no network.
set -euo pipefail
image=${1:?Specify the locally built Hub image}
docker run --rm -i --network none --cap-drop=ALL --security-opt=no-new-privileges \
  --tmpfs /run/secrets:rw,noexec,nosuid,size=64k,uid=65532,gid=65532 \
  --entrypoint /bin/sh -e ROOTBEAT_SITE=https://first.example.com "$image" -seu <<'SH'
test "$(id -u)" = 65532
test -w /data
test -s /usr/share/zoneinfo/zone.tab
test -s /opt/rootbeat/LICENSE
test -s /opt/rootbeat/web/quartz/index.html
test -s /opt/rootbeat/licenses/quartz-LICENSE.txt
version=$(rootbeat-hub --version | awk '{print $2}')
umask 077
head -c 24 /dev/urandom | base64 > /run/secrets/initial-password
check() {
    rootbeat-entrypoint &
    hub=$!
    host=http://127.0.0.1:28081
    for i in $(seq 1 60); do
        if wget -qO- "$host/healthz" 2>/dev/null | grep -q '"ok":true'; then break; fi
        kill -0 "$hub"
        sleep 0.2
    done
    wget -qO- "$host/healthz" | grep -q '"service":"rootbeat-hub"'
    wget -qO- "$host/rootbeat/install.sh" | grep -Fqx "site=$ROOTBEAT_SITE"
    wget -qO- "$host/admin/nodes" | grep -q RootBeat
    wget -qO- "$host/" | grep -q RootBeat
    for arch in amd64 arm64; do
        path="/rootbeat/v$version/rootbeat-agent-linux-$arch"
        wget -qO- "$host$path" | cmp - "/opt/rootbeat/web$path"
    done
    test -s /data/rootbeat.db
    kill -TERM "$hub"
    wait "$hub" || :
}
check
: > /run/secrets/initial-password
export ROOTBEAT_SITE=https://second.example.net:8443
check
if ROOTBEAT_SITE='https://bad.example/path' rootbeat-entrypoint; then exit 1; fi
echo "PASS RootBeat $version container, restart, origin change and both Agent downloads"
SH
