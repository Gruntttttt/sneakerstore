#!/usr/bin/env python3
"""Report known campaign manifests and ledger reservations without modifying them."""

import argparse
import json
import re
from pathlib import Path

STAGES = ("smoke", "baseline", "low", "controlled")


def inspect(root, campaign, labels=STAGES, *, product_suite=False):
    expected = {label: f"{campaign}-{label}" for label in labels}
    run_labels = {run: label for label, run in expected.items()}
    reports = {stage: {"manifest": "MISSING", "reservations": 0} for stage in labels}
    for stage, run_id in expected.items():
        manifest = root / run_id / "manifest.json"
        if manifest.is_file():
            record = json.loads(manifest.read_text())
            if record.get("run_id") != run_id:
                raise ValueError("manifest identity mismatch")
            reports[stage].update(manifest=record.get("state"), cooldown=record.get("recovery_state"))
    for file in root.glob(".production-*.json"):
        for stage, entry in json.loads(file.read_text()).items():
            label = run_labels.get(entry.get("run_id"))
            if label is not None and stage == ("demo-safe" if product_suite else label):
                reports[label]["reservations"] += 1
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.home() / ".local/state/sneakerstore/p7-runs")
    parser.add_argument("--campaign", default="p7-20261223-0900")
    parser.add_argument("--product-suite", action="store_true", help="Audit the four approved Detail/Search cases")
    args = parser.parse_args()
    if not re.fullmatch(r"p7-[0-9]{8}-[0-9]{4}", args.campaign) or not args.root.is_dir():
        parser.error("an existing private ledger directory and p7-YYYYMMDD-HHMM ID are required")
    if args.product_suite:
        if args.campaign != "p7-20261223-1520":
            parser.error("the approved product suite is p7-20261223-1520")
        cases = json.loads((Path(__file__).resolve().parents[1] / "production-cases.json").read_text())
        result = inspect(args.root, args.campaign, [case["name"] for case in cases.values()], product_suite=True)
    else:
        result = inspect(args.root, args.campaign)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
