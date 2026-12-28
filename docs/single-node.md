# Single-node benchmarks

**English** · [简体中文](single-node.zh-CN.md)

## Hub network change

These runs compare `0e3b479` with the Linux poll, PicoHTTPParser and wslay implementation in `5cc5b26`. Both groups ran the **same Agent executable**. Each TLS scenario used three paired 65-second runs on native AMD64 under WSL2 with a one-second interval, no assigned TCP probes and no proxy or browser costs in the numbers. Other local checks overlapped some runs.

| TLS scenario | Process | CPU, one core, before → after | RSS (KiB), before → after |
| --- | --- | ---: | ---: |
| No viewer | Agent | 0.0458% → 0.0421% | 720 → 720 |
| No viewer | Hub | 0.0415% → 0.0434% | 1,432 → 1,432 |
| One admin | Agent | 0.0439% → 0.0379% | 720 → 720 |
| One admin | Hub | 0.0488% → 0.0502% | 1,504 → 1,504 |

Median RSS was unchanged. Hub anonymous memory increased by 20 KiB in both scenarios. Median Hub CPU rose slightly, with mixed results across trials. The unchanged Agent also varied. These runs show no consistent CPU improvement. Each subscriber received 30–32 snapshots per run. The AMD64 Hub binary shrank from 1,066,456 to 1,043,600 bytes and ARM64 from 1,032,296 to 1,014,960 bytes.

Place the two older AMD64 binaries in `./baseline` and run the following command from the new checkout. Omit `--check` because the Agent is unchanged.

```bash
python3 -B tests/single_node.py --baseline ./baseline --modes tls panel --seconds 65 --runs 3
```

## Collection and storage optimizations

One Hub monitored one Agent with one sample per second and no extra TCP probes. The baseline was `2b0b2d1` and the optimized build was `26f9f4c`. Both identified as `0.2.0`, used EachRoot Monitor v1 and had identical metrics and retention settings.

### Results

With TLS and no dashboard viewers, total CPU fell from **0.0809% to 0.0623%** of one logical core and combined RSS fell from **2,788 to 2,148 KiB**. Both reductions were about 23%. With one admin subscriber, CPU fell from 0.1073% to 0.0706% and RSS from 2,804 to 2,224 KiB.

| Scenario | Process | CPU before → after | CPU reduction | RSS before → after (KiB) | RSS reduction |
| --- | --- | ---: | ---: | ---: | ---: |
| TLS, no viewer | Agent | 0.0475% → 0.0336% | 29.3% | 788 → 720 | 8.6% |
| TLS, no viewer | Hub | 0.0328% → 0.0279% | 14.9% | 2,004 → 1,432 | 28.5% |
| TLS, one admin | Agent | 0.0499% → 0.0326% | 34.7% | 788 → 720 | 8.6% |
| TLS, one admin | Hub | 0.0571% → 0.0376% | 34.2% | 2,012 → 1,504 | 25.2% |
| Plain loopback, no viewer | Agent | 0.0546% → 0.0370% | 32.2% | 560 → 492 | 12.1% |
| Plain loopback, no viewer | Hub | 0.0323% → 0.0279% | 13.6% | 2,000 → 1,432 | 28.4% |

CPU is relative to one logical core. RSS means resident set size. Each process row uses its own three-run median. Totals are computed by adding both processes within each run, then taking the median. The sum of the two displayed rows may differ slightly. Scheduling and host load affect small differences.

### Individual trials

The following totals cover TLS without a dashboard subscriber.

| Run | CPU before → after | RSS before → after (KiB) |
| --- | ---: | ---: |
| 1 | 0.0809% → 0.0623% | 2,788 → 2,148 |
| 2 | 0.0765% → 0.0626% | 2,788 → 2,148 |
| 3 | 0.0913% → 0.0533% | 2,792 → 2,152 |

