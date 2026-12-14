#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SneakerStore Production Deploy Script with Health Check & Automatic Rollback
# Executed on VPS via GitHub Actions SSH (or manually by operator)
# Usage: ./infra/scripts/deploy.sh <IMAGE_TAG>
# ==============================================================================

# P5: superseded. docker-compose.prod.yml now takes digest-pinned BACKEND_IMAGE / FRONTEND_IMAGE /
# MIGRATE_IMAGE and file-based secrets; this tag-based script would start an incomplete stack.
echo "infra/scripts/deploy.sh is superseded by infra/zhost/deploy.sh (digest manifest, backup, rollback)." >&2
exit 2
NEW_TAG="${1:?Usage: $0 <image-tag>}"
APP_DIR="${APP_DIR:-/opt/sneakerstore}"
COMPOSE_FILE="${APP_DIR}/docker-compose.prod.yml"
ENV_FILE="${APP_DIR}/.env.prod"
LAST_GOOD_FILE="${APP_DIR}/.last_good_tag"
LOG_FILE="/var/log/sneakerstore/deploy.log"

mkdir -p "$(dirname "${LOG_FILE}")" 2>/dev/null || LOG_FILE="${APP_DIR}/deploy.log"

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "${LOG_FILE}"
}

if [[ ! -f "${ENV_FILE}" ]]; then
  log "ERROR: Missing ${ENV_FILE}. Create it before deploying."
  exit 1
fi

PREVIOUS_TAG=""
if [[ -f "${LAST_GOOD_FILE}" ]]; then
  PREVIOUS_TAG="$(tr -d '[:space:]' < "${LAST_GOOD_FILE}")"
fi

set_env_tag() {
  local tag="$1"
  if grep -q '^APP_TAG=' "${ENV_FILE}"; then
    sed -i "s/^APP_TAG=.*/APP_TAG=${tag}/" "${ENV_FILE}"
  else
    echo "APP_TAG=${tag}" >> "${ENV_FILE}"
  fi
}

check_health() {
  local max_attempts=15
  local delay=2

  for ((i = 1; i <= max_attempts; i++)); do
    local live_ok=0
    local ready_ok=0
    local fe_ok=0

    if curl -fsS --max-time 3 http://127.0.0.1:4000/api/health/live >/dev/null 2>&1; then
      live_ok=1
    fi
    if curl -fsS --max-time 4 http://127.0.0.1:4000/api/health | grep -q '"database":"up"'; then
      ready_ok=1
    fi
    if curl -fsS --max-time 3 http://127.0.0.1:3000/frontend-health >/dev/null 2>&1; then
      fe_ok=1
    fi

    if [[ "${live_ok}" -eq 1 && "${ready_ok}" -eq 1 && "${fe_ok}" -eq 1 ]]; then
      log "Health Check PASSED (attempt ${i}/${max_attempts}): backend live=OK, db=UP, frontend=OK."
      return 0
    fi

    log "Waiting for health check (${i}/${max_attempts}) [backend_live=${live_ok} db_ready=${ready_ok} frontend=${fe_ok}]..."
    sleep "${delay}"
  done

  return 1
}

rollback() {
  if [[ -z "${PREVIOUS_TAG}" || "${PREVIOUS_TAG}" == "${NEW_TAG}" ]]; then
    log "ROLLBACK SKIPPED: No previous stable tag recorded."
    return 1
  fi

  log "!!! INITIATING AUTOMATIC ROLLBACK to previous stable tag: ${PREVIOUS_TAG} !!!"
  set_env_tag "${PREVIOUS_TAG}"
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" pull backend frontend
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d --no-deps backend frontend

  if check_health; then
    log "ROLLBACK SUCCEEDED: System restored cleanly to stable tag ${PREVIOUS_TAG}."
  else
    log "CRITICAL: Rollback health check also failed — manual inspection required!"
  fi
}

log "========================================================================"
log "Starting deployment: NEW_TAG=${NEW_TAG} (PREVIOUS_GOOD=${PREVIOUS_TAG:-none})"

cd "${APP_DIR}"

# 1. Ensure PostgreSQL is running and healthy
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d postgres

# 2. Switch APP_TAG & pull pre-built images from registry (no build on VPS!)
set_env_tag "${NEW_TAG}"
if ! docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" pull backend frontend; then
  log "ERROR: Failed to pull images for tag ${NEW_TAG}."
  rollback || true
  exit 1
fi

# 3. Run Prisma database migrations safely using the new backend image
log "Running Prisma database migrations (prisma migrate deploy)..."
if ! docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" run --rm --no-deps backend npx prisma migrate deploy; then
  log "ERROR: Database migration failed!"
  rollback || true
  exit 1
fi

# 4. Restart application containers
log "Updating backend and frontend containers..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d --remove-orphans backend frontend

# 5. Verify full stack Health Check (Frontend + Backend + PostgreSQL)
if check_health; then
  echo "${NEW_TAG}" > "${LAST_GOOD_FILE}"
  log "Deployment SUCCESSFUL! Recorded stable tag: ${NEW_TAG}"
  # Keep disk usage low on 20 GB SSD while preserving recent rollback images
  docker image prune -f --filter "until=72h" >/dev/null 2>&1 || true
  exit 0
else
  log "ERROR: Health Check FAILED for tag ${NEW_TAG}! Dumping recent logs..."
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" logs --tail=40 backend frontend | tee -a "${LOG_FILE}" || true
  rollback || true
  exit 1
fi
