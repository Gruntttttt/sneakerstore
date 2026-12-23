#!/usr/bin/env python3
"""Build the production-only Part 7 deliverables from recorded evidence."""

import argparse
import csv
import json
import math
from pathlib import Path
import tempfile
import time

from export import ORIGINS, PERF, STATES, TELEMETRY, consume, evidence, write_csv

RESULTS_NAME = "performance-results.csv"
TELEMETRY_NAME = "telemetry.csv"
AB_NAME = "before-after.csv"
LIMIT_NAME = "rate-limit-results.csv"
HISTORY_NAME = "p7-vps-historical-context.json"
AB_FIELDS = """
comparison_id evidence_kind before_run after_run environment release before_release after_release
measurement_scope target workload vus configured_req_s
before_started_at_vn after_started_at_vn before_status after_status
duration_s before_configuration after_configuration conditions_ref metric unit before_value after_value
before_samples after_samples before_requests after_requests
before_throughput_req_s after_throughput_req_s before_p95_ms after_p95_ms before_p99_ms after_p99_ms
before_error_rate after_error_rate before_cpu_avg_pct after_cpu_avg_pct
before_mem_available_min_mib after_mem_available_min_mib
""".split()
LIMIT_FIELDS = """
observation_id environment release measurement_scope target workload status layer mode observation_date_utc
start_utc end_utc request_count http429 run_id evidence_ref notes
""".split()
AB_METRICS = {
    "requests": "request_count", "throughput_req_s": "req_s", "p95_ms": "p95_ms", "p99_ms": "p99_ms",
    "error_rate": "error_rate", "cpu_avg_pct": "host_cpu_avg_pct_in_workload",
    "mem_available_min_mib": "host_mem_available_min_mib_in_workload",
}


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        rows = list(reader)
    fields = reader.fieldnames
    if not fields or len(set(fields)) != len(fields) or any(None in row or None in row.values() for row in rows):
        raise ValueError(f"invalid CSV structure: {path.name}")
    return fields, rows


def production_row(row):
    if (row.get("measurement_scope") not in ORIGINS
            or row.get("environment") not in {"VPS Origin", "VPS Origin trước reset", "VPS E2E"}
            or (row["environment"] == "VPS E2E") != (row["measurement_scope"] == "PRODUCTION_E2E_PERFORMANCE")
            or not row.get("release") or not row.get("source")):
        raise ValueError("the full report only accepts traceable VPS observations")


def await_terminal(run_dir, seconds):
    """Wait for the controller's finalized manifest without launching traffic."""
    deadline = time.monotonic() + seconds
    manifest = run_dir / "manifest.json"
    while time.monotonic() < deadline:
        try:
            state = json.loads(manifest.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError):
            state = {}
        if state.get("state") in STATES and state.get("finished_at"):
            return
        time.sleep(min(1, max(0, deadline - time.monotonic())))
    raise ValueError(f"terminal production manifest was not observed for {run_dir.name}")


def comparables(inputs, runs):
    found = set()
    for path in inputs:
        for pair in read_csv(path)[1]:
            key = pair["comparison_id"]
            before, after = (runs[pair[name]] for name in ("before_run", "after_run"))
            if (not key or key in found or before["run"] == after["run"]
                    or not pair["conditions_ref"]
                    or not pair["before_configuration"] or not pair["after_configuration"]
                    or pair["before_configuration"] == pair["after_configuration"]):
                raise ValueError("A/B requires two configurations and reviewed comparable conditions")
            match = ("environment", "release", "measurement_scope", "target", "profile", "vus", "rps", "duration_s")
            if (any(not before.get(name) or before[name] != after.get(name) for name in match)
                    or any(row.get("status") != "PASS" or row.get("recovery_state") != "VERIFIED"
                           for row in (before, after))):
                raise ValueError("A/B runs must match release, scope, route and load, and both must recover")
            found.add(key)
            result = {field: pair[field] for field in (
                "comparison_id", "before_run", "after_run", "before_configuration",
                "after_configuration", "conditions_ref")}
            result.update({field: before[field] for field in match if field not in ("rps", "profile")})
            result["configured_req_s"] = before["rps"]
            result["workload"] = before["profile"]
            result["evidence_kind"] = "matched-k6"
            result["before_release"] = before["release"]
            result["after_release"] = after["release"]
            for side, row in (("before", before), ("after", after)):
                result.update({f"{side}_{field}": row.get(metric) for field, metric in AB_METRICS.items()})
                result[f"{side}_started_at_vn"] = row.get("workload_started_at_vn")
                result[f"{side}_status"] = row["status"]
            yield result


