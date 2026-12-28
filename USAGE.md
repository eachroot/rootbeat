# EachRoot Monitor Agent 0.2.0

**English** · [简体中文](USAGE.zh-CN.md)

The Agent runs on Linux AMD64 and ARM64. It makes an outbound [EachRoot Monitor v1](docs/protocol.md) connection to the Hub. No inbound port is required on the monitored host.

## Upgrade order

Upgrade the Hub to 0.2.0 first. It accepts both v1 and 0.1.x connections. To connect a new Agent to a 0.1.x Hub temporarily, set `MONITOR_PROTOCOL=legacy` in `/etc/monitor-r/agent.env` or pass `--protocol legacy` when running it manually. Remove that setting and restart the service after migration. Failed connections never trigger an automatic downgrade.

## Install from the dashboard

The Hub hosts the dashboard and stores the data. Install only the Agent on each monitored server. The installer needs root, systemd, curl, CA certificates, sha256sum and flock.

1. Sign in to your Hub at `/admin/nodes`. Choose **English** in the header if needed. Create a private node for this machine.
2. Select the download icon labeled **Install Rattle Agent**. Choose the network interfaces and sample interval, then click **Copy**. Keep the command private because it contains a credential.
3. Run the command in a root shell on the monitored machine. The installer recognizes x86_64, amd64, aarch64 and arm64, downloads the matching binary, checks its SHA-256 digest and enables `monitor-r.service`.
4. Check the node is online. Reopen the installation dialog to see its version. For multiple hosts, use **Bulk enrollment** and close the registration window when finished.

The installer manages only `monitor-r.service`. Stop any process that still uses the same node credential before reusing a node. The node deletion dialog shows the uninstall command. Deleting a node and uninstalling the local service are separate operations.

## Update an installed Agent

1. Check that both the Hub binary and its `web/` directory come from the intended build.
2. Copy the upgrade command from `/admin/update` on that Hub. Run it as root on the monitored machine. It preserves the token, interface selection and interval. No new registration is needed.
3. Confirm that the node returns online, uptime increases and recent traffic and minute history look correct.

**Check the running build.** Both builds around the single-node optimization report `0.2.0`. The dashboard counts outdated nodes by version, so a count of zero can include older builds. On the Agent host, run the following commands.

```bash
uname -m
pid=$(systemctl show monitor-r.service --property=MainPID --value)
if [ "${pid:-0}" -gt 0 ]; then
  sudo sha256sum "/proc/$pid/exe"
else
  echo "monitor-r.service is not running"
fi
```

Compare the result with `SHA256SUMS` in the verified, extracted Hub package. Use `web/rattle/v0.2.0/monitor-r-linux-amd64` for x86_64 or `web/rattle/v0.2.0/monitor-r-linux-arm64` for aarch64. A match identifies the running executable as the one from that package.

## Offline installation

The offline installer stops if the service or installation directory already exists. For a first installation, create a private node on the Hub and copy its token. Transfer the archive and the external `SHA256SUMS` file to the host. Confirm the expected digest through a trusted channel.

```bash
grep '  monitor-r-0.2.0-linux.tar.gz$' SHA256SUMS | sha256sum -c -
tar xzf monitor-r-0.2.0-linux.tar.gz
cd monitor-r-0.2.0
bash install.sh --check
sudo bash install.sh
```

The host needs Linux, systemd, Bash and system CA certificates. Enter your Hub HTTPS URL and token when prompted. The token is hidden. Verify node status, version, uptime and minute history in the dashboard.

## Operations

- Inspect the service with `systemctl status monitor-r` and recent connection events with `journalctl -u monitor-r -n 30`.
- Edit `/etc/monitor-r/agent.env` with `sudoedit`, keep ownership with root and permissions at 0600, then run `sudo systemctl restart monitor-r`.
- `MONITOR_SERVER` is the Hub base URL. `MONITOR_TOKEN` holds the node credential. Remote connections require HTTPS/WSS. Loopback tests may use `http://127.0.0.1:28080`.
- `MONITOR_INTERVAL` accepts 1–3600 seconds and defaults to 1. Include interfaces with `MONITOR_IFACE=eth0,eth1` or exclude one with `MONITOR_IFACE=-eth1`. Set `MONITOR_CA_FILE` for a custom CA bundle.
- `/opt/monitor-r/monitor-r --sample` prints one sample. Remove hostnames, addresses and boot identifiers before sharing output.
- `sudo systemctl disable --now monitor-r` stops the service and disables automatic startup.

## Collection overhead

By default the Agent samples once a second. It reuses six counter files, refreshes the device list on interface and mount changes, and checks it again every 60 seconds. If notifications are unavailable it rescans the affected devices on every sample. Allow up to eight additional descriptors for counters, mount notifications and network events.

Rattle implements collection, WebSocket handshakes, heartbeats, reconnects, baseline reports and assigned TCP probes. C bindings provide Linux and Mbed TLS access. The Agent is experimental and reports interface addresses without discovering dual-stack NAT egress addresses. Check unusual network and filesystem configurations against local counters.
