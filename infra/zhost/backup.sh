#!/usr/bin/env bash
# Create one verified SneakerStore backup set. Print its directory on success.
# backup.sh --transfer <set-id> retries a configured offsite copy under the same ops lock.
set -Eeuo pipefail
export LC_ALL=C
SS_SCRIPT=backup
HERE="$(dirname "$(readlink -f "$0")")"
. "$HERE/lib.sh"
. "$HERE/backup-set-lib.sh"
umask 077

KEEP="${SS_BACKUP_KEEP:-7}"
reserve="${SS_BACKUP_MIN_FREE_MIB:-300}"
recipient="${SS_BACKUP_GPG_RECIPIENT_FILE:-$SS_APP_DIR/secrets/backup-recipient.asc}"
offsite="${SS_BACKUP_OFFSITE_DIR:-}"
fixture="${SS_BACKUP_FIXTURE:-0}"
[[ "$KEEP" =~ ^[1-9][0-9]{0,3}$ && "$reserve" =~ ^[1-9][0-9]{0,6}$ ]] || ss_die 'invalid retention or disk reserve'
[[ "$fixture" == 0 || "$fixture" == 1 ]] || ss_die 'invalid fixture mode'
[[ "$SS_BACKUP_DIR" = /* && "$SS_BACKUP_DIR" != / && ! -L "$SS_BACKUP_DIR" ]] || ss_die 'invalid backup directory'
SS_BACKUP_DIR="$(realpath -m -- "$SS_BACKUP_DIR")"
[[ "$SS_BACKUP_DIR" != / ]] || ss_die 'invalid backup directory'
mkdir -p -- "$SS_BACKUP_DIR"
[[ -O "$SS_BACKUP_DIR" ]] || ss_die 'backup directory must be owned by the backup operator'
chmod 0700 "$SS_BACKUP_DIR"

case "${1:-}" in
  --no-lock)
    [[ $# == 1 && "$(readlink -f /proc/$$/fd/9)" == "$(realpath -m "$SS_LOCK_DIR/sneakerstore-ops.lock")" ]] &&
      flock -n 9 || ss_die 'parent ops lock is required'
    ;;
  --transfer) [[ $# == 2 && "$2" =~ $SET_ID_RE ]] || ss_die 'invalid retry backup ID'; ss_lock 900 ;;
  '') [[ $# == 0 ]] || ss_die 'unexpected arguments'; ss_lock 900 ;;
  *) ss_die 'usage: backup.sh [--transfer backup-id]' ;;
esac

started="$(backup_ms)"
started_utc="$(date -u +%FT%TZ)"
id=none
stage=''
gpg_home=''
phase=initializing
transfer=not_configured
snapshot_pid=''
local_published=0

cleanup() {
  local rc=$?
  trap - EXIT
  if [[ -n "$snapshot_pid" ]]; then
    kill "$snapshot_pid" 2>/dev/null || true
    wait "$snapshot_pid" 2>/dev/null || true
  fi
  if [[ -n "$gpg_home" && -d "$gpg_home" ]]; then
    timeout 10 gpgconf --homedir "$gpg_home" --kill gpg-agent >/dev/null 2>&1 || true
  fi
  [[ -z "$stage" ]] || rm -rf -- "$stage"
  if (( rc != 0 )); then
    backup_record last-run.tsv failed "$phase" "$id" "$transfer" "$started" || true
    backup_alert "$phase" "$id"
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'phase=interrupted; exit 143' TERM
trap 'phase=interrupted; exit 130' INT

if [[ "${1:-}" == --transfer ]]; then
  phase=transfer_retry_failed id="$2" transfer=failed
  [[ -n "$offsite" ]] && backup_transfer "$SS_BACKUP_DIR/$id" "$offsite" || ss_die 'offsite retry failed'
  transfer=confirmed
  backup_record last-transfer.tsv ok retry "$id" "$transfer" "$started"
  backup_record last-run.tsv ok retry "$id" "$transfer" "$started"
  ss_log "offsite retry confirmed id=$id"
  exit 0
fi

phase=invalid_source
db=sneakerstore
if [[ "$fixture" == 1 ]]; then
  db=sneakerstore_phase04_source
  [[ "${SS_PROJECT}" == sneakerstore-t16-p04-test && "${PGHOST:-}" == /* &&
     -S "$PGHOST/.s.PGSQL.${PGPORT:-5432}" && "${PGUSER:-}" == t16_p04 &&
     -d "${SS_BACKUP_FIXTURE_UPLOADS:-/nonexistent}" &&
     ! -L "${SS_BACKUP_FIXTURE_UPLOADS:-/nonexistent}" ]] || ss_die 'fixture scope mismatch'
  pg_command=()
  archive=(tar -C "$SS_BACKUP_FIXTURE_UPLOADS" -czf - .)
else
  pg="$(ss_container postgres)"
  gw="$(ss_container gateway)"
  be="$(ss_container backend)"
  if [[ -z "$be" ]]; then
    be="$(docker ps -a --filter "label=com.docker.compose.project=$SS_PROJECT" \
      --filter label=com.docker.compose.service=backend --format '{{.Names}}' | sed -n '1p')"
  fi
  [[ -n "$pg" && -n "$gw" && -n "$be" ]] || ss_die 'shop service containers are required'
  backend_volume="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{if eq .Type "volume"}}{{.Name}}{{end}}{{end}}{{end}}' "$be")"
  gateway_volume="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/srv/uploads"}}{{if and (eq .Type "volume") (not .RW)}}{{.Name}}{{end}}{{end}}{{end}}' "$gw")"
  [[ -n "$backend_volume" && "$backend_volume" == "$gateway_volume" ]] || ss_die 'backend and gateway uploads volume mismatch'
  pg_command=(docker exec -i -u postgres "$pg")
  image="$(docker inspect -f '{{.Image}}' "$gw")"
  archive=(docker run --pull=never --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges
    --cgroup-parent "$SS_CGROUP_PARENT" --memory 64m --memory-swap 64m
    --mount "type=volume,src=$gateway_volume,dst=/srv/uploads,readonly" --entrypoint tar "$image"
    -C /srv/uploads -czf - .)
fi

phase=insufficient_space
recent="$(backup_complete_ids | sed -n '1p')"
if [[ -n "$recent" ]]; then
  last_mib=$(( ($(du -sk -- "$SS_BACKUP_DIR/$recent" | cut -f1) + 1023) / 1024 ))
else
  last_mib=50
fi
need=$(( last_mib * 2 + reserve ))
free="$(ss_free_mib "$SS_BACKUP_DIR")"
(( free >= need )) || ss_die "only $free MiB free, need $need MiB"

phase=temp_failed
stage="$(mktemp -d "$SS_BACKUP_DIR/.partial-$(date -u +%Y%m%dT%H%M%S%NZ)-XXXXXX")"
id="${stage##*/.partial-}"
[[ "$id" =~ $SET_ID_RE ]] || ss_die 'filesystem generated an invalid set ID'
backup_record last-run.tsv running capture "$id" "$transfer" "$started"
gpg_home="$stage/.gnupg"
encrypted=no
fingerprint=none
phase=recipient_invalid
if [[ -f "$recipient" && -s "$recipient" ]]; then
  mkdir -m 0700 "$gpg_home"
  key_info="$(gpg --homedir "$gpg_home" --batch --with-colons --import-options show-only --dry-run --import "$recipient" 2>/dev/null)" ||
    ss_die 'recipient file could not be read'
  if grep -Eq '^(sec|ssb):' <<< "$key_info"; then ss_die 'recipient must contain a public key only'; fi
  [[ "$(grep -c '^pub:' <<< "$key_info")" == 1 ]] || ss_die 'exactly one recipient key is required'
  fingerprint="$(awk -F: '$1=="fpr"{print $10; exit}' <<< "$key_info")"
  [[ "$fingerprint" =~ ^[0-9A-F]{40,64}$ ]] || ss_die 'recipient fingerprint unavailable'
  [[ -z "${SS_BACKUP_RECIPIENT_FINGERPRINT:-}" || "$fingerprint" == "$SS_BACKUP_RECIPIENT_FINGERPRINT" ]] ||
    ss_die 'recipient does not match the configured fingerprint'
  [[ -z "$offsite" || -n "${SS_BACKUP_RECIPIENT_FINGERPRINT:-}" ]] ||
    ss_die 'offsite capture requires an approved recipient fingerprint'
  encrypted=yes
elif [[ -n "$offsite" || "${SS_BACKUP_ALLOW_PLAINTEXT:-0}" != 1 ]]; then
  ss_die 'backup recipient missing'
fi

phase=snapshot_failed
ss_log "starting snapshot id=$id"
coproc SNAP_READER { "${pg_command[@]}" psql -X -Aqt -F $'\t' -v ON_ERROR_STOP=1 --no-password -d "$db" 2>"$stage/errors"; }
snapshot_pid="$SNAP_READER_PID"
exec {snapshot_in}>&"${SNAP_READER[1]}" {snapshot_out}<&"${SNAP_READER[0]}"
cat "$HERE/backup-snapshot.sql" >&"$snapshot_in"
IFS= read -r -t 180 -u "$snapshot_out" snapshot_id
[[ "$snapshot_id" =~ ^[0-9A-Fa-f-]+$ ]] || ss_die 'database did not export a snapshot'
: > "$stage/db.tsv"
: > "$stage/references"
marker=no invalid_refs=-1
while IFS=$'\t' read -r -t 180 -u "$snapshot_out" key value; do
  case "$key" in
    T16_SNAPSHOT_READY) marker=yes; break ;;
    upload_ref) [[ "$value" =~ $UPLOAD_RE ]] || ss_die 'unexpected media reference'; echo "$value" >> "$stage/references" ;;
    invalid_upload_ref_count) invalid_refs="$value" ;;
    *) [[ "$key" =~ ^[a-z_]+$ && "$value" =~ ^[[:alnum:]_T:Z.-]+$ ]] || ss_die 'invalid snapshot metadata';
       backup_put "$key" "$value" >> "$stage/db.tsv" ;;
  esac
