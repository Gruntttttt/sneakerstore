#!/usr/bin/env python3
"""Show Part 7 evidence, check WSL monitoring, or run one approved light Origin demo."""

import argparse
import os
from pathlib import Path
import re
import subprocess
import sys

from campaign import CONTROLLER, PYTHON, ROOT, RUNS, read, reviewed
from export_full import read_csv

RESULTS = ROOT / "artifacts/performance/production/performance-results.csv"


def show_history():
    _, rows = read_csv(RESULTS)
    print("LỊCH SỬ PHẦN 7 · số liệu đã lưu trong hồ sơ")
    print("Run ID | Môi trường | HTTP 2xx/tổng | req/s | P95/P99 ms | CPU TB % | RAM khả dụng min MiB | Kết quả")
    for row in rows:
        print(" | ".join((
            row["run"], row["environment"],
            f"{row['http2xx'] or '—'}/{row['request_count'] or '—'}",
            row["req_s"] or "—", f"{row['p95_ms'] or '—'}/{row['p99_ms'] or '—'}",
            row["host_cpu_avg_pct_in_workload"] or "—",
            row["host_mem_available_min_mib_in_workload"] or "—",
            row["acceptance_status"] or row["status"],
        )))
    print("Báo cáo: docs/reports/PART7_PERFORMANCE_REPORT.md")


def show_monitoring():
    print("Grafana Host Monitoring và Shop Telemetry: http://127.0.0.1:3000/", flush=True)
    print("Prometheus Targets: http://127.0.0.1:9090/targets", flush=True)
    print("Uptime Kuma: http://127.0.0.1:13001/dashboard", flush=True)
    return subprocess.run([*PYTHON, str(CONTROLLER), "--check-windows"], cwd=ROOT).returncode


def run_light(path, run_id):
    kernel = Path("/proc/sys/kernel/osrelease")
    if not sys.stdin.isatty() or not kernel.is_file() or "microsoft" not in kernel.read_text().lower():
        raise ValueError("chạy từ terminal Windows WSL của máy monitoring")
    if not run_id or not re.fullmatch(r"[A-Za-z0-9_-]{8,48}", run_id):
        raise ValueError("cần Run ID mới hợp lệ")
    approval = read(path)
    duration = approval.get("max_requests")
    if (approval.get("approved") is not True or approval.get("stages") != ["demo-safe"]
            or approval.get("measurement_scope") != "VPS_ORIGIN_PERFORMANCE"
            or type(duration) is not int or not 5 <= duration <= 15):
        raise ValueError("cần manifest DEMO_SAFE qua Origin đã duyệt, tối đa 15 GET")
    host = os.environ["P7_VPS_SSH_TARGET"]
    identity = os.environ["P7_SSH_IDENTITY"]
    if not Path(identity).is_file() or not os.environ.get("P5_NODE_EXPORTER_INSTANCE"):
        raise ValueError("cần khóa SSH và nhãn instance đã cấp")
    if (RUNS / run_id).exists():
        raise ValueError("Run ID đã có trong thư mục kết quả")
    if show_monitoring():
        return 1
    status = subprocess.run([
        *PYTHON, str(CONTROLLER), "--sudo-telemetry", "--ssh", host, "--ssh-port", "8686",
        "--identity", identity, "--approval", str(path), "--run-id", run_id, "--confirm-stage-choice",
        "--profile", "prod-read", "--stage", "demo-safe", "--duration", str(duration),
        "--output", str(RUNS),
    ], cwd=ROOT).returncode
    result = RUNS / run_id
    summary_path = result / "summary.json"
    if summary_path.is_file():
        summary = read(summary_path)
        latency = summary.get("http_duration_ms") or {}
        print(f"k6 · HTTP 2xx {summary.get('http_status', {}).get('2xx', '—')}/"
              f"{summary.get('http_requests', '—')} · req/s {summary.get('http_requests_per_second', '—')} "
              f"· P95/P99 {latency.get('p95', '—')}/{latency.get('p99', '—')} ms")
    if status:
        return status
    passed = reviewed(result, 1, duration)
    print(f"DEMO_SAFE SLO: {'PASS_RUNTIME' if passed else 'REVIEW'} · {result}")
    return 0 if passed else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--monitoring", action="store_true", help="read-only Windows endpoint checks")
    mode.add_argument("--live", type=Path, metavar="APPROVAL", help="already approved Origin DEMO_SAFE manifest")
    parser.add_argument("--run-id")
    args = parser.parse_args()
    if args.live:
        os.umask(0o077)
        return run_light(args.live.resolve(), args.run_id)
    if args.run_id:
        parser.error("--run-id requires --live")
    if args.monitoring:
        return show_monitoring()
    show_history()
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError) as error:
        sys.exit(f"Demo stopped: {error}")
