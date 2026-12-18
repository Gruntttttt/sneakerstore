#!/usr/bin/env python3
"""Convert one collector sample and optional bounded access-log aggregate to Prometheus text."""

import argparse
import json
import math
from pathlib import Path
import sys


def render(sample, nginx=None):
    metrics = []

    def metric(name, value, **labels):
        if value is None:
            return
        if not math.isfinite(value):
            raise ValueError("non-finite metric")
        encoded = ",".join(key + "=" + json.dumps(value) for key, value in labels.items())
        metrics.append("sneakerstore_" + name + ("{" + encoded + "}" if encoded else "") + " " + str(value))

    metric("sample_unixtime", sample["timestamp"])
    for key in ("host_cpu_pct", "host_ram_used_mib", "mem_available_mib", "swap_used_mib", "oom_kill"):
        metric(key, sample[key])
    for minutes, value in zip((1, 5, 15), sample["load"]):
        metric("host_load", value, minutes=str(minutes))
    for resource in ("cpu", "memory"):
        for scope, value in sample[resource + "_psi"].items():
            metric("psi_pct", value, resource=resource, scope=scope)
    for path, value in sample["disk_free_mib"].items():
        metric("disk_free_mib", value, scope=path)
    for scope, usage in sample.get("filesystems", {}).items():
        metric("filesystem_used_pct", usage["used_pct"], scope=scope)
        metric("filesystem_inode_used_pct", usage["inode_used_pct"], scope=scope)
    for state, count in sample.get("tcp", {}).items():
        metric("tcp_sockets", count, state=state)
    for device, counters in sample["disk_io"].items():
        for direction in ("read", "write"):
            metric("disk_bytes_total", counters[direction + "_bytes"], device=device, direction=direction)
        metric("disk_io_seconds_total", counters["io_ms"] / 1000, device=device)
        metric("disk_operations_total", counters["completed"], device=device)
        metric("disk_operation_seconds_total", counters["read_write_ms"] / 1000, device=device)
    for device, counters in sample["network"].items():
        for direction in ("rx", "tx"):
            metric("network_bytes_total", counters[direction + "_bytes"], device=device, direction=direction)

    metric("slice_memory_pct", sample["slice"]["memory_pct"])
    metric("guard_latched", int(sample["guard_latched"]))
    for service, group in {"slice": sample["slice"], **sample["containers"]}.items():
        metric("group_memory_bytes", group["memory_bytes"], service=service)
        metric("group_cpu_seconds_total", group["cpu"]["usage_usec"] / 1_000_000, service=service)
        metric("group_cpu_throttled_total", group["cpu"]["nr_throttled"], service=service)
        metric("group_cpu_periods_total", group["cpu"]["nr_periods"], service=service)
        if "health" in group:
            metric("container_unhealthy", int(group["health"] == "unhealthy"), service=service)
            metric("container_restarts_total", group["restart_count"], service=service)
    for probe, healthy in sample["health"].items():
        metric("probe_up", int(healthy), probe=probe)

    if nginx is not None:
        for key in ("requests", "http_429", "http_4xx_other", "http_5xx"):
            metric("nginx_window_" + key, nginx[key])
        metric("nginx_cache_hit_ratio", nginx["cache_hit_ratio"])
        for stage in ("request", "upstream"):
            if nginx[stage] is not None:
                for stat in ("avg", "p95", "p99"):
                    metric("nginx_window_duration_seconds", nginx[stage][stat + "_seconds"], stage=stage, stat=stat)
    return "\n".join(metrics) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nginx", type=Path)
    args = parser.parse_args()
    print(render(json.load(sys.stdin), json.loads(args.nginx.read_text()) if args.nginx else None), end="")
