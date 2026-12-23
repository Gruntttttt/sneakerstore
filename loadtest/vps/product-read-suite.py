#!/usr/bin/env python3
"""Run the approved 20-GET public product evidence suite from Windows WSL."""

from datetime import datetime
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

from campaign import BASE, CONTROLLER, PYTHON, ROOT, RUNS, TOOLS, controller_exit, read, reviewed

CASES = json.loads((ROOT / "loadtest/production-cases.json").read_text())
WINDOW_START = "2026-12-23T15:20:00+07:00"
WINDOW_END = "2026-12-23T15:35:00+07:00"
RELEASE = "9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73"
SUITE = "p7-20261223-1520"
REPORTS = BASE / "p7-results" / SUITE


def approved_cases(root, host):
    manifests = []
    for url, case in CASES.items():
        run_id = SUITE + "-" + case["name"]
        draft = root / f"{run_id}.draft.json"
        approved = root / f"{run_id}.approved.json"
        subprocess.run([
            *PYTHON, str(CONTROLLER), "--prepare-production", str(draft), "--ssh", host,
            "--ssh-port", "8686", "--plan", "demo-safe", "--read-path", url,
            "--window-start", WINDOW_START, "--window-end", WINDOW_END,
            "--release", RELEASE,
        ], cwd=ROOT, check=True)
        expected = read(draft)
        if (expected["approved"] is not False or expected["stages"] != ["demo-safe"]
                or expected["max_requests"] != 5 or expected["read_path"] != url
                or expected["measurement_scope"] != "VPS_ORIGIN_PERFORMANCE"
                or expected["release"] != RELEASE or expected["window_start"] != WINDOW_START
                or expected["window_end"] != WINDOW_END):
            raise ValueError("Scope did not match the operator-approved product case")
        with approved.open("x", encoding="utf-8") as output:
            json.dump(dict(expected, approved=True), output, indent=2)
            output.write("\n")
        manifests.append((run_id, approved, dict(expected, approved=True)))
    return manifests


def main():
    os.umask(0o077)
    if sys.argv != [sys.argv[0], "--run-approved-20-get"] or not sys.stdin.isatty():
        raise ValueError("Use the exact approved product suite command in an interactive terminal")
    if not sys.platform.startswith("linux") or "microsoft" not in Path("/proc/sys/kernel/osrelease").read_text().lower():
        raise ValueError("This suite requires Windows WSL")
    host = os.environ.get("P7_VPS_SSH_TARGET", "")
    identity = os.environ.get("P7_SSH_IDENTITY", "")
    if not re.fullmatch(r"[\w.-]+@[\w.-]+", host) or not Path(identity).is_file() or not os.environ.get("P5_NODE_EXPORTER_INSTANCE"):
        raise ValueError("Set the existing WSL SSH destination, identity and exporter instance")
    opens, closes = (datetime.fromisoformat(value).timestamp() for value in (WINDOW_START, WINDOW_END))
    if time.time() >= opens or len(CASES) != 4:
        raise ValueError("Prepare before the approved window. This suite covers exactly four cases.")
    BASE.mkdir(parents=True, exist_ok=True)
    attempts = BASE / f"{SUITE}.approvals"
    attempts.mkdir(mode=0o700)
    subprocess.run(["bash", str(TOOLS / "preflight-wsl.sh"), RELEASE], cwd=ROOT, check=True)
    if time.time() >= opens:
        raise ValueError("The pre-window audit did not finish in time")
    manifests = approved_cases(attempts, host)
    if any((RUNS / run_id).exists() for run_id, _, _ in manifests):
        raise ValueError("Campaign was already attempted")
    for run_id, approved, expected in manifests:
        if read(approved) != expected or time.time() + 70 >= closes:
            raise ValueError("The approved manifest changed or the window is too short")
        directory = RUNS / run_id
        code = controller_exit([
            *PYTHON, str(CONTROLLER), "--ssh", host, "--ssh-port", "8686", "--identity", identity,
            "--sudo-telemetry", "--wait-for-window", "--approval", str(approved), "--profile", "prod-read",
            "--stage", "demo-safe", "--run-id", run_id, "--confirm-stage-choice",
            "--vus", "1", "--rps", "1", "--duration", "5", "--output", str(RUNS),
        ], closes)
        if (directory / "manifest.json").is_file():
            subprocess.run([
                *PYTHON, str(TOOLS / "export_full.py"), "--release", RELEASE,
                "--run", str(directory), "--out", str(REPORTS),
            ], cwd=ROOT, check=True)
        if code != 0 or not reviewed(directory, 1, 5):
            print(f"Stopped at {run_id}; evidence: {REPORTS}", file=sys.stderr)
            return code or 1
    print(f"Filtered CSV results: {REPORTS}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"Product suite stopped: {error}")
