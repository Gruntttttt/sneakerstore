"""Regression checks for the campaign and ledger wrappers, with no SSH or k6."""
import io
import json
from pathlib import Path
import tempfile
import unittest
from datetime import datetime
from unittest.mock import patch

import campaign
import supplement


class CampaignTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.campaign = "p7-20261224-0900"
        self.expected = campaign.approval_for(
            "vps-fixture", "a" * 40, "2026-12-24T09:00:00+07:00", "2026-12-24T09:15:00+07:00"
        )
        self.opens = datetime.fromisoformat(self.expected["window_start"]).timestamp()
        self.closes = datetime.fromisoformat(self.expected["window_end"]).timestamp()
        self.approval = self.base / "approved.json"
        self.approval.write_text(json.dumps(dict(self.expected, approved=True)))
        self.checkpoint = self.base / "preflight.json"
        self.checkpoint.write_text(json.dumps({"release": "a" * 40, "finished_at": self.opens - 30}))
        self.runs = self.base / "p7-runs"
        self.runs.mkdir()

    def start(self, now, child_result):
        terminal = io.StringIO()
        terminal.isatty = lambda: True
        with patch.multiple(campaign, BASE=self.base, RUNS=self.runs), \
             patch.object(campaign.sys, "stdin", terminal), \
             patch.object(campaign.time, "time", return_value=now), \
             patch.object(campaign, "controller_exit", return_value=child_result) as child:
            self.child = child
            return campaign.run(self.expected, self.approval, "/unused-fixture-key", self.campaign, self.checkpoint)

    def test_expired_window_never_enters_controller(self):
        with self.assertRaisesRegex(ValueError, "expired"):
            self.start(self.closes, 0)
        self.child.assert_not_called()

    def test_rejection_stops_and_attempt_marker_prevents_replay(self):
        self.assertEqual(self.start(self.opens + 1, 1), 1)
        self.child.assert_called_once()
        first = self.child.call_args.args[0]
        self.assertIn(self.campaign + "-smoke", first)
        self.assertIn("--confirm-stage-choice", first)
        self.assertEqual(first[first.index("--run-id") + 1], self.campaign + "-smoke")
        with self.assertRaises(FileExistsError):
            self.start(self.opens + 2, 0)
        self.child.assert_not_called()

    def test_prior_stage_artifact_remains_unchanged(self):
        old = self.runs / (self.campaign + "-smoke")
        old.mkdir()
        (old / "manifest.json").write_text("fixture")
        with self.assertRaisesRegex(ValueError, "already attempted"):
            self.start(self.opens + 1, 0)
        self.child.assert_not_called()
        self.assertEqual((old / "manifest.json").read_text(), "fixture")



class SupplementTests(unittest.TestCase):
    def test_combined_budget_skips_only_verified_one_request_rate_cases(self):
        args = type("Scope", (), {
            "groups": ("products", "capacity"), "release": "9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73",
            "campaign": "p7-20261224-0900", "start": "2026-12-24T09:00:00+07:00",
            "end": "2026-12-24T09:30:00+07:00",
        })()
        with patch.object(supplement, "audit_history", return_value=({}, set())):
            scope = supplement.build_scope(args, "operator@fixture")
        self.assertIs(scope["approved"], False)
        self.assertEqual(scope["max_requests"], 325)
        self.assertEqual(len(scope["stages"]), 9)
        with patch.object(supplement, "audit_history", return_value=({}, {"product-detail"})):
            scope = supplement.build_scope(args, "operator@fixture")
        self.assertEqual(scope["max_requests"], 320)
        self.assertFalse(any(entry["run_id"].endswith("product-detail-one") for entry in scope["stages"]))
        self.assertTrue(any(entry["run_id"].endswith("product-detail-two") for entry in scope["stages"]))


if __name__ == "__main__":
    unittest.main()
