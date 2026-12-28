# Security policy

**English** · [简体中文](SECURITY.zh-CN.md)

## Reporting a concern

Please keep vulnerability details, reproductions and affected deployments private.

1. Check the [repository security page](https://github.com/eachroot/rootbeat/security). If **Report a vulnerability** is available, use it to contact the maintainers privately.
2. If that option is unavailable, [open a contact request](https://github.com/eachroot/rootbeat/issues/new?title=Private%20contact%20request) containing only a request for a private channel. Wait for a maintainer to arrange one. Keep the public title and body free of technical details.
3. In the private channel, identify the commit, architecture, component, impact and a minimal reproduction using a disposable local installation. Redact secrets and personal data. Never attach a real database, installer command or SSH blocklist.

## Scope and verification

Identify the exact commit or executable digest where possible. Several builds identify themselves as `0.2.0`. Include whether the issue affects the Hub, Agent, dashboard, installer or a theme, and whether it occurs on `main` if you have already checked.

For deployment, keep the Hub listener behind the HTTPS proxy, restrict access to backups and configuration, and rotate any exposed node credentials. See the [Hub guide](hub/README.md) and [Agent guide](USAGE.md).
