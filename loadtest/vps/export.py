#!/usr/bin/env python3
"""Read and normalize production evidence for the Part 7 CSV exporter."""

import csv
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
from statistics import mean
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "infra/zhost/monitoring"))
from report_export import manifest_time, parse_samples, sample_rows, timestamp

PERF = ROOT / "artifacts/performance"
VN = timezone(timedelta(hours=7))
ENDPOINT = "/api/products?limit=12"
PRODUCTION_CASES = json.loads((ROOT / "loadtest/production-cases.json").read_text(encoding="utf-8"))
ORIGINS = {"VPS_ORIGIN_PERFORMANCE": "http://127.0.0.1:18189",
           "PRODUCTION_E2E_PERFORMANCE": "https://sneakerstore.duonghieuduc.id.vn"}
SERVICES = ("frontend", "backend", "gateway", "postgres", "cloudflared")
PROBES = ("gateway", "frontend", "backend", "database", "grafana", "kuma", "prometheus", "node_exporter")
STOP_CODES = {
    "telemetry_unavailable", "k6_error", "approved_window_ended", "operator_interrupt",
    "target_health", "guard_latched", "host_memory", "memory_psi", "slice_memory",
    "disk_free", "cpu_saturation", "health", "oom_kill", "container_set_changed",
    "controller_ValueError", "controller_OSError", "controller_TypeError",
    "controller_KeyError", "controller_KeyboardInterrupt",
}
STOP_CODES.update("container_restart:" + service for service in SERVICES)
STATES = {"COMPLETE": "PASS", "ABORTED": "ABORTED", "PRECHECK_FAILED": "FAIL",
          "K6_FAILED": "FAIL", "SUMMARY_INVALID": "FAIL", "RECOVERY_UNVERIFIED": "FAIL"}
EXTRA = """
measurement_scope runner_git_commit started_at_vn finished_at_vn workload_finished_at_vn
actual_vus max_ms http3xx edge_cache_hit edge_cache_miss telemetry_samples
host_samples_in_preflight host_samples_in_workload host_samples_in_cooldown
host_cpu_baseline_last_pct host_cpu_avg_pct_in_workload host_cpu_peak_pct_in_workload
host_cpu_cooldown_last_pct host_ram_used_baseline_last_mib host_ram_used_avg_mib_in_workload
host_ram_used_peak_mib_in_workload host_mem_available_min_mib_in_workload host_swap_used_mib
host_disk_free_min_mib host_cpu_psi_some_peak_pct_in_workload host_memory_psi_full_peak_pct_in_workload
slice_throttled_period_peak_pct_in_workload host_oom_delta observed_container_restart_delta
recovery_elapsed_s evidence_sha256 acceptance_status
""".split()
TELEMETRY = """
run environment measurement_scope release timestamp_utc elapsed_s phase scope service cpu_pct
memory_mib mem_available_mib swap_mib slice_memory_pct disk_root_free_mib disk_docker_free_mib
throttled_period_pct restart_count health receiver_sample_age_s cpu_psi_some_avg10_pct
memory_psi_full_avg10_pct host_oom_kill_total guard_latched disk_read_bytes_delta
disk_write_bytes_delta net_rx_bytes_delta net_tx_bytes_delta source
""".split()
TELEMETRY += ["health_" + name for name in PROBES]
SUMMARY_START = "<!-- p7-suite-results:start -->"
SUMMARY_END = "<!-- p7-suite-results:end -->"


def vn(value):
    if value:
        date = datetime.fromisoformat(value)
        if date.utcoffset() is None:
            raise ValueError("run timestamp requires explicit timezone")
        return date.astimezone(VN).isoformat(timespec="milliseconds")


def scalar_delta(old, new):
    return new - old if old is not None and new is not None and new >= old else None


def group_delta(old, new, field):
    if not old or old.keys() != new.keys():
        return None
    deltas = [scalar_delta(old[name].get(field), new[name].get(field)) for name in old]
    return sum(deltas) if all(value is not None for value in deltas) else None


