# Run RootBeat with Docker

**English** · [简体中文](docker.zh-CN.md)

The image runs one Hub on Linux AMD64 or ARM64. It serves the dashboard, all three themes and the Agent installer for both architectures. Install the [Agent](../USAGE.md) on each monitored host so it can read that machine’s Linux metrics.

## Choose an image

The [Docker Hub repository](https://hub.docker.com/r/eachroot/rootbeat) tracks stable [releases](https://github.com/eachroot/rootbeat/releases) with `latest`. Pin a version or digest for repeatable deployments.

```bash
image=eachroot/rootbeat:latest
docker pull "$image"
```

To build locally, use an AMD64 Linux host with the [build and test dependencies](build.md), Docker and Buildx. Run these commands in the repository root. Use `linux/arm64` to build for ARM64 and test on an ARM64 host or with emulation.

```bash
bash tools/ci.sh
docker buildx build --platform linux/amd64 --load -t rootbeat:local -f docker/Dockerfile .
bash tests/container.sh rootbeat:local
image=rootbeat:local
```

## Start a new Hub

The following Bash example assumes a Linux Docker daemon with standard UID mapping. Use the same shell as above. Replace `https://rootbeat.example.com` with your public HTTPS origin, without a path. The entrypoint updates the installer at startup. The process runs as UID 65532 and reads the initial password from a file.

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

1. Run `curl -fsS http://127.0.0.1:28081/healthz`. Configure an [HTTPS reverse proxy](../hub/deploy/nginx.conf) on the host with WebSocket forwarding.
2. Sign in at `/admin/nodes`, save your password securely and confirm that a private test node reports data.
3. The volume holds `/data/rootbeat.db`. On later starts with that database, recreate the container without the password mount, then remove the initialization file. Back up the database before upgrades. Keep the same volume and run only one Hub against it.

## Publish a release

1. Set up the public `eachroot/rootbeat` repository on Docker Hub. Store a dedicated Docker Hub token with **Read & Write** access in the GitHub Actions repository secret `DOCKERHUB_TOKEN`. The login defaults to `eachroot`. If another authorized publisher signs in, set the repository variable `DOCKERHUB_USERNAME`.
2. Publish a GitHub Release using a tag such as `v1.2.3`. The [workflow](../.github/workflows/images.yml) stamps the version into both programs, tests both architectures, then pushes `eachroot/rootbeat:1.2.3` and `:latest`. A prerelease or a tag such as `v1.2.3-rc.1` gets just its version tag.
3. Check the digest in the Actions summary. The final step checks for both `linux/amd64` and `linux/arm64` in the registry index.

Pushes to `main`, pull requests targeting `main` and manual runs only build and test. Pushing a tag alone does not publish an image. The workflow never deploys a server.
