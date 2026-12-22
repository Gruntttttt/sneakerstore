#!/usr/bin/env python3
"""Validate, stage or enable the Windows recovery resources on local Grafana."""

import argparse
from datetime import datetime, timezone
from getpass import getpass
import json
import os
from math import isfinite
from pathlib import Path
import re
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from grafana_rules import DASHBOARD, WINDOWS_INSTANCE, WINDOWS_JOB, build_group
from nginx_grafana import NginxQueries

FOLDER = "sneakerstore-p57-recovery"
FOLDER_TITLE = "SneakerStore Shop and Nginx"
RECEIVER = "SneakerStore Telegram"
HOST_GROUP = "VPS Monitoring"
HOST_RULES = {"VPS High CPU", "VPS High RAM", "VPS High Disk Usage", "VPS Node Exporter Down"}
RULES_API = "/api/v1/provisioning/alert-rules"
SELECTOR = f"{{job={json.dumps(WINDOWS_JOB)},instance={json.dumps(WINDOWS_INSTANCE)}}}"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


class Grafana:
    def __init__(self, token):
        self.http = build_opener(ProxyHandler({}), NoRedirect())
        self.headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

    def call(self, path, method="GET", body=None, missing=False):
        data = None if body is None else json.dumps(body).encode()
        request = Request("http://127.0.0.1:3000" + path, data=data, headers=self.headers, method=method)
        try:
            with self.http.open(request, timeout=8) as response:
                return json.load(response)
        except HTTPError as error:
            if missing and error.code == 404:
                return None
            raise ValueError(f"Grafana {method} {path.split('?')[0]} returned HTTP {error.code}") from None


def package(datasource, org=1):
    dashboard = json.loads(Path(__file__).with_name("sneakerstore-shop-dashboard.json").read_text(encoding="utf-8"))
    dashboard = json.loads(json.dumps(dashboard).replace("${DS_PROMETHEUS}", datasource))
    del dashboard["__inputs"]
    instance = next(variable for variable in dashboard["templating"]["list"] if variable["name"] == "instance")
    instance["current"].update(text=WINDOWS_INSTANCE, value=WINDOWS_INSTANCE)
    shop = build_group(FOLDER, datasource, org, WINDOWS_JOB, WINDOWS_INSTANCE, RECEIVER)
    nginx = NginxQueries(WINDOWS_JOB, WINDOWS_INSTANCE).group(
        FOLDER, datasource, org, WINDOWS_JOB, WINDOWS_INSTANCE, RECEIVER
    )
    return dashboard, (shop, nginx)


def check_queries(api, datasource, dashboard, groups, evidence):
    base = "/api/datasources/proxy/uid/" + quote(datasource, safe="") + "/api/v1/query?"

    def query(name, expr):
        result = api.call(base + urlencode({"query": expr}))
        if result["status"] != "success" or result["data"]["resultType"] != "vector":
            raise ValueError(f"Unexpected Prometheus response for {name}")
        values = [float(row["value"][1]) for row in result["data"]["result"]]
        evidence[name] = {"series": len(values), "non_finite": sum(not isfinite(value) for value in values)}
        return values

    health = [
        ("up", "up" + SELECTOR, lambda v: v == [1]),
        ("scrape_age", "time() - timestamp(up" + SELECTOR + ")", lambda v: len(v) == 1 and 0 <= v[0] < 60),
        ("textfile_error", "node_textfile_scrape_error" + SELECTOR, lambda v: v == [0]),
    ]
    for kind, stamp in (("shop", "sneakerstore_sample_unixtime"), ("nginx", "sneakerstore_nginx_sample_unixtime")):
        health.extend([
            (kind + "_age", "time() - " + stamp + SELECTOR, lambda v: len(v) == 1 and -2 <= v[0] < 90),
            (kind + "_updates", "changes(" + stamp + SELECTOR + "[90s])", lambda v: len(v) == 1 and v[0] > 0),
        ])
    health.extend([
        ("nginx_coverage", "time() - sneakerstore_nginx_complete_since_unixtime" + SELECTOR,
         lambda v: len(v) == 1 and v[0] >= 300),
        ("nginx_requests", "sneakerstore_nginx_requests_total" + SELECTOR,
         lambda v: len(v) == 1 and isfinite(v[0]) and v[0] >= 0),
        ("nginx_parser_errors", "increase(sneakerstore_nginx_parse_errors_total" + SELECTOR + "[5m])",
         lambda v: v == [0]),
        ("nginx_log_gaps", "increase(sneakerstore_nginx_gaps_total" + SELECTOR + "[5m])", lambda v: v == [0]),
    ])
    failures = []
    for name, expr, valid in health:
        values = query(name, expr)
        evidence[name]["values"] = [value for value in values if isfinite(value)]
        if not valid(values):
            failures.append(name)
    for panel in dashboard["panels"]:
        for target in panel.get("targets", []):
            expr = target["expr"].replace("$job", WINDOWS_JOB).replace("$instance", WINDOWS_INSTANCE)
            query(f"panel_{panel['id']}_{target['refId']}", expr)
    for group in groups:
        for rule in group["rules"]:
            name = rule["uid"]
            values = query(name, rule["data"][0]["model"]["expr"])
            if not values and name in ("ss-windows-nginx-5xx", "ss-windows-nginx-latency"):
                evidence[name]["state"] = "LOW_TRAFFIC_OR_NO_OBSERVATIONS"
            elif not values or any(not isfinite(value) or value > 0 for value in values):
                failures.append(name)
    if failures:
        raise ValueError("Data or alert health check failed: " + ", ".join(failures))


