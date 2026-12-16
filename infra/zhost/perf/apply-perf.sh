#!/usr/bin/env bash
# Operator script (MobaXterm):  sudo bash apply-perf.sh [--frontend-image ghcr.io/...-frontend@sha256:<64>] [--app-version V]
#
# Applies the 2026-12-16 performance package to /opt/sneakerstore through the normal deploy.sh path
# (preflight resource gates UNCHANGED, pre-deploy DB backup, content verify, automatic image rollback):
#   files/docker-compose.prod.yml           healthchecks: exec form, 30 s, fast only while starting
#   files/infra/nginx/shop/locations.conf   /images/_v/ (hashed WebP variants): immutable for a year
# Without --frontend-image the running digests are redeployed (no pull): only the config changes.
#
# Safety: refuses unless the labs are OK, the package checksums match and the host files are exactly
# the reviewed 6a38cdb versions (or already this package). Backs up config + release.env first. Undo: sudo bash rollback-perf.sh <backup dir>
set -euo pipefail
PKG="$(cd "$(dirname "$0")" && pwd)"
APP="${SS_APP_DIR:-/opt/sneakerstore}"
fe_image="" ; app_version=""
while (($#)); do
  case "$1" in
    --frontend-image) fe_image="$2"; shift 2 ;;
    --app-version) app_version="$2"; shift 2 ;;
    *) echo "usage: $0 [--frontend-image REF@sha256:...] [--app-version V]" >&2; exit 2 ;;
  esac
done
say() { printf '%s [apply-perf] %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
die() { say "STOP: $*"; exit 1; }
[[ $EUID -eq 0 ]] || die "run with sudo"

say "0/7 labs before the change"
bash "$PKG/lab-check.sh" apply-before || die "a lab check is not OK: nothing changed"

say "1/7 package checksums"
( cd "$PKG" && sha256sum --quiet -c SHA256SUMS ) || die "package files differ from SHA256SUMS: nothing changed"

say "2/7 host files must be the reviewed 6a38cdb versions or already this package (window B after A)"
known_file() { # host file, 6a38cdb sha, package file
  local h; h="$(sha256sum "$1" | cut -d' ' -f1)"
  [[ "$h" == "$2" || "$h" == "$(sha256sum "$3" | cut -d' ' -f1)" ]]
}
known_file "$APP/docker-compose.prod.yml" f72a559b2ff56f676f473a7ba87be9b89676f72d0a272126612a5bfbb354ecc0 "$PKG/files/docker-compose.prod.yml" \
  && known_file "$APP/infra/nginx/shop/locations.conf" f1f3fc2d868f13c99050d410832df3d0939ec1bd20380c36a36a1ca5ddbe0e40 "$PKG/files/infra/nginx/shop/locations.conf" \
  || die "host config drifted from 6a38cdb and from this package: nothing changed (inspect first)"

ts="$(date -u +%Y%m%dT%H%M%SZ)"
BK="/var/backups/sneakerstore-perf/$ts"
say "3/7 backup -> $BK"
install -d -m 0700 "$BK"
tar -C "$APP" -czf "$BK/config.tgz" docker-compose.prod.yml infra
cp -p "$APP/release.env" "$BK/release.env"
[[ -f "$APP/release.prev.env" ]] && cp -p "$APP/release.prev.env" "$BK/release.prev.env"
( cd "$BK" && sha256sum config.tgz release.env > SHA256SUMS )
tar -tzf "$BK/config.tgz" docker-compose.prod.yml infra/nginx/shop/locations.conf >/dev/null || die "backup unreadable"
echo "$BK" > /var/backups/sneakerstore-perf/LAST

say "4/7 next manifest"
next="$BK/release.next.env"
cp "$APP/release.env" "$next"; chmod 600 "$next"
if [[ -n "$fe_image" ]]; then
  [[ "$fe_image" =~ ^ghcr\.io/gruntttttt/sneakerstore-frontend@sha256:[0-9a-f]{64}$ ]] || die "bad --frontend-image"
  sed -i "s|^FRONTEND_IMAGE=.*|FRONTEND_IMAGE=${fe_image}|" "$next"
fi
[[ -n "$app_version" ]] && sed -i "s|^APP_VERSION=.*|APP_VERSION=${app_version}|" "$next"
diff "$APP/release.env" "$next" | sed 's/^/   /' || true

say "5/7 install files (owner root, mode 664 like before)"
install -m 0664 -o root -g root "$PKG/files/docker-compose.prod.yml" "$APP/docker-compose.prod.yml"
install -m 0664 -o root -g root "$PKG/files/infra/nginx/shop/locations.conf" "$APP/infra/nginx/shop/locations.conf"
restore_files() { tar -C "$APP" -xzf "$BK/config.tgz" docker-compose.prod.yml infra/nginx/shop/locations.conf; say "config files restored from $BK"; }
gw="$(docker ps -q --filter label=com.docker.compose.project=sneakerstore --filter label=com.docker.compose.service=gateway | head -1)"
if [[ -n "$gw" ]]; then
  docker exec "$gw" nginx -t -q || { restore_files; die "nginx -t failed with the new locations.conf: restored, nothing deployed"; }
fi

say "6/7 deploy.sh (gates, backup, verify, automatic rollback)"
# Images already on the host (the running ones, or a frontend pre-pulled by the operator) are not pulled
# again; a missing frontend image is pulled by deploy.sh under the resource guard (root's GHCR login).
skip=1
if [[ -n "$fe_image" ]] && ! docker image inspect "$fe_image" >/dev/null 2>&1; then skip=0; fi
if ! SS_SKIP_PULL=$skip "$APP/infra/zhost/deploy.sh" --manifest "$next"; then
  restore_files
  die "deploy.sh failed (it already restored the running images if it had switched). Config files are back to the state before this run; to also recreate the containers from it run: sudo bash $PKG/rollback-perf.sh $BK"
fi

say "7/7 labs after the change"
bash "$PKG/lab-check.sh" apply-after || say "WARNING: a lab check is not OK after the change: investigate now, rollback: sudo bash $PKG/rollback-perf.sh $BK"
docker ps --filter label=com.docker.compose.project=sneakerstore --format '{{.Names}} {{.Status}}'
say "done. backup: $BK   rollback: sudo bash $PKG/rollback-perf.sh $BK"
