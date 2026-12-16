#!/bin/bash
# Window B pre-check, run as: sudo bash ~/ss-perf/preB-root-check.sh   (READ-ONLY: changes nothing)
set -u
out=/home/ssadmin/ss-perf/preB-root-$(date -u +%Y%m%dT%H%M%SZ).txt
{
echo "== $(date -Is) window B pre-check (read-only)"
echo "== window A backup (LAST)"; cat /var/backups/sneakerstore-perf/LAST 2>&1
echo "== release files"; ls -l /opt/sneakerstore/release*.env 2>&1
grep -E '^(APP_VERSION|[A-Z_]*IMAGE)=' /opt/sneakerstore/release.env
[ -f /opt/sneakerstore/release.prev.env ] && { echo "-- release.prev.env:"; grep -E '^(APP_VERSION|[A-Z_]*IMAGE)=' /opt/sneakerstore/release.prev.env; } || echo "no release.prev.env (disk gate 5360 MiB)"
echo "== images kept for rollback"
for d in 0301145b050fa369fc6b717452e5bef9108976360f943de0db1608f8761f8152 03f4e0f65ae253dcd9260fe0e6a8d9059bda95480b25cda4a3c2f01c01be45ae; do
  docker image inspect "ghcr.io/gruntttttt/sneakerstore-frontend@sha256:$d" --format "frontend ${d:0:12} present id={{.Id}}" 2>/dev/null || echo "frontend ${d:0:12} NOT on host"
done
docker image ls --digests --format '{{.Repository}} {{.Digest}} {{.Size}}' | grep -E 'sneakerstore-(frontend|backend)' 
echo "== root GHCR credentials (presence only, no secret printed)"
if [ -f /root/.docker/config.json ]; then grep -q '"ghcr.io"' /root/.docker/config.json && echo "root has a ghcr.io entry" || echo "root config.json without ghcr.io"; grep -o '"credsStore"[^,}]*' /root/.docker/config.json || true; else echo "no /root/.docker/config.json"; fi
echo "== guard latch"; ls -l /var/lib/sneakerstore/guard.stopped 2>&1
echo "== last deploy runs"; ls -t /var/lib/sneakerstore/deploy/*.rc 2>/dev/null | head -3 | while read f; do echo "$f rc=$(cat "$f")"; done
echo "== preflight.sh --update (read-only gates)"
/opt/sneakerstore/infra/zhost/preflight.sh --update; echo "preflight rc=$?"
} 2>&1 | tee "$out"
chown ssadmin:ssadmin "$out"; echo "saved $out"
