#!/usr/bin/env python3
"""SneakerStore P5 live demo (Mac/Windows WSL). Python 3 stdlib only.
Read-only: at most one public GET, one origin GET and one optional WebP GET.
SSH audit inspects configuration and metadata. HTTP probes can populate cache.
"""

import argparse
import base64
import getpass
import ipaddress
import json
import math
import os
import re
import shlex
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from grafana_rules import WINDOWS_JOB

REMOTE = r"""
set -uo pipefail
export LC_ALL=C
export SYSTEMD_PAGER=cat
# All log contents are summarized, never printed.
project=__PROJECT__
webp=__WEBP__
section(){ printf '\n===== %s =====\n' "$1"; }
section '5.1 VPS HOST - LIVE'
date -Is
uptime
free -m
df -h /
if ! command -v docker >/dev/null || ! docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
  echo '[NOT_VERIFIED] Docker access: use authorized sudo or correct SSH user.'
  can_docker=0
else
  can_docker=1
fi
find_service(){
  local service="$1" ids
  ids="$(docker ps --no-trunc --filter "label=com.docker.compose.project=$project" \
    --filter "label=com.docker.compose.service=$service" --format '{{.ID}}')" || return 1
  [[ "$ids" =~ ^[0-9a-f]{64}$ ]] || return 1
  printf '%s' "$ids"
}
gw='' pg=''
if [ "$can_docker" = 1 ]; then
  section '5.1 DOCKER HEALTH, RESTARTS AND OOM'
  for role in gateway frontend backend postgres; do
    id="$(find_service "$role")" || { echo "[NOT_VERIFIED] $role: no unique running Compose service"; continue; }
    echo "Service: $role"
    docker inspect --format 'name={{.Name}} state={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}not_configured{{end}} restarts={{.RestartCount}} oom={{.State.OOMKilled}}' "$id" ||
      echo "[NOT_VERIFIED] $role: container inspection failed."
    [ "$role" = gateway ] && gw="$id"
    [ "$role" = postgres ] && pg="$id"
  done
fi
section '5.2 NGINX ACCESS/ERROR LOG - AGGREGATES ONLY'
if [ -n "$gw" ] && command -v python3 >/dev/null; then
  docker logs --since 5m --tail 200 "$gw" 2>&1 | python3 -c '
import collections
import json
import re
import sys

codes = collections.Counter()
cache = collections.Counter()
n = errors = other = 0
cache_states = {"HIT", "MISS", "BYPASS", "EXPIRED", "STALE", "UPDATING", "REVALIDATED"}
for line in sys.stdin:
    n += 1
    try:
        row = json.loads(line)
    except ValueError:
        if re.search(r"\[(warn|error|crit|alert|emerg)\]", line):
            errors += 1
        else:
            other += 1
        continue
    code = row.get("s") if isinstance(row, dict) else None
    if type(code) is not int or not 100 <= code <= 599:
        other += 1
        continue
    codes[code] += 1
    cache_status = row.get("uc")
    if isinstance(cache_status, str) and cache_status in cache_states:
        cache[cache_status] += 1
print(f"log_lines={n} parsed_http={sum(codes.values())} nginx_warn_or_worse={errors} other={other}")
print("http_status_counts=" + json.dumps(dict(codes), sort_keys=True))
print("cache_counts=" + json.dumps(dict(cache), sort_keys=True))
if not codes:
    print("[NOT_VERIFIED] No parsed HTTP access samples in this bounded window.")
' || echo '[NOT_VERIFIED] Unable to read/parse Docker logs.'
else
  echo '[NOT_VERIFIED] Gateway or Python unavailable.'
fi
section '5.3 NGINX CONFIG - SELECTED DIRECTIVES FROM NGINX -T'
if [ -n "$gw" ]; then
  docker exec "$gw" nginx -T 2>&1 | awk '
  /^# configuration file / {file=$4; sub(/:$/, "", file); previous=""}
  $1 ~ /^(worker_processes|worker_connections|worker_rlimit_nofile|keepalive_timeout|keepalive|gzip|gzip_comp_level|gzip_min_length|gzip_vary|proxy_cache|proxy_cache_valid|limit_req_status)$/ ||
  ($1 == "location" && $0 ~ /images\/_v\//) {
    if (file != previous) {print file; previous=file}
    print
  }
  ' || echo '[NOT_VERIFIED] nginx -T did not complete.'
else echo '[NOT_VERIFIED] Gateway unavailable.'; fi
section '5.3 POSTGRESQL CONFIG - READ ONLY'
if [ -n "$pg" ]; then
  docker exec -u postgres -e 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=2000' \
    "$pg" psql -X -w -h /var/run/postgresql -U postgres -d postgres -v ON_ERROR_STOP=1 -P pager=off \
    -c "SELECT name, setting, coalesce(unit, '') AS unit FROM pg_settings WHERE name IN
        ('max_connections','shared_buffers','work_mem','maintenance_work_mem','effective_cache_size',
         'log_min_duration_statement','checkpoint_timeout','max_wal_size','max_parallel_workers','jit')
        ORDER BY name" 2>/dev/null || echo '[NOT_VERIFIED] PostgreSQL settings unavailable over the local socket.'
else echo '[NOT_VERIFIED] PostgreSQL unavailable.'; fi
section '5.4 CACHE / GZIP / WEBP - LIVE ORIGIN'
probe_headers(){
  local headers status
  headers="$(curl -q --noproxy '*' -sS --connect-timeout 3 --max-time 8 -D - -o /dev/null "$@" 2>/dev/null)" ||
    { echo '[NOT_VERIFIED] Origin header probe failed.'; return; }
  printf '%s\n' "$headers" | tr -d '\r' |
    grep -Ei '^(HTTP/|content-encoding:|content-type:|vary:|x-cache:|cache-control:|age:)'
  status="$(printf '%s\n' "$headers" | awk '/^HTTP\// {code=$2} END {print code}')"
  if [ "$status" != 200 ]; then echo '[CHECK] Expected origin HTTP 200.'; fi
}
if command -v curl >/dev/null; then
  echo 'Catalog: /api/products?limit=12'
  probe_headers -H 'Accept-Encoding: gzip' 'http://127.0.0.1:8188/api/products?limit=12'
  if [ -n "$webp" ]; then
    echo "WebP: $webp"
    probe_headers "http://127.0.0.1:8188$webp"
  else echo '[NOT_VERIFIED] WebP path not supplied; pass --webp-path with a known asset.'; fi
else echo '[NOT_VERIFIED] curl not installed.'; fi
section '5.5 LOG ROTATION AND RETENTION'
if [ "$can_docker" = 1 ]; then
  for role in gateway frontend backend postgres; do
    id="$(find_service "$role")" || continue
    printf '%s: ' "$role"
    docker inspect --format 'driver={{.HostConfig.LogConfig.Type}} max-size={{index .HostConfig.LogConfig.Config "max-size"}} max-file={{index .HostConfig.LogConfig.Config "max-file"}}' "$id" ||
      echo '[NOT_VERIFIED] Log driver inspection failed.'
  done
fi
systemctl is-active logrotate.timer 2>/dev/null || true
systemctl show logrotate.service -p Result -p ExecMainExitTimestamp 2>/dev/null || true
journalctl --disk-usage 2>/dev/null || echo '[NOT_VERIFIED] Journal disk usage unavailable.'
echo 'Config and historical timer status only; natural Docker segment rollover is not proven by this demo.'
section '5.6 SERVICE / PROCESS INVENTORY'
for svc in haproxy apache2 mysql; do
  printf '%s: ' "$svc"; systemctl is-active "$svc" 2>/dev/null || true
done
ps -eo comm,rss --sort=-rss | head -n 8
echo 'Read-only inventory complete. No service was stopped.'
"""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


