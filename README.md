# EachRoot Monitor

面向 Linux AMD64 和 ARM64 的轻量服务器监控工具。Hub 提供管理面板、公开状态页和 SQLite 历史记录，Agent 采集主机指标，通过 WebSocket 主动连接 Hub。核心逻辑使用 [Rattle](https://github.com/anthropics/rattle) 的 Rust 方言实现，Linux 系统接口和部分库通过 C 调用。

[部署 Hub](hub/README.md) · [安装 Agent](USAGE.md) · [第三方组件](NOTICE.md)

| 组件 | 版本 | 主要功能 |
| --- | --- | --- |
| [Agent](src/main.rt) | 0.1.1 | CPU、负载、内存、磁盘、网络、进程、TCP 延迟、断线重连 |
| [Hub](hub/src/main.rt) | 0.1.0 | 节点管理、批量注册、实时推送、流量统计、历史查询、事件与备份 |
| 管理面板 | 基于上游 v1.6.1 | 单机与批量安装命令、自动识别架构、升级、卸载 |
| 状态页 | 默认主题、Emerald | 按节点控制公开范围，支持可选的 SSH 黑名单卡片 |

协议兼容性以 [monitor-probe/monitor v1.6.1](https://github.com/monitor-probe/monitor/tree/0d55ea20354ccb913dfba9a8b854b37123856315) 和 [monitor-probe/agent v1.3.1](https://github.com/monitor-probe/agent/tree/9f632a5f25de02057f5c3300679ff4105af44b7a) 为测试基线。可以先将一个新建的私有节点接入已有 Hub。每个 Agent 使用独立的节点凭据，避免两个进程同时上报给同一节点。

## 从源码构建

在 x86_64 Linux 或 WSL2 中运行。准备 Git、Bash、curl、tar、GNU Make、Python 3.12、Node.js 24、npm、OpenSSL、file 和 binutils。构建脚本会按固定版本下载 [Danger 0.1.29](https://github.com/JackDanger/danger/releases/tag/v0.1.29) 的 Rattle 编译器、Zig 0.15.2 和依赖。下载文件存放于 `.tools/`，编译缓存默认位于 `$HOME/.cache/monitor-r/0.1.29`，可以通过 `MONITOR_BUILD` 指定单独目录。

```bash
git clone https://github.com/eachroot/monitor.git
cd monitor

# 只构建两种架构的 Agent 时，执行到这里的打包步骤即可
bash tools/fetch.sh
bash tools/deps.sh
bash tools/tls.sh
bash tools/build.sh all
python3 -B tools/package.py

# 构建 Hub 和面板。部署前请替换为自己的 HTTPS 地址
export MONITOR_SITE=https://monitor.example.com
bash hub/tools/deps.sh
bash hub/tools/build.sh all
python3 -B tools/panel.py
python3 -B hub/tools/web.py
python3 -B hub/tools/package.py
```

| 产物 | 说明 |
| --- | --- |
| `dist/monitor-r-0.1.1-linux.tar.gz` | 双架构 Agent、离线安装脚本和 systemd 服务 |
| `hub/dist/monitor-r-hub-0.1.0-linux.tar.gz` | 双架构 Hub、状态页、管理面板、Agent 安装资源和 Nginx 示例 |

两个输出目录均有 `SHA256SUMS`。面板分别应用 [Agent 安装补丁](panel/web-admin.patch) 和 [Hub 功能补丁](hub/ui/hub.patch)。安装脚本绑定构建时的 `MONITOR_SITE`，Hub 运行时的 `--site` 必须与它一致。更换域名后重新执行最后三个 Python 构建命令。

## 本地验证

ARM64 测试使用 `qemu-aarch64-static` 或 `qemu-aarch64`，可通过 `QEMU_AARCH64` 指定路径。以下测试在构建完成后从仓库根目录运行。安装器集成测试使用 `https://monitor.example.com` 作为隔离测试域名，需要按示例地址构建面板，并安装 iproute2、util-linux，允许用户命名空间。

```bash
bash tests/archive.sh
bash tests/run.sh 1.6.1 0 --probes
python3 -B tests/ws.py
python3 -B tests/installer.py
python3 -B hub/tests/integration.py amd64
python3 -B hub/tests/integration.py arm64
bash hub/tests/archive.sh
```

测试会启动临时 Hub，验证官方与 Rattle 客户端同时在线、TLS 连接、TCP 任务、私有节点隔离、会话撤销、历史聚合和重启恢复。安装器测试使用独立的挂载和网络命名空间，模拟 systemd。运行 `bash tests/run.sh 1.6.1 90` 可在同一台 x86_64 主机上采样对比两个 Agent 的内存和 CPU。

## 当前限制

这是实验性实现。Hub 支持本地密码登录、内置主题和数据库导出。外部通知、GitHub 登录、第三方主题安装和自动升级暂未接入。Agent 从本机接口读取地址，未单独探测双栈 NAT 出口。部署前请先在独立目录验证目标机器的指标和反向代理配置。
