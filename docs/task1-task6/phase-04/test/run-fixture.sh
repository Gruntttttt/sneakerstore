#!/usr/bin/env bash
# Run only in the dedicated networkless Linux container created by run-fixture.mjs.
set -Eeuo pipefail
export LC_ALL=C HOME=/tmp/phase04/user
[[ "$(id -u)" == 999 && "${T16_P04_CONTAINER:-}" == sneakerstore-t16-p04-test ]] || exit 90
umask 077
lab=/tmp/phase04
evidence=/evidence
mkdir -p "$HOME" "$evidence" "$lab/pg-source-sock" "$lab/pg-target-sock" "$lab/uploads" "$lab/offsite" "$lab/keys" "$lab/public"
export SS_APP_DIR=/input SS_PROJECT=sneakerstore-t16-p04-test SS_BACKUP_FIXTURE=1
export SS_BACKUP_DIR="$lab/sets" SS_LOCK_DIR="$lab/lock" SS_BACKUP_FIXTURE_UPLOADS="$lab/uploads"
export SS_BACKUP_KEEP=2 SS_BACKUP_MIN_FREE_MIB=32 SS_BACKUP_SOURCE_STATE=dirty
export SS_BACKUP_OFFSITE_DIR="$lab/offsite" SS_BACKUP_SIMULATED_OFFSITE=1
export SS_BACKUP_GPG_RECIPIENT_FILE="$lab/public/recipient.asc"
export SS_BACKUP_VERIFY_GPG_HOME="$lab/keys" SS_BACKUP_ALERT_HOOK=/input/test/alert-mock.sh
export PGUSER=t16_p04 PGPORT=5432 PGHOST="$lab/pg-source-sock"
source_db=sneakerstore_phase04_source
verify_db=sneakerstore_phase04_verify
backup=(bash /input/zhost/backup.sh)
verify=(bash /input/zhost/backup-verify.sh)
status=(bash /input/zhost/backup-status.sh)
. /input/zhost/backup-set-lib.sh

cleanup() {
  local rc=$?
  pg_ctl -D "$lab/pg-target" -m immediate -w stop >/dev/null 2>&1 || true
  pg_ctl -D "$lab/pg-source" -m immediate -w stop >/dev/null 2>&1 || true
  timeout 5 gpgconf --homedir "$lab/keys" --kill gpg-agent >/dev/null 2>&1 || true
  exit "$rc"
}
trap cleanup EXIT

failed() { printf 'FAIL line=%s case=%s\n' "$1" "${test_case:-setup}"; }
trap 'failed "$LINENO"' ERR
expect_failure() {
  local log="$1"; shift
  if "$@" >"$evidence/$log.log" 2>&1; then printf 'Unexpected success: %s\n' "$log"; return 1; fi
}
pass() { printf 'PASS %s\n' "$*"; }
sql() { psql -X -Atq -v ON_ERROR_STOP=1 -d "$source_db" "$@"; }
fresh_target() {
  initdb -D "$lab/pg-target" -U t16_p04 --auth-local=trust --auth-host=scram-sha-256 --no-instructions >"$evidence/target-init.log"
  pg_ctl -D "$lab/pg-target" -l "$lab/target.log" -w start \
    -o "-c listen_addresses='' -c unix_socket_directories=$lab/pg-target-sock -c shared_buffers=16MB"
  PGHOST="$lab/pg-target-sock" createdb "$verify_db"
}
initdb -D "$lab/pg-source" -U t16_p04 --auth-local=trust --auth-host=scram-sha-256 --no-instructions >"$evidence/source-init.log"
pg_ctl -D "$lab/pg-source" -l "$lab/source.log" -w start \
  -o "-c listen_addresses='' -c unix_socket_directories=$PGHOST -c shared_buffers=16MB"