done
[[ "$marker" == yes && "$invalid_refs" == 0 ]] || ss_die 'snapshot has invalid upload paths or did not finish'

phase=dump_failed
step="$(backup_ms)"
"${pg_command[@]}" pg_dump --no-password -Fc -Z 6 --lock-wait-timeout=30s --snapshot="$snapshot_id" -d "$db" >"$stage/postgres.dump" 2>"$stage/errors"
dump_ms="$(backup_elapsed "$step")"
printf 'ROLLBACK;\n\\q\n' >&"$snapshot_in"
exec {snapshot_in}>&- {snapshot_out}<&-
wait "$snapshot_pid"
snapshot_pid=''
"${pg_command[@]}" pg_restore -l < "$stage/postgres.dump" > "$stage/toc" 2>"$stage/errors"
grep -q ' TABLE DATA ' "$stage/toc" || ss_die 'dump does not contain table data'

phase=archive_failed
step="$(backup_ms)"
"${archive[@]}" >"$stage/uploads.tar.gz" 2>"$stage/errors"
archive_ms="$(backup_elapsed "$step")"
backup_list_uploads "$stage/uploads.tar.gz" "$stage/uploads"
phase=media_missing
ref_total="$(wc -l < "$stage/references")"
sort -u -o "$stage/references" "$stage/references"
unique_refs="$(wc -l < "$stage/references")"
missing="$(comm -23 "$stage/references" "$stage/uploads" | wc -l)"
(( missing == 0 )) || ss_die "uploaded references missing from archive: $missing"
file_count="$(wc -l < "$stage/uploads")"
dump_bytes="$(stat -c %s "$stage/postgres.dump")"
upload_bytes="$(stat -c %s "$stage/uploads.tar.gz")"

