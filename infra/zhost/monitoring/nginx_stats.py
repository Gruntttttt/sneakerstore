#!/usr/bin/env python3
"""Aggregate the gateway's structured stdout. Output contains no IPs, paths or session data."""

from collections import Counter
import json
import math
import re
import sys


ERRORS = {
    "no_live_upstreams": "no live upstreams",
    "upstream_timeout": "upstream timed out",
    "connection_reset": "reset by peer",
    "worker_connections": "worker_connections are not enough",
    "rate_limited": "limiting requests",
}
STATIC_ROUTES = {"/", "/products", "/api/products", "/api/products/suggestions",
                 "/api/storefront/home", "/api/storefront/filters", "/api/auth/login", "/api/cart", "/api/orders"}


def safe_route(uri):
    if not isinstance(uri, str):
        return "other"
    path = uri.split("?", 1)[0]
    if path in STATIC_ROUTES:
        return path
    if re.fullmatch(r"/(?:api/storefront/)?products/[^/]+", path):
        return path.rsplit("/", 1)[0] + "/:slug"
    if path.startswith(("/images/", "/uploads/", "/_next/")):
        return "/static/*"
    return "other"


def aggregate(lines):
    counts = Counter()
    cache = Counter()
    statuses = Counter()
    errors = Counter()
    slow_routes = Counter()
    request_seconds = []
    upstream_seconds = []
    for line in lines:
        try:
            event = json.loads(line)
            status, elapsed = event["s"], float(event["rt"])
            if type(status) is not int or not 100 <= status <= 599 or not math.isfinite(elapsed) or elapsed < 0:
                raise ValueError
        except (TypeError, ValueError, KeyError):
            counts["non_access_lines"] += 1
            for category, message in ERRORS.items():
                if message in line:
                    errors[category] += 1
            continue
        counts["requests"] += 1
        statuses[status] += 1
        route = safe_route(event.get("u"))
        slow_routes[route] = max(slow_routes[route], elapsed)
        if status == 429:
            counts["http_429"] += 1
        elif 400 <= status < 500:
            counts["http_4xx_other"] += 1
        elif status >= 500:
            counts["http_5xx"] += 1
        state = event.get("uc")
        if isinstance(state, str) and state in ("HIT", "STALE", "MISS", "REVALIDATED", "EXPIRED", "UPDATING", "BYPASS"):
            cache[state] += 1
        request_seconds.append(elapsed)
        for entry in str(event.get("urt", "")).replace(" : ", ",").split(","):
            try:
                value = float(entry)
            except ValueError:
                continue
            if math.isfinite(value) and value >= 0:
                upstream_seconds.append(value)

    def summary(values):
        if not values:
            return None
        values.sort()
        return {
            "count": len(values), "sum_seconds": sum(values), "avg_seconds": sum(values) / len(values),
            "p95_seconds": values[math.ceil(0.95 * len(values)) - 1],
            "p99_seconds": values[math.ceil(0.99 * len(values)) - 1],
        }

    cacheable = sum(cache.values()) - cache["BYPASS"]
    return {
        **{key: counts[key] for key in ("requests", "http_429", "http_4xx_other", "http_5xx", "non_access_lines")},
        "status_counts": dict(statuses), "errors": dict(errors), "slowest_route_groups": slow_routes.most_common(10),
        "cache": dict(cache), "cache_hit_ratio": cache["HIT"] / cacheable if cacheable else None,
        "request": summary(request_seconds), "upstream": summary(upstream_seconds),
    }


if __name__ == "__main__":
    print(json.dumps(aggregate(sys.stdin), allow_nan=False))
