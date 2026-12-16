#!/bin/bash
# P5 phase 2-3 fixes on the real VPS, one step at a time, each with backup, verification and rollback.
#   sudo bash p5-harden.sh apply timers                 2.7: install watchdog + backup timers shipped in the release
#   sudo bash p5-harden.sh apply crashtest              2.7: kill -9 the gateway, measure Docker's automatic recovery
#   sudo bash p5-harden.sh apply fail2ban <ip> [<ip>]   3.3: jail without the tailnet-wide whitelist (team device IPs only)
#   sudo bash p5-harden.sh apply vpsadmin               3.2 phase 1: account vpsadmin (sudo) with the team's shared root key
#   sudo bash p5-harden.sh apply sshroot                3.2 phase 2: PermitRootLogin no (after the team logged in as vpsadmin)
#   sudo bash p5-harden.sh rollback <step> [backup-dir] restore the state saved by "apply <step>"
# Every step: labs checked before and after, backup in /var/backups/sneakerstore-perf/<UTC>-p5-<step>,
# pointer LAST-p5-<step>. Nothing here restarts Docker, the labs, HAProxy, UFW or the lab tunnel.
set -euo pipefail
PKG="$(cd "$(dirname "$0")" && pwd)"
APP="${SS_APP_DIR:-/opt/sneakerstore}"
BKROOT=/var/backups/sneakerstore-perf
ts="$(date -u +%Y%m%dT%H%M%SZ)"
say() { printf '%s [p5-%s] %s\n' "$(date -u +%H:%M:%SZ)" "${STEP:-?}" "$*"; }
die() { say "STOP: $*"; exit 1; }
labs() { local out; out="$(bash "$PKG/lab-check.sh" "p5-$STEP-$1")"; printf '%s\n' "$out"; grep -q 'result LABS_OK' <<< "$out"; }
el() { awk -v a="$1" -v b="$2" 'BEGIN{printf "%.1f", a-b}'; }
ctr() { docker ps -aq --filter label=com.docker.compose.project=sneakerstore --filter "label=com.docker.compose.service=$1"; }
[[ $EUID -eq 0 ]] || { echo "run with sudo"; exit 1; }
ACTION="${1:-}"; STEP="${2:-}"; shift 2 || true
[[ "$ACTION" =~ ^(apply|rollback)$ && "$STEP" =~ ^(timers|crashtest|fail2ban|vpsadmin|sshroot)$ ]] || { sed -n 2,9p "$0"; exit 2; }
(cd "$PKG" && sha256sum -c --quiet SHA256SUMS-p5) || die "package checksum mismatch"

UNITS=(sneakerstore-watchdog.service sneakerstore-watchdog.timer sneakerstore-backup.service sneakerstore-backup.timer)
JAIL=/etc/fail2ban/jail.d/99-sneakerstore-sshd.local
SSHD=/etc/ssh/sshd_config

newbk() { BK="$BKROOT/${ts}-p5-$STEP"; install -d -m 0700 "$BK"; printf '%s\n' "$BK" > "$BKROOT/LAST-p5-$STEP"; say "backup -> $BK"; }
lastbk() { BK="${1:-$(cat "$BKROOT/LAST-p5-$STEP" 2>/dev/null || true)}"; [[ -n "$BK" && -d "$BK" ]] || die "no backup for $STEP"; say "using backup $BK"; }