OPENER = build_opener(ProxyHandler({}), NoRedirect())
results = []


def record(name, status, detail):
    results.append({"check": name, "status": status, "detail": detail})
    print(f"[{status}] {name}: {detail}", flush=True)


def fetch(url, headers=None, read_json=False):
    started = time.monotonic()
    try:
        with OPENER.open(
            Request(url, headers=headers or {}, method="GET"), timeout=6
        ) as response:
            data = json.loads(response.read(2_000_000)) if read_json else None
            return response.status, round((time.monotonic() - started) * 1000, 1), data
    except HTTPError as exc:
        return exc.code, round((time.monotonic() - started) * 1000, 1), None
    except (URLError, TimeoutError, OSError, ValueError):
        return None, round((time.monotonic() - started) * 1000, 1), None


def check_http(name, url):
    code, latency, _ = fetch(url)
    if code is None:
        record(name, "NOT_VERIFIED", f"no HTTP response after {latency} ms")
    else:
        record(name, "OK" if code == 200 else "CHECK", f"HTTP {code}; {latency} ms")


def prom_check(base, name, expr, unit="", expected=None, allowed_range=None):
    code, _, payload = fetch(
        base + "/api/v1/query?" + urlencode({"query": expr, "timeout": "4s"}),
        read_json=True,
    )
    if (
        code != 200
        or not isinstance(payload, dict)
        or payload.get("status") != "success"
    ):
        record(name, "NOT_VERIFIED", f"Prometheus query unavailable (HTTP {code})")
        return
    rows = payload.get("data", {}).get("result", [])
    if not rows:
        record(name, "NOT_VERIFIED", "empty vector")
        return
    details = []
    values = []
    for row in rows:
        try:
            value = float(row["value"][1])
            if not math.isfinite(value):
                continue
            values.append(value)
            label = row.get("metric", {})
            ident = " ".join(
                str(label.get(k, "")) for k in ("instance", "device") if label.get(k)
            )
            details.append(f"{ident}: {value:.2f}{unit}".strip(": "))
        except (ValueError, TypeError, KeyError, IndexError):
            continue
    if not values:
        record(name, "NOT_VERIFIED", "no finite value")
        return
    status = "OBSERVED"
    if expected is not None:
        status = "OK" if all(value == expected for value in values) else "CHECK"
    if allowed_range is not None:
        minimum, maximum = allowed_range
        status = (
            "OK" if all(minimum <= value < maximum for value in values) else "CHECK"
        )
    record(name, status, "; ".join(details[:12]))


