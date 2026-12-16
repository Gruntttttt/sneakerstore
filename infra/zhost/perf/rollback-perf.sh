#!/usr/bin/env bash
# Operator script:  sudo bash rollback-perf.sh [/var/backups/sneakerstore-perf/<ts>]
# Puts back the config files AND the release (image digests) saved by apply-perf.sh, through deploy.sh
# (same gates, backup and verify). Database schema/data are not touched (no migration in this package).
set -euo pipefail
APP=/opt/sneakerstore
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
sha256sum --quiet -c - <<EOF || die "restored files are not the 6a38cdb versions"
f72a559b2ff56f676f473a7ba87be9b89676f72d0a272126612a5bfbb354ecc0  $APP/docker-compose.prod.yml
f1f3fc2d868f13c99050d410832df3d0939ec1bd20380c36a36a1ca5ddbe0e40  $APP/infra/nginx/shop/locations.conf
EOF
say "redeploy the saved release (images are still on the host: no pull)"
SS_SKIP_PULL=1 "$APP/infra/zhost/deploy.sh" --manifest "$BK/release.env"
bash "$PKG/lab-check.sh" rollback-after || say "WARNING: a lab check is not OK after the rollback"
docker ps --filter label=com.docker.compose.project=sneakerstore --format '{{.Names}} {{.Status}}'
say "rolled back to $(grep '^APP_VERSION=' "$APP/release.env")"
