# <img src="web/default/public/favicon.svg" width="40" height="40" align="center" alt=""> RootBeat

**English** · [简体中文](README.zh-CN.md)

Self-hosted Linux monitoring for **AMD64 and ARM64**, written in Rattle. One Hub stores history in SQLite and serves the dashboard. An Agent on each monitored machine connects outbound over WebSocket, so the machines need no inbound monitoring port.

[Docker](docs/docker.md) · [Build](docs/build.md) · [Deploy the Hub](hub/README.md) · [Install an Agent](USAGE.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

## What you can monitor

- Track CPU, load, memory, swap, disk usage, network traffic, sockets and process counts. Set an interval from one second to one hour.
- Assign TCP latency checks per node. Inspect history, packet loss and traffic totals across billing periods.
- Keep nodes private or publish selected machines on either status page. Nodes running Fail2Ban can show a masked SSH ban preview.
- Enroll nodes individually or in batches. The dashboard installer selects the Linux architecture and verifies each download.

## Quick start

**Already running a Hub?** Create a private node at `/admin/nodes` and follow the [Agent installation guide](USAGE.md). Keep the generated command private.

**Running Docker?** The [Hub image](docs/docker.md) includes the dashboard, all three themes and the Agent downloads for AMD64 and ARM64. Pull [`eachroot/rootbeat`](https://hub.docker.com/r/eachroot/rootbeat) or build locally.

**Starting from source?** Use an x86_64 Linux or WSL2 build host. One build produces both Linux architectures.

```bash
git clone https://github.com/eachroot/rootbeat.git
cd rootbeat
```

1. [Build the archives](docs/build.md). Set `ROOTBEAT_SITE` to the HTTPS origin you plan to use.
2. [Start the Hub](hub/README.md) with a persistent database and the same origin in `--site`. Configure the reverse proxy and check `/healthz`.
3. [Install the Agent](USAGE.md) and confirm that uptime increases. Check history after the next minute boundary.

## Single-node footprint

One Agent, one Hub, TLS, one sample per second, no viewer and no extra TCP probes. The latest local test measured **2.10 MiB combined RSS**.

| Process | Resident memory | CPU, one logical core |
| --- | ---: | ---: |
| Agent | 720 KiB | 0.0421% |
| Hub | 1,432 KiB | 0.0434% |

Medians of three 65-second runs on native AMD64 under WSL2, excluding the proxy and browser. ARM64 was functionally tested under QEMU. See [all results and limitations](docs/single-node.md) and the [SQL experiments](docs/performance.md).

## Architecture and limits

The [Agent](src/main.rt) reports over [RootBeat v1](docs/protocol.md). The [Hub](hub/src/main.rt) uses a single [Linux event loop](hub/src/network.c) with PicoHTTPParser and wslay. The [dashboard and themes](web) build from this repository.

For circular CPU, memory and disk gauges, choose **Themes → Quartz → Activate** in the admin panel, then refresh the status page. Each theme keeps its own settings.

The admin panel and all three status themes (Default, Emerald and Quartz) use the first supported language in your browser preferences. Chinese variants use Simplified Chinese. If neither Chinese nor English is listed, the interface uses English. Choose **English**, **简体中文** or **Browser default** in the header. Your browser remembers the choice across pages and tabs on that site. Node names, notes and announcements stay as entered.

Each Hub accepts up to 512 simultaneous connections shared by Agents, browsers and HTTP requests. External notifications, GitHub login and automatic Hub upgrades are unavailable. The Agent reports interface addresses without probing external dual-stack NAT addresses. Test visibility, collection and database recovery before rollout.

## Community and license

[Contribute](CONTRIBUTING.md) · [Report an issue](https://github.com/eachroot/rootbeat/issues/new/choose) · [Report a security concern](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md)

Original RootBeat code and documentation are licensed under [MIT](LICENSE). See [third-party notices](NOTICE.md) for dependencies and bundled components.
