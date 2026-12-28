# 参与 EachRoot Monitor

[English](CONTRIBUTING.md) · **简体中文**

欢迎用简体中文或英文提交 Issue 和 Pull Request。请遵守[行为准则](CODE_OF_CONDUCT.zh-CN.md)。疑似漏洞请按[安全报告流程](SECURITY.zh-CN.md)处理。

## 开始前

- [提交问题或功能建议](https://github.com/eachroot/monitor/issues/new/choose)时，说明组件、提交版本、Linux 架构，并用模拟数据给出最小示例。
- 修改原生程序时，请[构建两个架构](docs/build.zh-CN.md)。不同工作副本分别设置 `MONITOR_BUILD`。测试安装器时，用 `https://monitor.example.com` 构建面板。
- 测试节点只连回环地址，使用临时数据库和一次性凭据。报告中请移除令牌、Cookie、主机名、IP 地址、数据库导出和黑名单数据。

## 按改动选择检查

先在 Linux 上运行 `bash tests/check.sh`，无需编译即可检查双语文档、Shell 语法和 SQL 结果。完成构建后，加上 `--archives` 即可同时核对离线包内的指南。

| 改动 | 从仓库根目录执行 |
| --- | --- |
| 文档 | `python3 -B tests/docs.py`，打包后再运行 `python3 -B tests/docs.py --archives` |
| 上报或注册 | `bash tests/run.sh 0 --probes` 和 `python3 -B tests/installer.py` |
| Hub 网络层或协议 | `python3 -B hub/tests/integration.py amd64` 和 `python3 -B hub/tests/integration.py arm64` |
| 流量或 SQL | `python3 -B hub/tests/telemetry.py` 和 `python3 -B hub/tests/flush_bench.py --runs 3` |
| 面板或主题 | `python3 -B hub/tools/web.py`，再重新打包并测试 Hub 离线包 |

调整传输格式前先读[协议说明](docs/protocol.zh-CN.md)。同目录的 `.md` 和 `.zh-CN.md` 应成对维护，示例保持一致。报告性能改进时，请列出基线、时长、采样间隔、TLS 模式、订阅数量和逐轮结果，详见[测试指南](docs/single-node.zh-CN.md)。

## 提交改动

在自己的 Fork 中从 `main` 建立分支。每次集中解决一个问题，修复缺陷时附带回归测试，并执行 `git diff --check`。向 `main` 提交 Pull Request，说明用户影响、执行过的测试，以及必要的迁移或回退步骤。请勿提交构建产物和本机配置。

请确保有权按 [MIT 许可](LICENSE)贡献所提交的内容。保留第三方声明，引入依赖时更新[依赖清单](NOTICE.zh-CN.md)。
