#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=${ROOTBEAT_BUILD:-$HOME/.cache/rootbeat/0.1.29}
t=$work/toolchain
zig=$work/ziglang/zig
out=$work/out
mkdir -p "$out" dist
stdlib=$work/stdlib
libs=(core os access heap global alloc std)
args=()
mir=()
for name in "${libs[@]}"; do
  p=$stdlib/$name/$name
  args+=(--interface "$p.rti" --codegen-interface "$p.rtc")
  mir+=("$p.rtm")
done
mode=${1:-all}
python3 -B tools/version.py --stage agent "$out/src"
(
cd "$out"
"$t/bin/rattle" mir --crate-name agent --library-crates core,os,access,heap,global,alloc,std --no-debug-assertions agent "${args[@]}" --output agent.rtm src/main.rt
)
[ "$mode" != check ] || exit 0
for target in x86_64 aarch64; do
  if [ "$target" = x86_64 ]; then cpu=x86-64; label=amd64; else cpu=armv8-a; label=arm64; fi
  if [ "$mode" != all ] && [ "$mode" != "$label" ] && [ "$mode" != emit ]; then continue; fi
  name=$out/$target
  "$t/mir-llvm/target/release/mir-llvm" emit --hosted --target "$target" --target-cpu "$cpu" --output "$name.ll" --crate agent "${mir[@]}" "$out/agent.rtm"
  [ "$mode" != emit ] || continue
  opts=(-target "$target-linux-musl" -Oz -g0 -ffunction-sections -fdata-sections)
  "$zig" cc "${opts[@]}" -Wno-override-module -c "$name.ll" -o "$name.o"
  "$zig" cc "${opts[@]}" -fno-stack-protector -c "$t/mir-llvm/runtime/hosted.c" -o "$name.host.o"
  lib=$work/mbed-lto-$target
  "$zig" cc "${opts[@]}" -Wall -Wextra -Werror -I"$lib/include" -c src/platform.c -o "$name.platform.o"
  "$zig" cc "${opts[@]}" -flto -static -s -Wl,--gc-sections "$name.o" "$name.host.o" "$name.platform.o" -L"$lib/library" -lmbedtls -lmbedx509 -lmbedcrypto -o "dist/rootbeat-agent-linux-$label"
  file "dist/rootbeat-agent-linux-$label" || true
done
