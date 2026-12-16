#!/bin/bash
# P5 part 3, third READ-ONLY round: who reaches this VPS over SSH and how, so that the Fail2ban (3.3) and
# root-login (3.2) changes keep every team member's access. Also the secrets view of the running shop (3.7).
# Changes nothing. Output holds tailnet IPs, device names and key comments: keep it internal (the report
# quotes it masked).
#   sudo bash p5-check3.sh   -> /home/<sudo user>/ss-perf/p5-check3-<UTC>.txt
set -u
U="${SUDO_USER:-ssadmin}"; OUTD="$(getent passwd "$U" | cut -d: -f6)/ss-perf"; mkdir -p "$OUTD"
ts="$(date -u +%Y%m%dT%H%M%SZ)"; OUT="$OUTD/p5-check3-$ts.txt"
sec() { printf '\n==== %s\n' "$*"; }
ctr() { docker ps -q --filter label=com.docker.compose.project=sneakerstore --filter "label=com.docker.compose.service=$1"; }
LOG="$(mktemp)"; trap 'rm -f "$LOG"' EXIT
# 30 days of sshd messages with ISO timestamps, from the journal only (auth.log holds the same events: reading
# both would count every login twice).
journalctl -u ssh -u sshd --since -30d --no-pager -o short-iso 2>/dev/null > "$LOG"
# Source address of a line = the field just before "port" (works for every sshd message form).
srcip='{ ip=""; for(i=2;i<=NF;i++) if($i=="port") { ip=$(i-1); break } }'
{
echo "P5 check round 3 (read-only) $(date -Is) host $(hostname)"
echo "sshd log lines considered: $(wc -l < "$LOG") (journal since $(journalctl -u ssh --no-pager -o short-iso 2>/dev/null | head -1 | cut -c1-25))"

sec "S1 successful SSH logins, last 30 days: user | method | source | key | count | first | last"
grep -E 'Accepted [a-z-]+ for ' "$LOG" | awk '
  { ts=$1; for(i=1;i<=NF;i++){ if($i=="Accepted"){m=$(i+1); u=$(i+3); ip=$(i+5)} if($i ~ /^SHA256:/) fp=$i; if($i ~ /^(RSA|ED25519|ECDSA)$/) kt=$i }
    k=u" | "m" | "ip" | "(m=="publickey"? kt" "substr(fp,1,20) : "-"); n[k]++; if(!(k in f)) f[k]=ts; l[k]=ts; fp=""; kt="" }
  END { for(k in n) printf "%s | %d | %s | %s\n", k, n[k], substr(f[k],1,16), substr(l[k],1,16) }' | sort

sec "S2 authorized keys per account (type, fingerprint, comment)"
for h in /root $(getent passwd | awk -F: '$3>=1000 && $3<65534 {print $6}'); do
  f="$h/.ssh/authorized_keys"; [[ -f $f ]] || continue
  echo "-- $f ($(stat -c '%U %a' "$f"))"
  ssh-keygen -lf "$f" 2>/dev/null | awk '{c=""; for(i=3;i<NF;i++) c=c" "$i; print "  " $NF " " $2 " comment:" c}'
done

sec "S3 tailnet devices seen in S1 (tailscale status)"
ips="$(grep -oE 'Accepted [a-z-]+ for [^ ]+ from [0-9a-f.:]+' "$LOG" | awk '{print $NF}' | sort -u)"
for ip in $ips; do
  line="$(tailscale status 2>/dev/null | awk -v ip="$ip" '$1==ip {print $2, $3, $4}')"
  echo "$ip -> ${line:-not in the current tailnet list}"
done
echo "-- this VPS: $(tailscale ip -4 2>/dev/null | head -1)"

sec "S4 failed or aborted SSH attempts, last 30 days, by source (what Fail2ban would count)"
echo "normal mode counts e.g. 'Invalid user', 'Failed password', 'authentication failure'; aggressive adds preauth disconnects"
echo "-- normal-mode events by source"
grep -E 'Invalid user|Failed password|authentication failure|maximum authentication attempts' "$LOG" | awk "$srcip"' ip!="" {print ip}' | sort | uniq -c | sort -rn | head -20
echo "-- aggressive-only events (failed publickey, preauth disconnects) by source"
grep -E 'Failed publickey|Connection closed by (authenticating|invalid) user|Disconnected from (authenticating|invalid) user' "$LOG" | awk "$srcip"' ip!="" {print ip}' | sort | uniq -c | sort -rn | head -20
echo "-- per day (all sources)"
grep -E 'Invalid user|Failed (password|publickey)|authentication failure|maximum authentication attempts' "$LOG" | cut -c1-10 | sort | uniq -c | tail -15
echo "-- worst 10-minute window per source in normal mode (fail2ban: maxretry 5 / findtime 10m)"
grep -E 'Invalid user|Failed password|authentication failure|maximum authentication attempts' "$LOG" | awk '
  { split($1,a,"T"); split(substr(a[2],1,8),t,":"); d=a[1]; s=t[1]*3600+t[2]*60+t[3];
    ip=""; for(i=2;i<=NF;i++) if($i=="port") { ip=$(i-1); break } if(ip=="") next; key=ip" "d; ev[key]=ev[key]" "s }
  END { for(k in ev){ n=split(substr(ev[k],2),x," "); best=0; for(i=1;i<=n;i++){c=0; for(j=1;j<=n;j++) if(x[j]>=x[i] && x[j]<x[i]+600) c++; if(c>best) best=c} print best, k } }' | sort -rn | head -10

sec "S5 Fail2ban history, last 30 days"
journalctl -u fail2ban --since -30d --no-pager -o cat 2>/dev/null | grep -oE '\[sshd\] (Ban|Unban|Found)' | sort | uniq -c
journalctl -u fail2ban --since -30d --no-pager -o short-iso 2>/dev/null | grep -E '\[sshd\] Ban ' | tail -5
echo "-- jail file and its history"
stat -c '%y %U %n' /etc/fail2ban/jail.d/*.local 2>/dev/null
ls -la /etc/fail2ban/jail.d/

sec "S6 accounts able to log in, sudo members, root password"
getent passwd | awk -F: '$7 !~ /(nologin|false|sync)$/ {print $1, $3, $6, $7}'
echo "sudo group: $(getent group sudo | cut -d: -f4)"; echo "admin group: $(getent group admin 2>/dev/null | cut -d: -f4)"
ls /etc/sudoers.d/ 2>/dev/null | sed 's/^/sudoers.d: /'
passwd -S root | awk '{print "root password: " $2}'
echo "-- root crontab and system crons that call ssh/scp/rsync as root (file names only)"
crontab -l -u root 2>/dev/null | grep -cE 'ssh|scp|rsync' | sed 's/^/root crontab lines with ssh\/scp\/rsync: /'
grep -lE 'ssh |scp |rsync ' /etc/cron.d/* /etc/cron.daily/* 2>/dev/null | sed 's/^/cron file: /'

sec "S7 shop containers: secrets are files, environment carries no secret values (names only)"
for s in postgres backend frontend gateway cloudflared; do
  c="$(ctr $s)"; [[ -n "$c" ]] || continue
  echo "-- $s"
  docker inspect "$c" --format '{{range .Config.Env}}{{println .}}{{end}}' | awk -F= 'NF {v=substr($0, length($1)+2);
     flag=""; if ($1 ~ /(PASS|SECRET|TOKEN|KEY|DATABASE_URL)/ && $1 !~ /_FILE$/ && v!="") flag="  <-- secret-like name with a direct value";
     printf "  %s=<%d chars>%s\n", $1, length(v), flag}'
  docker exec "$c" sh -c 'ls /run/secrets 2>/dev/null' 2>/dev/null | sed 's/^/  secret file: /'
done
} > "$OUT" 2>&1
chown "$U:$U" "$OUT" 2>/dev/null || true
echo "saved $OUT"
