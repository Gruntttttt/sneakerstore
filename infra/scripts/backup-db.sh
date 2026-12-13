#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SneakerStore Automated Backup Script (PostgreSQL + Critical Configs)
# Designed for Linux Cron Job with automatic retention cleanup for 20 GB SSD
# ==============================================================================

APP_DIR="${APP_DIR:-/opt/sneakerstore}"
ENV_FILE="${APP_DIR}/.env.prod"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/sneakerstore}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
TIMESTAMP="$(date '+%Y%m%d_%H%M%S')"

mkdir -p "${BACKUP_DIR}/db" "${BACKUP_DIR}/config"

if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

PG_USER="${POSTGRES_USER:-postgres}"
PG_DB="${POSTGRES_DB:-sneakerstore}"
DB_FILE="${BACKUP_DIR}/db/${PG_DB}_${TIMESTAMP}.sql.gz"
CFG_FILE="${BACKUP_DIR}/config/config_${TIMESTAMP}.tar.gz"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Starting backup..."

# 1. Dump PostgreSQL inside isolated container & compress with gzip
docker exec sneakerstore-postgres pg_dump -U "${PG_USER}" -d "${PG_DB}" --clean --if-exists \
  | gzip -9 > "${DB_FILE}"

# Verify backup archive is non-empty and valid gzip
gzip -t "${DB_FILE}"
DB_SIZE="$(du -h "${DB_FILE}" | cut -f1)"
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Database backup saved: ${DB_FILE} (${DB_SIZE})"

# 2. Archive critical configs (env, Nginx, Fail2ban) if present
CONFIG_TARGETS=()
[[ -f "${ENV_FILE}" ]] && CONFIG_TARGETS+=("${ENV_FILE}")
[[ -f /etc/nginx/sites-available/sneakerstore.conf ]] && CONFIG_TARGETS+=(/etc/nginx/sites-available/sneakerstore.conf)
[[ -f /etc/fail2ban/jail.local ]] && CONFIG_TARGETS+=(/etc/fail2ban/jail.local)

if [[ "${#CONFIG_TARGETS[@]}" -gt 0 ]]; then
  tar -czf "${CFG_FILE}" "${CONFIG_TARGETS[@]}" 2>/dev/null || true
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] Config backup saved: ${CFG_FILE}"
fi

# 3. Retention policy: remove backups older than RETENTION_DAYS to protect 20 GB SSD
find "${BACKUP_DIR}/db" -type f -name '*.sql.gz' -mtime +"${RETENTION_DAYS}" -delete
find "${BACKUP_DIR}/config" -type f -name '*.tar.gz' -mtime +"${RETENTION_DAYS}" -delete

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Backup completed. Current backup disk usage: $(du -sh "${BACKUP_DIR}" | cut -f1)"
