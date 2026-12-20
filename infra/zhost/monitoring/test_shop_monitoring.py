import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from grafana_rules import build_group
from prometheus_text import ShopText, atomic_publish
from publish_shop import REQUIRED, collect_shop


class ShopPublicationTests(unittest.TestCase):
    def test_invalid_or_missing_measurements_do_not_replace_the_last_sample(self):
        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "sneakerstore.prom"
            valid = ShopText()
            valid.add("sample_unixtime", 123)
            valid.add("group_memory_limit_bytes", None, service="backend")
            atomic_publish(destination, valid.render())
            baseline = destination.read_text()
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

    def test_grafana_rules_are_paused_until_a_receiver_is_selected(self):
        config = ("sneakerstore-observability", "prom", 1, "linux-server", "instance")
        group = build_group(*config)
        self.assertEqual(len(group["rules"]), 11)
        self.assertTrue(all(r["isPaused"] and "notification_settings" not in r for r in group["rules"]))
        active = build_group(*config, receiver="SneakerStore Telegram")
        self.assertTrue(all(not r["isPaused"] and r["notification_settings"]["receiver"] == "SneakerStore Telegram"
                            for r in active["rules"]))
        self.assertNotIn("policies", json.dumps(active))


if __name__ == "__main__":
    unittest.main()
