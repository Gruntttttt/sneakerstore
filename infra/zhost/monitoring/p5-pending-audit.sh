#!/usr/bin/env bash
# Read-only private evidence. Run only on the authorized VPS from the operator terminal.
set -euo pipefail
export LC_ALL=C TZ=UTC SYSTEMD_PAGER=cat SYSTEMD_COLORS=0

date -u +'%FT%TZ'
systemctl list-units --type=service --state=running --no-legend --no-pager |
  awk '{print $1, $3, $4}'
ps -eo comm=,rss=,pcpu= --sort=-rss | awk 'NR <= 30'
systemctl show logrotate.timer -p ActiveState -p LastTriggerUSec -p NextElapseUSecRealtime
systemctl show logrotate.service -p Result -p ExecMainStatus -p ExecMainExitTimestamp
systemd-analyze cat-config systemd/journald.conf |
  awk -F= '/^[[:space:]]*(Storage|SystemMaxUse|RuntimeMaxUse|SystemKeepFree|RuntimeKeepFree|SystemMaxFileSize|MaxRetentionSec|MaxFileSec|Compress)=/ {print}'
journalctl -q --disk-usage --no-pager
journalctl --no-pager --utc --list-boots |
  awk '$1 ~ /^-?[0-9]+$/ && $4 ~ /^[0-9-]+$/ {
         if (++boots == 1) first=$4 "T" $5 "Z"; last=$8 "T" $9 "Z"
       }
       END {if (boots) printf "journal_boot_coverage boots=%d first=%s last=%s\n", boots, first, last}'
find /var/log/journal /run/log/journal -type f \( -name '*.journal' -o -name '*.journal~' \) \
  -printf '%f %s\n' 2>/dev/null |
  awk '{size+=$2; if ($1 ~ /@/) archived++; else active++}
       END {printf "journal_file_totals active=%d archived=%d bytes=%.0f\n", active, archived, size}' || true
if [[ -r /var/lib/logrotate/status ]]; then
  awk '/sneakerstore/ {n++} END {print "shop_logrotate_entries=" n+0}' /var/lib/logrotate/status
fi
if [[ -r /etc/logrotate.d/sneakerstore ]]; then
  awk '$1 ~ /^(daily|weekly|rotate|maxage|size|maxsize|compress|delaycompress|missingok|copytruncate)$/ {print}' /etc/logrotate.d/sneakerstore
fi
docker_root=$(docker info --format '{{.DockerRootDir}}')
for service in gateway backend frontend postgres; do
  id=$(docker ps --no-trunc --filter label=com.docker.compose.project=sneakerstore \
    --filter "label=com.docker.compose.service=$service" --format '{{.ID}}')
  [[ $id =~ ^[0-9a-f]{64}$ ]] || { printf 'Missing/ambiguous service %s\n' "$service" >&2; exit 1; }
  logger=$(docker inspect --format '{{.HostConfig.LogConfig.Type}} {{index .HostConfig.LogConfig.Config "max-size"}} {{index .HostConfig.LogConfig.Config "max-file"}}' "$id")
  printf '%s %s\n' "$service" "$logger"
  log_path=$(docker inspect --format '{{.LogPath}}' "$id")
  if [[ -z "$log_path" && "$logger" == local\ * && -d "$docker_root/containers/$id/local-logs" ]]; then
    log_path="$docker_root/containers/$id/local-logs/container.log"
  fi
  if [[ -n "$log_path" && -d "$(dirname "$log_path")" ]]; then
    printf 'Log segments for %s\n' "$service"
    find "$(dirname "$log_path")" -maxdepth 1 -type f -printf '%s %TY-%Tm-%TdT%TH:%TM:%TSZ\n' | sort
    find "$(dirname "$log_path")" -maxdepth 1 -type f -printf '%f %s\n' |
      awk -v service="$service" '
        $1 ~ /\.log($|\.)/ {files++; bytes+=$2; if ($1 ~ /\.log\./) rotated++}
        END {printf "docker_log_totals service=%s files=%d rotated=%d bytes=%.0f\n", service, files, rotated, bytes}'
  else
    printf 'Log segment metadata unavailable for %s\n' "$service"
  fi
  case "$service" in
    gateway)
      docker exec "$id" nginx -T 2>/dev/null |
        awk '$1 ~ /^(worker_processes|worker_connections|worker_rlimit_nofile|keepalive|keepalive_timeout|proxy_connect_timeout|proxy_read_timeout|gzip|gzip_min_length|gzip_comp_level|limit_req|limit_req_zone|limit_req_status|proxy_cache_valid|proxy_cache_bypass|proxy_no_cache)$/'
      ;;
    backend)
      docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$id" |
        awk -F= '$1 ~ /^(RATE_LIMIT_ENABLED|API_RATE_LIMIT|AUTH_RATE_LIMIT)$/ &&
                 $2 ~ /^(true|false|[0-9]+)$/ {print}'
      docker exec "$id" node -e '
        let url;
        try {
          const fs = require("node:fs");
          const source = process.env.DATABASE_URL ||
            (process.env.DATABASE_URL_FILE && fs.readFileSync(process.env.DATABASE_URL_FILE, "utf8").trim());
          url = new URL(source);
        } catch {
          console.log("backend_pool_metadata=unavailable");
          process.exit(0);
        }
        for (const field of ["connection_limit", "pool_timeout", "connect_timeout"]) {
          const value = url.searchParams.get(field);
          console.log("backend_" + field + "=" + (value !== null && /^\d+$/.test(value) ? value : "unset"));
        }'
      ;;
    postgres)
      docker exec -u postgres -e 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=2000' \
        "$id" psql -X -w -h /var/run/postgresql -U postgres -d postgres -v ON_ERROR_STOP=1 -At \
        -c "SELECT name,setting,coalesce(unit,'') FROM pg_settings WHERE name IN
         ('shared_buffers','work_mem','maintenance_work_mem','effective_cache_size','max_connections',
          'max_wal_size','min_wal_size','checkpoint_timeout','checkpoint_completion_target','jit',
          'max_parallel_workers','max_parallel_workers_per_gather','log_min_duration_statement',
          'logging_collector','log_destination','log_rotation_age','log_rotation_size') ORDER BY name;
         SELECT 'pg_client_' || coalesce(state,'unknown'), count(*), '' FROM pg_stat_activity
          WHERE backend_type='client backend' AND pid<>pg_backend_pid() GROUP BY state ORDER BY 1"
      ;;
  esac
done
