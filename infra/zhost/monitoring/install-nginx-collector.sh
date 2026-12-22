#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $EUID == 0 ]]
name=sneakerstore-nginx-collector
units=/etc/systemd/system
code=/opt/sneakerstore-nginx-monitoring
textfile=/var/lib/prometheus/node-exporter
output="$textfile/sneakerstore_nginx.prom"
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
owned=("$code" "$output" "$units/$name.service" "$units/$name.timer")
rollback() {
  systemctl disable --now "$name.timer" || true
  systemctl stop "$name.service" || true
  local archive
  archive=$(mktemp -d /var/backups/sneakerstore-nginx-rollback.XXXXXXXX)
  for item in "${owned[@]}"; do
    if [[ -e $item ]]; then mv -- "$item" "$archive/"; fi
  done
  systemctl daemon-reload
  printf 'Rollback archive %s\n' "$archive"
}
if [[ ${1:-} == apply || ${1:-} == rollback ]]; then
  exec 9>/run/lock/sneakerstore-nginx-collector.install.lock
  flock -n 9 || { echo "Another collector install or rollback is running." >&2; exit 1; }
fi

case "${1:-}" in
  apply)
    [[ -z $(systemctl show "$name.service" "$name.timer" -p FragmentPath --value | tr -d '[:space:]') ]]
    for item in "${owned[@]}"; do
      [[ ! -e $item && ! -L $item ]] || { printf 'Existing path %s\n' "$item" >&2; exit 1; }
    done
    [[ -d "$textfile" && ! -L "$textfile" && $(stat -c %u "$textfile") == 0 ]]
    (( (8#$(stat -c %a "$textfile") & 022) == 0 ))
    systemctl is-active --quiet docker.service
    before=$(mktemp /var/backups/sneakerstore-nginx-before.XXXXXXXX)
    {
      date -u +%FT%TZ
      awk '/^MemAvailable:/ {print}' /proc/meminfo
      df -Pm /
      systemctl is-active docker.service
      printf 'Dedicated Nginx collector paths absent\n'
    } > "$before"
    trap 'rc=$?; trap - ERR; rollback; exit "$rc"' ERR
    install -d -m 0755 "$code"
    install -m 0644 "$src"/{collect,nginx_stats,prometheus_text,publish_shop,publish_nginx}.py "$code/"
    install -m 0644 "$src/../systemd/$name.service" "$src/../systemd/$name.timer" "$units/"
    systemd-analyze verify "$units/$name.service" "$units/$name.timer"
    systemctl daemon-reload
    systemctl start "$name.service"
    test -s "$output"
    systemctl enable --now "$name.timer"
    systemctl is-active --quiet "$name.timer"
    trap - ERR
    printf 'Collector enabled; pre-change snapshot %s\n' "$before"
    ;;
  rollback)
    [[ -f "$code/publish_nginx.py" && -f "$units/$name.timer" ]]
    cmp -s "$src/../systemd/$name.service" "$units/$name.service"
    rollback
    ;;
  *) printf 'Usage: %s apply|rollback\n' "$0" >&2; exit 2 ;;
esac
