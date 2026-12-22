#!/usr/bin/env python3
"""Check collector compatibility and verify three actual timer cycles on the VPS."""

import argparse
import json
import math
from pathlib import Path
import re
import subprocess
import time

from collect import LATCH, LOCAL_HTTP, SLICE, counters, docker_get, filesystem, pressure
from publish_nginx import new_checkpoint, parse_frames, record
from publish_shop import REQUIRED, collect_shop, inventory

ORIGIN = "http://127.0.0.1:8188"
EXPORTER = "http://127.0.0.1:9100/metrics"
TEXTFILE = "/var/lib/prometheus/node-exporter"
THRESHOLDS = json.loads(Path(__file__).with_name("thresholds.json").read_text())
FILES = {"shop": "sneakerstore.prom", "nginx": "sneakerstore_nginx.prom"}
STAMPS = {"shop": "sneakerstore_sample_unixtime", "nginx": "sneakerstore_nginx_sample_unixtime"}


def run(*args):
    return subprocess.check_output(args, text=True, timeout=10).strip()


def require(condition, description):
    if not condition:
        raise ValueError(description)


def emit(event, **fields):
    print(json.dumps({"event": event, "unix_time": time.time(), **fields}, allow_nan=False), flush=True)


def verify_origin(release):
    for route in ("frontend-health", "api/health/live"):
        with LOCAL_HTTP.open(f"{ORIGIN}/{route}", timeout=3) as response:
            body = json.load(response)
        require(body.get("version") == release and body.get("status") == "ok", f"Release/health mismatch on {route}")
        if route == "api/health/live":
            require(body.get("rateLimitEnabled") is True, "Backend limiter must be active")


def exporter():
    with LOCAL_HTTP.open(EXPORTER, timeout=5) as response:
        return dict(line.rsplit(None, 1) for line in response.read(1024 * 1024).decode().splitlines()
                    if line and not line.startswith("#"))


def precheck(release):
    verify_origin(release)
    run("systemctl", "is-active", "sneakerstore-guard.timer", "sneakerstore-watchdog.timer")
    require(not LATCH.exists(), "Resource guard latch is set")
    root, cgroup, driver = run("docker", "info", "--format", "{{.DockerRootDir}} {{.CgroupVersion}} {{.CgroupDriver}}").split()
    require(cgroup == "2" and driver == "systemd", "Expected Docker with cgroup v2 and systemd")
    require(int((SLICE / "memory.max").read_text()) == 624 * 1024**2, "Unexpected Shop slice cap")
    require((SLICE / "cpu.max").read_text().split() == ["85000", "100000"], "Unexpected Shop CPU quota")
    require((SLICE / "memory.swap.max").read_text().strip() == "0", "Unexpected Shop swap limit")
    available = counters(Path("/proc/meminfo"))["MemAvailable"] / 1024
    disk = min(filesystem(path)["free_mib"] for path in ("/", root))
    require(available >= THRESHOLDS["mem_available_warn_mib"] and disk >= THRESHOLDS["disk_warn_mib"]
            and pressure("cpu")["some"] <= THRESHOLDS["host_cpu_warn_pct"], "Resource precheck below baseline")
    metrics = exporter()
    require(metrics.get("node_textfile_scrape_error") == "0" and any(
        name.startswith(f'node_textfile_mtime_seconds{{file="{TEXTFILE}/') for name in metrics
    ), "Node Exporter textfile directory not verified")
    identities = inventory()
    require(all(name in identities for name in REQUIRED), "One or more required Docker services are missing")
    gateway = identities["gateway"]
    require(run("docker", "inspect", "--format", "{{.Config.Tty}} {{.HostConfig.LogConfig.Type}}", gateway)
            == "false local", "Expected non-TTY gateway with the Docker local log driver")
    shop = collect_shop(root)
    shop.add("sample_unixtime", time.time())
    require("sneakerstore_shop_up 1" in shop.render().splitlines(), "Shop collector dry run found unhealthy services")
    state = new_checkpoint(time.time())
    frames = parse_frames(docker_get(f"/containers/{gateway}/logs", stdout="true", stderr="true",
                                    timestamps="true", tail=20))
    for _, stream, line in frames:
        record(state, stream, line)
    require(state["http"]["parse_errors"] == 0, "Nginx dry run reported invalid log records")
    emit("precheck_pass", release=release, docker_root=root, memory_available_mib=available,
         disk_available_mib=disk, nginx_access_records=state["http"]["requests"],
         nginx_error_lines=state["http"]["error_lines"])


