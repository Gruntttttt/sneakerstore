#!/usr/bin/env python3
"""Summarize completed local runs and generate plots using only measured samples."""

import csv
from datetime import datetime
import json
from pathlib import Path
import re
from statistics import median, quantiles, stdev

ROOT = Path(__file__).resolve().parents[2] / "artifacts/performance/local"


def number_bytes(raw):
    match = re.fullmatch(r"\s*([0-9.]+)\s*([kKMGT]?i?B)\s*", raw)
    if not match:
        raise ValueError(raw)
    value, unit = match.groups()
    power = {"B": 0, "k": 1, "K": 1, "M": 2, "G": 3, "T": 4}[unit[0]]
    return float(value) * (1024 if "i" in unit else 1000) ** power


def rate(metrics, name):
    return (metrics.get(name) or {}).get("rate")


def completed_runs():
    for path in sorted(ROOT.glob("*/*/manifest.json")):
        record = json.loads(path.read_text())
        folder = path.parent
        summary = json.loads((folder / "summary.json").read_text()) if (folder / "summary.json").exists() else {}
        metrics, lat = summary.get("metrics", {}), summary.get("http_duration_ms", {})
        request_count = (metrics.get("requests") or {}).get("count", 0)
        if not request_count:
            lat = {}
        points = [json.loads(line) for line in (folder / "telemetry.ndjson").read_text().splitlines()]
        normal = [p for p in points if p.get("phase") != "recovery"]
        before = {v["Name"]: v for v in points[0]["stats"]}
        after = {v["Name"]: v for v in points[-1]["stats"]}
        delta = {}
        for key in ("BlockIO", "NetIO"):
            delta[key] = [sum(number_bytes(after[n][key].split("/")[i]) - number_bytes(before[n][key].split("/")[i])
                              for n in before) for i in range(2)]
        recovery = folder / "recovery.json"
        record = {**record, "run": folder.name, "category": folder.parent.name, "summary": summary,
                  "recovery": json.loads(recovery.read_text()) if recovery.exists() else [],
                  "request_count": request_count,
                  "connections": rate(metrics, "connection_errors"),
                  "dropped_iterations": (metrics.get("dropped_iterations") or {}).get("count", 0),
                  "mem_peak_mib": max(sum(number_bytes(item["MemUsage"].split("/")[0]) for item in p["stats"])
                                      for p in normal)/1024**2,
                  "cpu_peak_one_core_pct": max(sum(float(item["CPUPerc"].rstrip("%")) for item in p["stats"])
                                               for p in normal),
                  "disk_io_delta_bytes": delta["BlockIO"], "network_io_delta_bytes": delta["NetIO"],
                  "req_s": rate(metrics, "requests"), "error_rate": rate(metrics,"native_http_failed"),
                  "business": rate(metrics,"business_success"), "http429": rate(metrics,"http_429"),
                  "http4xx": rate(metrics,"http_4xx_other"), "http5xx": rate(metrics,"http_5xx"),
                  "timeout":rate(metrics,"timeouts"), "avg_ms":lat.get("avg"), "p50_ms":lat.get("p50"),
                  "p90_ms":lat.get("p90"), "p95_ms":lat.get("p95"), "p99_ms":lat.get("p99"), "points":points}
        yield record


def matched_workloads(result):
    before = [r for r in result if r["status"] == "PASS" and r["category"] == "baseline" and r["vus"] == 5]
    control = [r for r in result if r["status"] == "PASS" and r["category"] == "optimized" and r["vus"] == 5]
    if len(before) < 3 or len(control) < 3:
        return [], []
    keys = ("scope", "origin", "commit", "profile", "vus", "rps", "duration_s", "dataset",
            "cache_state", "docker", "k6", "containers", "config_hashes")
    if any(run[key] != before[0][key] for run in before + control for key in keys):
        raise ValueError("comparison runs use different configurations")
    return before, control


def export_comparison(before, control, output):
    metrics = ("avg_ms", "p50_ms", "p90_ms", "p95_ms", "p99_ms", "req_s", "error_rate", "business",
               "cpu_peak_one_core_pct", "mem_peak_mib", "first_healthy_probe_seconds")
    report = {"comparison_type": "same-configuration control repeat"}
    for label, runs in (("baseline", before), ("control_repeat", control)):
        group = {"run_ids": [r["run"] for r in runs]}
        for name in metrics:
            values = [r[name] for r in runs]
            group[name] = {"median": median(values), "min": min(values), "max": max(values),
                           "standard_deviation": stdev(values)}
        for name in ("disk_io_delta_bytes", "network_io_delta_bytes"):
            group[name] = [median(r[name][i] for r in runs) for i in range(2)]
        report[label] = group
    output.write_text(json.dumps(report, indent=2) + "\n")


