#!/usr/bin/env python3
"""Publish bounded, checkpointed metrics from the SneakerStore gateway Docker log."""

import argparse
from collections import Counter
from datetime import datetime, timezone
import fcntl
import http.client
import json
import math
from pathlib import Path
import re
import resource
import struct
import sys
import time

from collect import docker_get
from nginx_stats import safe_route
from prometheus_text import ShopText, atomic_publish
from publish_shop import inventory

PREFIX = "# sneakerstore_nginx_checkpoint "
STAMP = re.compile(rb"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z")
ERROR = re.compile(rb"^\d{4}/\d\d/\d\d \d\d:\d\d:\d\d \[(?:warn|error|crit|alert|emerg)\] ")
CACHE = ("HIT", "MISS", "BYPASS", "EXPIRED", "STALE", "UPDATING", "REVALIDATED")
STATUS = ("1xx", "2xx", "3xx", "4xx", "5xx")
BUCKETS = (0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2.5, 5, 10, 30, 60)
MAX_RECORDS = 256
MAX_CHECKPOINT = 16_384
ROUTES = {
    "/": "home", "/products": "catalog", "/api/products": "api_catalog",
    "/api/products/suggestions": "suggestions", "/api/storefront/home": "storefront_home",
    "/api/storefront/filters": "filters", "/api/auth/login": "login", "/api/cart": "cart",
    "/api/orders": "orders", "/products/:slug": "product_detail",
    "/api/products/:slug": "api_product_detail", "/api/storefront/products/:slug": "storefront_product_detail",
    "/static/*": "static",
}


def parse_frames(payload):
    """Docker non-TTY response: per-stream frame with a timestamped log record."""
    offset = 0
    while offset < len(payload):
        if len(payload) - offset < 8:
            raise ValueError("truncated Docker log header")
        stream, size = struct.unpack_from(">B3xI", payload, offset)
        offset += 8
        if stream not in (1, 2) or not 0 < size <= len(payload) - offset:
            raise ValueError("invalid Docker log frame")
        stamp, sep, line = payload[offset:offset + size].partition(b" ")
        offset += size
        if not sep or not STAMP.fullmatch(stamp) or not line.endswith(b"\n") or b"\n" in line[:-1]:
            raise ValueError("incomplete Docker log record")
        second, _, fraction = stamp[:-1].partition(b".")
        timestamp = (second + b"." + fraction.ljust(9, b"0") + b"Z").decode("ascii")
        yield timestamp, str(stream), line.rstrip(b"\r\n")


def histogram():
    return {"n": [0] * (len(BUCKETS) + 1), "sum": 0.0}


def observe(hist, elapsed):
    hist["sum"] += elapsed
    for index, limit in enumerate(BUCKETS):
        if elapsed <= limit:
            hist["n"][index] += 1
    hist["n"][-1] += 1


def new_checkpoint(now):
    return {"version": 1, "id": "", "start": int(now), "anchor": "", "seen": {}, "coverage": now,
            "http": {"requests": 0, "body_bytes": 0, "http_429": 0, "error_lines": 0,
                     "parse_errors": 0, "gaps": 0, "records": 0},
            "statuses": {}, "cache": {}, "routes": {}, "request": histogram(), "upstream": histogram()}


def read_checkpoint(path, now):
    try:
        with path.open() as source:
            line = source.readline(MAX_CHECKPOINT)
    except FileNotFoundError:
        return new_checkpoint(now)
    if not line.startswith(PREFIX) or not line.endswith("\n"):
        raise ValueError("missing or oversized gateway checkpoint")
    state = json.loads(line[len(PREFIX):])
    if state["version"] != 1 or not 0 <= state["coverage"] <= now or state["start"] > now:
        raise ValueError("invalid gateway checkpoint or moved clock")
    return state


def increment(mapping, key, value=1):
    mapping[key] = mapping.get(key, 0) + value


def record(state, stream, line):
    counts = state["http"]
    counts["records"] += 1
    if stream == "2":
        counts["error_lines"] += int(bool(ERROR.match(line)))
        return
    if line.startswith((b"/docker-entrypoint", b"docker-entrypoint.sh:")):
        return
    try:
        event = json.loads(line)
        status, body, request_time = event["s"], event["b"], event["rt"]
        if (type(status) is not int or not 100 <= status <= 599 or type(body) is not int or body < 0
                or type(request_time) not in (int, float) or not math.isfinite(request_time) or request_time < 0):
            raise ValueError("invalid access record")
        upstream = []
        for item in event["urt"].replace(" : ", ",").split(","):
            if item.strip() in ("", "-"):
                continue
            seconds = float(item)
            if not math.isfinite(seconds) or seconds < 0:
                raise ValueError("invalid upstream duration")
            upstream.append(seconds)
        cache = event["uc"]
        if cache not in (*CACHE, "", "-"):
            raise ValueError("unknown cache status")
    except (ValueError, KeyError, TypeError, AttributeError):
        counts["parse_errors"] += 1
        return
    counts["requests"] += 1
    counts["body_bytes"] += body
    counts["http_429"] += int(status == 429)
    increment(state["statuses"], f"{status // 100}xx")
    increment(state["routes"], ROUTES.get(safe_route(event.get("u")), "other"))
    if cache in CACHE:
        increment(state["cache"], cache)
    observe(state["request"], request_time)
    for seconds in upstream:
        observe(state["upstream"], seconds)