def journal_usage(kind, stamps):
    unit = f"sneakerstore-{kind}-collector.service"
    entries = run("journalctl", "--unit", unit, "--since", f"@{int(stamps[0])-2}",
                  "--output=json", "--no-pager")
    publications = []
    for line in entries.splitlines():
        entry = json.loads(line)
        message = entry.get("MESSAGE", "")
        if kind == "shop":
            match = re.fullmatch(r"published cpu_seconds=([\d.]+) peak_rss_kib=(\d+)", message)
            if not match:
                continue
            usage = {"cpu_seconds": float(match[1]), "peak_rss_kib": int(match[2])}
        else:
            if not message.startswith("nginx batch "):
                continue
            usage = json.loads(message.removeprefix("nginx batch "))
        publications.append((int(entry["__REALTIME_TIMESTAMP"]) / 1e6, usage))
    results = []
    for stamp in stamps:
        candidates = [usage for time_, usage in publications if -1 <= time_ - stamp <= 5]
        require(len(candidates) == 1, f"Missing or ambiguous journal resource sample for {kind}")
        usage = candidates[0]
        require(0 < usage["peak_rss_kib"] <= 32768 and 0 <= usage["cpu_seconds"] <= 7.5,
                f"{kind} exceeded its resource budget")
        results.append({"sample_unixtime": stamp, **usage})
    return results


def verify_sample(metrics, now):
    require(metrics.get("node_textfile_scrape_error") == "0", "Node Exporter textfile scrape error")
    require(metrics.get("sneakerstore_shop_up") == "1", "Shop readiness is not healthy")
    stamps = {}
    for kind, key in STAMPS.items():
        file = f'node_textfile_mtime_seconds{{file="{TEXTFILE}/{FILES[kind]}"}}'
        stamp, mtime = float(metrics[key]), float(metrics[file])
        require(math.isfinite(stamp) and -2 <= now - stamp < 90 and abs(mtime - stamp) < 3,
                f"Stale or mismatched {kind} sample")
        stamps[kind] = stamp
    counts = {name: int(float(metrics[f"sneakerstore_nginx_{name}_total"])) for name in ("parse_errors", "gaps")}
    return stamps, counts


def verify(release):
    verify_origin(release)
    timers = [f"sneakerstore-{kind}-collector.timer" for kind in STAMPS]
    run("systemctl", "is-active", *timers)
    for timer in timers:
        run("systemctl", "is-enabled", timer)
    # Ignore the immediate OnBootSec activation when enabling a timer on a running host.
    time.sleep(14)
    current, initial_counts = verify_sample(exporter(), time.time())
    cycles = {kind: [] for kind in STAMPS}
    end = time.monotonic() + 140
    while any(len(stamps) < 3 for stamps in cycles.values()):
        require(time.monotonic() < end, "Timed out waiting for three successive timer executions")
        time.sleep(3)
        observed, counts = verify_sample(exporter(), time.time())
        require(counts == initial_counts, "Nginx parser error or log gap changed during verification")
        for kind, stamp in observed.items():
            if stamp != current[kind]:
                require(18 <= stamp - current[kind] <= 46, f"{kind} collector cycle skipped or ran off schedule")
                current[kind] = stamp
                if len(cycles[kind]) < 3:
                    cycles[kind].append(stamp)
    for kind, stamps in cycles.items():
        service = f"sneakerstore-{kind}-collector.service"
        require(run("systemctl", "show", service, "-p", "Result", "--value") == "success",
                f"{kind} unit result is not success")
        emit("timer_cycles", collector=kind, cycles=journal_usage(kind, stamps), node_textfile_scrape_error=0)
    verify_origin(release)
    emit("runtime_pass", release=release, parse_errors_and_log_gaps=initial_counts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("precheck", "verify"))
    parser.add_argument("--release", required=True)
    args = parser.parse_args()
    try:
        (precheck if args.mode == "precheck" else verify)(args.release)
    except (ValueError, OSError, KeyError, subprocess.SubprocessError) as exc:
        emit("collector_verification_failed", mode=args.mode, reason=str(exc))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
