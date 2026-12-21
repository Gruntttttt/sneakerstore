#!/usr/bin/env python3
"""Build the dedicated Grafana Alerting Provisioning API rule group."""

import argparse
import json
from pathlib import Path

GROUP = "SneakerStore"
DASHBOARD = "sneakerstore-shop-telemetry"
THRESHOLDS = Path(__file__).with_name("thresholds.json")


def rule_sets(job, instance):
    t = json.loads(THRESHOLDS.read_text())
    selector = f"job={json.dumps(job)},instance={json.dumps(instance)}"

    def metric(name, extra=""):
        return f"{name}{{{selector}{',' + extra if extra else ''}}}"

    def shop(name, extra=""):
        return metric("sneakerstore_" + name, extra)

    def fresh(expr):
        return f"({expr}) and on(job,instance) ({good})"

    stamp = shop("sample_unixtime")
    age = f"(time() - {stamp})"
    good = (f"({age} >= -2 and {age} < 90) and on(job,instance) ({metric('up')} == 1)"
            f" and on(job,instance) ({metric('node_textfile_scrape_error')} == 0)")
    idle = metric("node_cpu_seconds_total", 'mode="idle"')
    cpu = f"100 * (1 - avg by (job,instance) (rate({idle}[2m])))"
    ram = f"({metric('node_memory_MemAvailable_bytes')} / 1048576)"
    disk_root = metric("node_filesystem_avail_bytes", 'mountpoint="/"')
    disk = f"{fresh(shop('disk_free_mib'))} or on(job,instance) ({disk_root} / 1048576)"
    current_memory = shop("group_memory_bytes", 'service!="slice"')
    limit = shop("group_memory_limit_bytes", 'service!="slice"')
    probe = shop("probe_up", 'probe!="backend_readiness"')
    running = shop("container_running", 'service!="cloudflared"')
    health = shop("container_state", 'state="unhealthy"')
    failed_health = f"(sum by(job,instance,service) ({health})) or on(job,instance,service) ({running} * 0)"
    seen_twice = f"(changes({stamp}[75s]) > 0)"
    failed_container = f"clamp_max((({running} == bool 0) + {failed_health}), 1)"
    service_down = fresh(f"((max_over_time({probe}[75s]) == bool 0)"
                         f" or (min_over_time(({failed_container})[75s:15s]) == bool 1))"
                         f" and on(job,instance) {seen_twice}")
    started = shop("container_started_unixtime")
    restart = shop("container_restart_count")
    oom = shop("group_oom_kills_total", 'service="slice"')
    # changes detects Docker restarts/replacements even when RestartCount resets. A rise in
    # RestartCount is evaluated separately so a reset to zero is never counted as a restart.
    # The started metric is missing while stopped. Merge true results before the normal fallback.
    restart_expr = (f"(changes({started}[5m]) > 0) or on(job,instance,service) (delta({restart}[5m]) > 0)"
                    f" or on(job,instance,service) ({restart} * 0)")
    return [
        ("cpu-high", "CPU High", "warning", "5m", f"({cpu}) > bool {t['host_cpu_warn_pct']}", None),
        ("cpu-critical", "CPU Critical", "critical", "1m", f"({cpu}) > bool {t['host_cpu_abort_pct']}", None),
        ("ram-low", "RAM Low", "warning", "1m", f"{ram} < bool {t['mem_available_warn_mib']}", None),
        ("ram-critical", "RAM Critical", "critical", "30s", f"{ram} < bool {t['mem_available_abort_mib']}", None),
        ("disk-low", "Disk Low", "warning", "1m", f"({disk}) < bool {t['disk_warn_mib']}", None),
        ("disk-critical", "Disk Critical", "critical", "30s", f"({disk}) < bool {t['disk_abort_mib']}", None),
        ("memory-high", "Container Memory High", "warning", "1m",
         fresh(f"({current_memory} / ({limit} > 0)) > bool {t['slice_memory_warn_pct'] / 100}"), 3),
        ("service-down", "Service Down", "critical", "0s", service_down, 6),
        ("restart", "Container Restart", "warning", "0s", fresh(restart_expr), 12),
        ("oom", "OOM Detected", "critical", "0s",
         fresh(f"(increase({oom}[5m]) > bool 0) and {oom}"), 13),
        ("stale", "Collector Stale", "critical", "0s",
         f"(vector(1) unless on() ({good})) or vector(0)", 11),
    ]


def build_group(folder, datasource, org, job, instance, receiver=None, group=GROUP, specs=None):
    rules = []
    for slug, title, severity, pending, expr, panel in (rule_sets(job, instance) if specs is None else specs):
        rule = {
            "uid": "ss-" + slug, "title": title, "ruleGroup": group, "folderUID": folder,
            "orgID": org, "condition": "B", "for": pending, "isPaused": receiver is None,
            "noDataState": "Alerting" if slug == "stale" else "OK", "execErrState": "Error",
            "labels": {"project": "sneakerstore", "severity": severity},
            "annotations": {"summary": f"SneakerStore · {title}"},
            "data": [{
                "refId": "A", "queryType": "", "relativeTimeRange": {"from": 600, "to": 0},
                "datasourceUid": datasource,
                "model": {"refId": "A", "expr": expr, "instant": True, "range": False, "intervalMs": 30000,
                          "maxDataPoints": 43200, "datasource": {"type": "prometheus", "uid": datasource}},
            }, {
                "refId": "B", "queryType": "", "relativeTimeRange": {"from": 0, "to": 0},
                "datasourceUid": "__expr__",
                "model": {"refId": "B", "expression": "$A > 0", "type": "math", "intervalMs": 1000,
                          "maxDataPoints": 43200, "datasource": {"type": "__expr__", "uid": "__expr__"}},
            }],
        }
        if panel:
            rule["annotations"].update({"__dashboardUid__": DASHBOARD, "__panelId__": str(panel)})
        if receiver:
            rule["notification_settings"] = {
                "receiver": receiver, "group_by": ["project", "severity", "alertname"],
                "group_wait": "30s", "group_interval": "5m", "repeat_interval": "4h",
            }
        rules.append(rule)
    return {"title": group, "folderUid": folder, "interval": 30, "rules": rules}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--folder", required=True, help="UID of the dedicated Grafana folder")
    parser.add_argument("--datasource", required=True, help="UID of the existing Prometheus datasource")
    parser.add_argument("--org", type=int, default=1)
    parser.add_argument("--job", default="linux-server")
    parser.add_argument("--instance", default="127.0.0.1:9100")
    parser.add_argument("--receiver", help="Existing, approved SneakerStore contact point. Omit to pause all rules.")
    args = parser.parse_args()
    print(json.dumps(build_group(**vars(args)), indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
