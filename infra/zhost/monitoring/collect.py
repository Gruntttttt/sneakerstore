#!/usr/bin/env python3
"""Read-only Linux telemetry. Run on the VPS from stdin or on a Linux fixture."""

import concurrent.futures
from dataclasses import dataclass
import http.client
import json
import os
from pathlib import Path
import resource
import socket
import sys
import time
import traceback
import urllib.error
import urllib.request
import urllib.parse

MIB = 1024 * 1024
SLICE = Path("/sys/fs/cgroup/sneakerstore.slice")
LATCH = Path("/var/lib/sneakerstore/guard.stopped")
APP_ROOT = "http://127.0.0.1:8188"
PROBES = {
    "gateway": (APP_ROOT + "/healthz", None),
    "frontend": (APP_ROOT + "/frontend-health", "status"),
    "backend": (APP_ROOT + "/api/health/live", "status"),
    "database": (APP_ROOT + "/api/health", "database"),
    "grafana": ("http://127.0.0.1:3000/api/health", None),
    "kuma": ("http://127.0.0.1:3001/", None),
    "prometheus": ("http://127.0.0.1:9090/-/healthy", None),
    "node_exporter": ("http://127.0.0.1:9100/", None),
}

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


LOCAL_HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())


class DockerReadOnly(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect("/var/run/docker.sock")


def docker_get(path, **params):
    connection = DockerReadOnly("localhost", timeout=2)
    try:
        connection.request("GET", path + "?" + urllib.parse.urlencode(params))
        response = connection.getresponse()
        data = response.read(256 * 1024 + 1)
        if response.status != 200 or len(data) > 256 * 1024:
            raise ValueError("Docker telemetry response unavailable")
        return data
    finally:
        connection.close()


def counters(path):
    return {key.rstrip(":"): int(value) for key, value, *_ in map(str.split, path.read_text().splitlines())}


def pressure(name):
    pressure_rows = {}
    for row in Path("/proc/pressure", name).read_text().splitlines():
        fields = row.split()
        pressure_rows[fields[0]] = float(dict(field.split("=") for field in fields[1:])["avg10"])
    return pressure_rows


@dataclass(frozen=True)
class CpuSnapshot:
    monotonic_ns: int
    timestamp: float
    total_ticks: int
    idle_ticks: int


def cpu_snapshot():
    with Path("/proc/stat").open() as stat:
        label, *fields = stat.readline().split()
    monotonic, timestamp = time.monotonic_ns(), time.time()
    if label != "cpu" or len(fields) < 8:
        raise ValueError("missing aggregate CPU counters")
    # Linux already includes guest time in user/nice. Match the dashboard's
    # non-idle definition: iowait and steal remain in the safety signal.
    values = list(map(int, fields[:8]))
    return CpuSnapshot(monotonic, timestamp, sum(values), values[3])


def cpu_window(previous, interval):
    deadline = previous.monotonic_ns + interval * 1_000_000_000
    while (remaining := deadline - time.monotonic_ns()) > 0:
        time.sleep(remaining / 1_000_000_000)
    current = cpu_snapshot()
    ticks = current.total_ticks - previous.total_ticks
    idle = current.idle_ticks - previous.idle_ticks
    if ticks <= 0 or not 0 <= idle <= ticks:
        raise ValueError("invalid CPU counter delta")
    return current, {
        "timestamp": current.timestamp,
        "host_cpu_window_seconds": (current.monotonic_ns - previous.monotonic_ns) / 1_000_000_000,
        "host_cpu_delta_total_ticks": ticks,
        "host_cpu_delta_idle_ticks": idle,
        "host_cpu_pct": (ticks - idle) * 100 / ticks,
    }


def filesystem(path):
    vfs = os.statvfs(path)
    return {
        "free_mib": vfs.f_bavail * vfs.f_frsize // MIB,
        "used_pct": 100 * (vfs.f_blocks - vfs.f_bfree) / (vfs.f_blocks - vfs.f_bfree + vfs.f_bavail),
        "inode_used_pct": 100 * (vfs.f_files - vfs.f_ffree) / vfs.f_files if vfs.f_files else None,
    }


def resource_group(path):
    return {
        "cpu": counters(path / "cpu.stat"),
        "memory_bytes": int((path / "memory.current").read_text()),
    }


def interface_counters(text):
    fields = [line.split(":", 1) for line in text.splitlines()[2:]]
    return {
        name.strip(): {"rx_bytes": int(values.split()[0]), "tx_bytes": int(values.split()[8])}
        for name, values in fields if name.strip() != "lo"
    }


def disk_counters(text):
    return {
        row[2]: {"read_bytes": int(row[5]) * 512, "write_bytes": int(row[9]) * 512, "io_ms": int(row[12]),
                 "completed": int(row[3]) + int(row[7]), "read_write_ms": int(row[6]) + int(row[10])}
        for row in map(str.split, text.splitlines()) if len(row) >= 14
    }


def probe(item):
    name, (url, expected) = item
    try:
        with LOCAL_HTTP.open(url, timeout=1.5) as response:
            healthy = response.status == 200
            if expected:
                body = json.loads(response.read(16 * 1024))
                healthy = healthy and body.get(expected) == ("up" if expected == "database" else "ok")
    except urllib.error.HTTPError as error:
        location = error.headers.get("Location", "")
        healthy = name == "kuma" and error.code in (301, 302, 303, 307, 308) and (
            location.startswith(("/dashboard", "/status")) or location == "/"
        )
    except (OSError, ValueError, AttributeError):
        healthy = False
    return name, healthy


def container_inventory(restarts, cursor):
    labels = {"label": ["com.docker.compose.project=sneakerstore"]}
    listing = json.loads(docker_get("/containers/json", filters=json.dumps(labels)))
    # A bounded event query returns starts since collector startup, without reading container config/env.
    until = time.time_ns() - 500_000_000
    filters = {**labels, "type": ["container"], "event": ["start"]}
    events = docker_get("/events", since=f"{(cursor - 1000) / 1e9:.9f}",
                        until=f"{until / 1e9:.9f}", filters=json.dumps(filters))
    for line in events.splitlines():
        event = json.loads(line)
        if cursor < event["timeNano"] <= until:
            identity = event["Actor"]["ID"]
            restarts[identity] = restarts.get(identity, 0) + 1
    containers = {}
    for item in listing:
        name = item["Labels"]["com.docker.compose.service"]
        identity = item["Id"]
        status = item["Status"]
        if "(unhealthy)" in status:
            health = "unhealthy"
        elif "(healthy)" in status:
            health = "healthy"
        elif "(health: starting)" in status:
            health = "starting"
        else:
            health = "none"
        containers[name] = {"id": identity, "restarts": restarts.get(identity, 0), "health": health}
    if not {"postgres", "backend", "frontend", "gateway"}.issubset(containers):
        raise ValueError("missing required SneakerStore containers")
    return containers, until


def sample(docker_root, inventory, probe_pool, probes=PROBES):
    mem = counters(Path("/proc/meminfo"))

    try:
        LATCH.stat()
        latched = True
    except FileNotFoundError:
        latched = False

    slice_stats = resource_group(SLICE)
    memory_max = int((SLICE / "memory.max").read_text())
    quota, period = map(int, (SLICE / "cpu.max").read_text().split())
    if quota * 100 != period * 85 or memory_max not in (560 * MIB, 624 * MIB) or int((SLICE / "memory.swap.max").read_text()) != 0:
        raise ValueError("unexpected SneakerStore slice limits")
    services = {
        name: {**resource_group(SLICE / ("docker-" + metadata["id"] + ".scope")),
               "restart_count": metadata["restarts"], "health": metadata["health"], "id": metadata["id"]}
        for name, metadata in inventory.items()
    }
    healthy = dict(probe_pool.map(probe, probes.items()))
    filesystems = {"root": filesystem("/"), "docker": filesystem(docker_root)}
    socket_line = next(line for line in Path("/proc/net/sockstat").read_text().splitlines() if line.startswith("TCP:"))
    socket_parts = socket_line.split()[1:]
    tcp = dict(zip(socket_parts[::2], map(int, socket_parts[1::2])))
    return {
        "mem_available_mib": mem["MemAvailable"] / 1024,
        "host_ram_used_mib": (mem["MemTotal"] - mem["MemAvailable"]) / 1024,
        "swap_used_mib": (mem["SwapTotal"] - mem["SwapFree"]) / 1024,
        "load": [float(value) for value in Path("/proc/loadavg").read_text().split()[:3]],
        "cpu_psi": pressure("cpu"),
        "memory_psi": pressure("memory"),
        "oom_kill": counters(Path("/proc/vmstat"))["oom_kill"],
        "disk_free_mib": {key: value["free_mib"] for key, value in filesystems.items()},
        "filesystems": filesystems,
        "tcp": tcp,
        "disk_io": disk_counters(Path("/proc/diskstats").read_text()),
        "network": interface_counters(Path("/proc/net/dev").read_text()),
        "slice": {**slice_stats, "memory_max_bytes": memory_max, "memory_pct": 100 * slice_stats["memory_bytes"] / memory_max},
        "guard_latched": latched,
        "health": healthy,
        "containers": services,
    }


def collect(interval, docker_root, monitoring_layout="legacy-vps"):
    if monitoring_layout not in ("legacy-vps", "windows"):
        raise ValueError("unknown monitoring layout")
    probes = PROBES if monitoring_layout == "legacy-vps" else {
        name: endpoint for name, endpoint in PROBES.items() if name in ("gateway", "frontend", "backend", "database")
    }
    if not docker_root.startswith("/"):
        raise ValueError("missing absolute Docker root")
    cursor = time.time_ns() - 500_000_000
    restarts = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(PROBES)) as pool:
        previous_cpu = cpu_snapshot()
        while True:
            # Take each snapshot at the same phase, before Docker/HTTP work.
            # That work remains in the next full host CPU window.
            previous_cpu, host_cpu = cpu_window(previous_cpu, interval)
            started = time.monotonic()
            started_cpu = time.process_time()
            inventory, cursor = container_inventory(restarts, cursor)
            data = sample(docker_root, inventory, pool, probes)
            data.update(host_cpu)
            own_usage = resource.getrusage(resource.RUSAGE_SELF)
            data["collector_cpu_seconds"] = time.process_time() - started_cpu
            data["collector_peak_rss_kib"] = own_usage.ru_maxrss
            data["collector_wall_seconds"] = time.monotonic() - started
            print(json.dumps(data, allow_nan=False), flush=True)


def diagnose_cpu(interval, windows):
    if not 5 <= interval <= 30 or not 1 <= windows <= 12:
        raise ValueError("CPU diagnostic requires 1–12 windows of 5–30 seconds")
    previous = cpu_snapshot()
    for _ in range(windows):
        previous, data = cpu_window(previous, interval)
        print(json.dumps(data, allow_nan=False), flush=True)


if __name__ == "__main__":
    try:
        if sys.argv[1:2] == ["--cpu-only"]:
            if len(sys.argv) != 4:
                raise ValueError("usage: collect.py --cpu-only INTERVAL WINDOWS")
            diagnose_cpu(int(sys.argv[2]), int(sys.argv[3]))
        else:
            collect(max(5, int(sys.argv[1]) if len(sys.argv) > 1 else 5),
                    sys.argv[2] if len(sys.argv) > 2 else "/var/lib/docker",
                    sys.argv[3] if len(sys.argv) > 3 else "windows")
    except (OSError, ValueError, KeyError, http.client.HTTPException) as error:
        frame = traceback.extract_tb(error.__traceback__)[-1]
        sys.exit(f"collector unavailable: {type(error).__name__} in {frame.name} at line {frame.lineno}")
