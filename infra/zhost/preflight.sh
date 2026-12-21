#!/usr/bin/env bash
# READ-ONLY checks before installing, deploying, rolling back or while operating the shop on the shared
# Zhost VPS. Changes nothing: no restart, no firewall, no Docker cleanup. Exit 1 if a hard requirement fails.
#   preflight.sh             phase chosen automatically: --install (no shop yet) or --update
#   preflight.sh --install   first deployment on a host without the shop
#   preflight.sh --update    new release while the shop runs (deploy.sh, also after a failed first deploy)
#   preflight.sh --maintenance  existing release, cached bases, enough RAM to resume the full shop
#   preflight.sh --activate  application images already cached; check room for migration
#   preflight.sh --operate   periodic check while the shop runs (24 h observation, before maintenance)
#   preflight.sh --rollback  operator rollback to the kept previous release (deploy.sh --rollback)
#   preflight.sh --start     before starting a stopped shop again (after the resource guard): the
#                            operating budget is a hard requirement here, not a warning
set -Eeuo pipefail
SS_SCRIPT=preflight
. "$(dirname "$(readlink -f "$0")")/lib.sh"
hard=0; soft=0
ok()   { printf '  OK    %s\n' "$*"; }
warn() { printf '  WARN  %s\n' "$*"; soft=$((soft + 1)); }
bad()  { printf '  FAIL  %s\n' "$*"; hard=$((hard + 1)); }

phase="${1:-auto}"
case "$phase" in
  auto|--deploy)
    if [[ -f "$SS_RELEASE_FILE" || -n "$(docker ps -aq --filter "label=com.docker.compose.project=${SS_PROJECT}" 2>/dev/null)" ]]; then
      phase=update; else phase=install; fi ;;
  --install|--update|--maintenance|--activate|--operate|--rollback|--start) phase="${phase#--}" ;;
  *) ss_die "usage: preflight.sh [--install|--update|--maintenance|--activate|--operate|--rollback|--start]" ;;
esac

# ---- Budget (MiB), docs/p5/HOAN_THIEN_HA_TANG_P5_ZHOST.md section 7, constants in lib.sh -------------
# RAM is checked against the host WITHOUT the shop: MemAvailable + anon of the slice (the shop's resident
# anonymous memory, the part it already holds; kernel memory of the shop is not added back = stricter).
# The slice cap follows the configured mode: 560 closed, 624 with the shop's own connector (tunnel).
SLICE=$(ss_slice_budget); LAB=$SS_LAB; HOST_RUN=$SS_HOST_RUN; HOST_PULL=$SS_HOST_PULL
MIGRATE_ROOM=$SS_MIGRATE_ROOM; RAM_FLOOR=$SS_RAM_FLOOR
# Disk: reserve outside images 4,080 (pull temp, PG+WAL, uploads, logs, backups, host/lab margin);
# running set (one release + PG/Nginx/cloudflared) rounded 1,280; one more release rounded 640.
DISK_RESERVE=4080; DISK_RUNNING=1280; DISK_RELEASE=640; DISK_FLOOR=1536

ram_update=$((SLICE + LAB + HOST_PULL))          # 1071 closed / 1135 public: pull while the shop may grow to its cap
ram_operate=$((SLICE + LAB + HOST_RUN))          # 991 / 1055
ram_install=$((ram_update + HOST_RUN))           # 1135 / 1199
case "$phase" in
  # Installing must leave the shop updatable: right after install the shop's own host cost (HOST_RUN:
  # shims, daemon state; S3 staging 2026-12-15: daemons +35..41 MiB quiet, slice kernel memory ~23 MiB not
  # in anon) is gone from MemAvailable, and the update gate
  # below must still hold. Disk: running set + room for the previous release every update keeps + the next.
  install)  ram_need=$ram_install; disk_need=$((DISK_RESERVE + DISK_RUNNING + 2 * DISK_RELEASE)) ;;   # 1135 / 6640
  # Next release + reserve; while no previous release is kept yet, also the slot it will take.
  # Also the gate for enabling the tunnel (COMPOSE_PROFILES=tunnel makes SLICE 624: connector pull + cap).
  update)   ram_need=$ram_update;  disk_need=$((DISK_RESERVE + DISK_RELEASE))
            [[ -f "${SS_APP_DIR}/release.prev.env" ]] || disk_need=$((disk_need + DISK_RELEASE))    # 4720 / 5360
            # A new compose file with another PostgreSQL/Nginx digest: this update downloads like an install
            # while the shop runs. 1192 closed / 1256 public.
            if ss_base_images_missing; then ram_need=$((SLICE + LAB + SS_HOST_PULL_BASE)); base_pull=1; fi ;;
  # Only the application images are pulled while the API and web are paused. Their combined
  # 384 MiB caps are absent during that phase, so the unchanged full restart budget dominates
  # the paused pull budget (SLICE - 384 + LAB + HOST_PULL). Runtime guards still apply.
  maintenance)
            ram_need=$ram_operate; disk_need=$((DISK_RESERVE + DISK_RELEASE))
            [[ -s "$SS_RELEASE_FILE" && -s "${SS_APP_DIR}/release.prev.env" ]] || bad "maintenance requires both retained release manifests"
            if ss_base_images_missing; then bad "maintenance requires cached base images"; fi ;;
  # The 640 MiB release slot has already been used by pulls. Keep the entire disk reserve
  # for PostgreSQL/WAL, logs, uploads, backups and the labs before letting migrations run.
  activate) ram_need=$ram_operate; disk_need=$DISK_RESERVE ;;
  # Starting a stopped shop (no download): the running shop must fit its operating budget.
  start)    ram_need=$ram_operate; disk_need=$DISK_FLOOR ;;
  # Same caps as normal operation, no download: hard stop floors, warning below the operating budget.
  operate|rollback) ram_need=$RAM_FLOOR; disk_need=$DISK_FLOOR ;;
