# Changelog

**English** · [简体中文](CHANGELOG.zh-CN.md)

## 0.3.5

- Quartz joins Default and Emerald as a built-in status theme. Compare CPU, memory and disk usage with circular gauges, switch between cards and a sortable list, or hide the status overview.
- To use Quartz, open **Themes → Quartz → Activate** in the admin panel and refresh the status page. Upgrading keeps your current theme and its settings.

## 0.3.4

- Search the default dashboard by node name, country code, group, OS or architecture. Press `/` or `Ctrl/⌘ + K` to focus search and `Esc` to clear it.
- A compact status bar separates offline, high-load and newly registered nodes. Node cards show the last 30 live CPU readings, held in the browser.

## 0.3.3

- The default theme uses a paper-and-ink palette, compact resource bars and aligned history charts. Hover over a chart to compare the same point in time across metrics.
- In the desktop list, click CPU, memory, disk or network speed to sort highest first. Click again for lowest first, then once more to restore the default order. Nodes without live readings stay at the bottom while sorting.

## 0.3.2

- The refreshed default theme puts offline and busy nodes first. Filter to nodes that need attention or switch between card and list views. The browser remembers your view.
- Both status themes and the admin list now show SSH bans per node when the Agent detects an active Fail2Ban SSH jail. Visitors see masked IPs. The separate Nginx card is retired. Upgrade the Hub and web assets before the Agents.

## 0.3.1

- Added the RootBeat logo to both status themes, the admin panel and the sign-in page. Custom site icons still take precedence.
- Added a fallback favicon for the default theme and kept the site name visible on narrow screens.

## 0.3.0

- Renamed the Hub, Agent, dashboard, systemd service and archives to RootBeat.
- Added a non-root Hub image and a [GitHub Actions workflow](docs/docker.md) for publishing AMD64 and ARM64 together on GitHub Releases.
- The admin panel, Default and Emerald themes, and optional SSH blocklist support English and Simplified Chinese. The header lets you follow browser preferences or save a language for this site.
- The Hub uses Linux sockets, PicoHTTPParser and wslay for HTTP, WebSocket delivery and downloads. Agent settings use the `ROOTBEAT_` prefix. Rebuild Hub dependencies before compiling.
- Original EachRoot code and documentation are under [MIT](LICENSE). Both offline packages include English and Simplified Chinese guides and license files.
- Transport tests cover split and chunked requests, concurrent downloads and control frames between WebSocket fragments.

## 0.2.0

These two builds share a version number. [Check the running Agent](USAGE.md#update-an-installed-agent) against the SHA-256 digest from the intended package.

### 2026-12-28 · Single-node optimization · [26f9f4c](https://github.com/eachroot/rootbeat/commit/26f9f4c00d45ec4c6d8344830c617e049fc8a065)

The default interval remains one second. The protocol, node tokens and persistent database schema are unchanged. No new settings are needed.

- **Agent** reuses Linux counter files and refreshes device lists when interfaces or mounts change. In the unattended TLS test, reads fell from 28.54 to 9.68 per second and RSS from 788 to 720 KiB. The change uses more file descriptors and an extra 8 KiB of anonymous memory.
- **Hub** stores parsed metrics for reuse by traffic accounting and history. Unattended RSS fell from 2,004 to 1,432 KiB. With one administrator watching, CPU dropped from 0.0571% to 0.0376% of one core.
- **Tests** cover interface changes, day and month boundaries, concurrent public and admin views, reconnection and recovery. The [benchmark](docs/single-node.md) covers three 65-second AMD64 runs per scenario.

### 2026-12-28 · Protocol and builds · [2b0b2d1](https://github.com/eachroot/rootbeat/commit/2b0b2d16b007bf4904eb27116122d9b5e06e642b)

- Hub and Agent default to [RootBeat v1](docs/protocol.md). The first sample includes a complete baseline. Later samples resend it only on change. The Hub validates every sequence number.
- The dashboard, default status page and Emerald build from this repository. The dashboard installs Linux AMD64 and ARM64 Agents.
- The Hub tracks each node's newest sample to avoid repeated scans. The [SQL benchmark](docs/performance.md) measures insertion, within-minute writes and minute rollover separately.
