#!/usr/bin/env bash
# Resource guard for the SHARED VPS: when the host runs short of memory, stop ONLY the shop so the labs
# keep theirs. Run every 20 s by sneakerstore-guard.timer, outside the shop slice and without the
# operations lock (it must also act while a deploy or backup holds the lock).
# Trips when the same condition holds on two readings 5 s apart:
#   1. MemAvailable < SS_RAM_FLOOR (367 MiB): the stop floor of the P5 budget, or
#   2. memory PSI "full avg10" >= SS_PSI_FULL (10 %) while MemAvailable < 2 x SS_RAM_FLOOR: the host is
#      thrashing (swap-in storms of the labs) and memory is short, not just one lab at its own cap.
# Then: stop a running deploy worker and backup job of the shop, stop the shop's containers (connector,
# gateway, frontend, backend, then PostgreSQL, clean shutdown), and leave a latch file. deploy.sh and
# preflight.sh refuse to start the shop again until an operator has looked and removed the latch.
# Never touches anything outside Compose project "sneakerstore": no lab, no other container, no cache.
set -Eeuo pipefail
SS_SCRIPT=guard
. "$(dirname "$(readlink -f "$0")")/lib.sh"

[[ -e "$SS_GUARD_LATCH" ]] && exit 0                       # already stopped, waiting for an operator
running() { docker ps -q --filter "label=com.docker.compose.project=${SS_PROJECT}"; }
[[ -n "$(running)" ]] || exit 0                            # nothing of the shop runs: nothing to free

short() { # -> 0 and REASON when memory is short now
  ss_mem
  if (( MEM_AVAIL < SS_RAM_FLOOR )); then
    REASON="MemAvailable ${MEM_AVAIL} MiB < ${SS_RAM_FLOOR}"
  elif (( PSI_FULL10 >= SS_PSI_FULL && MEM_AVAIL < 2 * SS_RAM_FLOOR )); then
    REASON="memory PSI full avg10 ${PSI_FULL10}% >= ${SS_PSI_FULL}% with MemAvailable ${MEM_AVAIL} MiB < $((2 * SS_RAM_FLOOR))"
  else
    return 1
  fi
}
short || exit 0
first="$REASON"
sleep 5
short || { ss_log "transient: ${first}; recovered within 5 s, shop left running"; exit 0; }

mkdir -p "$(dirname "$SS_GUARD_LATCH")"
printf '%s guard stopped the shop: %s (first reading: %s; shop anon %s MiB, swap used %s MiB)\n' \
  "$(date -u +%FT%TZ)" "$REASON" "$first" "$SLICE_ANON" "$(free -m | awk '/^Swap/ {print $3}')" > "$SS_GUARD_LATCH"
ss_log "STOPPING THE SHOP: ${REASON} (labs keep priority). Latch: ${SS_GUARD_LATCH}"
# A deploy or rollback would otherwise start containers again (its own rollback path), a backup would
# keep PostgreSQL busy. Stopping them is safe: deploy switches only after migrate succeeded, and a
# stopped run ends with a status code (not "interrupted").
for u in $(systemctl list-units --plain --no-legend --state=active 'sneakerstore-deploy-*' 'sneakerstore-backup.service' 2>/dev/null | awk '{print $1}'); do
  ss_log "stopping ${u}"
  systemctl stop "$u" || ss_log "could not stop ${u}"
done
# Traffic first, database last. docker stop = manual stop: restart policies do not bring them back.
ids() { docker ps -q --filter "label=com.docker.compose.project=${SS_PROJECT}" --filter "label=com.docker.compose.service=$1"; }
for svc in cloudflared gateway frontend backend migrate postgres; do
  for c in $(ids "$svc"); do docker stop -t 20 "$c" >/dev/null || ss_log "could not stop ${svc} (${c})"; done
done
left="$(running)"
ss_mem
ss_log "shop stopped: containers still running=[${left//$'\n'/ }] MemAvailable now ${MEM_AVAIL} MiB"
[[ -z "$left" ]]