createdb "$source_db"
fresh_target
[[ "$(sql -c "select current_database(),current_user,inet_server_addr() is null" )" == "$source_db|t16_p04|t" ]]
[[ "$(PGHOST="$lab/pg-target-sock" psql -Atq -d "$verify_db" -c 'show data_directory')" == "$lab/pg-target" ]]
test_case=migrations
{
  sql -c 'CREATE TABLE _prisma_migrations (id varchar(36) primary key, checksum varchar(64) not null,
    finished_at timestamptz, migration_name varchar(255) not null, logs text, rolled_back_at timestamptz,
    started_at timestamptz not null default now(), applied_steps_count integer not null default 0)'
  for migration in /input/migrations/*/migration.sql; do
    name="$(basename "$(dirname "$migration")")"
    [[ "$name" =~ ^[0-9]{14}_[a-z_]+$ ]]
    sql -f "$migration"
    sum="$(backup_hash "$migration")"
    sql -c "INSERT INTO _prisma_migrations VALUES (gen_random_uuid()::text,'$sum',now(),'$name',null,null,now(),1)"
    echo "Applied $name"
  done
  [[ "$(sql -c 'select count(*) from _prisma_migrations')" == 4 ]]
  sql -f /input/test/fixture.sql
  [[ "$(sql -c 'select min("catalogPrice") from catalog_product_prices where "productId" = $$live$$')" == 275000 ]]
  [[ "$(sql -c "select convalidated from pg_constraint where conname='product_variants_stock_nonnegative'")" == f ]]
} > "$evidence/migrations.log"
for name in active archived avatar banner brand category order-snapshot; do
  cp /input/images/"$name".jpg "$lab/uploads/$name.jpg"
done
(cd "$lab/uploads" && sha256sum -- *.jpg) > "$evidence/fixture-uploads.sha256"
pass 'fixture independent socket clusters; 4 migrations, catalog view and stock CHECK verified'

test_case=tools
{
  cat /etc/debian_version
  uname -sr
  pg_dump --version
  gpg --version | sed -n '1p'
  flock --version | sed -n '1p'
  tar --version | sed -n '1p'
  sha256sum --version | sed -n '1p'
  systemd-analyze --version | sed -n '1p'
  cat /proc/1/comm
  for file in /input/zhost/*.sh /input/test/run-fixture.sh; do bash -n "$file"; done
  systemd-analyze calendar '*-*-* 03:30:00 Asia/Ho_Chi_Minh' --iterations=2
  # Verify the unit documents against minimal fixture dependencies. Nothing is started.
  mkdir "$lab/units"
  cp /input/units/sneakerstore-backup.{service,timer} "$lab/units/"
  chmod 0644 "$lab/units/"*
  sed -i 's|ExecStart=/opt/sneakerstore/infra/zhost/backup.sh|ExecStart=/bin/bash /input/zhost/backup.sh|' "$lab/units/sneakerstore-backup.service"
  printf '[Service]\nType=oneshot\nExecStart=/bin/true\n' > "$lab/units/docker.service"
  printf '[Slice]\n' > "$lab/units/sneakerstore.slice"
  SYSTEMD_UNIT_PATH="$lab/units:" systemd-analyze verify "$lab/units/sneakerstore-backup.service" "$lab/units/sneakerstore-backup.timer"
} > "$evidence/linux-and-units.log" 2>&1
pass 'Linux tools and systemd unit/calendar static verification'

test_case=gpg
gpg --homedir "$lab/keys" --batch --pinentry-mode loopback --passphrase '' \
  --quick-generate-key 'T16 Phase 04 fixture only' rsa2048 encr 1d >/dev/null 2>&1
gpg --homedir "$lab/keys" --batch --armor --export > "$SS_BACKUP_GPG_RECIPIENT_FILE"
export SS_BACKUP_RECIPIENT_FINGERPRINT
SS_BACKUP_RECIPIENT_FINGERPRINT="$(gpg --homedir "$lab/keys" --with-colons --list-keys 2>/dev/null | awk -F: '$1=="fpr"{print $10;exit}')"

test_case=consistent_backup
pg_dump() {
  if [[ "${T16_DELAY_FIXTURE_DUMP:-0}" == 1 ]]; then
    touch /tmp/phase04/snapshot-online
    for _ in {1..150}; do
      [[ ! -f /tmp/phase04/continue-dump ]] || break
      sleep 0.1
    done
    [[ -f /tmp/phase04/continue-dump ]] || return 48
  fi
  /usr/lib/postgresql/17/bin/pg_dump "$@"
}
export -f pg_dump
T16_DELAY_FIXTURE_DUMP=1 "${backup[@]}" >"$lab/first.path" 2>"$evidence/backup-first.log" &
pending=$!
for _ in {1..100}; do [[ -f "$lab/snapshot-online" ]] && break; kill -0 "$pending"; sleep 0.1; done
[[ -f "$lab/snapshot-online" ]]
# The commit occurs after the capture transaction exported its snapshot.
sql -c "UPDATE product_variants SET stock=6 WHERE id='live-40'"
cp /input/images/active.jpg "$lab/uploads/post-snapshot.jpg"
touch "$lab/continue-dump"
wait "$pending"
first="$(cat "$lab/first.path")"
first_id="${first##*/}"
digest="$(backup_hash "$first/manifest.tsv")"
[[ "$(backup_field "$first/manifest.tsv" stock_units)" == 14 && "$(sql -c 'select sum(stock) from product_variants')" == 11 ]]
[[ "$(backup_field "$first/manifest.tsv" upload_unreferenced)" == 1 ]]
[[ "$(backup_field "$first/manifest.tsv" upload_unique_references)" == 7 ]]
[[ -s "$first/postgres.dump.gpg" && -s "$first/uploads.tar.gz.gpg" && ! -e "$first/postgres.dump" ]]
[[ "$(find "$first" -mindepth 1 -maxdepth 1 | wc -l)" == 4 ]]
cp "$first/manifest.tsv" "$evidence/sample-manifest.tsv"
cp "$first/SHA256SUMS" "$evidence/sample-SHA256SUMS.txt"
(cd "$first" && sha256sum --strict -c SHA256SUMS) > "$evidence/checksums.log"
"${verify[@]}" "$lab/offsite/$first_id" "$digest" >> "$evidence/checksums.log" 2>&1
"${status[@]}" > "$evidence/status-first.log" 2>&1
pass 'A–E and J: complete encrypted set, atomic publish, anchored SHA-256, consistent snapshot, simulated offsite'

