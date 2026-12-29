# <img src="web/default/public/favicon.svg" width="40" height="40" align="center" alt=""> RootBeat

[English](README.md) · **简体中文**

用 Rattle 编写的自托管 Linux 监控系统，支持 **AMD64 和 ARM64**。部署一个 Hub 即可提供管理面板和 SQLite 历史记录。每台受监控的机器运行一个 Agent，主动通过 WebSocket 连接 Hub，无需开放监控入站端口。

[Docker](docs/docker.zh-CN.md) · [构建](docs/build.zh-CN.md) · [部署 Hub](hub/README.zh-CN.md) · [安装 Agent](USAGE.zh-CN.md) · [更新说明](CHANGELOG.zh-CN.md) · [MIT 许可证](LICENSE)

## 监控能力

- 采集 CPU、负载、内存、交换区、磁盘、网络流量、套接字和进程数。采样间隔可设为 1 秒到 1 小时。
- 按节点配置 TCP 延迟探测，查看历史趋势、丢包率和跨计费周期的流量统计。
- 节点可设为私有，也可选择性展示在公开状态页。启用 Fail2Ban 的节点可单独查看脱敏的 SSH 黑名单。
- 支持单台和批量注册。面板安装器自动识别 Linux 架构并校验下载文件。

## 快速开始

**已有 Hub** 时，在 `/admin/nodes` 创建私有节点，按 [Agent 安装指南](USAGE.zh-CN.md)操作。请妥善保管面板生成的命令。

**使用 Docker** 时，[Hub 镜像](docs/docker.zh-CN.md)包含管理面板、三套主题和 AMD64、ARM64 两种 Agent 下载文件。可直接拉取 [`eachroot/rootbeat`](https://hub.docker.com/r/eachroot/rootbeat)，也可本地构建。

**首次从源码部署** 时，使用 x86_64 Linux 或 WSL2 构建。一次构建即可生成两个架构的程序。

```bash
git clone https://github.com/eachroot/rootbeat.git
cd rootbeat
```

1. [构建离线包](docs/build.zh-CN.md)，将 `ROOTBEAT_SITE` 设置为实际使用的 HTTPS 地址。
2. [启动 Hub](hub/README.zh-CN.md)，指定持久化数据库路径，`--site` 使用同一地址。配置反向代理并检查 `/healthz`。
3. [安装 Agent](USAGE.zh-CN.md)，确认节点在线且运行时间持续增加，跨过分钟边界后检查历史数据。

## 单节点资源占用

一个 Agent 通过 TLS 连接一个 Hub，每秒采样一次，无面板订阅、无额外 TCP 探测。最新本地测试中，**两进程合计常驻内存约 2.10 MiB**。

| 进程 | 常驻内存（RSS） | 占单个逻辑核的 CPU 比例 |
| --- | ---: | ---: |
| Agent | 720 KiB | 0.0421% |
| Hub | 1,432 KiB | 0.0434% |

数据取自 WSL2 原生 AMD64 环境下三轮各 65 秒的中位数，不含反向代理和浏览器。ARM64 已在 QEMU 下验证功能。详见[完整数据与限制](docs/single-node.zh-CN.md)和 [SQL 性能实验](docs/performance.zh-CN.md)。

## 架构与限制

[Agent](src/main.rt) 按 [RootBeat v1](docs/protocol.zh-CN.md) 上报。[Hub](hub/src/main.rt) 使用单线程 [Linux 事件循环](hub/src/network.c)，配合 PicoHTTPParser 和 wslay 处理网络连接。[面板与主题](web)均从本仓库构建。

想用环形仪表查看 CPU、内存和硬盘占用，可在管理面板选择「主题 → Quartz 石英 → 启用」，然后刷新状态页。各主题的设置独立保存。

管理面板及默认、Emerald、Quartz 三套主题按浏览器语言偏好顺序选择中文或英文。各中文地区均显示简体中文，两种语言都未匹配时显示英文。可在页头选择「简体中文」「English」或「跟随浏览器」。浏览器会记住选择，同一站点的页面和标签页同步切换。节点名、备注和公告保持原文。

单个 Hub 最多接受 512 个同时连接，Agent、浏览器和 HTTP 请求共用额度。外部通知、GitHub 登录和 Hub 自动升级暂未接入。Agent 使用本机接口地址，未单独探测双栈 NAT 出口。部署前请验证公开权限、采集范围和恢复流程。

## 参与项目与许可

[贡献指南](CONTRIBUTING.zh-CN.md) · [提交问题](https://github.com/eachroot/rootbeat/issues/new/choose) · [安全报告](SECURITY.zh-CN.md) · [行为准则](CODE_OF_CONDUCT.zh-CN.md)

RootBeat 的原创代码和文档均采用 [MIT 许可证](LICENSE)。依赖和随包组件见[第三方声明](NOTICE.zh-CN.md)。
