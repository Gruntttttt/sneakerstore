#!/bin/sh
# Loads secrets from files (Docker/Compose secrets) so they never appear in
# `docker inspect`, `docker compose config` or the host process list.
# For each VAR below: if VAR_FILE is set, VAR is exported from that file.
# DATABASE_URL and AUTH_SECRET must not be empty; SMTP_PASS may be empty (SMTP optional).
set -eu

load_secret() {
  var="$1"
  required="$2"
  eval "file=\${${var}_FILE:-}"
  [ -n "${file}" ] || return 0
  if [ ! -r "${file}" ]; then
    echo "sneakerstore-entrypoint: cannot read ${var}_FILE" >&2
    exit 64
  fi
  value="$(cat "${file}")"
  if [ -z "${value}" ] && [ "${required}" = "required" ]; then
    echo "sneakerstore-entrypoint: ${var}_FILE is empty" >&2
    exit 64
  fi
  export "${var}=${value}"
  unset "${var}_FILE"
}

load_secret DATABASE_URL required
load_secret AUTH_SECRET required
load_secret SMTP_PASS optional
unset file value var required

exec "$@"
