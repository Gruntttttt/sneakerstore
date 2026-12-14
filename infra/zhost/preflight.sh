#!/usr/bin/env bash
# READ-ONLY checks before installing or deploying the shop on the shared Zhost VPS.
# Changes nothing: no restart, no firewall, no Docker cleanup. Exit 1 if a hard requirement fails.
set -Eeuo pipefail
SS_SCRIPT=preflight
. "$(dirname "$(readlink -f "$0")")/lib.sh"
hard=0; soft=0
ok()   { printf '  OK    %s\n' "$*"; }
warn() { printf '  WARN  %s\n' "$*"; soft=$((soft + 1)); }
bad()  { printf '  FAIL  %s\n' "$*"; hard=$((hard + 1)); }

echo "== host"
. /etc/os-release; [[ "${VERSION_ID}" == 24.04 ]] && ok "Ubuntu ${VERSION_ID}" || warn "OS ${PRETTY_NAME} (tested: 24.04)"
[[ "$(uname -m)" == x86_64 ]] && ok "amd64" || bad "arch $(uname -m), images are linux/amd64"
[[ -f /sys/fs/cgroup/cgroup.controllers ]] && ok "cgroup v2" || bad "cgroup v1: slice limits not supported as designed"
avail=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
(( avail >= 900 )) && ok "MemAvailable ${avail} MiB" || warn "MemAvailable ${avail} MiB (< 900: shop peak + margin may not fit)"
swap_used=$(free -m | awk '/Swap/ {print $3}'); ok "swap used ${swap_used} MiB (labs)"
root_free=$(ss_free_mib /); (( root_free >= 2500 )) && ok "/ free ${root_free} MiB" || bad "/ free ${root_free} MiB (< 2500)"

echo "== docker"
docker info >/dev/null 2>&1 || { bad "docker not reachable"; exit 1; }
ok "engine $(docker version -f '{{.Server.Version}}'), compose $(docker compose version --short)"
[[ "$(docker info -f '{{.CgroupDriver}}')" == systemd ]] && ok "cgroup driver systemd (cgroup_parent=sneakerstore.slice works)" \
  || bad "cgroup driver $(docker info -f '{{.CgroupDriver}}'): sneakerstore.slice would not apply"
droot="$(docker info -f '{{.DockerRootDir}}')"; dfree=$(ss_free_mib "${droot}")
(( dfree >= 1500 )) && ok "Docker root ${droot} free ${dfree} MiB" || bad "Docker root free ${dfree} MiB (< 1500)"
docker info 2>/dev/null | grep -c 'io.containerd.snapshotter' >/dev/null && ok "containerd image store (compressed + unpacked layers both count)" || true
systemctl is-enabled docker >/dev/null 2>&1 && ok "docker.service enabled at boot" || bad "docker.service not enabled"

echo "== shop isolation"
systemctl cat sneakerstore.slice >/dev/null 2>&1 && ok "sneakerstore.slice installed ($(systemctl show sneakerstore.slice -p CPUQuotaPerSecUSec -p MemoryMax --value | tr '\n' ' '))" \
  || warn "sneakerstore.slice not installed yet"
if ss -ltnH 'sport = :8188' | grep -c . >/dev/null; then
  docker ps --filter "label=com.docker.compose.project=${SS_PROJECT}" -q | grep -c . >/dev/null && ok "8188 used by the shop" || bad "127.0.0.1:8188 is taken by something else"
else ok "8188 free"; fi
for p in 80 443 3000 3001 9090; do ss -ltnH "sport = :${p}" | grep -c . >/dev/null && ok "lab port ${p} in use (left untouched)" || warn "port ${p} not listening (lab down?)"; done
others=$(docker ps --format '{{.Label "com.docker.compose.project"}}' | sort -u | grep -vx "${SS_PROJECT}" | tr '\n' ' ')
ok "other Compose projects (never touched): ${others:-none}"
for n in $(docker network ls -q); do docker network inspect -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}' "${n}"; done | tr ' ' '\n' | grep -c '^100\.' >/dev/null \
  && warn "a Docker network uses 100.x (may overlap Tailscale CGNAT)" || ok "no Docker subnet in 100.64.0.0/10 (Tailscale)"

echo "== files"
for f in "${SS_ENV_FILE}" "${SS_COMPOSE_FILE}"; do [[ -f "${f}" ]] && ok "${f}" || bad "missing ${f}"; done
[[ -d "${SS_APP_DIR}/secrets" ]] && [[ "$(stat -c %a "${SS_APP_DIR}/secrets")" == 711 ]] && ok "secrets dir 0711" || warn "secrets dir missing or not 0711 (run make-secrets.sh)"
if [[ -f "${SS_ENV_FILE}" ]] && grep -Eiq '^(POSTGRES_PASSWORD|AUTH_SECRET|DATABASE_URL|SMTP_PASS)=' "${SS_ENV_FILE}"; then bad ".env.prod contains secret values: move them to secrets/"; fi

echo "== result: ${hard} hard failure(s), ${soft} warning(s)"
(( hard == 0 ))
