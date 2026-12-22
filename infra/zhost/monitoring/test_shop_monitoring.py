import json
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch

from grafana_rules import WINDOWS_INSTANCE, WINDOWS_JOB, build_group
from nginx_grafana import NginxQueries
from prometheus_text import ShopText, atomic_publish
from publish_shop import REQUIRED, collect_shop
from windows_import import check_conflicts, check_queries, package
from verify_collectors import FILES, STAMPS, TEXTFILE, verify_sample


class ShopPublicationTests(unittest.TestCase):
    def test_invalid_or_missing_measurements_do_not_replace_the_last_sample(self):
        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "sneakerstore.prom"
            valid = ShopText()
            valid.add("sample_unixtime", 123)
            valid.add("group_memory_limit_bytes", None, service="backend")
            atomic_publish(destination, valid.render())
            baseline = destination.read_text()
            self.assertEqual(destination.stat().st_mode & 0o777, 0o644)
            self.assertNotIn("group_memory_limit_bytes", baseline)

            invalid = ShopText()
            invalid.add("sample_unixtime", 456)
            with self.assertRaises(ValueError):
                invalid.add("group_memory_bytes", float("nan"), service="backend")
            with self.assertRaises(ValueError):
                invalid.add("group_memory_bytes", 512, service="bad\nlabel")
            with patch.object(Path, "replace", side_effect=OSError):
                with self.assertRaises(OSError):
                    atomic_publish(destination, invalid.render())
            self.assertEqual(destination.read_text(), baseline)
            self.assertEqual(list(destination.parent.iterdir()), [destination])

    def test_missing_services_are_down_and_have_no_resource_samples(self):
        with tempfile.TemporaryDirectory() as directory:
            absent = Path(directory) / "absent"
            with (patch("publish_shop.SLICE", absent), patch("publish_shop.LATCH", absent),
                  patch("publish_shop.probe", side_effect=lambda item: (item[0], False)),
                  patch("publish_shop.inventory", return_value={})):
                result = collect_shop(directory)
            result.add("sample_unixtime", 123)
            payload = result.render()
            self.assertIn("sneakerstore_shop_up 0", payload)
            for service in REQUIRED:
                self.assertIn(f'sneakerstore_container_state{{service="{service}",state="missing"}} 1', payload)
            self.assertNotIn("sneakerstore_group_cpu_seconds_total", payload)
            self.assertNotIn("sneakerstore_container_restart_count", payload)

    def test_runtime_sample_requires_both_fresh_files_and_clean_scrape(self):
        metrics = {"node_textfile_scrape_error": "0", "sneakerstore_shop_up": "1",
                   "sneakerstore_nginx_parse_errors_total": "0", "sneakerstore_nginx_gaps_total": "0"}
        for kind, key in STAMPS.items():
            metrics[key] = "100.5"
            metrics[f'node_textfile_mtime_seconds{{file="{TEXTFILE}/{FILES[kind]}"}}'] = "100"
        stamps, counts = verify_sample(metrics, 120)
        self.assertEqual(stamps, {"shop": 100.5, "nginx": 100.5})
        self.assertEqual(counts, {"parse_errors": 0, "gaps": 0})
        with self.assertRaisesRegex(ValueError, "Stale or mismatched"):
            verify_sample(metrics, 192)
        with self.assertRaisesRegex(ValueError, "scrape error"):
            verify_sample({**metrics, "node_textfile_scrape_error": "1"}, 120)

    def test_windows_import_checks_for_conflicts_and_accepts_idle_nginx(self):
        dashboard, groups = package("prom-fixture")
        instance = next(variable for variable in dashboard["templating"]["list"] if variable["name"] == "instance")
        self.assertEqual(instance["current"]["value"], WINDOWS_INSTANCE)
        rules = [rule for group in groups for rule in group["rules"]]
        self.assertEqual(len(check_conflicts(rules, groups)), 8)
        with self.assertRaises(ValueError):
            check_conflicts([{**rules[0], "uid": "other-uid"}], groups)
        with self.assertRaises(ValueError):
            check_conflicts([{**rules[0], "folderUID": "host"}], groups)

        class Fixture:
            healthy = True

            def call(self, path):
                expr = parse_qs(urlsplit(path).query)["query"][0]
                value = 0
                if expr.startswith(("up{", "changes(")):
                    value = 1
                elif expr.startswith("time() - sneakerstore_nginx_complete"):
                    value = 310
                elif expr.startswith("time() - sneakerstore_sample"):
                    value = 25 if self.healthy else 100
                elif '>= 30' in expr:
                    return {"status": "success", "data": {"resultType": "vector", "result": []}}
                return {"status": "success", "data": {"resultType": "vector",
                        "result": [{"value": [1, str(value)]}]}}

        fixture = Fixture()
        evidence = {}
        check_queries(fixture, "prom-fixture", dashboard, groups, evidence)
        self.assertEqual(evidence["ss-windows-nginx-5xx"]["state"], "LOW_TRAFFIC_OR_NO_OBSERVATIONS")
        fixture.healthy = False
        with self.assertRaisesRegex(ValueError, "shop_age"):
            check_queries(fixture, "prom-fixture", dashboard, groups, {})

    def test_grafana_rules_are_paused_until_a_receiver_is_selected(self):
        config = ("sneakerstore-observability", "prom", 1, WINDOWS_JOB, WINDOWS_INSTANCE)
        group = build_group(*config)
        self.assertEqual(len(group["rules"]), 5)
        nginx = NginxQueries(WINDOWS_JOB, WINDOWS_INSTANCE).group(*config, receiver=None)
        self.assertEqual(len(nginx["rules"]), 3)
        rules = group["rules"] + nginx["rules"]
        self.assertEqual(len({rule["uid"] for rule in rules}), 8)
        self.assertTrue(all(rule["uid"].startswith("ss-windows-") and rule["isPaused"] for rule in rules))
        self.assertTrue(all(f'job="linux-vps",instance="{WINDOWS_INSTANCE}"' in
                            rule["data"][0]["model"]["expr"] for rule in rules))
        self.assertTrue(all(r["isPaused"] and "notification_settings" not in r for r in group["rules"]))
        active = build_group(*config, receiver="SneakerStore Telegram")
        self.assertTrue(all(not r["isPaused"] and r["notification_settings"]["receiver"] == "SneakerStore Telegram"
                            for r in active["rules"]))
        self.assertNotIn("policies", json.dumps(active))


if __name__ == "__main__":
    unittest.main()