def read_grafana_rules(base, user, token_file):
    if user:
        if not sys.stdin.isatty():
            record(
                "Grafana alert rules",
                "NOT_VERIFIED",
                "password entry needs an interactive terminal",
            )
            return
        password = getpass.getpass("Grafana password (hidden): ")
        auth = {
            "Authorization": "Basic "
            + base64.b64encode(f"{user}:{password}".encode()).decode()
        }
    elif token_file:
        try:
            token = token_file.expanduser().read_text().strip()
            if not token.isascii() or not token or any(c.isspace() for c in token):
                raise ValueError
        except (OSError, ValueError):
            record(
                "Grafana alert rules",
                "NOT_VERIFIED",
                "could not read a Grafana token from the supplied file",
            )
            return
        auth = {"Authorization": "Bearer " + token}
    else:
        record(
            "Grafana alert rules",
            "NOT_VERIFIED",
            "use --grafana-user or --grafana-token-file",
        )
        return

    code, _, data = fetch(base + "/api/prometheus/grafana/api/v1/rules", auth, True)
    groups = data.get("data", {}).get("groups", []) if isinstance(data, dict) else []
    rules = [rule for group in groups for rule in group.get("rules", [])]
    if code != 200 or not rules:
        record(
            "Grafana alert rules",
            "NOT_VERIFIED",
            f"scheduler HTTP {code}; no rules returned",
        )
        return
    healthy = sum(str(rule.get("health", "")).lower() == "ok" for rule in rules)
    record(
        "Alert rule evaluation",
        "OK" if healthy == len(rules) else "CHECK",
        f"{healthy}/{len(rules)} health=ok; snapshot only",
    )
    for rule in rules:
        print(
            f"  {str(rule.get('name', 'rule'))[:100]} health={rule.get('health', 'unknown')} "
            f"state={rule.get('state', 'unknown')}"
        )


