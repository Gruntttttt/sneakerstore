#!/usr/bin/env python3
"""Prepare or run the bounded Part 7 Origin supplement from Windows WSL."""

import argparse
import base64
from datetime import datetime, timedelta, timezone
import getpass
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import time
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from campaign import BASE, CONTROLLER, PYTHON, ROOT, RUNS, TOOLS, approval_for, controller_exit, read, reviewed
from export_full import read_csv

HISTORY = "p7-20261223-1520"
CASES = json.loads((ROOT / "loadtest/production-cases.json").read_text())
CATALOG = "/api/products?limit=12"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def audit_history(release):
    if not RUNS.is_dir():
        raise ValueError("the original WSL ledger directory must be available")
    known = RUNS / "p7-20261223-1430-controlled" / "manifest.json"
    if not known.is_file() or read(known).get("run_id") != known.parent.name:
        raise ValueError("restore or locate the original WSL run directory before inferring missing runs")
    audit = runpy.run_path(str(TOOLS / "ledger-audit.py"))["inspect"]
    ledger = audit(RUNS, HISTORY, [case["name"] for case in CASES.values()], product_suite=True)
    completed = set()
    for path, case in CASES.items():
        name = case["name"]
        record = ledger[name]
        if record["reservations"] > 1 or (record["manifest"] == "MISSING" and record["reservations"]):
            raise ValueError(f"{name}: reconcile ledger and artifacts before re-running")
        if record["manifest"] != "COMPLETE":
            continue
        run = RUNS / f"{HISTORY}-{name}"
        manifest, summary = (read(run / filename) for filename in ("manifest.json", "summary.json"))
        if (record["reservations"] != 1 or not reviewed(run, 1, 5)
                or manifest.get("release") != release or manifest.get("read_path") != path
                or summary.get("business_success_count") != 5):
            raise ValueError(f"{name}: review existing COMPLETE evidence before re-running")
        completed.add(name)
    return ledger, completed


def check_capacity_baseline(release):
    _, rows = read_csv(ROOT / "artifacts/performance/production/performance-results.csv")
    if not any(
        row["release"] == release and row["target"] == f"GET {CATALOG}"
        and row["measurement_scope"] == "VPS_ORIGIN_PERFORMANCE"
        and row["status"] == "PASS" and row["recovery_state"] == "VERIFIED"
        and row["rps"] == "4" and row["http2xx"] == "180"
        for row in rows
    ):
        raise ValueError("a recovered 4 req/s catalog run for this release is required")


def build_scope(args, host):
    ledger, completed = audit_history(args.release)
    rows = []
    if "products" in args.groups:
        for path, case in CASES.items():
            name = case["name"]
            if name not in completed:
                rows.append(("demo-safe", f"{name}-one", path, 1, 5))
            rows.append(("product-two", f"{name}-two", path, 2, 10))
    if "capacity" in args.groups:
        check_capacity_baseline(args.release)
        rows.append(("capacity-five", "catalog-five", CATALOG, 5, 45))

    stages = []
    for stage, suffix, path, rate, duration in rows:
        manifest = approval_for(host, args.release, args.start, args.end)
        manifest.update(stages=[stage], read_path=path, max_rps=rate, max_vus=rate,
                        max_duration_s=duration, max_requests=rate * duration, read_slo=True)
        stages.append({"run_id": f"{args.campaign}-{suffix}", "manifest": manifest})
    return dict(approved=False, campaign=args.campaign, product_ledger=ledger,
                max_requests=sum(entry["manifest"]["max_requests"] for entry in stages), stages=stages)


def write_new(path, payload):
    with path.open("x", encoding="utf-8") as output:
        json.dump(payload, output, indent=2)
        output.write("\n")


def export_runs(args, runs):
    command = [*PYTHON, str(TOOLS / "export_full.py"), "--release", args.release,
               "--out", str(BASE / "p7-results" / args.campaign)]
    for run in runs:
        command.extend(("--run", str(run)))
    if runs:
        subprocess.run(command, cwd=ROOT, check=True)


def check_grafana():
    password = getpass.getpass("Grafana admin password (local WSL): ")
    credentials = base64.b64encode(f"admin:{password}".encode()).decode()
    request = Request("http://127.0.0.1:3000/api/prometheus/grafana/api/v1/rules",
                      headers={"Authorization": "Basic " + credentials})
    with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=5) as response:
        groups = json.load(response)["data"]["groups"]
    rules = [rule for group in groups for rule in group["rules"]]
    if not rules or any(
        rule.get("health", "").lower() != "ok" or rule.get("state", "").lower() != "inactive"
        for rule in rules
    ):
        raise ValueError("Grafana scheduler needs review before workloads")
    print(f"Grafana scheduler: {len(rules)} rules healthy and inactive.", flush=True)


