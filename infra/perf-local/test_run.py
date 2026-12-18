"""Check local fail-closed behavior without issuing HTTP requests or changing Docker."""

import argparse
import json
from pathlib import Path
import socket
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import run


class LocalSafetyTests(unittest.TestCase):
    def args(self, output):
        return argparse.Namespace(output=output, origin=run.ORIGIN,
                                  scope="LOCAL_RESOURCE_CONSTRAINED_BENCHMARK",
                                  profile="load", vus=5, rps=8, duration=10, cache="warm-steady", k6="k6")

    def test_target_scope_and_budget(self):
        for name, value in (("origin", "https://shop.invalid"), ("scope", "production"),
                            ("output", Path("bad")), ("vus", 51), ("rps", 41), ("duration", 3601)):
            with self.subTest(field=name):
                args = self.args(Path("fixture-run"))
                setattr(args, name, value)
                with self.assertRaises(ValueError):
                    run.validate_run(args)

    def test_container_faults(self):
        state = {"Running": True, "OOMKilled": False, "Health": {"Status": "healthy"}}
        original = {"backend": {"Id": "expected", "RestartCount": 0, "State": state}}
        for update in ({"Id": "replacement"}, {"RestartCount": 1},
                       {"State": {**state, "OOMKilled": True}}, {"State": {**state, "Running": False}},
                       {"State": {**state, "Health": {"Status": "unhealthy"}}}):
            with self.subTest(update=update), self.assertRaisesRegex(ValueError, "backend"):
                run.verify_state({"backend": {**original["backend"], **update}}, original)

    def test_health_telemetry_and_resource_faults_stop_child_and_record_reason(self):
        reading = {"stats": [{"MemPerc": "10%"}]}
        high_memory = {"stats": [{"MemPerc": "96%"}]}
        exceptions = [OSError("fixture health disconnected"), socket.timeout("fixture timeout"),
                      subprocess.TimeoutExpired("docker stats", 8)]
        cases = [([fault], str(fault), range(8)) for fault in exceptions]
        cases.extend([
            ([reading], "stale telemetry", [100, 101, 102, 114, 115, 116]),
            ([high_memory, high_memory], "two samples at or above 95% container memory", range(12)),
        ])
        images = {"backend": {"Image": "fixture", "HostConfig": {"NanoCpus": 300_000_000, "Memory": 224}}}
        with tempfile.TemporaryDirectory() as scratch, patch.object(run, "ROOT", Path(scratch).resolve()):
            artifacts = run.ROOT / "artifacts/performance/local"
            for name in ("docker-compose.perf-local.yml", "infra/nginx/nginx.conf", "loadtest/load-test.js"):
                path = Path(scratch) / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.touch()
            for i, (readings, reason, timing) in enumerate(cases):
                with self.subTest(reason=reason), patch.multiple(run, registered=unittest.mock.DEFAULT,
                     observe=unittest.mock.DEFAULT, docker=unittest.mock.DEFAULT,
                     read_cgroups=unittest.mock.DEFAULT) as mock:
                    mock["registered"].return_value = images
                    mock["observe"].side_effect = [reading, reading, *readings, reading]
                    mock["docker"].return_value = "fixture"
                    mock["read_cgroups"].return_value = {"backend": {"memory.events": "UNAVAILABLE"}}
                    out = artifacts / f"fixture-stop-{i}"
                    with (patch.object(run.subprocess, "check_output", return_value="fixture"),
                          patch.object(run.time, "monotonic", side_effect=timing),
                          patch.object(run.time, "sleep"), patch.object(run.subprocess, "Popen") as popen,
                          patch.object(run.controller, "stop") as stop):
                        popen.return_value.poll.return_value = None
                        popen.return_value.wait.return_value = 130
                        self.assertEqual(run.execute(self.args(out)), 1)
                        stop.assert_called_once()
                    manifest = json.loads((out / "manifest.json").read_text())
                    self.assertEqual(manifest["status"], "ABORTED")
                    self.assertEqual(manifest["stop_reason"], reason)


if __name__ == "__main__":
    unittest.main()