# ------------------------------------------------------------------------------------------------ timers
apply_timers() {
  for u in "${UNITS[@]}"; do
    [[ -f "$APP/infra/zhost/systemd/$u" ]] || die "$u missing in the release"
    cmp -s "$APP/infra/zhost/systemd/$u" "$PKG/units/$u" || die "$u in the release differs from the reviewed copy"
  done
  [[ -x "$APP/infra/zhost/watchdog.sh" && -x "$APP/infra/zhost/backup.sh" ]] || die "watchdog.sh / backup.sh not executable"
  [[ ! -e /var/lib/sneakerstore/guard.stopped ]] || die "guard latch present: shop stopped on purpose"
  newbk
  for u in "${UNITS[@]}"; do [[ -e /etc/systemd/system/$u ]] && cp -a "/etc/systemd/system/$u" "$BK/" || echo "$u" >> "$BK/absent"; done
  say "install the 4 unit files (0644 root)"
  for u in "${UNITS[@]}"; do install -m 0644 -o root -g root "$PKG/units/$u" "/etc/systemd/system/$u"; done
  local v; v="$(systemd-analyze verify "${UNITS[@]/#//etc/systemd/system/}" 2>&1 || true)"; [[ -n "$v" ]] && printf '%s\n' "$v"
  if grep -vE 'docker|containerd' <<< "$v" | grep -qiE 'error|fail'; then rollback_timers; die "systemd-analyze verify reported errors (removed again)"; fi
  systemctl daemon-reload
  systemctl enable --now sneakerstore-watchdog.timer sneakerstore-backup.timer
  say "run the watchdog once now"
  systemctl start sneakerstore-watchdog.service || true
  systemctl show sneakerstore-watchdog.service -p Result -p ExecMainStatus --no-pager
  say "run one backup now (pg_dump + uploads, inside sneakerstore.slice)"
  systemctl start sneakerstore-backup.service || true
  systemctl show sneakerstore-backup.service -p Result -p ExecMainStatus --no-pager
  journalctl -u sneakerstore-watchdog.service -u sneakerstore-backup.service --since "-5min" --no-pager -o short-iso | tail -12
  systemctl list-timers --all --no-pager | grep -E 'NEXT|sneakerstore'
  ls -lt /var/backups/sneakerstore | head -4
}
rollback_timers() {
  [[ -n "${BK:-}" ]] || lastbk "${1:-}"
  systemctl disable --now sneakerstore-watchdog.timer sneakerstore-backup.timer 2>/dev/null || true
  for u in "${UNITS[@]}"; do
    if grep -qx "$u" "$BK/absent" 2>/dev/null; then rm -f "/etc/systemd/system/$u"; elif [[ -f "$BK/$u" ]]; then cp -a "$BK/$u" /etc/systemd/system/; fi
  done
  systemctl daemon-reload; systemctl reset-failed 'sneakerstore-*' 2>/dev/null || true
  for u in sneakerstore-watchdog.timer sneakerstore-backup.timer; do echo "$u: $(systemctl is-enabled $u 2>&1)"; done
}

# ------------------------------------------------------------------------------------------------ crashtest
apply_crashtest() {
  local c rc0 pid t0 t1="" t2="" st rc code
  c="$(ctr gateway)"; [[ -n "$c" ]] || die "gateway not found"
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$c")" == healthy ]] || die "gateway not healthy before the test"
  rc0="$(docker inspect -f '{{.RestartCount}}' "$c")"; pid="$(docker inspect -f '{{.State.Pid}}' "$c")"
  [[ "$pid" =~ ^[0-9]+$ && "$pid" -gt 1 ]] || die "bad pid"
  echo "gateway restart policy=$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$c") restarts=$rc0 pid=$pid"
  say "simulated crash: kill -9 of the gateway's main process (not docker stop, so the restart policy applies)"
  t0="$(date +%s.%N)"; kill -9 "$pid"
  for i in $(seq 1 240); do
    sleep 0.5
    st="$(docker inspect -f '{{.State.Status}}' "$c")"; rc="$(docker inspect -f '{{.RestartCount}}' "$c")"
    code="$(curl -s -o /dev/null -m 2 -w '%{http_code}' http://127.0.0.1:8188/healthz || true)"
    if [[ -z "$t1" && "$st" == running && "$rc" -gt "$rc0" && "$code" == 200 ]]; then t1="$(date +%s.%N)"; say "serving again after $(el "$t1" "$t0") s (restarts $rc0 -> $rc)"; fi
    if [[ -n "$t1" && "$(docker inspect -f '{{.State.Health.Status}}' "$c")" == healthy ]]; then t2="$(date +%s.%N)"; say "health=healthy after $(el "$t2" "$t0") s"; break; fi
  done
  if [[ -z "$t1" ]]; then say "not back after 120 s: starting it by hand"; docker start "$c"; die "automatic recovery FAILED"; fi
  for u in /frontend-health /api/health/live /products; do
    echo "$u -> $(curl -s -o /dev/null -m 10 -w '%{http_code}' -H 'Host: sneakerstore.duonghieuduc.id.vn' -H 'X-Forwarded-Proto: https' "http://127.0.0.1:8188$u")"
  done
  docker inspect -f 'exit code of the killed run={{.State.ExitCode}} started={{.State.StartedAt}} restarts={{.RestartCount}}' "$c"
}

