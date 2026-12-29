# RootBeat v1

[English](protocol.md) · **简体中文**

本文定义 RootBeat 0.3.3 的 Agent 接入协议。协议标识为 `rootbeat/1`，登录管理端后可通过 `GET /api/version` 查看 `protocol`。版本由 URL 选择。后续若改变数组顺序、字段含义或连接状态机，使用新的主版本路径。

## 获取凭据

每台机器使用独立的节点令牌。管理员可以创建私有节点后复制令牌，或在面板开启批量注册。令牌是 64 个十六进制字符，按原样保存，不能出现在 URL、访问日志或共享脚本中。

批量注册时，管理员调用 `POST /api/register-window` 获取 `register_key` 和 `register_left`。新窗口有效 3600 秒，可通过 `DELETE /api/register-window` 提前关闭。安装器通过 HTTPS 发送以下请求，请求体为 UTF-8 纯文本。

```http
POST /api/v1/agent/enroll HTTP/1.1
Host: rootbeat.example.com
Authorization: Bearer <register_key>
Content-Type: text/plain; charset=utf-8
Content-Length: 8

worker-1
```

- 成功时返回 HTTP 200 和纯文本节点令牌。Hub 过滤控制字符及尖括号，最多保留 80 个字符。新节点默认私有。
- 重装时可附带 `X-Node-Token`。若该令牌仍存在，Hub 直接返回同一令牌，即使窗口已关闭也不会新建节点。无效的旧令牌会进入正常注册流程。
- 窗口关闭或密钥错误时返回 403。窗口内新建节点达到 100 个或触发失败限流时返回 429。批量密钥不能用于上报。

## 建立连接

Agent 向 `wss://rootbeat.example.com/api/v1/agent/stream` 发起 HTTP/1.1 WebSocket 升级，在请求头使用 `Authorization: Bearer <节点令牌>`。远程连接校验证书和主机名。明文仅供回环测试。使用 WebSocket 版本 13，客户端发送的帧必须带掩码。成功返回 101，凭据无效返回 401。一个节点只保留一条活动连接，新连接会替换旧连接。

应用消息为 UTF-8 JSON 文本，每条包含一个对象。发往 Hub 的消息最多 32 KiB，发往 Agent 的消息最多 64 KiB。双方可以同时发出首条消息，先后顺序只在各自发送方向上有约束。

| 方向 | 消息 | 时机 |
| --- | --- | --- |
| Hub → Agent | `probes` | 建连后立即发送，任务变化时全量替换 |
| Agent → Hub | `identify` | 第一条应用消息，机器信息变化时可重发 |
| Agent → Hub | `sample` | 首次附带基准，以后每个周期发送 |
| Agent → Hub | `probe` | 已完成身份上报且有分配的 TCP 任务时发送 |
| Agent → Hub | `ssh_bans` | 能力协商和身份上报完成后，名单变化或重连时发送 |

### 机器信息

```json
{"type":"identify","data":{"agent_version":"rootbeat-agent/0.3.3","hostname":"worker-1","os":"Linux","arch":"x86_64","cpu_cores":4}}
```

`data` 为对象。`agent_version` 必填，长度为 1 到 64 个字符。可选的字符串有 `hostname`、`os`、`kernel`、`arch`、`virt`、`cpu_name`、`ipv4`、`ipv6`。可选的非负整数有 `cpu_cores`、`mem_total`、`swap_total`、`disk_total`，容量单位为字节。每次完整替换机器信息，省略项按空字符串或零保存。随附 Agent 每 60 秒检查变化。重发机器信息不重置采样序号。

### 采样

第一条采样和下一条采样的示例如下。为便于阅读，容量、流量均使用小数值。

```json
{"type":"sample","seq":1,"data":[123,1234,[0.1,0.3,1],200,0,300,1000,2000,10,20,1,2,3],"base":["epoch-a","eth0",4096,0,8192]}
```

```json
{"type":"sample","seq":2,"data":[124,1200,[0.1,0.3,1],201,0,300,1010,2020,10,20,1,2,3]}
```

`seq` 从 1 开始，仅随 `sample` 逐次加 1。`data` 固定为 13 项，除负载数组外均为非负有符号 64 位整数。字节数无需再乘以 1024。

