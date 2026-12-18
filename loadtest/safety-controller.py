#!/usr/bin/env python3
"""Run a k6 profile from a machine outside the VPS under an SSH telemetry gate."""

import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import selectors
import signal
import subprocess
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
MONITORING = ROOT / "infra/zhost/monitoring"
sys.path.insert(0, str(MONITORING))
from alerts import Alerts

SCENARIOS = {
    "browse": "browse-and-search", "load": "load-test", "stress": "stress-test",
    "spike": "spike-test", "soak": "soak-test", "rate-limit": "rate-limit-test",
    "login": "auth-and-checkout", "cart": "auth-and-checkout", "checkout": "auth-and-checkout",
}
SHOP_PROBES = ("gateway", "frontend", "backend", "database")
LAB_PROBES = ("grafana", "kuma", "prometheus", "node_exporter")
MAX_RECORD_BYTES = 256 * 1024
PREFLIGHT_WARNING_PREFIXES = ("health:", "host_memory", "cpu_saturation", "slice_memory")
MEASUREMENT_SCOPES = ("internal", "cloudflare_e2e")
PUBLIC_SHOP_HOST = "sneakerstore.duonghieuduc.id.vn"


class MissingSample(ValueError):
    pass


class Telemetry:
    """Consume bounded, newline-delimited JSON from a persistent read-only SSH session."""

    def __init__(self, stream):
        self.stream = stream
        self.buffer = bytearray()
        self.selector = selectors.DefaultSelector()
        self.selector.register(stream, selectors.EVENT_READ)

    def read(self, timeout):
        deadline = time.monotonic() + max(0, timeout)
        while b"\n" not in self.buffer:
            remaining = max(0, deadline - time.monotonic())
            if not self.selector.select(remaining):
                raise MissingSample("collector stopped sending samples")
            chunk = os.read(self.stream.fileno(), 4096)
            if not chunk:
                raise MissingSample("collector disconnected")
            self.buffer.extend(chunk)
            if len(self.buffer) > MAX_RECORD_BYTES:
                raise ValueError("telemetry record too large")
        record, _, self.buffer = self.buffer.partition(b"\n")
        return json.loads(record)

    def close(self):
        self.selector.close()


def utc_now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def event(output, kind, **fields):
    output.write(json.dumps({"timestamp": utc_now(), "type": kind, **fields}, allow_nan=False) + "\n")
    output.flush()


def stop(child, thresholds):
    if child.poll() is not None:
        return
    for sig, wait in ((signal.SIGINT, thresholds["interrupt_grace_s"]),
                      (signal.SIGTERM, thresholds["terminate_grace_s"]), (signal.SIGKILL, 2)):
        try:
            os.killpg(child.pid, sig)
            child.wait(timeout=wait)
            return
        except ProcessLookupError:
            child.wait()
            return
        except subprocess.TimeoutExpired:
            continue
    raise RuntimeError("k6 process group did not stop")


def inspect_sample(telemetry, alerts, output, timeout):
    sample = telemetry.read(timeout)
    if not isinstance(sample, dict):
        raise ValueError("telemetry must be an object")
    warnings, stops = alerts.evaluate(sample, time.time())
    severity = "CRITICAL" if stops else "WARN" if warnings else "OK"
    event(output, "sample", sample=sample, severity=severity, warnings=warnings, stops=stops)
    return warnings, stops