def host_snapshot(rules):
    host = {rule["title"]: rule for rule in rules if rule["ruleGroup"] == HOST_GROUP and rule["title"] in HOST_RULES}
    if set(host) != HOST_RULES or sum(rule["title"] in HOST_RULES for rule in rules) != len(HOST_RULES):
        raise ValueError("Expected exactly the four existing host rules in VPS Monitoring")
    return host


def group_path(group):
    return f"/api/v1/provisioning/folder/{FOLDER}/rule-groups/{quote(group['title'], safe='')}"


def check_conflicts(rules, groups):
    expected = {rule["uid"]: rule for group in groups for rule in group["rules"]}
    titles = {rule["title"] for rule in expected.values()}
    expressions = {rule["data"][0]["model"]["expr"] for rule in expected.values()}
    names = {group["title"] for group in groups}
    for rule in rules:
        known = expected.get(rule["uid"])
        if known is None:
            if (rule["title"] in titles or (rule["folderUID"] == FOLDER and rule["ruleGroup"] in names)
                    or any(query["model"].get("expr") in expressions for query in rule["data"])):
                raise ValueError(f"Duplicate alert title or unexpected group member: {rule['title']}")
            continue
        fields = ("title", "ruleGroup", "folderUID", "condition", "for", "noDataState", "execErrState", "labels")
        other = rule.get("notification_settings") or {}
        if (any(rule.get(key) != known[key] for key in fields)
                or rule["data"][0]["model"]["expr"] != known["data"][0]["model"]["expr"]
                or rule["data"][0]["datasourceUid"] != known["data"][0]["datasourceUid"]
                or rule["data"][1]["model"]["expression"] != known["data"][1]["model"]["expression"]
                or other.get("receiver", RECEIVER) != RECEIVER):
            raise ValueError(f"Existing alert differs from recovery package: {rule['uid']}")
    return {rule["uid"]: rule for rule in rules if rule["uid"] in expected}


