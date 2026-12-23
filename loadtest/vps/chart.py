#!/usr/bin/env python3
"""Plot only the campaign's observed VPS measurements by stage."""

import csv
import json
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
PRODUCT_SUITE = "p7-20261223-1520"
PRODUCT_LABELS = ("Detail", "Search tên", "Search brand", "Search rỗng")



def chart(out, campaign):
    with (out / "performance-results.csv").open(encoding="utf-8-sig", newline="") as source:
        observed = {row["run"]: row for row in csv.DictReader(source)}
    rows = [observed.get(campaign + "-" + stage, {}) for stage in STAGES]
    cases = json.loads((Path(__file__).resolve().parents[1] / "production-cases.json").read_text())
    product_rows = [observed.get(f"{PRODUCT_SUITE}-" + case["name"], {}) for case in cases.values()]
    show_products = any(row.get("request_count") for row in product_rows)
    height = 1380 if show_products else 720
    items = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="{height}" viewBox="0 0 1040 {height}">',
        f'<rect width="1040" height="{height}" fill="#f5f8fb"/>',
        '<g font-family="sans-serif" fill="#173047" font-size="14">',
        f'<text x="34" y="45" font-size="26" font-weight="bold">SneakerStore VPS · {escape(campaign)}</text>',
        '<text x="34" y="74">Origin · Chỉ vẽ giá trị thực đo · Cột cam là lượt FAIL hoặc ABORTED</text>',
    ]
    panels(items, rows, STAGES, 105)
    if show_products:
        items.extend([
            '<text x="34" y="748" font-size="26" font-weight="bold">Product Detail và Search · 15:20 UTC+7</text>',
            '<text x="34" y="777">Origin · Mỗi ca tối đa 5 GET · Dấu gạch biểu thị chưa có số liệu</text>',
        ])
        panels(items, product_rows, PRODUCT_LABELS, 805)
    items.append("</g></svg>")
    (out / "charts").mkdir(exist_ok=True)
    (out / "charts" / "origin-stages.svg").write_text("\n".join(items) + "\n", encoding="utf-8")


def panels(items, rows, labels, y):
    for index, (label, field) in enumerate(METRICS):
        left, top = 30 + 510 * (index % 2), y + 295 * (index // 2)
        values = [float(row[field]) if row.get(field) else None for row in rows]
        ymax = max((v for v in values if v is not None and math.isfinite(v)), default=1) or 1
        items.append(f'<rect x="{left}" y="{top}" width="480" height="270" rx="10" fill="#fff"/>')
        items.append(f'<text x="{left+22}" y="{top+32}" font-weight="bold">{escape(label)}</text>')
        for i, (stage, row, number) in enumerate(zip(labels, rows, values, strict=True)):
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


if __name__ == "__main__":
    chart(Path(sys.argv[1]), sys.argv[2])
