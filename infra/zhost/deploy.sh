#!/usr/bin/env bash
# SneakerStore release deploy with backup, migration, content smoke test and automatic rollback.
#
#   sudo deploy.sh --manifest FILE        operator: deploy the digests listed in FILE
#   sudo deploy.sh --manifest-stdin       CI (forced SSH command): manifest + optional GHCR_TOKEN on stdin
#   sudo deploy.sh --rollback             redeploy the previous release (release.prev.env)
#   sudo deploy.sh --recover-pending      retry recovery of an interrupted maintenance transaction
#   sudo deploy.sh --ack-interrupted ID   operator: after checking and recovering a run that stopped
#                                         without a result (power loss, kill -9), allow new runs again
#
# Manifest = only these keys (anything else is rejected, CI cannot inject settings or commands):
#   BACKEND_IMAGE=ghcr.io/gruntttttt/sneakerstore-backend@sha256:<64 hex>
#   FRONTEND_IMAGE=ghcr.io/gruntttttt/sneakerstore-frontend@sha256:<64 hex>
#   MIGRATE_IMAGE=ghcr.io/gruntttttt/sneakerstore-backend-migrate@sha256:<64 hex>
#   APP_VERSION=<git sha or tag>
#   GHCR_TOKEN=<short-lived read token>   (optional; used once with a throwaway docker config)
#
# A lost SSH session must never stop a deploy halfway (after the migration, between containers, before
# the automatic rollback). So the command you run is only a front end: it validates the input, hands the
# run to a DETACHED worker (a transient systemd unit on the VPS, setsid/nohup elsewhere) and streams its
# log. If the client disappears only the front end dies; the worker finishes, rolls back on failure,
# holds the operations lock throughout and records its result:
#   ${SS_DEPLOY_DIR:-/var/lib/sneakerstore/deploy}/<run id>.{env,log,pid,rc,ci}     (root, 0600)
# The front end exits with the worker's status, so CI sees the same result as before.
#
# Config files (compose, nginx, postgres, these scripts) are NOT shipped by CI: the operator updates
# /opt/sneakerstore from the reviewed Git branch. CI can only choose image digests.
# Only containers/images of project "sneakerstore" are touched. Never runs docker prune.
set -Eeuo pipefail
SS_SCRIPT=deploy
HERE="$(dirname "$(readlink -f "$0")")"
. "${HERE}/lib.sh"

# A CI key may deploy only this repository. The local drill has an isolated loopback registry.
repo=ghcr.io/gruntttttt/sneakerstore
if [[ "$SS_PROJECT" == p5dep && "$OSTYPE" == msys ]]; then repo=localhost:5055/p5/sneakerstore; fi
MIN_FREE_MIB="${SS_MIN_FREE_MIB:-1500}"     # compressed blobs + unpacked snapshots (containerd store) + margin
SERVICES=(backend frontend gateway)
CURRENT="${SS_RELEASE_FILE}"
PREVIOUS="${SS_APP_DIR}/release.prev.env"
RUNS="${SS_DEPLOY_DIR:-/var/lib/sneakerstore/deploy}"   # per-run manifest, log, pid, result (kept: last 30)
RUNTIME="${SS_RUNTIME_DIR:-/run/sneakerstore}"           # tmpfs: registry token handed to the worker once
PENDING="${RUNS}/maintenance.pending"
MAINTENANCE_FLAG="${SS_MAINTENANCE_FLAG:-/etc/sneakerstore/maintenance-deploy.enabled}"
ID_RE='^[0-9]{8}T[0-9]{6}Z-[0-9]+$'

mode="${1:-}"
umask 077
work="$(mktemp -d)"; trap 'rm -rf "${work}"' EXIT
next="${work}/release.next.env"

