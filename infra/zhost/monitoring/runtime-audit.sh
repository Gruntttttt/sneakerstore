#!/usr/bin/env bash
# Read-only inventory, for an authorized operator over an existing SSH connection.
set -u
export LC_ALL=C
date -u +'%Y-%m-%dT%H:%M:%SZ'
hostnamectl | awk '! /Machine ID:|Boot ID:/'
uname -a
lscpu
free -m
swapon --show
df -h -x overlay
df -i -x overlay
uptime
cat /proc/pressure/cpu /proc/pressure/memory
systemctl show sneakerstore.slice -p ActiveState -p CPUQuotaPerSecUSec -p MemoryMax -p MemorySwapMax
systemctl list-timers 'sneakerstore-*' --no-pager
systemctl is-active sneakerstore-guard.timer sneakerstore-watchdog.timer sneakerstore-backup.timer
docker info --format 'Docker version={{.ServerVersion}} cgroup={{.CgroupVersion}} driver={{.CgroupDriver}} root={{.DockerRootDir}}'
docker compose version --short
docker ps --format '{{.Names}} {{.Status}}'
docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}} {{.NetIO}} {{.BlockIO}}'
docker network ls --format '{{.Name}} {{.Driver}}'
docker system df
for service in gateway backend frontend postgres cloudflared; do
  container=$(docker ps --filter label=com.docker.compose.project=sneakerstore \
    --filter "label=com.docker.compose.service=$service" --format '{{.ID}}' | head -1)
  [[ -n "$container" ]] || continue
  docker inspect --format '{{.Name}} cpu={{.HostConfig.NanoCpus}} memory={{.HostConfig.Memory}} swap={{.HostConfig.MemorySwap}} parent={{.HostConfig.CgroupParent}} restarts={{.RestartCount}} networks={{range $key, $value := .NetworkSettings.Networks}}{{$key}} {{end}}' "$container"
  case "$service" in
    gateway)
      docker exec "$container" nginx -v
      docker exec "$container" nginx -T 2>/dev/null |
        awk '$1 ~ /^(worker_processes|worker_connections|keepalive|keepalive_timeout|proxy_connect_timeout|proxy_send_timeout|proxy_read_timeout|gzip|gzip_comp_level|limit_req_zone|limit_conn_zone|proxy_cache_valid)$/'
      ;;
    backend|frontend)
      docker exec "$container" node -e 'const v8=require("node:v8"); console.log(JSON.stringify({node:process.version,heapLimit:v8.getHeapStatistics().heap_size_limit,uv:process.env.UV_THREADPOOL_SIZE||"default",rateLimit:process.env.API_RATE_LIMIT||"default"}))'
      ;;
    postgres)
      docker exec -u postgres "$container" psql -X -U postgres -d sneakerstore -c 'SHOW server_version; SHOW max_connections; SHOW shared_buffers; SHOW work_mem; SHOW log_min_duration_statement; SELECT tablename,indexname FROM pg_indexes WHERE schemaname=current_schema() ORDER BY tablename,indexname;'
      ;;
  esac
done
for route in healthz frontend-health api/health/live api/health; do
  printf '%s ' "$route"
  curl -sS --max-time 3 -w ' HTTP %{http_code}\n' "http://127.0.0.1:8188/$route"
done
for probe in grafana:3000/api/health kuma:3001/ prometheus:9090/-/healthy node_exporter:9100/; do
  printf '%s ' "${probe%%:*}"
  curl -sS --max-time 3 -o /dev/null -w 'HTTP %{http_code}\n' "http://127.0.0.1:${probe#*:}"
done
systemctl is-active haproxy apache2 mysql containerd tailscaled
