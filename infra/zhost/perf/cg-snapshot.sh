#!/usr/bin/env bash
# Read-only: one line per shop container with cumulative cgroup counters (diff two snapshots for rates).
# Fields: epoch name usage_usec nr_periods nr_throttled throttled_usec mem_current mem_peak anon file
cd /sys/fs/cgroup/sneakerstore.slice || exit 1
now=$(date +%s)
for s in docker-*.scope; do
  p=$(head -1 "$s/cgroup.procs" 2>/dev/null) || continue
  n=$(tr '\0' ' ' < /proc/$p/cmdline 2>/dev/null)
  case "$n" in *next-server*|*docker-entrypoint.sh\ node\ server*) name=frontend ;; *sneakerstore-e*|*dist/index.js*) name=backend ;;
    *postgres*) name=postgres ;; *nginx*) name=gateway ;; *cloudflared*) name=cloudflared ;; *) name=other ;; esac
  awk -v t=$now -v n=$name -v mc=$(cat $s/memory.current) -v mp=$(cat $s/memory.peak) \
      -v an=$(awk '/^anon /{print $2}' $s/memory.stat) -v fi=$(awk '/^file /{print $2}' $s/memory.stat) \
      '/^usage_usec/{u=$2}/^nr_periods/{p=$2}/^nr_throttled/{th=$2}/^throttled_usec/{tu=$2} END{print t,n,u,p,th,tu,mc,mp,an,fi}' $s/cpu.stat
done
awk -v t=$now '/^usage_usec/{u=$2}/^nr_throttled/{th=$2}/^throttled_usec/{tu=$2}END{print t,"SLICE",u,0,th,tu,0,0,0,0}' cpu.stat
