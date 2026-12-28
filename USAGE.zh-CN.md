# EachRoot Monitor Agent 0.2.0

[English](USAGE.md) · **简体中文**

支持 Linux AMD64、ARM64。默认使用 [EachRoot Monitor v1](docs/protocol.zh-CN.md)。Agent 只向 Hub 发起出站连接，无需开放入站端口。

## 协议与升级顺序

先将 Hub 更新到 0.2.0，再升级 Agent。新 Hub 支持 v1 和 0.1.x 两种连接。若新版 Agent 暂时需要连接旧 Hub，可在 `/etc/monitor-r/agent.env` 中设置 `MONITOR_PROTOCOL=legacy`，或在手动启动时传入 `--protocol legacy`。完成迁移后移除该设置并重启服务。连接失败时不会自动降级。

## 从面板一键安装

Hub 运行管理面板并保存数据。被监控的 Linux 服务器只安装 Rattle Agent。需要 systemd、curl、CA 证书、sha256sum、flock 和 root 权限。

1. 登录自己的 Hub 并进入节点管理（`/admin/nodes`）。如需切换语言，在页头选择「简体中文」。为目标机器添加一个独立节点，建议设为私有。
2. 点击节点行的「安装 Rattle Agent」下载图标。按需设置网卡和上报间隔，点击「复制」。命令含单机凭证，请勿发给他人或贴入公共日志。
3. 在目标服务器的 root 终端执行该命令。脚本识别 x86_64 或 amd64、aarch64 或 arm64，只取对应程序，核对 SHA-256 后安装并启用 `monitor-r.service`。
4. 确认面板显示在线，重新打开安装弹窗可看到当前版本。多台机器可从「批量添加」获取限时注册命令，用完立即关闭窗口。

安装器只管理 `monitor-r.service`。若要沿用已有节点，先确保其他进程已停止使用该节点的凭证。卸载命令显示在节点删除确认框，执行卸载与在面板删除节点是独立操作。

## 更新已安装的 Agent

1. 确认 Hub 已换成目标构建，随包的 `web/` 目录也已更新。
2. 在同一个 Hub 的 `/admin/update` 页面复制升级命令，在目标机器上以 root 执行。脚本会保留节点令牌、网卡选择和上报间隔。升级已有节点无需重新注册。
3. 确认服务恢复在线、运行时间持续增加。检查流量和最近一分钟的历史记录。

**如何确认已安装单节点优化版？** 优化前后的构建都显示 `0.2.0`，面板按版本号统计的待升级数量无法区分它们。可在 Agent 机器上查看正在运行的程序摘要。

```bash
uname -m
pid=$(systemctl show monitor-r.service --property=MainPID --value)
if [ "${pid:-0}" -gt 0 ]; then
  sudo sha256sum "/proc/$pid/exe"
else
  echo "monitor-r.service 未运行"
fi
```

将输出的摘要与已校验的目标 Hub 解压目录内 `SHA256SUMS` 对照。`x86_64` 对应 `web/rattle/v0.2.0/monitor-r-linux-amd64`，`aarch64` 对应 `web/rattle/v0.2.0/monitor-r-linux-arm64`。两边摘要一致就说明运行的是该安装包提供的程序。

## 离线安装

离线安装脚本用于首次安装，遇到已有的服务或安装目录会停止。若目标机不能从面板下载程序，可在 Hub 面板创建独立的私有节点，复制该节点的 token。将压缩包及外部 `SHA256SUMS` 复制到目标机，在可信渠道核对摘要后执行以下命令。

```bash
grep '  monitor-r-0.2.0-linux.tar.gz$' SHA256SUMS | sha256sum -c -
tar xzf monitor-r-0.2.0-linux.tar.gz
cd monitor-r-0.2.0
bash install.sh --check
sudo bash install.sh
```

需要 Linux、systemd、Bash 和系统 CA 证书。交互输入新节点的 token，终端不会回显。按提示输入自建 Hub 的 HTTPS 地址。检查管理端的节点在线状态、版本、持续增加的运行时间和每分钟的历史记录。

## 运维

- `systemctl status monitor-r` 检查服务，`journalctl -u monitor-r -n 30` 查看连接事件。
- `sudoedit /etc/monitor-r/agent.env` 修改参数，保存后执行 `sudo systemctl restart monitor-r`。文件由 root 持有，权限 0600。
- `MONITOR_SERVER` 是 Hub 基础 URL，`MONITOR_TOKEN` 是节点凭据。远程只允许 HTTPS/WSS，回环测试可用 `http://127.0.0.1:28080`。
- `MONITOR_INTERVAL` 为 1 到 3600 秒，默认 1。可定义 `MONITOR_IFACE=eth0,eth1` 或 `MONITOR_IFACE=-eth1`。需要其他 CA 路径时设置 `MONITOR_CA_FILE`。
- `/opt/monitor-r/monitor-r --sample` 只采集并打印一次本机信息。输出含主机名、地址与启动标识，请勿直接分享。
- 停用命令是 `sudo systemctl disable --now monitor-r`。同机其他监控服务保持独立。

## 采集范围与开销

默认每秒读取一次实时指标。Agent 复用 6 个计数文件的句柄，按网卡和挂载变化刷新采集范围，每 60 秒再检查一次。监听不可用时会在每次采样时重新识别相应设备。限制文件描述符数量时，请为计数文件、挂载监听文件和网络事件套接字预留最多 8 个额外描述符。

核心逻辑使用 Rattle 的 Rust 方言，Linux 和 Mbed TLS 通过 C 接口调用。支持 WebSocket 握手、心跳、重连、首帧基准上报和面板下发的 TCP 探测。当前仍为实验性实现，未单独探测双栈 NAT 出口。特殊网络或文件系统的统计建议先对照检查。