def monitor(child, telemetry, alerts, output, thresholds, deadline, readiness=None):
    target_failures = 0
    try:
        while child.poll() is None:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                reason = "approved_window_ended"
                break
            try:
                age = time.time() - alerts.previous["timestamp"]
                wait = min(remaining, thresholds["max_sample_age_s"] - age)
                _, stops = inspect_sample(telemetry, alerts, output, wait)
                if stops:
                    reason = ",".join(stops)
                    break
                if readiness and child.poll() is None:
                    try:
                        readiness()
                        target_failures = 0
                    except (ValueError, OSError, TypeError, KeyError):
                        target_failures += 1
                        event(output, "target_health_failure", consecutive=target_failures)
                        if target_failures >= thresholds["health_failure_samples"]:
                            reason = "target_health"
                            break
            except (ValueError, OSError, TypeError, KeyError):
                # A normal process exit does not waive a missing or invalid sample.
                reason = "approved_window_ended" if time.monotonic() >= deadline else "telemetry_unavailable"
                break
        else:
            return None
    except KeyboardInterrupt:
        reason = "operator_interrupt"
    event(output, "abort", reason=reason)
    stop(child, thresholds)
    return reason


def parse_time(value):
    parsed = datetime.datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("approval window requires explicit timezone")
    return parsed.timestamp()


class RejectRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def verify_target_ready(origin, version):
    request = urllib.request.Request(origin + "/api/health", headers={"Accept": "application/json"})
    opener = urllib.request.build_opener(RejectRedirect())
    with opener.open(request, timeout=2) as response:
        result = json.loads(response.read(16 * 1024))
        if (response.geturl() != origin + "/api/health" or response.status != 200 or
                result.get("database") != "up" or result.get("version") != version or
                result.get("rateLimitEnabled") is not True):
            raise ValueError("target readiness, release version or rate limiter did not match approval")


def collector_command(args, thresholds, docker_root):
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._@:-]*", args.ssh):
        raise ValueError("invalid SSH alias or destination")
    if not re.fullmatch(r"/[A-Za-z0-9_/-]+", docker_root):
        raise ValueError("collector requires verified Docker root")
    ssh = ["ssh", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
           "-o", "ConnectTimeout=5", "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=1",
           "-p", str(args.ssh_port)]
    if args.identity:
        ssh += ["-o", "IdentitiesOnly=yes", "-i", str(Path(args.identity).expanduser())]
    timer_check = ("systemctl is-active --quiet sneakerstore-guard.timer && "
                   "systemctl is-active --quiet sneakerstore-watchdog.timer")
    ssh += ["--", args.ssh, timer_check + " && exec python3 -B -",
            str(thresholds["sample_interval_s"]), docker_root]
    return ssh


def collect_preflight(telemetry, alerts, output, thresholds):
    samples = []
    for _ in range(2):
        warnings, stops = inspect_sample(telemetry, alerts, output, thresholds["max_sample_age_s"])
        if stops or any(w.startswith(PREFLIGHT_WARNING_PREFIXES) for w in warnings):
            raise ValueError("preflight resource or health gate failed")
        samples.append(alerts.previous)
    return samples


def check_telemetry(args):
    thresholds = json.loads((MONITORING / "thresholds.json").read_text())
    command = collector_command(args, thresholds, args.docker_root)
    with (MONITORING / "collect.py").open("rb") as source:
        stream = subprocess.Popen(command, stdin=source, stdout=subprocess.PIPE, start_new_session=True)
        telemetry = Telemetry(stream.stdout)
        try:
            collect_preflight(telemetry, Alerts(thresholds, SHOP_PROBES + LAB_PROBES), sys.stdout, thresholds)
            event(sys.stdout, "telemetry_check_pass", samples=2)
        finally:
            telemetry.close()
            stop(stream, thresholds)
            stream.stdout.close()
    return 0


def baseline_smoke_evidence(approval):
    evidence = json.loads(Path(approval["smoke_manifest"]).read_text())
    if (evidence.get("task") != "TASK-708" or evidence.get("state") != "COMPLETE" or
            evidence.get("recovery_state") != "VERIFIED" or
            any(evidence.get(key) != approval[key] for key in (
                "origin", "commit", "release", "dataset_id", "measurement_scope", "telemetry_host", "telemetry_port"))):
        raise ValueError("Baseline requires a recovered Smoke for the same scope, target, telemetry, release and dataset")
    return evidence["run_id"]