parse_manifest() { # stdin -> ${next}; GHCR_TOKEN kept in memory only
  local line key val suffix
  local -A fields=()
  GHCR_TOKEN=""
  CI_APPROVAL_PROTOCOL=""
  CI_ROLLBACK_SHA=""
  while IFS= read -r line || [[ -n "$line" ]]; do
    line=${line%$'\r'}
    [[ -z "$line" || "$line" == \#* ]] && continue
    [[ "$line" == *=* ]] || ss_die "malformed manifest line"
    key=${line%%=*}
    val=${line#*=}
    case "$key" in
      BACKEND_IMAGE) suffix=backend ;;
      FRONTEND_IMAGE) suffix=frontend ;;
      MIGRATE_IMAGE) suffix=backend-migrate ;;
      APP_VERSION) [[ "$val" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || ss_die "rejected APP_VERSION" ;;
      GHCR_TOKEN) GHCR_TOKEN=$val ;;
      CI_APPROVAL_PROTOCOL) [[ "$val" == 1 ]] || ss_die "invalid CI approval protocol"; CI_APPROVAL_PROTOCOL=$val ;;
      CI_ROLLBACK_SHA) [[ "$val" =~ ^[a-f0-9]{40}$ ]] || ss_die "invalid tested rollback commit"; CI_ROLLBACK_SHA=$val ;;
      *) ss_die "unexpected manifest key" ;;
    esac
    [[ ! -v "fields[$key]" ]] || ss_die "duplicate $key"
    if [[ "$key" == *_IMAGE ]]; then
      [[ "$val" == "$repo-$suffix@sha256:"* && "${val#*@sha256:}" =~ ^[0-9a-f]{64}$ ]] || ss_die "rejected $key"
    fi
    fields[$key]=$val
  done
  # Stable order and LF make equality independent of key order, comments and CRLF.
  for key in BACKEND_IMAGE FRONTEND_IMAGE MIGRATE_IMAGE APP_VERSION; do
    [[ -n "${fields[$key]:-}" ]] || ss_die "missing $key"
    printf '%s=%s\n' "$key" "${fields[$key]}"
  done > "$next"
}


check_ci_approval() {
  local approval="${SS_APP_DIR}/ci-release.approved" manifest_hash bundle_hash previous_sha
  [[ -f "$approval" && ! -L "$approval" && $(stat -c '%u:%a' "$approval") == 0:600 ]] ||
    ss_die "root-owned 0600 CI release approval is required"
  [[ -f /etc/sneakerstore/backup.env && ! -L /etc/sneakerstore/backup.env &&
     $(stat -c '%u:%a' /etc/sneakerstore/backup.env) == 0:600 &&
     -s "$SS_APP_DIR/secrets/backup-recipient.asc" ]] || ss_die "approved encrypted backup configuration is required"
  manifest_hash="$(sha256sum "$1")"
  bundle_hash="$(cd "$HERE"; sha256sum deploy.sh watchdog.sh preflight.sh backup.sh backup-set-lib.sh \
    backup-snapshot.sql backup-status.sh backup-verify.sh restore.sh verify.sh lib.sh | sha256sum)"
  previous_sha="$(sed -n 's/^APP_VERSION=//p' "$CURRENT")"
  [[ "$previous_sha" =~ ^[a-f0-9]{40}$ && "$previous_sha" == "$2" ]] ||
    ss_die "running release differs from tested rollback commit"
  cmp -s "$approval" <(printf 'MANIFEST_SHA256=%s\nHOST_BUNDLE_SHA256=%s\nROLLBACK_SHA=%s\n' \
    "${manifest_hash%% *}" "${bundle_hash%% *}" "$previous_sha") ||
    ss_die "approved manifest, installed bundle or running rollback version differs"
}

