"""Exercise the actual k6 binary against an isolated loopback API model."""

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


def main():
    binary = shutil.which(os.environ.get("K6", "k6"))
    if not binary:
        raise SystemExit("k6 is required for the loopback fixture")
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
                assert all(not cart for cart in carts), profile
                expected = 2 if profile == "checkout" else 0
                assert len(orders) == expected and all(order["status"] == "CANCELLED" for order in orders.values())
                print(f"{profile}: p99 present, throughput > 0, business success 100%, carts clean", flush=True)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