def rate_observations(inputs, runs):
    seen = set()
    for path in inputs:
        for row in read_csv(path)[1]:
            if (set(row) != set(LIMIT_FIELDS) or not row["observation_id"] or row["observation_id"] in seen
                    or row["measurement_scope"] not in ORIGINS or not row["release"]
                    or row["mode"] not in {"passive", "isolated-active"}
                    or row["layer"] not in {"nginx", "express", "cloudflare"}
                    or row["environment"] not in {"VPS Origin", "VPS E2E"}
                    or (row["environment"] == "VPS E2E") != (row["measurement_scope"] == "PRODUCTION_E2E_PERFORMANCE")
                    or not all(row[field] for field in ("start_utc", "end_utc", "target", "evidence_ref", "workload", "status"))
                    or not 0 <= int(row["http429"]) <= int(row["request_count"])):
                raise ValueError("rate-limiting rows require a real, bounded and attributed VPS observation")
            if row["mode"] == "isolated-active":
                run = runs[row["run_id"]]
                if (any(row[field] != run.get(field) for field in ("release", "measurement_scope", "target"))
                        or int(row["request_count"]) != int(run["request_count"])
                        or int(row["http429"]) != int(run["http429"])):
                    raise ValueError("active limiter observation does not match the recorded run")
            seen.add(row["observation_id"])
            yield row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", required=True, help="Production release assessed by the matrix")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--base-results", type=Path, default=PERF / "production" / RESULTS_NAME)
    parser.add_argument("--base-telemetry", type=Path, default=PERF / "production" / TELEMETRY_NAME)
    parser.add_argument("--run", type=Path, action="append", default=[])
    parser.add_argument("--await-terminal-s", type=int, default=0,
                        help="Wait for one approved runner's final manifest, then export")
    parser.add_argument("--comparison", type=Path, action="append", default=[])
    parser.add_argument("--rate-evidence", type=Path, action="append", default=[])
    args = parser.parse_args()

    fields, prior = read_csv(args.out / RESULTS_NAME if (args.out / RESULTS_NAME).is_file() else args.base_results)
    _, telemetry = read_csv(args.out / TELEMETRY_NAME if (args.out / TELEMETRY_NAME).is_file() else args.base_telemetry)
    runs = {row["run"]: row for row in prior}
    if len(runs) != len(prior):
        raise ValueError("duplicate VPS run ID")
    for row in prior:
        production_row(row)
        if row.get("status") not in {"PASS", "FAIL", "ABORTED"}:
            raise ValueError("planned rows cannot be included in the full VPS export")
    if args.await_terminal_s:
        if len(args.run) != 1 or not 1 <= args.await_terminal_s <= 7200:
            parser.error("--await-terminal-s requires one run directory and a timeout of 1–7200 seconds")
        await_terminal(args.run[0], args.await_terminal_s)
    imported = set()
    for path in args.run:
        manifest, summary, events, source, digest = evidence(None, path)
        if manifest.get("approved") is not True or manifest.get("task") != "TASK-VPS-READ":
            raise ValueError("raw input is not an approved production runner manifest")
        row, samples = consume(manifest, summary, events, source, digest)
        production_row(row)
        run_id = row["run"]
        if run_id in imported or (run_id in runs and runs[run_id].get("evidence_sha256") != digest):
            raise ValueError("run ID already refers to different evidence")
        imported.add(run_id)
        row["acceptance_status"] = {"PASS": "PASS_RUNTIME", "ABORTED": "PARTIAL"}.get(row["status"], row["status"])
        runs[run_id] = row
        telemetry = [r for r in telemetry if r["run"] != run_id] + samples
        fields = list(dict.fromkeys([*fields, *row]))
    keys = set()
    for sample in telemetry:
        production_row(sample)
        run = runs[sample["run"]]
        if any(sample[k] != run[k] for k in ("release", "measurement_scope")):
            raise ValueError("telemetry does not match its run")
        key = tuple(sample[k] for k in ("run", "timestamp_utc", "scope", "service"))
        if key in keys:
            raise ValueError("duplicate VPS telemetry identity")
        keys.add(key)

    ab = list(comparables(args.comparison, runs)) if args.comparison else (
        read_csv(args.out / AB_NAME if (args.out / AB_NAME).is_file() else PERF / "production" / AB_NAME)[1])
    limits = list(rate_observations(args.rate_evidence, runs)) if args.rate_evidence else (
        read_csv(args.out / LIMIT_NAME if (args.out / LIMIT_NAME).is_file() else PERF / "production" / LIMIT_NAME)[1])
    context = PERF / "evidence" / HISTORY_NAME
    if context.is_file():
        history = json.loads(context.read_text(encoding="utf-8"))
        ab = [r for r in ab if r.get("evidence_kind") != "historical-browser"] + history["before_after"]
        limits = [r for r in limits if r.get("mode") != "historical-active"] + history["rate_limiting"]
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out) as tmp:
        tmp = Path(tmp)
        telemetry_with_run = [
            dict(row, workload=runs[row["run"]].get("profile", ""), status=runs[row["run"]]["status"])
            for row in telemetry
        ]
        for name, header, rows in ((RESULTS_NAME, fields, runs.values()),
                                   (TELEMETRY_NAME, TELEMETRY + ["workload", "status"], telemetry_with_run),
                                   (AB_NAME, AB_FIELDS, ab), (LIMIT_NAME, LIMIT_FIELDS, limits)):
            write_csv(tmp / name, header, rows)
        for output in tmp.iterdir():
            output.replace(args.out / output.name)
    print(f"VPS only: {len(runs)} runs, {len(telemetry)} telemetry rows, {len(ab)} A/B pairs, {len(limits)} limiter observations.")


if __name__ == "__main__":
    main()
