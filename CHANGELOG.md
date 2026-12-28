# Changelog

**English** · [简体中文](CHANGELOG.zh-CN.md)

## Unreleased

- The admin panel, Default and Emerald themes, and optional SSH blocklist support English and Simplified Chinese. The header lets you follow browser preferences or save a language for this site.

- The Hub uses Linux sockets, PicoHTTPParser and wslay for HTTP, WebSocket delivery and downloads. The Agent protocol, configuration and persistent database format stay the same. Rebuild Hub dependencies before compiling.
- Original EachRoot code and documentation are under [MIT](LICENSE). Both offline packages include English and Simplified Chinese guides and license files.
- Transport tests cover split and chunked requests, concurrent downloads and control frames between WebSocket fragments.

## 0.2.0

These two builds share a version number. [Check the running Agent](USAGE.md#update-an-installed-agent) against the SHA-256 digest from the intended package.

### 2026-12-28 · Single-node optimization · [26f9f4c](https://github.com/eachroot/monitor/commit/26f9f4c00d45ec4c6d8344830c617e049fc8a065)

The default interval remains one second. The protocol, node tokens and persistent database schema are unchanged. No new settings are needed.

- **Agent** reuses Linux counter files and refreshes device lists when interfaces or mounts change. In the unattended TLS test, reads fell from 28.54 to 9.68 per second and RSS from 788 to 720 KiB. The change uses more file descriptors and an extra 8 KiB of anonymous memory.
- **Hub** stores parsed metrics for reuse by traffic accounting and history. Unattended RSS fell from 2,004 to 1,432 KiB. With one administrator watching, CPU dropped from 0.0571% to 0.0376% of one core.
- **Tests** cover interface changes, day and month boundaries, concurrent public and admin views, reconnection and recovery. The [benchmark](docs/single-node.md) covers three 65-second AMD64 runs per scenario.

**Existing 0.2.0 installations.** Update both the Hub executable and its `web/` directory. Then copy the upgrade command from `/admin/update`. The dashboard can show zero outdated nodes when two builds have the same version. [Verify the installed Agent](USAGE.md).

### 2026-12-28 · Protocol and builds · [2b0b2d1](https://github.com/eachroot/monitor/commit/2b0b2d16b007bf4904eb27116122d9b5e06e642b)

- Hub and Agent default to [EachRoot Monitor v1](docs/protocol.md). The first sample includes a complete baseline. Later samples resend it only on change. The Hub validates every sequence number.
- The dashboard, default status page and Emerald build from this repository. The dashboard installs Linux AMD64 and ARM64 Agents.
- The Hub tracks each node's newest sample to avoid repeated scans. The [SQL benchmark](docs/performance.md) measures insertion, within-minute writes and minute rollover separately.

**Upgrading from 0.1.x.** [Back up and upgrade the Hub](hub/README.md). Verify existing nodes, then [upgrade Agents](USAGE.md) in batches. A newer Agent needs `MONITOR_PROTOCOL=legacy` to connect to an older Hub.