# ------------------------------------------------------------------------------------------------ fail2ban
apply_fail2ban() {
  (( $# >= 1 )) || die "give the operator's Tailscale IP(s): p5-harden.sh apply fail2ban 100.x.y.z [fd7a:...]"
  local ip; for ip in "$@"; do [[ "$ip" =~ ^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}$ || "$ip" =~ ^fd7a:115c:a1e0:[0-9a-f:]+$ ]] || die "$ip is not a single Tailscale address"; done
  [[ -f $JAIL ]] || die "$JAIL not found"
  newbk; cp -a "$JAIL" "$BK/"
  cat > "$JAIL" <<EOF
# /etc/fail2ban/jail.d/99-sneakerstore-sshd.local  (p5-harden.sh $ts)
# SSH listens on 8686 and UFW allows it only on tailscale0, so every offender is a tailnet device.
# The whole tailnet is NOT whitelisted (that disabled the jail): only the Tailscale IPs of the team devices that
# log in to this VPS (p5-check3 S1/S3). Normal mode: failed public keys do not count, mistyped users/passwords do.
[sshd]
enabled  = true
port     = 8686
backend  = systemd
mode     = normal
banaction = nftables[type=multiport]
maxretry = 5
findtime = 10m
bantime  = 1h
bantime.increment = true
bantime.maxtime   = 1w
ignoreip = 127.0.0.1/8 ::1 $*
EOF
  chmod 0644 "$JAIL"
  if ! fail2ban-client -t >/dev/null 2>&1; then cp -a "$BK/$(basename "$JAIL")" "$JAIL"; fail2ban-client -t 2>&1 | tail -3; die "fail2ban config test failed (restored)"; fi
  fail2ban-client reload sshd
  sleep 2
  for k in maxretry findtime bantime; do echo "sshd $k=$(fail2ban-client get sshd $k)"; done
  echo "sshd ignoreip:"; fail2ban-client get sshd ignoreip | tail -n +2
  say "ban action test with a documentation address (TEST-NET-3 203.0.113.7, nobody real)"
  fail2ban-client set sshd banip 203.0.113.7 >/dev/null
  nft list table inet f2b-table 2>/dev/null | grep -q '203.0.113.7' && echo "203.0.113.7 present in nftables f2b-table: BAN WORKS" || echo "203.0.113.7 NOT found in nftables"
  fail2ban-client status sshd | grep -oE 'Currently banned:.*'
  fail2ban-client set sshd unbanip 203.0.113.7 >/dev/null
  nft list table inet f2b-table 2>/dev/null | grep -q '203.0.113.7' && echo "203.0.113.7 still banned" || echo "203.0.113.7 removed: UNBAN WORKS"
  say "detection dry-run of the sshd filter in normal mode (never bans)"
  local t d; t="$(mktemp)"; d="$(date '+%b %e %H:%M:%S')"
  for i in 1 2 3 4 5 6; do echo "$d $(hostname) sshd[5151$i]: Invalid user scan$i from 203.0.113.9 port 4040$i"; done > "$t"
  fail2ban-regex "$t" "/etc/fail2ban/filter.d/sshd.conf[mode=normal]" 2>&1 | grep -E '^Lines:'; rm -f "$t"
}
rollback_fail2ban() {
  lastbk "${1:-}"; cp -a "$BK/$(basename "$JAIL")" "$JAIL"
  fail2ban-client -t >/dev/null 2>&1 || die "restored file fails the config test?!"
  fail2ban-client reload sshd; sleep 2; fail2ban-client get sshd ignoreip | tail -n +2
}

# ------------------------------------------------------------------------------------------------ vpsadmin
ADMIN_USER=vpsadmin
SUDOF=/etc/sudoers.d/91-vpsadmin
SHARED_FP="${SHARED_FP:-SHA256:XbRxM8wphoaFO1T46EASarJPI6Dd8LU9ycEj1MomOlw}"
apply_vpsadmin() {
  id "$ADMIN_USER" >/dev/null 2>&1 && die "$ADMIN_USER already exists"
  [[ -f /root/.ssh/authorized_keys ]] || die "no /root/.ssh/authorized_keys"
  local key="" line fp
  while IFS= read -r line; do
    [[ -z "$line" || "$line" == \#* ]] && continue
    fp="$(ssh-keygen -lf <(printf '%s\n' "$line") 2>/dev/null | awk '{print $2}')"
    [[ "$fp" == "$SHARED_FP" ]] && key+="$line"$'\n'
  done < /root/.ssh/authorized_keys
  [[ "$(printf '%s' "$key" | grep -c .)" == 1 ]] || die "shared key $SHARED_FP not found exactly once in root's authorized_keys"
  newbk; echo "$ADMIN_USER" > "$BK/created-user"
  say "create $ADMIN_USER: no password (key login only), the team's shared key, sudo without password"
  adduser --disabled-password --gecos "Shared VPS admin (replaces direct root SSH)" "$ADMIN_USER" >/dev/null
  install -d -m 0700 -o "$ADMIN_USER" -g "$ADMIN_USER" "/home/$ADMIN_USER/.ssh"
  printf '%s' "$key" > "/home/$ADMIN_USER/.ssh/authorized_keys"
  chown "$ADMIN_USER:$ADMIN_USER" "/home/$ADMIN_USER/.ssh/authorized_keys"; chmod 0600 "/home/$ADMIN_USER/.ssh/authorized_keys"
  local tmp; tmp="$(mktemp)"; printf '%s ALL=(ALL:ALL) NOPASSWD: ALL\n' "$ADMIN_USER" > "$tmp"
  if ! visudo -cf "$tmp" >/dev/null; then rm -f "$tmp"; rollback_vpsadmin; die "sudoers line rejected by visudo"; fi
  install -m 0440 -o root -g root "$tmp" "$SUDOF"; rm -f "$tmp"
  visudo -c >/dev/null || { rollback_vpsadmin; die "visudo -c failed after install (rolled back)"; }
  id "$ADMIN_USER"; passwd -S "$ADMIN_USER" | awk '{print "password state: " $2 " (L/NP = no password login)"}'
  ssh-keygen -lf "/home/$ADMIN_USER/.ssh/authorized_keys" | awk '{print "authorized key: " $NF " " $2}'
  sudo -l -U "$ADMIN_USER" | tail -2
  sshd -T -C "user=$ADMIN_USER,host=check,addr=${CHECK_ADDR:-100.64.0.2}" | grep -iE '^(usepam|pubkeyauthentication|passwordauthentication|allowusers|denyusers) '
  echo "Team: in MobaXterm change the user name from root to $ADMIN_USER (same key, port 8686, the VPS Tailscale IP), then: sudo -i"
}
rollback_vpsadmin() {
  [[ "$(sshd -T | awk '/^permitrootlogin /{print $2}')" == no ]] && die "root login is disabled: roll back sshroot first, or the team would lose access"
  [[ -n "${BK:-}" ]] || lastbk "${1:-}"
  rm -f "$SUDOF"
  if id "$ADMIN_USER" >/dev/null 2>&1; then
    pgrep -u "$ADMIN_USER" >/dev/null && die "$ADMIN_USER has running processes (open sessions): close them first"
    deluser --remove-home "$ADMIN_USER" >/dev/null
  fi
  id "$ADMIN_USER" 2>&1 | tail -1; ls "$SUDOF" 2>&1 | tail -1
}

# ------------------------------------------------------------------------------------------------ sshroot
apply_sshroot() {
  id "$ADMIN_USER" >/dev/null 2>&1 || die "$ADMIN_USER does not exist: apply vpsadmin first"
  local tried; tried="$(journalctl -u ssh -u sshd --since -30d --no-pager -o cat 2>/dev/null | grep -c "Accepted publickey for $ADMIN_USER ")"
  echo "successful $ADMIN_USER logins in 30 days: $tried"
  [[ "$tried" -ge 1 || "${FORCE:-0}" == 1 ]] || die "nobody has logged in as $ADMIN_USER yet: the team must test it first (FORCE=1 to override)"
  [[ "$(grep -cE '^\s*PermitRootLogin\s' "$SSHD")" == 1 ]] || die "expected exactly one active PermitRootLogin line in $SSHD"
  grep -qE '^\s*#\s*Include /etc/ssh/sshd_config.d' "$SSHD" && echo "note: Include of sshd_config.d is commented out, so the main file is edited"
  echo "root logins (publickey) in the last 7 days: $(journalctl -u ssh -u sshd --since -7d --no-pager -o cat 2>/dev/null | grep -c 'Accepted publickey for root')"
  newbk; cp -a "$SSHD" "$BK/"
  sed -i -E 's/^(\s*)PermitRootLogin\s.*/\1PermitRootLogin no/' "$SSHD"
  if ! sshd -t; then cp -a "$BK/sshd_config" "$SSHD"; die "sshd -t failed (restored)"; fi
  systemctl reload ssh.service
  sleep 1
  sshd -T | grep -iE '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication|pubkeyauthentication) '
  echo "as root: $(sshd -T -C user=root,host=check,addr=100.64.0.1 | grep -i '^permitrootlogin')"
  echo "open sessions are NOT closed; open a NEW ssadmin session before closing this one."
}
rollback_sshroot() {
  lastbk "${1:-}"; cp -a "$BK/sshd_config" "$SSHD"; sshd -t || die "restored sshd_config fails sshd -t?!"
  systemctl reload ssh.service; sshd -T | grep -i '^permitrootlogin'
}

# ------------------------------------------------------------------------------------------------ main
say "$ACTION $STEP: labs before"
labs before || die "labs not OK before $ACTION $STEP: nothing changed"
"${ACTION}_${STEP}" "$@"
say "labs after"
if ! labs after; then
  say "LABS_PROBLEM after $ACTION $STEP"
  [[ $ACTION == apply && $STEP != crashtest ]] && { say "rolling back $STEP"; "rollback_${STEP}"; }
  exit 1
fi
if [[ $STEP == crashtest ]]; then say "done: $ACTION $STEP (nothing to roll back: Docker restarted the same container)"; else say "done: $ACTION $STEP ${BK:+(backup $BK)}  rollback: sudo bash $PKG/p5-harden.sh rollback $STEP"; fi
