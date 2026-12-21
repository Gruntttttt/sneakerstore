#!/usr/bin/env python3
"""Publish one bounded SneakerStore sample to the existing Node Exporter."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import fcntl
import http.client
import json
from pathlib import Path
import re
import resource
import sys
import time

from collect import LATCH, PROBES, SLICE, counters, docker_get, filesystem, interface_counters, probe, resource_group
from prometheus_text import ShopText, atomic_publish

REQUIRED = ("backend", "frontend", "gateway", "postgres")
SERVICES = (*REQUIRED, "cloudflared")
SHOP_PROBES = ("backend", "frontend", "gateway", "database")
PROJECT = "com.docker.compose.project"
SERVICE = "com.docker.compose.service"


def optional_text(path):
    try:
        return path.read_text()
    except FileNotFoundError:
        return None


def limits(path, parent):
    memory = (path / "memory.max").read_text().strip()
    quota, period = (path / "cpu.max").read_text().split()
    own = (None if memory == "max" else int(memory), None if quota == "max" else int(quota) / int(period))
    return tuple(min(value for value in pair if value is not None) if any(v is not None for v in pair) else None
                 for pair in zip(own, parent))


def group_metrics(out, path, service, incarnation, caps, pid=None):
    labels = {"service": service}
    counter_labels = {**labels, "incarnation": incarnation}
    group = resource_group(path)
    out.add("group_memory_bytes", group["memory_bytes"], **labels)
    out.add("group_memory_limit_bytes", caps[0], **labels)
    out.add("group_cpu_quota_cores", caps[1], **labels)
    for field, name, divisor in (
        ("usage_usec", "group_cpu_seconds_total", 1_000_000),
        ("nr_periods", "group_cpu_periods_total", 1),
        ("nr_throttled", "group_cpu_throttled_total", 1),
        ("throttled_usec", "group_cpu_throttled_seconds_total", 1_000_000),
    ):
        if field in group["cpu"]:
            out.add(name, group["cpu"][field] / divisor, **counter_labels)
    events = path / "memory.events"
    if events.exists():
        out.add("group_oom_kills_total", counters(events).get("oom_kill"), **counter_labels)
    io = optional_text(path / "io.stat")
    for row in (io or "").splitlines():
        device, *fields = row.split()
        values = dict(field.split("=", 1) for field in fields)
        for field, direction in (("rbytes", "read"), ("wbytes", "write")):
            if field in values:
                out.add("group_io_bytes_total", int(values[field]), device=device, direction=direction, **counter_labels)

    if pid is not None:
        proc = Path("/proc") / str(pid)
        membership = f"0::/{path.relative_to('/sys/fs/cgroup').as_posix()}"
        if membership not in (optional_text(proc / "cgroup") or "").splitlines():
            raise ValueError("container cgroup changed")
        try:
            network = optional_text(proc / "net/dev")
        except PermissionError:
            network = None
        if membership not in (optional_text(proc / "cgroup") or "").splitlines():
            raise ValueError("container cgroup changed")
        for interface, values in interface_counters(network or "").items():
            for direction in ("rx", "tx"):
                out.add("container_network_bytes_total", values[direction + "_bytes"],
                        interface=interface, direction=direction, **counter_labels)
    return group["memory_bytes"]


def inventory():
    filters = json.dumps({"label": [f"{PROJECT}=sneakerstore"]})
    containers = {}
    for item in json.loads(docker_get("/containers/json", all="true", filters=filters)):
        labels = item["Labels"]
        name = labels.get(SERVICE)
        if name not in SERVICES or labels.get("com.docker.compose.oneoff", "").lower() == "true":
            continue
        if labels.get(PROJECT) != "sneakerstore" or name in containers:
            raise ValueError("unexpected or ambiguous shop container")
        identity = item["Id"]
        if not re.fullmatch(r"[0-9a-f]{64}", identity):
            raise ValueError("invalid container ID")
        containers[name] = identity
    return containers


def container_metrics(out, name, identity, slice_caps):
    if identity is None:
        out.add("container_state", 1, service=name, state="missing")
        out.add("container_running", 0, service=name)
        return False

    details = json.loads(docker_get(f"/containers/{identity}/json"))
    state = details["State"]
    running = state["Running"] and not state["Restarting"] and not state["Paused"]
    health = state.get("Health", {}).get("Status")
    out.add("container_running", int(running), service=name)
    out.add("container_restart_count", details["RestartCount"], service=name)
    status = (health or "no_healthcheck") if running else "stopped"
    if status not in ("healthy", "unhealthy", "starting", "no_healthcheck", "stopped"):
        raise ValueError("unknown container health")
    out.add("container_state", 1, service=name, state=status)
    if not running:
        return False

    started = datetime.fromisoformat(state["StartedAt"].replace("Z", "+00:00"))
    if started.tzinfo is None or started.timestamp() <= 0:
        raise ValueError("invalid container start")
    pid = state["Pid"]
    if type(pid) is not int or pid <= 0:
        raise ValueError("invalid container PID")
    out.add("container_started_unixtime", started.timestamp(), service=name)
    group = SLICE / f"docker-{identity}.scope"
    group_metrics(out, group, name, identity[:16] + "-" + str(started.timestamp()), limits(group, slice_caps), pid)
    return health in ("healthy", None)


def collect_shop(docker_root):
    out = ShopText()
    with ThreadPoolExecutor(max_workers=len(SHOP_PROBES)) as pool:
        results = pool.map(probe, ((name, PROBES[name]) for name in SHOP_PROBES))
        containers = inventory()
        slice_caps = (None, None)
        if SLICE.is_dir():
            slice_caps = limits(SLICE, slice_caps)
            # The inode changes if systemd recreates the slice. Boot ID prevents reuse across boots.
            boot = Path("/proc/sys/kernel/random/boot_id").read_text().strip()
            memory = group_metrics(out, SLICE, "slice", f"{boot}-{SLICE.stat().st_ino}", slice_caps)
            if slice_caps[0]:
                out.add("slice_memory_pct", 100 * memory / slice_caps[0])
        ready = {name: container_metrics(out, name, containers.get(name), slice_caps)
                 for name in SERVICES if name in REQUIRED or name in containers}
        probes = dict(results)
        probes["backend_readiness"] = probes["backend"] and probes["database"]

    try:
        LATCH.stat()
        latched = True
    except FileNotFoundError:
        latched = False
    out.add("guard_latched", int(latched))
    for name, healthy in probes.items():
        out.add("probe_up", int(healthy), probe=name)
    out.add("shop_up", int(not latched and all(probes.values()) and all(ready[name] for name in REQUIRED)))
    for name, location in (("root", "/"), ("docker", docker_root)):
        out.add("disk_free_mib", filesystem(location)["free_mib"], scope=name)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("textfile_directory", type=Path)
    parser.add_argument("--docker-root", type=Path, default=Path("/var/lib/docker"))
    parser.add_argument("--lock", type=Path, default=Path("/run/sneakerstore-shop-collector/publish.lock"))
    args = parser.parse_args()
    try:
        if not args.textfile_directory.is_absolute() or not args.docker_root.is_absolute():
            raise ValueError("directory must be absolute")
        with args.lock.open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            out = collect_shop(args.docker_root)
            out.add("sample_unixtime", time.time())
            atomic_publish(args.textfile_directory / "sneakerstore.prom", out.render())
            usage = resource.getrusage(resource.RUSAGE_SELF)
            print(f"published cpu_seconds={usage.ru_utime + usage.ru_stime:.6f} peak_rss_kib={usage.ru_maxrss}")
    except (OSError, ValueError, KeyError, TypeError, AttributeError, StopIteration, http.client.HTTPException) as error:
        frame = sys.exc_info()[2]
        while frame.tb_next:
            frame = frame.tb_next
        sys.exit(f"shop publication failed: {type(error).__name__} in {frame.tb_frame.f_code.co_name}")


if __name__ == "__main__":
    main()
