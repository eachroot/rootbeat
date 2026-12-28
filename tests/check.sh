#!/bin/bash
# Lightweight source checks. A native build isn't required.
set -euo pipefail
cd "$(dirname "$0")"/..
python3 -B tests/docs.py "$@"
for script in tools/*.sh docker/*.sh deploy/*.sh hub/tools/*.sh tests/*.sh hub/tests/*.sh panel/install.sh.in; do
  bash -n "$script"
done
python3 -B hub/tests/telemetry.py
python3 -B hub/tests/flush_bench.py --nodes 1 100 --runs 2
