#!/usr/bin/env bash
set -Eeuo pipefail
export LC_ALL=C
umask 077
SS_SCRIPT=phase05-recovery
. /input/zhost/lib.sh
. /input/zhost/backup-set-lib.sh

[[ "${T16_RECOVERY_SCOPE:-}" == sneakerstore-t16-recovery && "$(id -u)" == 999 ]] || ss_die 'recovery fixture guard'
export PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=t16_recovery_admin
db=sneakerstore_recovery
sql=(psql -X -Atq -F $'\t' -v ON_ERROR_STOP=1 -w -d "$db")
command="${1:-}"
set_dir="${2:-}"
expected="${3:-}"
revision="${4:-}"
stage=''
media_stage=''
phase=target_guard
stamp() { printf '%s %s\n' "$1" "$(date -u +%FT%T.%3NZ)"; }
cleanup() {
  local code=$?
  trap - EXIT
  if [[ -n "$stage" && -d "$stage/gpg" ]]; then
    timeout 5 gpgconf --homedir "$stage/gpg" --kill gpg-agent >/dev/null 2>&1 || true
  fi
  [[ -z "$stage" ]] || rm -rf -- "$stage"
  [[ -z "$media_stage" ]] || rm -rf -- "$media_stage"
  if ((code!=0)); then ss_log "recovery rejected stage=$phase exit=$code"; fi
  exit "$code"
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

check_identity() {
  local identity
  identity="$("${sql[@]}" -c "select current_database(),current_user,inet_server_addr() is null,current_setting('server_version_num')")"
  [[ "$identity" == "$db"$'\t't16_recovery_admin$'\t't$'\t'170012 ]] || ss_die 'unexpected recovery DB identity'
}
check_set() {
  phase=integrity
  [[ "$expected" =~ $SHA_RE && "$revision" =~ ^[a-f0-9]{40}$ ]] || ss_die 'trusted backup receipt is required'
  backup_validate_set "$set_dir" "$expected" || ss_die 'missing or changed artifact or manifest anchor'
  [[ "$(backup_field "$set_dir/manifest.tsv" encrypted)" == yes ]] || ss_die 'encrypted set required'
  phase=release
  [[ "$(backup_field "$set_dir/manifest.tsv" source_revision)" == "$revision" ]] || ss_die 'incompatible application revision'
  [[ "$(backup_field "$set_dir/manifest.tsv" postgres_version_num)" == 170012 &&
     "$(backup_field "$set_dir/manifest.tsv" catalog_view)" == true &&
     "$(backup_field "$set_dir/manifest.tsv" checkout_fingerprint)" == true &&
     "$(backup_field "$set_dir/manifest.tsv" stock_check)" == true ]] || ss_die 'incompatible schema metadata'
  phase=migration_contract
  diff -q <(awk -F '\t' '$1=="migration"{print $2}' "$set_dir/manifest.tsv") /input/migration-names >/dev/null ||
    ss_die 'migration inventory incompatible'
}
make_stage() {
  stage="$(mktemp -d /tmp/t16-recovery-XXXXXX)"
}
decrypt_set() {
  phase=decryption
  mkdir -m 0700 "$stage/gpg"
  if [[ "$command" == verify && "${T16_TEST_WRONG_KEY:-0}" == 1 ]]; then
    gpg --no-options --homedir "$stage/gpg" --batch --pinentry-mode loopback --passphrase '' \
      --quick-generate-key 'Unrelated T16 recovery fixture key' rsa2048 encr 1d >/dev/null 2>&1
  else
    # The separate key volume is read-only. The GPG working home lives in tmpfs.
    cp -a /vault/keys/. "$stage/gpg/"
  fi
  for file in "$BACKUP_DUMP" "$BACKUP_UPLOADS"; do
    gpg --no-options --homedir "$stage/gpg" --batch --quiet --output "$stage/${file%.gpg}" --decrypt "$set_dir/$file" 2>/dev/null ||
      ss_die 'unable to decrypt artifact with the provided key'
  done
  timeout 5 gpgconf --homedir "$stage/gpg" --kill gpg-agent >/dev/null 2>&1 || true
  [[ "$(stat -c %s "$stage/postgres.dump")" == "$(backup_field "$set_dir/manifest.tsv" dump_bytes)" &&
    "$(stat -c %s "$stage/uploads.tar.gz")" == "$(backup_field "$set_dir/manifest.tsv" upload_archive_bytes)" ]] ||
    ss_die 'decrypted bytes do not match manifest sizes'
}
check_archive() {
  phase=unsafe_archive
  backup_list_uploads "$stage/uploads.tar.gz" "$stage/uploads-list" || ss_die 'archive names or types are not supported'
  [[ "$(wc -l < "$stage/uploads-list")" == "$(backup_field "$set_dir/manifest.tsv" upload_count)" ]] ||
    ss_die 'uploads member count differs'
}

case "$command" in
  verify)
    check_identity
    check_set
    make_stage
    decrypt_set
    check_archive
    exit 0 ;;
  probe-output)
    phase=uploads_permissions
    [[ "$set_dir" == /input || "$set_dir" == /restore-output ]] || ss_die 'unexpected fixture mount for permission probe'
    probe="$(mktemp -d "$set_dir/.probe-XXXXXX" 2>/dev/null)" || ss_die 'cannot write to uploads mount'
    rmdir "$probe"
    exit 0 ;;
  restore)
    check_identity
    [[ "$set_dir" == /handoff/sets/* && "$set_dir" != *'..'* ]] || ss_die 'restore must use the simulated destination mount'
    [[ "$("${sql[@]}" -c "select count(*) from pg_tables where schemaname='public'")" == 0 ]] ||
      ss_die 'target database is not empty'
    [[ -d /restore-output && ! -e /restore-output/uploads && ! -L /restore-output/uploads ]] ||
      ss_die 'a new uploads target is required'
    check_set
    make_stage
    decrypt_set
    stamp T7
    check_archive
    phase=uploads_permissions
    media_stage="$(mktemp -d /restore-output/.pending-XXXXXX 2>/dev/null)" || ss_die 'cannot stage uploads'
    tar --no-same-owner --no-same-permissions -xzf "$stage/uploads.tar.gz" -C "$media_stage"
    chmod 0755 "$media_stage"
    phase=database_restore
    pg_restore --no-password --exit-on-error --single-transaction --no-owner --no-privileges \
      --role=ss_owner -d "$db" "$stage/postgres.dump" 2>"$stage/pg-error" || ss_die 'pg_restore failed in the recovery target'
    "${sql[@]}" -c 'REVOKE ALL ON TABLE public._prisma_migrations FROM ss_app'
    stamp T8
    phase=baseline
    "${sql[@]}" -f /input/baseline.sql
    printf '%s\n' MEDIA_SHA256
    (cd "$media_stage" && while IFS= read -r file; do sha256sum -- "$file"; done < "$stage/uploads-list")
    phase=uploads_publish
    mv -T -- "$media_stage" /restore-output/uploads
    media_stage=''
    stamp T9
    phase=complete
    ss_log 'isolated database and uploads restore completed'
    ;;
  *) ss_die 'unknown recovery fixture action' ;;
esac
