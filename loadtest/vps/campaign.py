#!/usr/bin/env python3
"""Prepare or lead one bounded, explicitly approved catalog campaign on WSL."""

import argparse
from datetime import datetime
import json
import math
import os
import re
from pathlib import Path
import signal
import subprocess
import sys
import time

from export import ROOT

STAGES = (("smoke", 1, 30), ("baseline", 2, 45), ("low", 3, 45), ("controlled", 4, 45))
BASE = Path.home() / ".local/state/sneakerstore"
RUNS = BASE / "p7-runs"
TOOLS = Path(__file__).resolve().parent
CONTROLLER = ROOT / "loadtest/safety-controller.py"
PYTHON = (sys.executable, "-B")


def approval_for(host, release, start, end):
    return dict(task="TASK-VPS-READ", approved=False, measurement_scope="VPS_ORIGIN_PERFORMANCE",
                monitoring_layout="windows", origin="http://127.0.0.1:18189", telemetry_host=host,
                telemetry_port=8686, release=release, commit=release, window_start=start, window_end=end,
                profiles=["prod-read"], stages=[stage for stage, _, _ in STAGES],
                max_vus=4, max_rps=4, max_duration_s=45,
                max_requests=sum(rate * length for _, rate, length in STAGES),
                cache_state="observe X-Cache and CF-Cache-Status", rate_limits="enabled; reject any HTTP 429",
                background="shared-VPS", dataset_id="production-readonly",
                lab_probes=["grafana", "kuma", "prometheus", "node_exporter"], docker_root="/var/lib/docker")


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def window(expected):
    timestamps = [datetime.fromisoformat(expected[key]) for key in ("window_start", "window_end")]
    if any(value.utcoffset() is None for value in timestamps):
        raise ValueError("campaign timestamps require a timezone")
    opens, closes = (value.timestamp() for value in timestamps)
    if not 600 <= closes - opens <= 900:
        raise ValueError("campaign window must be 10–15 minutes")
    return opens, closes


def prepare(expected, draft, prepared):
    opens, _ = window(expected)
    if time.time() >= opens:
        raise ValueError("prepare before the approved campaign window")
    BASE.mkdir(parents=True, exist_ok=True)
    if draft.exists():
        if read(draft) != expected:
            raise ValueError("existing draft does not match")
    else:
        with draft.open("x", encoding="utf-8") as output:
            json.dump(expected, output, indent=2)
            output.write("\n")
    subprocess.run(["bash", str(TOOLS / "preflight-wsl.sh"), expected["release"]], cwd=ROOT, check=True)
    checked = time.time()
    if checked >= opens:
        raise ValueError("WSL preflight did not finish before the campaign window")
    prepared.write_text(json.dumps(dict(release=expected["release"], finished_at=checked)) + "\n", encoding="utf-8")
    print(f"Draft remains unapproved: {draft}")


def controller_exit(command, deadline):
    """Let the controller finish its own abort/cleanup if the hard window expires."""
    old_handler = signal.signal(signal.SIGINT, lambda *_: None)
    try:
        with subprocess.Popen(command, cwd=ROOT, restore_signals=True) as child:
            try:
                return child.wait(timeout=max(0, deadline - time.time()))
            except subprocess.TimeoutExpired:
                child.send_signal(signal.SIGTERM)
                return child.wait()
    finally:
        signal.signal(signal.SIGINT, old_handler)


def report(run_dir, campaign, release, reports):
    if not (run_dir / "manifest.json").is_file():
        return
    subprocess.run([*PYTHON, str(TOOLS / "export_full.py"), "--release", release,
                    "--run", str(run_dir), "--out", str(reports)], check=True)
    subprocess.run([*PYTHON, str(TOOLS / "chart.py"), str(reports), campaign], check=True)


def reviewed(run_dir, rate, duration):
    manifest, summary = (read(run_dir / filename) for filename in ("manifest.json", "summary.json"))
    requests = rate * duration
    latency = summary["http_duration_ms"]
    return (
        manifest.get("state") == "COMPLETE"
        and manifest.get("recovery_state") == "VERIFIED"
        and summary.get("http_requests") == requests
        and summary.get("http_status", {}).get("2xx") == requests
        and summary.get("dropped_iterations") == 0
        and summary.get("error_rate") == 0
        and summary.get("http_requests_per_second", 0) >= rate * .95
        and all(type(latency.get(metric)) in (float, int) and math.isfinite(latency[metric])
                and 0 <= latency[metric] <= limit for metric, limit in (("p95", 250), ("p99", 500)))
    )


