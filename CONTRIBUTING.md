# Contributing to EachRoot Monitor

**English** · [简体中文](CONTRIBUTING.zh-CN.md)

Issues and pull requests in English or Simplified Chinese are welcome. Please follow our [code of conduct](CODE_OF_CONDUCT.md). For a possible vulnerability, use the [security policy](SECURITY.md).

## Where to start

- [Report a bug or request a feature](https://github.com/eachroot/monitor/issues/new/choose). Include the component, commit, Linux architecture and a minimal example with synthetic data.
- [Build both architectures](docs/build.md) for native changes. Use a separate `MONITOR_BUILD` directory per checkout. Build the panel for `https://monitor.example.com` when testing the installer.
- Keep test nodes on loopback. Use a temporary database and disposable credentials. Remove tokens, cookies, hostnames, IP addresses, database dumps and blocklist data from reports.

## Choose checks for the change

Start with `bash tests/check.sh` on Linux. It checks both sets of guides, shell syntax and SQL results without compiling the native binaries. Add `--archives` to verify packaged guides after a build.

| Change | Run from the repository root |
| --- | --- |
| Documentation | `python3 -B tests/docs.py` and, after packaging, `python3 -B tests/docs.py --archives` |
| Reporting or enrollment | `bash tests/run.sh 0 --probes` and `python3 -B tests/installer.py` |
| Hub transport or protocol | `python3 -B hub/tests/integration.py amd64` and `python3 -B hub/tests/integration.py arm64` |
| Traffic or SQL | `python3 -B hub/tests/telemetry.py` and `python3 -B hub/tests/flush_bench.py --runs 3` |
| Dashboard or themes | `python3 -B hub/tools/web.py`, then rebuild and test the Hub archive |

Read the [protocol](docs/protocol.md) before changing the wire format. Pair English `.md` files with `.zh-CN.md` in the same directory and keep examples in sync. For performance claims, report the baseline, run length, sample interval, TLS mode, subscriber count and individual results. Use the [benchmark guide](docs/single-node.md).

## Submit a change

Create a branch from `main` in your fork. Keep the diff focused, include a regression test for a fix and run `git diff --check`. Open a pull request against `main` with a short explanation of user impact, tests run, and any migration or rollback steps. Leave generated files and local configuration out of the diff.

Contribute only material you have permission to share under the [MIT license](LICENSE). Preserve third-party notices and update [the dependency list](NOTICE.md) when introducing libraries.
