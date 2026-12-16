#!/bin/bash
# After window B, READ-ONLY: sudo bash ~/ss-perf/postB-root-collect.sh   (prints no IPs, cookies or secrets)
set -u
out=/home/ssadmin/ss-perf/postB-root-$(date -u +%Y%m%dT%H%M%SZ).txt
gw=$(docker ps -q --filter label=com.docker.compose.project=sneakerstore --filter label=com.docker.compose.service=gateway)
{
echo "== $(date -Is) window B post-check (read-only)"
echo "== release files"
grep -E '^(APP_VERSION|[A-Z_]*IMAGE)=' /opt/sneakerstore/release.env
echo "-- release.prev.env"; grep -E '^(APP_VERSION|[A-Z_]*IMAGE)=' /opt/sneakerstore/release.prev.env 2>&1
echo "== frontend images on host (rollback needs the old one)"
docker image ls --digests --format '{{.Repository}} {{.Digest}} {{.Size}}' | grep -E 'sneakerstore-(frontend|backend)'
echo "== root GHCR credentials after logout (presence only)"
if [ -f /root/.docker/config.json ]; then grep -q '"ghcr.io"' /root/.docker/config.json && echo "ghcr.io entry STILL PRESENT" || echo "no ghcr.io entry"; else echo "no /root/.docker/config.json"; fi
echo "== deploy run log"; ls -l /var/lib/sneakerstore/deploy/20261216T040625Z-1720661.* 2>&1; cat /var/lib/sneakerstore/deploy/20261216T040625Z-1720661.rc 2>&1
echo "== gateway: status counts since 04:06 UTC (window B)"
L=$(mktemp); docker logs --since 2026-12-16T04:06:00Z "$gw" 2>/dev/null | grep '^{"t"' > "$L"
python3 - "$L" <<'PY'
import json,sys,collections
rows=[]
for line in open(sys.argv[1]):
    try: rows.append(json.loads(line))
    except Exception: pass
c=collections.Counter(r.get('s') for r in rows); print('requests',len(rows),'status',dict(sorted(c.items())))
print('-- non-2xx/3xx (time, method, path, status, request_time, upstream status/time)')
for r in rows:
    if int(r.get('s',0))>=400: print(r['t'],r.get('m'),r.get('u','').split('?')[0][:90],r.get('s'),r.get('rt'),r.get('us'),r.get('urt'))
print('-- slow requests > 5 s')
for r in rows:
    if float(r.get('rt') or 0)>5: print(r['t'],r.get('m'),r.get('u','').split('?')[0][:90],r.get('s'),r.get('rt'),r.get('us'),r.get('urt'))
print('-- window 04:22:30-04:24:15 (failed measurement run): requests for the detail page and its images')
for r in rows:
    if '04:22:30'<=r['t'][11:19]<='04:24:15' and ('velocity' in r.get('u','') or '/_next/' in r.get('u','') or '/images/' in r.get('u','')):
        print(r['t'][11:19],r.get('m'),r.get('u','').split('?')[0][:80],r.get('s'),r.get('rt'),r.get('us'))
PY
rm -f "$L"
} 2>&1 | tee "$out"
chown ssadmin:ssadmin "$out"; echo "saved $out"
