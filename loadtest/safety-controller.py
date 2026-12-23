#!/usr/bin/env python3
"""Run a k6 profile from a machine outside the VPS under an SSH telemetry gate."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager
import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import selectors
import shlex
import signal
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
MONITORING = ROOT / "infra/zhost/monitoring"
sys.path.insert(0, str(MONITORING))
from alerts import Alerts, InvalidTelemetrySample

SCENARIOS = {
    "browse": "browse-and-search", "load": "load-test", "stress": "stress-test",
    "spike": "spike-test", "soak": "soak-test", "rate-limit": "rate-limit-test",
    "login": "auth-and-checkout", "cart": "auth-and-checkout", "checkout": "auth-and-checkout",
    "prod-read": "production-read",
}
SHOP_PROBES = ("gateway", "frontend", "backend", "database")
LAB_PROBES = ("grafana", "kuma", "prometheus", "node_exporter")
WINDOWS_LAYOUT = "windows"
WINDOWS_SSH = os.environ.get("P7_VPS_SSH_TARGET", "")
WINDOWS_SSH_PORT = 8686
WINDOWS_INSTANCE = os.environ.get("P5_NODE_EXPORTER_INSTANCE", "")
WINDOWS_EXPORTER = f'up{{job="linux-vps",instance={json.dumps(WINDOWS_INSTANCE)}}}'
NODE_QUERY = f"({WINDOWS_EXPORTER} == 1) and (time() - timestamp({WINDOWS_EXPORTER}) < 60)"
WINDOWS_ENDPOINTS = {
    "grafana": "http://127.0.0.1:3000/api/health",
    "kuma": "http://127.0.0.1:13001/dashboard",
    "prometheus": "http://127.0.0.1:9090/-/ready",
    "node_exporter": "http://127.0.0.1:9090/api/v1/query?" + urllib.parse.urlencode({"query": NODE_QUERY}),
}
MAX_RECORD_BYTES = 256 * 1024
SUDO_PROMPT = b"P7_SUDO_PASSWORD:"
SUDO_READY = b"P7_SUDO_READY"
INSTALLED_COLLECTOR = "/opt/sneakerstore-monitoring/collect.py"
PREFLIGHT_WARNING_PREFIXES = ("health:", "host_memory", "cpu_saturation", "slice_memory")
MEASUREMENT_SCOPES = ("internal", "cloudflare_e2e")
PUBLIC_SHOP_HOST = "sneakerstore.duonghieuduc.id.vn"
VPS_FORWARD = "http://127.0.0.1:18189"
BENCHMARK_STAGES = ("smoke", "baseline", "low", "controlled")
PROD_STAGES = {"smoke": (1, 30), "baseline": (2, 60), "low": (3, 60),
               "controlled": (5, 60), "demo-safe": (1, 15),
               "product-two": (2, 10), "capacity-five": (5, 45)}
PROD_TARGETS = {"VPS_ORIGIN_PERFORMANCE": VPS_FORWARD,
                "PRODUCTION_E2E_PERFORMANCE": "https://" + PUBLIC_SHOP_HOST}
CATALOG_READ = "/api/products?limit=12"
PRODUCTION_CASES_PATH = ROOT / "loadtest/production-cases.json"
PRODUCTION_CASES = json.loads(PRODUCTION_CASES_PATH.read_text(encoding="utf-8"))


class TelemetryError(ValueError):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


class MissingSample(TelemetryError):
    pass


def telemetry_error_code(error):
    if isinstance(error, (TelemetryError, InvalidTelemetrySample)):
        return error.code
    if isinstance(error, OSError):
        return "telemetry_io_error"
    return "telemetry_invalid_sample"


class Telemetry:
    """Consume bounded, newline-delimited JSON from a persistent read-only SSH session."""

    def __init__(self, stream, monitoring_layout="legacy-vps", allow_empty_pty_frames=False):
        self.monitoring_layout = monitoring_layout
        self.allow_empty_pty_frames = allow_empty_pty_frames
        self.stream = stream
        self.buffer = bytearray()
        self.selector = selectors.DefaultSelector()
        self.selector.register(stream, selectors.EVENT_READ)

    def receive(self, deadline):
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise MissingSample("telemetry_read_timeout")
            if self.selector.select(remaining):
                break
        if time.monotonic() >= deadline:
            raise MissingSample("telemetry_read_timeout")
        chunk = os.read(self.stream.fileno(), 4096)
        if not chunk:
            raise MissingSample("telemetry_stream_closed")
        self.buffer.extend(chunk)
        if len(self.buffer) > MAX_RECORD_BYTES:
            raise TelemetryError("telemetry_record_too_large")

    def await_sudo(self, timeout, prompt_output):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            self.receive(deadline)
            while SUDO_PROMPT in self.buffer:
                self.buffer = self.buffer.replace(SUDO_PROMPT, b"", 1)
                print("VPS sudo password (input is hidden): ", end="", file=prompt_output, flush=True)
            while b"\n" in self.buffer:
                record, _, self.buffer = self.buffer.partition(b"\n")
                if record.strip() == SUDO_READY:
                    print(file=prompt_output, flush=True)
                    return
        raise MissingSample("sudo_authentication_timeout")

    def read(self, timeout):
        deadline = time.monotonic() + max(0, timeout)
        while True:
            while b"\n" not in self.buffer:
                self.receive(deadline)
            record, _, self.buffer = self.buffer.partition(b"\n")
            if not self.allow_empty_pty_frames or record not in (b"", b"\r"):
                break
            # Ignore empty PTY separators within the same deadline. Any non-empty
            # malformed frame (including stray terminal input) still fails closed.
            if time.monotonic() >= deadline:
                raise MissingSample("telemetry_read_timeout")
        try:
            sample = json.loads(record)
        except (json.JSONDecodeError, UnicodeDecodeError):
            raise TelemetryError("telemetry_invalid_json") from None
        if not isinstance(sample, dict) or not isinstance(sample.get("health"), dict):
            raise TelemetryError("telemetry_invalid_shape")
        if self.monitoring_layout == WINDOWS_LAYOUT:
            sample["health"].update(windows_monitoring_health())
        return sample

    def close(self):
        self.selector.close()


def utc_now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def event(output, kind, **fields):
    output.write(json.dumps({"timestamp": utc_now(), "type": kind, **fields}, allow_nan=False) + "\n")
    output.flush()


def stop(child, thresholds, process_group=True):
    if child.poll() is not None:
        return
    for sig, wait in ((signal.SIGINT, thresholds["interrupt_grace_s"]),
                      (signal.SIGTERM, thresholds["terminate_grace_s"]), (signal.SIGKILL, 2)):
        try:
            (os.killpg if process_group else os.kill)(child.pid, sig)
            child.wait(timeout=wait)
            return
        except ProcessLookupError:
            child.wait()
            return
        except subprocess.TimeoutExpired:
            continue
    raise RuntimeError("k6 process group did not stop")


def inspect_sample(telemetry, alerts, output, timeout, recovery=False):
    sample = telemetry.read(timeout)
    warnings, stops = alerts.evaluate(sample, time.time(), recovery=recovery)
    severity = "CRITICAL" if stops else "WARN" if warnings else "OK"
    event(output, "sample", sample=sample, severity=severity, warnings=warnings, stops=stops)
    return warnings, stops


def monitor(child, telemetry, alerts, output, thresholds, deadline, readiness=None, stop_on_warning=False,
            window_cutoff=None):
    def time_left():
        remaining = deadline - time.monotonic()
        return remaining if window_cutoff is None else min(remaining, window_cutoff - time.time())

    target_failures = 0
    diagnostic = {}
    try:
        while child.poll() is None:
            remaining = time_left()
            if remaining <= 0:
                reason = "approved_window_ended"
                break
            try:
                age = time.time() - alerts.previous["timestamp"]
                wait = min(remaining, thresholds["max_sample_age_s"] - max(0, age))
                if wait <= 0:
                    raise MissingSample("telemetry_sample_expired")
                warnings, stops = inspect_sample(telemetry, alerts, output, wait)
                if time_left() <= 0:
                    reason = "approved_window_ended"
                    break
                if stop_on_warning and warnings and not stops:
                    stops = warnings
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
            except (ValueError, OSError, TypeError, KeyError) as error:
                # A normal process exit does not waive a missing or invalid sample.
                reason = "approved_window_ended" if time_left() <= 0 else "telemetry_unavailable"
                diagnostic = {"detail": telemetry_error_code(error),
                              "last_sample_age_s": round(time.time() - alerts.previous["timestamp"], 3)}
                break
        else:
            return None
    except KeyboardInterrupt:
        reason = "operator_interrupt"
    event(output, "abort", reason=reason, **diagnostic)
    stop(child, thresholds)
    return reason



def verify_cooldown(telemetry, alerts, output, thresholds, window_end, readiness=None, strict=False):
    deadline = time.monotonic() + min(thresholds["cooldown_s"], max(0, window_end - time.time()))
    consecutive = 0
    while time.monotonic() < deadline and time.time() < window_end:
        try:
            timeout = min(deadline - time.monotonic(), window_end - time.time(), thresholds["max_sample_age_s"])
            warnings, stops = inspect_sample(telemetry, alerts, output, timeout, recovery=True)
            if readiness:
                readiness()
            clear = not stops and (not warnings if strict else not any(
                warning.startswith(PREFLIGHT_WARNING_PREFIXES) or warning == "telemetry_gap" for warning in warnings
            ))
            if time.monotonic() >= deadline or time.time() >= window_end:
                break
            consecutive = consecutive + 1 if clear else 0
            if consecutive == 2:
                return True
        except (ValueError, OSError, TypeError, KeyError) as error:
            consecutive = 0
            code = telemetry_error_code(error)
            event(output, "cooldown_verification_failed", detail=code)
            if code == "telemetry_stream_closed":
                break
    return False


def wait_for_window(start, end):
    while True:
        now = time.time()
        if now >= end:
            raise ValueError("approved window ended while waiting")
        if now >= start:
            return
        time.sleep(min(1, start - now))


def require_run_time(start, cutoff, duration):
    now = time.time()
    if not start <= now < cutoff - duration - 5:
        raise ValueError("approved window has insufficient time remaining")


def parse_time(value):
    parsed = datetime.datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("approval window requires explicit timezone")
    return parsed.timestamp()


class RejectRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def windows_monitoring_health():
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), RejectRedirect())

    def probe(item):
        name, url = item
        if name == "node_exporter" and not WINDOWS_INSTANCE:
            return name, False
        try:
            with opener.open(url, timeout=1) as reply:
                if reply.status != 200:
                    return name, False
                if name in ("grafana", "node_exporter"):
                    body = json.loads(reply.read(8192))
                    if name == "grafana":
                        return name, body.get("database") == "ok"
                    results = body["data"]["result"]
                    return name, (body["status"] == "success" and body["data"]["resultType"] == "vector"
                                  and len(results) == 1 and results[0]["value"][1] == "1")
                return name, True
        except (OSError, ValueError, TypeError, KeyError, IndexError, AttributeError):
            return name, False

    with ThreadPoolExecutor(max_workers=len(WINDOWS_ENDPOINTS)) as pool:
        return dict(pool.map(probe, WINDOWS_ENDPOINTS.items()))


def verify_target_ready(origin, version):
    request = urllib.request.Request(origin + "/api/health", headers={"Accept": "application/json"})
    opener = urllib.request.build_opener(RejectRedirect())
    with opener.open(request, timeout=2) as response:
        result = json.loads(response.read(16 * 1024))
        if (response.geturl() != origin + "/api/health" or response.status != 200 or
                result.get("database") != "up" or result.get("version") != version or
                result.get("rateLimitEnabled") is not True):
            raise ValueError("target readiness, release version or rate limiter did not match approval")


def collector_command(args, thresholds, docker_root, forward_production=False, production_release=None,
                      monitoring_layout=WINDOWS_LAYOUT):
    if monitoring_layout not in ("legacy-vps", WINDOWS_LAYOUT):
        raise ValueError("unknown monitoring layout")
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._@:-]*", args.ssh):
        raise ValueError("invalid SSH alias or destination")
    if not re.fullmatch(r"/[A-Za-z0-9_/-]+", docker_root):
        raise ValueError("collector requires verified Docker root")
    interactive = getattr(args, "sudo_telemetry", False)
    if interactive and (not WINDOWS_SSH or monitoring_layout != WINDOWS_LAYOUT
                        or (args.ssh, args.ssh_port) != (WINDOWS_SSH, WINDOWS_SSH_PORT)):
        raise ValueError("sudo telemetry is restricted to the approved VPS and Windows layout")
    ssh = ["ssh", "-tt" if interactive else "-T", "-x", "-a", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
           "-o", "ConnectTimeout=5", "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=1",
           "-p", str(args.ssh_port)]
    if args.identity:
        ssh += ["-o", "IdentitiesOnly=yes", "-i", str(Path(args.identity).expanduser())]
    if forward_production:
        ssh += ["-o", "ExitOnForwardFailure=yes", "-L", "127.0.0.1:18189:127.0.0.1:8188"]
    else:
        ssh += ["-o", "ClearAllForwardings=yes"]
    timer_check = ("systemctl is-active --quiet sneakerstore-guard.timer && "
                   "systemctl is-active --quiet sneakerstore-watchdog.timer")
    if production_release:
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", production_release):
            raise ValueError("Invalid expected release")
        check = (
            "import json,sys; d=json.load(sys.stdin); "
            "sys.exit(not (d.get('database') == 'up' and d.get('version') == sys.argv[1] "
            "and d.get('rateLimitEnabled') is True))"
        )
        timer_check += (
            " && curl --noproxy '*' -fsS --max-time 3 http://127.0.0.1:8188/api/health"
            " | python3 -c " + shlex.quote(check) + " " + shlex.quote(production_release)
        )
    parameters = f'{thresholds["sample_interval_s"]} {docker_root} {monitoring_layout}'
    if interactive:
        # Run the installed root-owned collector. The wrapper only emits the framing marker.
        collector_digest = hashlib.sha256((MONITORING / "collect.py").read_bytes()).hexdigest()
        wrapper = (f"/usr/bin/stty -echo -echonl && printf '\\n{SUDO_READY.decode()}\\n'"
                   f' && exec /usr/bin/python3 -B -u {INSTALLED_COLLECTOR} "$@" </dev/null')
        command = (
            f"{timer_check} && test ! -L {INSTALLED_COLLECTOR}"
            f' && test "$(stat -c %u:%a {INSTALLED_COLLECTOR})" = 0:644'
            f' && test "$(stat -c %u:%a {Path(INSTALLED_COLLECTOR).parent})" = 0:755'
            f" && (printf '%s  %s\\n' '{collector_digest}' '{INSTALLED_COLLECTOR}'"
            " | sha256sum --check --status || { echo 'VPS collector differs from the WSL checkout.' >&2; exit 1; })"
            f" && exec sudo -p '{SUDO_PROMPT.decode()}' /bin/sh -c {shlex.quote(wrapper)} p7-telemetry {parameters}"
        )
    else:
        command = f"{timer_check} && exec python3 -B - {parameters}"
    return [*ssh, "--", args.ssh, command]


@contextmanager
def telemetry_session(args, command, thresholds, layout, errors=None):
    interactive = getattr(args, "sudo_telemetry", False)
    if interactive and not sys.stdin.isatty():
        raise ValueError("sudo telemetry requires an interactive terminal")
    with (MONITORING / "collect.py").open("rb") as source:
        stream = subprocess.Popen(command, stdin=None if interactive else source, stdout=subprocess.PIPE,
                                  stderr=errors, start_new_session=not interactive)
        telemetry = Telemetry(stream.stdout, layout, allow_empty_pty_frames=interactive)
        try:
            if interactive:
                telemetry.await_sudo(90, sys.stderr)
            yield telemetry
        finally:
            telemetry.close()
            try:
                stop(stream, thresholds, process_group=not interactive)
            finally:
                stream.stdout.close()


def collect_preflight(telemetry, alerts, output, thresholds, stop_on_warning=False):
    samples = []
    for _ in range(2):
        warnings, stops = inspect_sample(telemetry, alerts, output, thresholds["max_sample_age_s"])
        if stops or (stop_on_warning and warnings) or any(w.startswith(PREFLIGHT_WARNING_PREFIXES) for w in warnings):
            raise ValueError("preflight resource or health gate failed")
        samples.append(alerts.previous)
    return samples


def check_telemetry(args):
    thresholds = json.loads((MONITORING / "thresholds.json").read_text())
    if args.sudo_telemetry and not args.release:
        raise ValueError("sudo preflight requires the expected release")
    command = collector_command(args, thresholds, args.docker_root, production_release=args.release)
    with telemetry_session(args, command, thresholds, WINDOWS_LAYOUT) as telemetry:
        collect_preflight(telemetry, Alerts(thresholds, SHOP_PROBES + LAB_PROBES), sys.stdout, thresholds,
                          stop_on_warning=True)
        event(sys.stdout, "telemetry_check_pass", samples=2, release=args.release,
              sudo_telemetry=args.sudo_telemetry)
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


def validate_production(approval, args):
    if (not WINDOWS_SSH or not WINDOWS_INSTANCE or approval.get("monitoring_layout") != WINDOWS_LAYOUT
            or (args.ssh, args.ssh_port) != (WINDOWS_SSH, WINDOWS_SSH_PORT)):
        raise ValueError("production requires the recovered VPS and Windows monitoring")
    scope = approval["measurement_scope"]
    if (scope not in PROD_TARGETS or approval["origin"] != PROD_TARGETS[scope]
            or approval["telemetry_host"] != args.ssh or approval["telemetry_port"] != args.ssh_port):
        raise ValueError("production target or telemetry mismatch")
    plan = approval.get("stages")
    single_stage = [["demo-safe"], ["product-two"], ["capacity-five"]]
    if (not isinstance(plan, list) or not plan
            or (plan not in single_stage and plan != list(BENCHMARK_STAGES[:len(plan)]))
            or args.stage not in plan):
        raise ValueError("stage requires explicit production approval")
    read_path = approval.get("read_path", CATALOG_READ)
    product_case = read_path in PRODUCTION_CASES
    if read_path != CATALOG_READ and (
        not product_case or scope != "VPS_ORIGIN_PERFORMANCE" or plan not in (["demo-safe"], ["product-two"])
    ):
        raise ValueError("Detail/Search requires its own allowlisted Origin approval")
    if args.stage == "product-two" and not product_case:
        raise ValueError("PRODUCT_TWO requires an allowlisted Detail/Search path")
    if args.stage == "capacity-five" and (scope != "VPS_ORIGIN_PERFORMANCE" or read_path != CATALOG_READ):
        raise ValueError("CAPACITY_FIVE is restricted to the Origin catalog")
    cap_rps, cap_seconds = PROD_STAGES[args.stage]
    cap = approval.get("max_requests")
    if (type(cap) is not int or not 1 <= cap <= 630
            or not 1 <= args.rps <= cap_rps or not 5 <= args.duration <= cap_seconds
            or args.duration * args.rps > cap or not 1 <= args.vus <= 5):
        raise ValueError("stage exceeds the production request budget")
    exact_schedule = {
        "product-two": (2, 2, 10, 20),
        "capacity-five": (5, 5, 45, 225),
    }.get(args.stage)
    if product_case and args.stage == "demo-safe":
        exact_schedule = (1, 1, 5, 5)
    if exact_schedule and (
        (args.vus, args.rps, args.duration, cap) != exact_schedule
        or approval.get("max_duration_s") != exact_schedule[2]
    ):
        raise ValueError("workload schedule does not match the exact approved budget")
    if args.stage == "demo-safe" and (args.vus != 1 or cap > 15):
        raise ValueError("DEMO_SAFE allows one VU and no more than 15 requests")
    return args.duration * args.rps


def prepare_production(args):
    """Write a new operator-specified approval without contacting production."""
    if not WINDOWS_SSH or (args.ssh, args.ssh_port) != (WINDOWS_SSH, WINDOWS_SSH_PORT):
        raise ValueError("approval draft must name the recovered VPS")
    scope = args.measurement_scope or "VPS_ORIGIN_PERFORMANCE"
    start = args.window_start or input("Approved start (ISO 8601 with timezone): ").strip()
    end = args.window_end or input("Approved end (ISO 8601 with timezone): ").strip()
    start_at, end_at = map(parse_time, (start, end))
    if end_at <= max(start_at, time.time()):
        raise ValueError("approval window must end after start and current time")
    release = args.release or input("Approved release version: ").strip()
    commit = args.release_commit or release
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", release) or not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("release version and 40-character release commit are required")
    stages = list(BENCHMARK_STAGES) if args.plan == "benchmark" else [args.plan]
    limits = [PROD_STAGES[stage] for stage in stages]
    manifest = {
        "task": "TASK-VPS-READ", "approved": False, "measurement_scope": scope,
        "monitoring_layout": WINDOWS_LAYOUT,
        "origin": PROD_TARGETS[scope], "window_start": start, "window_end": end,
        "release": release, "commit": commit, "profiles": ["prod-read"], "stages": stages,
        "max_vus": 5 if args.plan == "benchmark" else 1,
        "max_rps": max(rate for rate, _ in limits),
        "max_duration_s": max(seconds for _, seconds in limits),
        "max_requests": sum(rate * seconds for rate, seconds in limits),
        "cache_state": "observe X-Cache and CF-Cache-Status",
        "rate_limits": "enabled; reject any HTTP 429", "background": "shared-VPS",
        "dataset_id": "production-readonly", "lab_probes": list(LAB_PROBES),
        "docker_root": args.docker_root, "telemetry_host": args.ssh, "telemetry_port": args.ssh_port,
    }
    if getattr(args, "read_path", None):
        case = args.read_path in PRODUCTION_CASES
        duration = 5 if case else 15
        if case:
            manifest.update(max_duration_s=duration, max_requests=duration)
        validate_production(dict(manifest, read_path=args.read_path), argparse.Namespace(
            ssh=args.ssh, ssh_port=args.ssh_port, stage="demo-safe", vus=1, rps=1, duration=duration,
        ))
        manifest["read_path"] = args.read_path
    dest = Path(args.prepare_production).expanduser()
    with os.fdopen(os.open(dest, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as output:
        json.dump(manifest, output, indent=2)
        output.write("\n")
    print(f"Approval draft saved at {dest}; get approval before enabling it.")
    return 0


def confirm_production(approval, args, request_cap):
    name = args.stage.upper().replace("-", "_")
    print(f"Production {approval['measurement_scope']} · Stage {name} · "
          f"{approval['origin']}{approval.get('read_path', CATALOG_READ)}\n"
          f"Run ID: {args.run_id} · Release: {approval.get('release', '—')}\n"
          f"Approved window {approval['window_start']} → {approval['window_end']}\n"
          f"{args.vus} VU, {args.rps} req/s, {args.duration} s, at most {request_cap} GET requests.",
          flush=True)
    if not sys.stdin.isatty():
        raise ValueError("interactive production confirmation is required")
    try:
        if getattr(args, "confirm_stage_choice", False):
            confirmed = input(
                f"Cho phép chạy stage {name} (Run ID {args.run_id})? [Có/Không, mặc định Không]: "
            ).strip().casefold() in {"có", "co"}
        else:
            confirmed = input(f"Type the Run ID {args.run_id} to start: ").strip() == args.run_id
    except EOFError:
        confirmed = False
    if not confirmed:
        raise ValueError("interactive production confirmation is required")


def reserve_production_stage(approval, stage, run_id, request_cap, output_root):
    """Reserve once per manifest and require a recovered lower stage."""
    manifest_key = hashlib.sha256(json.dumps(approval, sort_keys=True).encode()).hexdigest()
    path = output_root / (".production-" + manifest_key + ".json")
    with path.with_suffix(".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        stages = json.loads(path.read_text()) if path.exists() else {}
        plan = approval["stages"]
        previous = plan[:plan.index(stage)]
        if stage in stages or any(name not in stages for name in previous):
            raise ValueError("production stage already reserved or lower stage missing")
        for name in previous:
            probe = json.loads((output_root / stages[name]["run_id"] / "manifest.json").read_text())
            if probe.get("state") != "COMPLETE" or probe.get("recovery_state") != "VERIFIED":
                raise ValueError("previous stage did not complete and recover")
        if sum(item["requests"] for item in stages.values()) + request_cap > approval["max_requests"]:
            raise ValueError("cumulative production request budget exceeded")
        stages[stage] = {"run_id": run_id, "requests": request_cap}
        temp = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as ledger:
                temp = Path(ledger.name)
                json.dump(stages, ledger)
                ledger.flush()
                os.fsync(ledger.fileno())
            temp.replace(path)
        finally:
            if temp is not None:
                temp.unlink(missing_ok=True)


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
    production = args.profile == "prod-read"
    if getattr(args, "confirm_stage_choice", False) and not production:
        raise ValueError("stage choice is only supported for production read-only runs")
    if getattr(args, "sudo_telemetry", False) and not production:
        raise ValueError("sudo telemetry is only supported for production read-only runs")
    valid_task = (approval["task"] == "TASK-VPS-READ" if production
                  else re.fullmatch(r"TASK-70[89]|TASK-71[1-5]|TASK-720", approval["task"]))
    if approval["approved"] is not True or not valid_task:
        raise ValueError("manifest must explicitly approve a test task")
    if not isinstance(approval["dataset_id"], str) or not re.fullmatch(r"[a-zA-Z0-9_-]{8,48}", approval["dataset_id"]):
        raise ValueError("approval requires a dataset identifier")
    origin = approval["origin"]
    if not re.fullmatch(r"/[A-Za-z0-9_/-]+", approval["docker_root"]):
        raise ValueError("approval requires verified Docker root")
    if production:
        request_cap = validate_production(approval, args)
    else:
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
    monitoring_layout = approval.get("monitoring_layout", "legacy-vps")
    probes = tuple(approval["lab_probes"])
    if any(probe not in LAB_PROBES for probe in probes):
        raise ValueError("unknown lab probe")
    if production and set(probes) != set(LAB_PROBES):
        raise ValueError("all shared Lab probes are required for a production workload")
    start, end = map(parse_time, (approval["window_start"], approval["window_end"]))
    wait_for_start = getattr(args, "wait_for_window", False)
    if args.profile not in approval["profiles"] or end <= start or (wait_for_start and not production):
        raise ValueError("no active approval for this profile")
    if not wait_for_start and not start <= time.time() < end:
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
    if production:
        if wait_for_start:
            wait_for_window(start, end)
        confirm_production(approval, args, request_cap)
        if not start <= time.time() < end:
            raise ValueError("the approved window expired while awaiting confirmation")
    smoke_run_id = baseline_smoke_evidence(approval) if approval["task"] == "TASK-709" else None

    thresholds = json.loads((MONITORING / "thresholds.json").read_text())
    ssh = collector_command(args, thresholds, approval["docker_root"],
                            forward_production=production and origin == VPS_FORWARD,
                            production_release=approval["release"] if production else None,
                            monitoring_layout=monitoring_layout)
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
    if production:
        env["PROD_REQUEST_CAP"] = str(request_cap)
        env["PROD_READ_PATH"] = approval.get("read_path", CATALOG_READ)
        env["PROD_STAGE"] = args.stage
        read_slo = args.stage in {"product-two", "capacity-five"} or approval.get("read_slo") is True
        env["PROD_READ_SLO"] = "true" if read_slo else "false"
        env = {key: value for key, value in env.items()
               if key.lower() not in {"all_proxy", "http_proxy", "https_proxy", "no_proxy"}}
    k6_config = artifacts / "k6-config.json"
    k6_config.write_text("{}\n")
    workload = ROOT / "loadtest" / (SCENARIOS[args.profile] + ".js")
    command = [args.k6, "run", "--config", str(k6_config), str(workload)]
    digest = hashlib.sha256()
    sources = [workload, *sorted((ROOT / "loadtest/lib").glob("*.js"))]
    if production:
        sources.append(PRODUCTION_CASES_PATH)
    for source in sources:
        digest.update(source.name.encode() + b"\0" + source.read_bytes() + b"\0")
    version = subprocess.run([args.k6, "version"], check=True, capture_output=True, text=True, timeout=5).stdout.strip()
    metadata = {key: approval[key] for key in required}
    if production:
        metadata.update(production_stage=args.stage, request_cap=request_cap, telemetry_host="approved-vps",
                        monitoring_layout=monitoring_layout, sudo_telemetry=getattr(args, "sudo_telemetry", False),
                        read_path=approval.get("read_path", CATALOG_READ))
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
    with ExitStack() as sessions, (artifacts / "collector.stderr").open("wb") as errors, (
        artifacts / "telemetry.ndjson").open("w", encoding="utf-8") as output:
        child = None
        try:
            telemetry = sessions.enter_context(telemetry_session(args, ssh, thresholds, monitoring_layout, errors))
            # The persistent SSH stream already probes the real VPS origin. Keep
            # preflight/cooldown requests to the approved k6 target within its cap.
            readiness = None if production else lambda: verify_target_ready(origin, approval["release"])
            if readiness:
                readiness()
            alerts = Alerts(thresholds, SHOP_PROBES + probes)
            preflight = collect_preflight(telemetry, alerts, output, thresholds, stop_on_warning=production)
            metadata["vps_preflight_samples"] = preflight if not production else len(preflight)
            require_run_time(start, cut_off, args.duration)
            if production:
                reserve_production_stage(approval, args.stage, args.run_id, request_cap, artifacts.parent)
                require_run_time(start, cut_off, args.duration)

            with (artifacts / "k6.log").open("wb") as log:
                metadata["workload_started_at"] = utc_now()
                child = subprocess.Popen(command, env=env, stdout=log, stderr=subprocess.STDOUT,
                                         start_new_session=True, stdin=subprocess.DEVNULL)
                deadline = time.monotonic() + max(0, cut_off - time.time())
                reason = monitor(child, telemetry, alerts, output, thresholds, deadline,
                                 readiness=readiness, stop_on_warning=production, window_cutoff=cut_off)
                result = 2 if reason else child.wait()
                if production:
                    metadata["stop_reason"] = reason or ("k6_error" if result else None)
                metadata["workload_finished_at"] = utc_now()
                state = "ABORTED" if reason else "COMPLETE" if result == 0 else "K6_FAILED"
                if state == "COMPLETE":
                    try:
                        summary = json.loads((artifacts / "summary.json").read_text())
                        latency = summary["http_duration_ms"]
                        for percentile in (("p50", "p95", "p99") if production else ("p99",)):
                            value = latency[percentile]
                            if type(value) not in (int, float) or not 0 <= value < float("inf"):
                                raise ValueError(f"invalid {percentile}")
                        if production and summary["http_requests"] != request_cap:
                            raise ValueError("production stage did not complete its request schedule")
                        if production and approval.get("read_path") in PRODUCTION_CASES:
                            if summary.get("business_success_count") != request_cap:
                                raise ValueError("production case did not verify the expected data")
                        if production and read_slo and (
                            summary.get("http_status", {}).get("2xx") != request_cap
                            or summary.get("dropped_iterations") != 0 or summary.get("error_rate") != 0
                            or not args.rps * .95 <= summary["http_requests_per_second"] < float("inf")
                            or latency["p95"] > 250 or latency["p99"] > 500
                        ):
                            state, result = "SLO_FAILED", 1
                    except (OSError, ValueError, TypeError, KeyError):
                        state, result = "SUMMARY_INVALID", 1
                recovered = verify_cooldown(telemetry, alerts, output, thresholds, end,
                                            readiness=readiness, strict=production)
                metadata["recovery_state"] = "VERIFIED" if recovered else "NOT_VERIFIED"
                if production and state == "COMPLETE" and not recovered:
                    state, result = "RECOVERY_UNVERIFIED", 1
        except (ValueError, OSError, TypeError, KeyError, KeyboardInterrupt) as error:
            if child is not None and child.poll() is None:
                state = "ABORTED"
            if production:
                metadata["stop_reason"] = "controller_" + type(error).__name__
            event(output, "controller_error", error=type(error).__name__)
        finally:
            if child is not None:
                stop(child, thresholds)
            metadata.update(state=state, result=result, finished_at=utc_now())
            path.write_text(json.dumps(metadata, indent=2) + "\n")
    print(f"{state} {artifacts}")
    return result


def on_terminate(_signum, _frame):
    raise KeyboardInterrupt


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, on_terminate)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ssh", help="Previously verified read-access SSH alias")
    parser.add_argument("--ssh-port", type=int, default=22)
    parser.add_argument("--identity", help="Existing SSH identity file path")
    parser.add_argument("--check-telemetry", action="store_true", help="Read two VPS samples and exit; never invoke k6")
    parser.add_argument("--sudo-telemetry", action="store_true", help="Authenticate sudo in this terminal and read the installed VPS collector")
    parser.add_argument("--check-windows", action="store_true", help="Check only local Windows monitoring; never invoke SSH or k6")
    parser.add_argument("--docker-root", default="/var/lib/docker", help="Verified Docker root")
    parser.add_argument("--approval")
    parser.add_argument("--run-id")
    parser.add_argument("--confirm-stage-choice", action="store_true",
                        help="Ask for interactive Có/Không confirmation of the displayed production stage and Run ID")
    parser.add_argument("--profile", choices=SCENARIOS)
    parser.add_argument("--stage", choices=PROD_STAGES)
    parser.add_argument("--prepare-production", metavar="PATH", help="Create an unapproved manifest draft without network access")
    parser.add_argument("--read-path", choices=tuple(PRODUCTION_CASES), help="Draft an independent Origin DEMO_SAFE product approval")
    parser.add_argument("--plan", choices=("demo-safe", "smoke", "benchmark"), default="demo-safe")
    parser.add_argument("--measurement-scope", choices=PROD_TARGETS)
    parser.add_argument("--wait-for-window", action="store_true", help="Wait locally for an approved read-only run window before prompting")
    parser.add_argument("--window-start")
    parser.add_argument("--window-end")
    parser.add_argument("--release")
    parser.add_argument("--release-commit")
    parser.add_argument("--vus", type=int, default=1)
    parser.add_argument("--rps", type=int, default=1)
    parser.add_argument("--duration", type=int, default=15)
    parser.add_argument("--k6", default="k6")
    parser.add_argument("--output", default="artifacts/performance/runs")
    try:
        args = parser.parse_args()
        if args.read_path and not args.prepare_production:
            parser.error("--read-path applies only when creating an unapproved draft")
        if args.check_windows:
            if args.check_telemetry or args.prepare_production or args.profile or args.approval or args.sudo_telemetry:
                parser.error("--check-windows is a standalone read-only check")
            health = windows_monitoring_health()
            event(sys.stdout, "windows_monitoring_check", health=health)
            sys.exit(0 if all(health.values()) else 1)
        if not args.ssh:
            parser.error("--ssh is required for VPS telemetry and workload commands")
        if args.prepare_production:
            if args.sudo_telemetry:
                parser.error("--sudo-telemetry is used during preflight or an approved read-only run")
            sys.exit(prepare_production(args))
        sys.exit(check_telemetry(args) if args.check_telemetry else run(args))
    except KeyboardInterrupt:
        sys.exit("Safety preflight interrupted")
    except (OSError, ValueError, KeyError, TypeError, EOFError, subprocess.SubprocessError) as exc:
        sys.exit(f"Safety preflight rejected the run ({type(exc).__name__})")