def export_chart(result, output, before, after):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, axes = plt.subplots(2, 3, figsize=(15, 8), layout="constrained")
    fig.suptitle("SneakerStore · LOCAL_RESOURCE_CONSTRAINED_BENCHMARK", fontsize=15)
    selected = [r for r in result if r["status"] == "PASS" and r["category"] in ("baseline", "optimized", "load", "stress", "spike")]
    for category in ("baseline","optimized","load","stress","spike"):
        group=[r for r in selected if r["category"]==category]
        for ax,key,title in ((axes[0,0],"p95_ms","Load vs P95 (ms)"),(axes[0,1],"req_s","Load vs throughput (req/s)"),
                             (axes[0,2],"error_rate","HTTP error (%)")):
            ax.set_title(title)
            if group:
                label = "Control repeat" if category == "optimized" else category.capitalize()
                scale = 100 if key == "error_rate" else 1
                ax.scatter([r["vus"] for r in group], [scale*r[key] for r in group], label=label, clip_on=False)
            ax.set_xlabel("Configured VUs")
            ax.grid(alpha=.2)
    axes[0,2].set_ylim(0, max(1, 110 * max((r["error_rate"] for r in selected), default=0)))
    for ax in axes[0]:
        if ax.has_data(): ax.legend(fontsize=8)
    if selected:
        r=next((r for r in result if r["category"] == "soak" and r["status"] == "PASS"), selected[-1])
        t0=datetime.fromisoformat(r["points"][0]["timestamp"]).timestamp()
        t=[datetime.fromisoformat(p["timestamp"]).timestamp()-t0 for p in r["points"]]
        cpus=[sum(float(v["CPUPerc"].rstrip("%")) for v in p["stats"]) for p in r["points"]]
        rams=[sum(number_bytes(v["MemUsage"].split("/")[0]) for v in p["stats"])/1024**2 for p in r["points"]]
        axes[1,0].plot(t,cpus); axes[1,0].set_title(r["run"]+" CPU (% of core)")
        axes[1,1].plot(t,rams); axes[1,1].set_title(r["run"]+" RAM (MiB)")
        for ax in axes[1,:2]: ax.set_xlabel("Seconds since preflight"); ax.grid(alpha=.2)
        ax = axes[1,2]
        for run in selected:
            points = [p for p in run["recovery"] if p["phase"] == "recovery" and "catalog_ms" in p]
            if points:
                ax.plot([p["after_s"] for p in points], [p["catalog_ms"] for p in points],
                        marker=".", label=run["run"])
        ax.set_title("Catalog latency after load (ms)")
        ax.set_xlabel("Seconds after load stopped")
        if ax.has_data():
            ax.legend(fontsize=8)
    fig.savefig(output/"local-benchmark.svg")
    plt.close(fig)
    if before and after:
        fig, axs=plt.subplots(1,3,figsize=(13,4),layout="constrained")
        fig.suptitle("Local staging · matched 5 VU runs · identical configuration")
        labels = ["Baseline", "Control repeat"]
        measures = ["avg_ms", "p95_ms", "p99_ms"]
        for i,group in enumerate((before, after)):
            axs[0].bar([j + (i-.5)*.35 for j in range(3)], [median(r[k] for r in group) for k in measures],
                       width=.35, label=labels[i])
        axs[0].set_xticks(range(3), ["Average", "P95", "P99"])
        axs[0].set_ylabel("Response time (ms)")
        axs[0].legend()
        for ax,(name,title) in zip(axs[1:],(("req_s","Throughput (req/s)"),("error_rate","HTTP error (%)"))):
            scale = 100 if name == "error_rate" else 1
            values = [scale * median(r[name] for r in group) for group in (before, after)]
            bars = ax.bar(labels, values, color=["C0", "C1"])
            formats = [f"{value:.3f}" if name == "req_s" else f"{value:g}%" for value in values]
            ax.bar_label(bars, labels=formats, padding=3)
            ax.set_ylim(0, max(1, 1.15 * max(values)))
            ax.set_title(title)
        fig.savefig(output/"local-before-after.svg")
        plt.close(fig)


