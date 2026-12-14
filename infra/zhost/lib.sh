#!/usr/bin/env bash
# Shared settings for the SneakerStore Zhost scripts. Sourced, never executed.
# Everything is scoped to ONE Compose project ("sneakerstore"); nothing here touches the labs,
# other Compose projects, HAProxy, UFW, Tailscale or Cloudflare.

SS_APP_DIR="${SS_APP_DIR:-/opt/sneakerstore}"
SS_PROJECT="${SS_PROJECT:-sneakerstore}"
SS_ENV_FILE="${SS_ENV_FILE:-${SS_APP_DIR}/.env.prod}"
SS_COMPOSE_FILE="${SS_COMPOSE_FILE:-${SS_APP_DIR}/docker-compose.prod.yml}"
SS_OVERRIDE="${SS_OVERRIDE:-}"                      # extra -f file (staging tests only)
SS_RELEASE_FILE="${SS_RELEASE_FILE:-${SS_APP_DIR}/release.env}"   # image digests of the running release
SS_BACKUP_DIR="${SS_BACKUP_DIR:-/var/backups/sneakerstore}"
SS_LOCK_DIR="${SS_LOCK_DIR:-/run/lock}"

ss_log() { printf '%s [%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${SS_SCRIPT:-sneakerstore}" "$*" >&2; }
ss_die() { ss_log "ERROR: $*"; exit 1; }

ss_compose() {
  local args=(compose -p "${SS_PROJECT}" --env-file "${SS_ENV_FILE}")
  [[ -f "${SS_RELEASE:-${SS_RELEASE_FILE}}" ]] && args+=(--env-file "${SS_RELEASE:-${SS_RELEASE_FILE}}")
  args+=(-f "${SS_COMPOSE_FILE}")
  [[ -n "${SS_OVERRIDE}" ]] && args+=(-f "${SS_OVERRIDE}")
  # Shell variables would otherwise override the validated manifest and selected profile.
  env -u BACKEND_IMAGE -u FRONTEND_IMAGE -u MIGRATE_IMAGE -u APP_VERSION -u COMPOSE_PROFILES \
    docker "${args[@]}" "$@"
}

# Container name of a service of THIS project only (empty if not running).
ss_container() {
  docker ps --filter "label=com.docker.compose.project=${SS_PROJECT}" \
    --filter "label=com.docker.compose.service=$1" --format '{{.Names}}' | sed -n '1p'
}

# Exclusive lock shared by deploy/backup/restore so they never overlap.
ss_lock() {
  if ! command -v flock >/dev/null; then
    [[ "$OSTYPE" == msys && "$SS_PROJECT" == p5* ]] || ss_die "flock required"
    ss_log "WARNING: Git Bash staging only, running unlocked"
    return 0
  fi
  mkdir -p "${SS_LOCK_DIR}"
  exec 9>"${SS_LOCK_DIR}/sneakerstore-ops.lock"
  if ! flock -w "${1:-600}" 9; then
    if [[ "${1:-}" == 0 ]]; then ss_log "operation in progress, skipping watchdog"; exit 0; fi
    ss_die "another sneakerstore operation holds the lock"
  fi
}

# Free MiB on the filesystem holding $1.
ss_free_mib() { df -Pm "$1" | awk 'NR==2 {print $4}'; }