def cursor(state, records):
    if records:
        last = max(item[0] for item in records)
        state["anchor"] = last
        state["seen"] = dict(Counter(stream for stamp, stream, _ in records if stamp == last))


def advance(state, identity, records, now):
    anchor = state["anchor"]
    if state["id"] != identity:
        if state["id"]:
            state["http"]["gaps"] += 1
        state.update(id=identity, anchor="", seen={}, start=int(now), coverage=now)
        cursor(state, records)
        return
    matches = Counter(stream for stamp, stream, _ in records if stamp == anchor)
    if len(records) > MAX_RECORDS or any(matches[k] < n for k, n in state["seen"].items()):
        state["http"]["gaps"] += 1
        state.update(anchor="", seen={}, start=int(now), coverage=now)
        cursor(state, records)
        return
    skip = Counter(state["seen"])
    errors = state["http"]["parse_errors"]
    for stamp, stream, line in records:
        if stamp < anchor:
            continue
        if stamp == anchor and skip[stream]:
            skip[stream] -= 1
            continue
        record(state, stream, line)
    if state["http"]["parse_errors"] > errors:
        state["coverage"] = now
    cursor(state, records)


def collect(state, now):
    identity = inventory().get("gateway")
    if identity is None:
        raise ValueError("gateway not present")
    new_gateway = identity != state["id"]
    seconds = state["start"]
    if state["anchor"]:
        seconds = int(datetime.fromisoformat(state["anchor"].split(".")[0]).replace(tzinfo=timezone.utc).timestamp())
    # Start at the cursor second, retaining its overlap for loss/deduplication checks.
    # Fetch the overlap only once. On bootstrap take just the last record as an anchor.
    records = list(parse_frames(docker_get(f"/containers/{identity}/logs", stdout="true", stderr="true",
                                          timestamps="true", since=0 if new_gateway else seconds,
                                          tail=1 if new_gateway else MAX_RECORDS + 1)))
    advance(state, identity, records, now)


def render(state, now):
    out = ShopText()
    out.add("nginx_sample_unixtime", now)
    out.add("nginx_complete_since_unixtime", state["coverage"])
    for name, value in state["http"].items():
        out.add(f"nginx_{name}_total", value)
    for status in STATUS:
        out.add("nginx_status_total", state["statuses"].get(status, 0), status_class=status)
    for cache in CACHE:
        out.add("nginx_cache_total", state["cache"].get(cache, 0), result=cache)
    for route, value in state["routes"].items():
        out.add("nginx_route_requests_total", value, route=route)
    checkpoint = PREFIX + json.dumps(state, separators=(",", ":"), allow_nan=False)
    if len(checkpoint) >= MAX_CHECKPOINT:
        raise ValueError("oversized gateway checkpoint")
    payload = [checkpoint, out.render("nginx_sample_unixtime").rstrip()]
    for stage in ("request", "upstream"):
        name = f"sneakerstore_nginx_{stage}_duration_seconds"
        hist = state[stage]
        payload.extend((f"# HELP {name} Nginx {stage} duration in seconds.", f"# TYPE {name} histogram"))
        for bound, count in zip((*BUCKETS, "+Inf"), hist["n"]):
            payload.append(f'{name}_bucket{{le="{bound}"}} {count}')
        payload.extend((f'{name}_sum {hist["sum"]}', f'{name}_count {hist["n"][-1]}'))
    return "\n".join(payload) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("textfile_directory", type=Path)
    parser.add_argument("--lock", type=Path, default=Path("/run/sneakerstore-nginx-collector/publish.lock"))
    args = parser.parse_args()
    try:
        with args.lock.open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            output = args.textfile_directory / "sneakerstore_nginx.prom"
            started = time.time()
            state = read_checkpoint(output, started)
            before = state["http"].copy()
            collect(state, started)
            atomic_publish(output, render(state, time.time()))
            delta = {key: n - before[key] for key, n in state["http"].items()}
            usage = resource.getrusage(resource.RUSAGE_SELF)
            delta["cpu_seconds"] = round(usage.ru_utime + usage.ru_stime, 6)
            delta["peak_rss_kib"] = usage.ru_maxrss
            print("nginx batch " + json.dumps(delta, separators=(",", ":")), flush=True)
    except (OSError, ValueError, TypeError, KeyError, http.client.HTTPException) as error:
        sys.exit(f"nginx publication failed: {type(error).__name__}")


if __name__ == "__main__":
    main()
