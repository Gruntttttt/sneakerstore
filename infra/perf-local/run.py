#!/usr/bin/env python3
"""Run k6 only through the registered local staging gateway."""

import argparse
from datetime import datetime, timezone
import fcntl
import hashlib
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
import re
import shutil
from pathlib import Path
import subprocess
import sys
import time
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "loadtest"))
controller_spec = spec_from_file_location("safety", ROOT / "loadtest/safety-controller.py")
controller = module_from_spec(controller_spec)
controller_spec.loader.exec_module(controller)

PROJECT = "sneakerstore-perf-local"
ORIGIN = "http://127.0.0.1:18188"
SERVICES = {"gateway", "frontend", "backend", "postgres"}
DOCKER = ["docker", "--context", "desktop-linux"]


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


HTTP = build_opener(ProxyHandler({}), NoRedirect())


def docker(*args):
    return subprocess.check_output([*DOCKER, *args], text=True, timeout=8)


def registered():
    ids = docker("ps", "-a", "--filter", "label=com.docker.compose.project=" + PROJECT, "--format", "{{.ID}}").split()
    if len(ids) != 4:
        raise ValueError("expected exactly four dedicated staging containers")
    containers = json.loads(docker("inspect", *ids))
    result = {c["Config"]["Labels"]["com.docker.compose.service"]: c for c in containers}
    if set(result) != SERVICES:
        raise ValueError("unexpected services")
    if result["gateway"]["NetworkSettings"]["Ports"].get("8080/tcp") != [{"HostIp":"127.0.0.1","HostPort":"18188"}]:
        raise ValueError("gateway binding not registered")
    if any(bindings for name, c in result.items() if name != "gateway"
           for bindings in (c["NetworkSettings"]["Ports"] or {}).values()):
        raise ValueError("unexpected published port")
    if sum(c["HostConfig"]["NanoCpus"] for c in containers) > 10**9 or any(
        c["HostConfig"]["NanoCpus"] <= 0 or c["HostConfig"]["Memory"] <= 0
        or c["HostConfig"]["MemorySwap"] != c["HostConfig"]["Memory"] for c in containers
    ) or sum(c["HostConfig"]["Memory"] for c in containers) > 2 * 1024**3:
        raise ValueError("resource limits not registered")
    return result


def health():
    for path in ("/healthz", "/frontend-health", "/api/health/live", "/api/health"):
        with HTTP.open(ORIGIN + path, timeout=2) as reply:
            if reply.status != 200:
                raise ValueError("health not ready")
            if path == "/api/health":
                body = json.load(reply)
                if body.get("database") != "up" or body.get("version") != "local-perf":
                    raise ValueError("unexpected target readiness or release")


def verify_state(current, original):
    if current.keys() != original.keys():
        raise ValueError("container set changed")
    for name, c in current.items():
        state = c["State"]
        if (not state["Running"] or state["OOMKilled"] or state.get("Health", {}).get("Status") != "healthy"
                or c["RestartCount"] != original[name]["RestartCount"] or c["Id"] != original[name]["Id"]):
            raise ValueError("container crash, OOM, restart or unhealthy: " + name)


def observe(original):
    disk_free = shutil.disk_usage(ROOT).free
    if disk_free < 2 * 1024**3:
        raise ValueError("local disk free below 2 GiB")
    current = registered()
    verify_state(current, original)
    health()
    output = docker("stats", "--no-stream", "--format", "{{json .}}", *(c["Id"] for c in current.values()))
    stats = [json.loads(line) for line in output.splitlines()]
    if len(stats) != len(SERVICES):
        raise ValueError("missing Docker stats")
    return {
        "timestamp": datetime.now(timezone.utc).isoformat(), "host_load": os.getloadavg(),
        "host_disk_free_bytes": disk_free,
        "containers": {n: {"health": c["State"]["Health"]["Status"], "oom": c["State"]["OOMKilled"],
                           "restart_count": c["RestartCount"]} for n, c in current.items()},
        "stats": stats,
    }


