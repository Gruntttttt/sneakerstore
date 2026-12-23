"""Exercise the actual k6 binary against an isolated loopback API model."""

import argparse
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import urllib.parse

ROOT = Path(__file__).resolve().parents[2]
ACCOUNTS = [
    {"email": "fixture-a@example.invalid", "password": "fixture-only-a"},
    {"email": "fixture-b@example.invalid", "password": "fixture-only-b"},
]
sessions = {item["email"]: index for index, item in enumerate(ACCOUNTS)}
carts = [[], []]
orders = {}
lock = threading.Lock()
PRODUCT = {"id": "product", "slug": "sample", "variants": [{"id": "fixture-variant", "stock": 20}]}


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def reply(self, status, body, cookie=None):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        if cookie is not None:
            self.send_header("Set-Cookie", f"fixture_session={cookie}; Path=/")
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def do_GET(self):
        self.dispatch()

    def do_POST(self):
        self.dispatch()

    def do_DELETE(self):
        self.dispatch()

    def dispatch(self):
        path = urllib.parse.urlsplit(self.path).path
        with lock:
            self.route(path)

    def route(self, path):
        cookies = SimpleCookie(self.headers.get("Cookie", ""))
        owner = int(cookies["fixture_session"].value) if "fixture_session" in cookies else None
        size = int(self.headers.get("Content-Length", 0))
        data = json.loads(self.rfile.read(size)) if size else None
        method = self.command
        if path in ("/", "/products", "/products/sample", "/api/storefront/home"):
            self.reply(200, {})
        elif path == "/api/products":
            self.reply(200, {"products": [PRODUCT]})
        elif path == "/api/products/suggestions":
            self.reply(200, {"suggestions": [PRODUCT]})
        elif path == "/api/storefront/products/sample":
            self.reply(200, {"product": PRODUCT})
        elif path == "/api/auth/login":
            index = sessions.get(data.get("email"))
            if index is None or data != ACCOUNTS[index]:
                self.reply(401, {})
            else:
                self.reply(200, {}, cookie=index)
        elif owner is None:
            self.reply(401, {})
        elif path == "/api/auth/me":
            self.reply(200, {"user": {"email": ACCOUNTS[owner]["email"]}})
        elif path == "/api/cart" and method == "GET":
            self.reply(200, {"items": carts[owner]})
        elif path == "/api/cart" and method == "POST" and data.get("variantId") == "fixture-variant":
            carts[owner].append({"id": "cart-" + str(owner), **data})
            self.reply(201, {"items": carts[owner], "subtotal": 500})
        elif path == "/api/coupons/validate" and data == {"code": "FIXTURE-ONLY", "subtotal": 500}:
            self.reply(200, {"valid": True})
        elif path == f"/api/cart/cart-{owner}" and method == "DELETE":
            carts[owner].clear()
            self.reply(200, {"success": True})
        elif path == "/api/orders" and method == "POST" and carts[owner]:
            carts[owner].clear()
            order_id = "order-" + str(owner)
            order = {"id": order_id, "note": data["note"], "owner": owner, "status": "PENDING"}
            orders[order_id] = order
            self.reply(201, {"order": order})
        elif path == f"/api/orders/order-{owner}/cancel" and method == "POST":
            orders["order-" + str(owner)]["status"] = "CANCELLED"
            self.reply(200, {"success": True})
        else:
            self.reply(404, {})