phase=encryption_failed
step="$(backup_ms)"
dump=postgres.dump media=uploads.tar.gz
if [[ "$encrypted" == yes ]]; then
  for artifact in "$dump" "$media"; do
    gpg --homedir "$gpg_home" --batch --quiet --no-random-seed-file --trust-model always \
      --recipient-file "$recipient" --output "$stage/$artifact.gpg" --encrypt "$stage/$artifact" 2>"$stage/errors"
    [[ -s "$stage/$artifact.gpg" ]]
    rm -- "$stage/$artifact"
  done
  dump+=.gpg media+=.gpg
fi
encrypt_ms="$(backup_elapsed "$step")"
stored_dump="$(stat -c %s "$stage/$dump")"
stored_upload="$(stat -c %s "$stage/$media")"

phase=manifest_failed
revision="${SS_BACKUP_SOURCE_REVISION:-}"
if [[ -z "$revision" ]]; then revision="$(git -C "$SS_APP_DIR" rev-parse HEAD 2>/dev/null || true)"; fi
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || revision=unavailable
source_state="${SS_BACKUP_SOURCE_STATE:-unknown}"
[[ "$source_state" =~ ^(clean|dirty|unknown)$ ]] || ss_die 'invalid source state'
{
  backup_put format 2
  backup_put id "$id"
  backup_put status complete
  backup_put started_utc "$started_utc"
  backup_put finished_utc "$(date -u +%FT%TZ)"
  backup_put source_revision "$revision"
  backup_put source_worktree "$source_state"
  backup_put encrypted "$encrypted"
  backup_put recipient_fingerprint "$fingerprint"
  backup_put consistency snapshot_and_immutable_uploads
  backup_put upload_count "$file_count"
  backup_put upload_reference_count "$ref_total"
  backup_put upload_unique_references "$unique_refs"
  backup_put upload_missing 0
  backup_put upload_unreferenced "$((file_count-unique_refs))"
  backup_put dump_bytes "$dump_bytes"
  backup_put upload_archive_bytes "$upload_bytes"
  backup_put stored_dump_bytes "$stored_dump"
  backup_put stored_upload_bytes "$stored_upload"
  backup_put dump_ms "$dump_ms"
  backup_put archive_ms "$archive_ms"
  backup_put encrypt_ms "$encrypt_ms"
  cat "$stage/db.tsv"
  app_version=''
  if [[ -r "$SS_RELEASE_FILE" ]]; then app_version="$(sed -n 's/^APP_VERSION=//p' "$SS_RELEASE_FILE")"; fi
  [[ "$app_version" =~ ^[a-zA-Z0-9._-]{1,64}$ ]] || app_version=unavailable
  backup_put app_version "$app_version"
  for key in BACKEND_IMAGE FRONTEND_IMAGE MIGRATE_IMAGE; do
    image=''
    if [[ -r "$SS_RELEASE_FILE" ]]; then image="$(sed -n "s/^$key=//p" "$SS_RELEASE_FILE")"; fi
    [[ "$image" =~ ^[a-zA-Z0-9./_-]+@sha256:[a-f0-9]{64}$ ]] || image=unavailable
    backup_put "${key,,}" "$image"
  done
} > "$stage/manifest.tsv"

