#!/usr/bin/env bash
# Read-only inventory. Run with an authorized account that can inspect Docker.
set -uo pipefail
export LC_ALL=C
incomplete=0

date -u +'%Y-%m-%dT%H:%M:%SZ'
hostname
nproc
free -m
swapon --show
df -Pm /
uptime
cat /proc/pressure/cpu /proc/pressure/memory
systemctl show sneakerstore.slice -p ActiveState -p CPUQuotaPerSecUSec -p MemoryCurrent -p MemoryMax -p MemorySwapMax
systemctl list-timers 'sneakerstore-*' logrotate.timer --all --no-pager
for unit in docker.service sneakerstore-guard.timer sneakerstore-watchdog.timer logrotate.timer \
  prometheus-node-exporter.service prometheus.service grafana-server.service \
  sneakerstore-shop-collector.service sneakerstore-shop-collector.timer \
  sneakerstore-nginx-collector.service sneakerstore-nginx-collector.timer; do
  systemctl show "$unit" -p Id -p LoadState -p ActiveState -p FragmentPath
done

for route in healthz frontend-health api/health/live; do
  printf '%s ' "$route"
  curl --noproxy '*' -fsS --max-time 3 -w '\nHTTP %{http_code}\n' "http://127.0.0.1:8188/$route" || incomplete=1
done
printf '\nNode Exporter textfile\n'
stat -c '%a %U %G %n' /var/lib/prometheus/node-exporter || incomplete=1
curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:9100/metrics |
  awk '/^node_exporter_build_info|^node_textfile_|^sneakerstore_(nginx_)?sample_unixtime/ {print}' ||
  { printf 'Node Exporter scrape failed\n' >&2; incomplete=1; }

if ! docker_root=$(docker info --format '{{.DockerRootDir}}'); then
  printf 'Docker audit incomplete: the current account cannot inspect the Docker daemon.\n' >&2
  exit 1
fi
docker info --format 'Docker version={{.ServerVersion}} cgroup={{.CgroupVersion}} driver={{.CgroupDriver}} root={{.DockerRootDir}}'
df -Pm "$docker_root"
docker ps -a --filter label=com.docker.compose.project=sneakerstore \
  --format '{{.Label "com.docker.compose.service"}} {{.Image}} {{.Status}} {{.Ports}}'

for service in gateway backend frontend postgres; do
  ids=$(docker ps --no-trunc --filter label=com.docker.compose.project=sneakerstore \
    --filter "label=com.docker.compose.service=$service" --format '{{.ID}}')
  if [[ ! "$ids" =~ ^[0-9a-f]{64}$ ]]; then
    printf 'Expected exactly one running Shop container for %s\n' "$service" >&2
    incomplete=1
    continue
  fi
  container=$ids
  docker inspect --format '{{.Name}} cpu={{.HostConfig.NanoCpus}} memory={{.HostConfig.Memory}} swap={{.HostConfig.MemorySwap}} parent={{.HostConfig.CgroupParent}} tty={{.Config.Tty}} log={{.HostConfig.LogConfig.Type}} max-size={{index .HostConfig.LogConfig.Config "max-size"}} max-file={{index .HostConfig.LogConfig.Config "max-file"}} restarts={{.RestartCount}}' "$container" ||
    incomplete=1
  if [[ ! -r "/sys/fs/cgroup/sneakerstore.slice/docker-$container.scope/memory.current" ]]; then
    printf 'Missing expected readable Docker scope for %s\n' "$service" >&2
    incomplete=1
  fi
  case "$service" in
    gateway)
      docker exec "$container" nginx -v || incomplete=1
      docker exec "$container" nginx -T 2>/dev/null |
        awk '$1 ~ /^(worker_processes|worker_connections|worker_rlimit_nofile|keepalive|keepalive_timeout|gzip|gzip_comp_level|gzip_min_length|gzip_vary|limit_req_zone|limit_conn_zone|proxy_cache_valid|proxy_cache_bypass|proxy_no_cache|access_log|error_log)$/ ||
             ($1 == "log_format" && $2 == "shop") || ($1 == "location" && $0 ~ /images\/_v\//)' ||
        incomplete=1
      ;;
    postgres)
      docker inspect --format '{{range .Mounts}}{{println .Source .Destination}}{{end}}' "$container" |
        awk '$2 == "/etc/postgresql/postgresql.conf" {print}' || incomplete=1
      # One metadata-only query on the local admin database, with a read-only transaction and a short timeout.
      docker exec -u postgres -e 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=2000' \
        "$container" psql -X -w -h /var/run/postgresql -U postgres -d postgres -v ON_ERROR_STOP=1 -At \
        -c "SELECT name, setting, coalesce(unit, '') FROM pg_settings WHERE name IN
            ('server_version','max_connections','shared_buffers','work_mem','jit',
             'max_parallel_workers','max_wal_size','log_min_duration_statement','log_lock_waits',
             'idle_in_transaction_session_timeout') ORDER BY name" || incomplete=1
      ;;
  esac
done
exit "$incomplete"
