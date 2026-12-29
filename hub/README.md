# Deploy the RootBeat Hub

**English** · [简体中文](README.zh-CN.md)

Run one Hub and install an [Agent](../USAGE.md) on each monitored machine. [Build the archive](../docs/build.md) and prepare a domain with a TLS certificate. Replace `rootbeat.example.com` throughout with the origin you chose at build time.

## Upgrade an existing Hub

1. Back up the database, configuration and current program directory. Check that you can restore the backup. Verify and extract the new archive into a separate directory using the steps below.
2. Stop the old Hub. Run `start.sh` from the new directory with the existing `--listen`, `--site` and `--db`. Use an absolute database path to avoid opening an empty database. An existing database keeps the administrator password.
3. Check `/healthz`, sign in and inspect nodes and history. Once existing nodes are reporting, [upgrade Agents](../USAGE.md) in batches.

## Sizing a single node

The [single-node measurements](../docs/single-node.md) use one Agent reporting every second without extra TCP probes. The local AMD64 TLS tests exclude the proxy, browser and startup peak. Allow additional memory for history, concurrent visitors and backup operations.

## Themes and network requests

The default and Emerald status pages build from this repository. Emerald visitor geolocation is off by default. Currency conversion uses bundled values unless you build with `VITE_ROOTBEAT_ONLINE_RATES=true`. A dotted map may fetch third-party map resources in the browser.

## First start

Use a dedicated unprivileged account on Linux. Start in `hub/dist`. Keep the database in a separate persistent directory across upgrades.

```bash
grep '  rootbeat-hub-0.3.1-linux.tar.gz$' SHA256SUMS | sha256sum -c -
tar -xzf rootbeat-hub-0.3.1-linux.tar.gz
cd rootbeat-hub-0.3.1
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

`start.sh` selects the correct AMD64 or ARM64 binary and the bundled web directory. A new database takes its password from the initialization file. Once you can sign in, store the password securely and remove the file. Omit `--init-password-file` on later starts. Run only one Hub against a database. Export backups regularly from the dashboard.

## HTTPS reverse proxy

The package contains `nginx/rootbeat.example.conf`, built from the [Nginx example](deploy/nginx.conf). It assumes Nginx runs on the same host. Replace the domain and certificate paths. Keep WebSocket forwarding and the `Host`, `X-Real-IP` and `X-Forwarded-Proto` headers. Run `nginx -t` before reloading. Keep the Hub listener private.

- Check `/healthz`, then sign in at `/admin/nodes`, create a private node and install its Agent.
- Check that uptime increases and both live and minute data appear. Public display requires enabling the public status page and making the node public.
- When changing domains, update the proxy, `--site`, the generated installer and `ROOTBEAT_SERVER` on existing Agents.

## SSH bans by node

Upgrade the Hub and bundled web assets first, then [upgrade the Agents](../USAGE.md). A containerized Hub needs no host Fail2Ban mount. Older Agents and machines without the `sshd` jail show no link. If you used the old Nginx extension, remove the `rootbeat-ui/locations.inc` include and page injection at cutover to avoid duplicate cards. Retire the old exporter after verifying the new view.

- Both themes show a count per node. Click to see up to four recent masked addresses. Visitors need both a public status page and a public node. Signed-in administrators can explicitly reveal, search and page through full IPs in the node list.
- The authenticated Agent connection determines ownership. The Hub holds raw IPs in connection-scoped memory tables and drops them on disconnect or replacement. They stay out of metric history and database backups. Closing the dialog discards its details.
- `GET /api/nodes/{id}/ssh-bans` always masks addresses. `GET /api/nodes/{id}/ssh-bans/full` checks the admin session on every request. Honor `Cache-Control: no-store` at proxies and CDNs. Keep runtime files outside the web root.
