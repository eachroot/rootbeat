#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .tools
cd .tools
get() {
  if ! echo "$2  $1" | sha256sum -c --status 2>/dev/null; then
    curl -fL -sS --retry 3 --connect-timeout 12 --max-time 240 -o "$1.tmp" "$3"
    echo "$2  $1.tmp" | sha256sum -c -
    mv -f "$1.tmp" "$1"
  fi
}
pids=()
get rattle.tar.gz 9410b7da1d9b74faa9c30b47b33924096895627da3c6f5d6cce5254e5d6990b2 https://github.com/JackDanger/danger/releases/download/v0.1.29/danger-rattle-0.1.29-x86_64-unknown-linux-gnu.tar.gz &
pids+=("$!")
get monitor-agent-aarch64-unknown-linux-musl 47548fcc523a342bb8615956f24038986ab6a0b01e2af49ead56f5a72818c764 https://github.com/monitor-probe/agent/releases/download/v1.3.1/monitor-agent-aarch64-unknown-linux-musl &
pids+=("$!")
get monitor-agent-x86_64-unknown-linux-musl 4eebdf139f8767865c625668bbe7fa5ce0e7e25d76f755f1f0e6ed85b85db515 https://github.com/monitor-probe/agent/releases/download/v1.3.1/monitor-agent-x86_64-unknown-linux-musl &
pids+=("$!")
get monitor-hub-aarch64-unknown-linux-musl fbdb0a4ef65b05fea0c762636df42d4bffa9ac4228f34067c2d9f6a51cc6902a https://github.com/monitor-probe/monitor/releases/download/v1.6.1/monitor-hub-aarch64-unknown-linux-musl &
pids+=("$!")
get monitor-hub-x86_64-unknown-linux-musl 6629e536f7fa9cdb2ad6a27cf74dcb1f7123396e876758f5ccee9055f9870545 https://github.com/monitor-probe/monitor/releases/download/v1.6.1/monitor-hub-x86_64-unknown-linux-musl &
pids+=("$!")
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
if [ "$status" != 0 ]; then exit "$status"; fi
chmod +x monitor-{hub,agent}-{aarch64,x86_64}-unknown-linux-musl
