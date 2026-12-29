#!/bin/bash
# Build from a clean checkout. No registry credentials or production settings.
set -euo pipefail
cd "$(dirname "$0")"/..
export ROOTBEAT_SITE=https://rootbeat.example.com
export PYTHONDONTWRITEBYTECODE=1
bash tests/check.sh
bash tools/fetch.sh
bash tools/deps.sh
bash tools/tls.sh
bash tools/build.sh all
python3 tools/package.py
bash hub/tools/deps.sh
bash hub/tools/build.sh all
python3 hub/tools/web.py
for app in admin default quartz; do npm --prefix "web/$app" run lint; done
python3 hub/tools/package.py
python3 tests/docs.py --archives
bash tests/archive.sh
bash hub/tests/archive.sh
python3 hub/tests/integration.py amd64
python3 hub/tests/integration.py arm64
# Hosted Ubuntu restricts unprivileged UID mapping. Keep the dedicated
# mount, user and network namespaces and the installer's isolation checks.
python3 tests/installer.py "$@"
