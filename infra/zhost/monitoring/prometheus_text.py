#!/usr/bin/env python3
"""Convert one collector sample and optional bounded access-log aggregate to Prometheus text."""

import argparse
from collections import defaultdict
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile


METRIC_NAME = re.compile(r"[a-z][a-z0-9_]*")
LABEL_VALUE = re.compile(r"[A-Za-z0-9_.:@-]{1,100}")


class ShopText:
    """Build validated Prometheus families from the publisher's bounded schema."""

    def __init__(self):
        self.families = defaultdict(dict)

    def add(self, name, value, **labels):
        if value is None:
            return
        if (not METRIC_NAME.fullmatch(name) or type(value) not in (int, float)
                or not math.isfinite(value) or value < 0):
            raise ValueError("invalid metric")
        if any(not METRIC_NAME.fullmatch(key) or not LABEL_VALUE.fullmatch(label)
               for key, label in labels.items()):
            raise ValueError("invalid label")
        series = tuple(sorted(labels.items()))
        family = self.families[name]
        if series in family:
            raise ValueError("duplicate metric series")
        family[series] = value

    def render(self, timestamp_metric="sample_unixtime"):
        if self.families.get(timestamp_metric, {}).get((), 0) <= 0:
            raise ValueError("missing publication time")
        lines = []
        for name, family in sorted(self.families.items()):
            kind = "counter" if name.endswith("_total") else "gauge"
            metric = "sneakerstore_" + name
            lines.extend((f"# HELP {metric} SneakerStore {name.replace('_', ' ')}.", f"# TYPE {metric} {kind}"))
            for series, value in sorted(family.items()):
                labels = "{" + ",".join(f'{key}="{label}"' for key, label in series) + "}" if series else ""
                lines.append(f"{metric}{labels} {value}")
        return "\n".join(lines) + "\n"


def atomic_publish(destination, payload):
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="ascii", dir=destination.parent,
                                         prefix=".sneakerstore-", delete=False) as output:
            temporary = Path(output.name)
            output.write(payload)
            output.flush()
            os.fchmod(output.fileno(), 0o644)
            os.fsync(output.fileno())
        temporary.replace(destination)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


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
