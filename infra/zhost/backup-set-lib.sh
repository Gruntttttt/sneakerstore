#!/usr/bin/env bash
# Shared validation for v2 backup sets. Never source metadata from a backup.
SET_ID_RE='^[0-9]{8}T[0-9]{15}Z-[A-Za-z0-9]{6}$'
UPLOAD_RE='^[[:alnum:]_][[:alnum:]_.-]*$'
SHA_RE='^[0-9a-f]{64}$'

backup_ms() { date -u +%s%3N; }
backup_hash() { sha256sum -- "$1" | cut -d' ' -f1; }
backup_elapsed() { echo "$(( $(backup_ms) - $1 ))"; }
backup_field() { awk -F '\t' -v key="$2" '$1==key {print $2}' "$1"; }
backup_put() { printf '%s\t%s\n' "$1" "$2"; }

# Validate structure before asking sha256sum to open a filename.
backup_validate_set() {
  local set="$1" expected="${2:-}" id encryption name value migration_count
  [[ -d "$set" && ! -L "$set" && -f "$set/manifest.tsv" && ! -L "$set/manifest.tsv" &&
     -f "$set/SHA256SUMS" && ! -L "$set/SHA256SUMS" ]] || return 1
  local manifest="$set/manifest.tsv"
  id="$(backup_field "$manifest" id)" || return 1
  [[ "$id" =~ $SET_ID_RE && "$(backup_field "$manifest" format)" == 2 &&
     "$(backup_field "$manifest" status)" == complete ]] || return 1
  [[ -z "$expected" || "$(backup_hash "$manifest")" == "$expected" ]] || return 1
  awk -F '\t' '
    NF!=2 || $1 !~ /^[a-z_]+$/ || $2=="" {exit 1}
    $1!="migration" && ++seen[$1]>1 {exit 1}
    $1=="migration" && (length($2)<16 || $2 !~ /^[0-9]+_[A-Za-z0-9_]+$/ || ++migration[$2]>1) {exit 1}
  ' "$manifest" || return 1
  encryption="$(backup_field "$manifest" encrypted)"
  case "$encryption" in
    yes) BACKUP_DUMP=postgres.dump.gpg BACKUP_UPLOADS=uploads.tar.gz.gpg ;;
    no) BACKUP_DUMP=postgres.dump BACKUP_UPLOADS=uploads.tar.gz ;;
    *) return 1 ;;
  esac
  [[ "$(backup_field "$manifest" started_utc)" =~ ^[0-9T:Z.-]+$ &&
     "$(backup_field "$manifest" finished_utc)" =~ ^[0-9T:Z.-]+$ &&
     "$(backup_field "$manifest" upload_count)" =~ ^[0-9]+$ &&
     "$(backup_field "$manifest" postgres_version_num)" =~ ^[0-9]+$ &&
     "$(backup_field "$manifest" source_revision)" =~ ^([0-9a-f]{40}|unavailable)$ ]] || return 1
  [[ "$(backup_field "$manifest" consistency)" == snapshot_and_immutable_uploads ]] || return 1
  for name in migrations order_items products orders upload_missing dump_bytes upload_archive_bytes stored_dump_bytes stored_upload_bytes; do
    value="$(backup_field "$manifest" "$name")"
    [[ "$value" =~ ^(0|[1-9][0-9]*)$ ]] || return 1
  done
  migration_count="$(awk -F '\t' '$1=="migration"{n++} END{print n+0}' "$manifest")"
  [[ "$migration_count" == "$(backup_field "$manifest" migrations)" && "$(backup_field "$manifest" upload_missing)" == 0 ]] || return 1
  if [[ "$encryption" == yes ]]; then
    [[ "$(backup_field "$manifest" recipient_fingerprint)" =~ ^[0-9A-F]{40,64}$ ]] || return 1
  fi
  for name in "$BACKUP_DUMP" "$BACKUP_UPLOADS"; do
    [[ -f "$set/$name" && ! -L "$set/$name" && -s "$set/$name" ]] || return 1
  done
  [[ "$(stat -c %s "$set/$BACKUP_DUMP")" == "$(backup_field "$manifest" stored_dump_bytes)" &&
     "$(stat -c %s "$set/$BACKUP_UPLOADS")" == "$(backup_field "$manifest" stored_upload_bytes)" ]] || return 1
  if [[ "${3:-}" != staging ]]; then
    (shopt -s nullglob dotglob; entries=("$set"/*); [[ ${#entries[@]} == 4 ]]) || return 1
  fi
  awk -v db="$BACKUP_DUMP" -v media="$BACKUP_UPLOADS" '
    length($1) != 64 || $1 ~ /[^0-9a-f]/ || NF != 2 {exit 1}
    {if ($2 != db && $2 != media && $2 != "manifest.tsv") exit 1; if (++files[$2] != 1) exit 1}
    END {if (NR != 3) exit 1}
  ' "$set/SHA256SUMS" || return 1
  (cd "$set" && sha256sum --strict --quiet -c SHA256SUMS) || return 1
}

# Uploads written by the app are flat regular files. Validate paths, types and uniqueness
# before extracting an archive. Pipe to a file first to preserve tar's own exit status.
backup_list_uploads() {
  local archive="$1" list="$2" entry
  LC_ALL=C tar --quoting-style=escape -tzf "$archive" > "$list.raw" || return 1
  LC_ALL=C tar --quoting-style=escape -tvzf "$archive" | awk '
    substr($0,1,1) == "-" {next}
    substr($0,1,1) == "d" && $NF == "./" {next}
    {exit 1}
  ' || return 1
  : > "$list"
  while IFS= read -r entry; do
    [[ "$entry" == './' ]] && continue
    entry="${entry#./}"
    [[ "$entry" =~ $UPLOAD_RE ]] || return 1
    printf '%s\n' "$entry" >> "$list"
  done < "$list.raw"
  LC_ALL=C sort -o "$list" "$list"
  [[ -z "$(uniq -d "$list")" ]] || return 1
  rm -f -- "$list.raw"
}

backup_complete_ids() {
  local path name
  for path in "$SS_BACKUP_DIR"/*; do
    name="${path##*/}"
    if [[ "$name" =~ $SET_ID_RE && -d "$path" && ! -L "$path" &&
          "$(backup_field "$path/manifest.tsv" id 2>/dev/null)" == "$name" ]] &&
       backup_validate_set "$path" >/dev/null 2>&1; then
      printf '%s\n' "$name"
    fi
  done | LC_ALL=C sort -r
}