def validate_scope(approval, ssh_host, ssh_port):
    scope = approval["measurement_scope"]
    if scope not in MEASUREMENT_SCOPES:
        raise ValueError("measurement_scope must be internal or cloudflare_e2e")
    host = approval["origin"].removeprefix("https://").split(":", 1)[0].lower().rstrip(".")
    if scope == "internal" and host == PUBLIC_SHOP_HOST:
        raise ValueError("the public shop hostname cannot be measured as internal staging")
    if approval["telemetry_host"] != ssh_host or approval["telemetry_port"] != ssh_port:
        raise ValueError("SSH target does not match approved telemetry for this environment")


def run(args):
    if sys.platform.startswith("linux") and Path("/sys/fs/cgroup/sneakerstore.slice").is_dir():
        raise ValueError("run k6 outside the SneakerStore VPS")
    if not args.approval or not args.run_id or not args.profile:
        raise ValueError("a workload requires --approval, --run-id and --profile")
    approval = json.loads(Path(args.approval).read_text())
    required = ("origin", "window_start", "window_end", "commit", "release", "cache_state", "rate_limits",
                "background", "profiles", "max_vus", "max_rps", "max_duration_s", "lab_probes", "docker_root",
                "dataset_id", "task", "approved", "measurement_scope", "telemetry_host", "telemetry_port")
    if not isinstance(approval, dict) or any(key not in approval for key in required):
        raise ValueError("approval manifest is incomplete")
    if approval["approved"] is not True or not re.fullmatch(r"TASK-70[89]|TASK-71[1-5]|TASK-720", approval["task"]):
        raise ValueError("manifest must explicitly approve a test task")
    if not isinstance(approval["dataset_id"], str) or not re.fullmatch(r"[a-zA-Z0-9_-]{8,48}", approval["dataset_id"]):
        raise ValueError("approval requires a dataset identifier")
    origin = approval["origin"]
    if not re.fullmatch(r"/[A-Za-z0-9_/-]+", approval["docker_root"]):
        raise ValueError("approval requires verified Docker root")
    if not isinstance(origin, str) or not re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]+)?", origin):
        raise ValueError("approval requires an exact HTTPS origin")
    validate_scope(approval, args.ssh, args.ssh_port)
    if not re.fullmatch(r"[a-f0-9]{40}", approval["commit"]):
        raise ValueError("approval requires the release commit SHA")
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", approval["release"]):
        raise ValueError("invalid release version")
    if any(not isinstance(approval[k], str) or not approval[k].strip()
           for k in ("cache_state", "rate_limits", "background")):
        raise ValueError("approval requires cache, rate limit and background context")
    probes = tuple(approval["lab_probes"])
    if any(probe not in LAB_PROBES for probe in probes):
        raise ValueError("unknown lab probe")
    start, end = map(parse_time, (approval["window_start"], approval["window_end"]))
    if not start <= time.time() < end or args.profile not in approval["profiles"]:
        raise ValueError("no active approval for this profile")
    if not 1 <= args.vus <= min(50, approval["max_vus"]):
        raise ValueError("VUs exceed approved limits")
    if not 1 <= args.rps <= min(60, approval["max_rps"]):
        raise ValueError("RPS exceeds approved limits")
    if not 5 <= args.duration <= min(3600, approval["max_duration_s"]):
        raise ValueError("duration exceeds approved limits")
    if args.profile in ("cart", "checkout"):
        fixture = approval.get("fixture", {})
        if (approval.get("fixture_writes") is not True or
                not fixture.get("slug") or not fixture.get("variant_id") or
                fixture["slug"] != os.environ.get("PRODUCT_SLUG") or
                fixture["variant_id"] != os.environ.get("PRODUCT_VARIANT_ID") or
                fixture.get("product_id", "") != os.environ.get("PRODUCT_ID", "")):
            raise ValueError("dedicated write fixture not approved in manifest")
        if approval.get("account_capacity", 0) < args.vus:
            raise ValueError("not enough approved accounts for write VUs")
    if not re.fullmatch(r"[a-zA-Z0-9_-]{8,48}", args.run_id):
        raise ValueError("invalid RUN_ID")
    smoke_run_id = baseline_smoke_evidence(approval) if approval["task"] == "TASK-709" else None

    thresholds = json.loads((MONITORING / "thresholds.json").read_text())
    ssh = collector_command(args, thresholds, approval["docker_root"])
    cut_off = end - thresholds["interrupt_grace_s"] - thresholds["terminate_grace_s"] - 4
    artifacts = Path(args.output).resolve() / args.run_id
    artifacts.mkdir(mode=0o700, parents=True, exist_ok=False)
    env = {
        k: v for k, v in os.environ.items()
        if not k.startswith("K6_") or k == "K6_NO_USAGE_REPORT"
    }
    env.update(BASE_URL=origin, SAFETY_APPROVED_ORIGIN=origin, RUN_ID=args.run_id,
               TEST_VUS=str(args.vus), TEST_RPS=str(args.rps), TEST_DURATION_S=str(args.duration),
               AUTH_PROFILE=args.profile, K6_NO_USAGE_REPORT="true",
               REQUEST_PACE_RPS="0" if args.profile == "rate-limit" else str(args.rps))
    env["SUMMARY_PATH"] = str(artifacts / "summary.json")
    k6_config = artifacts / "k6-config.json"
    k6_config.write_text("{}\n")
    workload = ROOT / "loadtest" / (SCENARIOS[args.profile] + ".js")
    command = [args.k6, "run", "--config", str(k6_config), str(workload)]
    digest = hashlib.sha256()
    for source in (workload, *sorted((ROOT / "loadtest/lib").glob("*.js"))):
        digest.update(source.name.encode() + b"\0" + source.read_bytes() + b"\0")
    version = subprocess.run([args.k6, "version"], check=True, capture_output=True, text=True, timeout=5).stdout.strip()
    metadata = {key: approval[key] for key in required}
    if smoke_run_id:
        metadata["smoke_run_id"] = smoke_run_id
    if args.profile in ("cart", "checkout"):
        metadata["fixture"] = {key: fixture[key] for key in ("slug", "variant_id", "product_id") if key in fixture}
    runner_git = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "HEAD"],
                                check=True, capture_output=True, text=True, timeout=5).stdout.strip()
    recovery = {"consecutive_healthy_samples": 2, "window_s": thresholds["cooldown_s"],
                "requires": ["fresh_telemetry", "approved_target_readiness", "no_resource_or_health_warnings"],
                "automatic_retry": False}
    metadata.update(run_id=args.run_id, profile=args.profile, vus=args.vus, rps=args.rps,
                    duration_s=args.duration, iterations_per_vu=env.get("ITERATIONS_PER_VU", "1"),
                    place_order=args.profile == "checkout" and env.get("PLACE_ORDER") == "true",
                    k6_version=version, script_sha256=digest.hexdigest(), started_at=utc_now(),
                    runner_git_commit=runner_git, stop_conditions=thresholds, recovery_conditions=recovery,
                    expect_429=args.profile == "rate-limit" and env.get("EXPECT_429") == "true")
    path = artifacts / "manifest.json"
    path.write_text(json.dumps(metadata, indent=2) + "\n")

    result = 1
    state = "PRECHECK_FAILED"
    with (MONITORING / "collect.py").open("rb") as source, (artifacts / "collector.stderr").open("wb") as errors, (
        artifacts / "telemetry.ndjson").open("w", encoding="utf-8") as output:
        stream = subprocess.Popen(ssh, stdin=source, stdout=subprocess.PIPE, stderr=errors, start_new_session=True)
        telemetry = Telemetry(stream.stdout)
        child = None
        try:
            verify_target_ready(origin, approval["release"])
            alerts = Alerts(thresholds, SHOP_PROBES + probes)
            metadata["vps_preflight_samples"] = collect_preflight(telemetry, alerts, output, thresholds)
            if time.time() + args.duration + 5 >= cut_off:
                raise ValueError("approved window has insufficient time remaining")

            with (artifacts / "k6.log").open("wb") as log:
                metadata["workload_started_at"] = utc_now()
                child = subprocess.Popen(command, env=env, stdout=log, stderr=subprocess.STDOUT,
                                         start_new_session=True, stdin=subprocess.DEVNULL)
                deadline = time.monotonic() + max(0, cut_off - time.time())
                reason = monitor(child, telemetry, alerts, output, thresholds, deadline,
                                 readiness=lambda: verify_target_ready(origin, approval["release"]))
                result = 2 if reason else child.wait()
                metadata["workload_finished_at"] = utc_now()
                state = "ABORTED" if reason else "COMPLETE" if result == 0 else "K6_FAILED"
                if state == "COMPLETE":
                    try:
                        summary = json.loads((artifacts / "summary.json").read_text())
                        p99 = summary["http_duration_ms"]["p99"]
                        if type(p99) not in (int, float) or not 0 <= p99 < float("inf"):
                            raise ValueError("invalid p99")
                    except (OSError, ValueError, TypeError, KeyError):
                        state, result = "SUMMARY_INVALID", 1
                cooldown = time.monotonic() + thresholds["cooldown_s"]
                consecutive = 0
                while time.monotonic() < cooldown:
                    try:
                        warnings, stops = inspect_sample(telemetry, alerts, output, cooldown - time.monotonic())
                        verify_target_ready(origin, approval["release"])
                        clear = not stops and not any(w.startswith(PREFLIGHT_WARNING_PREFIXES) for w in warnings)
                        consecutive = consecutive + 1 if clear else 0
                    except (ValueError, OSError, TypeError, KeyError):
                        consecutive = 0
                        event(output, "cooldown_verification_failed")
                    if consecutive >= recovery["consecutive_healthy_samples"]:
                        break
                metadata["recovery_state"] = "VERIFIED" if consecutive >= 2 else "NOT_VERIFIED"
        except (ValueError, OSError, TypeError, KeyError, KeyboardInterrupt) as error:
            if child is not None and child.poll() is None:
                state = "ABORTED"
            event(output, "controller_error", error=type(error).__name__)
        finally:
            if child is not None:
                stop(child, thresholds)
            telemetry.close()
            stop(stream, thresholds)
            stream.stdout.close()
            metadata.update(state=state, result=result, finished_at=utc_now())
            path.write_text(json.dumps(metadata, indent=2) + "\n")
    print(f"{state} {artifacts}")
    return result


def on_terminate(_signum, _frame):
    raise KeyboardInterrupt


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, on_terminate)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ssh", required=True, help="Previously verified read-access SSH alias")
    parser.add_argument("--ssh-port", type=int, default=22)
    parser.add_argument("--identity", help="Existing SSH identity file path")
    parser.add_argument("--check-telemetry", action="store_true", help="Read two VPS samples and exit; never invoke k6")
    parser.add_argument("--docker-root", default="/var/lib/docker", help="Docker root for --check-telemetry")
    parser.add_argument("--approval")
    parser.add_argument("--run-id")
    parser.add_argument("--profile", choices=SCENARIOS)
    parser.add_argument("--vus", type=int, default=1)
    parser.add_argument("--rps", type=int, default=1)
    parser.add_argument("--duration", type=int, default=15)
    parser.add_argument("--k6", default="k6")
    parser.add_argument("--output", default="artifacts/performance/runs")
    try:
        args = parser.parse_args()
        sys.exit(check_telemetry(args) if args.check_telemetry else run(args))
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        sys.exit(f"Safety preflight rejected the run ({type(exc).__name__})")