def port_number(value):
    port = int(value)
    if not 1 <= port <= 65535:
        raise argparse.ArgumentTypeError("port must be between 1 and 65535")
    return port


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--monitor-host",
        default="127.0.0.1",
        help="Windows monitoring IP on Tailscale or WSL loopback",
    )
    parser.add_argument("--prometheus-port", type=port_number, default=9090)
    parser.add_argument("--grafana-port", type=port_number, default=3000)
    parser.add_argument("--kuma-port", type=port_number, default=13001)
    parser.add_argument("--job", default=WINDOWS_JOB)
    parser.add_argument(
        "--instance",
        default=os.environ.get("P5_NODE_EXPORTER_INSTANCE"),
        help="Exact VPS instance label; defaults to P5_NODE_EXPORTER_INSTANCE if set",
    )
    credentials = parser.add_mutually_exclusive_group()
    credentials.add_argument(
        "--grafana-user", help="Read-capable account; password prompted without echo"
    )
    credentials.add_argument(
        "--grafana-token-file",
        type=Path,
        help="File with an existing read-capable Grafana token",
    )
    parser.add_argument(
        "--ssh-target",
        help="Existing authorized user@VPS; SSH host key must already be trusted",
    )
    parser.add_argument("--ssh-port", type=port_number, default=8686)
    parser.add_argument("--ssh-key", help="Path to existing SSH key, if needed")
    parser.add_argument(
        "--sudo",
        action="store_true",
        help="Interactive sudo on VPS for privileged READ-ONLY audit",
    )
    parser.add_argument(
        "--compose-project",
        default="sneakerstore",
        help="Exact Docker Compose project label",
    )
    parser.add_argument(
        "--webp-path",
        default="",
        help="Known public WebP asset path on origin; optional",
    )
    parser.add_argument("--skip-public", action="store_true")
    args = parser.parse_args()
    try:
        ip = ipaddress.IPv4Address(args.monitor_host)
    except ValueError:
        parser.error("--monitor-host must be an IPv4 address")
    if (args.grafana_user or args.grafana_token_file) and not (
        ip.is_loopback or ip in ipaddress.ip_network("100.64.0.0/10")
    ):
        parser.error(
            "Grafana credential entry allowed only for loopback or Tailscale IPv4"
        )
    if args.ssh_target and not re.fullmatch(
        r"[A-Za-z0-9_.-]+@[A-Za-z0-9][A-Za-z0-9.-]*", args.ssh_target
    ):
        parser.error("--ssh-target must be user@host")
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", args.compose_project):
        parser.error("--compose-project must be a Docker Compose project name")
    if args.sudo and not args.ssh_target:
        parser.error("--sudo requires --ssh-target")
    if args.webp_path and not re.fullmatch(
        r"/images/_v/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+-[0-9]+\.[a-f0-9]{10}\.webp",
        args.webp_path,
    ):
        parser.error(
            "--webp-path must be a deployed versioned WebP path under /images/_v/"
        )
    print(
        "SNEAKERSTORE | P5 LIVE DEMO",
        datetime.now().astimezone().isoformat(timespec="seconds"),
    )
    print("Observed values only. No stress, no restart, no database changes.")
    prom = f"http://{ip}:{args.prometheus_port}"
    grafana = f"http://{ip}:{args.grafana_port}"
    kuma = f"http://{ip}:{args.kuma_port}"
    labels = "job=" + json.dumps(args.job, ensure_ascii=False)
    if args.instance:
        labels += ",instance=" + json.dumps(args.instance, ensure_ascii=False)
    sel = "{" + labels + "}"
    root = "{" + labels + ',mountpoint="/"}'
    eth = "{" + labels + ',device!~"lo|veth.*|br-.*|docker.*|loop.*"}'
    print("\n===== 5.1 LIVE MONITORING AND SERVICES =====")
    for name, url in (
        ("Prometheus ready", prom + "/-/ready"),
        ("Grafana health", grafana + "/api/health"),
        ("Kuma HTTP", kuma + "/"),
    ):
        check_http(name, url)
    if not args.skip_public:
        check_http("Public website", "https://sneakerstore.duonghieuduc.id.vn/")
    prom_check(prom, "Node Exporter up", f"up{sel}", expected=1)
    prom_check(
        prom,
        "Scrape sample age",
        f"time()-timestamp(up{sel})",
        " s",
        allowed_range=(0, 60),
    )
    prom_check(
        prom,
        "Host CPU busy",
        f'100*(1-avg by(instance)(rate(node_cpu_seconds_total{{{labels},mode="idle"}}[2m])))',
        "%",
    )
    prom_check(
        prom,
        "Host RAM used",
        f"100*(1-node_memory_MemAvailable_bytes{sel}/node_memory_MemTotal_bytes{sel})",
        "%",
    )
    prom_check(
        prom, "Available RAM", f"node_memory_MemAvailable_bytes{sel}/1048576", " MiB"
    )
    prom_check(
        prom,
        "Root disk used",
        f"100*(1-node_filesystem_avail_bytes{root}/node_filesystem_size_bytes{root})",
        "%",
    )
    prom_check(
        prom,
        "Network RX",
        f"rate(node_network_receive_bytes_total{eth}[2m])*8/1000",
        " kbit/s",
    )
    prom_check(
        prom,
        "Network TX",
        f"rate(node_network_transmit_bytes_total{eth}[2m])*8/1000",
        " kbit/s",
    )
    prom_check(prom, "Load average", f"node_load1{sel}")
    prom_check(
        prom, "Textfile scrape errors", f"node_textfile_scrape_error{sel}", expected=0
    )
    for name, metric in (
        ("Shop", "sneakerstore_sample_unixtime"),
        ("Nginx", "sneakerstore_nginx_sample_unixtime"),
    ):
        prom_check(
            prom,
            f"{name} collector sample age",
            f"time()-{metric}{sel}",
            " s",
            allowed_range=(-2, 90),
        )
    print("\n===== GRAFANA ALERT SCHEDULER =====")
    read_grafana_rules(grafana, args.grafana_user, args.grafana_token_file)
    print(
        "Kuma HTTP availability does not prove every monitor UP; scheduler health does not prove Telegram delivery."
    )
    print("\n===== VPS READ-ONLY AUDIT (REQ-5.1–5.6) =====")
    if args.ssh_target:
        script = REMOTE.replace(
            "__PROJECT__", shlex.quote(args.compose_project)
        ).replace("__WEBP__", shlex.quote(args.webp_path))
        remote = ("sudo " if args.sudo else "") + "bash -c " + shlex.quote(script)
        cmd = [
            "ssh",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "ConnectTimeout=5",
            "-o",
            "ClearAllForwardings=yes",
            "-o",
            "ForwardAgent=no",
            "-p",
            str(args.ssh_port),
        ]
        if args.ssh_key:
            cmd += ["-i", args.ssh_key, "-o", "IdentitiesOnly=yes"]
        cmd += ["-t"] if args.sudo else ["-T", "-o", "BatchMode=yes"]
        cmd += ["--", args.ssh_target, remote]
        sys.stdout.flush()
        try:
            rc = subprocess.run(cmd, check=False).returncode
            record(
                "SSH audit execution",
                "OBSERVED" if rc == 0 else "CHECK",
                f"exit={rc}; read individual checks above",
            )
        except (OSError, KeyboardInterrupt):
            record("SSH audit execution", "NOT_VERIFIED", "unavailable or interrupted")
    else:
        record(
            "SSH audit execution",
            "NOT_VERIFIED",
            "supply --ssh-target and optional --sudo",
        )
    print("\n===== HTTP / PROMETHEUS / SSH EXECUTION SUMMARY =====")
    for status in ("OK", "OBSERVED", "CHECK", "NOT_VERIFIED"):
        print(f"{status}: {sum(r['status']==status for r in results)}")
    print(
        "Do not interpret this snapshot as a benchmark, full alert lifecycle, or new P5 acceptance verdict."
    )


if __name__ == "__main__":
    main()
