#!/usr/bin/env python3
"""Plot only the campaign's observed VPS measurements by stage."""

import csv
from html import escape
import math
from pathlib import Path
import sys

METRICS = (
    ("Thông lượng · req/s", "req_s"),
    ("P95 · ms", "p95_ms"),
    ("CPU trung bình · %", "host_cpu_avg_pct_in_workload"),
    ("RAM khả dụng thấp nhất · MiB", "host_mem_available_min_mib_in_workload"),
)
STAGES = ("smoke", "baseline", "low", "controlled")


def chart(out, campaign):
    with (out / "performance-results.csv").open(encoding="utf-8-sig", newline="") as source:
        observed = {row["run"]: row for row in csv.DictReader(source)}
    rows = [observed.get(campaign + "-" + stage, {}) for stage in STAGES]
    items = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="720" viewBox="0 0 1040 720">',
        '<rect width="1040" height="720" fill="#f5f8fb"/>',
        '<g font-family="sans-serif" fill="#173047" font-size="14">',
        f'<text x="34" y="45" font-size="26" font-weight="bold">SneakerStore VPS · {escape(campaign)}</text>',
        '<text x="34" y="74">Origin · Chỉ vẽ giá trị thực đo · Cột cam là lượt FAIL hoặc ABORTED</text>',
    ]
    for index, (label, field) in enumerate(METRICS):
        left, top = 30 + 510 * (index % 2), 105 + 295 * (index // 2)
        values = [float(row[field]) if row.get(field) else None for row in rows]
        ymax = max((v for v in values if v is not None and math.isfinite(v)), default=1) or 1
        items.append(f'<rect x="{left}" y="{top}" width="480" height="270" rx="10" fill="#fff"/>')
        items.append(f'<text x="{left+22}" y="{top+32}" font-weight="bold">{escape(label)}</text>')
        for i, (stage, row, number) in enumerate(zip(STAGES, rows, values)):
            x, bottom = left + 60 + i * 110, top + 205
            status = row.get("status", "NOT_RUN")
            if number is not None and math.isfinite(number) and number >= 0:
                height = 130 * number / ymax
                color = "#277683" if status == "PASS" else "#b55a23"
                items.append(f'<rect x="{x-23}" y="{bottom-height:.2f}" width="46" height="{height:.2f}" fill="{color}"/>')
                items.append(f'<text x="{x}" y="{bottom-height-7:.2f}" text-anchor="middle">{number:.2f}</text>')
            else:
                items.append(f'<text x="{x}" y="{bottom-8}" text-anchor="middle">—</text>')
            items.append(f'<text x="{x}" y="{bottom+22}" text-anchor="middle">{escape(stage)}</text>')
            items.append(f'<text x="{x}" y="{bottom+43}" text-anchor="middle" font-size="12">{escape(status)}</text>')
    items.append("</g></svg>")
    (out / "charts").mkdir(exist_ok=True)
    (out / "charts" / "origin-stages.svg").write_text("\n".join(items) + "\n", encoding="utf-8")


if __name__ == "__main__":
    chart(Path(sys.argv[1]), sys.argv[2])
