#!/usr/bin/env bash
# Self-healing for hangs Docker does not handle: a container whose process is alive but whose health
# check keeps failing stays "unhealthy" forever (restart policies only react to exits).
# Run every 2 minutes by sneakerstore-watchdog.timer. Restarts ONLY this project's unhealthy containers,
# at most 3 restarts per container per hour (then it only logs, so a broken release is not flapped).
set -Eeuo pipefail
SS_SCRIPT=watchdog
. "$(dirname "$(readlink -f "$0")")/lib.sh"
if [[ -d "${SS_DEPLOY_DIR:-/var/lib/sneakerstore/deploy}/maintenance.pending" ]]; then
  exec "$(dirname "$(readlink -f "$0")")/deploy.sh" --recover-pending
fi
ss_lock 0
# The resource guard stopped the shop on purpose: never bring a container back while its latch exists.
[[ ! -e "$SS_GUARD_LATCH" ]] || exit 0
umask 077
state="${SS_WATCHDOG_STATE:-/var/lib/sneakerstore/watchdog}"
mkdir -p "${state}"
now=$(date +%s)
docker ps --filter "label=com.docker.compose.project=${SS_PROJECT}" --filter health=unhealthy \
  --format '{{.Names}}' | while read -r c; do
  [[ -n "${c}" ]] || continue
  # Keep the rolling window small. An absent file is the first incident, not a pipeline failure.
  f="${state}/${c}"
  touch "$f"
  awk -v n="$now" '$1 > n - 3600' "$f" > "$f.tmp"
  mv -f "$f.tmp" "$f"
  recent=$(wc -l < "$f")
  if (( recent >= 3 )); then
    ss_log "${c} unhealthy, ${recent} restarts in the last hour: NOT restarting again (needs an operator)"
    continue
  fi
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$c")" == unhealthy ]] || continue
  ss_log "${c} unhealthy: restarting ($(docker inspect -f '{{range .State.Health.Log}}{{.ExitCode}} {{end}}' "${c}"))"
  docker restart -t 20 "${c}" >/dev/null
  echo "${now}" >> "${f}"
done