run_ci_backup() (
  local config="$1" line key value
  local -A seen=()
  local recipient="$SS_APP_DIR/secrets/backup-recipient.asc"
  [[ -f "$config" && ! -L "$config" && $(stat -c '%u:%a' "$config") == 0:600 ]] ||
    ss_die "root-owned 0600 backup configuration is required"
  while IFS= read -r line || [[ -n "$line" ]]; do
    line=${line%$'\r'}
    [[ "$line" =~ ^[[:space:]]*(#.*)?$ ]] && continue
    [[ "$line" =~ ^([A-Z_]+)=([^[:cntrl:]]*)$ ]] || ss_die "invalid backup configuration assignment"
    key=${BASH_REMATCH[1]}
    value=${BASH_REMATCH[2]}
    [[ ! -v "seen[$key]" ]] || ss_die "duplicate backup configuration key"
    case "$key" in
      SS_BACKUP_DIR|SS_BACKUP_KEEP|SS_BACKUP_MIN_FREE_MIB|SS_BACKUP_MAX_AGE_HOURS|\
      SS_BACKUP_GPG_RECIPIENT_FILE|SS_BACKUP_RECIPIENT_FINGERPRINT|SS_BACKUP_OFFSITE_DIR|\
      SS_BACKUP_ALERT_HOOK|SS_BACKUP_ALLOW_PLAINTEXT)
        export "$key=$value" ;;
      *) ss_die "unsupported backup configuration key" ;;
    esac
    seen[$key]=1
  done < "$config"
  [[ -v seen[SS_BACKUP_RECIPIENT_FINGERPRINT] &&
     "$SS_BACKUP_RECIPIENT_FINGERPRINT" =~ ^[0-9A-F]{40,64}$ &&
     "${SS_BACKUP_GPG_RECIPIENT_FILE:-$recipient}" == "$recipient" &&
     -f "$recipient" && ! -L "$recipient" && -s "$recipient" ]] ||
    ss_die "approved backup recipient and fingerprint are required"
  export SS_BACKUP_GPG_RECIPIENT_FILE="$recipient" SS_BACKUP_ALLOW_PLAINTEXT=0
  exec "${HERE}/backup.sh" --no-lock
)

save_release() {
  # Write on the same filesystem as the destination, then publish by rename.
  install -m 0600 "$1" "$2.new"
  mv -f "$2.new" "$2"
}

record_result() {
  printf '%s\n' "$2" > "${RUNS}/$1.rc.new" && mv -f "${RUNS}/$1.rc.new" "${RUNS}/$1.rc"
}

release_images_cached() {
  local manifest=$1 image images
  images=$(sed -n 's/^[A-Z_]*IMAGE=//p' "$manifest") || return 1
  [[ $(wc -l <<< "$images") == 3 ]] || return 1
  while IFS= read -r image; do
    docker image inspect "$image" >/dev/null 2>&1 || return 1
  done <<< "$images"
}

maintenance_bases_match() {
  local services service image expected live container
  services=$(SS_RELEASE="$next" ss_compose config --services) || return 1
  for service in postgres gateway cloudflared; do
    if [[ "$service" == cloudflared ]] && ! grep -Fxq "$service" <<< "$services"; then continue; fi
    image=$(SS_RELEASE="$next" ss_compose config --images "$service") || return 1
    [[ -n "$image" ]] || return 1
    container=$(ss_container "$service") || return 1
    [[ -n "$container" ]] || return 1
    expected=$(docker image inspect -f '{{.Id}}' "$image") || return 1
    live=$(docker inspect -f '{{.Image}}' "$container") || return 1
    [[ "$expected" == "$live" ]] || return 1
  done
}

wait_gateway_version() {
  local version=$1 end=$((SECONDS + 25)) api web base="${SS_VERIFY_BASE:-http://127.0.0.1:8188}"
  while (( SECONDS < end )); do
    if api=$(curl -fsS --max-time 2 "$base/api/health/live" 2>/dev/null) &&
       web=$(curl -fsS --max-time 2 "$base/frontend-health" 2>/dev/null) &&
       [[ "$api" == *"\"version\":\"$version\""* && "$web" == *"\"version\":\"$version\""* ]]; then
      return 0
    fi
    sleep 1
  done
  return 1
}

maintenance_up() {
  local manifest=$1 version
  version=$(sed -n 's/^APP_VERSION=//p' "$manifest") || return 1
  [[ -n "$version" ]] || return 1
  SS_RELEASE="$manifest" ss_compose up -d --no-deps --wait --wait-timeout 120 --pull never backend frontend &&
    wait_gateway_version "$version" && "${HERE}/verify.sh" "$version"
}

maintenance_begin() {
  local journal
  journal=$(mktemp -d "${RUNS}/.maintenance.XXXXXX") || return 1
  install -m 0600 "$CURRENT" "$journal/current.env" &&
    install -m 0600 "$PREVIOUS" "$journal/previous.env" &&
    printf '%s\n' "$id" > "$journal/run-id" &&
    mv -T "$journal" "$PENDING" && sync -f "$RUNS"
}

maintenance_clear() {
  local completed="${RUNS}/$1.maintenance-done"
  mv -T "$PENDING" "$completed" && rm -rf -- "$completed"
}

# Called under the operations lock. The migration job belongs to Docker and may outlive
# its client. Wait for it to finish before using the old application against the schema.
maintenance_recover() {
  local interrupted migration
  [[ -d "$PENDING" ]] || return 0
  interrupted=$(<"$PENDING/run-id") || return 1
  [[ "$interrupted" =~ $ID_RE ]] || return 1
  if [[ -s "${RUNS}/${interrupted}.rc" ]] && [[ $(<"${RUNS}/${interrupted}.rc") == 0 ]]; then
    maintenance_clear "$interrupted"
    return
  fi
  [[ ! -e "$SS_GUARD_LATCH" ]] || { ss_log "maintenance recovery deferred by resource guard"; return 1; }
  migration=$(docker ps -q --filter "name=^/${SS_PROJECT}-deploy-migrate-${interrupted}$") || return 1
  [[ -z "$migration" ]] || { ss_log "maintenance recovery deferred until the migration exits"; return 1; }
  release_images_cached "$PENDING/current.env" || return 1
  "${HERE}/preflight.sh" --start || return 1
  ss_log "recovering maintenance run $interrupted from retained images"
  maintenance_up "$PENDING/current.env" &&
    save_release "$PENDING/previous.env" "$PREVIOUS" &&
    save_release "$PENDING/current.env" "$CURRENT" &&
    sync -f "$SS_APP_DIR" &&
    record_result "$interrupted" 1 && sync -f "$RUNS" &&
    maintenance_clear "$interrupted" &&
    ss_log "maintenance recovery restored and verified the previous running release"
}

# ----------------------------------------------------------------------------------------------------
# Front end: validate, hand over to a detached worker, stream its log, return its status.
# ----------------------------------------------------------------------------------------------------
private_dir() { # root-only directory (Git Bash staging cannot chmod NTFS directories)
  install -d -m 0700 "$1" 2> /dev/null && return 0
  [[ "$OSTYPE" == msys && "$SS_PROJECT" == p5* ]] && mkdir -p "$1" && return 0
  ss_die "cannot create private directory $1"
}

run_alive() { # run id -> 0 while its worker process exists
  local pid
  pid="$(cat "${RUNS}/$1.pid" 2>/dev/null || true)"
  [[ "$pid" =~ ^[0-9]+$ && -r "/proc/${pid}/cmdline" ]] || return 1
  grep -Fq -- "--worker $1" <<< "$(tr '\0' ' ' < "/proc/${pid}/cmdline")"
}

check_interrupted() { # refuse while an earlier run stopped without a result: state unknown
  local f id
  for f in "${RUNS}"/*.env; do
    [[ -e "$f" ]] || continue
    id="$(basename "$f" .env)"
    [[ -s "${RUNS}/${id}.rc" ]] && continue
    run_alive "$id" && continue                                   # running: our worker waits for the lock
    [[ ! -e "${RUNS}/${id}.pid" ]] && (( $(date +%s) - $(stat -c %Y "$f") < 60 )) && continue   # starting
    ss_die "run ${id} stopped without a result (power loss, kill, OOM?). Check ${RUNS}/${id}.log and verify.sh, recover (--rollback, a manifest or restore.sh), then: deploy.sh --ack-interrupted ${id}"
  done
}

launch_worker() { # run id, kind
  local how="${SS_DETACH:-auto}" log="${RUNS}/$1.log" envs=() v
  if [[ "$how" == auto ]]; then
    if command -v systemd-run >/dev/null && [[ -d /run/systemd/system ]]; then how=systemd
    elif command -v setsid >/dev/null; then how=setsid
    else how="nohup"; fi
  fi
  : > "$log"
  ss_log "run $1: $2 handed to a detached worker ($how). Log: $log"
  case "$how" in
    systemd)
      # Own transient unit: outside the SSH session, its scope and signals; journal shows the result.
      while IFS= read -r v; do envs+=("--setenv=$v"); done < <(env | grep -E '^(SS_[A-Z0-9_]+|PATH)=' || true)
      systemd-run --quiet --collect --unit "sneakerstore-deploy-$1" --description "SneakerStore $2 $1" \
        --service-type=exec -p StandardInput=null -p "StandardOutput=append:${log}" -p "StandardError=append:${log}" \
        "${envs[@]}" "${HERE}/deploy.sh" --worker "$1" "$2" ;;
    setsid) setsid -f "${HERE}/deploy.sh" --worker "$1" "$2" < /dev/null >> "$log" 2>&1 ;;
    nohup)  nohup bash "${HERE}/deploy.sh" --worker "$1" "$2" < /dev/null >> "$log" 2>&1 & disown ;;
    *) ss_die "unknown SS_DETACH=${how}" ;;
  esac
}

follow_run() { # run id -> the worker's exit status (the client may vanish at any time: only we die then)
  local log="${RUNS}/$1.log" rc="${RUNS}/$1.rc" off=0 n waited=0 code
  emit() { # copy the bytes the worker appended since the last call (the log only grows)
    tail -c +"$((off + 1))" "$log" > "${work}/chunk"
    n="$(stat -c %s "${work}/chunk")"
    (( n == 0 )) && return 0
    # cat, not this shell, writes to the client: a closed channel gives cat EPIPE and never SIGPIPEs us.
    # Leave then (the worker carries on) instead of following a run nobody reads.
    cat "${work}/chunk" >&2 || { rm -rf "${work}"; exit 141; }
    off=$((off + n))
  }
  while [[ ! -s "$rc" ]]; do
    emit; sleep 1
    if [[ -e "${RUNS}/$1.pid" ]]; then
      run_alive "$1" || { sleep 1; [[ -s "$rc" ]] || break; }
    elif (( ++waited > 60 )); then
      break
    fi
  done
  emit                                                            # the worker wrote its result last
  [[ -s "$rc" ]] || { ss_log "run $1 ended without a result: inspect ${log}"; return 1; }
  read -r code _ < "$rc"
  [[ "$code" =~ ^[0-9]+$ ]] || code=1
  ss_log "run $1 finished with status ${code}"
  return "$code"
}

if [[ "${mode}" != --worker ]]; then
  # A vanished client (closed channel, SIGHUP) ends only this front end; the worker carries on.
  trap 'rm -rf "${work}"; exit 129' HUP INT TERM
  trap 'rm -rf "${work}"; exit 141' PIPE
  case "${mode}" in
    --recover-pending)
      [[ -d "$PENDING" ]] || exit 0
      ss_lock 0
      maintenance_recover
      exit $? ;;
    --ack-interrupted)
      id="${2:-}"
      [[ "$id" =~ $ID_RE && -e "${RUNS}/${id}.env" && ! -s "${RUNS}/${id}.rc" ]] || ss_die "no unfinished run ${id}"
      [[ ! -d "$PENDING" ]] || ss_die "recover the pending maintenance transaction before acknowledging it"
      ! run_alive "$id" || ss_die "run ${id} is still running"
      printf 'interrupted, acknowledged by %s at %s\n' "${SUDO_USER:-root}" "$(date -u +%FT%TZ)" > "${RUNS}/${id}.rc"
      ss_log "run ${id} marked as handled"; exit 0 ;;
    --rollback)
      [[ -f "$PREVIOUS" && -f "$CURRENT" ]] || ss_die "no rollback history"
      kind=rollback ;;
    --manifest-stdin)
      parse_manifest
      if [[ "$SS_PROJECT" == sneakerstore ]]; then
        [[ "$CI_APPROVAL_PROTOCOL" == 1 ]] || ss_die "CI approval protocol is required"
        check_ci_approval "$next" "$CI_ROLLBACK_SHA"
      fi
      kind=deploy ;;
    --manifest)
      [[ -f "${2:-}" ]] || ss_die "manifest file not found"
      parse_manifest < "$2"; kind=deploy ;;
    *) ss_die "usage: deploy.sh --manifest FILE | --manifest-stdin | --rollback | --ack-interrupted ID" ;;
  esac
  [[ ! -e "$SS_GUARD_LATCH" ]] || ss_die "the resource guard stopped the shop: $(head -c 300 "$SS_GUARD_LATCH"). Inspect the host and the labs, then remove $SS_GUARD_LATCH"
  private_dir "${RUNS}"
  [[ ! -d "$PENDING" ]] || ss_die "maintenance recovery pending"
  check_interrupted
  # Keep the newest 30 finished runs.
  mapfile -t old < <(ls -1t "${RUNS}"/*.rc 2> /dev/null | tail -n +31)
  for f in "${old[@]}"; do rm -f -- "${f%.rc}".{env,log,pid,rc,ci}; done
  id="$(date -u +%Y%m%dT%H%M%SZ)-$$"
  if [[ "$kind" == deploy ]]; then
    install -m 0600 "$next" "${RUNS}/${id}.env"                    # the four validated keys, never the token
    if [[ "$mode" == --manifest-stdin && "$SS_PROJECT" == sneakerstore ]]; then
      printf '%s\n' "$CI_ROLLBACK_SHA" > "${RUNS}/${id}.ci"
    fi
  else
    printf '# rollback to %s\n' "$PREVIOUS" > "${RUNS}/${id}.env"
  fi
  if [[ -n "${GHCR_TOKEN:-}" ]]; then
    private_dir "${RUNTIME}"
    printf '%s' "${GHCR_TOKEN}" > "${RUNTIME}/${id}.token"         # tmpfs, 0600, read and deleted by the worker
    GHCR_TOKEN=""
  fi
  launch_worker "$id" "$kind"
  if follow_run "$id"; then exit 0; else exit $?; fi
fi

# ----------------------------------------------------------------------------------------------------
# Worker (deploy.sh --worker ID deploy|rollback): runs detached, under the operations lock.
# ----------------------------------------------------------------------------------------------------
id="${2:-}"; kind="${3:-}"
[[ "$id" =~ $ID_RE && ( "$kind" == deploy || "$kind" == rollback ) && -e "${RUNS}/${id}.env" ]] \
  || ss_die "bad worker arguments"
trap '' HUP
maintenance_owned=0
finish_worker() {
  local rc=$?
  trap - EXIT
  if (( maintenance_owned && rc != 0 )); then
    maintenance_recover || ss_log "maintenance recovery pending; watchdog will retry"
  fi
  rm -rf "${work}"
  rm -f "${RUNTIME}/${id}.token"
  record_result "$id" "$rc"
}
trap finish_worker EXIT
echo "$$" > "${RUNS}/${id}.pid"
token=""
if [[ -f "${RUNTIME}/${id}.token" ]]; then token="$(<"${RUNTIME}/${id}.token")"; rm -f "${RUNTIME}/${id}.token"; fi
ss_lock 1800
if [[ -e "${RUNS}/${id}.ci" ]]; then
  check_ci_approval "${RUNS}/${id}.env" "$(<"${RUNS}/${id}.ci")"
fi
ss_log "run ${id}: ${kind} worker running (pid $$, lock held)"
[[ ! -e "$SS_GUARD_LATCH" ]] || ss_die "the resource guard stopped the shop meanwhile: $(head -c 300 "$SS_GUARD_LATCH")"
[[ ! -d "$PENDING" ]] || ss_die "maintenance recovery pending"

# Pull guard. Downloads and unpacking run in dockerd/containerd, which the labs share and which sit outside
# the shop slice. Abort the pull -- nothing of the running shop has been changed at that point -- as soon
# as it eats into what the labs and the shop at its cap need: MemAvailable + shop anon below slice cap +
# lab growth (the pull used more than its HOST_PULL share), MemAvailable below the stop floor, or the host
# thrashing (memory PSI full avg10 >= SS_PSI_FULL). Killing the client cancels the daemon's pull.
guarded() {
  local pid slice
  slice="$(ss_slice_budget)"
  "$@" & pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    ss_mem
    if (( MEM_AVAIL < SS_RAM_FLOOR || MEM_AVAIL + SLICE_ANON < slice + SS_LAB || PSI_FULL10 >= SS_PSI_FULL )); then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      ss_die "pull guard: MemAvailable ${MEM_AVAIL} MiB + shop anon ${SLICE_ANON} MiB (need $((slice + SS_LAB))), memory PSI full ${PSI_FULL10}%: download aborted"
    fi
    sleep 1
  done
  wait "$pid"
}

pull_images() {
  local cfg="" img
  if [[ -n "${GHCR_TOKEN:-}" ]]; then
    cfg="$(mktemp -d "$work/ghcr.XXXXXX")"                      # throwaway credentials, removed right after the pulls
    printf '%s' "${GHCR_TOKEN}" | DOCKER_CONFIG="${cfg}" docker login ghcr.io -u ci --password-stdin >/dev/null
  fi
  for img in $(sed -n 's/^[A-Z_]*IMAGE=//p' "${next}"); do
    if [[ "${SS_SKIP_PULL:-0}" == 1 ]] && docker image inspect "${img}" >/dev/null 2>&1; then continue; fi
    ss_log "pulling ${img%%@*} ..."
    guarded env DOCKER_CONFIG="${cfg:-${DOCKER_CONFIG:-${HOME:-/root}/.docker}}" docker pull -q "${img}" >/dev/null
  done
  [[ -n "${cfg}" ]] && rm -rf "${cfg}"
  GHCR_TOKEN=""
}

release_up() {
  # Called in an if/&& list: Bash suppresses errexit inside this function.
  local services
  services="$(SS_RELEASE="$1" ss_compose config --services)" || return 1
  SS_RELEASE="$1" ss_compose up -d --wait --wait-timeout 240 --pull never "${SERVICES[@]}" || return 1
  if grep -Fxq cloudflared <<< "$services"; then
    SS_RELEASE="$1" ss_compose up -d --wait --wait-timeout 120 --pull never cloudflared || return 1
  fi
}

restore_release() { # $1 = release file to bring back and verify
  [[ -f "$1" ]] || { ss_log "no release to restore ($1)"; return 1; }
  ss_log "ROLLBACK to $(grep '^APP_VERSION=' "$1")"
  release_up "$1" && "${HERE}/verify.sh" "$(sed -n 's/^APP_VERSION=//p' "$1")"
}

if [[ "${kind}" == rollback ]]; then
  # Operator rollback: current <-> previous (a second --rollback returns to the newer release).
  [[ -f "$PREVIOUS" && -f "$CURRENT" ]] || ss_die "no rollback history"
  parse_manifest < "$PREVIOUS"
  # A rollback never downloads: the kept images must be here before anything is stopped.
  for img in $(sed -n 's/^[A-Z_]*IMAGE=//p' "$next"); do
    docker image inspect "$img" >/dev/null 2>&1 || ss_die "previous release image missing: ${img} (deploy it with --manifest instead)"
  done
  if [[ "$SS_PROJECT" == sneakerstore ]]; then
    "${HERE}/preflight.sh" --rollback
  fi
  if ! restore_release "$next"; then
    restore_release "$CURRENT" || ss_die "rollback and recovery failed, inspect containers and backups"
    ss_die "previous release failed, current release restored"
  fi
  save_release "$CURRENT" "$PREVIOUS"
  save_release "$next" "$CURRENT"
  ss_log "rolled back to $(sed -n 's/^APP_VERSION=//p' "${CURRENT}")"; exit 0
fi

parse_manifest < "${RUNS}/${id}.env"                              # validated again, under the lock
GHCR_TOKEN="${token}"; token=""
version="$(sed -n 's/^APP_VERSION=//p' "${next}")"
ss_log "deploying ${version}"
maintenance=0
needs_pull=0
if [[ -e "$MAINTENANCE_FLAG" ]]; then
  [[ -f "$MAINTENANCE_FLAG" && ! -L "$MAINTENANCE_FLAG" && $(stat -c '%u:%a' "$MAINTENANCE_FLAG") == 0:600 ]] ||
    ss_die "maintenance flag must be a regular root-owned 0600 file"
  maintenance=1
fi

# 1. Preflight: disk for new layers, the Docker cgroup slice, config sanity.
docker_root="${SS_DOCKER_ROOT:-$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)}"
free="$(ss_free_mib "${docker_root}" 2>/dev/null || true)"
[[ "${free}" =~ ^[0-9]+$ ]] || ss_die "cannot measure free space of ${docker_root} (set SS_DOCKER_ROOT)"
(( free >= MIN_FREE_MIB )) || ss_die "only ${free} MiB free for images, need ${MIN_FREE_MIB}"
SS_RELEASE="${next}" ss_compose config --quiet || ss_die "compose config invalid with this release"

if (( maintenance )); then
  release_images_cached "$CURRENT" && release_images_cached "$PREVIOUS" ||
    ss_die "maintenance requires both retained image sets"
  maintenance_bases_match || ss_die "maintenance requires PostgreSQL, gateway and connector to match their running images"
  if release_images_cached "$next"; then
    "${HERE}/preflight.sh" --activate
  else
    # Keep the original cold-pull gate until the paused path has a proven restart margin.
    "${HERE}/preflight.sh" --maintenance
    "${HERE}/preflight.sh" --update
    needs_pull=1
  fi
elif [[ "$SS_PROJECT" == sneakerstore ]]; then
  "${HERE}/preflight.sh"                                          # first install or update gates (auto)
fi
pg="$(ss_container postgres)"
if [[ -z "$pg" ]]; then
  existing="$(docker volume ls -q --filter "name=^${SS_PROJECT}_pgdata$")"
  [[ ! -f "$CURRENT" && -z "$existing" ]] || ss_die "existing database offline: inspect and back up before migration"
fi

# 2. Pull (sequential: one image at a time keeps memory/disk spikes small on the shared host).
# A clean VPS also needs the pinned base images before any "up --pull never".
if (( ! maintenance )); then
  services="$(SS_RELEASE="$next" ss_compose config --services)"
  for svc in postgres gateway cloudflared; do
    if grep -Fxq "$svc" <<< "$services"; then
      SS_RELEASE="$next" guarded ss_compose pull --policy missing "$svc"
    fi
  done
  pull_images
fi

# 3. Backup before any schema change (skipped on the very first deploy: no database yet).
if [[ -n "$pg" ]]; then
  if [[ -e "${RUNS}/${id}.ci" ]]; then
    backup_prefix="$(run_ci_backup /etc/sneakerstore/backup.env)"
    "${HERE}/backup-verify.sh" "$backup_prefix" &&
      grep -Fxq $'encrypted\tyes' "$backup_prefix/manifest.tsv" ||
      ss_die "CI requires a verified encrypted backup before activation"
  else
    backup_prefix="$("${HERE}/backup.sh" --no-lock)"
  fi
  ss_log "pre-deploy backup: ${backup_prefix}"
fi

if (( maintenance )); then
  if (( needs_pull )); then "${HERE}/preflight.sh" --update; fi
  maintenance_begin
  maintenance_owned=1
fi
if (( maintenance && needs_pull )); then
  ss_log "maintenance: pausing only backend and frontend for image downloads"
  SS_RELEASE="$CURRENT" ss_compose stop -t 15 frontend backend
  paused_check=$(SS_RELEASE="$CURRENT" ss_compose ps --status running -q backend frontend)
  [[ -z "$paused_check" ]] || ss_die "application containers still running"
  # Runtime pull guards use the original full-slice reserve even while the apps are paused.
  pull_images
  "${HERE}/preflight.sh" --start
  maintenance_up "$CURRENT" || ss_die "could not resume the running release after downloads"
  ss_log "maintenance: original application resumed before migration"
fi

# 4. Database up, migrations with the NEW migrate image (forward-only, schema owner role).
migrate_options=()
if (( maintenance )); then
  release_images_cached "$next" || ss_die "candidate images are incomplete after download"
  "${HERE}/preflight.sh" --activate
  migrate_options=(--name "${SS_PROJECT}-deploy-migrate-${id}")
else
  SS_RELEASE="${next}" ss_compose up -d --wait --wait-timeout 240 --pull never postgres >/dev/null
fi
SS_RELEASE="${next}" ss_compose --profile migrate run --rm --pull never --no-deps ${migrate_options[@]+"${migrate_options[@]}"} migrate \
  || { ss_log "migration failed: app NOT switched (old release keeps running)"; exit 1; }
docker exec -u postgres "$(ss_container postgres)" psql -q -v ON_ERROR_STOP=1 -d sneakerstore \
  -c 'REVOKE ALL ON TABLE public."_prisma_migrations" FROM ss_app;'

# 5. Switch and verify content; roll back automatically on failure.
if (( maintenance )); then
  "${HERE}/preflight.sh" --start
  maintenance_up "$next" || ss_die "new release ${version} failed verification"
  if ! cmp -s "$CURRENT" "$next"; then save_release "$CURRENT" "$PREVIOUS"; fi
  save_release "$next" "$CURRENT"
  sync -f "$SS_APP_DIR"
  record_result "$id" 0
  sync -f "$RUNS"
  maintenance_clear "$id"
  maintenance_owned=0
  ss_log "deployed ${version} after maintenance (retained all cached images)"
  exit 0
fi

if release_up "${next}" && "${HERE}/verify.sh" "${version}"; then
  # Shift the running release to "previous" only if it really changes (a redeploy keeps the rollback target).
  if [[ -f "$CURRENT" ]] && ! cmp -s "$CURRENT" "$next"; then
    save_release "$CURRENT" "$PREVIOUS"
  fi
  save_release "$next" "$CURRENT"
else
  ss_log "new release ${version} failed verification"
  # Bring back the release that was running before this attempt (release.env), not the one before it.
  if [[ ! -f "${CURRENT}" ]]; then
    ss_log "first deploy: nothing to roll back to; containers left running for diagnosis (verify.sh, docker compose logs)"
  elif restore_release "${CURRENT}"; then
    ss_log "running release restored and verified. Schema unchanged by rollback. Backup: ${backup_prefix:-<none>}"
  else
    ss_log "ROLLBACK FAILED: stop traffic, inspect schema and verify backup ${backup_prefix:-<none>} before any live restore"
  fi
  exit 1
fi

# 6. Keep only images of the current and previous release for this shop (never docker prune).
[[ "${SS_SKIP_CLEANUP:-0}" == 1 ]] && { ss_log "deployed ${version} (image cleanup skipped)"; exit 0; }
keep="$(cat "${CURRENT}" "${PREVIOUS}" 2>/dev/null | sed -n 's/^[A-Z_]*IMAGE=//p' | sort -u || true)"   # no release.prev.env on the first deploy
for ref in $(sed -n 's/^[A-Z_]*IMAGE=//p' "${CURRENT}" | sed 's/@.*//' | sort -u); do
  docker images --no-trunc --digests --format '{{.Repository}}@{{.Digest}} {{.ID}}' "${ref}" | while read -r rd img_id; do
    [[ "${rd}" == *"@<none>" ]] && continue          # untagged-by-digest local images are not ours to judge
    # Remove by repo@digest reference (never by ID: an ID can be shared with a kept reference).
    grep -Fxq "${rd}" <<< "${keep}" || { ss_log "removing old image ${rd} (${img_id:7:12})"; docker image rm "${rd}" >/dev/null 2>&1 || ss_log "could not remove ${rd}"; }
  done
done
ss_log "deployed ${version}"
