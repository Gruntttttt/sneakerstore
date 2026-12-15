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

# ---- RAM budget (MiB), docs/p5/HOAN_THIEN_HA_TANG_P5_ZHOST.md section 7 ---------------------------
# One place for preflight.sh, deploy.sh (pull guard) and guard.sh. The labs never give anything up:
# the shop must fit next to them with the labs allowed to grow by SS_LAB.
SS_SLICE_CLOSED=560   # slice cap, closed install: PG 144 + API 224 + frontend 160 + gateway 32
SS_SLICE_PUBLIC=624   # with the shop's own connector (profile "tunnel"): + cloudflared 64
SS_LAB=367            # lab growth up to its own limits, never taken from the labs
SS_HOST_RUN=64        # host work outside the slice while the shop runs (shims, daemon state, worker)
SS_HOST_PULL=144      # outside the slice while pulling: daemons + worker + dirty page cache + lab pages pushed
                      # to swap; staging 1 vCPU/2 GiB max 129 MiB over 5 updates (S3 2026-12-15), +12%
SS_HOST_PULL_BASE=265 # an update that also downloads a base image (PostgreSQL, Nginx: new compose file): like an
                      # install, staging max 237 MiB over 5 empty-host installs (S3 2026-12-15), +12%
SS_MIGRATE_ROOM=256   # inside the slice during an update: migrate job 192 + 64
SS_RAM_FLOOR=367      # below this MemAvailable the shop is stopped, not changed
SS_PSI_FULL=10        # memory PSI "full avg10" (%) that counts as thrashing when RAM is also short
# .env.prod does not exist yet when make-secrets.sh runs on a fresh host: only read it when present.
SS_CGROUP_PARENT="${SS_CGROUP_PARENT:-}"
if [[ -z "$SS_CGROUP_PARENT" && -r "$SS_ENV_FILE" ]]; then
  SS_CGROUP_PARENT="$(sed -n 's/^SHOP_CGROUP_PARENT=//p' "$SS_ENV_FILE" | tail -n1)"
fi
SS_CGROUP_PARENT="${SS_CGROUP_PARENT:-sneakerstore.slice}"
SS_GUARD_LATCH="${SS_GUARD_LATCH:-/var/lib/sneakerstore/guard.stopped}"

# 0 when the shop's own Cloudflare connector is enabled (COMPOSE_PROFILES=tunnel in .env.prod).
ss_public() { grep -Fxq 'COMPOSE_PROFILES=tunnel' "${SS_ENV_FILE}" 2>/dev/null; }
# Slice cap the budget assumes for the configured mode.
ss_slice_budget() { if ss_public; then echo "${SS_SLICE_PUBLIC}"; else echo "${SS_SLICE_CLOSED}"; fi; }

# 0 when a pinned base image of the compose file (PostgreSQL, Nginx) is not on this host yet, i.e. the next
# deploy downloads it too. The connector image is left out: its pull alone measured 31 MiB (HOST_PULL).
ss_base_images_missing() {
  local img
  for img in $(sed -nE 's/^[[:space:]]*image:[[:space:]]*((postgres|nginxinc\/nginx-unprivileged)[^[:space:]]*@sha256:[0-9a-f]{64}).*/\1/p' "${SS_COMPOSE_FILE}" | sort -u); do
    docker image inspect "${img}" >/dev/null 2>&1 || return 0
  done
  return 1
}

# Memory readings (MiB, integers). MEM_AVAIL from /proc/meminfo; SLICE_ANON = the shop's resident
# anonymous memory; SLICE_HARD = what the slice cannot reclaim without swap (anon + shmem, e.g. PG shared
# buffers, + unreclaimable kernel memory); PSI_FULL10 = memory pressure "full avg10" rounded down.
ss_mem() {
  local st="/sys/fs/cgroup/${SS_CGROUP_PARENT}/memory.stat"
  MEM_AVAIL=$(awk '/^MemAvailable:/ {print int($2/1024)}' /proc/meminfo)
  SLICE_ANON=0; SLICE_HARD=0
  if [[ -r "$st" ]]; then
    read -r SLICE_ANON SLICE_HARD < <(awk '$1=="anon"{a=$2} $1=="shmem"{s=$2} $1=="kernel"{k=$2} $1=="slab_reclaimable"{r=$2}
      END{printf "%d %d\n", a/1048576, (a+s+k-r)/1048576}' "$st")
  fi
  PSI_FULL10=$(awk '$1=="full" {sub("avg10=","",$2); print int($2)}' /proc/pressure/memory 2>/dev/null || echo 0)
  PSI_FULL10=${PSI_FULL10:-0}
}
