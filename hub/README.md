# 部署 EachRoot Monitor Hub

Hub 只需部署一份，受监控机器安装 [Agent](../USAGE.md)。按[开发分支的构建说明](https://github.com/eachroot/monitor/blob/eachroot/protocol-v1/README.md#构建)生成离线包，准备一个有 TLS 证书的域名。示例中使用 `monitor.example.com`，请将它替换为构建面板时指定的地址。

## 更新已有 Hub

1. 备份数据库、配置和原程序目录，确认备份可以恢复。按下方校验步骤将新包解压到独立目录，避免覆盖旧文件。
2. 停止旧 Hub。用新目录的 `start.sh` 启动，沿用原来的 `--listen`、`--site` 和 `--db`。数据库路径建议写成绝对路径，以免切换目录后误用空库。已有数据库无需重新设置密码。
3. 检查 `/healthz`、节点列表、历史记录和面板登录。确认原有节点仍在上报，再分批[更新 Agent](../USAGE.md)。

**从 0.1.x 升级**时，Hub 可同时接收旧节点和 [EachRoot Monitor v1](../docs/protocol.md) 节点。若要回退到旧 Hub，先让已升级的 Agent 设置 `MONITOR_PROTOCOL=legacy` 并重启，再切回旧程序。还原数据库会丢失备份之后的记录。

**更新同版本的 0.2.0 开发构建**时，单节点优化无需迁移持久数据库或更换令牌。请将程序与随包的 `web/` 一起更新，安装脚本和两个架构的 Agent 都在该目录中。只替换 Hub 二进制会让面板继续分发旧 Agent。

## 单节点资源参考

一个 Agent 每秒上报一次、未分配 TCP 探测时，Hub 在无人查看面板时的 RSS 为 1,432 KiB，接入一个管理面板订阅后为 1,504 KiB。数据来自 AMD64 本机 TLS 对照，不含代理、浏览器和启动峰值。规划实际内存时还需考虑历史数据量、并发访问及备份等操作。详见[单节点实测](../docs/single-node.md)。

## 主题与外部请求

默认状态页和 Emerald 的前端源码都在本仓库。Emerald 访客归属查询默认关闭，可在主题设置开启。外部汇率请求默认关闭，金额换算使用内置参考值，构建时设置 `VITE_MONITOR_ONLINE_RATES=true` 可以启用在线汇率。选择点状地图时浏览器可能访问外部地图资源。

## 首次启动

以独立的非特权账户在 Linux 上操作。进入 `hub/dist` 并校验安装包。另选一个持久目录保存数据库，更新程序时保留这个目录。

```bash
grep '  monitor-r-hub-0.2.0-linux.tar.gz$' SHA256SUMS | sha256sum -c -
tar -xzf monitor-r-hub-0.2.0-linux.tar.gz
cd monitor-r-hub-0.2.0
sha256sum -c SHA256SUMS

umask 077
state="$HOME/.local/share/monitor-r"
mkdir -p "$state"
read -r -s -p 'Initial admin password (12+ characters): ' password
printf '\n'
printf '%s\n' "$password" > "$state/initial-password"
unset password

./start.sh --listen 127.0.0.1:28081 --site https://monitor.example.com \
  --db "$state/monitor.db" --init-password-file "$state/initial-password"
```

`start.sh` 自动选择 AMD64 或 ARM64 程序和随包的 Web 目录。新数据库会使用初始化文件设置管理员密码。确认能登录后，妥善保存密码并移除初始化文件。下次启动可省略 `--init-password-file`。避免多个 Hub 使用同一数据库，定期在管理页导出备份。

## HTTPS 代理

随包的 `nginx/monitor.example.conf` 对应仓库中的 [Nginx 示例](deploy/nginx.conf)。它假设代理与 Hub 在同一台机器。替换域名、证书和私钥路径，保留 WebSocket 转发和 Host、X-Real-IP、X-Forwarded-Proto 请求头。通过 `nginx -t` 后再平滑重载代理。应限制外部网络直接访问 Hub 的监听端口。

- 访问 `/healthz` 确认运行状态，再到 `/admin/nodes` 登录、创建私有节点并安装 Agent。
- 确认运行时间持续增加，有实时数据和分钟历史。公开展示需要同时开启站点的公开状态页和节点的公开显示。
- 更换域名后同步修改代理、`--site`、面板安装脚本和已有节点的 `MONITOR_SERVER`。

## 可选的 SSH 黑名单

此扩展面向 Emerald 首页，默认不启用。它只读取宿主机提供的两份快照，不执行封禁或解封操作。快照的生成程序和实际数据由部署方管理。

1. 在管理页选择 Emerald 主题。将离线包里的 `nginx/monitor-r-ui` 放到 `/etc/nginx/conf.d/monitor-r-ui`，确认 Nginx 已启用 `http_auth_request` 和 `http_sub` 模块。
2. 在 Web 根目录之外的 `/var/lib/monitor-r/ssh-state/` 提供 `preview.json` 和 `full.json`，以原子替换方式刷新，限制为导出服务和 Nginx 工作进程可读。建议每 20 秒生成一次。
3. 两份文件都包含 `ok`（布尔值）、`asOf`（Unix 秒）、`total`（当前数量）、`recent`（近 24 小时新增且仍被封禁的数量）和 `rows`。每一行格式为 `[地址字符串, 封禁时间的 Unix 秒]`，时间未知可以使用 `null`。按封禁时间倒序排列。
4. **生成预览时必须先脱敏。** 预览只保留最新 4 条，IPv4 和 IPv6 分别只展示前两段和前两组，其余用星号替换。完整列表只写到 `full.json`。页面会拒绝展示超过 100 秒的快照。
5. 取消 Nginx 示例中 `locations.inc` 的注释，检查配置并重载。访客只能在公开页启用时读取预览。管理员登录后回到首页，可以打开完整名单、搜索和翻页。

完整接口 `/api/ssh-bans/full` 逐次通过 Hub 的管理员接口 `/api/ping-tasks` 鉴权。上线前确认未登录和已注销用户都收到 401 或 403。禁止在 CDN 缓存名单接口，也不要直接映射快照目录。`/api/me` 对访客也会返回 200，不能用它的响应状态判断登录权限。
