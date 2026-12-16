#!/usr/bin/env bash
# Read-only health snapshot of the shared VPS: labs + shop. Needs no sudo, changes nothing.
# Usage: bash lab-check.sh [label]   -> prints one block; exit 1 if any lab check is not OK.
set -u
label=${1:-check}
fail=0
printf '== lab-check %s %s\n' "$label" "$(date -Is)"
for u in haproxy apache2 mysql docker containerd tailscaled ssh cloudflared; do
  st=$(systemctl is-active "$u" 2>/dev/null); printf 'unit %-12s %s\n' "$u" "$st"
  case $u in haproxy|apache2|mysql|docker) [ "$st" = active ] || fail=1 ;; esac
done
# Lab web endpoints on loopback (GET, no auth, tiny): Grafana 3000, Uptime Kuma 3001, Prometheus 9090
for t in "grafana http://127.0.0.1:3000/api/health" "kuma http://127.0.0.1:3001/" "prometheus http://127.0.0.1:9090/-/healthy" "haproxy-http http://127.0.0.1:80/"; do
  set -- $t
  r=$(curl -s -o /dev/null -m 8 -w '%{http_code} %{time_total}' "$2" 2>/dev/null || echo "000 -")
  printf 'http %-12s %s\n' "$1" "$r"
  case ${r%% *} in 000|5??) fail=1 ;; esac
done
# Shop gateway on loopback (ops port) and container cgroups
r=$(curl -s -o /dev/null -m 8 -w '%{http_code} %{time_total}' http://127.0.0.1:8188/healthz 2>/dev/null || echo "000 -"); printf 'http %-12s %s\n' shop-gw "$r"
printf 'mem MemAvailable=%sMiB SwapUsed=%sMiB\n' "$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)" "$(awk '/SwapTotal/{t=$2}/SwapFree/{f=$2}END{print int((t-f)/1024)}' /proc/meminfo)"
printf 'psi %s | %s\n' "$(head -1 /proc/pressure/cpu)" "$(head -1 /proc/pressure/memory)"
printf 'load %s\n' "$(cut -d' ' -f1-3 /proc/loadavg)"
s=/sys/fs/cgroup/sneakerstore.slice
[ -d $s ] && printf 'slice mem=%sMiB peak=%sMiB max=%sMiB\n' $(( $(cat $s/memory.current)/1048576 )) $(( $(cat $s/memory.peak)/1048576 )) $(( $(cat $s/memory.max)/1048576 ))
printf 'oom_kill(host)=%s\n' "$(awk '/oom_kill/{print $2}' /proc/vmstat)"
printf 'result %s\n' "$([ $fail = 0 ] && echo LABS_OK || echo LABS_PROBLEM)"
exit $fail
