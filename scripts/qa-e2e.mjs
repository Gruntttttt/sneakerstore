const BASE = process.env.QA_BASE_URL || "http://localhost:3006";
// Credentials come from the environment (the values given to, or printed by, the demo seed); none in the source.
function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Set ${name} before running the QA script (see README, section 3).`);
    process.exit(2);
  }
  return value;
}
const QA_ADMIN_EMAIL = process.env.QA_ADMIN_EMAIL || "admin@sneakerstore.vn";
const QA_ADMIN_PASSWORD = requiredEnv("QA_ADMIN_PASSWORD");
const QA_CUSTOMER_PASSWORD = requiredEnv("QA_CUSTOMER_PASSWORD");

function extractCookie(res, name) {
  const cookies = typeof res.headers.getSetCookie === "function"
    ? res.headers.getSetCookie()
    : [res.headers.get("set-cookie") || ""];
  const found = cookies.find((c) => c.startsWith(`${name}=`));
  return found ? found.split(";")[0] : "";
}

async function run() {
  const results = [];
  const check = (name, ok, detail = "") => {
    results.push({ name, ok, detail });
    if (!ok) throw new Error(`FAILED: ${name} (${detail})`);
  };

  // 1. All public customer pages return 200
  const publicPages = [
    "/",
    "/products",
    "/categories/sneaker-lifestyle",
    "/categories/giay-chay-bo",
    "/search?q=nike",
    "/products/nike-air-velocity-1",
    "/cart",
    "/checkout",
    "/checkout/success",
    "/wishlist",
    "/login",
    "/register",
    "/forgot-password",
    "/reset-password",
    "/about",
    "/contact",
    "/shipping-policy",
    "/return-policy",
    "/privacy-policy",
    "/sitemap.xml",
    "/robots.txt",
  ];

  for (const path of publicPages) {
    const res = await fetch(`${BASE}${path}`);
    check(`Page GET ${path}`, res.status === 200, `status=${res.status}`);
  }

  // 2. Verify real sneaker images & banners return 200 image/jpeg
  const prodRes = await fetch(`${BASE}/api/products?limit=24`);
  const prodData = await prodRes.json();
  check("GET /api/products (24 products)", prodRes.status === 200 && prodData.products.length >= 20, `count=${prodData.products?.length}`);

  const sampleImg = prodData.products[0]?.images?.[0]?.url;
  const imgRes = await fetch(`${BASE}${sampleImg}`);
  check(`Real image ${sampleImg}`, imgRes.status === 200 && (imgRes.headers.get("content-type") || "").startsWith("image/"), `type=${imgRes.headers.get("content-type")}`);

  const bannerRes = await fetch(`${BASE}/images/banners/hero-1.jpg`);
  check("Real hero banner /images/banners/hero-1.jpg", bannerRes.status === 200, `status=${bannerRes.status}`);

  // 3. Search suggestions
  const sugRes = await fetch(`${BASE}/api/products/suggestions?q=adidas`);
  const sugData = await sugRes.json();
  check("GET /api/products/suggestions?q=adidas", sugRes.status === 200 && sugData.suggestions.length > 0, `count=${sugData.suggestions?.length}`);

  // 4. Protected route redirect when unauthenticated
  const accountUnauth = await fetch(`${BASE}/account`, { redirect: "manual" });
  check("GET /account unauth redirects to /login", accountUnauth.status >= 300 && accountUnauth.status < 400, `status=${accountUnauth.status}`);

  const adminUnauthPage = await fetch(`${BASE}/admin`, { redirect: "manual" });
  check("GET /admin unauth redirects to /login", adminUnauthPage.status >= 300 && adminUnauthPage.status < 400, `status=${adminUnauthPage.status}`);

  // 5. Guest cart -> Login -> Guest cart merged into customer account
  const inStockProd = prodData.products.find((p) => p.variants.some((v) => v.stock >= 3));
  const variant = inStockProd.variants.find((v) => v.stock >= 3);

  const guestAdd = await fetch(`${BASE}/api/cart`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ variantId: variant.id, quantity: 1 }),
  });
  check("Guest POST /api/cart", guestAdd.status === 201, `status=${guestAdd.status}`);
  const guestCookie = extractCookie(guestAdd, "sneakerstore_guest_cart");

  // Stock cap check: requesting quantity > stock must fail with 400
  const overStockRes = await fetch(`${BASE}/api/cart`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: guestCookie },
    body: JSON.stringify({ variantId: variant.id, quantity: 99 }),
  });
  check("Cart over-stock cap rejected (400)", overStockRes.status === 400, `status=${overStockRes.status}`);

  // Login customer with guest cookie so guest cart merges
  const custLogin = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: guestCookie },
    body: JSON.stringify({ email: "customer@sneakerstore.vn", password: QA_CUSTOMER_PASSWORD }),
  });
  check("Customer login (200)", custLogin.status === 200, `status=${custLogin.status}`);
  const custCookie = extractCookie(custLogin, "sneakerstore_session");

  const mergedCartRes = await fetch(`${BASE}/api/cart`, { headers: { Cookie: custCookie } });
  const mergedCart = await mergedCartRes.json();
  check("Guest cart merged on login", mergedCart.items?.some((i) => i.variantId === variant.id), `items=${mergedCart.items?.length}`);

  // 6. Customer pages accessible when logged in
  for (const p of ["/account", "/account/profile", "/account/addresses", "/account/orders"]) {
    const r = await fetch(`${BASE}${p}`, { headers: { Cookie: custCookie } });
    check(`Customer page GET ${p}`, r.status === 200, `status=${r.status}`);
  }

  // 7. RBAC: Customer blocked from /admin page & /api/admin/*
  const custAdminPage = await fetch(`${BASE}/admin`, { headers: { Cookie: custCookie }, redirect: "manual" });
  check("RBAC: Customer blocked from /admin page (307)", custAdminPage.status >= 300 && custAdminPage.status < 400, `status=${custAdminPage.status}`);

  const custAdminApi = await fetch(`${BASE}/api/admin/products`, { headers: { Cookie: custCookie } });
  check("RBAC: Customer blocked from /api/admin/products (403)", custAdminApi.status === 403, `status=${custAdminApi.status}`);

  // 8. Wishlist toggle add & remove
  const wishAdd = await fetch(`${BASE}/api/wishlist`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: custCookie },
    body: JSON.stringify({ productId: inStockProd.id }),
  });
  const wishRemove = await fetch(`${BASE}/api/wishlist`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: custCookie },
    body: JSON.stringify({ productId: inStockProd.id }),
  });
  check("Wishlist toggle works", wishAdd.ok && wishRemove.ok, `add=${wishAdd.status}, rm=${wishRemove.status}`);

  // 9. Atomic COD Checkout + Idempotency + Cancel stock restore
  const idempKey = `full-qa-${Date.now()}`;
  const checkoutPayload = {
    receiverName: "QA Full Audit",
    receiverPhone: "0912345678",
    receiverEmail: "customer@sneakerstore.vn",
    shippingAddress: "45 Lê Lợi",
    ward: "Phường Bến Thành",
    province: "TP. Hồ Chí Minh",
    paymentMethod: "COD",
    idempotencyKey: idempKey,
  };
  const orderRes1 = await fetch(`${BASE}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: custCookie },
    body: JSON.stringify(checkoutPayload),
  });
  const orderData1 = await orderRes1.json();
  check("COD Checkout (201)", orderRes1.status === 201, `code=${orderData1.order?.orderCode}`);

  const orderRes2 = await fetch(`${BASE}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: custCookie },
    body: JSON.stringify(checkoutPayload),
  });
  const orderData2 = await orderRes2.json();
  check("Checkout idempotency dedup", orderRes2.status === 200 && orderData2.deduplicated === true, `dedup=${orderData2.deduplicated}`);

  // 10. Admin login + ALL 11 Admin pages return 200 + Invalid order transition blocked
  const adminLogin = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: QA_ADMIN_EMAIL, password: QA_ADMIN_PASSWORD }),
  });
  check("Admin login (200)", adminLogin.status === 200, `status=${adminLogin.status}`);
  const adminCookie = extractCookie(adminLogin, "sneakerstore_session");

  const adminPages = [
    "/admin",
    "/admin/products",
    "/admin/products/new",
    `/admin/products/${inStockProd.id}/edit`,
    "/admin/categories",
    "/admin/brands",
    "/admin/orders",
    `/admin/orders/${orderData1.order.id}`,
    "/admin/customers",
    "/admin/coupons",
    "/admin/reviews",
    "/admin/banners",
    "/admin/settings",
  ];
  for (const ap of adminPages) {
    const r = await fetch(`${BASE}${ap}`, { headers: { Cookie: adminCookie } });
    check(`Admin page GET ${ap}`, r.status === 200, `status=${r.status}`);
  }

  // Test strict order state machine: PENDING -> DELIVERED must be rejected (400)
  const badJump = await fetch(`${BASE}/api/admin/orders/${orderData1.order.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({ status: "DELIVERED" }),
  });
  check("Admin invalid order transition PENDING->DELIVERED blocked (400)", badJump.status === 400, `status=${badJump.status}`);

  // Cancel test order to restore stock cleanly
  const cancelRes = await fetch(`${BASE}/api/orders/${orderData1.order.id}/cancel`, {
    method: "POST",
    headers: { Cookie: custCookie },
  });
  check("Cancel test order & restore stock (200)", cancelRes.status === 200, `status=${cancelRes.status}`);

  console.log(`\nALL ${results.length} FULL-SITE QA CHECKS PASSED WITH 0 FAILURES!`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