**Workload checks.** Without a viewer the optimized Agent used 0.0278% to 0.0347% of one core. The Hub used 0.0255% to 0.0287%. Agent reads per second fell from 28.54 to 9.68 using `syscr` from `/proc/PID/io`. Each admin viewer in the original comparison received 32 snapshots. Both CPU and RSS were lower for each process in all nine original pairs.

**Memory trade-off.** With TLS and no viewer, anonymous memory rose from 184 to 192 KiB on the Agent and fell from 628 to 444 KiB on the Hub. Most Agent RSS savings came from mapped code and read-only data. The Agent may hold six extra procfs files, a mount watcher and a network event socket. Account for descriptors and kernel memory on constrained hosts.

### Method and limits

- Run native AMD64 on x86_64 Linux under WSL2. Each pair runs concurrently and alternates startup order. Each Hub uses its own temporary SQLite database, random credentials and loopback port. The original three scenarios overlapped in time.
- Allow 3.5 seconds to warm up after connecting and another 0.5 seconds for the viewer. Read `/proc/PID/smaps_rollup` every second for 65 seconds and take the median RSS. CPU uses the change in each thread's `schedstat` runtime divided by elapsed time. Startup, login and TLS handshake peaks are outside the interval.
- A local test proxy terminates TLS. The Agent uses the system CA bundle plus a temporary certificate and checks both trust and hostname. A signed-in `/api/ws` subscriber reads and checks pushes in the viewer scenario. Figures exclude proxy, browser, harness and kernel memory.
- Check online status, sample interval, uptime, metrics, reconnect count and Hub SQL errors. ARM64 functional tests run in QEMU. The tables exclude emulator resource usage. Large histories, frequent virtual interface changes or larger CA bundles may change results.

### Implementation

| Change | Observation and trade-off |
| --- | --- |
| Reuse counter files | Read at offset zero into a reusable 2 KiB buffer. Reopen and read normally on failure or oversized records. Parse only the first line for CPU totals. |
| Cache monitored devices | Refresh on mount or link events and every 60 seconds. Read network counters and disk usage every sample. Rescan invalid mounts. Without notifications, discover affected devices each sample. Cache up to 64 entries per type and keep collecting additional entries. |
| Agent link-time optimization | Enable LTO for Mbed TLS and the final link, keeping certificate validation, ciphers and transport unchanged. Removing unwind tables alone made no measurable RSS difference and was dropped. |
| Hub fixed costs | Compile SQLite with `-Os`, use 24 × 512 bytes for lookaside and 1 KiB temporary pages. Keep persistent page size, write interval and synchronization unchanged. |
| Reuse parsed metrics | Both protocols populate common columns for traffic, history and the dashboard. Reuse intermediate results for single-node traffic. An isolated SQL test reduced traffic accounting from 1002 to 324 virtual machine instructions. |
| Live dashboard | Check public visibility only with visitors. Reuse prepared statements, revalidate sessions and bind visibility on every push. Free the statement after the last subscriber leaves. Increasing the 500 ms polling limit gave inconsistent results, so the limit stayed unchanged. |

## Reproduction

Build both revisions using separate `MONITOR_BUILD` directories. Place the baseline `monitor-r-linux-amd64` and `monitor-r-hub-linux-amd64` in one directory. Run at the candidate repository root on Linux with Python 3.12, OpenSSL, system CA files and readable per-thread scheduling statistics.

```bash
# Measure only the current build
python3 -B tests/single_node.py --modes tls --seconds 65 --runs 3

# Compare collection optimizations in plain, tls and panel modes
python3 -B tests/single_node.py --baseline ./baseline --seconds 65 --runs 3 --check

# Accounting, permissions and device changes
python3 -B hub/tests/telemetry.py
python3 -B hub/tests/integration.py amd64 --soak
python3 -B tests/topology.py
```

`--check` requires lower CPU and RSS medians for both processes and a majority of paired wins. Inspect individual runs when system load varies. The topology test uses separate mount and network namespaces and requires iproute2, util-linux, user namespaces and virtual interfaces.
