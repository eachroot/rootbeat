# 第三方组件与来源

EachRoot Monitor 独立维护协议、部署说明和构建流程。以下列出代码和资源的来源与许可。构建时下载的组件按各自的许可提供，离线包的 `licenses/` 目录包含相应声明。

| 组件 | 使用范围 | 来源和声明 |
| --- | --- | --- |
| monitor-probe/monitor v1.6.1 | 数据库结构与管理面板的初始代码 | [项目](https://github.com/monitor-probe/monitor/tree/v1.6.1) · [MIT 声明](licenses/monitor-MIT.txt) |
| monitor-probe/agent v1.3.1 | 早期版本采集字段参考 | [项目](https://github.com/monitor-probe/agent/tree/v1.3.1) · [MIT 声明](licenses/monitor-agent-MIT.txt) |
| Monitor 默认主题 v1.5.0 | 状态页 | [MIT 声明](web/default/LICENSE) |
| Emerald v1.0.9 | 可选状态页 | [项目](https://github.com/binaryu/monitor-theme-emerald/tree/v1.0.9) · [MIT 声明](licenses/emerald-LICENSE.txt) |
| Danger / Rattle、Zig、musl、Mbed TLS | 编译器、运行时和传输层 | [工具链下载](tools/fetch.sh) · [构建依赖](tools/deps.sh) |
| SQLite、Argon2、Mongoose | Hub 存储、密码散列与网络接口 | [依赖版本与校验值](hub/tools/deps.sh) |

Hub 构建会链接 Mongoose 7.24。该组件提供 GPLv2 或商业许可，详见 [Mongoose 许可文件](https://github.com/cesanta/mongoose/blob/7.24/LICENSE)。本仓库提供源码，不附预编译的 Hub 或 Agent。
