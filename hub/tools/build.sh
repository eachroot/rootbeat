#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"/../..
work=${MONITOR_BUILD:-$HOME/.cache/monitor-r/0.1.29}
t=$work/toolchain
zig=$work/ziglang/zig
out=$work/hub
mkdir -p "$out/src" hub/dist
cp hub/src/*.rt "$out/src/"
cp src/memory.rt "$out/src/memory.rt"
python3 -B - "$out/src/sql.rt" <<'PY'
from pathlib import Path
from hub.tools.themes import load_themes
import json
import sys
with open(sys.argv[1],"w") as f:
    print('#![dialect(Rust)]',file=f)
    metadata=json.dumps(load_themes(),ensure_ascii=False,separators=(',',':'))
    assert '"###' not in metadata
    print('pub const THEMES: &str = r###"'+metadata+'"###;',file=f)
    for p in sorted(Path('hub/sql').glob('*.sql')):
        body=p.read_text()
        assert '"###' not in body
        print('pub const '+p.stem.upper()+': &str = r###"'+body+'"###;',file=f)
PY
libs=(core os access heap global alloc std)
args=()
mir=()
for name in "${libs[@]}"; do
  p=$work/stdlib/$name/$name
  args+=(--interface "$p.rti" --codegen-interface "$p.rtc")
  mir+=("$p.rtm")
done
mode=${1:-all}
"$t/bin/rattle" mir --crate-name hub --library-crates core,os,access,heap,global,alloc,std --no-debug-assertions hub "${args[@]}" --output "$out/hub.rtm" "$out/src/main.rt"
[ "$mode" != check ] || exit 0
for target in x86_64 aarch64; do
  if [ "$target" = x86_64 ]; then cpu=x86-64; label=amd64; else cpu=armv8-a; label=arm64; fi
  if [ "$mode" != all ] && [ "$mode" != "$label" ]; then continue; fi
  name=$out/hub-$target
  "$t/mir-llvm/target/release/mir-llvm" emit --hosted --target "$target" --target-cpu "$cpu" --output "$name.ll" --crate hub "${mir[@]}" "$out/hub.rtm"
  opts=(-target "$target-linux-musl" -Oz -g0 -ffunction-sections -fdata-sections)
  "$zig" cc "${opts[@]}" -Wno-override-module -Wno-pass-failed -c "$name.ll" -o "$name.o"
  "$zig" cc "${opts[@]}" -fno-stack-protector -c "$t/mir-llvm/runtime/hosted.c" -o "$name.host.o"
  lib=$work/mbed-lto-$target
  "$zig" cc "${opts[@]}" -Wall -Wextra -Werror -DMG_ENABLE_LOG=0 -DMG_IO_SIZE=2048 -DMG_MAX_RECV_SIZE=98304 -I"$lib/include" -I"$out/mongoose-7.24" -I"$out/sqlite-amalgamation-3550000" -I"$out/phc-winner-argon2-20190702/include" -c hub/src/native.c -o "$name.native.o"
  "$zig" cc "${opts[@]}" -flto -static -s -Wl,--gc-sections "$name.o" "$name.host.o" "$name.native.o" "$out/$target"/*.o -L"$lib/library" -lmbedcrypto -o "hub/dist/monitor-r-hub-linux-$label"
  file "hub/dist/monitor-r-hub-linux-$label"
done