def telemetry_rows(manifest, events, shared):
    records = [event for event in events if event.get("type") == "sample"]
    # Reuse the existing timestamp-based phase and cgroup calculations.
    samples = parse_samples(json.dumps(event) for event in records)
    by_time = dict(zip((timestamp(s["timestamp"]) for s in samples), records))
    start = manifest_time(manifest, "workload_started_at")
    end = manifest_time(manifest, "workload_finished_at")
    previous = None
    same_phase = False
    for row in sample_rows(samples, manifest):
        event = by_time[row["timestamp_utc"]]
        sample = event["sample"]
        received = datetime.fromisoformat(event["timestamp"]).timestamp()
        # Phase belongs to the controller clock. Source time can lead it by up
        # to two seconds and is retained for counter intervals and freshness.
        if start is None:
            phase = "observation"
        elif received < start:
            phase = "before"
        elif end is not None and received >= end:
            phase = "cooldown"
        else:
            phase = "workload"
        row["phase"] = phase
        service = row["service"]
        if service not in (*SERVICES, "host", "slice"):
            continue
        if row["scope"] == "host":
            same_phase = previous is not None and phase == previous[0]
            row.update(
                receiver_sample_age_s=round(received - sample["timestamp"], 3),
                cpu_psi_some_avg10_pct=sample["cpu_psi"].get("some"),
                memory_psi_full_avg10_pct=sample["memory_psi"].get("full"),
                host_oom_kill_total=sample["oom_kill"], guard_latched=sample["guard_latched"],
            )
            row.update({"health_" + name: sample["health"].get(name) for name in PROBES})
            if same_phase and 0 < sample["timestamp"] - previous[1]["timestamp"] < 10:
                old = previous[1]
                # A unique whole disk gives a bounded host delta without adding its partitions.
                device_pattern = r"(?:[hsv]d[a-z]+|xvd[a-z]+|nvme\d+n\d+)"
                devices = [name for name in sample["disk_io"] if re.fullmatch(device_pattern, name)]
                if len(devices) == 1 and devices[0] in old["disk_io"]:
                    device = devices[0]
                    for field in ("read_bytes", "write_bytes"):
                        row["disk_" + field + "_delta"] = scalar_delta(
                            old["disk_io"].get(device, {}).get(field), sample["disk_io"].get(device, {}).get(field))
                for field in ("rx_bytes", "tx_bytes"):
                    row["net_" + field + "_delta"] = group_delta(old["network"], sample["network"], field)
            previous = phase, sample
        elif not same_phase:
            row.update(cpu_pct=None, throttled_period_pct=None)
        yield dict(shared, **row)


