#!/usr/bin/env bash
# backup-verify.sh <set-dir> [trusted-manifest-sha256]
# backup-verify.sh --fixture-restore <set-dir> <trusted-manifest-sha256> <new-uploads-dir>
set -Eeuo pipefail
export LC_ALL=C
SS_SCRIPT=backup-verify
HERE="$(dirname "$(readlink -f "$0")")"
. "$HERE/lib.sh"
. "$HERE/backup-set-lib.sh"
umask 077

restore=no
if [[ "${1:-}" == --fixture-restore ]]; then restore=yes; shift; fi
set_dir="${1:-}"
expected="${2:-}"
out="${3:-}"
[[ -n "$set_dir" && ( -z "$expected" || "$expected" =~ $SHA_RE ) ]] || ss_die 'invalid set or expected manifest hash'
backup_validate_set "$set_dir" "$expected" || ss_die 'missing, invalid or altered backup artifact'
id="$(backup_field "$set_dir/manifest.tsv" id)"
ss_log "set verified id=$id manifest_sha256=$(backup_hash "$set_dir/manifest.tsv")"
if [[ "$restore" == no ]]; then [[ $# -le 2 ]] || ss_die 'unexpected arguments'; exit 0; fi

[[ $# == 3 && "$expected" =~ $SHA_RE && "${SS_BACKUP_FIXTURE:-0}" == 1 &&
   "$SS_PROJECT" == sneakerstore-t16-p04-test && "${PGHOST:-}" = /* && "${PGUSER:-}" == t16_p04 &&
   -S "$PGHOST/.s.PGSQL.${PGPORT:-5432}" ]] || ss_die 'fixture restore scope mismatch'
[[ "$out" = /* && ! -e "$out" && ! -L "$out" && -d "$(dirname -- "$out")" ]] || ss_die 'uploads destination must be a new absolute path'
db=sneakerstore_phase04_verify
sql=(psql -X -Atq -F $'\t' -v ON_ERROR_STOP=1 -w -d "$db")
identity="$("${sql[@]}" -c "select current_database(), current_user, inet_server_addr() is null,
 (select count(*) from information_schema.tables where table_schema='public')")"
[[ "$identity" == "$db"$'\t't16_p04$'\t't$'\t'0 ]] || ss_die 'target must be the empty local fixture verify DB'

started="$(backup_ms)"
work="$(mktemp -d "$(dirname "$out")/.verify-XXXXXX")"
mkdir "$work/expanded"
trap 'rm -rf -- "$work"' EXIT
if [[ "$(backup_field "$set_dir/manifest.tsv" encrypted)" == yes ]]; then
  key_home="${SS_BACKUP_VERIFY_GPG_HOME:-}"
  [[ -n "$key_home" && -d "$key_home" && ! -L "$key_home" && -O "$key_home" &&
     "$(stat -c %a "$key_home")" == 700 ]] || ss_die 'use a separate private GPG home (0700)'
  gpg --homedir "$key_home" --batch --quiet --output "$work/postgres.dump" --decrypt "$set_dir/$BACKUP_DUMP" 2>/dev/null ||
    ss_die 'dump decryption failed'
  gpg --homedir "$key_home" --batch --quiet --output "$work/uploads.tar.gz" --decrypt "$set_dir/$BACKUP_UPLOADS" 2>/dev/null ||
    ss_die 'uploads decryption failed'
else
  cp -- "$set_dir/$BACKUP_DUMP" "$work/postgres.dump"
  cp -- "$set_dir/$BACKUP_UPLOADS" "$work/uploads.tar.gz"
fi
[[ "$(stat -c %s "$work/postgres.dump")" == "$(backup_field "$set_dir/manifest.tsv" dump_bytes)" &&
   "$(stat -c %s "$work/uploads.tar.gz")" == "$(backup_field "$set_dir/manifest.tsv" upload_archive_bytes)" ]] ||
  ss_die 'plain artifact sizes differ from the manifest'
backup_list_uploads "$work/uploads.tar.gz" "$work/uploads" || ss_die 'invalid uploads archive'
[[ "$(wc -l < "$work/uploads")" == "$(backup_field "$set_dir/manifest.tsv" upload_count)" ]] ||
  ss_die 'uploads count does not match manifest'
tar --no-same-owner --no-same-permissions -xzf "$work/uploads.tar.gz" -C "$work/expanded"
step="$(backup_ms)"
pg_restore --no-password --no-owner --no-privileges --exit-on-error --single-transaction -d "$db" "$work/postgres.dump" 2>"$work/errors" ||
  ss_die 'isolated pg_restore failed'
restore_ms="$(backup_elapsed "$step")"
"${sql[@]}" < "$HERE/backup-snapshot.sql" > "$work/actual.tsv"
# Ignore the ephemeral snapshot ID and capture timestamps. Media paths stay in the private staging area.
grep -E '^[a-z_]+[[:space:]]' "$work/actual.tsv" |
  grep -Ev $'^(db_snapshot_utc|upload_ref|invalid_upload_ref_count)\t' > "$work/counts"
while IFS=$'\t' read -r key value; do
  if [[ "$key" == migration ]]; then
    grep -Fxq -- "$key"$'\t'"$value" "$set_dir/manifest.tsv" || ss_die 'migration inventory differs'
  else
    [[ "$(backup_field "$set_dir/manifest.tsv" "$key")" == "$value" ]] || ss_die "restored baseline differs: $key"
  fi
done < "$work/counts"
awk -F '\t' '$1=="upload_ref"{print $2}' "$work/actual.tsv" | sort -u > "$work/restored-refs"
[[ -z "$(comm -23 "$work/restored-refs" "$work/uploads")" ]] || ss_die 'restored media is incomplete'
[[ ! -e "$out" && ! -L "$out" ]] || ss_die 'uploads destination already exists'
mv -T -- "$work/expanded" "$out"
ss_log "fixture restore verified id=$id pg_restore_ms=$restore_ms verify_ms=$(backup_elapsed "$started")"
cat "$work/counts"
