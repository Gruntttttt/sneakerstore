#!/usr/bin/env python3
"""Run one approved customer login through the VPS SSH Origin tunnel."""

import argparse
import getpass
from datetime import datetime, timezone
from http.client import HTTPConnection, HTTPException
from http.cookies import CookieError, SimpleCookie
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import warnings

ORIGIN_PORT = 18189
METRICS_PORT = 18190
COOKIE = "sneakerstore_session"
LIMIT_BYTES = 65536
CPU_METRIC = re.compile(r'^node_cpu_seconds_total\{cpu="[^"]+",mode="([^"]+)"\}\s+(\S+)$')
RESTART = re.compile(r'^sneakerstore_container_restart_count\{service="([a-z]+)"\}\s+(\S+)$')


def utc():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def request(port, method, path, payload=None, session=None, limit=LIMIT_BYTES):
    headers = {"Accept": "application/json", "User-Agent": "SneakerStore-functional-check/1"}
    if payload is not None:
        payload = json.dumps(payload).encode()
        headers["Content-Type"] = "application/json"
    if session is not None:
        headers["Cookie"] = f"{COOKIE}={session}"
    connection = HTTPConnection("127.0.0.1", port, timeout=4)
    started = time.monotonic()
    try:
        connection.request(method, path, body=payload, headers=headers)
        reply = connection.getresponse()
        received_headers = reply.getheaders()
        raw = reply.read(limit + 1)
        return dict(http=reply.status, elapsed_ms=round((time.monotonic() - started) * 1000, 3)), received_headers, raw[:limit]
    except (OSError, HTTPException):
        return dict(http=None, elapsed_ms=round((time.monotonic() - started) * 1000, 3)), [], b""
    finally:
        connection.close()


def parsed(raw):
    try:
        value = json.loads(raw)
        return value if isinstance(value, dict) else {}
    except (ValueError, UnicodeError):
        return {}


def sample():
    result, _, raw = request(METRICS_PORT, "GET", "/metrics", limit=2**20)
    if result["http"] != 200:
        raise ValueError("Node Exporter unavailable")
    metrics = {}
    modes = {}
    restarts = {}
    for line in raw.decode("utf-8").splitlines():
        match = CPU_METRIC.fullmatch(line)
        if match:
            mode, value = match.groups()
            modes[mode] = modes.get(mode, 0) + float(value)
        restart = RESTART.fullmatch(line)
        if restart:
            restarts[restart[1]] = float(restart[2])
        if line.startswith(("node_memory_MemAvailable_bytes ", "node_memory_MemTotal_bytes ",
                            "node_vmstat_oom_kill ", "sneakerstore_sample_unixtime ",
                            "sneakerstore_guard_latched ", "sneakerstore_shop_up ")):
            key, value = line.split()
            metrics[key] = float(value)
    if not modes or "idle" not in modes or not {"backend", "gateway", "frontend", "postgres"} <= restarts.keys():
        raise ValueError("Missing host or container metrics")
    if (not -2 <= time.time() - metrics["sneakerstore_sample_unixtime"] < 90
            or metrics["sneakerstore_guard_latched"] != 0 or metrics["sneakerstore_shop_up"] != 1):
        raise ValueError("Shop metrics stale or guard/health failed")
    available = metrics["node_memory_MemAvailable_bytes"] / 2**20
    if available < 500:
        raise ValueError("VPS MemAvailable below 500 MiB")
    return dict(timestamp_utc=utc(), mem_available_mib=available,
                ram_used_mib=metrics["node_memory_MemTotal_bytes"] / 2**20 - available,
                cpu_total_s=sum(modes.values()), cpu_idle_s=modes["idle"],
                oom_kill_total=metrics["node_vmstat_oom_kill"], restart_counts=restarts)


def compare(before, after):
    elapsed = after["cpu_total_s"] - before["cpu_total_s"]
    idle = after["cpu_idle_s"] - before["cpu_idle_s"]
    if elapsed <= 0 or not 0 <= idle <= elapsed:
        raise ValueError("Invalid host CPU counter delta")
    if before["oom_kill_total"] != after["oom_kill_total"] or before["restart_counts"] != after["restart_counts"]:
        raise ValueError("OOM or container restarts changed during the observation")
    return round(100 * (elapsed - idle) / elapsed, 2)


def session_cookie(headers):
    for name, value in headers:
        if name.lower() == "set-cookie":
            try:
                jar = SimpleCookie()
                jar.load(value)
            except CookieError:
                continue
            if COOKIE in jar and re.fullmatch(r"[A-Za-z0-9._~-]{16,256}", jar[COOKIE].value):
                return jar[COOKIE].value
    return None


