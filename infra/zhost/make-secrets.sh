#!/usr/bin/env bash
# Create the shop's secret files ONCE on the VPS (never in Git, never in env files, never in CI).
#   sudo make-secrets.sh                      # creates ${SS_APP_DIR}/secrets/* if missing
#   sudo make-secrets.sh --cloudflared FILE   # installs the tunnel credentials JSON copied from the PC
# Existing files are never overwritten (rotation = deliberate manual step, see guide).
# Ownership follows the container users: postgres uid 70, node uid 1000, cloudflared 65532:101.
set -Eeuo pipefail
SS_SCRIPT=make-secrets
. "$(dirname "$(readlink -f "$0")")/lib.sh"
[[ "$(id -u)" == 0 ]] || ss_die "run with sudo"
dir="${SS_APP_DIR}/secrets"
umask 077
install -d -m 0711 -o root -g root "${dir}"

put() { # name owner value
  local f="${dir}/$1"
  if [[ -e "${f}" ]]; then ss_log "keep existing $1"; return; fi
  printf '%s' "$3" > "${f}.tmp" && chown "$2" "${f}.tmp" && chmod 0400 "${f}.tmp" && mv "${f}.tmp" "${f}"
  ss_log "created $1 (owner $2, 0400)"
}
rand() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }   # hex only: safe inside URLs

if [[ "${1:-}" == --cloudflared ]]; then
  src="${2:?path to <TUNNEL_ID>.json}"
  python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); assert d["TunnelID"] and d["TunnelSecret"]' "${src}" \
    || ss_die "not a cloudflared credentials file"
  put cloudflared_credentials.json 65532:101 "$(cat "${src}")"
  ss_log "now shred the copy: shred -u ${src}"
  exit 0
fi

read_or_new() { [[ -s "${dir}/$1" ]] && cat "${dir}/$1" || rand "$2"; }
pg_super="$(read_or_new pg_superuser_password 24)"
pg_app="$(read_or_new pg_app_password 24)"
pg_owner="$(read_or_new pg_owner_password 24)"

put pg_superuser_password 70:70 "${pg_super}"
put pg_app_password       70:70 "${pg_app}"
put pg_owner_password     70:70 "${pg_owner}"
# Pool sized for the 1 vCPU host: 5 app connections, short pool/connect timeouts (fail fast -> 503).
put database_url_app   1000:1000 "postgresql://ss_app:${pg_app}@postgres:5432/sneakerstore?schema=public&connection_limit=5&pool_timeout=10&connect_timeout=5"
put database_url_owner 1000:1000 "postgresql://ss_owner:${pg_owner}@postgres:5432/sneakerstore?schema=public&connection_limit=2&pool_timeout=20"
put auth_secret        1000:1000 "$(rand 48)"
[[ -e "${dir}/smtp_pass" ]] || put smtp_pass 1000:1000 ""
[[ -e "${dir}/cloudflared_credentials.json" ]] || ss_log "missing cloudflared_credentials.json: run with --cloudflared <file> before enabling the tunnel"
ls -ln "${dir}" | sed 's/^/  /' >&2
