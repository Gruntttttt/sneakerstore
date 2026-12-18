"""Summarize finished login remediation runs and matched frontend probes."""

import json
from datetime import datetime
from pathlib import Path
from statistics import mean, median, quantiles
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from results import number_bytes

ROOT = Path(__file__).resolve().parents[3]
ART = ROOT / "artifacts/performance/local/login-remediation"


def stats(values):
    p = quantiles(values, n=100, method="inclusive")
    return {"n": len(values), "avg": mean(values), "p50": median(values), "p95": p[94],
            "p99": p[98], "max": max(values)}


def collect(variant):
    runs = []
    for path in sorted(ART.glob(f"{variant}-*/manifest.json")):
        folder = path.parent
        manifest = json.loads(path.read_text())
        requests = json.loads((folder/"requests.json").read_text())
        trace = json.loads((folder/"trace.json").read_text())
        telemetry = [json.loads(line) for line in (folder/"telemetry.ndjson").read_text().splitlines()]
        assert all(r["status"] == 200 and r["business"] and r["logout"] for r in requests)
        end, start = (datetime.fromisoformat(manifest[part]) for part in ("ended","started"))
        wall_seconds = (end-start).total_seconds()
        b, a = (manifest[f"cgroups_{x}"]["backend"]["cpu.stat"] for x in ("before","after"))
        cpu = {k:a[k]-b[k] for k in ("usage_usec","nr_periods","nr_throttled","throttled_usec")}
        ram_limit_rows = [x for p in telemetry for x in p["stats"] if x["Name"].endswith("-backend-1")]
        ram_peak = max(number_bytes(x["MemUsage"].split("/")[0]) for x in ram_limit_rows)/1024**2
        phase = {str(c): stats([r["ms"] for r in requests if r["concurrency"] == c]) for c in (1,2)}
        counters = {}
        for key in ("BlockIO", "NetIO"):
            counters[key] = [sum(number_bytes(item[key].split("/")[i]) for item in p["stats"])
                             for i in range(2) for p in (telemetry[0], telemetry[-1])]
            counters[key] = [counters[key][i+1]-counters[key][i] for i in (0,2)]
        runs.append((manifest, requests, trace, {"name": folder.name, "login_latency_ms": phase,
                     "wall_seconds": wall_seconds, "backend_cpu": cpu,
                     "backend_cpu_peak_pct": max(float(r["CPUPerc"].rstrip("%")) for r in ram_limit_rows),
                     "backend_ram_peak_mib": ram_peak, "traffic_bytes": counters}))
    if not runs:
        return None
    m = runs[0][0]
    for manifest, _, _, _ in runs[1:]:
        for key in ("images","slots","dataset","configuration_sha256","cpu_millicores","memory_mib"):
            assert m[key] == manifest[key], key
    report = {"config": {k:m[k] for k in ("images","slots","dataset","configuration_sha256","cpu_millicores","memory_mib")},
              "runs": [r[3] for r in runs], "request_count":sum(len(r[1]) for r in runs)}
    groups = [(r, {x["id"]:x for x in trace["backend"]}, {x["rid"]:x for x in trace["gateway"]})
              for _, requests, trace, _ in runs for r in requests]
    for c, label in ((1,"sequential"), (2,"concurrent")):
        rows = [(r,b[r["id"]],g[r["id"]]) for r,b,g in groups if r["concurrency"] == c]
        report[label] = {
            "login_ms": stats([r["ms"] for r,_,_ in rows]),
            "phases_ms": {k:stats([b[k] for _,b,_ in rows]) for k in
                          ("verify_ms","lookup_ms","session_ms","cart_merge_ms","total_ms")},
            "nginx_ms": stats([float(g["rt"])*1000 for _,_,g in rows]),
            "upstream_ms": stats([float(g["urt"])*1000 for _,_,g in rows]),
            "nginx_minus_upstream_ms": stats([(float(g["rt"])-float(g["urt"]))*1000 for _,_,g in rows]),
            "verification_overlap": sum(b["verifying_on_entry"] == 2 for _,b,_ in rows),
            "business_success": sum(r["business"] for r,_,_ in rows),
            "logout_success": sum(r["logout"] for r,_,_ in rows),
            "cache_status": sorted({g["uc"] for _,_,g in rows}),
            "nginx_limiter_status": sorted({g["lr"] for _,_,g in rows}),
        }
    active_window = 0
    for _, requests, _, _ in runs:
        offsets = {r["offset_s"] for r in requests}
        active_window += sum(max(r["ms"] for r in requests if r["offset_s"]==offset) for offset in offsets)/1000
    report["login_per_s_scheduled"] = report["request_count"]/sum(r[3]["wall_seconds"] for r in runs)
    report["login_per_s_active_batches"] = report["request_count"]/active_window
    report["event_loop_window_p95_ms"] = stats([x["p95_ms"] for _,_,t,_ in runs for x in t["event_loop"]])
    report["event_loop_window_max_ms"] = max(x["max_ms"] for _,_,t,_ in runs for x in t["event_loop"])
    report["event_loop_max_utilization"] = max(x["utilization"] for _,_,t,_ in runs for x in t["event_loop"])
    report["peak_node_rss_mib"] = max(x["rss_bytes"] for _,_,t,_ in runs for x in t["event_loop"])/1024**2
    report["observed_db_connections"] = [m[f"db_{f}"]["connections"] for m,_,_,_ in runs for f in ("before","after")]
    cpu = report["backend_cpu_delta"] = {k:sum(r[3]["backend_cpu"][k] for r in runs)
                                        for k in runs[0][3]["backend_cpu"]}
    cpu["throttled_period_pct"] = 100*cpu["nr_throttled"]/cpu["nr_periods"]
    ssr = ART/f"ssr-{variant}.json"
    if ssr.exists():
        records = json.loads(ssr.read_text())["requests"]
        report["ssr_cache_miss"] = stats([r["ms"] for r in records if r["cache"]=="MISS" and r["status"]==200])
    return report