def direct_login(email, password, http=request):
    records = {}
    login, headers, raw = http(ORIGIN_PORT, "POST", "/api/auth/login", {"email": email, "password": password})
    records["login"] = login
    session = session_cookie(headers)
    session_created = session is not None
    user = parsed(raw).get("user")
    identity_ok = bool(isinstance(user, dict) and user.get("role") == "CUSTOMER"
                       and str(user.get("email", "")).casefold() == email.casefold())
    verified_identity = False
    cleaned = False
    if session_created:
        try:
            if login["http"] == 200 and identity_ok:
                me, _, raw = http(ORIGIN_PORT, "GET", "/api/auth/me", session=session)
                records["identity"] = me
                identity = parsed(raw).get("user")
                verified_identity = bool(me["http"] == 200 and isinstance(identity, dict)
                                         and identity.get("role") == "CUSTOMER"
                                         and identity.get("id") == user.get("id") and user.get("id"))
        finally:
            logout, _, raw = http(ORIGIN_PORT, "POST", "/api/auth/logout", session=session)
            records["logout"] = logout
            cleaned = logout["http"] == 200 and parsed(raw).get("success") is True
    return dict(requests=records, session_cookie_received=session_created, identity_verified=verified_identity,
                logout_verified=cleaned)


def verify_release(expected):
    result, _, raw = request(ORIGIN_PORT, "GET", "/api/health/live")
    health = parsed(raw)
    return result["http"] == 200 and health.get("version") == expected and health.get("rateLimitEnabled") is True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", required=True)
    parser.add_argument("--ssh", required=True)
    parser.add_argument("--identity", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if not sys.stdin.isatty() or not sys.stderr.isatty():
        parser.error("Use a real Terminal to enter the password without echo.")
    if not re.fullmatch(r"[a-f0-9]{40}", args.release) or not re.fullmatch(r"[A-Za-z0-9_.-]+@[A-Za-z0-9.-]+", args.ssh):
        parser.error("Use a verified SSH destination and full release SHA.")
    print(f"Approved single customer Login · SSH Origin · release {args.release}")
    email = input("Email customer thử: ").strip()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        parser.error("Invalid test account email.")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        password = getpass.getpass("Mật khẩu customer thử (ẩn): ")
    if not password:
        parser.error("Empty password. No requests sent.")
    env = {k: v for k, v in os.environ.items() if not k.startswith("SSH_ASKPASS")}
    cmd = ["ssh", "-N", "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8",
           "-o", "StrictHostKeyChecking=yes", "-o", "IdentitiesOnly=yes", "-o", "ExitOnForwardFailure=yes",
           "-i", str(args.identity), "-p", "8686",
           "-L", f"127.0.0.1:{ORIGIN_PORT}:127.0.0.1:8188",
           "-L", f"127.0.0.1:{METRICS_PORT}:127.0.0.1:9100", args.ssh]
    def ensure_tunnel():
        if tunnel.poll() is not None:
            raise ValueError("SSH tunnel unavailable")
    os.umask(0o077)
    with args.out.open("x", encoding="utf-8") as output, subprocess.Popen(cmd, env=env, stdin=subprocess.DEVNULL,
                                                                        stdout=subprocess.DEVNULL) as tunnel:
        try:
            time.sleep(0.75)
            ensure_tunnel()
            if not verify_release(args.release):
                raise ValueError("Unexpected Origin release, unhealthy endpoint or limiter disabled")
            first = sample()
            time.sleep(2)
            before = sample()
            if compare(first, before) > 75:
                raise ValueError("Host CPU above 75% in the preflight window")
            ensure_tunnel()
            started = utc()
            result = direct_login(email, password)
            finished = utc()
            del password
            result.update(run_started_utc=started, run_finished_utc=finished, release=args.release, preflight=[first, before])
            try:
                time.sleep(2)
                after = sample()
                result.update(cooldown=after, host_cpu_observation_pct=compare(before, after),
                              release_after_verified=verify_release(args.release))
            except (ValueError, KeyError):
                result["release_after_verified"] = False
            result["pass"] = (result["identity_verified"] and result["logout_verified"] and result["release_after_verified"])
            json.dump(result, output, indent=2)
            output.write("\n")
            print("Login smoke", "PASS" if result["pass"] else "incomplete or failed",
                  "· HTTP", result["requests"]["login"]["http"], "· Evidence:", args.out)
        finally:
            if tunnel.poll() is None:
                tunnel.terminate()


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, EOFError, getpass.GetPassWarning):
        sys.exit("Không thể hoàn tất kiểm tra. Không tự retry. Đối chiếu file kết quả nếu có.")
