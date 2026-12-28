#!/bin/bash
set -euo pipefail
work=${MONITOR_BUILD:-$HOME/.cache/monitor-r/0.1.29}
zig=$work/ziglang/zig
cd "$work"
for target in x86_64 aarch64; do
  if [ -f "$work/mbed-$target/.built" ]; then continue; fi
  mkdir -p "mbed-$target"
  cp -a mbed/. "mbed-$target/"
  (
  cd "mbed-$target"
  make -C library -j6 CC="$zig cc -target $target-linux-musl" AR="$zig ar" CFLAGS="-Oz -ffunction-sections -fdata-sections -g0" libmbedtls.a libmbedx509.a libmbedcrypto.a > "$work/build-$target.log" 2>&1 || { tail -32 "$work/build-$target.log"; exit 1; }
  ls -lh library/*.a
  touch .built
  )
done
