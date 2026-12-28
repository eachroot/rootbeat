#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .tools
cd .tools
get() {
  if ! echo "$2  $1" | sha256sum -c --status 2>/dev/null; then
    curl -fLsS --retry 3 --connect-timeout 15 --max-time 360 -o "$1.tmp" "$3"
    echo "$2  $1.tmp" | sha256sum -c -
    mv "$1.tmp" "$1"
  fi
}
get zig.whl 806316453d1ede7174ed3fefb8e5348154629089c3bb5fe812dfd0e172fac130 https://files.pythonhosted.org/packages/db/81/f9f5c7fd68d80b8edff2a641a1c95ac4125356387d298374227040b8e1e8/ziglang-0.15.2-py3-none-manylinux_2_12_x86_64.manylinux2010_x86_64.musllinux_1_1_x86_64.whl &
z=$!
get mbed.tar.bz2 bc54b818e87f49c0b3281dd85d24adaede0e63b4e822e3fbd49c005a38b9595b https://github.com/Mbed-TLS/mbedtls/releases/download/mbedtls-3.6.8/mbedtls-3.6.8.tar.bz2 &
m=$!
work=${MONITOR_BUILD:-$HOME/.cache/monitor-r/0.1.29}
mkdir -p "$work"
if [ ! -d "$work/toolchain" ]; then
  mkdir -p "$work/toolchain"
  tar xf rattle.tar.gz --no-same-owner -C "$work/toolchain"
fi
t=$work/toolchain
bash "$t/mir-llvm/library.sh" --rattle "$t/bin/rattle" --sources "$t/rattle" --mode release --output "$work/stdlib" &
b=$!
wait "$m"
mkdir -p "$work/mbed"
python3 -c 'import sys,bz2,shutil;shutil.copyfileobj(bz2.open("mbed.tar.bz2"),sys.stdout.buffer)' | tar xf - --strip-components=1 -C "$work/mbed" --no-same-owner
wait "$z"
python3 -m zipfile -e zig.whl "$work"
chmod +x "$work/ziglang/zig"
"$work/ziglang/zig" version
wait "$b"
ls "$work/stdlib"
