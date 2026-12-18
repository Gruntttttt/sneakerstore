"""A short regression probe for frontend quota changes, using fresh cache keys."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import run

ROUTES = ("/products", "/products/perf-local-perf-v1")


def request(path, nonce, attempt):
    started = time.monotonic()
    with run.HTTP.open(f"{run.ORIGIN}{path}?perf_login_regression={nonce}-{attempt}", timeout=5) as response:
        body = response.read()
        return {"route": path, "status": response.status, "ms": round(1000*(time.monotonic()-started),3),
                "cache": response.headers.get("X-Cache"), "bytes": len(body)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--variant", choices=("before","cpu"), required=True)
    args = parser.parse_args()
    original = run.registered()
    run.observe(original)
    rows = []
    nonce = f"{args.variant}-{int(time.time())}"
    with ThreadPoolExecutor(max_workers=2) as pool:
        for i in range(12):
            group = [pool.submit(request, path, nonce, i) for path in ROUTES]
            rows.extend(future.result() for future in group)
            time.sleep(0.6)
    run.observe(original)
    out = run.ROOT/"artifacts/performance/local/login-remediation"/f"ssr-{args.variant}.json"
    out.write_text(json.dumps({"at": datetime.now(timezone.utc).isoformat(), "requests": rows},indent=2)+"\n")
    assert all(r["status"] == 200 and r["bytes"] > 0 and r["cache"] == "MISS" for r in rows)
    print(f"{len(rows)} SSR MISS responses verified")


if __name__ == "__main__":
    main()
