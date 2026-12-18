"""Verify search and isolation of dedicated fixture carts in registered local staging."""

from http.cookiejar import CookieJar
import json
import os
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener

from run import HTTP, NoRedirect, ORIGIN, docker, health, registered

project = registered()
health()
variant = "perf-local-perf-v1-variant"
slug = "perf-local-perf-v1"


def api(path, client=HTTP, method="GET", body=None, status=200):
    data = json.dumps(body).encode() if body is not None else None
    request = Request(ORIGIN + path, data=data, method=method, headers={"Content-Type": "application/json"})
    with client.open(request, timeout=6) as response:
        assert response.status == status
        return json.load(response)


for path, key in (("/api/products?q=Synthetic&limit=12", "products"),
                  ("/api/products/suggestions?q=Synthetic", "suggestions")):
    results = api(path)[key]
    assert any(item["slug"] == slug for item in results), path
print("positive fixture search and suggestions PASS")
clients = []
for index in (1, 2):
    client = build_opener(ProxyHandler({}), NoRedirect(), HTTPCookieProcessor(CookieJar()))
    email = f"perf-local-perf-v1-{index}@example.invalid"
    api("/api/auth/login", client, "POST", {"email": email, "password": os.environ["PERF_FIXTURE_PASSWORD"]})
    assert api("/api/auth/me", client)["user"]["email"] == email
    assert not api("/api/cart", client)["items"]
    clients.append(client)

a, b = clients
try:
    cart = api("/api/cart", a, "POST", {"variantId": variant, "quantity": 1}, status=201)
    assert len(cart["items"]) == 1 and cart["items"][0]["variantId"] == variant
    assert api("/api/cart", a)["items"][0]["id"] == cart["items"][0]["id"]
    assert not api("/api/cart", b)["items"]
    print("two fixture identities and isolated carts PASS")
finally:
    for item in api("/api/cart", a)["items"]:
        if item["variantId"] == variant:
            api("/api/cart/" + item["id"], a, "DELETE")

result = docker("exec", project["postgres"]["Id"], "psql", "-XAt", "-U", "perf", "-d", "sneakerstore_perf", "-c",
    "SELECT (SELECT stock FROM product_variants WHERE id='perf-local-perf-v1-variant'),(SELECT count(*) FROM cart_items),(SELECT count(*) FROM orders)").strip()
assert result == "25|0|0", result
print("stock=25; cart_items=0; orders=0")
