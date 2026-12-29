# RootBeat Agent 0.3.5

[English](USAGE.md) · **简体中文**

支持 Linux AMD64、ARM64。默认使用 [RootBeat v1](docs/protocol.zh-CN.md)。Agent 只向 Hub 发起出站连接，无需开放入站端口。

## 从面板一键安装

Hub 运行管理面板并保存数据。被监控的 Linux 服务器只安装 RootBeat Agent。需要 systemd、curl、CA 证书、sha256sum、flock 和 root 权限。

1. 登录自己的 Hub 并进入节点管理（`/admin/nodes`）。如需切换语言，在页头选择「简体中文」。为目标机器添加一个独立节点，建议设为私有。
2. 点击节点行的「安装 RootBeat Agent」下载图标。按需设置网卡和上报间隔，点击「复制」。命令含单机凭证，请勿发给他人或贴入公共日志。
3. 在目标服务器的 root 终端执行该命令。脚本识别 x86_64 或 amd64、aarch64 或 arm64，只取对应程序，核对 SHA-256 后安装并启用 `rootbeat-agent.service`。
4. 确认面板显示在线，重新打开安装弹窗可看到当前版本。多台机器可从「批量添加」获取限时注册命令，用完立即关闭窗口。

安装器管理 `rootbeat-agent.service` 以及配套的 Fail2Ban 读取服务和定时器。若要沿用已有节点，先确保其他进程已停止使用该节点的凭证。卸载命令显示在节点删除确认框，执行卸载与在面板删除节点是独立操作。

## 自动识别 SSH 封禁

面板和离线安装都包含 systemd 定时器。Agent 保持低权限。只有检测到 `/usr/bin/fail2ban-client` 和 `/run/fail2ban/fail2ban.sock` 才会启动短时 root 服务，执行 `get sshd banip --with-time` 读取现有的 `sshd` jail。它不会安装 Fail2Ban、修改规则或把控制套接字授权给 Agent。Agent 读取 `/run/rootbeat-fail2ban/` 下由 root 持有、所属组可读的快照，通过已有 v1 连接发送变化。Hub 会收到完整 IP，请仅连接可信的 Hub。

定时器每分钟检查一次。空名单或仅有永久封禁时，如果默认数据库和套接字没有变化，最多 5 分钟才重新调用一次客户端。读取服务只看文件时间，不查询数据库内容。Agent 每 15 秒检查快照。读取失败、快照超过 135 秒未确认、格式不支持、超过 8,192 条或 1 MiB 时隐藏入口。已启用但暂无封禁时显示 0。旧客户端可能没有封禁时间。仅支持上述标准路径和 `sshd` jail。

如需停止采集，执行 `sudo touch /etc/rootbeat/disable-fail2ban` 后重启 Agent。恢复时移除该标记文件并重启 Agent。可用 `systemctl status rootbeat-fail2ban.timer` 查看定时器状态。

## 更新已安装的 Agent

1. 确认 Hub 已换成目标构建，随包的 `web/` 目录也已更新。
2. 在同一个 Hub 的 `/admin/update` 页面复制升级命令，在目标机器上以 root 执行。脚本会保留节点令牌、网卡选择和上报间隔。升级已有节点无需重新注册。
3. 确认服务恢复在线、运行时间持续增加。检查流量和最近一分钟的历史记录。

**核对当前构建。** 在 Agent 所在机器上查看运行中程序的 SHA-256 摘要。

```bash
uname -m
pid=$(systemctl show rootbeat-agent.service --property=MainPID --value)
if [ "${pid:-0}" -gt 0 ]; then
  sudo sha256sum "/proc/$pid/exe"
else
  echo "rootbeat-agent.service 未运行"
fi
```

将输出的摘要与已校验的目标 Hub 解压目录内 `SHA256SUMS` 对照。`x86_64` 对应 `web/rootbeat/v0.3.5/rootbeat-agent-linux-amd64`，`aarch64` 对应 `web/rootbeat/v0.3.5/rootbeat-agent-linux-arm64`。两边摘要一致就说明运行的是该安装包提供的程序。

## 离线安装

离线安装脚本用于首次安装，遇到已有的服务或安装目录会停止。若目标机不能从面板下载程序，可在 Hub 面板创建独立的私有节点，复制该节点的 token。将压缩包及外部 `SHA256SUMS` 复制到目标机，在可信渠道核对摘要后执行以下命令。

```bash
grep '  rootbeat-agent-0.3.5-linux.tar.gz$' SHA256SUMS | sha256sum -c -
tar xzf rootbeat-agent-0.3.5-linux.tar.gz
cd rootbeat-agent-0.3.5
bash install.sh --check
sudo bash install.sh
```

需要 Linux、systemd、Bash 和系统 CA 证书。交互输入新节点的 token，终端不会回显。按提示输入自建 Hub 的 HTTPS 地址。检查管理端的节点在线状态、版本、持续增加的运行时间和每分钟的历史记录。

## 运维

- `systemctl status rootbeat-agent` 检查服务，`journalctl -u rootbeat-agent -n 30` 查看连接事件。
- `sudoedit /etc/rootbeat/agent.env` 修改参数，保存后执行 `sudo systemctl restart rootbeat-agent`。文件由 root 持有，权限 0600。
- `ROOTBEAT_SERVER` 是 Hub 基础 URL，`ROOTBEAT_TOKEN` 是节点凭据。远程只允许 HTTPS/WSS，回环测试可用 `http://127.0.0.1:28080`。
- `ROOTBEAT_INTERVAL` 为 1 到 3600 秒，默认 1。可定义 `ROOTBEAT_IFACE=eth0,eth1` 或 `ROOTBEAT_IFACE=-eth1`。需要其他 CA 路径时设置 `ROOTBEAT_CA_FILE`。
- `/opt/rootbeat/rootbeat-agent --sample` 只采集并打印一次本机信息。输出含主机名、地址与启动标识，请勿直接分享。
- 停用命令是 `sudo systemctl disable --now rootbeat-agent`。同机其他监控服务保持独立。

## 采集范围与开销

默认每秒读取一次实时指标。Agent 复用 6 个计数文件的句柄，按网卡和挂载变化刷新采集范围，每 60 秒再检查一次。监听不可用时会在每次采样时重新识别相应设备。限制文件描述符数量时，请为计数文件、挂载监听文件和网络事件套接字预留最多 8 个额外描述符。

核心逻辑使用 Rattle 的 Rust 方言，Linux 和 Mbed TLS 通过 C 接口调用。支持 WebSocket 握手、心跳、重连、首帧基准上报和面板下发的 TCP 探测。当前仍为实验性实现，未单独探测双栈 NAT 出口。特殊网络或文件系统的统计建议先对照检查。
