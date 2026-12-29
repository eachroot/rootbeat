# Build and test

**English** · [简体中文](build.zh-CN.md)

Build on x86_64 Linux or WSL2. Install Git, Bash, curl, tar, Make, Python 3.12, Node.js 24, npm, file and binutils. The Rattle sources use the Rust dialect. Danger 0.1.29 emits LLVM IR and Zig 0.15.2 cross-compiles and statically links the binaries. The initial build needs network access. Downloads go to `.tools/`. Set `ROOTBEAT_BUILD` to use a separate absolute build directory.

```bash
# Clone the default branch
git clone https://github.com/eachroot/rootbeat.git
cd rootbeat

# Build the Agent for both Linux architectures
bash tools/fetch.sh
bash tools/deps.sh
bash tools/tls.sh
bash tools/build.sh all
python3 -B tools/package.py

# Use your own HTTPS origin for deployment
export ROOTBEAT_SITE=https://rootbeat.example.com
bash hub/tools/deps.sh
bash hub/tools/build.sh all
python3 -B hub/tools/web.py
python3 -B hub/tools/package.py
```

| Output | Contents |
| --- | --- |
| `dist/rootbeat-agent-0.3.5-linux.tar.gz` | Agent, offline installer and systemd unit |
| `hub/dist/rootbeat-hub-0.3.5-linux.tar.gz` | Hub, dashboard, status pages, Agents for both architectures, installer and proxy example |

Each output directory has a `SHA256SUMS` file. The installer embeds `ROOTBEAT_SITE`. It must match the Hub's runtime `--site`. To change the domain, rerun the last two Python commands. Recompile the Hub as well if you edit theme metadata.

Follow the [Hub deployment guide](../hub/README.md) and then [connect an Agent](../USAGE.md).

## Verification

Run `bash tests/check.sh` for a quick documentation, shell syntax and SQLite check before building.

Run from the repository root. These tests use locally built programs, temporary databases, random credentials and loopback traffic. Install OpenSSL and `qemu-aarch64-static` or `qemu-aarch64`. Set `QEMU_AARCH64` for a custom emulator path. The installer and network tests use iproute2, util-linux and user namespaces. The interface tests need virtual network devices. The installer test simulates systemd and requires a panel built with `ROOTBEAT_SITE=https://rootbeat.example.com`.

```bash
python3 -B tests/docs.py --archives
bash tests/archive.sh
bash tests/run.sh 0 --probes
python3 -B tests/payload.py
python3 -B tests/ws.py
python3 -B tests/installer.py
python3 -B hub/tests/integration.py amd64 --soak
python3 -B hub/tests/integration.py arm64
bash hub/tests/archive.sh
python3 -B hub/tests/telemetry.py
python3 -B hub/tests/flush_bench.py --runs 7
python3 -B tests/topology.py
python3 -B tests/single_node.py --modes tls --seconds 65 --runs 3
```

The [collector](../src/collect.rt) and [Agent connection](../src/ws.rt) produce reports. On the Hub, see [connection handling](../hub/src/live.rt), [sample validation](../hub/sql/sample.sql), [periodic writes](../hub/sql/flush.sql) and [history queries](../hub/sql/history.sql). The [independent client](../hub/tests/wire.py) exercises the protocol boundaries.
