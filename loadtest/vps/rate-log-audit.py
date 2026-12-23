#!/usr/bin/env python3
"""Attribute observed Origin 429s from the Shop JSON access log without emitting request data."""

import json
import re
import sys
from collections import Counter


STAGES = ("nginx_rejected", "upstream_429", "unattributed")


def summarize(lines):
    counts = Counter(total_shop_records=0, http_429=0, http_5xx=0)
    attribution = Counter(dict.fromkeys(STAGES, 0))
    for line in lines:
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(row, dict) or not {"s", "lr", "us", "rid"}.issubset(row):
            continue
        status = row["s"]
        if type(status) is not int:
            continue
        counts["total_shop_records"] += 1
        counts["http_5xx"] += int(500 <= status < 600)
        if status != 429:
            continue
        counts["http_429"] += 1
        upstream = re.findall(r"\b\d{3}\b", str(row["us"]))
        if row["lr"] == "REJECTED" and not upstream:
            attribution["nginx_rejected"] += 1
        elif row["lr"] != "REJECTED" and upstream and upstream[-1] == "429":
            attribution["upstream_429"] += 1
        else:
            attribution["unattributed"] += 1
    return dict(counts, attribution=dict(attribution))


if __name__ == "__main__":
    print(json.dumps(summarize(sys.stdin), indent=2))
