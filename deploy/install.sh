#!/bin/bash
# Offline installation from the extracted release archive. Refuse to replace an existing agent.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
case "$(uname -m)" in
  x86_64) arch=amd64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) echo "Unsupported architecture" >&2; exit 1 ;;
esac
sha256sum -c SHA256SUMS
bin="./rootbeat-agent-linux-$arch"
test -x "$bin"
"$bin" --version
if [ "$#" = 1 ] && [ "$1" = --check ]; then exit 0; fi
if [ "$EUID" -ne 0 ] || [ "$#" != 0 ]; then echo 'Run sudo bash install.sh, or bash install.sh --check' >&2; exit 2; fi
command -v systemctl >/dev/null
for path in /opt/rootbeat /etc/rootbeat /etc/systemd/system/rootbeat-{agent.service,fail2ban.service,fail2ban.timer}; do
  if [ -e "$path" ] || [ -L "$path" ]; then echo "Refusing to overwrite $path" >&2; exit 1; fi
done
if systemctl cat rootbeat-agent.service >/dev/null 2>&1; then echo 'rootbeat-agent.service already exists' >&2; exit 1; fi
ca=/etc/ssl/certs/ca-certificates.crt
for f in "$ca" /etc/pki/tls/certs/ca-bundle.crt /etc/ssl/cert.pem; do
  if [ -s "$f" ]; then ca=$f;break;fi
done
test -s "$ca" || { echo "Install ca-certificates first" >&2;exit 1; }
read -r -p 'HTTPS Hub URL: ' hub </dev/tty
[[ "$hub" =~ ^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?/?$ ]] || { echo "Expected https://hostname" >&2;exit 1; }
read -r -s -p 'Private node token: ' token </dev/tty
echo
[[ "$token" =~ ^[A-Za-z0-9._~-]{16,256}$ ]] || { echo "Invalid token format" >&2;exit 1; }
install -d -m 755 /opt/rootbeat
install -d -m 700 /etc/rootbeat
install -m 755 "$bin" /opt/rootbeat/rootbeat-agent
install -m 644 rootbeat-agent.service rootbeat-fail2ban.{service,timer} /etc/systemd/system/
printf 'ROOTBEAT_SERVER=%s\nROOTBEAT_TOKEN=%s\nROOTBEAT_CA_FILE=%s\n' "$hub" "$token" "$ca" >/etc/rootbeat/agent.env
unset token
systemctl daemon-reload
systemctl enable --now rootbeat-agent.service
echo 'Verify that the private node is online in the Hub panel.'
