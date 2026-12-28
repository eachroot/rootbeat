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
get rattle.tar.gz 9410b7da1d9b74faa9c30b47b33924096895627da3c6f5d6cce5254e5d6990b2 https://github.com/JackDanger/danger/releases/download/v0.1.29/danger-rattle-0.1.29-x86_64-unknown-linux-gnu.tar.gz
