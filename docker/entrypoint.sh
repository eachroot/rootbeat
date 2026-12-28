#!/bin/sh
set -eu
umask 077

site=${ROOTBEAT_SITE:?Set ROOTBEAT_SITE to the public HTTPS origin}
site=${site%/}
host=${site#https://}
invalid() { echo 'Expected ROOTBEAT_SITE=https://host or https://host:port' >&2; exit 2; }
# This value is also written into executable shell code served by the Hub.
case "$host" in ''|*[!a-zA-Z0-9.:-]*) invalid ;; esac
printf '%s\n' "$site" | grep -Eq '^https://[a-zA-Z0-9][a-zA-Z0-9.-]*(:[0-9]{1,5})?$' || invalid
case "$host" in
    *:*) port=${host##*:}; [ "$port" -ge 1 ] && [ "$port" -le 65535 ] || invalid ;;
esac
installer=/opt/rootbeat/web/rootbeat/install.sh
sed -i "s|^site=.*|site=$site|" "$installer"
grep -Fqx "site=$site" "$installer" || exit 2

exec /usr/local/bin/rootbeat-hub --www /opt/rootbeat/web --listen 0.0.0.0:28081 \
    --site "$site" --db /data/rootbeat.db --init-password-file /run/secrets/initial-password
