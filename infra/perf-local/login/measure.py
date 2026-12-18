"""Measure fixture logins through the registered staging gateway only."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import fcntl
import hashlib
from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import sys
import threading
import time
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPCookieProcessor, ProxyHandler, Request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import run

AGENT = "SneakerStore-Local-Login-Profile/1"
BASE_CPU = {"gateway": 120, "frontend": 380, "backend": 300, "postgres": 200}
CANDIDATE_CPU = {**BASE_CPU, "frontend": 180, "backend": 500}
MEM = {"gateway": 32, "frontend": 160, "backend": 224, "postgres": 144}
# Fourteen login attempts per window. Express allows fifteen per 60 seconds per IP.
SLOTS = [(t, 1) for t in range(0, 32, 4)] + [(t, 2) for t in (32,40,48,64,71,78,85,92,99,106)]
REPEAT_INTERVAL = 126


def utc():
    return datetime.now(timezone.utc).isoformat()


def login(password, index, barrier):
    client = build_opener(ProxyHandler({}), run.NoRedirect(), HTTPCookieProcessor(CookieJar()))
    email = f"perf-local-perf-v1-{index}@example.invalid"
    payload = json.dumps({"email": email, "password": password}).encode()
    headers = {"User-Agent": AGENT, "Content-Type": "application/json"}
    login_req = Request(run.ORIGIN + "/api/auth/login", data=payload, headers=headers)
    barrier.wait(timeout=3)
    started = time.monotonic()
    record = {"status": 0, "business": False, "logout": False}
    try:
        with client.open(login_req, timeout=8) as response:
            body = json.load(response)
            record.update(status=response.status, id=response.headers.get("X-Request-ID"),
                          business=body.get("user", {}).get("email") == email)
    except HTTPError as exc:
        record.update(status=exc.code, id=exc.headers.get("X-Request-ID"))
        exc.close()
    except (OSError, ValueError):
        pass
    finally:
        record["ms"] = round(1000*(time.monotonic()-started), 3)
        if record["status"] == 200:
            logout = Request(run.ORIGIN + "/api/auth/logout", data=b"{}", headers=headers)
            try:
                with client.open(logout, timeout=8) as response:
                    record["logout"] = response.status == 200 and json.load(response).get("success") is True
            except (OSError, ValueError):
                pass
    return record


def read_log(container, start, end):
    return run.docker("logs", "--since", start, "--until", end, container["Id"])


def correlated_logs(original, records, start, end):
    ids = {r["id"] for r in records}
    backend = []
    loop = []
    gateway = []
    for name, target in (("backend", backend), ("gateway", gateway)):
        for line in read_log(original[name], start, end).splitlines():
            if not line.startswith("{"):
                continue
            row = json.loads(line)
            if row.get("id", row.get("rid")) in ids:
                if name == "gateway":
                    row = {k: row[k] for k in ("rid", "s", "rt", "urt", "us", "lr", "uc")}
                target.append(row)
            elif row.get("profile") == "login-loopback-event-loop":
                loop.append(row)
    if len(backend) != len(records) or len(gateway) != len(records):
        raise RuntimeError("missing per-request timing evidence")
    return {"backend": backend, "gateway": gateway, "event_loop": loop}


def sessions(original):
    raw = run.docker("exec", original["postgres"]["Id"], "psql", "-XAt", "-U", "perf", "-d",
                     "sneakerstore_perf", "-c",
                     "SELECT count(*) FROM sessions WHERE \"userAgent\"='SneakerStore-Local-Login-Profile/1'")
    return int(raw.strip())


def arm(args):
    current = run.registered()
    cpu = CANDIDATE_CPU if args.variant == "cpu" else BASE_CPU
    for name, container in current.items():
        conf = container["HostConfig"]
        if conf["NanoCpus"] != cpu[name]*10**6 or conf["Memory"] != MEM[name]*1024**2:
            raise RuntimeError("unexpected benchmark budgets")
    if "--import=/perf-profile/profile.mjs" not in " ".join(current["backend"]["Config"]["Env"]):
        raise RuntimeError("registered backend profiler missing")
    run.observe(current)
    return current


def telemetry(original, out, stop, fault):
    with out.open("w") as stream:
        while not stop.is_set():
            try:
                start = time.monotonic()
                row = run.observe(original)
                if time.monotonic()-start > 10:
                    raise ValueError("stale telemetry")
                if any(float(sample["MemPerc"].rstrip("%")) >= 95 for sample in row["stats"]):
                    raise ValueError("container memory reached 95%")
                stream.write(json.dumps(row)+"\n")
                stream.flush()
            except (OSError, ValueError, run.subprocess.SubprocessError) as exc:
                fault.append(str(exc))
                stop.set()
            stop.wait(1)


def measure(args):
    password = os.environ["PERF_FIXTURE_PASSWORD"]
    original = arm(args)
    root = run.ROOT / "artifacts/performance/local/login-remediation"
    with (root/".run.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        batch_start = time.monotonic()
        started = utc()
        sessions_before = sessions(original)
        for i in range(args.repeat):
            if args.repeat > 1:
                time.sleep(max(0, batch_start + i * REPEAT_INTERVAL - time.monotonic()))
            out = root/f"{args.variant}-{i+1}"
            out.mkdir(exist_ok=False)
            begin = utc()
            before = run.read_cgroups(original)
            db_before = run.database_sample(original)
            burned = []
            fault = []
            stop = threading.Event()
            watcher = threading.Thread(target=telemetry, args=(original, out/"telemetry.ndjson", stop, fault))
            watcher.start()
            try:
                deadline = time.monotonic()
                with ThreadPoolExecutor(max_workers=2) as pool:
                    for offset, size in SLOTS:
                        if stop.wait(max(0, deadline + offset - time.monotonic())):
                            raise RuntimeError(fault[0])
                        barrier = threading.Barrier(size)
                        group = [pool.submit(login, password, index, barrier) for index in range(1, size+1)]
                        for future in group:
                            burned.append({"offset_s": offset, "concurrency": size, **future.result()})
                        (out/"requests.json").write_text(json.dumps(burned, indent=2)+"\n")
                        if any(r["status"] != 200 or not r["business"] or not r["logout"] for r in burned[-size:]):
                            raise RuntimeError("fixture login or logout failed")
            finally:
                stop.set()
                watcher.join()
            end = utc()
            if fault:
                raise RuntimeError(fault[0])
            after = run.read_cgroups(original)
            db_after = run.database_sample(original)
            logs = correlated_logs(original, burned, begin, end)
            (out/"trace.json").write_text(json.dumps(logs,indent=2)+"\n")
            if sessions(original) != sessions_before:
                raise RuntimeError("fixture sessions did not return to their starting count")
            paths = [run.ROOT/"docker-compose.perf-local.yml", run.ROOT/"infra/nginx/shop/limits.conf",
                     run.ROOT/"infra/nginx/shop/locations.conf", Path(__file__).resolve(),
                     Path(__file__).resolve().with_name("profile.mjs")]
            hashes = {str(p.relative_to(run.ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
            manifest = {
                "status": "PASS", "variant": args.variant, "scope": "LOCAL_RESOURCE_CONSTRAINED_BENCHMARK",
                "target": run.ORIGIN, "release": "local-perf", "dataset": "local-perf-v1",
                "git": run.subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
                "started": begin, "ended": end, "slots": SLOTS, "batch_started": started,
                "repeat_interval_s": REPEAT_INTERVAL, "sessions_before": sessions_before,
                "cgroups_before": before, "cgroups_after": after, "db_before": db_before, "db_after": db_after,
                "configuration_sha256": hashes, "cpu_millicores": CANDIDATE_CPU if args.variant == "cpu" else BASE_CPU,
                "memory_mib": MEM, "images": {k:v["Image"] for k,v in original.items()},
            }
            (out/"manifest.json").write_text(json.dumps(manifest, indent=2)+"\n")
            print(f"{out.name}: {len(burned)} fixture login/logout pairs verified", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--variant", choices=("before","cpu"), required=True)
    parser.add_argument("--repeat", type=int, choices=(1, 3), default=3)
    measure(parser.parse_args())
