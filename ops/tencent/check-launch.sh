#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 0 ]]; then
  printf 'Usage: npm run check:tencent-launch\n' >&2
  exit 2
fi

missing=0
need() {
  local label=$1
  shift
  if "$@" >/dev/null 2>&1; then
    printf 'OK      %s\n' "$label"
  else
    printf 'PENDING %s\n' "$label"
    missing=1
  fi
}
private_config() {
  [[ -f $1 && ! -L $1 && $(stat -c '%u:%a' -- "$1") == 0:600 && -s $1 ]]
}
valid_cert() {
  local path=/etc/letsencrypt/live/api.memora.jyonn.space/fullchain.pem
  [[ -r $path ]] && openssl x509 -in "$path" -checkend 604800 -noout &&
    [[ $(LC_ALL=C openssl x509 -in "$path" -checkhost api.memora.jyonn.space -noout) == 'Hostname api.memora.jyonn.space does match certificate' ]]
}
if [[ $EUID != 0 ]]; then
  printf 'Root is required to check metadata for private files; no configuration is displayed.\n' >&2
  exit 2
fi
need 'Dedicated service account' id memora
need 'Dedicated Node runtime' test -x /opt/memora/node/bin/node
need 'Current app and service definition' test -f /srv/memora/current/src/server.js -a -f /etc/systemd/system/memora.service
need 'Private non-empty web environment file (root:0600)' private_config /etc/memora/web.env
need 'Private non-empty backup environment file (root:0600)' private_config /etc/memora/backup.env
need 'Private non-empty backup alert environment file (root:0600)' private_config /etc/memora/backup-alert.env
need 'Certificate for api.memora.jyonn.space valid for at least seven days' valid_cert
need 'Memora HTTPS site configuration enabled' test -e /etc/nginx/sites-enabled/memora.conf
need 'Memora service running' systemctl is-active --quiet memora.service
for job in memora-backup memora-backup-prune memora-backup-audit memora-deletion-check; do
  need "Active timer: $job.timer" systemctl is-active --quiet "$job.timer"
done
printf '\nManual evidence: mainland hosting clearance, real mail receipt, external HTTPS, off-site restore, consented family and device trials.\n'
printf 'This read-only inventory does not authorize public launch.\n'
exit "$missing"
