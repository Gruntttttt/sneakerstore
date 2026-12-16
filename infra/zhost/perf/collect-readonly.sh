#!/usr/bin/env bash
# READ-ONLY snapshot for the performance work (run by the operator: sudo bash collect-readonly.sh).
# Changes nothing: no restart, no docker run/rm/prune, no config edit, no DB write.
# Output: /home/ssadmin/ss-perf/collect-<UTC>.txt (owner ssadmin, 0640). Secrets are never printed:
# release.env is filtered to image/version keys only; no env/secret files are read.
set -u
out=/home/ssadmin/ss-perf/collect-$(date -u +%Y%m%dT%H%M%SZ).txt
mkdir -p /home/ssadmin/ss-perf
exec > >(tee "$out") 2>&1
sec() { printf '\n===== %s\n' "$*"; }
P=/opt/sneakerstore

sec date; date -Is; uptime
sec release.env '(image/version keys only)'
grep -hE '^(BACKEND_IMAGE|FRONTEND_IMAGE|MIGRATE_IMAGE|APP_VERSION)=' $P/release.env $P/release.prev.env 2>&1 | sed 's/^/  /'
ls -l --time-style=+%F_%T $P/release*.env 2>&1
sec 'git / package version on host'
ls -la $P | head -40
cat $P/.package-version $P/PACKAGE_COMMIT $P/VERSION 2>/dev/null
sec 'config checksums (compare with Git)'
( cd $P && sha256sum docker-compose.prod.yml infra/nginx/nginx.conf infra/nginx/shop/*.conf infra/postgres/postgresql.conf \
    infra/zhost/*.sh infra/cloudflared/config.yml 2>&1 )
sec 'docker ps -a (ALL projects, labs included)'
docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Label "com.docker.compose.project"}}' 2>&1
sec 'docker stats --no-stream'
docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.PIDs}}' 2>&1
sec 'shop containers: image, health config, restarts, health log'
for c in $(docker ps -aq --filter label=com.docker.compose.project=sneakerstore); do
  docker inspect -f '{{.Name}} image={{.Config.Image}} restarts={{.RestartCount}} started={{.State.StartedAt}} health={{if .State.Health}}{{.State.Health.Status}} fails={{.State.Health.FailingStreak}}{{end}} hc={{if .Config.Healthcheck}}{{json .Config.Healthcheck}}{{end}} mem={{.HostConfig.Memory}} cpus={{.HostConfig.NanoCpus}} cgroupParent={{.HostConfig.CgroupParent}}' "$c" 2>&1
  docker inspect -f '   last health runs: {{range .State.Health.Log}}{{.Start.Format "15:04:05"}}/{{.ExitCode}} {{end}}' "$c" 2>/dev/null
done
sec 'images of project (digests)'
docker image ls --digests --format 'table {{.Repository}}\t{{.Tag}}\t{{.Digest}}\t{{.ID}}\t{{.Size}}' 2>&1 | grep -iE 'sneaker|REPOSITORY|postgres|nginx|cloudflared|certbot'
sec 'docker system df (read-only)'
docker system df 2>&1
sec 'gateway nginx: access log summary of the last 12 h (counts only, no IPs)'
gw=$(docker ps -q --filter label=com.docker.compose.project=sneakerstore --filter label=com.docker.compose.service=gateway | head -1)
[ -z "$gw" ] && gw=$(docker ps -q --filter label=com.docker.compose.project=sneakerstore --filter name=gateway | head -1)
echo "gateway container: $gw"
if [ -n "$gw" ]; then
  L=$(mktemp); docker logs --since 12h "$gw" 2>/dev/null | grep '^{"t"' > "$L"
  echo "requests in 12h: $(wc -l < "$L")"
  echo "-- by path class:"; grep -oE '"u":"[^"?]*' "$L" | sed -E 's/"u":"//; s#^(/_next/static/|/images/|/uploads/|/api/[a-z]+|/[a-z-]*).*#\1#' | sort | uniq -c | sort -rn | head -25
  echo "-- by status:"; grep -oE '"s":[0-9]+' "$L" | sort | uniq -c | sort -rn | head
  echo "-- upstream cache status:"; grep -oE '"uc":"[A-Z]*"' "$L" | sort | uniq -c
  echo "-- request_time p50/p95/max (s) for HTML '/', /products, /api/storefront:"
  for pat in '"u":"/"' '"u":"/products"' '"u":"/api/storefront/home'; do
    grep -F "$pat" "$L" | grep -oE '"rt":[0-9.]+' | cut -d: -f2 | sort -n | awk -v p="$pat" '{a[NR]=$1} END{if(NR) printf "  %-28s n=%d p50=%s p95=%s max=%s\n", p, NR, a[int((NR+1)/2)], a[int(NR*0.95+0.5)>0?int(NR*0.95+0.5):1], a[NR]}'
  done
  rm -f "$L"
  docker exec "$gw" sh -c 'du -sh /var/cache/nginx/shop 2>/dev/null; ls /var/cache/nginx/shop | wc -l' 2>&1
fi
sec 'product data (read-only SELECTs)'
pg=$(docker ps -q --filter label=com.docker.compose.project=sneakerstore --filter label=com.docker.compose.service=postgres | head -1)
echo "postgres container: $pg"
if [ -n "$pg" ]; then
  docker exec -u postgres "$pg" psql -X -d sneakerstore -v ON_ERROR_STOP=0 -P pager=off -c "
    select 'products' t, count(*) from \"Product\" union all
    select 'product_images', count(*) from \"ProductImage\" union all
    select 'variants', count(*) from \"ProductVariant\" union all
    select 'banners', count(*) from \"Banner\";" \
    -c "select split_part(url,'/',2) as root, count(*) from \"ProductImage\" group by 1 order by 2 desc;" \
    -c "select left(\"imageUrl\",40) as banner_img, count(*) from \"Banner\" group by 1 order by 2 desc limit 15;" \
    -c "select datname, numbackends, xact_commit, blks_hit, blks_read, round(100.0*blks_hit/nullif(blks_hit+blks_read,0),2) hit_pct, temp_files, deadlocks from pg_stat_database where datname='sneakerstore';" \
    -c "select relname, n_live_tup, seq_scan, idx_scan, n_dead_tup from pg_stat_user_tables order by seq_scan desc limit 12;" \
    -c "select pg_size_pretty(pg_database_size('sneakerstore')) db_size;" \
    -c "show shared_buffers; show max_connections; show work_mem; show effective_cache_size;" \
    -c "select count(*) filter (where state='idle') idle, count(*) filter (where state='active') active, count(*) total from pg_stat_activity where datname='sneakerstore';" 2>&1
fi
sec 'uploads volume (sizes only)'
up=$(docker volume ls -q | grep -E '^sneakerstore_uploads$' | head -1)
[ -n "$up" ] && { mp=$(docker volume inspect -f '{{.Mountpoint}}' "$up"); du -sh "$mp"; find "$mp" -type f | sed -E 's/.*\.//' | sort | uniq -c; }
sec 'guard / watchdog last runs'
journalctl -u sneakerstore-guard.service --since -2h --no-pager -o cat 2>&1 | grep -v '^$' | tail -8
journalctl -u sneakerstore-watchdog.service --since -24h --no-pager -o cat 2>&1 | grep -v '^$' | tail -8
cat /var/lib/sneakerstore/guard.state /run/sneakerstore/guard.state 2>/dev/null | head -20
sec 'lab containers & services status'
systemctl is-active haproxy apache2 mysql docker 2>&1 | paste -sd' '
sec end
chown ssadmin:ssadmin "$out"; chmod 0640 "$out"
echo "written: $out"