phase=checksum_failed
step="$(backup_ms)"
(cd "$stage" && sha256sum -- "$dump" "$media" manifest.tsv > SHA256SUMS)
digest="$(backup_hash "$stage/manifest.tsv")"
backup_validate_set "$stage" "$digest" staging
checksum_ms="$(backup_elapsed "$step")"
if [[ -d "$gpg_home" ]]; then
  timeout 10 gpgconf --homedir "$gpg_home" --kill gpg-agent >/dev/null 2>&1 || true
  rm -rf -- "$gpg_home"
fi
gpg_home=''
rm -- "$stage/db.tsv" "$stage/references" "$stage/uploads" "$stage/toc" "$stage/errors"

phase=publish_failed
backup_validate_set "$stage" "$digest"
sync -f "$stage"
[[ ! -e "$SS_BACKUP_DIR/$id" && ! -L "$SS_BACKUP_DIR/$id" ]] || ss_die 'backup ID conflict'
mv -T -- "$stage" "$SS_BACKUP_DIR/$id"
stage=''
local_published=1
sync -f "$SS_BACKUP_DIR"
transfer_ms=0
if [[ -n "$offsite" ]]; then
  phase=transfer_failed transfer=failed
  step="$(backup_ms)"
  backup_transfer "$SS_BACKUP_DIR/$id" "$offsite" || ss_die 'offsite copy failed; local set retained'
  transfer=confirmed
  transfer_ms="$(backup_elapsed "$step")"
  backup_record last-transfer.tsv ok transfer "$id" "$transfer" "$step"
fi

phase=retention_failed
mapfile -t complete < <(backup_complete_ids)
(( ${#complete[@]} > 0 && local_published == 1 )) || ss_die 'no verified set is eligible for retention'
for index in "${!complete[@]}"; do
  candidate="${complete[index]}"
  if (( index >= KEEP )) && [[ "$candidate" != "$id" ]]; then
    rm -rf -- "$SS_BACKUP_DIR/$candidate"
    ss_log "retention removed id=$candidate"
  else
    ss_log "retention kept id=$candidate"
  fi
done
mapfile -t retained < <(backup_complete_ids)
phase=status_failed
backup_record last-run.tsv ok complete "$id" "$transfer" "$started" "${#retained[@]}"
backup_record last-success.tsv ok complete "$id" "$transfer" "$started" "${#retained[@]}"
ss_log "backup ok id=$id encrypted=$encrypted checksum=verified offsite=$transfer count=${#retained[@]} stored_bytes=$((stored_dump+stored_upload)) dump_ms=$dump_ms archive_ms=$archive_ms encrypt_ms=$encrypt_ms checksum_ms=$checksum_ms transfer_ms=$transfer_ms total_ms=$(backup_elapsed "$started") manifest_sha256=$digest"
echo "$SS_BACKUP_DIR/$id"
