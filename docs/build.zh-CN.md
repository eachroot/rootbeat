# 构建与验证

[English](build.md) · **简体中文**

在 x86_64 Linux 或 WSL2 中执行。准备 Git、Bash、curl、tar、Make、Python 3.12、Node.js 24、npm、file 和 binutils。Rattle 源文件使用 Rust 方言，Danger 0.1.29 生成 LLVM IR，Zig 0.15.2 交叉编译并静态链接。下载缓存放在 `.tools/`，编译缓存可通过 `ROOTBEAT_BUILD` 指定独立目录。首次构建需要网络。

```bash
# 获取主分支源码
git clone https://github.com/eachroot/rootbeat.git
cd rootbeat

# 在仓库根目录构建两种架构的 Agent
bash tools/fetch.sh
bash tools/deps.sh
bash tools/tls.sh
bash tools/build.sh all
python3 -B tools/package.py

# 修改为自己的 HTTPS 地址，再构建 Hub 和安装面板
export ROOTBEAT_SITE=https://rootbeat.example.com
bash hub/tools/deps.sh
bash hub/tools/build.sh all
python3 -B hub/tools/web.py
python3 -B hub/tools/package.py
```

| 输出文件 | 内容 |
| --- | --- |
| `dist/rootbeat-agent-0.3.4-linux.tar.gz` | Agent、离线安装器、systemd 服务 |
| `hub/dist/rootbeat-hub-0.3.4-linux.tar.gz` | Hub、管理面板、状态页、双架构 Agent、安装器与代理示例 |

两个输出目录都有 `SHA256SUMS`。面板安装器将 `ROOTBEAT_SITE` 写入安装包，必须与运行时的 `--site` 一致。更换域名后重跑最后两条 Python 命令。修改主题元数据后还要重新编译 Hub。

请按 [Hub 部署指南](../hub/README.zh-CN.md)启动服务，再[接入 Agent](../USAGE.zh-CN.md)。

## 验证

构建前可先执行 `bash tests/check.sh`，快速检查文档、Shell 语法和 SQLite 结果。

在仓库根目录执行。测试使用本仓库构建的程序。网络测试只连本机，使用临时数据库和随机凭据。请安装 OpenSSL 及 `qemu-aarch64-static` 或 `qemu-aarch64`，也可以通过 `QEMU_AARCH64` 指定模拟器。安装器和网卡测试需要 iproute2、util-linux 和用户命名空间。网卡测试使用虚拟网卡，安装器测试模拟 systemd，要求面板使用示例域名 `https://rootbeat.example.com` 构建。

```bash
python3 -B tests/docs.py --archives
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

[采集器](../src/collect.rt) 和 [Agent 连接](../src/ws.rt) 负责上报。[Hub 连接处理](../hub/src/live.rt)、[采样校验](../hub/sql/sample.sql)、[定时写入](../hub/sql/flush.sql) 及 [历史查询](../hub/sql/history.sql) 处理数据。使用 [独立客户端测试](../hub/tests/wire.py) 可了解协议的边界条件。
