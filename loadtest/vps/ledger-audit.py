#!/usr/bin/env python3
"""Report known campaign manifests and ledger reservations without modifying them."""

import argparse
import json
import re
from pathlib import Path

STAGES = ("smoke", "baseline", "low", "controlled")


def inspect(root, campaign):
    expected = {stage: f"{campaign}-{stage}" for stage in STAGES}
    reports = {stage: {"manifest": "MISSING", "reservations": 0} for stage in STAGES}
    for stage, run_id in expected.items():
        manifest = root / run_id / "manifest.json"
        if manifest.is_file():
            record = json.loads(manifest.read_text())
            if record.get("run_id") != run_id:
                raise ValueError("manifest identity mismatch")
            reports[stage].update(manifest=record.get("state"), cooldown=record.get("recovery_state"))
    for file in root.glob(".production-*.json"):
        for stage, entry in json.loads(file.read_text()).items():
            if stage in expected and entry.get("run_id") == expected[stage]:
                reports[stage]["reservations"] += 1
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.home() / ".local/state/sneakerstore/p7-runs")
    parser.add_argument("--campaign", default="p7-20261223-0900")
    args = parser.parse_args()
    if not re.fullmatch(r"p7-[0-9]{8}-[0-9]{4}", args.campaign) or not args.root.is_dir():
        parser.error("an existing private ledger directory and p7-YYYYMMDD-HHMM ID are required")
    print(json.dumps(inspect(args.root, args.campaign), indent=2))


if __name__ == "__main__":
    main()