def check_stage_ready(expected, approved, closes, stage, duration):
    if read(approved) != dict(expected, approved=True):
        raise ValueError("approved campaign manifest changed during the session")
    if time.time() + duration + 65 >= closes:
        raise ValueError(f"not enough time for {stage}, preflight and cooldown within the approved window")


def run(expected, approved, identity, campaign, checkpoint):
    if not sys.stdin.isatty() or read(approved) != dict(expected, approved=True):
        raise ValueError("use a terminal and the exact campaign manifest, explicitly approved")
    opens, closes = window(expected)
    if time.time() >= closes:
        raise ValueError("campaign window expired")
    reports = BASE / "p7-results" / campaign
    prepared = read(checkpoint)
    if prepared.get("release") != expected["release"] or not 0 < prepared.get("finished_at", 0) < opens:
        raise ValueError("missing completed pre-window WSL audit for the approved release")
    if time.time() < opens:
        print(f"Waiting locally for {expected['window_start']}; Ctrl+C cancels.", flush=True)
    while time.time() < opens:
        time.sleep(min(1, max(0, opens - time.time())))
    files = [RUNS / f"{campaign}-{stage}" for stage, _, _ in STAGES]
    if any(path.exists() for path in files):
        raise ValueError("campaign already attempted; preserve the ledger and review evidence before any retry")
    marker = BASE / (campaign + ".attempted")
    with marker.open("x", encoding="utf-8") as stream:
        stream.write(datetime.now().astimezone().isoformat() + "\n")
    for position, ((stage, rate, length), run_dir) in enumerate(zip(STAGES, files), start=1):
        check_stage_ready(expected, approved, closes, stage, length)
        print(f"\n=== Stage {position}/{len(STAGES)}: {stage.upper()} ===", flush=True)
        args = [*PYTHON, str(CONTROLLER), "--sudo-telemetry", "--ssh", expected["telemetry_host"],
                "--ssh-port", str(expected["telemetry_port"]), "--identity", identity, "--approval", str(approved),
                "--profile", "prod-read", "--stage", stage, "--run-id", run_dir.name, "--confirm-stage-choice",
                "--vus", str(rate), "--rps", str(rate), "--duration", str(length), "--output", str(RUNS)]
        result = controller_exit(args, closes)
        report(run_dir, campaign, expected["release"], reports)
        if result != 0 or not reviewed(run_dir, rate, length):
            print(f"Campaign stopped at {stage}. No next stage or automatic retry. Reports: {reports}", file=sys.stderr)
            return result or 1
        print(f"{stage} completed, recovered and exported to {reports}.", flush=True)
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "run"))
    parser.add_argument("--campaign", required=True)
    parser.add_argument("--release", required=True)
    parser.add_argument("--start", required=True)
    parser.add_argument("--end", required=True)
    parser.add_argument("--approval", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    if not re.fullmatch(r"p7-[0-9]{8}-[0-9]{4}", args.campaign) or not re.fullmatch(r"[0-9a-f]{40}", args.release):
        parser.error("use a new p7-YYYYMMDD-HHMM campaign ID and a full release SHA")
    if args.action == "run" and args.approval is None:
        parser.error("run requires the exact approved manifest")
    host = os.environ.get("P7_VPS_SSH_TARGET")
    identity = os.environ.get("P7_SSH_IDENTITY")
    if not sys.platform.startswith("linux") or "microsoft" not in Path("/proc/sys/kernel/osrelease").read_text().lower():
        parser.error("this campaign requires Windows WSL")
    if not host or not os.environ.get("P5_NODE_EXPORTER_INSTANCE") or not identity or not Path(identity).is_file():
        parser.error("set the existing WSL SSH destination, exporter label and identity path")
    try:
        expected = approval_for(host, args.release, args.start, args.end)
        opens, _ = window(expected)
        from datetime import timedelta, timezone
        local_start = datetime.fromtimestamp(opens, timezone(timedelta(hours=7)))
        if args.campaign != local_start.strftime("p7-%Y%m%d-%H%M"):
            raise ValueError("campaign ID must match the UTC+7 start")
        draft = BASE / (args.campaign + ".draft.json")
        checkpoint = BASE / (args.campaign + ".preflight.json")
        if args.action == "prepare":
            prepare(expected, draft, checkpoint)
            return 0
        return run(expected, args.approval, identity, args.campaign, checkpoint)
    except (ValueError, OSError, KeyError, subprocess.CalledProcessError) as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    sys.exit(main())