def export_telemetry(result, output):
    fields = ("run", "phase", "timestamp", "container", "cpu_pct_one_core", "ram_bytes",
              "memory_limit_bytes", "network_rx_bytes", "network_tx_bytes", "block_read_bytes",
              "block_write_bytes", "health", "restarts", "oom", "host_load_1m", "host_disk_free_bytes")
    with output.open("w", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(fields)
        for run in result:
            for index, point in enumerate(run["points"]):
                state = point["containers"]
                for stats in point["stats"]:
                    name = stats["Name"].split("-")[-2]
                    memory, limit = (number_bytes(v) for v in stats["MemUsage"].split("/"))
                    rx, tx = (number_bytes(v) for v in stats["NetIO"].split("/"))
                    read, written = (number_bytes(v) for v in stats["BlockIO"].split("/"))
                    writer.writerow((run["run"], point.get("phase", "workload" if index else "before"),
                                     point["timestamp"], name, float(stats["CPUPerc"].rstrip("%")),
                                     memory, limit, rx, tx, read, written, state[name]["health"],
                                     state[name]["restart_count"], state[name]["oom"], point["host_load"][0],
                                     point.get("host_disk_free_bytes", "UNAVAILABLE")))


def export_soak(run, output):
    folder = ROOT / "soak" / run["run"]
    start = datetime.fromisoformat(run["started_at"]).timestamp()
    finish = start + run["duration_s"]
    windows = {"first_5m": [], "last_5m": []}
    with (folder/"http-metrics.ndjson").open() as stream:
        for line in stream:
            point = json.loads(line)
            if point["type"] != "Point" or point["metric"] != "http_req_duration":
                continue
            data = point["data"]
            timestamp = datetime.fromisoformat(data["time"]).timestamp()
            if start <= timestamp < start + 300:
                windows["first_5m"].append(data["value"])
            elif finish - 300 <= timestamp < finish:
                windows["last_5m"].append(data["value"])
    db = json.loads((folder/"database.json").read_text())
    readings = [p for p in run["points"] if "host_disk_free_bytes" in p]
    report = {
        "run": run["run"], "status": run["status"],
        "elapsed_ms": run["summary"]["elapsed_ms"],
        "probe_samples": len(run["points"]), "db_samples": len(db),
        "connections": {"start": db[0]["connections"], "end": db[-1]["connections"],
                        "peak": max(p["connections"] for p in db),
                        "idle_in_transaction_peak": max(p["idle_in_transaction"] for p in db)},
        "database_size_bytes": {"start": db[0]["database_bytes"], "end": db[-1]["database_bytes"]},
        "host_disk_free_bytes": {"start": readings[0]["host_disk_free_bytes"], "end": readings[-1]["host_disk_free_bytes"]},
        "writable_layer_before_bytes": run["writable_layer_bytes_before"],
        "writable_layer_after_bytes": run["writable_layer_bytes_after"],
        "windows": {},
    }
    for name, values in windows.items():
        lower, upper = (start, start+300) if name == "first_5m" else (finish-300, finish)
        memories = [sum(number_bytes(v["MemUsage"].split("/")[0]) for v in p["stats"])/1024**2
                    for p in readings if lower <= datetime.fromisoformat(p["timestamp"]).timestamp() < upper]
        report["windows"][name] = {"requests": len(values),
                                    "p95_ms": quantiles(values, n=20, method="inclusive")[-1] if len(values)>1 else None,
                                    "median_ram_mib": median(memories) if memories else None}
    output.write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    import sys
    result = list(completed_runs())
    out = ROOT/"evidence"
    columns="category run status profile vus rps duration_s request_count avg_ms p50_ms p90_ms p95_ms p99_ms req_s error_rate business http429 http4xx http5xx timeout connections dropped_iterations cpu_peak_one_core_pct mem_peak_mib disk_io_delta_bytes network_io_delta_bytes first_healthy_probe_seconds stop_reason".split()
    table=[{name:r.get(name) for name in columns} for r in result]
    (out/"results.json").write_text(json.dumps(table,indent=2)+"\n")
    with (out/"results.csv").open("w",newline="") as f:
        writer = csv.DictWriter(f,fieldnames=columns)
        writer.writeheader()
        writer.writerows(table)
    export_telemetry(result, out/"telemetry.csv")
    before, control = matched_workloads(result)
    if before and control:
        export_comparison(before, control, out/"comparison.json")
    if result and "--chart" in sys.argv:
        export_chart(result, out, before, control)
    for run in result:
        if run["category"] == "soak" and run["status"] == "PASS" and run["duration_s"] >= 1800:
            export_soak(run, out/(run["run"]+"-summary.json"))
