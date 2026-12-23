import copy
import importlib.util
import io
import json
import os
import pty
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import termios
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
MON = ROOT / "infra/zhost/monitoring"
sys.path.insert(0, str(MON))
from alerts import Alerts
import collect
from collect import disk_counters, interface_counters
from nginx_stats import aggregate
from prometheus_text import render
from report_export import read_samples, sample_rows

loader = importlib.util.spec_from_file_location("controller", ROOT / "loadtest/safety-controller.py")
controller = importlib.util.module_from_spec(loader)
with patch.dict(os.environ, {"P7_VPS_SSH_TARGET": "fixture@vps.example.invalid",
                             "P5_NODE_EXPORTER_INSTANCE": "node-exporter.example.invalid:9100"}):
    loader.loader.exec_module(controller)
THRESHOLDS = json.loads((MON / "thresholds.json").read_text())
PROBES = controller.SHOP_PROBES


class ProductionApprovalTests(unittest.TestCase):
    def test_public_product_cases_require_exact_own_five_get_origin_approval(self):
        args = SimpleNamespace(ssh=controller.WINDOWS_SSH, ssh_port=8686, stage="demo-safe",
                               rps=1, duration=5, vus=1)
        approval = dict(origin=controller.VPS_FORWARD, measurement_scope="VPS_ORIGIN_PERFORMANCE",
                        telemetry_host=args.ssh, telemetry_port=8686, stages=["demo-safe"],
                        max_requests=5, max_duration_s=5, monitoring_layout="windows")
        self.assertEqual(len(controller.PRODUCTION_CASES), 4)
        for route in controller.PRODUCTION_CASES:
            self.assertEqual(controller.validate_production(dict(approval, read_path=route), args), 5)
            with self.assertRaises(ValueError):
                controller.validate_production(dict(approval, read_path=route, max_requests=15), args)
            with self.assertRaises(ValueError):
                controller.validate_production(dict(approval, read_path=route + "&limit=48"), args)
            with self.assertRaises(ValueError):
                controller.validate_production(dict(approval, read_path=route),
                                               SimpleNamespace(**{**vars(args), "rps": 2, "vus": 2}))

    def test_scope_and_stage_caps(self):
        args = SimpleNamespace(ssh=controller.WINDOWS_SSH, ssh_port=8686, stage="smoke", rps=1, duration=30, vus=1)
        approval = {"origin": controller.VPS_FORWARD, "measurement_scope": "VPS_ORIGIN_PERFORMANCE",
                    "telemetry_host": args.ssh, "telemetry_port": args.ssh_port,
                    "stages": ["smoke"], "max_requests": 30, "monitoring_layout": "windows"}
        self.assertEqual(controller.validate_production(approval, args), 30)
        for setting in ("WINDOWS_SSH", "WINDOWS_INSTANCE"):
            with self.subTest(setting=setting), patch.object(controller, setting, ""), self.assertRaises(ValueError):
                controller.validate_production(approval, args)
        with self.assertRaises(ValueError):
            controller.validate_production({**approval, "origin": "http://127.0.0.1:8188"}, args)
        with self.assertRaises(ValueError):
            controller.validate_production({**approval, "max_requests": 29}, args)
        with self.assertRaises(ValueError):
            controller.validate_production({**approval, "monitoring_layout": "legacy-vps"}, args)

    def test_supplement_schedules_are_exact_and_origin_only(self):
        product = next(iter(controller.PRODUCTION_CASES))
        for stage, path, vus, seconds in (
            ("product-two", product, 2, 10), ("capacity-five", controller.CATALOG_READ, 5, 45)
        ):
            with self.subTest(stage=stage):
                args = SimpleNamespace(ssh=controller.WINDOWS_SSH, ssh_port=8686, stage=stage,
                                       rps=vus, vus=vus, duration=seconds)
                approval = dict(origin=controller.VPS_FORWARD, measurement_scope="VPS_ORIGIN_PERFORMANCE",
                                telemetry_host=args.ssh, telemetry_port=8686, stages=[stage],
                                max_requests=vus * seconds, max_duration_s=seconds, monitoring_layout="windows",
                                read_path=path)
                self.assertEqual(controller.validate_production(approval, args), vus * seconds)
                with self.assertRaises(ValueError):
                    controller.validate_production(dict(approval, max_requests=vus * seconds + 1), args)
                with self.assertRaises(ValueError):
                    controller.validate_production(dict(approval, read_path="/api/private"), args)
                with self.assertRaises(ValueError):
                    controller.validate_production(
                        dict(approval, measurement_scope="PRODUCTION_E2E_PERFORMANCE",
                             origin=controller.PROD_TARGETS["PRODUCTION_E2E_PERFORMANCE"]), args)

    def test_windows_health_checks_allow_only_a_fresh_exporter_scrape(self):
        replies = {
            "/api/health": {"database": "ok"},
            "/api/v1/query": {
                "status": "success", "data": {"resultType": "vector", "result": [{"value": [123, "1"]}]}
            },
        }

        def open_fixture(url, timeout):
            self.assertEqual(timeout, 1)
            path = controller.urllib.parse.urlsplit(url).path
            response = io.BytesIO(json.dumps(replies.get(path, {})).encode())
            response.status = 200
            return response

        with patch.object(controller.urllib.request, "build_opener", return_value=SimpleNamespace(open=open_fixture)):
            self.assertTrue(all(controller.windows_monitoring_health().values()))
            replies["/api/v1/query"]["data"]["result"] = []
            result = controller.windows_monitoring_health()
            self.assertFalse(result["node_exporter"])
            self.assertTrue(all(result[name] for name in ("grafana", "prometheus", "kuma")))
        self.assertIn('job="linux-vps",instance="node-exporter.example.invalid:9100"', controller.NODE_QUERY)
        self.assertIn("timestamp(up", controller.NODE_QUERY)

    def test_ledger_requires_recovery_and_prevents_replay(self):
        approval = {"stages": ["smoke", "baseline"], "max_requests": 150}
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            reserve = controller.reserve_production_stage
            with self.assertRaises(ValueError):
                reserve(approval, "baseline", "next", 120, out)
            reserve(approval, "smoke", "first", 30, out)
            with self.assertRaises(ValueError):
                reserve(approval, "smoke", "duplicate", 30, out)
            (out / "first").mkdir()
            receipt = out / "first" / "manifest.json"
            receipt.write_text(json.dumps({"state":"COMPLETE", "recovery_state":"NOT_VERIFIED"}))
            with self.assertRaises(ValueError):
                reserve(approval, "baseline", "next", 120, out)
            receipt.write_text(json.dumps({"state":"COMPLETE", "recovery_state":"VERIFIED"}))
            reserve(approval, "baseline", "next", 120, out)

    def test_demo_window_and_budget_are_operator_selected(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "demo.json"
            args = SimpleNamespace(
                prepare_production=path, measurement_scope="VPS_ORIGIN_PERFORMANCE",
                window_start="2030-01-01T10:00:00+07:00", window_end="2030-01-01T10:05:00+07:00",
                release="a"*40, release_commit=None, plan="demo-safe", docker_root="/var/lib/docker",
                ssh=controller.WINDOWS_SSH, ssh_port=8686, stage="demo-safe", vus=1, rps=1, duration=15,
            )
            with patch.object(controller.time, "time", return_value=0), patch("builtins.print"):
                controller.prepare_production(args)
                with self.assertRaises(FileExistsError):
                    controller.prepare_production(args)
            approval = json.loads(path.read_text())
            self.assertFalse(approval["approved"])
            self.assertEqual(approval["monitoring_layout"], "windows")
            self.assertEqual(approval["window_start"], args.window_start)
            self.assertEqual(approval["window_end"], args.window_end)
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            args.approval, args.run_id, args.profile = str(path), "draft-fixture", "prod-read"
            with patch.object(controller.subprocess, "Popen") as launch:
                with self.assertRaisesRegex(ValueError, "must explicitly approve"):
                    controller.run(args)
                launch.assert_not_called()
            self.assertEqual(controller.validate_production(approval, args), 15)
            args.vus = 2
            with self.assertRaises(ValueError):
                controller.validate_production(approval, args)

    def test_production_requires_interactive_run_id_confirmation(self):
        args = SimpleNamespace(run_id="demo-test", stage="demo-safe", vus=1, rps=1, duration=15)
        approval = {"measurement_scope":"VPS_ORIGIN_PERFORMANCE", "origin":controller.VPS_FORWARD,
                    "window_start":"start", "window_end":"end"}
        with patch("builtins.print"), patch.object(controller.sys.stdin,"isatty",return_value=False):
            with self.assertRaises(ValueError):
                controller.confirm_production(approval,args,15)
        with patch("builtins.print"), patch.object(controller.sys.stdin,"isatty",return_value=True):
            with patch("builtins.input",return_value="incorrect"):
                with self.assertRaises(ValueError):
                    controller.confirm_production(approval,args,15)
            with patch("builtins.input",return_value="demo-test"):
                controller.confirm_production(approval,args,15)

    def test_stage_choice_is_interactive_and_bound_to_the_displayed_run(self):
        args = SimpleNamespace(run_id="campaign-baseline", stage="baseline", vus=2, rps=2,
                               duration=45, confirm_stage_choice=True)
        approval = {"measurement_scope": "VPS_ORIGIN_PERFORMANCE", "origin": controller.VPS_FORWARD,
                    "window_start": "start", "window_end": "end", "release": "example"}
        with patch("builtins.print"), patch.object(controller.sys.stdin, "isatty", return_value=False):
            with patch("builtins.input", return_value="Có") as prompt:
                with self.assertRaises(ValueError):
                    controller.confirm_production(approval, args, 90)
                prompt.assert_not_called()
        with patch("builtins.print"), patch.object(controller.sys.stdin, "isatty", return_value=True):
            for response in ("", "Không", "campaign-smoke", "yes"):
                with self.subTest(response=response), patch("builtins.input", return_value=response):
                    with self.assertRaises(ValueError):
                        controller.confirm_production(approval, args, 90)
            with patch("builtins.input", side_effect=EOFError):
                with self.assertRaises(ValueError):
                    controller.confirm_production(approval, args, 90)
            with patch("builtins.input", return_value=" Có ") as prompt:
                controller.confirm_production(approval, args, 90)
                self.assertIn("BASELINE", prompt.call_args.args[0])
                self.assertIn("campaign-baseline", prompt.call_args.args[0])


def sample(ts=None):
    return {
        "timestamp": time.time() if ts is None else ts,
        "host_cpu_window_seconds": 5,
        "host_cpu_pct": 21, "host_ram_used_mib": 900, "load": [0.1, 0.2, 0.3], "swap_used_mib": 100,
        "cpu_psi": {"some": 2}, "memory_psi": {"full": 0}, "mem_available_mib": 800,
        "disk_free_mib": {"root": 6000, "docker": 6000}, "oom_kill": 0, "guard_latched": False,
        "slice": {"memory_pct": 50, "memory_bytes": 281, "cpu": {"usage_usec": 9000, "nr_throttled": 0, "nr_periods": 12}},
        "health": {probe: True for probe in PROBES}, "disk_io": {}, "network": {},
        "containers": {"backend": {"restart_count": 0, "health": "healthy", "id": "fixture-backend",
                                   "memory_bytes": 123, "cpu": {"usage_usec": 500, "nr_throttled": 0, "nr_periods": 1}}},
    }


class ReportExportTests(unittest.TestCase):
    def test_controller_samples_phases_and_counter_resets(self):
        first, second, third = sample(100), sample(105), sample(110)
        second["containers"]["backend"]["cpu"].update(usage_usec=500_500, nr_periods=11, nr_throttled=2)
        third["containers"]["backend"]["id"] = "replacement"
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "telemetry.ndjson"
            records = [{"type": "start"}, *({"type": "sample", "sample": s} for s in (first, second, third))]
            path.write_text("\n".join(json.dumps(record) for record in records))
            rows = list(sample_rows(read_samples(path), {
                "workload_started_at": "1970-01-01T00:01:43+00:00",
                "workload_finished_at": "1970-01-01T00:01:48+00:00",
            }))
            backend = [row for row in rows if row["service"] == "backend"]
            self.assertEqual([row["phase"] for row in backend], ["before", "workload", "cooldown"])
            self.assertEqual([row["cpu_pct"] for row in backend], [None, 10.0, None])
            self.assertEqual(backend[1]["throttled_period_pct"], 20.0)


class AlertsTests(unittest.TestCase):
    def test_rejects_unverified_cpu_windows_and_still_warns_for_real_load(self):
        alerts = Alerts(THRESHOLDS, PROBES)
        for window in (None, 0.25, 4.99, 10, float("nan")):
            with self.subTest(window=window), self.assertRaisesRegex(ValueError, "telemetry_cpu_window"):
                alerts.evaluate({**sample(100), "host_cpu_window_seconds": window}, 100)
        warnings, stops = alerts.evaluate({**sample(100), "host_cpu_pct": 100}, 100)
        self.assertIn("cpu_saturation", warnings)
        self.assertEqual(stops, [])

    def test_resource_and_data_gates(self):
        now = 1000
        readings = [
            ({"mem_available_mib": 399}, "host_memory"),
            ({"disk_free_mib": {"root": 6000, "docker": 1535}}, "disk_free"),
            ({"slice": {"memory_pct": 91}}, "slice_memory"),
            ({"guard_latched": True}, "guard_latched"),
            ({"mem_available_mib": 700, "memory_psi": {"full": 10}}, "memory_psi"),
        ]
        for fields, reason in readings:
            with self.subTest(reason=reason):
                _, stops = Alerts(THRESHOLDS, PROBES).evaluate({**sample(now), **fields}, now)
                self.assertIn(reason, stops)
        for stamp in (now - 10, now + 3, float("nan")):
            with self.assertRaises(ValueError):
                Alerts(THRESHOLDS, PROBES).evaluate(sample(stamp), now)

    def test_warning_levels(self):
        reading = sample(100)
        reading.update(mem_available_mib=455, host_cpu_pct=80, disk_free_mib={"root": 4000, "docker": 6000})
        reading["slice"]["memory_pct"] = 82
        warns, stops = Alerts(THRESHOLDS, PROBES).evaluate(reading, 100)
        self.assertEqual(set(warns), {"host_memory", "cpu_saturation", "slice_memory", "disk_free"})
        self.assertFalse(stops)

    def test_cpu_sustained_threshold(self):
        alerts = Alerts(THRESHOLDS, PROBES)
        for now in range(100, 131, 5):
            _, stops = alerts.evaluate({**sample(now), "host_cpu_pct": 91}, now)
            self.assertEqual(stops, ["cpu_saturation"] if now == 130 else [])

    def test_production_monitor_stops_child_on_oom_or_first_overload_warning(self):
        cases = (
            ({"oom_kill": 1}, "oom_kill"),
            ({"host_cpu_pct": 80}, "cpu_saturation"),
            ({"mem_available_mib": 480}, "host_memory"),
        )
        for fields, expected in cases:
            with self.subTest(reason=expected), patch.object(controller.time, "time", return_value=105), (
                patch.object(controller, "stop")
            ) as stop_child:
                alerts = Alerts(THRESHOLDS, PROBES)
                alerts.evaluate(sample(100), 100)
                child = SimpleNamespace(poll=lambda: None)
                telemetry = SimpleNamespace(read=lambda timeout: {**sample(105), **fields})
                output = io.StringIO()
                reason = controller.monitor(child, telemetry, alerts, output, THRESHOLDS,
                                            time.monotonic() + 1, stop_on_warning=True)
                self.assertEqual(reason, expected)
                stop_child.assert_called_once_with(child, THRESHOLDS)
                self.assertEqual(json.loads(output.getvalue().splitlines()[-1])["type"], "abort")

    def test_health_restart_and_oom(self):
        alerts = Alerts(THRESHOLDS, PROBES)
        first = sample(100)
        first["health"]["database"] = False
        self.assertFalse(alerts.evaluate(first, 100)[1])
        second = copy.deepcopy(first)
        second.update(timestamp=105, oom_kill=1)
        second["containers"]["backend"]["restart_count"] = 1
        self.assertEqual(alerts.evaluate(second, 105)[1], ["health", "oom_kill", "container_restart:backend"])


class BaselineApprovalTests(unittest.TestCase):
    def test_smoke_must_match_release_dataset_and_recovery(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "smoke.json"
            approval = {"origin": "https://fixture.example.invalid", "commit": "a" * 40,
                        "measurement_scope": "internal", "telemetry_host": "fixture", "telemetry_port": 22,
                        "release": "fixture-release", "dataset_id": "test-dataset", "smoke_manifest": str(path)}
            smoke = {**approval, "task": "TASK-708", "run_id": "smoke-fixture",
                     "state": "COMPLETE", "recovery_state": "VERIFIED"}
            path.write_text(json.dumps(smoke))
            self.assertEqual(controller.baseline_smoke_evidence(approval), "smoke-fixture")
            for key, bad in {"dataset_id": "other-dataset", "recovery_state": "NOT_VERIFIED",
                             "state": "ABORTED", "commit": "b" * 40, "measurement_scope": "cloudflare_e2e",
                             "telemetry_host": "other-host", "telemetry_port": 2222}.items():
                path.write_text(json.dumps({**smoke, key: bad}))
                with self.subTest(key=key), self.assertRaises(ValueError):
                    controller.baseline_smoke_evidence(approval)

    def test_scope_rejects_public_shop_and_mismatched_telemetry(self):
        approval = {"origin": "https://fixture.example.invalid", "measurement_scope": "internal",
                    "telemetry_host": "fixture", "telemetry_port": 22}
        controller.validate_scope(approval, "fixture", 22)
        for key, bad in {"origin": "https://SneakerStore.duonghieuduc.id.vn.:443",
                         "measurement_scope": "unknown", "telemetry_host": "different",
                         "telemetry_port": 2222}.items():
            with self.subTest(key=key), self.assertRaises(ValueError):
                controller.validate_scope({**approval, key: bad}, "fixture", 22)


class CollectorTests(unittest.TestCase):
    def test_cpu_snapshot_uses_only_aggregate_non_guest_ticks(self):
        proc = io.StringIO("cpu 10 20 30 40 5 6 7 8 900 100\ncpu0 ignored\n")
        with (patch.object(collect.Path, "open", return_value=proc),
              patch.object(collect.time, "monotonic_ns", return_value=5_000_000_000),
              patch.object(collect.time, "time", return_value=105)):
            snapshot = collect.cpu_snapshot()
        self.assertEqual(snapshot, collect.CpuSnapshot(5_000_000_000, 105, 126, 40))

    def test_cpu_window_waits_full_interval_and_keeps_all_non_idle_ticks(self):
        baseline = collect.CpuSnapshot(1_000_000_000, 100, 1000, 700)
        later = collect.CpuSnapshot(6_000_000_000, 105, 1500, 1125)
        with (patch.object(collect.time, "monotonic_ns", side_effect=[1_000_000_000, 1_250_000_000, 6_000_000_000]),
              patch.object(collect.time, "sleep") as sleep,
              patch.object(collect, "cpu_snapshot", return_value=later)):
            current, data = collect.cpu_window(baseline, 5)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [5, 4.75])
        self.assertEqual(current, later)
        self.assertEqual(data["host_cpu_window_seconds"], 5)
        self.assertEqual(data["host_cpu_delta_total_ticks"], 500)
        self.assertEqual(data["host_cpu_delta_idle_ticks"], 425)
        self.assertEqual(data["host_cpu_pct"], 15)

    def test_poll_retries_an_empty_wakeup_within_the_same_deadline(self):
        read_fd, write_fd = os.pipe()
        with os.fdopen(read_fd, "rb", buffering=0) as stream, os.fdopen(write_fd, "wb", buffering=0) as feed:
            feed.write(json.dumps(sample(100)).encode() + b"\n")
            telemetry = controller.Telemetry(stream)
            poll = telemetry.selector.select
            attempts = []

            def wake_early_once(timeout):
                attempts.append(timeout)
                return poll(timeout) if len(attempts) > 1 else []

            try:
                with patch.object(telemetry.selector, "select", side_effect=wake_early_once):
                    self.assertEqual(telemetry.read(1)["timestamp"], 100)
            finally:
                telemetry.close()
        self.assertEqual(len(attempts), 2)
        self.assertLessEqual(attempts[1], attempts[0])

    def test_pty_blank_frames_do_not_mask_malformed_frames(self):
        valid = json.dumps(sample(100)).encode()
        frames = b"\r\n\n" + valid + b"\r\n" + b"unexpected-input\r\n"
        child = subprocess.Popen([sys.executable, "-c", f"import os; os.write(1, {frames!r})"],
                                 stdout=subprocess.PIPE)
        with child:
            telemetry = controller.Telemetry(child.stdout, allow_empty_pty_frames=True)
            try:
                self.assertEqual(telemetry.read(1)["timestamp"], 100)
                with self.assertRaisesRegex(controller.TelemetryError, "telemetry_invalid_json"):
                    telemetry.read(1)
                with self.assertRaisesRegex(controller.MissingSample, "telemetry_stream_closed"):
                    telemetry.read(1)
            finally:
                telemetry.close()

    def test_pty_input_echo_can_poison_stream_and_disabled_echo_preserves_json(self):
        master, slave = pty.openpty()
        with os.fdopen(master, "rb", buffering=0) as stream:
            telemetry = controller.Telemetry(stream, allow_empty_pty_frames=True)
            try:
                attrs = termios.tcgetattr(slave)
                attrs[3] |= termios.ECHO
                termios.tcsetattr(slave, termios.TCSANOW, attrs)
                os.write(master, b"unexpected-input\n")
                with self.assertRaisesRegex(controller.TelemetryError, "telemetry_invalid_json"):
                    telemetry.read(1)
                attrs[3] &= ~(termios.ECHO | termios.ECHONL)
                termios.tcsetattr(slave, termios.TCSANOW, attrs)
                os.write(master, b"more-input\n")
                os.write(slave, json.dumps(sample(100)).encode() + b"\n")
                self.assertEqual(telemetry.read(1)["timestamp"], 100)
            finally:
                telemetry.close()
                os.close(slave)

    def test_demonstrated_early_bad_frame_aborts_with_classified_diagnostics(self):
        alerts = Alerts(THRESHOLDS, PROBES)
        alerts.evaluate(sample(100), 100)
        output = io.StringIO()
        def bad_frame(_):
            raise controller.TelemetryError("telemetry_invalid_json")
        child = SimpleNamespace(poll=lambda: None)
        with patch.object(controller.time, "time", return_value=102.52), patch.object(controller, "stop") as stop:
            self.assertEqual(controller.monitor(child, SimpleNamespace(read=bad_frame), alerts,
                             output, THRESHOLDS, time.monotonic() + 2, stop_on_warning=True),
                             "telemetry_unavailable")
        stop.assert_called_once_with(child, THRESHOLDS)
        payload = json.loads(output.getvalue())
        self.assertEqual(payload["detail"], "telemetry_invalid_json")
        self.assertEqual(payload["last_sample_age_s"], 2.52)

    def test_cooldown_rebaselines_a_gap_but_requires_two_later_samples(self):
        alerts = Alerts(THRESHOLDS, PROBES)
        alerts.evaluate(sample(100), 100)
        readings = iter((112, 117, 122))
        clock = [111]
        def read(_):
            clock[0] = next(readings)
            reading = sample(clock[0])
            reading["oom_kill"] = 1
            return reading

        output = io.StringIO()
        with patch.object(controller.time, "time", side_effect=lambda: clock[0]):
            self.assertTrue(controller.verify_cooldown(SimpleNamespace(read=read), alerts, output,
                                                       THRESHOLDS, 130, strict=True))
        events = [json.loads(line) for line in output.getvalue().splitlines()]
        self.assertEqual(len(events), 3)
        self.assertEqual(events[0]["warnings"], ["telemetry_gap"])
        self.assertEqual(events[0]["stops"], ["oom_kill"])

    def test_cooldown_disconnect_and_window_boundary_do_not_recover(self):
        alerts = Alerts(THRESHOLDS, PROBES)
        alerts.evaluate(sample(100), 100)
        output = io.StringIO()
        def disconnect(_):
            raise controller.MissingSample("telemetry_stream_closed")
        with patch.object(controller.time, "time", return_value=101):
            self.assertFalse(controller.verify_cooldown(SimpleNamespace(read=disconnect), alerts, output,
                                                        THRESHOLDS, 116, strict=True))
        self.assertEqual(json.loads(output.getvalue())["detail"], "telemetry_stream_closed")
        clock = [101]
        readings = iter((105, 106))
        def at_boundary(_):
            clock[0] = next(readings)
            return sample(clock[0])
        with patch.object(controller.time, "time", side_effect=lambda: clock[0]):
            self.assertFalse(controller.verify_cooldown(SimpleNamespace(read=at_boundary), alerts, io.StringIO(),
                                                        THRESHOLDS, 106, strict=True))

    def test_wait_for_window_rechecks_after_early_wake_and_rejects_expiry(self):
        with (patch.object(controller.time, "time", side_effect=[98, 99.9, 100]),
              patch.object(controller.time, "sleep") as sleep):
            controller.wait_for_window(100, 120)
            self.assertEqual(sleep.call_count, 2)
            self.assertLessEqual(sleep.call_args_list[0].args[0], 1)
        with (patch.object(controller.time, "time", side_effect=[99, 120]),
              patch.object(controller.time, "sleep")):
            with self.assertRaisesRegex(ValueError, "window ended while waiting"):
                controller.wait_for_window(100, 120)

    def test_workload_start_guard_rejects_clock_before_start_and_exact_cutoff(self):
        for now in (99.999, 180):
            with patch.object(controller.time, "time", return_value=now), self.assertRaises(ValueError):
                controller.require_run_time(100, 200, 15)
        with patch.object(controller.time, "time", return_value=179.999):
            controller.require_run_time(100, 200, 15)

    def test_sudo_command_uses_fixed_installed_collector_and_no_load_forward_for_preflight(self):
        args = SimpleNamespace(ssh=controller.WINDOWS_SSH, ssh_port=8686, identity=None, sudo_telemetry=True)
        cmd = controller.collector_command(args, THRESHOLDS, "/var/lib/docker", production_release="a" * 40)
        self.assertIn("-tt", cmd)
        self.assertNotIn("-L", cmd)
        self.assertIn("ClearAllForwardings=yes", cmd)
        self.assertIn("/api/health", cmd[-1])
        self.assertIn("sha256sum --check --status", cmd[-1])
        self.assertIn(controller.hashlib.sha256((MON / "collect.py").read_bytes()).hexdigest(), cmd[-1])
        self.assertIn("sudo -p 'P7_SUDO_PASSWORD:' /bin/sh -c", cmd[-1])
        self.assertIn("exec /usr/bin/python3 -B -u /opt/sneakerstore-monitoring/collect.py", cmd[-1])
        self.assertIn("stty -echo -echonl", cmd[-1])
        self.assertIn("</dev/null", cmd[-1])
        with self.assertRaisesRegex(ValueError, "restricted"):
            controller.collector_command(SimpleNamespace(**{**vars(args), "ssh": "some-other-host"}),
                                         THRESHOLDS, "/var/lib/docker")

    def test_sudo_preflight_combines_pty_json_and_windows_health(self):
        preflight = SimpleNamespace(ssh=controller.WINDOWS_SSH, ssh_port=8686, identity=None,
                                   sudo_telemetry=True, docker_root="/var/lib/docker", release="a" * 40)
        first = sample(time.time() - 0.2)
        second = sample(time.time() - 0.1)
        fake_frames = (b"untrusted startup output\r\n" + controller.SUDO_PROMPT + b"\r\n"
                       + controller.SUDO_READY + b"\r\n"
                       + b"\r\n".join(json.dumps(row).encode() for row in (first, second)) + b"\r\n")
        actual_popen = subprocess.Popen
        output, terminal = io.StringIO(), io.StringIO()

        def fixture_popen(command, **kwargs):
            self.assertIn("-tt", command)
            self.assertIsNone(kwargs["stdin"])
            self.assertFalse(kwargs["start_new_session"])
            return actual_popen([sys.executable, "-c", f"import os; os.write(1, {fake_frames!r})"],
                                stdout=subprocess.PIPE)

        with (patch.object(controller.subprocess, "Popen", side_effect=fixture_popen),
              patch.object(controller.sys.stdin, "isatty", return_value=True),
              patch.object(controller.sys, "stdout", output), patch.object(controller.sys, "stderr", terminal),
              patch.object(controller, "windows_monitoring_health",
                           return_value=dict.fromkeys(controller.LAB_PROBES, True)) as windows):
            self.assertEqual(controller.check_telemetry(preflight), 0)
        self.assertEqual(windows.call_count, 2)
        samples = [json.loads(record) for record in output.getvalue().splitlines()]
        self.assertEqual(samples[-1]["type"], "telemetry_check_pass")
        self.assertTrue(all(samples[0]["sample"]["health"][probe] for probe in controller.LAB_PROBES))
        self.assertIn("input is hidden", terminal.getvalue())
        self.assertNotIn("untrusted startup", output.getvalue() + terminal.getvalue())

    def test_windows_kuma_checks_dashboard_without_following_root_redirect(self):
        self.assertEqual(controller.WINDOWS_ENDPOINTS["kuma"], "http://127.0.0.1:13001/dashboard")

    def test_sudo_disconnect_cannot_promote_unconfirmed_samples(self):
        fake_json = json.dumps(sample()).encode() + b"\n"
        child = subprocess.Popen([sys.executable, "-c", f"import os; os.write(1, {fake_json!r})"],
                                 stdout=subprocess.PIPE)
        with child:
            telemetry = controller.Telemetry(child.stdout)
            try:
                with self.assertRaises(controller.MissingSample):
                    telemetry.await_sudo(2, io.StringIO())
            finally:
                telemetry.close()

    def test_counters_and_nginx_parser(self):
        self.assertEqual(interface_counters("head\nhead\neth0: 10 0 0 0 0 0 0 0 20\n")["eth0"]["tx_bytes"], 20)
        self.assertEqual(disk_counters("8 0 sda 0 0 3 0 0 0 5 0 0 11 0\n")["sda"]["write_bytes"], 2560)
        parsed = aggregate([
            '{"s":200,"rt":0.01,"urt":"0.003","uc":"MISS","ip":"sensitive-fixture"}',
            '{"s":429,"rt":0.03,"urt":"-","uc":""}',
            '{"s":503,"rt":0.02,"urt":"0.005, 0.009","uc":"STALE"}',
            '{"s":200,"rt":0.01,"urt":"-","uc":"HIT"}',
            'nginx stderr',
        ])
        self.assertEqual((parsed["http_429"], parsed["http_5xx"], parsed["cache_hit_ratio"]), (1, 1, 1 / 3))
        self.assertEqual(parsed["upstream"]["count"], 3)
        rendered = render(sample(), parsed)
        self.assertIn('sneakerstore_probe_up{probe="database"} 1', rendered)
        self.assertIn('sneakerstore_nginx_window_http_429 1', rendered)
        self.assertNotIn("sensitive-fixture", rendered)

    def test_telemetry_stream_and_subprocess_stop(self):
        for data, expected in (({"guard_latched": True}, "guard_latched"),
                               ({"timestamp": time.time() - 30}, "telemetry_unavailable"),
                               (None, "telemetry_unavailable")):
            with self.subTest(expected=expected):
                payload = "" if data is None else json.dumps({**sample(), **data})
                feeder = subprocess.Popen([sys.executable, "-c", "import sys; print(sys.argv[1]) if sys.argv[1] else None", payload],
                                          stdout=subprocess.PIPE, start_new_session=True)
                child = subprocess.Popen([sys.executable, "-c", "import time; print('ready', flush=True); time.sleep(30)"],
                                         start_new_session=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
                self.assertEqual(child.stdout.readline(), b"ready\n")
                telemetry = controller.Telemetry(feeder.stdout)
                alerts = Alerts(THRESHOLDS, PROBES)
                alerts.evaluate(sample(time.time() - 2), time.time())
                try:
                    result = controller.monitor(child, telemetry, alerts, io.StringIO(), THRESHOLDS, time.monotonic() + 5)
                    self.assertEqual(result, expected)
                    self.assertEqual(child.poll(), -signal.SIGINT)
                finally:
                    telemetry.close()
                    child.stdout.close()
                    feeder.stdout.close()
                    feeder.wait(timeout=5)
                    controller.stop(child, THRESHOLDS)


    def test_target_health_aborts_even_when_origin_healthy(self):
        class HealthyOrigin:
            def read(self, _timeout):
                time.sleep(0.01)
                return sample()

        def target_failed():
            raise OSError("target fixture offline")

        with subprocess.Popen([sys.executable, "-c", "import time; print('ready', flush=True); time.sleep(30)"],
                              start_new_session=True, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL) as child:
            child.stdout.readline()
            alerts = Alerts(THRESHOLDS, PROBES)
            alerts.evaluate(sample(time.time() - 1), time.time())
            try:
                output = io.StringIO()
                result = controller.monitor(child, HealthyOrigin(), alerts, output, THRESHOLDS,
                                            time.monotonic() + 3, readiness=target_failed)
                self.assertEqual(result, "target_health")
                self.assertEqual(output.getvalue().count("target_health_failure"), 2)
                self.assertEqual(child.poll(), -signal.SIGINT)
            finally:
                controller.stop(child, THRESHOLDS)


if __name__ == "__main__":
    unittest.main(verbosity=2)
