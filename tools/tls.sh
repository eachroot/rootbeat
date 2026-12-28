#!/bin/bash
set -euo pipefail
work=${ROOTBEAT_BUILD:-$HOME/.cache/rootbeat/0.1.29}
zig=$work/ziglang/zig
cd "$work"
for target in x86_64 aarch64; do
  # Do not mix object archives from previous non-LTO builds with LLVM bitcode.
  lib="mbed-lto-$target"
  if [ -f "$lib/.built" ]; then continue; fi
  mkdir -p "$lib"
  cp -a mbed/. "$lib/"
  (
  cd "$lib"
  make -C library -j6 CC="$zig cc -target $target-linux-musl" AR="$zig ar" CFLAGS="-Oz -flto -ffunction-sections -fdata-sections -g0" libmbedtls.a libmbedx509.a libmbedcrypto.a > "$work/build-$target.log" 2>&1 || { tail -32 "$work/build-$target.log"; exit 1; }
  ls -lh library/*.a
  touch .built
  )
done