def consume(manifest, summary, events, source, digest):
    scope = manifest["measurement_scope"]
    release, runner, run_id = (manifest[k] for k in ("release", "runner_git_commit", "run_id"))
    if (scope not in ORIGINS or manifest["origin"] != ORIGINS[scope]
            or not re.fullmatch(r"[a-fA-F0-9]{7,40}", release)
            or not re.fullmatch(r"[a-f0-9]{40}", runner)
            or not re.fullmatch(r"[a-zA-Z0-9_-]{8,48}", run_id)):
        raise ValueError("invalid production provenance")
    read_path = manifest.get("read_path", ENDPOINT)
    if read_path not in (ENDPOINT, "/api/products?q=Nike&limit=12", *PRODUCTION_CASES) or summary.get("read_path", read_path) != read_path:
        raise ValueError("invalid production read path")
    environment = "VPS Origin" if scope == "VPS_ORIGIN_PERFORMANCE" else "VPS E2E"
    shared = dict(run=run_id, environment=environment, measurement_scope=scope, release=release, source=source)
    telemetry = list(telemetry_rows(manifest, events, shared)) if any(e.get("type") == "sample" for e in events) else []
    host = [r for r in telemetry if r["scope"] == "host"]
    preflight = [r for r in host if r["phase"] == "before"]
    workload = [r for r in host if r["phase"] == "workload"]
    cooldown = [r for r in host if r["phase"] == "cooldown"]

    def aggregate(rows, field, fn, minimum=1):
        values = [r[field] for r in rows if r.get(field) is not None]
        return round(fn(values), 6) if len(values) >= minimum else None

    states = manifest["state"]
    reason = manifest.get("stop_reason")
    if reason and any(code not in STOP_CODES and not code.startswith("health:") for code in reason.split(",")):
        reason = "see_private_manifest"
    elif reason and "health:" in reason:
        reason = "health"
    if not reason and states in {"PRECHECK_FAILED", "K6_FAILED", "SUMMARY_INVALID", "RECOVERY_UNVERIFIED"}:
        reason = states.lower()
    state = STATES[states]
    recovery = manifest.get("recovery_state")
    if state == "PASS" and recovery != "VERIFIED":
        state, reason = "FAIL", "recovery_unverified"
    num = summary.get("http_requests")
    p = summary.get("http_duration_ms", {}) if num else {}
    statuses = summary.get("http_status", {})
    statuses = statuses if num is not None else {}
    row = dict(
        shared, measurement="k6 HTTP", category="production", status=state,
        profile=manifest.get("production_stage"), target='GET ' + read_path,
        vus=manifest.get("vus"), actual_vus=summary.get("actual_vus_peak"), rps=manifest.get("rps"),
        duration_s=manifest.get("duration_s"), execution_s=(summary["execution_duration_ms"] / 1000
                                                          if "execution_duration_ms" in summary else None),
        request_cap=manifest.get("request_cap"), request_count=num,
        avg_ms=p.get("avg"), p50_ms=p.get("p50"), p90_ms=p.get("p90"), p95_ms=p.get("p95"),
        p99_ms=p.get("p99"), max_ms=p.get("max"), req_s=summary.get("http_requests_per_second"),
        error_rate=summary.get("error_rate") if num else None,
        http2xx=statuses.get("2xx"), http3xx=statuses.get("3xx"), http4xx=statuses.get("4xx"),
        http5xx=statuses.get("5xx"), http429=summary.get("http_429"), timeout=summary.get("http_timeout"),
        network_errors=statuses.get("network"), dropped_iterations=summary.get("dropped_iterations"),
        cache_hit=summary.get("cache_outcomes", {}).get("HIT"), cache_miss=summary.get("cache_outcomes", {}).get("MISS"),
        edge_cache_hit=summary.get("edge_cache_outcomes", {}).get("HIT") if scope.endswith("E2E_PERFORMANCE") else None,
        edge_cache_miss=summary.get("edge_cache_outcomes", {}).get("MISS") if scope.endswith("E2E_PERFORMANCE") else None,
        recovery_state=recovery, stop_reason=reason, runner_git_commit=runner,
        started_at_vn=vn(manifest.get("started_at")), finished_at_vn=vn(manifest.get("finished_at")),
        workload_started_at_vn=vn(manifest.get("workload_started_at")),
        workload_finished_at_vn=vn(manifest.get("workload_finished_at")),
        telemetry_samples=len(host), host_samples_in_preflight=len(preflight) if manifest.get("workload_started_at") else None,
        host_samples_in_workload=len(workload) if manifest.get("workload_started_at") else None,
        host_samples_in_cooldown=len(cooldown) if manifest.get("workload_finished_at") else None,
        host_cpu_baseline_last_pct=preflight[-1]["cpu_pct"] if preflight else None,
        host_cpu_avg_pct_in_workload=aggregate(workload, "cpu_pct", mean),
        host_cpu_peak_pct_in_workload=aggregate(workload, "cpu_pct", max, 2),
        host_cpu_cooldown_last_pct=cooldown[-1]["cpu_pct"] if cooldown else None,
        host_ram_used_baseline_last_mib=preflight[-1]["memory_mib"] if preflight else None,
        host_ram_used_avg_mib_in_workload=aggregate(workload, "memory_mib", mean),
        host_ram_used_peak_mib_in_workload=aggregate(workload, "memory_mib", max, 2),
        host_mem_available_min_mib_in_workload=aggregate(workload, "mem_available_mib", min),
        host_swap_used_mib=aggregate(workload, "swap_mib", max),
        host_disk_free_min_mib=aggregate(workload, "disk_root_free_mib", min),
        host_cpu_psi_some_peak_pct_in_workload=aggregate(workload, "cpu_psi_some_avg10_pct", max, 2),
        host_memory_psi_full_peak_pct_in_workload=aggregate(workload, "memory_psi_full_avg10_pct", max, 2),
        slice_throttled_period_peak_pct_in_workload=aggregate(
            [r for r in telemetry if r["scope"] == "slice" and r["phase"] == "workload"],
            "throttled_period_pct", max, 2),
        evidence_sha256=digest,
    )
    if read_path in PRODUCTION_CASES:
        row["variant"] = PRODUCTION_CASES[read_path]["name"]
        if num:
            row["business_sample_count"] = num
            row["business"] = summary.get("business_success_count", 0) / num
    if preflight and cooldown:
        row["host_oom_delta"] = scalar_delta(preflight[-1]["host_oom_kill_total"], cooldown[-1]["host_oom_kill_total"])
        samples = [e["sample"] for e in events if e.get("type") == "sample"]
        baseline = next(s["containers"] for s in samples if timestamp(s["timestamp"]) == preflight[-1]["timestamp_utc"])
        final = samples[-1]["containers"]
        if baseline.keys() == final.keys() and all(baseline[s]["id"] == final[s]["id"] for s in baseline):
            row["observed_container_restart_delta"] = group_delta(baseline, final, "restart_count")
        if recovery == "VERIFIED" and manifest.get("workload_finished_at") and manifest.get("finished_at"):
            row["recovery_elapsed_s"] = round((datetime.fromisoformat(manifest["finished_at"])
                                              - datetime.fromisoformat(manifest["workload_finished_at"])).total_seconds(), 3)
    return row, telemetry