test_case=restore
PGHOST="$lab/pg-target-sock" "${verify[@]}" --fixture-restore "$lab/offsite/$first_id" "$digest" "$lab/restored" > "$evidence/restore-verify.log" 2>&1
(cd "$lab/restored" && sha256sum --strict -c "$evidence/fixture-uploads.sha256") > "$evidence/restored-upload-hashes.log"
grep -Fxq $'stock_units\t14' "$evidence/restore-verify.log"
grep -Fxq $'order_fingerprints\t2' "$evidence/restore-verify.log"
grep -Fxq $'catalog_min_price\t220000' "$evidence/restore-verify.log"
pass 'M–O: isolated PostgreSQL restore, migration/view/count checks and seven exact image hashes'

test_case=reject_corruption
mkdir -m 0700 "$lab/wrong-keys"
gpg --homedir "$lab/wrong-keys" --batch --pinentry-mode loopback --passphrase '' \
  --quick-generate-key 'T16 unrelated fixture only' rsa2048 encr 1d >/dev/null 2>&1
# An isolated, still empty verify DB is required before trying the unrelated key.
PGHOST="$lab/pg-target-sock" psql -X -q -d postgres -v ON_ERROR_STOP=1 -c "ALTER DATABASE $verify_db RENAME TO sneakerstore_phase04_verified"
PGHOST="$lab/pg-target-sock" createdb "$verify_db"
expect_failure wrong-key env PGHOST="$lab/pg-target-sock" SS_BACKUP_VERIFY_GPG_HOME="$lab/wrong-keys" "${verify[@]}" --fixture-restore "$first" "$digest" "$lab/wrong-out"
grep -q 'dump decryption failed' "$evidence/wrong-key.log"
expect_failure missing-recipient env SS_BACKUP_GPG_RECIPIENT_FILE="$lab/no-recipient" "${backup[@]}"
expect_failure wrong-recipient-pin env SS_BACKUP_RECIPIENT_FINGERPRINT=0000000000000000000000000000000000000000 "${backup[@]}"
expect_failure wrong-manifest-anchor "${verify[@]}" "$first" "$(printf '0%.0s' {1..64})"
expect_failure missing-offsite-pin env SS_BACKUP_RECIPIENT_FINGERPRINT='' "${backup[@]}"
expect_failure missing-parent-lock "${backup[@]}" --no-lock
(
  exec 9>"$SS_LOCK_DIR/sneakerstore-ops.lock"
  flock -n 9
  expect_failure inherited-lock-check env SS_BACKUP_GPG_RECIPIENT_FILE="$lab/no-recipient" "${backup[@]}" --no-lock
  grep -q 'backup recipient missing' "$evidence/inherited-lock-check.log"
)
mkdir "$lab/damaged"
cp "$first"/* "$lab/damaged/"
rm "$lab/damaged/manifest.tsv"
expect_failure missing-manifest "${verify[@]}" "$lab/damaged" "$digest"
cp "$first/manifest.tsv" "$lab/damaged/"
rm "$lab/damaged/uploads.tar.gz.gpg"
expect_failure missing-archive "${verify[@]}" "$lab/damaged" "$digest"
cp "$first/uploads.tar.gz.gpg" "$lab/damaged/"
printf 'damaged fixture bytes' >> "$lab/damaged/postgres.dump.gpg"
expect_failure bad-checksum "${verify[@]}" "$lab/damaged" "$digest"
mkdir "$lab/bad-media"
ln -s missing.jpg "$lab/bad-media/link.jpg"
tar -czf "$lab/link.tar.gz" -C "$lab/bad-media" .
if backup_list_uploads "$lab/link.tar.gz" "$lab/link-list"; then echo 'unsafe archive accepted'; exit 1; fi
mv "$lab/uploads/archived.jpg" "$lab/archived.jpg"
expect_failure missing-source-media "${backup[@]}"
mv "$lab/archived.jpg" "$lab/uploads/archived.jpg"
pass 'F–G: invalid key, recipient, missing manifest/uploads, changed bytes and unsupported archive entries rejected'

test_case=interrupted
rm "$lab/snapshot-online" "$lab/continue-dump"
T16_DELAY_FIXTURE_DUMP=1 setsid bash -c 'echo "$$" > /tmp/phase04/interruption.pid; exec bash /input/zhost/backup.sh' \
  >"$lab/interrupted.path" 2>"$evidence/interrupted.log" &
interrupted=$!
for _ in {1..100}; do [[ -f "$lab/snapshot-online" ]] && break; kill -0 "$interrupted"; sleep 0.1; done
[[ -f "$lab/snapshot-online" ]]
kill -TERM -- "-$(cat "$lab/interruption.pid")"
if wait "$interrupted"; then echo 'interrupted backup reported success'; exit 1; fi
[[ -z "$(find "$SS_BACKUP_DIR" -maxdepth 1 -name '.partial-*' -print)" ]]
"${verify[@]}" "$first" "$digest" >/dev/null 2>&1
pass 'H: SIGTERM during dump leaves no partial published set and keeps prior set'

test_case=offsite_and_retention
expect_failure disk-guard env SS_BACKUP_MIN_FREE_MIB=9999999 "${backup[@]}"
expect_failure transfer-failed env SS_BACKUP_OFFSITE_DIR="$lab/missing-mount" "${backup[@]}"
retry_id="$(backup_field "$SS_BACKUP_DIR/last-run.tsv" id)"
[[ "$retry_id" =~ $SET_ID_RE ]]
"${verify[@]}" "$SS_BACKUP_DIR/$retry_id" > "$evidence/retained-after-transfer-failure.log" 2>&1
"${backup[@]}" --transfer "$retry_id" > "$evidence/transfer-retry.log" 2>&1
"${backup[@]}" --transfer "$retry_id" >> "$evidence/transfer-retry.log" 2>&1
plain="$(SS_BACKUP_OFFSITE_DIR='' SS_BACKUP_ALLOW_PLAINTEXT=1 SS_BACKUP_GPG_RECIPIENT_FILE="$lab/no-recipient" "${backup[@]}" 2>"$evidence/local-plaintext.log")"
expect_failure plaintext-transfer "${backup[@]}" --transfer "${plain##*/}"
# A locally mislabeled file with coherent integrity metadata is still not an encrypted artifact.
bad_id=20000101T000000000000000Z-plain0
mislabel="$SS_BACKUP_DIR/$bad_id"
mkdir "$mislabel"
cp "$plain/postgres.dump" "$mislabel/postgres.dump.gpg"
cp "$plain/uploads.tar.gz" "$mislabel/uploads.tar.gz.gpg"
sed -e "/^id[[:space:]]/s/[^[:space:]]*$/${bad_id}/" \
    -e '/^encrypted[[:space:]]/s/no$/yes/' \
    -e "/^recipient_fingerprint[[:space:]]/s/none$/${SS_BACKUP_RECIPIENT_FINGERPRINT}/" \
    "$plain/manifest.tsv" > "$mislabel/manifest.tsv"
