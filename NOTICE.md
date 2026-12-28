# 第三方许可证

离线包内的许可证和版权声明位于 `licenses/` 目录。

| 组件 | 许可证与依赖清单 |
| --- | --- |
| 数据库结构与管理面板 | [数据库 MIT 声明](licenses/monitor-MIT.txt) · [面板 MIT 声明](web/admin/LICENSE) |
| Agent | [MIT 声明](licenses/monitor-agent-MIT.txt) |
| 状态页 | [默认主题 MIT 声明](web/default/LICENSE) · [Emerald MIT 声明](licenses/emerald-LICENSE.txt) |
| Danger / Rattle、Zig、musl、Mbed TLS | [工具链下载](tools/fetch.sh) · [构建依赖](tools/deps.sh) |
| SQLite、Argon2、Mongoose | [依赖版本与校验值](hub/tools/deps.sh) |

Hub 构建会链接 Mongoose 7.24。该组件提供 GPLv2 或商业许可，详见 [Mongoose 许可文件](https://github.com/cesanta/mongoose/blob/7.24/LICENSE)。本仓库提供源码，不附预编译的 Hub 或 Agent。
