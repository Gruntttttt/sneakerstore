#!/usr/bin/env python3
"""Shared PromQL for live Nginx panels and the separate Grafana alert group."""

import argparse
import json
from pathlib import Path

from grafana_rules import WINDOWS_INSTANCE, WINDOWS_JOB, build_group

GROUP = "SneakerStore Nginx Windows"
PREFIX = "sneakerstore_nginx_"
DASHBOARD = Path(__file__).with_name("sneakerstore-shop-dashboard.json")


class NginxQueries:
    def __init__(self, job, instance):
        self.selection = f"job={json.dumps(job)},instance={json.dumps(instance)}"
        self.age = f"(time() - {self.metric('sample_unixtime')})"
        self.up = f"up{{{self.selection}}}"
        self.scrape_error = f"node_textfile_scrape_error{{{self.selection}}}"
        self.fresh = (f"(({self.age} >= -2 and {self.age} < 90)"
                      f" and on(job,instance) ({self.up} == 1) and on(job,instance) ({self.scrape_error} == 0))")
        self.complete = f"({self.fresh} and on(job,instance) (time() - {self.metric('complete_since_unixtime')} >= 300))"

    def metric(self, name, extra=""):
        return f"{PREFIX}{name}{{{self.selection}{',' + extra if extra else ''}}}"

    def rate(self, name, extra=""):
        return f"rate({self.metric(name, extra)}[5m])"

    def ratio(self, numerator, denominator):
        return f"(({numerator}) / (({denominator}) > 0))"

    def visible(self, expr):
        return f"({expr}) and on(job,instance) {self.complete}"

    def latency(self, stage, quantile=None):
        base = f"{stage}_duration_seconds"
        count = self.rate(f"{base}_count")
        if quantile is None:
            return self.visible(self.ratio(self.rate(f"{base}_sum"), count))
        return self.visible(f"histogram_quantile({quantile}, {self.rate(f'{base}_bucket')}) and on(job,instance) ({count} > 0)")

    def group(self, folder, datasource, org, job, instance, receiver):
        requests = f"(increase({self.metric('requests_total')}[5m]) >= 30)"
        errors = self.metric("status_total", 'status_class="5xx"')
        error_threshold = self.ratio(f"sum by(job,instance) (rate({errors}[5m]))", self.rate("requests_total"))
        error_count = f"(sum by(job,instance) (increase({errors}[5m])) >= 3)"
        return build_group(folder, datasource, org, job, instance, receiver, group=GROUP, specs=[
            ("nginx-5xx", "Nginx HTTP 5xx Error Rate High", "critical", "2m",
             f"(({error_threshold} > bool 0.02) and on(job,instance) {error_count}) and on(job,instance) {requests} and on(job,instance) {self.complete}", 23),
            ("nginx-latency", "Nginx Request Latency High", "warning", "3m",
             f"({self.latency('request',0.95)}) > bool 1 and on(job,instance) {requests}", 25),
            ("nginx-stale", "Nginx Log Collector Stale", "critical", "0s",
             f"((vector(1) unless on() {self.fresh}) and on() ({self.up} == 1)"
             f" and on() ({self.scrape_error} == 0)) or vector(0)", 30),
        ])


