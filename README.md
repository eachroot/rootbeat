# EachRoot Monitor

EachRoot Monitor 是用 Rattle 编写的自托管服务器监控系统，支持 Linux AMD64 和 ARM64。部署一个 **Hub** 就能管理多台机器、展示公开状态页，并用 SQLite 保存历史记录。每台受监控的机器运行一个 **Agent**，主动连接 Hub，上报 CPU、内存、磁盘、网络和进程指标，也可执行 TCP 延迟探测。

[部署 Hub](hub/README.md) · [安装 Agent](USAGE.md) · [更新说明](CHANGELOG.md) · [协议 v1](docs/protocol.md) · [单节点实测](docs/single-node.md) · [SQL 性能实验](docs/performance.md) · [组件声明](NOTICE.md)

## 单节点资源占用

一个 Agent 通过 TLS 连接一个 Hub，每秒采样一次。无人查看面板、未启用额外 TCP 探测时，**两进程合计占用约 2.10 MiB 常驻内存和单核的 0.0623%**。与优化前相比，两项均下降约 23%。

| 进程 | 单核 CPU 占用，优化前 → 后 | 常驻内存（RSS），优化前 → 后 |
| --- | ---: | ---: |
| Agent | 0.0475% → 0.0336% | 788 → 720 KiB |
| Hub | 0.0328% → 0.0279% | 2,004 → 1,432 KiB |

打开一个管理面板时，优化后的 Hub 占用单核的 0.0376% 和 1,504 KiB RSS。

以上数据来自 WSL2 上的原生 AMD64 程序，共测三轮，每轮 65 秒，不含代理和浏览器。各进程分别取中位数，合计值先按轮相加再取中位数。ARM64 通过了 QEMU 功能验证，尚无真机资源数据。详见[测试条件、逐轮数据和复现步骤](docs/single-node.md)。

## 开始使用

1. **首次部署**，按下方步骤从源码构建，再按 [Hub 部署指南](hub/README.md)启动服务并配置 HTTPS。管理面板、默认状态页和 Emerald 的源码均在 [web](web)。
2. **添加节点**，登录 `/admin/nodes`，创建一个私有节点，在目标机器上执行面板生成的[一键安装命令](USAGE.md)。安装器自动选择 AMD64 或 ARM64，受监控机器无需开放入站端口。
3. **验证数据**，确认节点在线、运行时间持续增加，跨过分钟边界后查看历史曲线。需要公开展示时再开启节点的公开显示。

已有 0.1.x 实例请先备份，再按[升级步骤](hub/README.md)先更新 Hub、后更新 Agent。此分支的两个开发构建都显示 `0.2.0`，可按[更新说明](CHANGELOG.md)核对实际安装的构建。

## 构建

在 x86_64 Linux 或 WSL2 中执行。准备 Git、Bash、curl、tar、Make、Python 3.12、Node.js 24、npm、file 和 binutils。Rattle 源文件使用 Rust 方言，Danger 0.1.29 生成 LLVM IR，Zig 0.15.2 交叉编译并静态链接。下载缓存放在 `.tools/`，编译缓存可通过 `MONITOR_BUILD` 指定独立目录。首次构建需要网络。

```bash
# 获取 0.2.0 开发分支。已有该分支的工作副本可跳过这两行
git clone --branch eachroot/protocol-v1 https://github.com/eachroot/monitor.git
cd monitor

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

测试使用本仓库构建的程序。网络测试只连本机，使用临时数据库和随机凭据。请安装 OpenSSL 及 `qemu-aarch64-static` 或 `qemu-aarch64`，也可以通过 `QEMU_AARCH64` 指定模拟器。安装器和网卡测试需要 iproute2、util-linux 和用户命名空间。网卡测试使用虚拟网卡，安装器测试模拟 systemd，要求面板使用示例域名 `https://monitor.example.com` 构建。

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