esac

echo "== host (phase: ${phase}, mode: $(ss_public && echo public || echo closed), slice budget ${SLICE} MiB)"
[[ -e "$SS_GUARD_LATCH" ]] && bad "shop stopped by the resource guard: $(head -c 300 "$SS_GUARD_LATCH") (inspect, then remove $SS_GUARD_LATCH)"
. /etc/os-release; [[ "${VERSION_ID}" == 24.04 ]] && ok "Ubuntu ${VERSION_ID}" || warn "OS ${PRETTY_NAME} (tested: 24.04)"
[[ "$(uname -m)" == x86_64 ]] && ok "amd64" || bad "arch $(uname -m), images are linux/amd64"
[[ -f /sys/fs/cgroup/cgroup.controllers ]] && ok "cgroup v2" || bad "cgroup v1: slice limits not supported as designed"
cg="/sys/fs/cgroup/${SS_CGROUP_PARENT}"
ss_mem
anon=$SLICE_ANON avail=$MEM_AVAIL
if [[ -r "$cg/memory.stat" && ( "$phase" == update || "$phase" == maintenance || "$phase" == activate ) ]]; then
  # Room for the migrate job: what the slice cannot give back. Its page cache (logs, Nginx cache, image
  # files) is reclaimed inside the slice before the cap is hit, so memory.current would overstate it.
  used=$(($(cat "$cg/memory.current") / 1048576))
  (( SLICE_HARD <= SLICE - MIGRATE_ROOM )) && ok "slice holds $SLICE_HARD MiB it cannot reclaim (current $used MiB), migration room $MIGRATE_ROOM" \
    || bad "slice holds $SLICE_HARD MiB it cannot reclaim, need $MIGRATE_ROOM MiB of its $SLICE MiB for migration"
fi
case "$phase" in
  install|update|maintenance|activate|start)
    [[ -n "${base_pull:-}" ]] && warn "a base image (PostgreSQL/Nginx) is not on this host: this update downloads it, budget ${ram_need} MiB (maintenance window, or stop the shop first)"
    (( avail + anon >= ram_need )) && ok "MemAvailable $avail MiB + shop anon $anon MiB >= $ram_need" \
      || bad "MemAvailable $avail MiB + shop anon $anon MiB < $ram_need (need $((ram_need - anon)) MiB available now)" ;;
  *)
    (( avail >= ram_need )) || bad "MemAvailable $avail MiB below the stop floor $ram_need: stop the shop (guide 9), do not change it"
    (( avail + anon >= ram_operate )) && ok "MemAvailable $avail MiB + shop anon $anon MiB >= $ram_operate" \
      || warn "MemAvailable $avail MiB + shop anon $anon MiB < operating budget $ram_operate" ;;
esac
swap_used=$(free -m | awk '/Swap/ {print $3}'); ok "swap used $swap_used MiB (labs)"
disk_gate() { # label free
  if (( $2 < disk_need )); then
    bad "$1 free $2 MiB (need $disk_need)"
  elif [[ "$phase" == operate || "$phase" == rollback ]] && (( $2 < DISK_RESERVE + DISK_RELEASE )); then
    warn "$1 free $2 MiB: the next update needs $((DISK_RESERVE + DISK_RELEASE))"
  else
    ok "$1 free $2 MiB (need $disk_need)"
  fi
}
disk_gate / "$(ss_free_mib /)"

echo "== docker"
docker info >/dev/null 2>&1 || { bad "docker not reachable"; exit 1; }
ok "engine $(docker version -f '{{.Server.Version}}'), compose $(docker compose version --short)"
[[ "$(docker info -f '{{.CgroupDriver}}')" == systemd ]] && ok "cgroup driver systemd (cgroup_parent=sneakerstore.slice works)" \
  || bad "cgroup driver $(docker info -f '{{.CgroupDriver}}'): sneakerstore.slice would not apply"
droot="$(docker info -f '{{.DockerRootDir}}')"
disk_gate "Docker root ${droot}" "$(ss_free_mib "${droot}")"
docker info 2>/dev/null | grep -c 'io.containerd.snapshotter' >/dev/null && ok "containerd image store (compressed + unpacked layers both count)" || true
systemctl is-enabled docker >/dev/null 2>&1 && ok "docker.service enabled at boot" || bad "docker.service not enabled"