def nginx_panels(datasource, y):
    q = NginxQueries("$job", "$instance")
    requests = q.rate("requests_total")
    cacheable_rate = q.rate("cache_total", 'result!="BYPASS"')
    hit_rate = q.rate("cache_total", 'result="HIT"')
    cacheable = f"sum by(job,instance) ({cacheable_rate})"
    hits = f"sum by(job,instance) ({hit_rate})"
    statuses = [(q.visible(q.rate("status_total")), "{{status_class}}")]
    errors = [(q.visible(q.ratio(f'sum by(job,instance) ({q.rate("status_total", f"status_class={json.dumps(status)}")})', requests)), status)
              for status in ("4xx", "5xx")]
    panels = [
        {"id": 20, "title": "Nginx HTTP Traffic & Performance", "type": "row", "collapsed": False,
         "panels": [], "gridPos": {"x": 0, "y": y, "w": 24, "h": 1}},
    ]

    def add(id, title, unit, targets, description="", instant=False):
        index = len(panels) - 1
        panels.append({
            "id": id, "title": title, "description": description, "type": "stat" if instant else "timeseries",
            "datasource": datasource,
            "gridPos": {"x": 12 * (index % 2), "y": y + 1 + 8 * (index // 2), "w": 12, "h": 8},
            "fieldConfig": {"defaults": {"unit": unit, "noValue": "Chưa đủ dữ liệu"}, "overrides": []},
            "targets": [{"refId": chr(65 + index), "expr": expr, "legendFormat": legend,
                         "datasource": datasource, "instant": instant, "range": not instant}
                        for index, (expr, legend) in enumerate(targets)],
        })

    add(21, "HTTP requests", "reqps", [(q.visible(requests), "Requests/s")])
    add(22, "HTTP status theo nhóm", "reqps", statuses)
    add(23, "Tỷ lệ HTTP 4xx và 5xx", "percentunit", errors)
    add(24, "HTTP 429", "reqps", [(q.visible(q.rate("http_429_total")), "429/s")])
    add(25, "Request latency", "s", [(q.latency("request", val), label) for val, label in
                                     ((None, "Avg"), (0.95, "P95"), (0.99, "P99"))],
        "P95/P99 ước lượng bằng histogram và chỉ có khi quan sát được request.")
    add(26, "Upstream latency", "s", [(q.latency("upstream", val), label) for val, label in
                                      ((None, "Avg"), (0.95, "P95"), (0.99, "P99"))],
        "Mỗi upstream attempt là một quan sát; yêu cầu phục vụ từ cache có thể không có upstream.")
    add(27, "Cache outcomes", "reqps", [(q.visible(q.rate("cache_total")), "{{result}}")])
    add(28, "Cache hit ratio", "percentunit", [(q.visible(q.ratio(hits, cacheable)), "HIT / cacheable")])
    add(29, "Response body traffic", "Bps", [(q.visible(q.rate("body_bytes_total")), "Body bytes/s")])
    add(31, "Nginx error log", "short", [(q.visible(f"increase({q.metric('error_lines_total')}[5m])"), "Warn+ trong 5 phút")])
    add(30, "Tuổi mẫu Nginx collector", "s", [(q.age, "Tuổi mẫu")], "Từ 90 giây là quá hạn.", instant=True)
    add(32, "Parser và tính toàn vẹn log", "short",
        [(f"increase({q.metric(name)}[5m]) and on(job,instance) {q.fresh}", label) for name, label in (
            ("parse_errors_total", "Parser errors"), ("gaps_total", "Log gaps"))],
        "Mất anchor, batch quá lớn hoặc thay container làm gián đoạn cửa sổ số liệu.")
    return panels


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--refresh-dashboard-json", action="store_true")
    p.add_argument("--folder", default="sneakerstore-observability")
    p.add_argument("--datasource")
    p.add_argument("--job", default=WINDOWS_JOB)
    p.add_argument("--instance", default=WINDOWS_INSTANCE)
    p.add_argument("--receiver")
    p.add_argument("--org", default=1, type=int)
    args = p.parse_args()
    if args.refresh_dashboard_json:
        d = json.loads(DASHBOARD.read_text())
        existing = [p for p in d["panels"] if p["id"] < 20]
        for panel in existing:
            if panel["id"] == 9:
                panel["options"]["content"] = (
                    "Các panel Shop yêu cầu mẫu mới và scrape thành công. "
                    "Nginx dùng cửa sổ log đầy đủ 5 phút; latency hoặc cache ratio thiếu dữ liệu khi không có mẫu tương ứng."
                )
        y = max(p["gridPos"]["y"] + p["gridPos"]["h"] for p in existing)
        datasource = {"type": "prometheus", "uid": "${DS_PROMETHEUS}"}
        d["panels"] = existing + nginx_panels(datasource, y)
        DASHBOARD.write_text(json.dumps(d, ensure_ascii=False, indent=2) + "\n")
    else:
        if not args.datasource:
            p.error("--datasource is required for alert rules")
        q = NginxQueries(args.job, args.instance)
        result = q.group(args.folder, args.datasource, args.org, args.job, args.instance, args.receiver)
        print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
