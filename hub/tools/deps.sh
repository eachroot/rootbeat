#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"/../..
work=${MONITOR_BUILD:-$HOME/.cache/monitor-r/0.1.29}
mkdir -p "$work/hub" .tools
fetch() {
  local f=.tools/$1
  if ! echo "$2  $f" | sha256sum -c --status 2>/dev/null; then
    curl -fLsS --retry 3 --max-time 240 "$3" -o "$f.tmp"
    echo "$2  $f.tmp" | sha256sum -c -
    mv "$f.tmp" "$f"
  fi
}
fetch sqlite-amalgamation.zip c3408626159420e3096ff78825648787eb92e3e1250ecbae1ea096cfeb1fd782 https://sqlite.org/2026/sqlite-amalgamation-3550000.zip
fetch argon2.tar.gz daf972a89577f8772602bf2eb38b6a3dd3d922bf5724d45e7f9589b5e830442c https://codeload.github.com/P-H-C/phc-winner-argon2/tar.gz/refs/tags/20190702
fetch mongoose-7.24.tar.gz 0b21cc2ac2a094600d58f2bd20d42aa21ce88375adefc32af481fe89997285fb https://codeload.github.com/cesanta/mongoose/tar.gz/refs/tags/7.24
fetch default-theme.tar.gz 4b8bdb0464daacddf473cec30056d45a56035ff795f9cc3b388ce26718b946b8 https://github.com/monitor-probe/monitor-theme-default/releases/download/v1.5.0/theme.tar.gz
fetch emerald-1.0.9.tar.gz a9f51616c8e650720dc12f9933dfcbeaf478211779818f30779ffde8fc3eb670 https://github.com/binaryu/monitor-theme-emerald/releases/download/v1.0.9/theme.tar.gz
dir=$work/hub
python3 -m zipfile -e .tools/sqlite-amalgamation.zip "$dir"
tar xf .tools/argon2.tar.gz -C "$dir" --no-same-owner
tar xf .tools/mongoose-7.24.tar.gz -C "$dir" --no-same-owner mongoose-7.24/{mongoose.c,mongoose.h,LICENSE}
cd "$dir"
argon=phc-winner-argon2-20190702
zig=$work/ziglang/zig
for arch in x86_64 aarch64; do
  mkdir -p "$arch"
  opts=(-target "$arch-linux-musl" -O2 -g0 -ffunction-sections -fdata-sections -fvisibility=hidden)
  (
    "$zig" cc "${opts[@]}" -DSQLITE_OMIT_LOAD_EXTENSION -DSQLITE_THREADSAFE=0 -DSQLITE_DQS=0 -DSQLITE_TEMP_STORE=2 -DSQLITE_DEFAULT_MEMSTATUS=0 -DSQLITE_DEFAULT_FOREIGN_KEYS=1 -c sqlite-amalgamation-3550000/sqlite3.c -o "$arch/sqlite3.o"
  ) >"$arch/sqlite.log" 2>&1 &
  s=$!
  (
    "$zig" cc "${opts[@]}" -DMG_ENABLE_LOG=0 -DMG_IO_SIZE=2048 -DMG_MAX_RECV_SIZE=98304 -c mongoose-7.24/mongoose.c -o "$arch/mongoose.o"
    for lib in argon2 core encoding ref blake2/blake2b; do
      "$zig" cc "${opts[@]}" -DARGON2_NO_THREADS -I"$argon/include" -I"$argon/src" -c "$argon/src/$lib.c" -o "$arch/${lib##*/}.o"
    done
  ) >"$arch/lib.log" 2>&1 &
  l=$!
  wait "$l" || { tail -22 "$arch/lib.log"; exit 1; }
  echo "$arch WebSocket + Argon2 ready"
  wait "$s" || { tail -22 "$arch/sqlite.log"; exit 1; }
  echo "$arch SQLite ready"
done