backup_record() {
  local file="$1" status="$2" event="$3" id="$4" transfer="$5" start="$6" count="${7:-0}"
  local staged
  staged="$(mktemp "$SS_BACKUP_DIR/.state.XXXXXX")" || return 1
  {
    backup_put status "$status"
    backup_put event "$event"
    backup_put id "$id"
    backup_put offsite "$transfer"
    backup_put time_utc "$(date -u +%FT%TZ)"
    backup_put duration_ms "$(backup_elapsed "$start")"
    backup_put retained_sets "$count"
  } > "$staged" && mv -fT -- "$staged" "$SS_BACKUP_DIR/$file" || {
    rm -f -- "$staged"
    return 1
  }
}

backup_alert() {
  local event="$1" id="${2:-none}"
  ss_log "ALERT event=$event id=$id"
  if [[ -n "${SS_BACKUP_ALERT_HOOK:-}" ]]; then
    if [[ "$SS_BACKUP_ALERT_HOOK" = /* && -f "$SS_BACKUP_ALERT_HOOK" && -x "$SS_BACKUP_ALERT_HOOK" ]]; then
      printf 'event=%s\nid=%s\n' "$event" "$id" | timeout 15 "$SS_BACKUP_ALERT_HOOK" >/dev/null 2>&1 ||
        ss_log 'ALERT handler failed'
    else
      ss_log 'ALERT handler is unavailable'
    fi
  fi
}

# A completed transfer is independently verified at the destination.
backup_transfer() (
  set -Eeuo pipefail
  local set="$1" target="$2" id digest stage='' envelope_home='' root packet_info artifact
  backup_validate_set "$set" >&2 || return 1
  [[ "$(backup_field "$set/manifest.tsv" encrypted)" == yes && -d "$target" && ! -L "$target" ]] || return 1
  id="$(backup_field "$set/manifest.tsv" id)"
  target="$(realpath -e -- "$target")" || return 1
  root="$(realpath -e -- "$SS_BACKUP_DIR")" || return 1
  [[ "$target" != "$root" && "$target/" != "$root/"* && "$root/" != "$target/"* ]] || return 1
  if [[ "${SS_BACKUP_SIMULATED_OFFSITE:-0}" == 1 ]]; then
    [[ "${SS_BACKUP_FIXTURE:-0}" == 1 ]] || return 1
  else
    [[ "$(stat -c %d -- "$target")" != "$(stat -c %d -- "$root")" ]] || return 1
  fi
  digest="$(backup_hash "$set/manifest.tsv")" || return 1
  trap '[[ -z "$stage" ]] || rm -rf -- "$stage"; [[ -z "$envelope_home" ]] || rm -rf -- "$envelope_home"' EXIT
  envelope_home="$(mktemp -d "$root/.gpg-check.XXXXXX")" || return 1
  mkdir -m 0700 "$envelope_home/home" || return 1
  # The operator key is not available here. GPG only reads the encrypted packet envelope.
  for artifact in "$BACKUP_DUMP" "$BACKUP_UPLOADS"; do
    packet_info="$(gpg --no-options --homedir "$envelope_home/home" --batch --list-only --list-packets "$set/$artifact" 2>/dev/null)" || return 1
    grep -q '^:pubkey enc packet:' <<< "$packet_info" &&
      grep -q '^:encrypted data packet:' <<< "$packet_info" &&
      ! grep -q '^:literal data packet:' <<< "$packet_info" || return 1
  done
  if [[ -e "$target/$id" || -L "$target/$id" ]]; then
    backup_validate_set "$target/$id" "$digest" >&2
    return
  fi
  stage="$(mktemp -d "$target/.incoming-$id-XXXXXX")" || return 1
  cp -- "$set/$BACKUP_DUMP" "$set/$BACKUP_UPLOADS" "$set/manifest.tsv" "$set/SHA256SUMS" "$stage" || return 1
  backup_validate_set "$stage" "$digest" >&2 || return 1
  sync -f "$stage" || return 1
  # A concurrent valid retry can win. mv -T never moves inside an existing set.
  mv -nT -- "$stage" "$target/$id" || return 1
  sync -f "$target" || return 1
  backup_validate_set "$target/$id" "$digest" >&2
)
