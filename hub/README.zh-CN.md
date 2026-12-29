# 部署 RootBeat Hub

[English](README.md) · **简体中文**

Hub 只需部署一份，受监控机器安装 [Agent](../USAGE.zh-CN.md)。按[构建说明](../docs/build.zh-CN.md)生成离线包，准备一个有 TLS 证书的域名。示例中使用 `rootbeat.example.com`，请将它替换为构建面板时指定的地址。

## 更新已有 Hub

1. 备份数据库、配置和原程序目录，确认备份可以恢复。按下方校验步骤将新包解压到独立目录，避免覆盖旧文件。
2. 停止旧 Hub。用新目录的 `start.sh` 启动，沿用原来的 `--listen`、`--site` 和 `--db`。数据库路径建议写成绝对路径，以免切换目录后误用空库。已有数据库无需重新设置密码。
3. 检查 `/healthz`、节点列表、历史记录和面板登录。确认原有节点仍在上报，再分批[更新 Agent](../USAGE.zh-CN.md)。

## 单节点资源参考

测量使用一个每秒上报一次的 Agent，未分配 TCP 探测。数据来自 AMD64 本机 TLS 对照，不含代理、浏览器和启动峰值。规划实际内存时还需考虑历史数据量、并发访问及备份等操作。详见[单节点实测](../docs/single-node.zh-CN.md)。

## 主题与外部请求

默认状态页和 Emerald 的前端源码都在本仓库。Emerald 访客归属查询默认关闭，可在主题设置开启。外部汇率请求默认关闭，金额换算使用内置参考值，构建时设置 `VITE_ROOTBEAT_ONLINE_RATES=true` 可以启用在线汇率。选择点状地图时浏览器可能访问外部地图资源。

## 首次启动

以独立的非特权账户在 Linux 上操作。进入 `hub/dist` 并校验安装包。另选一个持久目录保存数据库，更新程序时保留这个目录。

```bash
grep '  rootbeat-hub-0.3.3-linux.tar.gz$' SHA256SUMS | sha256sum -c -
tar -xzf rootbeat-hub-0.3.3-linux.tar.gz
cd rootbeat-hub-0.3.3
sha256sum -c SHA256SUMS

umask 077
state="$HOME/.local/share/rootbeat"
mkdir -p "$state"
read -r -s -p 'Initial admin password (12+ characters): ' password
printf '\n'
printf '%s\n' "$password" > "$state/initial-password"
unset password

./start.sh --listen 127.0.0.1:28081 --site https://rootbeat.example.com \
  --db "$state/rootbeat.db" --init-password-file "$state/initial-password"
```

`start.sh` 自动选择 AMD64 或 ARM64 程序和随包的 Web 目录。新数据库会使用初始化文件设置管理员密码。确认能登录后，妥善保存密码并移除初始化文件。下次启动可省略 `--init-password-file`。避免多个 Hub 使用同一数据库，定期在管理页导出备份。

## HTTPS 代理

随包的 `nginx/rootbeat.example.conf` 对应仓库中的 [Nginx 示例](deploy/nginx.conf)。它假设代理与 Hub 在同一台机器。替换域名、证书和私钥路径，保留 WebSocket 转发和 Host、X-Real-IP、X-Forwarded-Proto 请求头。通过 `nginx -t` 后再平滑重载代理。应限制外部网络直接访问 Hub 的监听端口。

- 访问 `/healthz` 确认运行状态，再到 `/admin/nodes` 登录、创建私有节点并安装 Agent。
- 确认运行时间持续增加，有实时数据和分钟历史。公开展示需要同时开启站点的公开状态页和节点的公开显示。
- 更换域名后同步修改代理、`--site`、面板安装脚本和已有节点的 `ROOTBEAT_SERVER`。

## 节点的 SSH 黑名单

先更新 Hub 和随包的 Web 资源，再通过[安装器](../USAGE.zh-CN.md)升级各节点。Docker 运行的 Hub 无需挂载宿主机的 Fail2Ban 目录。旧 Agent 和未启用 `sshd` jail 的节点不显示入口。使用过旧版 Nginx 扩展的站点，切换时移除 `rootbeat-ui/locations.inc` 引用和原有的页面注入，避免重复展示。确认新功能正常后再停用旧快照任务。

- 默认主题和 Emerald 按节点显示当前封禁数。点击后可查看最新 4 条脱敏记录。只有公开页开启且节点公开时，访客才能读取摘要。管理员登录后可在节点列表主动打开完整 IP、搜索和翻页。
- Hub 使用当前已认证的 Agent 连接确定节点。原始 IP 仅存放在连接对应的内存临时表中，连接断开或被替换时删除，不写入历史指标或数据库备份。关闭浏览器弹窗后会丢弃详情。
- `GET /api/nodes/{id}/ssh-bans` 始终脱敏。`GET /api/nodes/{id}/ssh-bans/full` 逐次检查管理员会话。反向代理和 CDN 都应遵守 `Cache-Control: no-store`。不要把节点的运行目录映射到公开站点。
