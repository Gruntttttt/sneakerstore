#!/usr/bin/env bash
# Run as root in a disposable Linux fixture. All files written here are temporary.
set -Eeuo pipefail
[[ $(id -u) == 0 ]]
unset SS_BACKUP_ALLOW_PLAINTEXT SS_BACKUP_RECIPIENT_FINGERPRINT SS_BACKUP_GPG_RECIPIENT_FILE
SS_APP_DIR=$(mktemp -d)
trap 'rm -rf -- "$SS_APP_DIR"' EXIT
HERE="$SS_APP_DIR/fixture"
config="$SS_APP_DIR/backup.env"
mkdir -p "$HERE" "$SS_APP_DIR/secrets"
umask 077
ss_die() { printf '%s\n' "$*" >&2; exit 65; }
source <(awk '/^run_ci_backup\(\) \(/{p=1} p{print} p&&/^\)/{exit}' infra/zhost/deploy.sh)
fingerprint=$(printf 'A%.0s' {1..40})
recipient="$SS_APP_DIR/secrets/backup-recipient.asc"
export fingerprint recipient
printf 'fixture public key file\n' > "$recipient"
cat > "$HERE/backup.sh" <<'MOCK'
#!/usr/bin/env bash
set -eu
[[ "$*" == --no-lock ]]
[[ "$SS_BACKUP_RECIPIENT_FINGERPRINT" == "$fingerprint" ]]
[[ "$SS_BACKUP_GPG_RECIPIENT_FILE" == "$recipient" ]]
[[ "$SS_BACKUP_ALLOW_PLAINTEXT" == 0 && "$SS_BACKUP_KEEP" == 4 ]]
echo verified-fixture-backup
MOCK
chmod 0700 "$HERE/backup.sh"
reject() {
  if (run_ci_backup "$config"); then
    echo 'Unexpected acceptance of invalid CI backup configuration' >&2
    exit 1
  fi
}
reject
printf 'SS_BACKUP_KEEP=4\nSS_BACKUP_ALLOW_PLAINTEXT=1\n' > "$config"
reject
printf 'SS_BACKUP_RECIPIENT_FINGERPRINT=%s\n' "$fingerprint" >> "$config"
[[ $(run_ci_backup "$config") == verified-fixture-backup ]]
[[ -z "${SS_BACKUP_RECIPIENT_FINGERPRINT:-}" ]]
printf 'SS_BACKUP_KEEP=2\n' >> "$config"
reject
printf 'SS_BACKUP_KEEP=4\nSS_BACKUP_RECIPIENT_FINGERPRINT=%s\n' "$fingerprint" > "$config"
printf 'SS_BACKUP_FIXTURE=1\n' >> "$config"
reject
printf 'SS_BACKUP_KEEP=4\nSS_BACKUP_RECIPIENT_FINGERPRINT=%s\n' "$fingerprint" > "$config"
chmod 0644 "$config"
reject
echo 'PASS: CI backup requires an approved fingerprint, forces encryption and rejects unsafe configuration'
