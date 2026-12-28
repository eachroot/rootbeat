# 更新说明

## 0.2.0 开发版

分支为 `eachroot/protocol-v1`。下面两次更新使用同一个版本号。要判断机器上运行的是哪次构建，请核对安装包中的 SHA-256 摘要。

### 2026-12-28 · 单节点资源优化 · [26f9f4c](https://github.com/eachroot/monitor/commit/26f9f4c00d45ec4c6d8344830c617e049fc8a065)

默认采样间隔仍为 1 秒，协议、节点令牌和持久数据库结构保持不变。已有 0.2.0 实例无需新增配置。

- **Agent** 复用 Linux 计数文件，网卡或挂载变化时重新识别采集范围。无面板的 TLS 测试中，每秒读取次数从 28.54 降至 9.68，RSS 从 788 降至 720 KiB。复用文件和监听变化会占用额外的文件描述符，匿名内存增加了 8 KiB。
- **Hub** 直接保存解析后的实时指标，流量结算和历史记录可复用这些值。无面板时 RSS 从 2,004 降至 1,432 KiB。一个管理员订阅面板时，Hub 的单核 CPU 占用从 0.0571% 降至 0.0376%。
- **验证** 覆盖网卡变化、跨日和跨月结算、访客与管理员同时订阅、断线重连和历史恢复。资源数据取自 AMD64 本机三轮各 65 秒的对照，详见[单节点实测](docs/single-node.md)。

**已有 0.2.0 安装**请同时更新 Hub 程序和随包的 `web/` 目录，再从 `/admin/update` 复制升级命令。面板按版本号判断待升级节点，同版本构建可能显示 0 台待升级。参见 [Agent 构建核对方法](USAGE.md)。

### 2026-12-28 · 独立协议和构建 · [2b0b2d1](https://github.com/eachroot/monitor/commit/2b0b2d16b007bf4904eb27116122d9b5e06e642b)

- Hub 和 Agent 默认使用 [EachRoot Monitor v1](docs/protocol.md)。首次采样发送完整基准，后续仅在基准变化时重发。Hub 校验每条采样的序号。
- 管理面板、默认状态页和 Emerald 由仓库内的源码构建，面板提供 Linux AMD64 和 ARM64 的 Agent 安装程序。
- Hub 按节点记录最新采样时间，减少写入时的重复扫描。[SQL 对照实验](docs/performance.md) 分别列出采样入表、分钟内写入和跨分钟汇总的耗时。

**从 0.1.x 升级**请先[备份并更新 Hub](hub/README.md)，确认原有节点在线后再分批[更新 Agent](USAGE.md)。新版 Agent 连接旧 Hub 时需要显式启用 `MONITOR_PROTOCOL=legacy`。