(cd "$mislabel" && sha256sum postgres.dump.gpg uploads.tar.gz.gpg manifest.tsv > SHA256SUMS)
expect_failure mislabeled-plaintext "${backup[@]}" --transfer "$bad_id"
[[ ! -e "$lab/offsite/$bad_id" ]]
rm -rf -- "$mislabel"
third="$( "${backup[@]}" 2>"$evidence/backup-final.log")"
[[ -d "$third" && ! -e "$first" && -d "$lab/offsite/$first_id" ]]
mapfile -t sets < <(backup_complete_ids)
[[ "${#sets[@]}" == 2 ]]
"${status[@]}" > "$evidence/status-final.log" 2>&1
pass 'I–K: retention by complete set, transfer failure/retry, idempotent retry, offsite preserved and plaintext rejected'

test_case=monitoring
bad="$SS_BACKUP_DIR/20000101T000000000000000Z-miss00"
mkdir "$bad"
expect_failure status-incomplete "${status[@]}"
rmdir "$bad"
mkdir "$bad"
cp "$third"/* "$bad/"
sed -i "/^id[[:space:]]/s/[^[:space:]]*$/${bad##*/}/" "$bad/manifest.tsv"
expect_failure status-checksum "${status[@]}"
rm -rf -- "$bad"
expect_failure status-storage env SS_BACKUP_OFFSITE_DIR="$lab/missing-mount" "${status[@]}"
# synthetic fixture manifest for a stale-but-integrity-valid set
mkdir "$lab/stale"
old="$lab/stale/20000101T000000000000000Z-slow00"
mkdir "$old"
cp "$third"/* "$old/"
sed -i -e "/^id[[:space:]]/s/[^[:space:]]*$/${old##*/}/" \
  -e '/^finished_utc[[:space:]]/s/[^[:space:]]*$/2000-01-01T00:00:00Z/' "$old/manifest.tsv"
(cd "$old" && sha256sum postgres.dump.gpg uploads.tar.gz.gpg manifest.tsv > SHA256SUMS)
expect_failure status-stale env SS_BACKUP_DIR="$lab/stale" SS_BACKUP_OFFSITE_DIR='' "${status[@]}"
for event in interrupted insufficient_space transfer_failed incomplete_set checksum_or_structure_invalid offsite_unavailable stale_backup; do
  grep -Fxq "event=$event" "$evidence/mock-alerts.log"
done
pass 'L: journal-friendly status, low space, incomplete/corrupt set, offsite outage and stale backup mock alerts'
printf 'BACKUP_RUNTIME PASS; 4 completed capture sets including one plaintext local-only and one retained after transfer failure\n'
