# EachRoot Monitor Agent 0.2.0

支持 Linux AMD64、ARM64。默认使用 [EachRoot Monitor v1](docs/protocol.md)。Agent 只向 Hub 发起出站连接，无需开放入站端口。

## 协议与升级顺序

先将 Hub 更新到 0.2.0，再升级 Agent。新 Hub 支持 v1 和 0.1.x 两种连接。旧 Hub 在迁移期间可让新版 Agent 设置 `MONITOR_PROTOCOL=legacy` 或 `--protocol legacy`。完成迁移后移除该设置并重启服务。默认不会在连接失败后自动降级。

## 从面板一键安装

Hub 运行管理面板并保存数据。被监控的 Linux 服务器只安装 Rattle Agent。需要 systemd、curl、CA 证书、sha256sum、flock 和 root 权限。

1. 登录自己的 Hub 并进入节点管理（`/admin/nodes`），为目标机器添加一个独立节点，建议设为私有。
2. 点击节点行的「安装 Rattle Agent」下载图标。按需设置网卡和上报间隔，点击「复制」。命令含单机凭证，请勿发给他人或贴入公共日志。
3. 在目标服务器的 root 终端执行该命令。脚本识别 x86_64 或 amd64、aarch64 或 arm64，只取对应程序，核对 SHA-256 后安装并启用 `monitor-r.service`。
4. 确认面板显示在线，重新打开安装弹窗可看到当前版本。多台机器可从「批量添加」获取限时注册命令，用完立即关闭窗口。

升级命令在管理端的更新页（`/admin/update`），沿用已有凭证、网卡和上报间隔。卸载命令显示在节点删除确认框，执行卸载与在面板删除节点是独立操作。安装器只管理 `monitor-r`，不会替换 `monitor-agent`。若要沿用原节点，先确保旧进程不再使用同一凭证。

## 离线安装

如果目标机不能从面板下载程序，可在 Hub 面板创建独立的私有节点，复制该节点的 token。将压缩包及外部 SHA256SUMS 复制到目标机，在可信渠道核对摘要后执行以下命令。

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

## 适用范围

这是一个实验性实现。核心逻辑使用 Rattle 的 Rust 方言，Linux 和 Mbed TLS 通过 C 接口调用。支持 WebSocket 握手、心跳、重连、首帧基准上报和面板下发的 TCP 探测。当前没有单独的双栈 NAT 出口探测连接，特殊网络或文件系统的统计建议先对照检查。