| 下标 | 含义 | 单位和范围 |
| --- | --- | --- |
| 0 | 系统运行时间 | 秒 |
| 1 | 本周期 CPU 使用率 | 0 到 10000，1234 表示 12.34% |
| 2 | 1、5、15 分钟平均负载 | 3 个非负有限数，单个值不超过 1e308 |
| 3、4、5 | 内存、交换区、磁盘已用量 | 字节 |
| 6、7 | 所选网卡累计接收、发送量 | 字节 |
| 8、9 | 本周期平均接收、发送速率 | 字节/秒 |
| 10、11、12 | TCP 套接字、UDP 套接字、进程 | 个 |

`base` 固定为 5 项。第一项为流量计数周期标识，长度 1 到 80 个字符。重启或参与统计的网卡集合改变时更新此值，防止把计数器重置误算成流量。第二项为网卡筛选规则，最长 1024 个字符，空字符串表示使用默认规则。后三项依次为内存、交换区、磁盘总容量，均为非负 64 位整数，单位为字节。第一条采样必须发送完整基准，后续任意一项变化时也要重新发送全部 5 项。其余情况省略整个字段，不能发送 `null`。

Agent 在建连约 1 秒后发送第一次采样，后续间隔为 1 到 3600 秒，默认 1 秒。Hub 以接收时钟记时，不逐条应答。采样间隔低于 250 毫秒、缺少首个基准、重复或跳过序号、格式不合法、未知消息类型都会导致 Hub 关闭 v1 连接。重连必须重新发送机器信息，从序号 1 和完整基准开始。

### TCP 探测

```json
{"type":"probes","data":[{"id":1,"target":"target.example.com:443","interval":60}]}
```

任务 ID 是互不重复的正整数。目标由主机名或 IP 地址和端口组成，IPv6 地址用方括号包围。周期为 5 到 3600 秒。单个 Agent 最多接受 64 条任务。每条 `probes` 消息替换整份清单，空数组清空任务。无效清单不会部分生效。

```json
{"type":"probe","data":{"task_id":1,"latency_ms":12}}
```

`latency_ms` 为整数，-1 表示失败，成功时取 0 到 600000 毫秒。Hub 仅记录已分配给当前节点且数值合法的结果。探测结果不消耗采样序号。

### 可选的 SSH 黑名单

支持节点黑名单的 Hub 在 `probes` 顶层声明 `"ssh_bans":1`。对旧版 Hub 和 legacy 连接，Agent 不发送此扩展。Agent 从本机读取 SSH 封禁，将 [Fail2Ban 的时间格式](https://github.com/fail2ban/fail2ban/blob/1.0.2/fail2ban/server/banmanager.py#L101-L119) 转为 Unix 秒。无法获取时间时用 0。

```json
{"type":"ssh_bans","data":{"page":0,"last":true,"rows":[["192.0.2.7",1712345678],["2001:db8::7",0]]}}
```

页码从 0 开始递增，每个非末页包含 256 组 IP 和封禁时间，末页包含 1 到 256 组。已启用且没有封禁时，第 0 页直接发送空数组并标记为末页。每份快照最多 32 页。Hub 收齐后一次性替换当前连接的名单。该消息不占用指标序号。采集失效时发送一次以下消息。

```json
{"type":"ssh_bans","data":{"off":true}}
```

浏览器推送只携带 `ssh_bans.total` 和不透明版本号 `ssh_bans.rev`。字段缺失或为空时隐藏入口。预览由 Hub 脱敏，完整地址需通过管理员会话单独读取。

## 保活、升级和验证

Hub 约每 25 秒发送 WebSocket Ping，对端应返回带相同内容的 Pong。连续约 90 秒未收到对端消息会断开。Agent 重连从 1 秒起指数退避，最长 60 秒，连接持续超过 30 秒后重置退避。

只有显式指定 `--protocol legacy` 或 `ROOTBEAT_PROTOCOL=legacy` 才会使用 `/api/agent/ws` 和 `/api/agent/register`，连接失败不会自动降级。浏览器通过 `/api/ws` 和 `/api/nodes` 读取面板数据。

构建完成后，在源码根目录运行 `python3 -B hub/tests/integration.py amd64`。其中 `hub/tests/wire.py` 是只使用 Python 标准库的独立客户端，覆盖身份验证、首帧、序号、容量变化和重连。执行 `bash tests/run.sh 0 --probes` 可用双架构 Agent 验证任务下发。