def read_cgroups(original):
    snapshots = {}
    for name, container in original.items():
        files = {}
        for file in ("cpu.stat", "memory.events"):
            try:
                text = docker("exec", container["Id"], "cat", "/sys/fs/cgroup/" + file)
                files[file] = {key: int(value) for key, value in map(str.split, text.splitlines())}
            except (ValueError, subprocess.SubprocessError):
                files[file] = "UNAVAILABLE"
        snapshots[name] = files
    return snapshots


def database_sample(original):
    values = docker(
        "exec", original["postgres"]["Id"], "psql", "-XAt", "-U", "perf", "-d", "sneakerstore_perf",
        "-v", "ON_ERROR_STOP=1", "-c",
        """SELECT json_build_object(
          'connections', count(*), 'active', count(*) FILTER (WHERE state = 'active'),
          'idle_in_transaction', count(*) FILTER (WHERE state = 'idle in transaction'),
          'database_bytes', pg_database_size(current_database()))
          FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> pg_backend_pid()""",
    )
    return {"timestamp": datetime.now(timezone.utc).isoformat(), **json.loads(values)}


def writable_sizes(original):
    raw = docker("inspect", "--size", *(c["Id"] for c in original.values()))
    return {c["Config"]["Labels"]["com.docker.compose.service"]: c.get("SizeRw", "UNAVAILABLE")
            for c in json.loads(raw)}


def catalog_latency():
    start = time.monotonic()
    with HTTP.open(ORIGIN + "/api/storefront/products/perf-local-perf-v1", timeout=2) as response:
        if response.status != 200 or json.load(response)["product"]["slug"] != "perf-local-perf-v1":
            raise ValueError("recovery catalog probe failed")
    return round(1000 * (time.monotonic() - start), 3)


def validate_run(args):
    if not re.fullmatch(r"[a-zA-Z0-9_-]{8,48}", args.output.name):
        raise ValueError("run ID must have 8–48 safe characters")
    if args.origin != ORIGIN or args.scope != "LOCAL_RESOURCE_CONSTRAINED_BENCHMARK":
        raise ValueError("target/scope rejected")
    if not 1 <= args.vus <= 50 or not 1 <= args.rps <= 40 or not 5 <= args.duration <= 3600:
        raise ValueError("workload exceeds local limits")
    if args.profile in ("login", "cart", "checkout") and args.vus > 2:
        raise ValueError("only two fixture accounts")


