#!/usr/bin/env python3
"""Export local collector NDJSON or k6 controller events to JSON, CSV and optional SVG."""

import argparse
import csv
from datetime import datetime, timezone
import json
import math
from pathlib import Path

MIB = 1024 * 1024
FIELDS = (
    "timestamp_utc", "elapsed_s", "phase", "scope", "service", "cpu_pct", "memory_mib",
    "mem_available_mib", "swap_mib", "slice_memory_pct", "disk_root_free_mib",
    "disk_docker_free_mib", "throttled_period_pct", "restart_count", "health",
)


def timestamp(value):
    return datetime.fromtimestamp(value, tz=timezone.utc).isoformat(timespec="milliseconds")


def manifest_time(manifest, key):
    if key not in manifest:
        return None
    value = datetime.fromisoformat(manifest[key])
    if value.utcoffset() is None:
        raise ValueError(f"{key} must include a timezone")
    return value.timestamp()


def read_samples(path):
    return parse_samples(path.read_text().splitlines())


def parse_samples(lines):
    samples = []
    for line in lines:
        if not line.strip():
            continue
        value = json.loads(line)
        if "type" in value:
            if value["type"] != "sample":
                continue
            value = value["sample"]
        stamp = value["timestamp"]
        if not isinstance(stamp, (int, float)) or not math.isfinite(stamp) or (
            samples and stamp <= samples[-1]["timestamp"]
        ):
            raise ValueError("samples must have strictly increasing finite timestamps")
        samples.append(value)
    if not samples:
        raise ValueError("no telemetry samples")
    return samples


def sample_rows(samples, manifest=None, max_gap=10):
    manifest = manifest or {}
    start = manifest_time(manifest, "workload_started_at")
    end = manifest_time(manifest, "workload_finished_at")
    if end is not None and (start is None or end < start):
        raise ValueError("invalid workload window")
    previous = None
    for sample in samples:
        stamp = sample["timestamp"]
        if start is None:
            phase = "observation"
        elif stamp < start:
            phase = "before"
        elif end is not None and stamp >= end:
            phase = "cooldown"
        else:
            phase = "workload"
        shared = dict(timestamp_utc=timestamp(stamp), elapsed_s=round(stamp - samples[0]["timestamp"], 3), phase=phase)
        yield dict(
            shared, scope="host", service="host", cpu_pct=sample["host_cpu_pct"],
            memory_mib=sample["host_ram_used_mib"], mem_available_mib=sample["mem_available_mib"],
            swap_mib=sample["swap_used_mib"], disk_root_free_mib=sample["disk_free_mib"]["root"],
            disk_docker_free_mib=sample["disk_free_mib"]["docker"],
        )

        delta = stamp - previous["timestamp"] if previous else 0
        groups = {"slice": sample["slice"], **sample["containers"]}
        old_groups = {"slice": previous["slice"], **previous["containers"]} if previous else {}
        for name, group in groups.items():
            cpu_pct = throttled_pct = None
            old = old_groups.get(name)
            if (old and old.get("id") == group.get("id")
                    and old.get("restart_count") == group.get("restart_count") and 0 < delta <= max_gap):
                usage, periods, throttled = (
                    group["cpu"][key] - old["cpu"][key] for key in ("usage_usec", "nr_periods", "nr_throttled")
                )
                if usage >= 0:
                    cpu_pct = round(usage / (delta * 1e6) * 100, 3)
                if periods > 0 and 0 <= throttled <= periods:
                    throttled_pct = round(throttled / periods * 100, 3)
            yield dict(
                shared, scope="slice" if name == "slice" else "container", service=name, cpu_pct=cpu_pct,
                memory_mib=round(group["memory_bytes"] / MIB, 3), slice_memory_pct=group.get("memory_pct"),
                throttled_period_pct=throttled_pct,
                restart_count=group.get("restart_count"), health=group.get("health"),
            )
        previous = sample


def save_chart(rows, output, label, manifest):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    panels = (
        ("CPU máy chủ", "%", "cpu_pct", ("host",)),
        ("CPU theo slice và container", "% của một CPU", "cpu_pct", ("slice", "container")),
        ("RAM khả dụng và swap đã dùng", "MiB", ("mem_available_mib", "swap_mib"), ("host",)),
        ("Bộ nhớ theo slice và container", "MiB", "memory_mib", ("slice", "container")),
        ("Đĩa trống", "MiB", ("disk_root_free_mib", "disk_docker_free_mib"), ("host",)),
        ("Chu kỳ CPU bị throttle", "%", "throttled_period_pct", ("slice", "container")),
    )
    fig, axes = plt.subplots(3, 2, figsize=(12, 9), sharex=True, layout="constrained")
    fig.suptitle(label, fontsize=15, fontweight="bold")
    first = datetime.fromisoformat(rows[0]["timestamp_utc"]).timestamp()
    start, finish = (manifest.get(k) for k in ("workload_started_at", "workload_finished_at"))
    for ax, (title, unit, metrics, scopes) in zip(axes.flat, panels):
        ax.set_title(title, loc="left")
        ax.set_ylabel(unit)
        ax.grid(alpha=0.22)
        ax.set_axisbelow(True)
        series = sorted({row["service"] for row in rows if row["scope"] in scopes})
        for metric in (metrics,) if isinstance(metrics, str) else metrics:
            for service in series:
                values = [row for row in rows if row["service"] == service]
                points = [math.nan if row.get(metric) is None else row[metric] for row in values]
                if any(math.isfinite(point) for point in points):
                    display = {"mem_available_mib": "MemAvailable", "swap_mib": "Swap used",
                               "disk_root_free_mib": "/", "disk_docker_free_mib": "Docker root"}
                    ax.plot([row["elapsed_s"] for row in values], points, marker=".", markersize=3,
                            label=display.get(metric, service), linewidth=1.4)
        if start and finish:
            ax.axvspan(datetime.fromisoformat(start).timestamp() - first,
                       datetime.fromisoformat(finish).timestamp() - first, color="#90b4e7", alpha=0.2)
        if ax.get_lines():
            ax.legend(loc="best", frameon=False, fontsize="small", ncols=2)
        if unit.startswith("%"):
            ax.set_ylim(bottom=0)
    for ax in axes[-1]:
        ax.set_xlabel("Giây từ mẫu đầu")
    fig.savefig(output, format="svg")
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path, help="New output directory on the local machine")
    parser.add_argument("--label", required=True, help="Measurement scope and run label")
    parser.add_argument("--manifest", type=Path, help="Optional k6 controller manifest for workload timing")
    parser.add_argument("--chart", action="store_true", help="Produce telemetry.svg using Matplotlib")
    args = parser.parse_args()
    samples = read_samples(args.input)
    manifest = json.loads(args.manifest.read_text()) if args.manifest else {}
    rows = list(sample_rows(samples, manifest))
    args.output.mkdir(parents=True, exist_ok=False)
    payload = {
        "label": args.label,
        "run_id": manifest.get("run_id"),
        "measurement_scope": manifest.get("measurement_scope"),
        "sample_count": len(samples),
        "duration_s": round(samples[-1]["timestamp"] - samples[0]["timestamp"], 3),
        "rows": rows,
    }
    (args.output / "telemetry.json").write_text(json.dumps(payload, indent=2, allow_nan=False) + "\n")
    with (args.output / "telemetry.csv").open("w", newline="", encoding="utf-8") as output:
        writer = csv.DictWriter(output, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    if args.chart:
        save_chart(rows, args.output / "telemetry.svg", args.label, manifest)


if __name__ == "__main__":
    main()
