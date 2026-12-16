#!/bin/bash
# P5 phase 2-3 acceptance evidence on the real VPS + snapshot of the shop's production configuration.
# READ-ONLY: changes nothing, restarts nothing, never touches the labs.
#   sudo bash p5-evidence-collect.sh
# Writes to /home/<sudo user>/ss-perf/:
#   p5-evidence-<UTC>.txt      report, one section per checklist criterion (docs/p5/CHECKLIST_NGHIEM_THU_P5.md)
#   prod-config-<UTC>.tgz      shop configuration WITHOUT secrets (.env.prod, secrets/, keys, tunnel JSON excluded),
#   prod-config-<UTC>.sha256   and its checksum list
# Never printed: secret values, banned/attacking IPs, client IPs, cookies, tokens, password hashes.
set -u
U="${SUDO_USER:-ssadmin}"; OUTD="$(getent passwd "$U" | cut -d: -f6)/ss-perf"; mkdir -p "$OUTD"
ts="$(date -u +%Y%m%dT%H%M%SZ)"; OUT="$OUTD/p5-evidence-$ts.txt"
APP=/opt/sneakerstore
P="docker compose -p sneakerstore --env-file $APP/.env.prod --env-file $APP/release.env -f $APP/docker-compose.prod.yml"
sec() { printf '\n==== %s\n' "$*"; }
ctr() { docker ps -q --filter label=com.docker.compose.project=sneakerstore --filter "label=com.docker.compose.service=$1"; }
mask() { sed -E 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/x.x.x.x/g'; }
{
echo "P5 evidence (read-only) $(date -Is) host $(hostname) kernel $(uname -r)"

sec "C1 containers and Compose: release, digests, limits, users, read-only, capabilities"
grep -E '^(APP_VERSION|[A-Z_]*IMAGE)=' $APP/release.env
$P ps --format 'table {{.Service}}\t{{.Image}}\t{{.Status}}' 2>&1
for s in postgres backend frontend gateway cloudflared; do
  c="$(ctr $s)"; [[ -n "$c" ]] || { echo "$s: not running"; continue; }
  docker inspect "$c" --format "$s: image={{.Image}} user={{.Config.User}} ro={{.HostConfig.ReadonlyRootfs}} mem={{.HostConfig.Memory}} cpus={{.HostConfig.NanoCpus}} cgroup={{.HostConfig.CgroupParent}} capdrop={{.HostConfig.CapDrop}} capadd={{.HostConfig.CapAdd}} secopt={{.HostConfig.SecurityOpt}} restart={{.HostConfig.RestartPolicy.Name}} log={{.HostConfig.LogConfig.Config}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} restarts={{.RestartCount}}"
done
systemctl show sneakerstore.slice -p MemoryMax -p MemorySwapMax -p CPUQuotaPerSecUSec -p ActiveState

sec "C2 reverse proxy: listeners, nginx -t, published ports"
gw="$(ctr gateway)"; docker exec "$gw" nginx -t 2>&1 | tail -2
docker exec "$gw" nginx -T 2>/dev/null | grep -nE '^\s*(listen|server_name|limit_req_zone|limit_req |limit_conn|set_real_ip_from|real_ip_header|client_max_body_size|proxy_cache_path|keepalive_timeout|max_conns|server frontend|server backend|return 444)' | sed 's/^/  /' | head -60
docker ps --filter label=com.docker.compose.project=sneakerstore --format '{{.Names}} ports={{.Ports}}'

sec "C3 DNS and Cloudflare Tunnel (no credentials)"
cf="$(ctr cloudflared)"; [[ -n "$cf" ]] && docker inspect "$cf" --format 'cloudflared cmd={{.Config.Cmd}} status={{.State.Status}} started={{.State.StartedAt}}'
for f in $APP/infra/cloudflared/config.yml; do [[ -r $f ]] && { echo "-- $f"; grep -vE 'credentials|secret|token' "$f"; }; done
docker logs --since 24h "$cf" 2>&1 | grep -E 'Registered tunnel connection|Unregistered|ERR' | mask | tail -8
getent hosts sneakerstore.duonghieuduc.id.vn | awk '{print "DNS (host resolver): " $1}'
systemctl is-active cloudflared 2>/dev/null | sed 's/^/lab tunnel unit cloudflared (not touched): /'

sec "C4 HTTPS at origin: certbot / certificates present for the shop (public certificate checked from the PC)"
$P ps -a --format '{{.Service}} {{.Status}}' 2>/dev/null | grep -i cert || echo "no certbot container (tls profile not used)"
for v in $(docker volume ls -q --filter label=com.docker.compose.project=sneakerstore); do
  mp="$(docker volume inspect "$v" --format '{{.Mountpoint}}')"
  find "$mp" -name 'cert*.pem' -o -name 'fullchain*.pem' 2>/dev/null | head -3 | while read -r pem; do
    echo "$v: $(openssl x509 -in "$pem" -noout -subject -issuer -enddate 2>/dev/null | tr '\n' ' ')"; done
done
echo "volumes: $(docker volume ls -q --filter label=com.docker.compose.project=sneakerstore | tr '\n' ' ')"

sec "C5 autostart and recovery: docker enabled, shop timers, guard/watchdog journal"
systemctl is-enabled docker containerd 2>&1 | paste -sd' '
systemctl list-unit-files 'sneakerstore*' --no-pager 2>&1 | grep -E 'sneakerstore'
systemctl list-timers --all --no-pager 2>&1 | grep -E 'sneakerstore' | sed -E 's/ +/ /g'
for u in sneakerstore-guard sneakerstore-watchdog sneakerstore-backup; do
  echo "-- $u: $(systemctl show $u.service -p Result -p ExecMainExitTimestamp -p NRestarts | paste -sd' ')"
  journalctl -u $u.service --since '-24h' --no-pager -o short-iso 2>/dev/null | grep -vE 'Started|Finished|Starting|Deactivated|Consumed' | mask | tail -5
done
ls -l /var/lib/sneakerstore/guard.stopped 2>&1 | head -1

sec "C6 deploy and rollback: run history, manifests kept, images kept"
ls -1t /var/lib/sneakerstore/deploy/*.rc 2>/dev/null | head -8 | while read -r f; do echo "$(basename "$f" .rc) rc=$(cat "$f")"; done
echo "-- release.prev.env"; grep -E '^(APP_VERSION|FRONTEND_IMAGE)=' $APP/release.prev.env 2>&1
docker image ls --digests --format '{{.Repository}} {{.Digest}} {{.Size}}' | grep sneakerstore-
id ssdeploy 2>&1; [[ -r /etc/sudoers.d/sneakerstore-deploy ]] && { echo "-- /etc/sudoers.d/sneakerstore-deploy"; grep -v '^#' /etc/sudoers.d/sneakerstore-deploy; }

sec "C7 UFW and ports (listening sockets, firewall)"
ufw status verbose 2>&1 | head -40
ss -tlnH | awk '{print $4}' | sort -u | paste -sd' '
for p in 8188 4000 5432 3000 9090 3001; do ss -tlnH "sport = :$p" | awk -v p=$p '{print "port " p " bound on " $4}'; done

sec "C8 SSH, sudo, root login"
sshd -T 2>/dev/null | grep -E '^(port|permitrootlogin|passwordauthentication|kbdinteractiveauthentication|pubkeyauthentication|maxauthtries|x11forwarding|allowusers|allowgroups|authenticationmethods) '
ls -l /etc/ssh/sshd_config.d/ 2>&1
id ssadmin; sudo -l -U ssadmin 2>&1 | tail -4
getent group sudo docker | cut -d: -f1,4

sec "C9 Fail2ban (counts only, no IP addresses)"
fail2ban-client status 2>&1 | head -5
fail2ban-client status sshd 2>&1 | grep -E 'Currently|Total|File list|Journal' | sed -E 's/(Banned IP list:).*/\1 <omitted>/'
ls -l /etc/fail2ban/jail.d/ 2>&1; [[ -r /etc/fail2ban/jail.d/sneakerstore-sshd.local ]] && grep -vE '^\s*#|ignoreip' /etc/fail2ban/jail.d/sneakerstore-sshd.local

sec "C10-C12 rate limit, WAF rules at origin, client IP (gateway access log, last 24 h, counts only)"
L="$(mktemp)"; docker logs --since 24h "$gw" 2>/dev/null | grep '^{"t"' > "$L"
python3 - "$L" <<'PY'
import json,sys,collections
rows=[]
for l in open(sys.argv[1]):
    try: rows.append(json.loads(l))
    except Exception: pass
print('requests 24h', len(rows))
print('status', dict(sorted(collections.Counter(r.get('s') for r in rows).items())))
print('limit_req status', dict(collections.Counter(r.get('lr') or '-' for r in rows)))
print('peer kinds (unix socket = via tunnel, else loopback/ops)', dict(collections.Counter('unix' if str(r.get('peer','')).startswith('unix') else ('127.0.0.1' if r.get('peer')=='127.0.0.1' else 'other') for r in rows)))
print('requests with a client ip different from peer (CF-Connecting-IP applied):', sum(1 for r in rows if r.get('ip') and r.get('ip')!=r.get('peer')))
for code in (403,405,413,429,444,503):
    sel=[r for r in rows if int(r.get('s',0))==code]
    if sel: print(code, len(sel), 'e.g.', sorted(collections.Counter((r.get('m'), r.get('u','').split('?')[0][:50]) for r in sel).items(), key=lambda x:-x[1])[:4])
PY
rm -f "$L"

sec "C13 PostgreSQL isolation and roles"
docker network ls --filter label=com.docker.compose.project=sneakerstore --format '{{.Name}}' | while read -r n; do echo "$n internal=$(docker network inspect "$n" --format '{{.Internal}}')"; done
pg="$(ctr postgres)"
docker exec -u postgres "$pg" psql -X -d sneakerstore -P pager=off -c "SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolbypassrls FROM pg_roles WHERE rolname !~ '^pg_' ORDER BY 1;" 2>&1
docker exec -u postgres "$pg" psql -X -d sneakerstore -P pager=off -At -c "SELECT 'db owner: '||pg_get_userbyid(datdba) FROM pg_database WHERE datname='sneakerstore'; SELECT 'tables owned by '||tableowner||': '||count(*) FROM pg_tables WHERE schemaname='public' GROUP BY tableowner; SELECT 'ss_app may create in public: '||has_schema_privilege('ss_app','public','CREATE');" 2>&1
docker exec "$pg" sh -c 'grep -vE "^\s*#|^\s*$" "$PGDATA/pg_hba.conf"' 2>&1 | mask

sec "C14 env, secrets and backups (names, owners, modes only; no values)"
stat -c '%A %U:%G %n' $APP/.env.prod $APP/secrets $APP/secrets/* 2>&1 | sed -E 's#(/secrets/).*#\1<name hidden>#' | sort | uniq -c
echo "keys in .env.prod: $(sed -n 's/^\([A-Z_][A-Z0-9_]*\)=.*/\1/p' $APP/.env.prod | paste -sd' ')"
ls -l /var/backups/sneakerstore 2>&1 | tail -6
last="$(ls -1dt /var/backups/sneakerstore/*/ 2>/dev/null | head -1)"; [[ -n "$last" ]] && { echo "-- newest backup $last"; ls -l "$last"; }
grep -E '^(BACKUP_|GPG|SS_BACKUP)' $APP/.env.prod 2>/dev/null | sed -E 's/=.*/=<set>/'
} > "$OUT" 2>&1

# Configuration snapshot: explicit include list, secrets excluded, then a guard grep over the archive.
SNAP="$OUTD/prod-config-$ts.tgz"
inc=( "$APP/docker-compose.prod.yml" "$APP/release.env" "$APP/infra" )
[[ -f $APP/release.prev.env ]] && inc+=( "$APP/release.prev.env" )
for f in /etc/systemd/system/sneakerstore* /etc/systemd/system/docker.service.d /etc/sudoers.d/sneakerstore-deploy \
         /etc/fail2ban/jail.d/sneakerstore-sshd.local /etc/ssh/sshd_config.d/10-sneakerstore-hardening.conf; do
  [[ -e $f ]] && inc+=( "$f" )
done
tar --exclude='*.env.prod' --exclude='*/secrets*' --exclude='*.json' --exclude='*.pem' --exclude='*.key' \
    --exclude='*.asc' --exclude='*.gpg' -czf "$SNAP" "${inc[@]}" 2>>"$OUT"
if tar -xzOf "$SNAP" 2>/dev/null | grep -qE 'PRIVATE KEY|^POSTGRES_PASSWORD=.+|^JWT_SECRET=.+|TunnelSecret'; then
  rm -f "$SNAP"; echo "SNAPSHOT REMOVED: secret pattern found" >> "$OUT"
else
  tar -tzvf "$SNAP" | awk '{print $1, $3, $6}' > "$OUTD/prod-config-$ts.list"
  sha256sum "$SNAP" > "$OUTD/prod-config-$ts.sha256"
  echo "snapshot $SNAP $(wc -l < "$OUTD/prod-config-$ts.list") entries" >> "$OUT"
fi
chown "$U:$U" "$OUT" "$OUTD"/prod-config-$ts.* 2>/dev/null || true
echo "saved $OUT"; ls -l "$OUTD"/prod-config-$ts.* 2>/dev/null
