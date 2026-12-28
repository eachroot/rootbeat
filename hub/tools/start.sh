#!/bin/sh
# Use the package's web root. Keep data and password paths relative to the caller.
set -eu
base=$(CDPATH='' cd -P "$(dirname "$0")" && pwd)
[ "$(uname -s)" = Linux ] || { echo "Linux required" >&2; exit 1; }
case "$(uname -m)" in
    x86_64|amd64) arch=amd64 ;;
    aarch64|arm64) arch=arm64 ;;
    *) echo "Linux AMD64 or ARM64 required" >&2; exit 1 ;;
esac
umask 077
exec "$base/monitor-r-hub-linux-$arch" --www "$base/web" "$@"
