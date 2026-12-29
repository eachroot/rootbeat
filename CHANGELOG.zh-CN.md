# 更新说明

[English](CHANGELOG.md) · **简体中文**

## 0.3.2

- 新版默认主题把离线和资源占用偏高的节点排在前面。支持只看异常、切换卡片或列表视图，浏览器会记住上次的选择。
- Agent 自动识别 Fail2Ban 的 SSH 封禁。两套状态页和管理列表均按节点显示，访客只能看到脱敏 IP。移除独立的 Nginx 卡片。升级时先更新 Hub 和 Web 资源，再更新 Agent。

## 0.3.1

- 两套状态页主题、管理面板和登录页采用 RootBeat「双拍」标志，已上传的站点图标仍优先显示。
- 为默认主题补充了备用站点图标，并调整窄屏页头间距，让手机上也能完整显示 RootBeat。

## 0.3.0

- 项目统一更名为 RootBeat，覆盖 Hub、Agent、面板、systemd 服务和离线包。
- 新增以非 root 用户运行的 Hub 镜像。发布 GitHub Release 后，[GitHub Actions](docs/docker.zh-CN.md) 自动推送 AMD64 和 ARM64 双架构镜像。
- 管理面板、默认主题、Emerald 主题和可选 SSH 黑名单支持简体中文和英文。可在页头选择跟随浏览器，或为本站指定语言。
- Hub 使用 Linux 套接字、PicoHTTPParser 和 wslay 处理 HTTP、WebSocket 和文件下载。Agent 配置变量统一使用 `ROOTBEAT_` 前缀。编译前请重新构建 Hub 依赖。
- EachRoot 原创代码与文档采用 [MIT](LICENSE) 许可。两个离线包都包含英文、简体中文指南和许可证文件。
- 新增网络回归测试，覆盖分段请求、分块上传、并发下载和 WebSocket 分片间的控制帧。

## 0.2.0

以下两次更新使用同一个版本号。可按[升级指南](USAGE.zh-CN.md#更新已安装的-agent)核对运行中 Agent 的 SHA-256 摘要，确认是否已更新。

### 2026-12-28 · 单节点资源优化 · [26f9f4c](https://github.com/eachroot/rootbeat/commit/26f9f4c00d45ec4c6d8344830c617e049fc8a065)

默认采样间隔仍为 1 秒，协议、节点令牌和持久数据库结构保持不变。已有 0.2.0 实例无需新增配置。

- **Agent** 复用 Linux 计数文件，网卡或挂载变化时重新识别采集范围。无面板的 TLS 测试中，每秒读取次数从 28.54 降至 9.68，RSS 从 788 降至 720 KiB。复用文件和监听变化会占用额外的文件描述符，匿名内存增加了 8 KiB。
- **Hub** 直接保存解析后的实时指标，流量结算和历史记录可复用这些值。无面板时 RSS 从 2,004 降至 1,432 KiB。一个管理员订阅面板时，Hub 的单核 CPU 占用从 0.0571% 降至 0.0376%。
- **验证** 覆盖网卡变化、跨日和跨月结算、访客与管理员同时订阅、断线重连和历史恢复。资源数据取自 AMD64 本机三轮各 65 秒的对照，详见[单节点实测](docs/single-node.zh-CN.md)。

### 2026-12-28 · 独立协议和构建 · [2b0b2d1](https://github.com/eachroot/rootbeat/commit/2b0b2d16b007bf4904eb27116122d9b5e06e642b)

- Hub 和 Agent 默认使用 [RootBeat v1](docs/protocol.zh-CN.md)。首次采样发送完整基准，后续仅在基准变化时重发。Hub 校验每条采样的序号。
- 管理面板、默认状态页和 Emerald 由仓库内的源码构建，面板提供 Linux AMD64 和 ARM64 的 Agent 安装程序。
- Hub 按节点记录最新采样时间，减少写入时的重复扫描。[SQL 对照实验](docs/performance.zh-CN.md) 分别列出采样入表、分钟内写入和跨分钟汇总的耗时。
