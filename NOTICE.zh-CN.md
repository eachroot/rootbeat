# 许可证与版权声明

[English](NOTICE.md) · **简体中文**

RootBeat 的原创 Hub、Agent、前端代码和文档均按 [MIT 许可证](LICENSE)发布。第三方代码保留各自的版权和许可。两个离线包均包含项目 `LICENSE` 和 `licenses/` 目录，面板还通过 `/rootbeat/v0.3.5/LICENSES.txt` 提供 Agent 的许可声明。

## Hub 网络层

[network.c](hub/src/network.c) 实现 Linux 监听、事件循环和文件响应。[PicoHTTPParser](https://github.com/h2o/picohttpparser/blob/dd573d8fa9264c646a400e96ce9f07dea6f156e4/picohttpparser.h) 负责 HTTP 解析，采用其 MIT 许可选项。[wslay 1.1.1](https://github.com/tatsuhiro-t/wslay/blob/c9a84aa6df8512584c77c8cd15be9536b89c35aa/COPYING) 负责 WebSocket 帧处理，采用 MIT 许可。Hub 离线包包含这两个库和 wslay 内 UTF-8 解码器的许可声明。[构建脚本](hub/tools/deps.sh)固定源码版本和校验值。

## 其他组件

| 组件 | 版权声明或构建清单 |
| --- | --- |
| 数据库结构与管理面板 | [数据库 MIT 声明](licenses/monitor-MIT.txt) · [面板 MIT 声明](web/admin/LICENSE) |
| Agent | [MIT 声明](licenses/monitor-agent-MIT.txt) |
| 状态页 | [默认主题](web/default/LICENSE) · [Emerald](licenses/emerald-LICENSE.txt) · [Quartz](web/quartz/LICENSE) |
| Danger / Rattle、Zig、musl、Mbed TLS | [工具链](tools/fetch.sh) · [Agent 依赖](tools/deps.sh) |
| SQLite 和 Argon2 | [Hub 依赖](hub/tools/deps.sh) |
| 前端依赖 | [管理面板](web/admin/package-lock.json) · [默认主题](web/default/package-lock.json) · [Emerald](web/emerald/package-lock.json) · [Quartz](web/quartz/package-lock.json) |

再分发时请随附适用的声明，按所分发的具体提交核对依赖和授权。历史构建产物沿用构建时的许可。