echo "== shop isolation"
if [[ -r "$cg/cpu.max" && -r "$cg/memory.max" && -r "$cg/memory.swap.max" ]]; then
  read -r quota period < "$cg/cpu.max"
  # The cap must be exactly what the budget assumes for this mode: a larger cap would let the shop take
  # RAM the gates above never counted, a smaller one would starve the connector.
  mmax="$(<"$cg/memory.max")"
  [[ "$quota" =~ ^[0-9]+$ ]] && (( quota * 100 == period * 85 )) && \
    [[ "$mmax" == $((SLICE * 1048576)) && "$(<"$cg/memory.swap.max")" == 0 ]] \
    && ok "slice active: 85% CPU, ${SLICE} MiB RAM, swap 0" \
    || bad "incorrect shop slice limits (memory.max=${mmax}, expected $((SLICE * 1048576)) for $(ss_public && echo public || echo closed) mode; tunnel needs sneakerstore.slice.d/20-public.conf)"
else
  bad "start sneakerstore.slice first"
fi
# Automatic stop of the shop (only the shop) when the host runs short: guard.sh every 20 s.
systemctl is-active --quiet sneakerstore-guard.timer 2>/dev/null \
  && ok "resource guard active (stops only the shop below ${RAM_FLOOR} MiB, or on memory thrashing)" \
  || bad "resource guard not active: systemctl enable --now sneakerstore-guard.timer"
if ss -ltnH 'sport = :8188' | grep -c . >/dev/null; then
  gw="$(ss_container gateway)"
  if [[ -n "$gw" && "$(docker port "$gw" 8080/tcp)" == 127.0.0.1:8188 ]]; then
    ok "8188 used by the shop"
  else
    bad "8188 is taken by something else"
  fi
else ok "8188 free"; fi
for p in 80 443 3000 3001 9090; do ss -ltnH "sport = :${p}" | grep -c . >/dev/null && ok "lab port ${p} in use (left untouched)" || warn "port ${p} not listening (lab down?)"; done
others=$(docker ps --format '{{.Label "com.docker.compose.project"}}' | sort -u | awk -v p="$SS_PROJECT" 'NF && $0!=p' | tr '\n' ' ')
ok "other Compose projects (never touched): ${others:-none}"
for n in $(docker network ls -q); do docker network inspect -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}' "${n}"; done | tr ' ' '\n' | grep -c '^100\.' >/dev/null \
  && warn "a Docker network uses 100.x (may overlap Tailscale CGNAT)" || ok "no Docker subnet in 100.64.0.0/10 (Tailscale)"

echo "== files"
for f in "${SS_ENV_FILE}" "${SS_COMPOSE_FILE}"; do [[ -f "${f}" ]] && ok "${f}" || bad "missing ${f}"; done
[[ -d "${SS_APP_DIR}/secrets" ]] && [[ "$(stat -c %a "${SS_APP_DIR}/secrets")" == 711 ]] && ok "secrets dir 0711" || bad "secrets dir missing or not 0711 (run make-secrets.sh)"
if [[ -f "${SS_ENV_FILE}" ]] && grep -Eiq '^(POSTGRES_PASSWORD|AUTH_SECRET|DATABASE_URL|SMTP_PASS)=' "${SS_ENV_FILE}"; then bad ".env.prod contains secret values: move them to secrets/"; fi

if [[ -f "$SS_ENV_FILE" ]]; then
  grep -Fxq 'SHOP_CGROUP_PARENT=sneakerstore.slice' "$SS_ENV_FILE" || bad "unexpected slice"
  grep -Fxq 'GATEWAY_LOOPBACK_PORT=8188' "$SS_ENV_FILE" || bad "unexpected gateway port"
  [[ "$(stat -c '%u:%a' "$SS_ENV_FILE")" == 0:600 ]] || bad ".env.prod needs root:0600"
fi
for f in pg_superuser_password pg_owner_password pg_app_password database_url_owner database_url_app auth_secret smtp_pass; do
  s="$SS_APP_DIR/secrets/$f"
  owner=1000
  [[ "$f" == pg_* ]] && owner=70
  [[ -f "$s" && "$(stat -c '%u:%a' "$s")" == "$owner:400" && ( -s "$s" || "$f" == smtp_pass ) ]] || bad "missing or unsafe secret $f"
done
if [[ -f "$SS_ENV_FILE" ]] && grep -Fxq 'COMPOSE_PROFILES=tunnel' "$SS_ENV_FILE"; then
  creds="$SS_APP_DIR/secrets/cloudflared_credentials.json"
  [[ -s "$creds" && "$(stat -c '%u:%a' "$creds")" == 65532:400 ]] || bad "missing or unsafe shop tunnel credentials"
  grep -Eq '^tunnel: [0-9a-f-]{36}$' "$SS_APP_DIR/infra/cloudflared/config.yml" || bad "set shop tunnel UUID first"
fi
echo "== result: ${hard} hard failure(s), ${soft} warning(s)"
(( hard == 0 ))