def run(args, scope, identity, directory, opens, closes):
    if not sys.stdin.isatty() or read(args.approval) != dict(scope, approved=True):
        raise ValueError("the combined scope must match an explicitly approved copy")
    checkpoint = read(directory / "preflight.json")
    if checkpoint.get("scope") != scope or not 0 < checkpoint["finished_at"] < opens:
        raise ValueError("pre-window WSL audit is missing for this scope")
    if time.time() < opens:
        print(f"Waiting locally for {args.start}; Ctrl+C cancels.", flush=True)
        while time.time() < opens:
            time.sleep(min(1, max(0, opens - time.time())))
    if time.time() >= closes or any((RUNS / entry["run_id"]).exists() for entry in scope["stages"]):
        raise ValueError("window expired or a stage was already attempted")
    check_grafana()
    write_new(directory / "attempted.json", {"started_at": datetime.now(timezone.utc).isoformat()})
    for entry in scope["stages"]:
        manifest = entry["manifest"]
        stage = manifest["stages"][0]
        rate, duration = manifest["max_rps"], manifest["max_duration_s"]
        run_id = entry["run_id"]
        if time.time() + duration + 65 >= closes or read(args.approval) != dict(scope, approved=True):
            raise ValueError("insufficient window or approval changed; remaining stages not attempted")
        child_approval = directory / f"{run_id}.approved.json"
        write_new(child_approval, dict(manifest, approved=True))
        result = controller_exit([
            *PYTHON, str(CONTROLLER), "--sudo-telemetry", "--ssh", manifest["telemetry_host"],
            "--ssh-port", str(manifest["telemetry_port"]), "--identity", identity,
            "--approval", str(child_approval), "--run-id", run_id, "--confirm-stage-choice",
            "--profile", "prod-read", "--stage", stage, "--vus", str(rate), "--rps", str(rate),
            "--duration", str(duration), "--output", str(RUNS),
        ], closes)
        run_dir = RUNS / run_id
        reports = BASE / "p7-results" / args.campaign
        if (run_dir / "manifest.json").is_file():
            export_runs(args, [run_dir])
        if result != 0 or not reviewed(run_dir, rate, duration):
            print(f"Stopped after {run_id}. Review evidence in {reports}.", file=sys.stderr)
            return result or 1
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "run"))
    parser.add_argument("--campaign", required=True)
    parser.add_argument("--release", required=True)
    parser.add_argument("--start", required=True)
    parser.add_argument("--end", required=True)
    parser.add_argument("--groups", nargs="+", choices=("products", "capacity"), required=True)
    parser.add_argument("--approval", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    kernel = Path("/proc/sys/kernel/osrelease")
    if not kernel.is_file() or "microsoft" not in kernel.read_text().lower():
        parser.error("use the WSL monitoring machine")
    host = os.environ.get("P7_VPS_SSH_TARGET", "")
    identity = os.environ.get("P7_SSH_IDENTITY", "")
    if not host or not Path(identity).is_file() or not os.environ.get("P5_NODE_EXPORTER_INSTANCE"):
        parser.error("set the existing WSL SSH target, identity and exporter instance")
    if args.action == "run" and args.approval is None:
        parser.error("run requires the combined approved manifest")
    start, end = (datetime.fromisoformat(value) for value in (args.start, args.end))
    local = timezone(timedelta(hours=7))
    if (start.utcoffset() is None or end.utcoffset() is None
            or not 600 <= (end - start).total_seconds() <= 1800
            or args.campaign != start.astimezone(local).strftime("p7-%Y%m%d-%H%M")
            or len(args.release) != 40 or any(char not in "0123456789abcdef" for char in args.release)
            or args.campaign == HISTORY):
        parser.error("supply a new campaign ID matching its UTC+7 start, full release SHA and a 10–30 minute window")
    opens, closes = start.timestamp(), end.timestamp()
    scope = build_scope(args, host)
    directory = BASE / f"{args.campaign}-supplement"
    if args.action == "run":
        return run(args, scope, identity, directory, opens, closes)
    if time.time() >= opens:
        raise ValueError("prepare before the requested window")
    directory.mkdir(parents=True, exist_ok=True)
    draft = directory / "draft.json"
    if draft.exists():
        if read(draft) != scope:
            raise ValueError("existing draft differs; use a new campaign window")
    else:
        write_new(draft, scope)
    print(f"Unapproved draft: {draft} ({scope['max_requests']} workload GETs)", flush=True)
    export_runs(args, [
        RUNS / f"{HISTORY}-{name}" for name, evidence in scope["product_ledger"].items()
        if evidence["manifest"] == "COMPLETE"
    ])
    subprocess.run(["bash", str(TOOLS / "preflight-wsl.sh"), args.release], cwd=ROOT, check=True)
    finished = time.time()
    if finished >= opens:
        raise ValueError("preflight did not finish before the window")
    write_new(directory / "preflight.json", {"finished_at": finished, "scope": scope})
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"Supplement stopped: {error}")