def search_fixture(binary):
    requests = []

    class SearchFixture(Fixture):
        def dispatch(self):
            requests.append((self.command, self.path))
            self.reply(200 if self.path == "/api/products?q=Nike&limit=12" else 404,
                       {"products": [PRODUCT]})

    # Bind the fixture before k6 starts. A real SSH tunnel occupying the
    # approved loopback port makes the test fail before it sends requests.
    with ThreadingHTTPServer(("127.0.0.1", 18189), SearchFixture) as server, tempfile.TemporaryDirectory() as tmp:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            origin = "http://127.0.0.1:18189"
            summary = Path(tmp) / "summary.json"
            config = Path(tmp) / "config.json"
            config.write_text("{}")
            env = {k: v for k, v in os.environ.items() if not k.startswith("K6_") and not k.lower().endswith("_proxy")}
            env.update(BASE_URL=origin, SAFETY_APPROVED_ORIGIN=origin, TEST_VUS="1", TEST_RPS="1",
                       TEST_DURATION_S="5", PROD_REQUEST_CAP="5", PROD_READ_PATH="/api/products?q=Nike&limit=12",
                       SUMMARY_PATH=str(summary), K6_NO_USAGE_REPORT="true")
            proc = subprocess.run([binary, "run", "--quiet", "--config", str(config),
                                   str(ROOT / "loadtest/production-read.js")],
                                  env=env, text=True, capture_output=True, timeout=20)
            if proc.returncode:
                raise AssertionError(proc.stderr + "\n" + proc.stdout)
            result = json.loads(summary.read_text())
            assert requests == [("GET", env["PROD_READ_PATH"])] * 5 and result["http_requests"] == 5
            assert result["http_status"]["2xx"] == 5 and result["error_rate"] == 0
            assert result["dropped_iterations"] == 0 and result["http_timeout"] == 0
            print(json.dumps(dict(environment="Loopback fixture", fixture_status="PASS_LOCAL", planned_vus=1,
                                  planned_rate_req_s=1, planned_duration_s=5, **result), indent=2))
        finally:
            server.shutdown()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--production-search-fixture", action="store_true")
    args = parser.parse_args()
    binary = shutil.which(os.environ.get("K6", "k6"))
    if not binary:
        raise SystemExit("k6 is required for the loopback fixture")
    if args.production_search_fixture:
        search_fixture(binary)
        return
    with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server, tempfile.TemporaryDirectory() as tmp:
        server_thread = threading.Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        path = Path(tmp)
        config = path / "k6-config.json"
        config.write_text("{}")
        origin = f"http://127.0.0.1:{server.server_port}"
        env = {key: value for key, value in os.environ.items() if not key.startswith("K6_")}
        env.update(BASE_URL=origin, FIXTURE_ORIGIN=origin, K6_NO_USAGE_REPORT="true", RUN_ID="fixture-local",
                   TEST_ACCOUNTS_JSON=json.dumps(ACCOUNTS), TEST_VUS="2", TEST_DURATION_S="5",
                   PRODUCT_SLUG="sample", PRODUCT_ID="product", PRODUCT_VARIANT_ID="fixture-variant")
        try:
            for profile, workload in (("browse", "browse-and-search"), ("login", "auth-and-checkout"),
                                      ("cart", "auth-and-checkout"), ("checkout", "auth-and-checkout")):
                output = path / (profile + ".json")
                env.update(AUTH_PROFILE=profile, ALLOW_WRITES="true" if profile in ("cart", "checkout") else "false",
                           PLACE_ORDER="true" if profile == "checkout" else "false", TEST_RECEIVER_PHONE="0900000000",
                           TEST_COUPON_CODE="FIXTURE-ONLY" if profile == "checkout" else "", SUMMARY_PATH=str(output))
                proc = subprocess.run([binary, "run", "--quiet", "--config", str(config),
                                       str(ROOT / ("loadtest/" + workload + ".js"))],
                                      env=env, text=True, capture_output=True, timeout=20)
                if proc.returncode != 0:
                    raise AssertionError(f"{profile}: {proc.stderr}\n{proc.stdout}")
                result = json.loads(output.read_text())
                assert result["http_duration_ms"]["p99"] is not None, profile
                assert any("p(99)" in values for values in result["route_metrics_ms"].values()), profile
                assert result["metrics"]["requests"]["rate"] > 0, profile
                assert result["metrics"]["business_success"]["rate"] == 1, profile
                if profile == "browse":
                    for step in ("listing", "detail", "search"):
                        assert result["transaction_metrics"][f"shop_business_success{{transaction:{step}}}"]["rate"] == 1, step
                assert all(not cart for cart in carts), profile
                expected = 2 if profile == "checkout" else 0
                assert len(orders) == expected and all(order["status"] == "CANCELLED" for order in orders.values())
                print(f"{profile}: p99 present, throughput > 0, business success 100%, carts clean", flush=True)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
