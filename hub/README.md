# Deploy the EachRoot Monitor Hub

**English** · [简体中文](README.zh-CN.md)

Run one Hub and install an [Agent](../USAGE.md) on each monitored machine. [Build the archive](../docs/build.md) and prepare a domain with a TLS certificate. Replace `monitor.example.com` throughout with the origin you chose at build time.

## Upgrade an existing Hub

1. Back up the database, configuration and current program directory. Check that you can restore the backup. Verify and extract the new archive into a separate directory using the steps below.
2. Stop the old Hub. Run `start.sh` from the new directory with the existing `--listen`, `--site` and `--db`. Use an absolute database path to avoid opening an empty database. An existing database keeps the administrator password.
3. Check `/healthz`, sign in and inspect nodes and history. Once existing nodes are reporting, [upgrade Agents](../USAGE.md) in batches.

**Upgrading from 0.1.x.** The Hub accepts both older clients and [EachRoot Monitor v1](../docs/protocol.md). To roll back the Hub, set `MONITOR_PROTOCOL=legacy` on upgraded Agents and restart them before switching back. Restoring a backup discards records created after that backup.

**Upgrading within 0.2.0.** The single-node changes require no persistent schema migration or new tokens. Replace the binary and the matching `web/` directory together. The installer and both Agent binaries live there. An older web directory continues to serve older Agents.

## Sizing a single node

The [single-node measurements](../docs/single-node.md) use one Agent reporting every second without extra TCP probes. The local AMD64 TLS tests exclude the proxy, browser and startup peak. Allow additional memory for history, concurrent visitors and backup operations.

## Themes and network requests

The default and Emerald status pages build from this repository. Emerald visitor geolocation is off by default. Currency conversion uses bundled values unless you build with `VITE_MONITOR_ONLINE_RATES=true`. A dotted map may fetch third-party map resources in the browser.

## First start

Use a dedicated unprivileged account on Linux. Start in `hub/dist`. Keep the database in a separate persistent directory across upgrades.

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

`start.sh` selects the correct AMD64 or ARM64 binary and the bundled web directory. A new database takes its password from the initialization file. Once you can sign in, store the password securely and remove the file. Omit `--init-password-file` on later starts. Run only one Hub against a database. Export backups regularly from the dashboard.

## HTTPS reverse proxy

The package contains `nginx/monitor.example.conf`, built from the [Nginx example](deploy/nginx.conf). It assumes Nginx runs on the same host. Replace the domain and certificate paths. Keep WebSocket forwarding and the `Host`, `X-Real-IP` and `X-Forwarded-Proto` headers. Run `nginx -t` before reloading. Keep the Hub listener private.

- Check `/healthz`, then sign in at `/admin/nodes`, create a private node and install its Agent.
- Check that uptime increases and both live and minute data appear. Public display requires enabling the public status page and making the node public.
- When changing domains, update the proxy, `--site`, the generated installer and `MONITOR_SERVER` on existing Agents.

## Optional SSH blocklist

The Emerald extension is disabled by default. It displays two snapshots supplied by the operator. It cannot block or unblock addresses. The snapshot exporter and its data stay under operator control.

1. Select Emerald in the dashboard. Copy `nginx/monitor-r-ui` from the archive to `/etc/nginx/conf.d/monitor-r-ui`. Nginx needs the `http_auth_request` and `http_sub` modules.
2. Store `preview.json` and `full.json` outside the web root in `/var/lib/monitor-r/ssh-state/`. Limit read access to the exporter and Nginx workers. Replace snapshots atomically, ideally every 20 seconds.
3. Include `ok` (boolean), `asOf` (Unix seconds), `total` (current blocks), `recent` (still blocked and added in the last 24 hours) and `rows`. Sort rows newest first. Each row contains an address and Unix block time, using `null` for unknown times.
4. **Redact before writing the preview.** Include only the latest four rows and keep only the first two IPv4 octets or IPv6 groups visible. Mask the rest with asterisks. Keep full addresses exclusively in `full.json`. The page rejects snapshots older than 100 seconds.
5. Uncomment `locations.inc` in the Nginx example, check the configuration and reload. Visitors see the preview only on an enabled public page. Signed-in administrators can open, filter and page through the complete list on the home page.

Every request for `/api/ssh-bans/full` checks authorization through the administrator endpoint `/api/ping-tasks`. Confirm that anonymous and logged-out clients receive 401 or 403. Disable CDN caching for both endpoints and keep the snapshot directory private. `/api/me` also returns 200 for anonymous visitors, so its status cannot establish authentication.