def render_comparison(result):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, axes = plt.subplots(1, 3, figsize=(12, 4), layout="constrained")
    fig.suptitle("Local staging · matched login and SSR probes · 1 CPU / 560 MiB")
    labels = ("Before", "CPU trial")
    values = [result["before"], result["cpu"]]
    for index, report in enumerate(values):
        latency = [report[group]["login_ms"]["p95"] for group in ("sequential","concurrent")]
        bars = axes[0].bar([x+(index-.5)*.33 for x in range(2)], latency, width=.33, label=labels[index])
        axes[0].bar_label(bars, fmt="%.0f", padding=3)
    axes[0].set_xticks([0,1], ["Sequential", "Concurrent 2"])
    axes[0].set_ylabel("Login P95 (ms)")
    axes[0].legend()
    for ax, measurements, units in (
        (axes[1], [v["backend_cpu_delta"]["throttled_period_pct"] for v in values], "Backend periods throttled (%)"),
        (axes[2], [v["ssr_cache_miss"]["p95"] for v in values], "SSR cache MISS P95 (ms)"),
    ):
        bars = ax.bar(labels, measurements, color=["C0", "C1"])
        ax.bar_label(bars, fmt="%.1f", padding=3)
        ax.set_ylim(0, 1.20*max(measurements))
        ax.set_ylabel(units)
    axes[0].set_ylim(0, 1.20*max(v["concurrent"]["login_ms"]["p95"] for v in values))
    fig.savefig(ART/"login-cpu-trial.svg")
    plt.close(fig)


if __name__=="__main__":
    result = {variant: summary for variant in ("before","cpu") if (summary:=collect(variant))}
    if len(result) == 2:
        fields = ("images","slots","dataset","configuration_sha256","memory_mib")
        assert all(result["before"]["config"][k]==result["cpu"]["config"][k] for k in fields)
        assert sum(result["before"]["config"]["cpu_millicores"].values()) ==             sum(result["cpu"]["config"]["cpu_millicores"].values()) == 1000
    (ART/"comparison.json").write_text(json.dumps(result,indent=2)+"\n")
    if len(result) == 2 and "--chart" in sys.argv:
        render_comparison(result)
