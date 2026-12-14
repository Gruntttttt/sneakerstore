#!/usr/bin/env bash
# SneakerStore release deploy with backup, migration, content smoke test and automatic rollback.
#
#   sudo deploy.sh --manifest FILE        operator: deploy the digests listed in FILE
#   sudo deploy.sh --manifest-stdin       CI (forced SSH command): manifest + optional GHCR_TOKEN on stdin
#   sudo deploy.sh --rollback             redeploy the previous release (release.prev.env)
#
# Manifest = only these keys (anything else is rejected, CI cannot inject settings or commands):
#   BACKEND_IMAGE=ghcr.io/gruntttttt/sneakerstore-backend@sha256:<64 hex>
#   FRONTEND_IMAGE=ghcr.io/gruntttttt/sneakerstore-frontend@sha256:<64 hex>
#   MIGRATE_IMAGE=ghcr.io/gruntttttt/sneakerstore-backend-migrate@sha256:<64 hex>
#   APP_VERSION=<git sha or tag>
#   GHCR_TOKEN=<short-lived read token>   (optional; used once with a throwaway docker config)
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

mode="${1:-}"
ss_lock 1800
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


pull_images() {
  local cfg="" img
  if [[ -n "${GHCR_TOKEN:-}" ]]; then
    cfg="$(mktemp -d "$work/ghcr.XXXXXX")"                      # throwaway credentials, removed right after the pulls
    printf '%s' "${GHCR_TOKEN}" | DOCKER_CONFIG="${cfg}" docker login ghcr.io -u ci --password-stdin >/dev/null
  fi
  for img in $(sed -n 's/^[A-Z_]*IMAGE=//p' "${next}"); do
    if [[ "${SS_SKIP_PULL:-0}" == 1 ]] && docker image inspect "${img}" >/dev/null 2>&1; then continue; fi
    ss_log "pulling ${img%%@*} ..."
    DOCKER_CONFIG="${cfg:-${DOCKER_CONFIG:-${HOME}/.docker}}" docker pull -q "${img}" >/dev/null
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

if [[ "${mode}" == --rollback ]]; then
  # Operator rollback: current <-> previous (a second --rollback returns to the newer release).
  [[ -f "$PREVIOUS" && -f "$CURRENT" ]] || ss_die "no rollback history"
  parse_manifest < "$PREVIOUS"
  if ! restore_release "$next"; then
    restore_release "$CURRENT" || ss_die "rollback and recovery failed, inspect containers and backups"
    ss_die "previous release failed, current release restored"
  fi
  save_release "$CURRENT" "$PREVIOUS"
  save_release "$next" "$CURRENT"
  ss_log "rolled back to $(sed -n 's/^APP_VERSION=//p' "${CURRENT}")"; exit 0
elif [[ "${mode}" == --manifest-stdin ]]; then
  parse_manifest
elif [[ "${mode}" == --manifest && -f "${2:-}" ]]; then
  parse_manifest < "$2"
else
  ss_die "usage: deploy.sh --manifest FILE | --manifest-stdin | --rollback"
fi
version="$(sed -n 's/^APP_VERSION=//p' "${next}")"
ss_log "deploying ${version}"

# 1. Preflight: disk for new layers, the Docker cgroup slice, config sanity.
docker_root="${SS_DOCKER_ROOT:-$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)}"
free="$(ss_free_mib "${docker_root}" 2>/dev/null || true)"
[[ "${free}" =~ ^[0-9]+$ ]] || ss_die "cannot measure free space of ${docker_root} (set SS_DOCKER_ROOT)"
(( free >= MIN_FREE_MIB )) || ss_die "only ${free} MiB free for images, need ${MIN_FREE_MIB}"
SS_RELEASE="${next}" ss_compose config --quiet || ss_die "compose config invalid with this release"

if [[ "$SS_PROJECT" == sneakerstore ]]; then
  "${HERE}/preflight.sh" --deploy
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
    SS_RELEASE="$next" ss_compose pull --policy missing "$svc"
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
  docker images --no-trunc --digests --format '{{.Repository}}@{{.Digest}} {{.ID}}' "${ref}" | while read -r rd id; do
    [[ "${rd}" == *"@<none>" ]] && continue          # untagged-by-digest local images are not ours to judge
    # Remove by repo@digest reference (never by ID: an ID can be shared with a kept reference).
    grep -Fxq "${rd}" <<< "${keep}" || { ss_log "removing old image ${rd} (${id:7:12})"; docker image rm "${rd}" >/dev/null 2>&1 || ss_log "could not remove ${rd}"; }
  done
done
ss_log "deployed ${version}"
