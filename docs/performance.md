# 0.2.0 experiments with SQLite and protocol overhead

**English** · [简体中文](performance.zh-CN.md)

These tests used commit `2b0b2d1`. For process CPU and resident memory with one server, see the later [single-node report](single-node.md). It distinguishes loopback HTTP, TLS and a live admin subscriber.

With 500 simulated nodes reporting once a second, a single within-minute flush ran **219.5× faster**. Counting inserts and rollovers, a minute of SQL work ran **19.2× faster**. Insertion costs increased slightly for a single node. These results cannot predict a 100× improvement in total throughput or CPU.

## Hub write path

The baseline transaction from `c26a0df` is preserved in `hub/tests/flush_reference.sql`. It repeatedly scanned the sample table to find the latest timestamp for each active node.

The new temporary `active_samples` table in `hub/sql/runtime.sql` maintains the maximum timestamp per node with an insert trigger. Pending samples restored at startup use the same path. Deleting a node clears its temporary state. `hub/sql/flush.sql` updates active nodes directly. A range ending at the minute boundary lets SQLite use the `reading(ts)` index. The persistent schema stays the same.

### Transaction timings

Values are medians of seven runs in milliseconds. Each simulated node has 45 samples. One test flushes in the current minute. The other advances the clock with the same data to include aggregation and cleanup. Both time `BEGIN IMMEDIATE` through `COMMIT`, excluding inserts.

| Nodes | Within minute, before → after | Speedup | Rollover, before → after | Speedup |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 0.111 → 0.106 | 1.1× | 0.143 → 0.148 | 1.0× |
| 100 | 8.122 → 0.255 | 31.9× | 9.929 → 2.801 | 3.5× |
| 500 | 203.000 → 0.925 | 219.5× | 213.276 → 14.263 | 15.0× |

### Counting index maintenance

Insert 60 samples per node in batches of 15 and flush at seconds 15, 30, 45 and 60. The last transaction includes a rollover. Totals are summed within each run before taking medians, so they may differ from the sum of component medians.

| Nodes | Inserts (ms), before → after | Four flushes (ms), before → after | Total (ms), before → after | Speedup |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 0.067 → 0.117 | 0.411 → 0.425 | 0.478 → 0.535 | 0.9× |
| 100 | 0.654 → 2.911 | 29.876 → 4.337 | 30.535 → 7.248 | 4.2× |
| 500 | 3.007 → 14.799 | 667.428 → 20.406 | 670.686 → 35.002 | 19.2× |

At 500 nodes, maintaining the extra state cost about 11.8 ms and saved about 647 ms in flushes. One node cost an extra 0.057 ms overall. Collection and resident memory matter more for single-node deployments.

### Reproduction and limits

The original x86_64 Linux run used WSL2, Python 3.12 and SQLite 3.55.0. Python loaded a shared library built from the same SQLite sources as the Hub. The script prints the actual version. System SQLite and compile options can change query plans.

```bash
python3 -B hub/tests/flush_bench.py --nodes 1 100 500 --samples 45 --runs 7
```

- Each pair starts with fresh in-memory databases, foreign keys enabled and temporary tables in memory. The script freezes the SQL clock, skips the warm-up run and alternates execution order. It compares each row in `node`, `traffic`, `metric`, `hub_event`, `reading` and `hub_pending` and checks timestamps and cleanup.
- The simulation includes bulk inserts and complete SQL transactions. It advances a virtual clock. It excludes collection, WebSocket I/O, JSON validation, live state, traffic counter updates, disk sync and dashboard broadcasts.
- The Hub accepts up to 512 concurrent connections shared by Agents, browsers and temporary HTTP requests. A 500-node SQL test is not a concurrent connection capacity guarantee.

## Protocol comparison over loopback HTTP

Two instances of the same 0.2.0 AMD64 Agent used v1 and the legacy protocol. The legacy client also negotiated omission of unchanged fields. Both sampled once per second. System load and numeric widths vary. The 476 KiB figure below came from an early plain HTTP run. For before-and-after comparisons, use the paired rows in the [single-node report](single-node.md).

| Measurement | Legacy | v1 |
| --- | ---: | ---: |
| First sample JSON | 392 B | 221 B |
| Median of the next 11 samples | 239 B | 116 B |
| Median RSS over 60 seconds | 472 KiB | 476 KiB |
| Median PSS over 60 seconds | 280 KiB | 284 KiB |
| CPU over 60 seconds, one core | 0.0483% | 0.0493% |

Fixed-position arrays reduced the measured steady-state JSON payload by **51.5%**. The comparison excludes handshakes, identity messages, control frames, TLS and framing. The clients connected to a local Hub without TCP probes. CPU came from per-thread `schedstat` and memory from `smaps_rollup`. This experiment showed no reduction in Agent CPU or memory.

A separate 65-second integration test used one v1 node, one older node and a local TCP probe. The native AMD64 Hub started at 2028 KiB RSS and ended at 2024 KiB, using 0.0787% of one core. ARM64 used QEMU for functional checks only.

```bash
# Build the Hub, dashboard and both Agents, then run at the repository root
python3 -B tests/payload.py
bash tests/run.sh 60
python3 -B hub/tests/integration.py amd64 --soak
```

## Further measurements

1. **Collection.** Counter file reuse, boot ID caching and mount refresh on change are implemented. Vary process, interface and mount counts on native ARM64 and record CPU, RSS and kernel memory.
2. **Sample processing.** Traffic, history and the dashboard reuse parsed columns. Measure CPU time and p50/p95 latency to the dashboard with 1, 100 and 500 real connections.
3. **Broadcasting.** Measure bytes per second and slow-reader backlog at several visitor counts. Compare snapshots with incremental updates and full resync after reconnect. Keep private and public data separate and apply permission changes immediately.
4. **Minute aggregation.** If rollovers dominate, test per-node running counts, sums and peaks. Compare rounding, restarts, boundaries, clock changes, retention, disk writes and tail latency.
