#!/usr/bin/env bash
# First install and rollback of the dedicated collector. Run on the VPS as root.
set -euo pipefail
umask 077

service=sneakerstore-shop-collector.service
timer=sneakerstore-shop-collector.timer
units=/etc/systemd/system
code=/opt/sneakerstore-monitoring
state=/var/lib/sneakerstore-monitoring
config=/etc/sneakerstore-shop-collector.conf
dropin="$units/$service.d"
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
owned=("$code" "$state" "$config" "$units/$service" "$units/$timer" "$dropin")

[[ $EUID == 0 ]] || { echo 'Run as root.' >&2; exit 1; }

rollback() {
  systemctl disable --now "$timer"
  systemctl stop "$service"
  local backup
  backup=$(mktemp -d /var/backups/sneakerstore-monitoring-rollback.XXXXXXXX)
  for path in "${owned[@]}"; do
    [[ ! -e "$path" ]] || mv -- "$path" "$backup/"
  done
  systemctl daemon-reload
  printf 'Collector removed; archived at %s\n' "$backup"
}

case "${1:-}" in
  apply)
    for path in "${owned[@]}"; do
      [[ ! -e "$path" && ! -L "$path" ]] || { echo "Existing path: $path" >&2; exit 1; }
    done
    [[ $(stat -fc %T /sys/fs/cgroup) == cgroup2fs ]]
    systemctl is-active --quiet docker.service
    systemctl is-active --quiet sneakerstore.slice
    docker_root=$(docker info --format '{{.DockerRootDir}}')
    [[ "$docker_root" =~ ^/[A-Za-z0-9_./-]+$ && -d "$docker_root" ]]
    before=$(mktemp /var/backups/sneakerstore-monitoring-before.XXXXXXXX)
    {
      date -u +%FT%TZ
      stat -fc %T /sys/fs/cgroup
      awk '/^MemAvailable:/ {print}' /proc/meminfo
      df -Pm / "$docker_root"
      systemctl is-active sneakerstore.slice docker.service
      printf 'Dedicated collector paths absent\n'
    } > "$before"
    trap 'rc=$?; trap - ERR; rollback || echo "Automatic rollback failed" >&2; exit "$rc"' ERR
    install -d -m 0755 "$code" "$state" "$state/textfile" "$dropin"
    install -m 0644 "$src"/{collect,prometheus_text,publish_shop}.py "$code/"
    install -m 0644 "$src/../systemd/$service" "$src/../systemd/$timer" "$units/"
    printf 'TEXTFILE_DIRECTORY=%s/textfile\nDOCKER_ROOT=%s\n' "$state" "$docker_root" > "$config"
    printf '[Service]\nReadWritePaths=%s/textfile\n' "$state" > "$dropin/output.conf"
    systemd-analyze verify "$units/$service" "$units/$timer"
    systemctl daemon-reload
    systemctl start "$service"
    test -s "$state/textfile/sneakerstore.prom"
    systemctl enable --now "$timer"
    systemctl is-active --quiet "$timer"
    trap - ERR
    printf 'Collector enabled; pre-change snapshot at %s\n' "$before"
    ;;
  rollback)
    [[ -f "$config" && -f "$code/publish_shop.py" && -f "$units/$timer" ]]
    rollback
    ;;
  *) printf 'Usage: %s apply|rollback\n' "$0" >&2; exit 2 ;;
esac
