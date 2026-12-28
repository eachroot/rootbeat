#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"/../..
work=${ROOTBEAT_BUILD:-$HOME/.cache/rootbeat/0.1.29}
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
fetch picohttpparser.tar.gz 242e0de712cbaf326a507028101916ab8310b34fd4eef112339c71fcbb02a753 https://codeload.github.com/h2o/picohttpparser/tar.gz/dd573d8fa9264c646a400e96ce9f07dea6f156e4
fetch wslay.tar.gz 1f52b66cb429b3d8c143c38464efe6cdd777b9a063113f2ec5926f79fd2ee3a9 https://codeload.github.com/tatsuhiro-t/wslay/tar.gz/c9a84aa6df8512584c77c8cd15be9536b89c35aa
dir=$work/hub
python3 -m zipfile -e .tools/sqlite-amalgamation.zip "$dir"
tar xf .tools/argon2.tar.gz -C "$dir" --no-same-owner
for lib in picohttpparser wslay; do
  mkdir -p "$dir/$lib"
  tar xf ".tools/$lib.tar.gz" -C "$dir/$lib" --strip-components=1 --no-same-owner
done
cd "$dir"
sed 's/@PACKAGE_VERSION@/1.1.1/g' wslay/lib/includes/wslay/wslayver.h.in >wslay/lib/includes/wslay/wslayver.h
argon=phc-winner-argon2-20190702
zig=$work/ziglang/zig
for arch in x86_64 aarch64; do
  mkdir -p "$arch"
  opts=(-target "$arch-linux-musl" -O2 -g0 -ffunction-sections -fdata-sections -fvisibility=hidden)
  (
    # Keep SQLite's instruction footprint small on single-node instances.
    "$zig" cc "${opts[@]}" -Os -DSQLITE_OMIT_LOAD_EXTENSION -DSQLITE_THREADSAFE=0 -DSQLITE_DQS=0 -DSQLITE_TEMP_STORE=2 -DSQLITE_DEFAULT_MEMSTATUS=0 -DSQLITE_DEFAULT_FOREIGN_KEYS=1 -c sqlite-amalgamation-3550000/sqlite3.c -o "$arch/sqlite3.o"
  ) >"$arch/sqlite.log" 2>&1 &
  s=$!
  (
    "$zig" cc "${opts[@]}" -Os -c picohttpparser/picohttpparser.c -o "$arch/picohttpparser.o"
    for part in event frame net queue; do
      "$zig" cc "${opts[@]}" -Os -DHAVE_ARPA_INET_H -Iwslay/lib/includes -c "wslay/lib/wslay_$part.c" -o "$arch/wslay_$part.o"
    done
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
