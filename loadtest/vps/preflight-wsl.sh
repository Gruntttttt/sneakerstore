#!/usr/bin/env bash
# Read-only WSL audit. sudo authentication uses the operator's terminal.
set -euo pipefail
umask 077

repo=$(git rev-parse --show-toplevel)
: "${P7_VPS_SSH_TARGET:?Set the existing VPS SSH destination}"
: "${P7_SSH_IDENTITY:?Set the existing WSL SSH private-key path}"
test -r "$P7_SSH_IDENTITY"
grep -qi microsoft /proc/sys/kernel/osrelease

if [[ $# == 1 && $1 == --cpu-only ]]; then
    # Independent diagnostic. Stream the candidate without sudo or a VPS file change.
    exec ssh -T -x -a -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
        -o ConnectTimeout=5 -o ClearAllForwardings=yes -i "$P7_SSH_IDENTITY" -p 8686 \
        -- "$P7_VPS_SSH_TARGET" 'python3 -B -u - --cpu-only 5 3' \
        < "$repo/infra/zhost/monitoring/collect.py"
fi

expected=${1:?Provide a full release SHA or --cpu-only}
[[ $# == 1 && $expected =~ ^[a-f0-9]{40}$ ]]
: "${P5_NODE_EXPORTER_INSTANCE:?Set the existing Prometheus instance label}"
out="$HOME/.local/state/sneakerstore/p7-preflight"
mkdir -p "$out"
id="$(date -u +%Y%m%dT%H%M%SZ)-$$"

k6 version
python3 -B "$repo/loadtest/safety-controller.py" --check-windows
python3 -B - "$P5_NODE_EXPORTER_INSTANCE" <<'PY'
import json
import sys
from urllib.parse import urlencode
from urllib.request import ProxyHandler, build_opener

selector = '{job="linux-vps",instance=' + json.dumps(sys.argv[1]) + '}'
opener = build_opener(ProxyHandler({}))

def query(expression):
    url = "http://127.0.0.1:9090/api/v1/query?" + urlencode({"query": expression})
    with opener.open(url, timeout=3) as response:
        body = json.load(response)
    if body["status"] != "success" or body["data"]["resultType"] != "vector":
        raise SystemExit("Prometheus telemetry query failed.")
    return body["data"]["result"]

freshness = {}
for name, metric in (
    ("shop", "sneakerstore_sample_unixtime"),
    ("nginx", "sneakerstore_nginx_sample_unixtime"),
):
    values = [float(row["value"][1]) for row in query("time() - " + metric + selector)]
    if len(values) != 1 or not -2 <= values[0] < 90:
        raise SystemExit(name + " collector is missing or stale.")
    freshness[name] = values[0]
scrape = [float(row["value"][1]) for row in query("node_textfile_scrape_error" + selector)]
if scrape != [0]:
    raise SystemExit("Node Exporter textfile scrape failed.")
alerts = {state: len(query('ALERTS{alertstate="' + state + '"}')) for state in ("pending", "firing")}
print(json.dumps({"collector_age_s": freshness, "prometheus_active_alerts": alerts}))
if any(alerts.values()):
    raise SystemExit("Active Prometheus alerts require review before a workload.")
PY
python3 -B "$repo/loadtest/safety-controller.py" --check-telemetry --sudo-telemetry \
  --ssh "$P7_VPS_SSH_TARGET" --ssh-port 8686 --identity "$P7_SSH_IDENTITY" \
  --release "$expected" | tee "$out/$id.ndjson"
printf 'Preflight storage: %s/%s.ndjson\n' "$out" "$id"