def evidence(archive, directory):
    names = ("manifest.json", "summary.json", "telemetry.ndjson")
    if archive:
        with tarfile.open(archive) as bundle:
            members = [m for m in bundle.getmembers() if m.isfile() and Path(m.name).name in names]
            if len({Path(m.name).parent for m in members}) != 1 or len(members) != len({Path(m.name).name for m in members}):
                raise ValueError("pass one original archive per production run")
            data = {Path(m.name).name: bundle.extractfile(m).read() for m in members}
        source = "private archive/" + archive.name
        with archive.open("rb") as stream:
            digestor = hashlib.sha256()
            for block in iter(lambda: stream.read(65536), b""):
                digestor.update(block)
        digest = digestor.hexdigest()
    else:
        data = {name: (directory / name).read_bytes() for name in names if (directory / name).is_file()}
        digestor = hashlib.sha256()
        for name, value in data.items():
            digestor.update(name.encode() + b"\0" + hashlib.sha256(value).digest())
        digest = digestor.hexdigest()
        source = "private run/" + directory.name
    return (json.loads(data[names[0]]), json.loads(data.get(names[1], b"{}")),
            [json.loads(line) for line in data.get(names[2], b"").splitlines() if line.strip()], source, digest)


def write_csv(path, fields, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            if any(isinstance(v, str) and v.lstrip().startswith(("=", "+", "-", "@"))
                   and not re.fullmatch(r"-?\d+(?:\.\d+)?", v) for v in row.values()):
                raise ValueError("unexpected spreadsheet formula prefix in evidence")
            writer.writerow(row)
