#!/usr/bin/env bash
# First install, runtime collector update and rollback. Run on the VPS as root.
set -euo pipefail
umask 077

service=sneakerstore-shop-collector.service
timer=sneakerstore-shop-collector.timer
units=/etc/systemd/system
code=/opt/sneakerstore-monitoring
textfile=/var/lib/prometheus/node-exporter
output="$textfile/sneakerstore.prom"
config=/etc/sneakerstore-shop-collector.conf
dropin="$units/$service.d"
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
owned=("$code" "$output" "$config" "$units/$service" "$units/$timer" "$dropin")

[[ $EUID == 0 ]] || { echo 'Run as root.' >&2; exit 1; }

rollback() {
  systemctl disable --now "$timer" || true
  systemctl stop "$service" || true
  local backup
  backup=$(mktemp -d /var/backups/sneakerstore-monitoring-rollback.XXXXXXXX)
  for path in "${owned[@]}"; do
    [[ ! -e "$path" ]] || mv -- "$path" "$backup/"
  done
  systemctl daemon-reload
  printf 'Collector removed; archived at %s\n' "$backup"
}

if [[ ${1:-} == apply || ${1:-} == rollback || ${1:-} == update-runtime ]]; then
  exec 9>/run/lock/sneakerstore-shop-collector.install.lock
  flock -n 9 || { echo "Another collector install or rollback is running." >&2; exit 1; }
fi

case "${1:-}" in
  apply)
    [[ -z $(systemctl show "$service" "$timer" -p FragmentPath --value | tr -d '[:space:]') ]]
    for path in "${owned[@]}"; do
      [[ ! -e "$path" && ! -L "$path" ]] || { echo "Existing path: $path" >&2; exit 1; }
    done
    [[ -d "$textfile" && ! -L "$textfile" && $(stat -c %u "$textfile") == 0 ]]
    (( (8#$(stat -c %a "$textfile") & 022) == 0 ))
    [[ $(stat -fc %T /sys/fs/cgroup) == cgroup2fs ]]
    systemctl is-active --quiet docker.service
    docker_root=$(docker info --format '{{.DockerRootDir}}')
    [[ "$docker_root" =~ ^/[A-Za-z0-9_./-]+$ && -d "$docker_root" ]]
    before=$(mktemp /var/backups/sneakerstore-monitoring-before.XXXXXXXX)
    {
      date -u +%FT%TZ
      stat -fc %T /sys/fs/cgroup
      awk '/^MemAvailable:/ {print}' /proc/meminfo
      df -Pm / "$docker_root"
      systemctl is-active docker.service
      printf 'Dedicated collector paths absent\n'
    } > "$before"
    trap 'rc=$?; trap - ERR; rollback || echo "Automatic rollback failed" >&2; exit "$rc"' ERR
    install -d -m 0755 "$code" "$dropin"
    install -m 0644 "$src"/{collect,prometheus_text,publish_shop}.py "$code/"
    install -m 0644 "$src/../systemd/$service" "$src/../systemd/$timer" "$units/"
    printf 'TEXTFILE_DIRECTORY=%s\nDOCKER_ROOT=%s\n' "$textfile" "$docker_root" > "$config"
    printf '[Service]\nReadWritePaths=%s\n' "$textfile" > "$dropin/output.conf"
    systemd-analyze verify "$units/$service" "$units/$timer"
    systemctl daemon-reload
    systemctl start "$service"
    test -s "$output"
    systemctl enable --now "$timer"
    systemctl is-active --quiet "$timer"
    trap - ERR
    printf 'Collector enabled; pre-change snapshot at %s\n' "$before"
    ;;
  update-runtime)
    # This command replaces only the file read when a new Safety Controller session starts.
    [[ $# == 2 && $2 =~ ^[a-f0-9]{64}$ ]]
    target="$code/collect.py"
    [[ -d "$code" && ! -L "$code" && $(stat -c %u:%a "$code") == 0:755 ]]
    [[ -f "$target" && ! -L "$target" && $(stat -c %u:%a "$target") == 0:644 ]]
    printf '%s  %s\n' "$2" "$target" | sha256sum --check --status ||
      { echo 'Installed collector SHA-256 differs from the expected version.' >&2; exit 1; }
    if cmp -s "$src/collect.py" "$target"; then
      echo 'Runtime collector already matches the checkout.'
      exit 0
    fi
    backup=$(mktemp /var/backups/sneakerstore-runtime-collector.XXXXXXXX.py)
    temporary=$(mktemp "$code/.collect.py.XXXXXXXX")
    trap 'rm -f -- "$temporary"' EXIT
    cat "$target" > "$backup"
    install -m 0644 "$src/collect.py" "$temporary"
    /usr/bin/python3 -B -c 'from pathlib import Path; import sys; p = Path(sys.argv[1]); compile(p.read_bytes(), str(p), "exec")' "$temporary"
    mv -T -- "$temporary" "$target"
    printf 'Runtime collector updated. Previous file: %s\n' "$backup"
    sha256sum "$target"
    ;;
  rollback)
    [[ -f "$config" && -f "$code/publish_shop.py" && -f "$units/$timer" ]]
    grep -Fxq "TEXTFILE_DIRECTORY=$textfile" "$config"
    rollback
    ;;
  *) printf 'Usage: %s apply|rollback|update-runtime EXPECTED_INSTALLED_SHA256\n' "$0" >&2; exit 2 ;;
esac
