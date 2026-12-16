#!/bin/bash
# Undo apply-503fix.sh: restore nginx.conf and locations.conf in place from its backup, nginx -t, reload.
#   sudo bash rollback-503fix.sh [backup dir]     default: the one in /var/backups/sneakerstore-perf/LAST-503fix
# The extra cache directory /var/cache/nginx/img (inside the gw_cache volume) is left as is: unused after
# the rollback, at most 64 MiB, removed with the volume or by hand.
set -euo pipefail
PKG="$(cd "$(dirname "$0")" && pwd)"
APP="${SS_APP_DIR:-/opt/sneakerstore}"
BK="${1:-$(cat /var/backups/sneakerstore-perf/LAST-503fix)}"
say() { printf '%s [503fix-rollback] %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
die() { say "STOP: $*"; exit 1; }
[[ $EUID -eq 0 ]] || die "run with sudo"
[[ -d "$BK" ]] || die "no backup dir $BK"
(cd "$BK" && sha256sum -c --quiet SHA256SUMS) || die "backup checksum mismatch in $BK"
gw="$(docker ps -q --filter label=com.docker.compose.project=sneakerstore --filter label=com.docker.compose.service=gateway)"
[[ -n "$gw" ]] || die "gateway container not running"
for f in infra/nginx/nginx.conf infra/nginx/shop/locations.conf; do cat "$BK/$f" > "$APP/$f"; done
for f in infra/nginx/nginx.conf infra/nginx/shop/locations.conf; do
  cmp -s "$BK/$f" "$APP/$f" || die "$f not identical to the backup after restore"
done
docker exec "$gw" nginx -t || die "nginx -t failed with the restored files (unexpected): inspect, the running config is unchanged"
docker exec "$gw" nginx -s reload
sleep 3
c="$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: sneakerstore.duonghieuduc.id.vn' --max-time 10 http://127.0.0.1:8188/frontend-health)"
say "frontend-health after reload: $c"
bash "$PKG/lab-check.sh" 503fix-rollback | grep -E 'result'
say "restored from $BK"