def apply(api, mode, dashboard, groups, existing):
    folder = api.call(f"/api/folders/{FOLDER}", missing=True)
    if folder and folder["title"] != FOLDER_TITLE:
        raise ValueError("Conflicting recovery folder")
    current = api.call(f"/api/dashboards/uid/{DASHBOARD}", missing=True)
    if current and (current["meta"]["folderUid"] != FOLDER or any(
            current["dashboard"][key] != dashboard[key] for key in ("title", "panels", "templating")
    )):
        raise ValueError("Existing Shop dashboard differs or belongs to another folder")
    if mode == "enable" and (current is None or len(existing) != 8):
        raise ValueError("Stage the dashboard and eight paused rules first")
    if folder is None:
        api.call("/api/folders", "POST", {"uid": FOLDER, "title": FOLDER_TITLE})
    if current is None:
        api.call("/api/dashboards/db", "POST", {"dashboard": dashboard, "folderUid": FOLDER, "overwrite": False})
    for group in groups:
        if mode == "stage" and all(rule["uid"] in existing for rule in group["rules"]):
            continue
        if mode == "stage":
            # POST creates only missing rules. It cannot replace a group or existing UID.
            for rule in group["rules"]:
                if rule["uid"] not in existing:
                    api.call(RULES_API, "POST", {**rule, "isPaused": True})
        else:
            api.call(group_path(group), "PUT", group)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("check", "stage", "enable", "verify", "pause"))
    parser.add_argument("--evidence", required=True, type=Path)
    args = parser.parse_args()
    if not os.environ.get("P5_NODE_EXPORTER_INSTANCE"):
        parser.error("Set P5_NODE_EXPORTER_INSTANCE to the exact Prometheus instance label")
    evidence = {"timestamp_utc": datetime.now(timezone.utc).isoformat(), "mode": args.mode,
                "target": WINDOWS_INSTANCE, "job": WINDOWS_JOB}
    with args.evidence.open("x", encoding="utf-8") as output:
        try:
            token = getpass("Local Grafana service account token: ").strip()
            if not token:
                raise ValueError("A token is required")
            api = Grafana(token)
            source = api.call("/api/datasources/name/prometheus")
            uid = source["uid"]
            if source["type"] != "prometheus" or not re.fullmatch(r"[A-Za-z0-9_-]+", uid):
                raise ValueError("The configured datasource prometheus is not a supported Prometheus datasource")
            dashboard, groups = package(uid, source.get("orgId", 1))
            rules = api.call(RULES_API)
            host = host_snapshot(rules)
            existing = check_conflicts(rules, groups)
            evidence["host_rules"] = sorted(host)
            if args.mode in ("stage", "enable"):
                contacts = api.call("/api/v1/provisioning/contact-points?" + urlencode({"name": RECEIVER}))
                if sum(point["name"] == RECEIVER and point["type"] == "telegram" for point in contacts) != 1:
                    raise ValueError("Expected one Telegram integration in the existing contact point")
            if args.mode in ("check", "enable", "verify"):
                evidence["queries"] = {}
                check_queries(api, uid, dashboard, groups, evidence["queries"])
            if args.mode in ("stage", "enable"):
                apply(api, args.mode, dashboard, groups, existing)
            if args.mode == "pause":
                for rule in existing.values():
                    if not rule["isPaused"]:
                        api.call(RULES_API + "/" + rule["uid"], "PUT", {**rule, "isPaused": True})
            live = api.call(RULES_API)
            evidence["host_rules_unchanged"] = host == host_snapshot(live)
            if not evidence["host_rules_unchanged"]:
                raise ValueError("Host alert snapshot changed")
            recovery = check_conflicts(live, groups)
            evidence["recovery_rules"] = {uid: rule["isPaused"] for uid, rule in sorted(recovery.items())}
            if args.mode in ("enable", "verify") and (len(recovery) != 8 or any(evidence["recovery_rules"].values())):
                raise ValueError("The eight recovery rules are not all active")
            if args.mode == "verify":
                if api.call(f"/api/dashboards/uid/{DASHBOARD}")["meta"]["folderUid"] != FOLDER:
                    raise ValueError("Recovery dashboard is not in its dedicated folder")
                result = api.call("/api/prometheus/grafana/api/v1/rules")
                titles = {rule["title"] for rule in recovery.values()}
                states = {rule["name"]: {"health": rule.get("health"), "state": rule.get("state")}
                          for group in result["data"]["groups"] for rule in group["rules"] if rule["name"] in titles}
                evidence["scheduler"] = states
                if set(states) != titles or any(value["health"] != "ok" or value["state"] != "inactive"
                                                for value in states.values()):
                    raise ValueError("Recovery scheduler is pending, unhealthy, firing or has not evaluated every rule")
            evidence["result"] = "PASS"
        except (ValueError, KeyError, TypeError, OSError, EOFError) as error:
            evidence["result"] = "BLOCKED"
            evidence["reason"] = str(error)
        json.dump(evidence, output, indent=2, ensure_ascii=False, allow_nan=False)
        output.write("\n")
    print(f"{evidence['result']} {args.evidence}")
    if "reason" in evidence:
        print(evidence["reason"])
    return int(evidence["result"] != "PASS")


if __name__ == "__main__":
    raise SystemExit(main())
