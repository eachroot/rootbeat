# EachRoot Monitor

面向 Linux AMD64 和 ARM64 的自托管监控系统。Hub 提供管理面板、公开状态页和 SQLite 历史记录。Agent 主动连接 Hub，采集 CPU、内存、磁盘、网络和进程指标，执行 TCP 延迟探测。

[协议 v1](docs/protocol.md) · [部署 Hub](hub/README.md) · [安装 Agent](USAGE.md) · [单节点实测](docs/single-node.md) · [SQL 性能实验](docs/performance.md) · [组件声明](NOTICE.md)

## 0.2.0

- Hub 和 Agent 默认使用 EachRoot Monitor v1。一个连接只有一份采样基准，网卡或容量变化时再发送新的基准。Hub 按序号校验采样。
- 管理面板、默认状态页和 Emerald 的可编辑源码都在 [web](web)。构建、运行、联调无需下载其他监控项目的源码、二进制或主题发布包。编译器、基础库和前端依赖仍需安装。
- 已有 0.1.x 节点可继续接入。先更新 Hub，验证旧节点在线后再分批更新 Agent。升级前备份数据库和程序目录。新版 Agent 连接旧 Hub 需要显式设置 `MONITOR_PROTOCOL=legacy`。
- Agent 按网卡和挂载变化刷新采集范围，使用可复用的 procfs 文件句柄。Hub 把实时指标存入临时表的独立列，流量结算和面板推送共用这些值。每秒采样一次的默认设置保持不变。

## 构建

在 x86_64 Linux 或 WSL2 中执行。准备 Bash、curl、tar、Make、Python 3.12、Node.js 24、npm、file 和 binutils。Rattle 源文件使用 Rust 方言，Danger 0.1.29 生成 LLVM IR，Zig 0.15.2 交叉编译并静态链接。下载缓存放在 `.tools/`，编译缓存可通过 `MONITOR_BUILD` 指定独立目录。首次构建需要网络。

```bash
# 在仓库根目录构建两种架构的 Agent
bash tools/fetch.sh
bash tools/deps.sh
bash tools/tls.sh
bash tools/build.sh all
python3 -B tools/package.py

# 修改为自己的 HTTPS 地址，再构建 Hub 和安装面板
export MONITOR_SITE=https://monitor.example.com
bash hub/tools/deps.sh
bash hub/tools/build.sh all
python3 -B hub/tools/web.py
python3 -B hub/tools/package.py
```

| 输出文件 | 内容 |
| --- | --- |
| `dist/monitor-r-0.2.0-linux.tar.gz` | Agent、离线安装器、systemd 服务 |
| `hub/dist/monitor-r-hub-0.2.0-linux.tar.gz` | Hub、管理面板、状态页、双架构 Agent、安装器与代理示例 |

两个输出目录都有 `SHA256SUMS`。面板安装器将 `MONITOR_SITE` 写入安装包，必须与运行时的 `--site` 一致。更换域名后重跑最后两条 Python 命令。修改主题元数据后还要重新编译 Hub。

## 验证

测试全部使用本仓库构建的程序。网络测试只连本机，使用临时数据库和随机凭据。请安装 OpenSSL 及 `qemu-aarch64-static` 或 `qemu-aarch64`，也可以通过 `QEMU_AARCH64` 指定模拟器。安装器测试要求面板使用示例域名构建，依赖 iproute2、util-linux 和用户命名空间，使用模拟的 systemd。

```bash
bash tests/archive.sh
bash tests/run.sh 0 --probes
python3 -B tests/payload.py
python3 -B tests/ws.py
python3 -B tests/installer.py
python3 -B hub/tests/integration.py amd64 --soak
python3 -B hub/tests/integration.py arm64
bash hub/tests/archive.sh
python3 -B hub/tests/telemetry.py
python3 -B hub/tests/flush_bench.py --runs 7
python3 -B tests/topology.py
python3 -B tests/single_node.py --modes tls --seconds 65 --runs 3
```

[采集器](src/collect.rt) 和 [Agent 连接](src/ws.rt) 负责上报。[Hub 连接处理](hub/src/live.rt)、[采样校验](hub/sql/sample.sql)、[定时写入](hub/sql/flush.sql) 及 [历史查询](hub/sql/history.sql) 处理数据。使用 [独立客户端测试](hub/tests/wire.py) 可了解协议的边界条件。

## 当前限制

单实例最多接受 512 个同时连接，Agent、浏览器和短 HTTP 请求共用额度。外部通知、GitHub 登录和自动升级 Hub 暂未接入。Agent 使用本机接口地址，未单独探测双栈 NAT 出口。部署前请在隔离环境验证采集范围、公开权限和恢复流程。
