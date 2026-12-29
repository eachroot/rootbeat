# RootBeat Agent 0.3.1

**English** · [简体中文](USAGE.zh-CN.md)

The Agent runs on Linux AMD64 and ARM64. It makes an outbound [RootBeat v1](docs/protocol.md) connection to the Hub. No inbound port is required on the monitored host.

## Install from the dashboard

The Hub hosts the dashboard and stores the data. Install only the Agent on each monitored server. The installer needs root, systemd, curl, CA certificates, sha256sum and flock.

1. Sign in to your Hub at `/admin/nodes`. Choose **English** in the header if needed. Create a private node for this machine.
2. Select the download icon labeled **Install RootBeat Agent**. Choose the network interfaces and sample interval, then click **Copy**. Keep the command private because it contains a credential.
3. Run the command in a root shell on the monitored machine. The installer recognizes x86_64, amd64, aarch64 and arm64, downloads the matching binary, checks its SHA-256 digest and enables `rootbeat-agent.service`.
4. Check the node is online. Reopen the installation dialog to see its version. For multiple hosts, use **Bulk enrollment** and close the registration window when finished.

The installer manages `rootbeat-agent.service` and its optional Fail2Ban reader and timer. Stop any process that still uses the same node credential before reusing a node. The node deletion dialog shows the uninstall command. Deleting a node and uninstalling the local service are separate operations.

## Automatic SSH ban detection

Both installers include a systemd timer. The Agent stays unprivileged. When `/usr/bin/fail2ban-client` and `/run/fail2ban/fail2ban.sock` are present, a short-lived root service reads the existing `sshd` jail with `get sshd banip --with-time`. It never installs Fail2Ban, changes rules or grants the Agent socket access. The Agent reads a root-owned, group-readable snapshot in `/run/rootbeat-fail2ban/` and sends changes over its existing v1 connection. The Hub receives complete IPs, so only connect to a trusted Hub.

The timer checks every minute. For empty or permanent-only lists it can skip the client for up to five minutes while the standard database and socket are unchanged. The reader never queries the database. The Agent checks freshness every 15 seconds. Failed reads, snapshots older than 135 seconds, unsupported output and lists over 8,192 entries or 1 MiB hide the link. An active, empty jail shows zero. Older clients may omit ban times. Only standard paths and the `sshd` jail are supported.

To opt out, run `sudo touch /etc/rootbeat/disable-fail2ban` and restart the Agent. To resume, remove that marker and restart the Agent. Inspect the timer with `systemctl status rootbeat-fail2ban.timer`.

## Update an installed Agent

1. Check that both the Hub binary and its `web/` directory come from the intended build.
2. Copy the upgrade command from `/admin/update` on that Hub. Run it as root on the monitored machine. It preserves the token, interface selection and interval. No new registration is needed.
3. Confirm that the node returns online, uptime increases and recent traffic and minute history look correct.

**Verify the running build.** On the Agent host, check the SHA-256 digest of the active executable.

```bash
uname -m
pid=$(systemctl show rootbeat-agent.service --property=MainPID --value)
if [ "${pid:-0}" -gt 0 ]; then
  sudo sha256sum "/proc/$pid/exe"
else
  echo "rootbeat-agent.service is not running"
fi
```

Compare the result with `SHA256SUMS` in the verified, extracted Hub package. Use `web/rootbeat/v0.3.1/rootbeat-agent-linux-amd64` for x86_64 or `web/rootbeat/v0.3.1/rootbeat-agent-linux-arm64` for aarch64. A match identifies the running executable as the one from that package.

## Offline installation

The offline installer stops if the service or installation directory already exists. For a first installation, create a private node on the Hub and copy its token. Transfer the archive and the external `SHA256SUMS` file to the host. Confirm the expected digest through a trusted channel.

```bash
grep '  rootbeat-agent-0.3.1-linux.tar.gz$' SHA256SUMS | sha256sum -c -
tar xzf rootbeat-agent-0.3.1-linux.tar.gz
cd rootbeat-agent-0.3.1
bash install.sh --check
sudo bash install.sh
```

The host needs Linux, systemd, Bash and system CA certificates. Enter your Hub HTTPS URL and token when prompted. The token is hidden. Verify node status, version, uptime and minute history in the dashboard.

## Operations

- Inspect the service with `systemctl status rootbeat-agent` and recent connection events with `journalctl -u rootbeat-agent -n 30`.
- Edit `/etc/rootbeat/agent.env` with `sudoedit`, keep ownership with root and permissions at 0600, then run `sudo systemctl restart rootbeat-agent`.
- `ROOTBEAT_SERVER` is the Hub base URL. `ROOTBEAT_TOKEN` holds the node credential. Remote connections require HTTPS/WSS. Loopback tests may use `http://127.0.0.1:28080`.
- `ROOTBEAT_INTERVAL` accepts 1–3600 seconds and defaults to 1. Include interfaces with `ROOTBEAT_IFACE=eth0,eth1` or exclude one with `ROOTBEAT_IFACE=-eth1`. Set `ROOTBEAT_CA_FILE` for a custom CA bundle.
- `/opt/rootbeat/rootbeat-agent --sample` prints one sample. Remove hostnames, addresses and boot identifiers before sharing output.
- `sudo systemctl disable --now rootbeat-agent` stops the service and disables automatic startup.

## Collection overhead

By default the Agent samples once a second. It reuses six counter files, refreshes the device list on interface and mount changes, and checks it again every 60 seconds. If notifications are unavailable it rescans the affected devices on every sample. Allow up to eight additional descriptors for counters, mount notifications and network events.

Rattle implements collection, WebSocket handshakes, heartbeats, reconnects, baseline reports and assigned TCP probes. C bindings provide Linux and Mbed TLS access. The Agent is experimental and reports interface addresses without discovering dual-stack NAT egress addresses. Check unusual network and filesystem configurations against local counters.
