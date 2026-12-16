#!/usr/bin/env bash
# Operator script:  sudo bash rollback-perf.sh [/var/backups/sneakerstore-perf/<ts>]
# Puts back the config files AND the release (image digests) saved by apply-perf.sh, through deploy.sh
# (same gates, backup and verify). Database schema/data are not touched (no migration in this package).
set -euo pipefail
APP="${SS_APP_DIR:-/opt/sneakerstore}"
PKG="$(cd "$(dirname "$0")" && pwd)"
BK="${1:-$(cat /var/backups/sneakerstore-perf/LAST 2>/dev/null || true)}"
say() { printf '%s [rollback-perf] %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
die() { say "STOP: $*"; exit 1; }
[[ $EUID -eq 0 ]] || die "run with sudo"
[[ -n "$BK" && -f "$BK/config.tgz" && -f "$BK/release.env" ]] || die "backup dir missing: $BK"
( cd "$BK" && sha256sum --quiet -c SHA256SUMS ) || die "backup checksum mismatch"

bash "$PKG/lab-check.sh" rollback-before || say "note: a lab check was already not OK before the rollback"
say "restore config files from $BK"
tar -C "$APP" -xzf "$BK/config.tgz" docker-compose.prod.yml infra/nginx/shop/locations.conf
# The restored files must be byte-identical to the ones inside the backup.
for f in docker-compose.prod.yml infra/nginx/shop/locations.conf; do
  [[ "$(tar -xzOf "$BK/config.tgz" "$f" | sha256sum | cut -d' ' -f1)" == "$(sha256sum "$APP/$f" | cut -d' ' -f1)" ]] \
    || die "restored $f differs from the backup"
done
say "redeploy the saved release (images are still on the host: no pull)"
SS_SKIP_PULL=1 "$APP/infra/zhost/deploy.sh" --manifest "$BK/release.env"
bash "$PKG/lab-check.sh" rollback-after || say "WARNING: a lab check is not OK after the rollback"
docker ps --filter label=com.docker.compose.project=sneakerstore --format '{{.Names}} {{.Status}}'
say "rolled back to $(grep '^APP_VERSION=' "$APP/release.env")"
