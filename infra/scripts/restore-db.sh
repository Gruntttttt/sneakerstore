#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SneakerStore Database Restore Script
# Usage: ./infra/scripts/restore-db.sh /var/backups/sneakerstore/db/sneakerstore_YYYYMMDD_HHMMSS.sql.gz [--yes]
# ==============================================================================

BACKUP_FILE="${1:-}"
AUTO_CONFIRM="${2:-}"
APP_DIR="${APP_DIR:-/opt/sneakerstore}"
ENV_FILE="${APP_DIR}/.env.prod"

if [[ -z "${BACKUP_FILE}" || ! -f "${BACKUP_FILE}" ]]; then
  echo "Usage: $0 <path-to-backup.sql.gz> [--yes]" >&2
  echo "Available backups:"
  ls -lh /var/backups/sneakerstore/db/*.sql.gz 2>/dev/null || echo "  (none found)"
  exit 1
fi

if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

PG_USER="${POSTGRES_USER:-postgres}"
PG_DB="${POSTGRES_DB:-sneakerstore}"

gzip -t "${BACKUP_FILE}"

if [[ "${AUTO_CONFIRM}" != "--yes" ]]; then
  read -r -p "Restore database '${PG_DB}' from '${BACKUP_FILE}'? Current data will be overwritten! (yes/no): " ans
  if [[ "${ans}" != "yes" ]]; then
    echo "Restore cancelled."
    exit 0
  fi
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Restoring ${PG_DB} from ${BACKUP_FILE}..."
gunzip -c "${BACKUP_FILE}" | docker exec -i sneakerstore-postgres psql -U "${PG_USER}" -d "${PG_DB}" -v ON_ERROR_STOP=1 >/dev/null

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Verifying restored tables..."
docker exec sneakerstore-postgres psql -U "${PG_USER}" -d "${PG_DB}" -c \
  "SELECT 'products' AS table_name, COUNT(*) FROM products UNION ALL SELECT 'orders', COUNT(*) FROM orders UNION ALL SELECT 'users', COUNT(*) FROM users;"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Database restore completed successfully!"
