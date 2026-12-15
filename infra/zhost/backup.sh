#!/usr/bin/env bash
# SneakerStore backup: PostgreSQL (pg_dump custom format) + uploaded images, written atomically.
#   sudo /opt/sneakerstore/infra/zhost/backup.sh            # normally run by sneakerstore-backup.timer
# Output in ${SS_BACKUP_DIR}: <stamp>-db.dump, <stamp>-uploads.tgz, <stamp>.sha256 (all 0600).
# If ${SS_BACKUP_GPG_RECIPIENT_FILE} exists (a PUBLIC key exported from the operator's PC), files are
# encrypted with gpg (--recipient-file) and the private key never lives on the VPS.
# Retention: keep the newest ${SS_BACKUP_KEEP:-7} sets. Never deletes anything outside SS_BACKUP_DIR.
set -Eeuo pipefail
SS_SCRIPT=backup
. "$(dirname "$(readlink -f "$0")")/lib.sh"

KEEP="${SS_BACKUP_KEEP:-7}"
RECIPIENT="${SS_BACKUP_GPG_RECIPIENT_FILE:-${SS_APP_DIR}/secrets/backup-recipient.asc}"
[[ "${1:-}" == "--no-lock" ]] || ss_lock 900
umask 077
mkdir -p "${SS_BACKUP_DIR}"
chmod 0700 "${SS_BACKUP_DIR}"

pg="$(ss_container postgres)"; [[ -n "${pg}" ]] || ss_die "postgres container of project ${SS_PROJECT} is not running"
gw="$(ss_container gateway)";  [[ -n "${gw}" ]] || ss_die "gateway container (used for tar) is not running"

# Disk guard: need room for the previous set twice plus 300 MiB, so the backup can never fill the disk.
last_kib=$(du -sk "${SS_BACKUP_DIR}" 2>/dev/null | awk '{print $1}')
sets=$(find "${SS_BACKUP_DIR}" -maxdepth 1 -name '*.sha256' | wc -l)
per_set_mib=$(( sets > 0 ? last_kib / 1024 / sets : 50 ))
need=$(( per_set_mib * 2 + 300 ))
free=$(ss_free_mib "${SS_BACKUP_DIR}")
(( free > need )) || ss_die "only ${free} MiB free in ${SS_BACKUP_DIR}, need ${need} MiB"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
tmp="$(mktemp -d "${SS_BACKUP_DIR}/.tmp-${stamp}-XXXX")"
# Stop a gpg-agent that encryption may have started for the throwaway home, then drop everything.
trap '[[ -d "${tmp}/.gnupg" ]] && timeout 10 gpgconf --homedir "${tmp}/.gnupg" --kill gpg-agent >/dev/null 2>&1; rm -rf "${tmp}"' EXIT

encrypt() { # $1 = file ; replaces it with file.gpg when a recipient key is configured
  if [[ -s "${RECIPIENT}" ]]; then
    # Throwaway gpg home inside this backup's private temp dir: sneakerstore-backup.service runs with
    # ProtectHome=yes (no /root/.gnupg) and gpg exits 2 when it cannot use its home. Dot dir, so the
    # globs below never move or checksum it; removed with ${tmp}.
    local gh="${tmp}/.gnupg"
    [[ -d "${gh}" ]] || mkdir "${gh}"                     # 0700: umask 077 is set above
    gpg --homedir "${gh}" --batch --yes --quiet --no-random-seed-file --trust-model always \
      --recipient-file "${RECIPIENT}" -o "$1.gpg" --encrypt "$1"
    rm -f "$1"
  fi
}

ss_log "dumping database (pg_dump -Fc, consistent snapshot) ..."
# Runs inside the postgres container as OS user postgres (peer auth); nothing crosses the network.
docker exec -u postgres "${pg}" pg_dump -Fc -Z 6 --no-password -d sneakerstore > "${tmp}/${stamp}-db.dump"
docker exec -i -u postgres "${pg}" pg_restore -l < "${tmp}/${stamp}-db.dump" > "${tmp}/toc.txt" \
  || ss_die "dump is not readable by pg_restore"
tables=$(grep -c ' TABLE DATA ' "${tmp}/toc.txt" || true)
(( tables > 0 )) || ss_die "dump contains no table data"

ss_log "archiving uploads volume ..."
# Inside the shop slice like every other shop container (without --cgroup-parent Docker would put this
# helper in system.slice, outside the shop budget), with its own small cap.
docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  --cgroup-parent "${SS_CGROUP_PARENT}" --memory 64m --memory-swap 64m \
  --volumes-from "${gw}:ro" --entrypoint tar "$(docker inspect -f '{{.Config.Image}}' "${gw}")" \
  -C /srv/uploads -czf - . > "${tmp}/${stamp}-uploads.tgz"

encrypt "${tmp}/${stamp}-db.dump"
encrypt "${tmp}/${stamp}-uploads.tgz"
( cd "${tmp}" && sha256sum -- "${stamp}"-* > "${stamp}.sha256" )
rm -f "${tmp}/toc.txt"
chmod 0600 "${tmp}"/*
mv "${tmp}"/* "${SS_BACKUP_DIR}/"        # same filesystem: atomic renames, never a half-written set

# Retention: newest $KEEP sets (identified by their .sha256 manifest).
mapfile -t old < <(ls -1t "${SS_BACKUP_DIR}"/*.sha256 2>/dev/null | tail -n +$((KEEP + 1)))
for m in "${old[@]}"; do
  s="$(basename "${m}" .sha256)"
  rm -f -- "${SS_BACKUP_DIR}/${s}"-db.dump* "${SS_BACKUP_DIR}/${s}"-uploads.tgz* "${m}"
done

size=$(du -ch "${SS_BACKUP_DIR}/${stamp}"-* | tail -n1 | cut -f1)
ss_log "backup ${stamp} ok: ${tables} tables, ${size}, encrypted=$([[ -s ${RECIPIENT} ]] && echo yes || echo no)"
echo "${SS_BACKUP_DIR}/${stamp}"
