#!/usr/bin/env bash
# SneakerStore restore.
#   restore.sh verify <dir>/<stamp>             restore into a THROWAWAY PostgreSQL (no network, tmpfs) and
#                                               report row counts. Touches nothing live. Run after every backup
#                                               test and before any live restore.
#   restore.sh live   <dir>/<stamp> --confirm   replace the live database (and uploads) with that backup.
#                                               Takes a safety backup first; backend is stopped meanwhile
#                                               (the gateway keeps serving cached pages / a 503 page).
# Legacy backups use a path prefix. V2 directories use backup-verify.sh for integrity
# checking and explicitly isolated fixture verification.
set -Eeuo pipefail
SS_SCRIPT=restore
. "$(dirname "$(readlink -f "$0")")/lib.sh"

mode="${1:-}"; set_prefix="${2:-}"
[[ "${mode}" == verify || "${mode}" == live ]] || ss_die "usage: restore.sh verify|live <backup-prefix> [--confirm]"
[[ -n "${set_prefix}" ]] || ss_die "missing backup prefix"
if [[ -d "${set_prefix}" ]]; then
  [[ "${mode}" == verify ]] || ss_die 'v2 sets require the separately approved restore procedure'
  exec bash "$(dirname "$(readlink -f "$0")")/backup-verify.sh" "$set_prefix" "${3:-}"
fi
dump="${set_prefix}-db.dump"; uploads="${set_prefix}-uploads.tgz"; sums="${set_prefix}.sha256"
[[ -f "${dump}" ]] || ss_die "missing ${dump} (decrypt *.gpg first)"
[[ -f "${uploads}" && -f "${sums}" && ! -L "${dump}" && ! -L "${uploads}" && ! -L "${sums}" ]] ||
  ss_die 'legacy set is incomplete'
awk -v db="$(basename "$dump")" -v media="$(basename "$uploads")" '
  length($1)!=64 || $1 ~ /[^a-f0-9]/ || NF!=2 {exit 1}
  $2!=db && $2!=media {exit 1}
  {if (++files[$2]!=1) exit 1}
  END {if (NR!=2) exit 1}
' "$sums" && (cd "$(dirname "$sums")" && sha256sum --strict --quiet -c "$(basename "$sums")") ||
  ss_die 'legacy set checksum verification failed'
ss_log "checksums ok for $(basename "${set_prefix}")"

pg="$(ss_container postgres)"; [[ -n "${pg}" ]] || ss_die "postgres of project ${SS_PROJECT} is not running"
pg_image="$(docker inspect -f '{{.Config.Image}}' "${pg}")"

report_sql="select 'tables', count(*) from information_schema.tables where table_schema='public';
select 'products', count(*) from products; select 'variants', count(*) from product_variants;
select 'users', count(*) from users; select 'orders', count(*) from orders;
select 'migrations', count(*) from _prisma_migrations where finished_at is not null;"

if [[ "${mode}" == verify ]]; then
  name="${SS_PROJECT}-restore-verify-$$"
  ss_log "starting throwaway PostgreSQL ${name} (network none, tmpfs) ..."
  # In the shop slice (its tmpfs data is charged to this 192m cap): run it only with that much slice headroom.
  docker run -d --rm --name "${name}" --network none --tmpfs /var/lib/postgresql/data:rw,size=512m \
    --cgroup-parent "${SS_CGROUP_PARENT}" --memory 192m --memory-swap 192m -e POSTGRES_PASSWORD="$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')" \
    -e POSTGRES_DB=sneakerstore "${pg_image}" >/dev/null
  trap 'docker rm -f "${name}" >/dev/null 2>&1 || true' EXIT
  for _ in $(seq 60); do docker exec -u postgres "${name}" pg_isready -q -h /var/run/postgresql && break; sleep 1; done
  docker exec -u postgres "${name}" psql -q -v ON_ERROR_STOP=1 -c \
    "create role ss_owner nologin; create role ss_app nologin; create role ss_readonly nologin;" postgres
  docker exec -i -u postgres "${name}" pg_restore --exit-on-error -d sneakerstore < "${dump}"
  docker exec -u postgres "${name}" psql -At -F ' ' -d sneakerstore -c "${report_sql}"
  if [[ -f "${uploads}" ]]; then
    n=$(tar -tzf - < "${uploads}" | grep -cE '\.(jpe?g|png|webp)$' || true)
    echo "upload_files ${n}"
  fi
  ss_log "verify ok: backup restores cleanly into an empty PostgreSQL"
  exit 0
fi

[[ "${3:-}" == "--confirm" ]] || ss_die "live restore replaces production data: re-run with --confirm"
ss_lock 900
ss_log "safety backup of the current state first ..."
"$(dirname "$(readlink -f "$0")")/backup.sh" --no-lock >/dev/null

be="$(ss_container backend)"
uploads_vol="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}' "${be}")"
gw_image="$(docker inspect -f '{{.Config.Image}}' "$(ss_container gateway)")"
ss_log "stopping backend (frontend/gateway keep serving cached pages) ..."
ss_compose stop backend >/dev/null
trap 'ss_compose up -d backend >/dev/null' EXIT

ss_log "restoring database (single transaction, clean + recreate objects) ..."
docker exec -u postgres "${pg}" psql -q -d sneakerstore -c \
  "select pg_terminate_backend(pid) from pg_stat_activity where datname='sneakerstore' and pid<>pg_backend_pid();" >/dev/null
docker exec -i -u postgres "${pg}" pg_restore --clean --if-exists --single-transaction --exit-on-error -d sneakerstore < "${dump}"
docker exec -u postgres "${pg}" psql -q -v ON_ERROR_STOP=1 -d sneakerstore -c \
  'REVOKE ALL ON TABLE public."_prisma_migrations" FROM ss_app;'

if [[ -f "${uploads}" && -n "${uploads_vol}" ]]; then
  ss_log "restoring uploads into volume ${uploads_vol} ..."
  docker run --rm -i --network none --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges \
    --cgroup-parent "${SS_CGROUP_PARENT}" --memory 64m --memory-swap 64m \
    -v "${uploads_vol}:/u" --entrypoint sh "${gw_image}" -c 'find /u -mindepth 1 -delete && tar -xzf - -C /u' < "${uploads}"
fi

ss_compose up -d --wait backend >/dev/null
trap - EXIT
docker exec -u postgres "${pg}" psql -At -F ' ' -d sneakerstore -c "${report_sql}"
ss_log "live restore of $(basename "${set_prefix}") done; backend healthy"
