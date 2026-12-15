#!/usr/bin/env bash
# SneakerStore release deploy with backup, migration, content smoke test and automatic rollback.
#
#   sudo deploy.sh --manifest FILE        operator: deploy the digests listed in FILE
#   sudo deploy.sh --manifest-stdin       CI (forced SSH command): manifest + optional GHCR_TOKEN on stdin
#   sudo deploy.sh --rollback             redeploy the previous release (release.prev.env)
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
#   ${SS_DEPLOY_DIR:-/var/lib/sneakerstore/deploy}/<run id>.{env,log,pid,rc}     (root, 0600)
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
ID_RE='^[0-9]{8}T[0-9]{6}Z-[0-9]+$'

mode="${1:-}"
umask 077
work="$(mktemp -d)"; trap 'rm -rf "${work}"' EXIT
next="${work}/release.next.env"

parse_manifest() { # stdin -> ${next}; GHCR_TOKEN kept in memory only
  local line key val suffix
  local -A fields=()
  GHCR_TOKEN=""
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

save_release() {
  # Write on the same filesystem as the destination, then publish by rename.
  install -m 0600 "$1" "$2.new"
  mv -f "$2.new" "$2"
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
    --ack-interrupted)
      id="${2:-}"
      [[ "$id" =~ $ID_RE && -e "${RUNS}/${id}.env" && ! -s "${RUNS}/${id}.rc" ]] || ss_die "no unfinished run ${id}"
      ! run_alive "$id" || ss_die "run ${id} is still running"
      printf 'interrupted, acknowledged by %s at %s\n' "${SUDO_USER:-root}" "$(date -u +%FT%TZ)" > "${RUNS}/${id}.rc"
      ss_log "run ${id} marked as handled"; exit 0 ;;
    --rollback)
      [[ -f "$PREVIOUS" && -f "$CURRENT" ]] || ss_die "no rollback history"
      kind=rollback ;;
    --manifest-stdin) parse_manifest; kind=deploy ;;
    --manifest)
      [[ -f "${2:-}" ]] || ss_die "manifest file not found"
      parse_manifest < "$2"; kind=deploy ;;
    *) ss_die "usage: deploy.sh --manifest FILE | --manifest-stdin | --rollback | --ack-interrupted ID" ;;
  esac
  [[ ! -e "$SS_GUARD_LATCH" ]] || ss_die "the resource guard stopped the shop: $(head -c 300 "$SS_GUARD_LATCH"). Inspect the host and the labs, then remove $SS_GUARD_LATCH"
  private_dir "${RUNS}"
  check_interrupted
  # Keep the newest 30 finished runs.
  mapfile -t old < <(ls -1t "${RUNS}"/*.rc 2> /dev/null | tail -n +31)
  for f in "${old[@]}"; do rm -f -- "${f%.rc}".{env,log,pid,rc}; done
  id="$(date -u +%Y%m%dT%H%M%SZ)-$$"
  if [[ "$kind" == deploy ]]; then
    install -m 0600 "$next" "${RUNS}/${id}.env"                    # the four validated keys, never the token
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
trap 'rc=$?; rm -rf "${work}"; rm -f "${RUNTIME}/${id}.token"; printf "%s\n" "$rc" > "${RUNS}/${id}.rc.new"; mv -f "${RUNS}/${id}.rc.new" "${RUNS}/${id}.rc"' EXIT
echo "$$" > "${RUNS}/${id}.pid"
token=""
if [[ -f "${RUNTIME}/${id}.token" ]]; then token="$(<"${RUNTIME}/${id}.token")"; rm -f "${RUNTIME}/${id}.token"; fi
ss_lock 1800
ss_log "run ${id}: ${kind} worker running (pid $$, lock held)"
[[ ! -e "$SS_GUARD_LATCH" ]] || ss_die "the resource guard stopped the shop meanwhile: $(head -c 300 "$SS_GUARD_LATCH")"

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
      ss_die "pull guard: MemAvailable ${MEM_AVAIL} MiB + shop anon ${SLICE_ANON} MiB (need $((slice + SS_LAB))), memory PSI full ${PSI_FULL10}% while pulling: aborted before any change, labs keep priority"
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

# 1. Preflight: disk for new layers, the Docker cgroup slice, config sanity.
docker_root="${SS_DOCKER_ROOT:-$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)}"
free="$(ss_free_mib "${docker_root}" 2>/dev/null || true)"
[[ "${free}" =~ ^[0-9]+$ ]] || ss_die "cannot measure free space of ${docker_root} (set SS_DOCKER_ROOT)"
(( free >= MIN_FREE_MIB )) || ss_die "only ${free} MiB free for images, need ${MIN_FREE_MIB}"
SS_RELEASE="${next}" ss_compose config --quiet || ss_die "compose config invalid with this release"

if [[ "$SS_PROJECT" == sneakerstore ]]; then
  "${HERE}/preflight.sh"                                          # first install or update gates (auto)
fi
pg="$(ss_container postgres)"
if [[ -z "$pg" ]]; then
  existing="$(docker volume ls -q --filter "name=^${SS_PROJECT}_pgdata$")"
  [[ ! -f "$CURRENT" && -z "$existing" ]] || ss_die "existing database offline: inspect and back up before migration"
fi

# 2. Pull (sequential: one image at a time keeps memory/disk spikes small on the shared host).
# A clean VPS also needs the pinned base images before any "up --pull never".
services="$(SS_RELEASE="$next" ss_compose config --services)"
for svc in postgres gateway cloudflared; do
  if grep -Fxq "$svc" <<< "$services"; then
    SS_RELEASE="$next" guarded ss_compose pull --policy missing "$svc"
  fi
done
pull_images

# 3. Backup before any schema change (skipped on the very first deploy: no database yet).
if [[ -n "$pg" ]]; then
  backup_prefix="$("${HERE}/backup.sh" --no-lock)"
  ss_log "pre-deploy backup: ${backup_prefix}"
fi

# 4. Database up, migrations with the NEW migrate image (forward-only, schema owner role).
SS_RELEASE="${next}" ss_compose up -d --wait --wait-timeout 240 --pull never postgres >/dev/null
SS_RELEASE="${next}" ss_compose --profile migrate run --rm --pull never --no-deps migrate \
  || { ss_log "migration failed: app NOT switched (old release keeps running)"; exit 1; }
docker exec -u postgres "$(ss_container postgres)" psql -q -v ON_ERROR_STOP=1 -d sneakerstore \
  -c 'REVOKE ALL ON TABLE public."_prisma_migrations" FROM ss_app;'

# 5. Switch and verify content; roll back automatically on failure.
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
