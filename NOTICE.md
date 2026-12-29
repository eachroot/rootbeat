# Licenses and notices

**English** · [简体中文](NOTICE.zh-CN.md)

The [MIT license](LICENSE) covers the original RootBeat Hub, Agent, web code and documentation. Third-party code keeps its own notices. Both offline archives include the project `LICENSE` and a `licenses/` directory. The dashboard serves the Agent notices at `/rootbeat/v0.3.5/LICENSES.txt`.

## Hub networking

The Linux listener, event loop and file responses live in [network.c](hub/src/network.c). [PicoHTTPParser](https://github.com/h2o/picohttpparser/blob/dd573d8fa9264c646a400e96ce9f07dea6f156e4/picohttpparser.h) parses HTTP under its MIT option. [wslay 1.1.1](https://github.com/tatsuhiro-t/wslay/blob/c9a84aa6df8512584c77c8cd15be9536b89c35aa/COPYING) handles WebSocket framing under MIT. The Hub archive includes the notices for both libraries and the UTF-8 decoder in wslay. [Build inputs and checksums](hub/tools/deps.sh) pin the source revisions.

## Other components

| Component | Attribution or build input |
| --- | --- |
| Database schema and dashboard | [Schema MIT notice](licenses/monitor-MIT.txt) · [Dashboard MIT notice](web/admin/LICENSE) |
| Agent | [MIT notice](licenses/monitor-agent-MIT.txt) |
| Status pages | [Default theme](web/default/LICENSE) · [Emerald](licenses/emerald-LICENSE.txt) · [Quartz](web/quartz/LICENSE) |
| Danger / Rattle, Zig, musl and Mbed TLS | [Toolchain](tools/fetch.sh) · [Agent dependencies](tools/deps.sh) |
| SQLite and Argon2 | [Hub dependencies](hub/tools/deps.sh) |
| Frontend packages | [Admin](web/admin/package-lock.json) · [Default](web/default/package-lock.json) · [Emerald](web/emerald/package-lock.json) · [Quartz](web/quartz/package-lock.json) |

Keep the applicable notices with redistributed files. Use the notices and build inputs matching the exact revision you distribute. Earlier artifacts retain their original terms.
