#!/bin/bash
# Fix for the two 503 causes seen on 2026-12-16 (docs/p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md 5.7):
#   - keepalive race: upstream keepalive_timeout 30s -> 4s (below Node's 5 s)
#   - "no live upstreams" on cold image caches: own cache zone ss_img (inactive 30d) + sequential warm-up
# Config only, no image, no container restart: files are written IN PLACE (nginx.conf is a single-file bind
# mount, a new inode would stay invisible to the running gateway), then nginx -t and a graceful reload.
#   sudo bash apply-503fix.sh
set -euo pipefail
PKG="$(cd "$(dirname "$0")" && pwd)"
APP="${SS_APP_DIR:-/opt/sneakerstore}"
BKROOT=/var/backups/sneakerstore-perf
ts="$(date -u +%Y%m%dT%H%M%SZ)"; BK="$BKROOT/${ts}-503fix"
say() { printf '%s [503fix] %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
die() { say "STOP: $*"; exit 1; }
[[ $EUID -eq 0 ]] || die "run with sudo"
gw="$(docker ps -q --filter label=com.docker.compose.project=sneakerstore --filter label=com.docker.compose.service=gateway)"
[[ -n "$gw" ]] || die "gateway container not running"

say "0/7 labs before the change"
out="$(bash "$PKG/lab-check.sh" 503fix-before)"; printf '%s\n' "$out"; grep -q 'result LABS_OK' <<< "$out" || die "labs not OK before the change"

say "1/7 package checksums"
(cd "$PKG" && sha256sum -c --quiet SHA256SUMS-503fix) || die "package checksum mismatch"

say "2/7 host files must be the deployed versions (or already this fix)"
declare -A OLD=( [infra/nginx/nginx.conf]="$(sed -n 's/^old \(.*\)  infra\/nginx\/nginx.conf$/\1/p' "$PKG/SHA256SUMS-503fix.expect")"
                 [infra/nginx/shop/locations.conf]="$(sed -n 's/^old \(.*\)  infra\/nginx\/shop\/locations.conf$/\1/p' "$PKG/SHA256SUMS-503fix.expect")" )
applied=0
for f in "${!OLD[@]}"; do
  h="$(sha256sum "$APP/$f" | cut -d' ' -f1)"; n="$(sha256sum "$PKG/files503/$f" | cut -d' ' -f1)"
  [[ "$h" == "${OLD[$f]}" || "$h" == "$n" ]] || die "$f on host ($h) is neither the deployed version nor this fix: drift, inspect first"
  [[ "$h" == "$n" ]] && applied=$((applied+1))
done
if (( applied == ${#OLD[@]} )); then
  # Already applied: keep the existing backup and LAST-503fix pointer (a new backup would hold the fixed files
  # and make the default rollback a no-op). Only warm the cache again.
  say "already applied (backup kept: $(cat "$BKROOT/LAST-503fix" 2>/dev/null || echo none)); warming the image cache only"
  bash "$PKG/warm-images.sh" "$PKG/images-458b116.txt" || true
  exit 0
fi

say "3/7 backup -> $BK"
install -d -m 0700 "$BK"
for f in "${!OLD[@]}"; do install -D -m 0644 "$APP/$f" "$BK/$f"; done
(cd "$BK" && sha256sum infra/nginx/nginx.conf infra/nginx/shop/locations.conf > SHA256SUMS)
printf '%s\n' "$BK" > "$BKROOT/LAST-503fix"

restore() { for f in "${!OLD[@]}"; do cat "$BK/$f" > "$APP/$f"; done; }
say "4/7 write in place (inode, owner and mode kept)"
for f in "${!OLD[@]}"; do
  ino="$(stat -c %i "$APP/$f")"; cat "$PKG/files503/$f" > "$APP/$f"
  [[ "$(stat -c %i "$APP/$f")" == "$ino" ]] || { restore; die "inode changed for $f (restored)"; }
done

say "5/7 nginx -t inside the gateway"
if ! docker exec "$gw" nginx -t; then restore; docker exec "$gw" nginx -t || true; die "nginx -t failed: files restored, running config unchanged"; fi

say "6/7 graceful reload and checks"
docker exec "$gw" nginx -s reload
sleep 3
H="Host: sneakerstore.duonghieuduc.id.vn"
for u in /healthz /frontend-health /api/health/live /products; do
  c="$(curl -s -o /dev/null -w '%{http_code}' -H "$H" --max-time 10 "http://127.0.0.1:8188$u")"
  say "   $u -> $c"; [[ "$c" == 200 ]] || { restore; docker exec "$gw" nginx -s reload; die "$u answered $c after reload: restored and reloaded the old config"; }
done
say "   warm the image cache, one request at a time"
bash "$PKG/warm-images.sh" "$PKG/images-458b116.txt" || say "   warm-up reported errors (see above); config stays, rerun warm-images.sh later"

say "7/7 labs after the change"
out="$(bash "$PKG/lab-check.sh" 503fix-after)"; printf '%s\n' "$out"; grep -q 'result LABS_OK' <<< "$out" || say "WARNING: labs not OK after the change: rollback with sudo bash $PKG/rollback-503fix.sh"
say "done. backup: $BK   rollback: sudo bash $PKG/rollback-503fix.sh"
