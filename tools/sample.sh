#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=${ROOTBEAT_BUILD:-$HOME/.cache/rootbeat/0.1.29}
for arch in amd64 arm64; do
  cmd=()
  if [ "$arch" = arm64 ]; then
    runner=${QEMU_AARCH64:-$(command -v qemu-aarch64-static || command -v qemu-aarch64 || echo "$work/qemu/usr/bin/qemu-aarch64-static")}
    cmd=("$runner")
  fi
  "${cmd[@]}" "dist/rootbeat-agent-linux-$arch" --sample | python3 -c 'import sys,json;
for l in sys.stdin:
 d=json.loads(l)["data"]
 if isinstance(d,list):
  print("sample values",len(d));continue
 print({k:v for k,v in d.items() if k not in ("hostname","ipv4","ipv6","boot_id")})'
done
wc -c dist/*
