#!/bin/bash
# P5 phase 2-3, second READ-ONLY round (after p5-evidence-collect.sh). Changes nothing, restarts nothing,
# never touches the labs. Adds what round 1 could not show:
#   R1 why the per-IP auth limit did not trigger through the tunnel (gateway log, IP only as family + hash)
#   R2 SSH: effective settings, drop-ins, root keys (count/type only), who logs in (counts, no IPs)
#   R3 autostart: docker/containerd units, restart policies, which shop timers are installed
#   R4 PostgreSQL: effective pg_hba rules, listen address, password encryption
#   R5 Fail2ban: jail parameters + a dry-run of the sshd filter on synthetic lines (fail2ban-regex never bans)
#   R6 owner process of the extra public port 8404 (lab, NOT changed)
#   R7 configuration snapshot without secrets; the guard now lists the file names that matched
#   sudo bash p5-check2.sh      -> /home/<sudo user>/ss-perf/p5-check2-<UTC>.txt (+ prod-config-<UTC>.tgz)
set -u
U="${SUDO_USER:-ssadmin}"; OUTD="$(getent passwd "$U" | cut -d: -f6)/ss-perf"; mkdir -p "$OUTD"
ts="$(date -u +%Y%m%dT%H%M%SZ)"; OUT="$OUTD/p5-check2-$ts.txt"
APP=/opt/sneakerstore
SINCE="${SINCE:-2026-12-16T05:15:00Z}"
sec() { printf '\n==== %s\n' "$*"; }
ctr() { docker ps -q --filter label=com.docker.compose.project=sneakerstore --filter "label=com.docker.compose.service=$1"; }
mask() { sed -E 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/x.x.x.x/g; s/\b([0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}\b/x:x::x/g'; }
gw="$(ctr gateway)"; pg="$(ctr postgres)"
{
echo "P5 check round 2 (read-only) $(date -Is) host $(hostname)"

sec "R1 auth rate limit through the tunnel: /api/auth/login since $SINCE"
docker logs --since "$SINCE" "$gw" 2>/dev/null | python3 -c '
import sys, json, hashlib, collections
seen = collections.Counter()
for l in sys.stdin:
    l = l.strip()
    if not l.startswith("{"): continue
    try: r = json.loads(l)
    except Exception: continue
    if not r.get("u", "").startswith("/api/auth/login"): continue
    ip = r.get("ip", ""); peer = r.get("peer", "")
    fam = "v6" if ":" in ip else ("unix" if ip.startswith("unix") else "v4")
    if fam == "v4" and ip.split(".")[0].isdigit() and int(ip.split(".")[0]) >= 240: fam = "v4-classE"
    h = hashlib.sha256(ip.encode()).hexdigest()[:10]; seen[h] += 1
    print(r.get("t"), r.get("m"), r.get("s"), "lr=" + str(r.get("lr")), "peer=" + ("unix" if peer.startswith("unix") else "tcp"), fam, "iphash=" + h, "ray=" + ("yes" if r.get("ray") else "no"))
print("distinct client keys:", len(seen), dict(seen))
'
echo "-- nginx 'limiting requests' events since $SINCE, by zone"
docker logs --since "$SINCE" "$gw" 2>&1 >/dev/null | grep -oE 'limiting (requests|connections)[^"]*by zone "[a-z_]+"' | sed -E 's/excess: [0-9.]+ //' | sort | uniq -c
echo "-- effective realip / limit directives (nginx -T)"
docker exec "$gw" nginx -T 2>/dev/null | grep -nE 'listen unix|set_real_ip_from|real_ip_header|real_ip_recursive|zone=ss_auth' | sed 's/^/  /'
docker exec "$gw" nginx -V 2>&1 | tr ' ' '\n' | grep -E 'realip|version' | sed 's/^/  /'

sec "R2 SSH"
sshd -T 2>/dev/null | grep -iE '^(port|listenaddress|permitrootlogin|passwordauthentication|kbdinteractiveauthentication|pubkeyauthentication|authenticationmethods|permitemptypasswords|maxauthtries|maxsessions|logingracetime|x11forwarding|allowagentforwarding|allowtcpforwarding|allowusers|allowgroups|clientaliveinterval|clientalivecountmax) '
echo "-- sshd_config: Include / Match / root / password lines"
grep -nE '^\s*(Include|Match|PermitRootLogin|PasswordAuthentication|KbdInteractiveAuthentication|Port|ListenAddress)' /etc/ssh/sshd_config
for f in /etc/ssh/sshd_config.d/*.conf; do [[ -e $f ]] && { echo "-- $f"; grep -vE '^\s*(#|$)' "$f"; }; done
if [[ -f /root/.ssh/authorized_keys ]]; then
  echo "root authorized_keys: $(grep -cvE '^\s*(#|$)' /root/.ssh/authorized_keys) key line(s)"
  ssh-keygen -lf /root/.ssh/authorized_keys 2>/dev/null | awk '{print "  " $1 " bits, " substr($2,1,19) "..., type " $NF}'
  grep -cE '^\s*(no-port|command=|restrict|from=)' /root/.ssh/authorized_keys | sed 's/^/  lines with options (command=, from=, restrict...): /'
else echo "root authorized_keys: absent"; fi
passwd -S root 2>/dev/null | awk '{print "root password state: " $2 " (L=locked, NP=none, P=usable)"}'
echo "-- accepted SSH logins, last 30 days (journal + auth.log), counts by user and method, no IPs"
{ journalctl -u ssh -u sshd --since -30d --no-pager -o cat 2>/dev/null; zcat -f /var/log/auth.log* 2>/dev/null; } | grep -oE 'Accepted [a-z-]+ for [A-Za-z0-9._-]+' | sort | uniq -c
echo "-- root logins by date (last 30 days)"
{ journalctl -u ssh -u sshd --since -30d --no-pager -o short-iso 2>/dev/null; } | grep -E 'Accepted [a-z-]+ for root' | awk '{print substr($1,1,10)}' | sort | uniq -c
echo "-- processes running as root started by an SSH session right now (count)"
loginctl list-sessions --no-legend 2>/dev/null | awk '{print $3}' | sort | uniq -c

sec "R3 autostart and self-healing"
for u in docker.service docker.socket containerd.service; do echo "$u enabled=$(systemctl is-enabled $u 2>&1) active=$(systemctl is-active $u 2>&1)"; done
[[ -r /etc/docker/daemon.json ]] && { echo "-- /etc/docker/daemon.json"; grep -vE 'auth|token|pass' /etc/docker/daemon.json; } || echo "no /etc/docker/daemon.json"
for s in postgres backend frontend gateway cloudflared; do c="$(ctr $s)"; [[ -n "$c" ]] && docker inspect "$c" --format "$s restart={{.HostConfig.RestartPolicy.Name}} restarts={{.RestartCount}} started={{.State.StartedAt}}"; done
echo "-- shop units installed in /etc/systemd/system"
ls -l /etc/systemd/system/ | grep -E 'sneakerstore' | awk '{print $1, $NF}'
ls -l /etc/systemd/system/timers.target.wants/ 2>/dev/null | grep -E 'sneakerstore' | awk '{print "wants:", $(NF-2), $NF}'
for u in sneakerstore-watchdog sneakerstore-backup sneakerstore-guard; do echo "$u.timer: enabled=$(systemctl is-enabled $u.timer 2>&1) active=$(systemctl is-active $u.timer 2>&1) load=$(systemctl show -p LoadState --value $u.timer)"; done
echo "-- unit files shipped with the release vs installed"
for f in $APP/infra/zhost/systemd/sneakerstore-{watchdog,backup,guard}.{service,timer}; do
  i="/etc/systemd/system/$(basename "$f")"
  if [[ -f $i ]]; then cmp -s "$f" "$i" && echo "SAME      $(basename "$f")" || echo "DIFFERENT $(basename "$f")"; else echo "MISSING   $(basename "$f") (in release, not installed)"; fi
done
ls -l $APP/infra/zhost/watchdog.sh $APP/infra/zhost/backup.sh 2>&1 | awk '{print $1, $3":"$4, $NF}'
echo "-- backups: count, newest, encryption"
ls -1 /var/backups/sneakerstore 2>/dev/null | grep -cE '\.sha256$' | sed 's/^/sets: /'
ls -1 /var/backups/sneakerstore 2>/dev/null | grep -cE '\.gpg$' | sed 's/^/gpg files: /'
[[ -f $APP/secrets/backup-recipient.asc ]] && echo "backup recipient key: present" || echo "backup recipient key: absent (backups not encrypted)"

sec "R4 PostgreSQL access rules in effect"
docker exec -u postgres "$pg" psql -X -d sneakerstore -P pager=off -At -c "SELECT 'hba_file='||current_setting('hba_file'); SELECT 'listen_addresses='||current_setting('listen_addresses'); SELECT 'password_encryption='||current_setting('password_encryption'); SELECT 'ssl='||current_setting('ssl');" 2>&1
docker exec -u postgres "$pg" psql -X -d sneakerstore -P pager=off -c "SELECT line_number, type, database, user_name, address, netmask, auth_method FROM pg_hba_file_rules ORDER BY line_number;" 2>&1 | mask
echo "-- password hashes are SCRAM (count by prefix, no hashes printed)"
docker exec -u postgres "$pg" psql -X -d sneakerstore -At -c "SELECT rolname||': '||CASE WHEN rolpassword IS NULL THEN 'no password' WHEN rolpassword LIKE 'SCRAM-SHA-256%' THEN 'scram' ELSE 'other' END FROM pg_authid WHERE rolcanlogin ORDER BY 1;" 2>&1
echo "-- networks of the postgres container"
docker inspect "$pg" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}'
echo "-- host listeners on 5432: $(ss -Hltn 'sport = :5432' | wc -l)"

sec "R5 Fail2ban"
fail2ban-client version 2>&1 | head -1
for k in maxretry findtime bantime; do echo "sshd $k=$(fail2ban-client get sshd $k 2>&1)"; done
echo "sshd actions: $(fail2ban-client get sshd actions 2>&1 | tail -n +2 | tr -d '`|- ' | paste -sd' ')"
echo "sshd ignoreip: $(fail2ban-client get sshd ignoreip 2>&1 | tail -n +2 | mask | tr -d '`|- ' | paste -sd' ')"
for f in /etc/fail2ban/jail.d/*.local; do echo "-- $f"; grep -vE '^\s*(#|$)' "$f" | mask; done
echo "-- dry-run of the sshd filter (fail2ban-regex only tests, it never bans); TEST-NET address 203.0.113.7"
t="$(mktemp)"; d="$(date '+%b %e %H:%M:%S')"
for i in 1 2 3 4 5 6; do
  echo "$d $(hostname) sshd[4242$i]: Invalid user test$i from 203.0.113.7 port 5555$i"
  echo "$d $(hostname) sshd[4242$i]: Connection closed by invalid user test$i 203.0.113.7 port 5555$i [preauth]"
done > "$t"
fail2ban-regex "$t" /etc/fail2ban/filter.d/sshd.conf[mode=aggressive] 2>&1 | grep -E '^(Lines|Failregex):|matched|203\.0\.113\.7' | head -8
rm -f "$t"
echo "-- nftables table of fail2ban (rule count only)"
nft list tables 2>/dev/null | grep -i f2b || echo "no f2b table yet (created on first ban)"

sec "R6 extra public port 8404 (lab service, NOT changed)"
ss -Hltnp 'sport = :8404' 2>/dev/null | grep -oE 'users:\(\("[^"]+"' | sort -u | sed 's/users:((/process /'

sec "R7 configuration snapshot (no secrets)"
} > "$OUT" 2>&1

SNAP="$OUTD/prod-config-$ts.tgz"
inc=( "$APP/docker-compose.prod.yml" "$APP/release.env" "$APP/infra" )
[[ -f $APP/release.prev.env ]] && inc+=( "$APP/release.prev.env" )
for f in /etc/systemd/system/sneakerstore* /etc/sudoers.d/sneakerstore* /etc/fail2ban/jail.d/*sneakerstore* \
         /etc/ssh/sshd_config.d/*.conf /etc/docker/daemon.json; do
  [[ -e $f ]] && inc+=( "$f" )
done
tar --exclude='*.env.prod' --exclude='*/secrets*' --exclude='*.json' --exclude='*.pem' --exclude='*.key' \
    --exclude='*.asc' --exclude='*.gpg' -czf "$SNAP" "${inc[@]}" 2>/dev/null
chk="$(mktemp -d)"; tar -xzf "$SNAP" -C "$chk" 2>/dev/null
# Real secret formats only (a script that merely mentions a key name is not a secret).
hits="$(grep -rlIE 'BEGIN [A-Z ]*PRIVATE KEY|"TunnelSecret"[[:space:]]*:[[:space:]]*"[^"]+|^[[:space:]]*(POSTGRES_PASSWORD|JWT_SECRET|AUTH_SECRET|SMTP_PASS)=[^[:space:]$]{6,}|postgres(ql)?://[^:/@]+:[^@/$]{8,}@' "$chk" 2>/dev/null | sed "s#^$chk/##")"
rm -rf "$chk"
if [[ -n "$hits" ]]; then
  rm -f "$SNAP"; { echo "SNAPSHOT REMOVED: secret pattern found in:"; echo "$hits" | sed 's/^/  /'; } >> "$OUT"
else
  tar -tzvf "$SNAP" | awk '{print $1, $3, $6}' > "$OUTD/prod-config-$ts.list"
  sha256sum "$SNAP" > "$OUTD/prod-config-$ts.sha256"
  echo "snapshot $SNAP $(wc -l < "$OUTD/prod-config-$ts.list") entries, $(du -k "$SNAP" | cut -f1) KiB" >> "$OUT"
fi
chown "$U:$U" "$OUT" "$OUTD"/prod-config-$ts.* 2>/dev/null || true
echo "saved $OUT"; ls -l "$OUTD"/prod-config-$ts.* 2>/dev/null
