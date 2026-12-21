#!/usr/bin/env bash
# Read-only inventory and freshness check. Safe to run alongside the scheduled backup.
set -Eeuo pipefail
SS_SCRIPT=backup-status
HERE="$(dirname "$(readlink -f "$0")")"
. "$HERE/lib.sh"
. "$HERE/backup-set-lib.sh"
umask 077
max_age="${SS_BACKUP_MAX_AGE_HOURS:-26}"
[[ "$max_age" =~ ^[1-9][0-9]{0,4}$ ]] || ss_die 'invalid max backup age'
failure=0
for set in "$SS_BACKUP_DIR"/*; do
  id="${set##*/}"
  [[ "$id" =~ $SET_ID_RE ]] || continue
  if [[ ! -d "$set" || -L "$set" || "$(backup_field "$set/manifest.tsv" id 2>/dev/null || true)" != "$id" ||
        ! -f "$set/SHA256SUMS" ]]; then
    backup_alert incomplete_set "$id"
    failure=1
  elif ! backup_validate_set "$set" >/dev/null 2>&1; then
    backup_alert checksum_or_structure_invalid "$id"
    failure=1
  fi
done
mapfile -t sets < <(backup_complete_ids)
if (( ${#sets[@]} == 0 )); then
  backup_alert no_verified_backup
  exit 1
fi
latest="${sets[0]}"
manifest="$SS_BACKUP_DIR/$latest/manifest.tsv"
backup_validate_set "$SS_BACKUP_DIR/$latest" >&2 || ss_die 'latest set changed during status check'
stamp="$(backup_field "$manifest" finished_utc)"
epoch="$(date -u -d "$stamp" +%s)" || ss_die 'invalid completion time'
age=$(( $(date -u +%s) - epoch ))
printf 'latest=%s age_seconds=%s retained=%s encrypted=%s checksum=verified stored_bytes=%s\n' \
  "$latest" "$age" "${#sets[@]}" "$(backup_field "$manifest" encrypted)" \
  "$(( $(stat -c %s "$SS_BACKUP_DIR/$latest/$BACKUP_DUMP") + $(stat -c %s "$SS_BACKUP_DIR/$latest/$BACKUP_UPLOADS") ))"
for state in last-run.tsv last-success.tsv last-transfer.tsv; do
  [[ -f "$SS_BACKUP_DIR/$state" && ! -L "$SS_BACKUP_DIR/$state" ]] || continue
  printf '%s ' "$state"
  awk -F '\t' '$1 ~ /^(status|event|id|offsite|time_utc|duration_ms|retained_sets)$/ && $2 ~ /^[[:alnum:]T:Z._-]+$/ {printf "%s=%s ", $1, $2} END {print ""}' "$SS_BACKUP_DIR/$state"
done
if (( age < 0 || age > max_age * 3600 )); then
  backup_alert stale_backup "$latest"
  failure=1
fi
if [[ -n "${SS_BACKUP_OFFSITE_DIR:-}" ]]; then
  if backup_validate_set "$SS_BACKUP_OFFSITE_DIR/$latest" "$(backup_hash "$manifest")" >/dev/null 2>&1; then
    printf 'offsite=confirmed\n'
  else
    backup_alert offsite_unavailable "$latest"
    failure=1
  fi
fi
exit "$failure"
