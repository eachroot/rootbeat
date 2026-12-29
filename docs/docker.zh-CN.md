# 用 Docker 运行 RootBeat

[English](docker.md) · **简体中文**

镜像在 Linux AMD64 或 ARM64 上运行一个 Hub，内含管理面板、三套主题和两种架构的 Agent 安装文件。请在每台受监控的主机上安装 [Agent](../USAGE.zh-CN.md)，以便读取该机的 Linux 指标。

## 选择镜像

[Docker Hub 仓库](https://hub.docker.com/r/eachroot/rootbeat)的 `latest` 指向最近发布的[稳定版](https://github.com/eachroot/rootbeat/releases)。需要固定部署版本时，请指定版本号或镜像摘要。

```bash
image=eachroot/rootbeat:latest
docker pull "$image"
```

也可以在 AMD64 Linux 上安装[构建和测试依赖](build.zh-CN.md)、Docker 和 Buildx，在仓库根目录执行以下命令。构建 ARM64 镜像时，将平台换成 `linux/arm64`，并在 ARM64 主机或模拟环境中测试。

```bash
bash tools/ci.sh
docker buildx build --platform linux/amd64 --load -t rootbeat:local -f docker/Dockerfile .
bash tests/container.sh rootbeat:local
image=rootbeat:local
```

## 首次启动 Hub

以下 Bash 示例适用于使用默认 UID 映射的 Linux Docker 服务。请沿用上一步的终端，将 `https://rootbeat.example.com` 替换为实际 HTTPS 地址，不带路径。容器启动时自动更新安装脚本中的地址。Hub 以 UID 65532 运行，从文件读取初始管理员密码。

```bash
(
set -euo pipefail
sudo install -d -m 700 /etc/rootbeat-hub
sudo test ! -e /etc/rootbeat-hub/initial-password
read -r -s -p 'Initial admin password (12+ characters): ' password
printf '\n'
printf '%s\n' "$password" | sudo install -o 65532 -g 65532 -m 0400 \
  /dev/stdin /etc/rootbeat-hub/initial-password
unset password

docker volume create rootbeat-data
docker run -d --name rootbeat --restart unless-stopped \
  -p 127.0.0.1:28081:28081 \
  -e ROOTBEAT_SITE=https://rootbeat.example.com \
  --mount type=volume,src=rootbeat-data,dst=/data \
  --mount type=bind,src=/etc/rootbeat-hub/initial-password,dst=/run/secrets/initial-password,readonly \
  "$image"
)
```

1. 运行 `curl -fsS http://127.0.0.1:28081/healthz` 确认服务正常。在宿主机上配置支持 WebSocket 转发的 [HTTPS 反向代理](../hub/deploy/nginx.conf)。
2. 登录 `/admin/nodes`，妥善保存密码，确认私有测试节点有数据上报。
3. 数据卷保存 `/data/rootbeat.db`。下次复用此数据库时，在启动命令中去掉初始密码文件挂载，重建容器后移除该文件。升级前请备份数据库，保留原数据卷。同一数据库只能由一个 Hub 使用。

## 发版

1. 在 Docker Hub 准备公开仓库 `eachroot/rootbeat`。创建具有 **Read & Write** 权限的专用令牌，保存到 GitHub Actions 仓库密钥 `DOCKERHUB_TOKEN`。登录用户默认为 `eachroot`。如由其他具备推送权限的账号发布，请设置仓库变量 `DOCKERHUB_USERNAME`。
2. 发布 GitHub Release，例如使用标签 `v1.2.3`。[工作流](../.github/workflows/images.yml)将版本号写入两个程序，测试双架构后推送 `eachroot/rootbeat:1.2.3` 和 `:latest`。标记为预发布，或使用 `v1.2.3-rc.1` 这类标签时，只推送对应版本。
3. 在 Actions 摘要中核对镜像摘要。最后一步会检查仓库中的镜像索引是否同时包含 `linux/amd64` 和 `linux/arm64`。

向 `main` 推送、创建目标为 `main` 的拉取请求或手动运行工作流，都只构建和测试。单独推送标签不会发布镜像。工作流不会部署服务器。