def execute(args):
    validate_run(args)
    original = registered()
    observe(original)
    out = args.output.resolve()
    allowed = ROOT / "artifacts/performance/local"
    if not out.is_relative_to(allowed):
        raise ValueError("artifact path outside local run tree")
    out.mkdir(parents=True, exist_ok=False)
    settings = {key: value for key, value in os.environ.items()
                if key not in ("HTTP_PROXY","HTTPS_PROXY","ALL_PROXY","http_proxy","https_proxy","all_proxy")
                and not key.startswith(("K6_", "TEST_", "PLACE_ORDER", "ALLOW_WRITES", "FIXTURE_", "PRODUCT_"))}
    settings.update(BASE_URL=ORIGIN, RUN_ID=out.name, TEST_VUS=str(args.vus), TEST_DURATION_S=str(args.duration),
                    TEST_RPS=str(args.rps), AUTH_PROFILE=args.profile, K6_NO_USAGE_REPORT="true",
                    ITERATIONS_PER_VU="1",
                    REQUEST_PACE_RPS="0" if args.profile=="rate-limit" else str(args.rps),
                    PRODUCT_SLUG="perf-local-perf-v1", PRODUCT_ID="perf-local-perf-v1-product",
                    PRODUCT_VARIANT_ID="perf-local-perf-v1-variant", SUMMARY_PATH=str(out / "summary.json"),
                    EXPECT_429="true" if args.profile=="rate-limit" else "false")
    if args.profile in ("login","cart","checkout"):
        password = os.environ["PERF_FIXTURE_PASSWORD"]
        settings.update(TEST_ACCOUNTS_JSON=json.dumps([{"email": f"perf-local-perf-v1-{i}@example.invalid",
            "password": password} for i in (1,2)]), ALLOW_WRITES="true", FIXTURE_ORIGIN=ORIGIN,
            PLACE_ORDER="true" if args.profile=="checkout" else "false", TEST_RECEIVER_PHONE="0900000000")
    if args.profile == "rate-limit":
        settings["PERF_RATE_LAYER"] = args.rate_layer
        source = ROOT / "infra/perf-local/rate-limit.js"
    elif args.profile in ("stress", "spike") or (args.profile == "load" and args.vus > 25):
        settings["PERF_CATALOG_MODE"] = args.profile
        source = ROOT / "infra/perf-local/catalog-stagger.js"
    else:
        source = ROOT / "loadtest" / (controller.SCENARIOS[args.profile] + ".js")
    paths = [ROOT/"docker-compose.perf-local.yml", *sorted((ROOT/"infra/perf-local").glob("*.conf")),
             *sorted((ROOT/"infra/nginx/shop").glob("*.conf")), ROOT/"infra/nginx/nginx.conf",
             source, *sorted((ROOT/"loadtest/lib").glob("*.js"))]
    meta = {"scope":args.scope, "origin": ORIGIN, "release": "local-perf",
            "profile":args.profile,"vus":args.vus,"rps":args.rps,
            "duration_s":args.duration,"dataset":"local-perf-v1","cache_state":args.cache,
            "commit":subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip(),
            "docker":docker("version","--format","{{.Server.Version}}").strip(),
            "k6":subprocess.check_output([args.k6,"version"],text=True).strip(),
            "containers":{n: {"image":c["Image"], "architecture":docker("image","inspect",c["Image"],"--format","{{.Architecture}}").strip(),
                             "nano_cpus":c["HostConfig"]["NanoCpus"],"memory_bytes":c["HostConfig"]["Memory"]}
                          for n,c in original.items()},
            "config_hashes":{str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}}
    path = out / "manifest.json"
    if args.profile == "rate-limit":
        meta["rate_limit_layer"] = args.rate_layer
    empty = out / "k6-config.json"
    empty.write_text("{}\n")
    meta["cgroups_before"] = read_cgroups(original)
    db_points = []
    if args.profile == "soak":
        meta["writable_layer_bytes_before"] = writable_sizes(original)
        db_points.append(database_sample(original))
        next_db_sample = time.monotonic() + 60
    recovery = []
    if args.profile in ("stress", "spike"):
        recovery.append({"phase": "before", "catalog_ms": catalog_latency()})
    with (out/"telemetry.ndjson").open("w") as stream, (out/"k6.log").open("w") as log:
        before = observe(original)
        stream.write(json.dumps(before) + "\n")
        meta["started_at"] = datetime.now(timezone.utc).isoformat()
        child = subprocess.Popen([args.k6,"run","--quiet","--config",str(empty),"--out",
                                  "json="+str(out/"http-metrics.ndjson"),str(source)],
                                  stdout=log,stderr=subprocess.STDOUT,env=settings,start_new_session=True)
        deadline = time.monotonic()+args.duration+15
        excessive = 0
        reason = None
        try:
            while child.poll() is None:
                if time.monotonic()>deadline:
                    raise ValueError("execution deadline")
                t = time.monotonic()
                data = observe(original)
                if time.monotonic()-t > 10:
                    raise ValueError("stale telemetry")
                stream.write(json.dumps(data)+"\n")
                stream.flush()
                over = any(float(x["MemPerc"].rstrip("%")) >= 95 for x in data["stats"])
                excessive = excessive + 1 if over else 0
                if excessive >= 2:
                    raise ValueError("two samples at or above 95% container memory")
                if args.profile == "soak" and time.monotonic() >= next_db_sample:
                    db_points.append(database_sample(original))
                    next_db_sample = time.monotonic() + 60
                time.sleep(1)
        except (OSError, ValueError, subprocess.SubprocessError, KeyboardInterrupt) as exc:
            reason = str(exc) if not isinstance(exc, KeyboardInterrupt) else "operator interrupt"
            controller.stop(child, {"interrupt_grace_s":3,"terminate_grace_s":2})
        meta["finished_at"] = datetime.now(timezone.utc).isoformat()
        meta["exit_code"], meta["stop_reason"] = child.wait(), reason
        start = time.monotonic()
        try:
            stream.write(json.dumps({"phase":"recovery", **observe(original)})+"\n")
            meta["first_healthy_probe_seconds"] = round(time.monotonic()-start,3)
        except (OSError, ValueError, subprocess.SubprocessError):
            meta["first_healthy_probe_seconds"] = None
        if recovery:
            for _ in range(6):
                try:
                    health()
                    recovery.append({"phase": "recovery", "after_s": round(time.monotonic() - start, 3),
                                     "catalog_ms": catalog_latency()})
                except (OSError, ValueError, KeyError) as exc:
                    recovery.append({"phase": "recovery", "after_s": round(time.monotonic() - start, 3),
                                     "error": str(exc)})
                time.sleep(2)
            (out/"recovery.json").write_text(json.dumps(recovery, indent=2)+"\n")
    if db_points:
        try:
            db_points.append(database_sample(original))
            meta["writable_layer_bytes_after"] = writable_sizes(original)
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            reason = meta["stop_reason"] = "missing final database sample: " + str(exc)
        (out/"database.json").write_text(json.dumps(db_points, indent=2)+"\n")
    meta["cgroups_after"] = read_cgroups(original)
    for name in original:
        before_events = meta["cgroups_before"][name]["memory.events"]
        after_events = meta["cgroups_after"][name]["memory.events"]
        if isinstance(before_events, dict) and isinstance(after_events, dict) and after_events["oom_kill"] > before_events["oom_kill"]:
            meta["stop_reason"] = "OOM event: " + name
            reason = meta["stop_reason"]
    try:
        summary = json.loads((out / "summary.json").read_text())
        required = {"login": {"login"}, "cart": {"login", "cart", "cart_cleanup"},
                    "checkout": {"login", "cart", "checkout", "cart_cleanup", "order_cleanup"}}.get(
                        args.profile, {"homepage", "listing", "search", "detail"} if args.profile != "rate-limit" else set())
        valid = summary["http_duration_ms"]["p99"] is not None and all(
            summary["transaction_metrics"].get("shop_business_success{transaction:" + name + "}", {}).get("rate", 0) >= 0.99
            for name in required)
        if args.profile in ("load", "stress", "spike", "soak"):
            metrics = summary["metrics"]
            valid = valid and metrics["native_http_failed"]["rate"] <= 0.01 and all(
                metrics[name]["rate"] == 0 for name in ("http_5xx", "timeouts", "connection_errors"))
        if recovery:
            valid = valid and all("error" not in entry and entry["catalog_ms"] < 500 for entry in recovery)
    except (OSError, ValueError, KeyError, TypeError):
        valid = False
    meta["status"] = "ABORTED" if reason else "PASS" if valid and meta["exit_code"]==0 and meta["first_healthy_probe_seconds"] is not None else "FAIL"
    temporary_path = path.with_suffix(".json.tmp")
    temporary_path.write_text(json.dumps(meta,indent=2)+"\n")
    temporary_path.replace(path)
    print(out.name,meta["status"],reason or "")
    return 0 if meta["status"]=="PASS" else 1


