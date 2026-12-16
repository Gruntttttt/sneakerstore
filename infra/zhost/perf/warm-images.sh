#!/bin/bash
# Fill the gateway's image cache (ss_img) after a deploy, ONE request at a time, so the first real visitors
# never send many cache misses to the frontend at once (max_conns=8 -> "no live upstreams" -> 503).
# Runs as any user on the VPS (no sudo): only plain GETs to the loopback gateway, like a single visitor.
#   bash warm-images.sh [url-list]     default: images-458b116.txt next to this script
# Stops early if the host gets short of memory or the gateway answers errors.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
LIST="${1:-$HERE/images-458b116.txt}"
GW="${SS_GW:-http://127.0.0.1:8188}"
HOST="sneakerstore.duonghieuduc.id.vn"
[[ -r "$LIST" ]] || { echo "no url list: $LIST" >&2; exit 2; }
n=0; ok=0; err=0; declare -A cache=()
start=$(date +%s)
while IFS= read -r u; do
  [[ -z "$u" || "$u" == \#* ]] && continue
  avail=$(awk '/^MemAvailable:/ {print int($2/1024)}' /proc/meminfo)
  if (( avail < 600 )); then echo "stop: MemAvailable ${avail} MiB < 600"; break; fi
  read -r code xc < <(curl -s -o /dev/null -D - -H "Host: $HOST" --max-time 10 "$GW$u" \
    | awk 'NR==1{c=$2} tolower($1)=="x-cache:"{x=$2} END{gsub("\r","",x); print c, (x==""?"-":x)}')
  n=$((n+1)); cache[$xc]=$(( ${cache[$xc]:-0} + 1 ))
  if [[ "$code" == 200 ]]; then ok=$((ok+1)); else err=$((err+1)); echo "  $code $u"; fi
  if (( err > 5 )); then echo "stop: more than 5 errors"; break; fi
  sleep 0.05
done < "$LIST"
printf 'warm-images: %d requests in %ds, 200=%d, errors=%d, X-Cache:' "$n" "$(( $(date +%s) - start ))" "$ok" "$err"
for k in "${!cache[@]}"; do printf ' %s=%d' "$k" "${cache[$k]}"; done; echo
(( err == 0 ))