def run_locked(args):
    validate_run(args)
    root = ROOT / "artifacts/performance/local"
    root.mkdir(parents=True, exist_ok=True)
    with (root / ".run.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit("Another local SneakerStore benchmark is running.") from None
        latest = max(root.glob("*/*/manifest.json"), key=lambda p: p.stat().st_mtime_ns, default=None)
        if latest is not None:
            previous = json.loads(latest.read_text())
            if previous["status"] == "ABORTED" and (args.vus > previous["vus"] or args.rps > previous["rps"]):
                raise SystemExit("Safety stop on previous run. Verify recovery at or below its workload first.")
        if args.profile == "rate-limit":
            # Drain the gateway burst and the backend's per-IP minute window between probes.
            time.sleep(60)
        return execute(args)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--origin",default=ORIGIN)
    p.add_argument("--scope",default="LOCAL_RESOURCE_CONSTRAINED_BENCHMARK")
    p.add_argument("--profile",choices=controller.SCENARIOS,required=True)
    p.add_argument("--vus",type=int,required=True)
    p.add_argument("--rps",type=int,required=True)
    p.add_argument("--duration",type=int,required=True)
    p.add_argument("--cache",default="warm-steady")
    p.add_argument("--rate-layer",choices=("nginx","express"),default="nginx")
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--k6",default="k6",help="k6 executable on PATH or an explicit path")
    sys.exit(run_locked(p.parse_args()))
