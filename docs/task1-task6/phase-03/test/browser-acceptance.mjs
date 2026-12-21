import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { adminCredentials, contact, fixtureClient, person, productName, register, request, runId, signIn, suite } from "./support.mjs";
import { chromium } from "./chromium.mjs";

const { check, done } = suite("PHASE03 BROWSER");
const admin = fixtureClient();
const customer = fixtureClient();
const buyer = person("Browser");
const customerToLock = person("Locked");
const creds = adminCredentials();
const q = JSON.stringify;
await signIn(admin, creds);
const { brands } = await request(admin, "/api/admin/brands");
const { categories } = await request(admin, "/api/admin/categories");
const category = categories.find((item) => item.slug === "giay-chay-bo") ?? categories.find((item) => item.isActive);
const choice = "P03" + runId.toUpperCase();
const coupon = "P03B" + runId.toUpperCase();
const { coupon: discount } = await request(admin, "/api/admin/coupons", "POST", {
  code: coupon, type: "FIXED", value: 12000,
  startsAt: new Date(Date.now() - 3600000).toISOString(), expiresAt: new Date(Date.now() + 86400000).toISOString(),
}, 201);
await register(fixtureClient(), customerToLock);
const chrome = await chromium();
writeFileSync("docs/task1-task6/phase-03/evidence/screenshots.jsonl", "");
const { visit, resize, screenshot, text, wait, input, click, evaluate, js, fail, recover, call } = chrome;

// Same-origin browser fetches are only used for assertions and switching fixture roles.
const api = (url, method = "GET", body) => evaluate(async (route, method, body) => {
  const response = await fetch(route, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, body: await response.json() };
}, url, method, body);
async function browserSession(credentials) {
  const cached = sessions.get(credentials.email);
  if (cached) {
    const { name, value, httpOnly, secure } = cached;
    const { success } = await call("Network.setCookie", { name, value, httpOnly, secure, url: "http://127.0.0.1:13006/" });
    assert.equal(success, true);
    return;
  }
  assert.equal((await api("/api/auth/login", "POST", { email: credentials.email, password: credentials.password })).status, 200);
  const { cookies } = await call("Network.getCookies", { urls: ["http://127.0.0.1:13006/"] });
  const session = cookies.find((cookie) => cookie.name === "sneakerstore_session");
  assert.ok(session, "Session cookie missing");
  sessions.set(credentials.email, session);
}
const pathIs = (route) => wait("location.pathname === " + q(route), "Navigation missing: " + route);
const label = (name, value, index = 0) => input(name, value, true, index);
const fill = async (data) => {
  for (const [name, value] of Object.entries(data)) await input("input[name=" + name + "]", value);
};
let product;
let order;
let upload;
let picked;
const sessions = new Map();
const inspect = async (order) => (await request(customer, "/api/orders/" + order.id)).order;
const dataForProduct = () => request(admin, "/api/products?q=" + encodeURIComponent(productName));

// Keep normal rate limits and the same persisted fixture. Each group uses a fresh app process.
async function nextSuite(label) {
  assert.ok(process.send, "Run the browser suite with the verified Phase 03 runner");
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Fixture process did not restart")), 20000);
    process.once("message", (status) => {
      clearTimeout(timer);
      if (status === "fixture-ready") resolve();
      else reject(new Error("Fixture process restart failed"));
    });
    process.send("next-fixture-suite");
  });
  console.log("FIXTURE APP " + label);
}
try {
  await check("K01 K03 homepage featured groups, image and category navigation", async () => {
    await visit("/");
    await text("Sản phẩm bán chạy");
    assert.ok(await evaluate(() => [...document.images].some((img) => img.complete && img.naturalWidth)));
    await screenshot("01-home", "Trang chủ, banner và nhóm sản phẩm");
    const categoryURL = "/categories/" + category.slug;
    const link = await evaluate((href) => [...document.querySelectorAll("a")].filter((anchor) => anchor.getAttribute("href") === href).at(-1)?.textContent, categoryURL);
    assert.ok(link, "Category is reachable from a site link");
    await click(link.trim(), { selector: 'a[href="' + categoryURL + '"]' });
    await pathIs(categoryURL);
    await text(category.name);
    assert.equal((await fetch("http://127.0.0.1:13006/categories/missing-" + runId)).status, 404);
  });

  await check("A04 E2E4 admin form validation, upload, variant creation, failed save and successful retry", async () => {
    await visit("/login");
    await browserSession(creds);
    await visit("/admin/products/new");
    await text("Biến thể Size / Màu");
    assert.ok(await evaluate(() => [...document.querySelectorAll("input")].some((field) => field.required && !field.validity.valid)));
    await label("Tên sản phẩm *", productName);
    await label("Thương hiệu *", brands[0].id);
    await label("Danh mục *", category.id);
    await label("Giá gốc (VNĐ) *", "325000");
    await label("Mô tả chi tiết *", "Sản phẩm fixture kiểm thử form, ảnh và biến thể theo từng màu.");
    await evaluate(async () => {
      const img = await (await fetch("/images/shoes/sneaker-01.jpg")).blob();
      const files = new DataTransfer();
      files.items.add(new File([img], "t16-fixture.jpg", { type: "image/jpeg" }));
      const field = document.querySelector('input[type="file"]');
      field.files = files.files;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await text("Đã tải 1/1 ảnh");
    upload = await evaluate(() => [...document.querySelectorAll("input")].find((el) => el.value.startsWith("/uploads/"))?.value);
    assert.match(upload, /^\/uploads\//);
    await evaluate(() => document.querySelector('input[placeholder="/images/demo/..."]').parentElement.querySelector("button").click());
    await click("Thêm biến thể");
    await click("Thêm biến thể");
    for (const [index, color, size, stock] of [[0, "Fixture Den", "40", "8"], [1, "Fixture Trang", "42", "6"], [2, "Fixture Trang", "43", "0"]]) {
      await label("SKU *", choice + "-" + size, index);
      await label("Size *", size, index);
      await label("Màu sắc *", color, index);
      await label("Tồn kho *", stock, index);
    }
    await screenshot("02-admin-create", "Form tạo sản phẩm, upload và ba SKU fixture");
    await fail("/api/admin/products", (event) => event.request.method === "POST");
    await click("Tạo sản phẩm");
    await text("Không thể kết nối máy chủ");
    assert.equal((await dataForProduct()).products.length, 0);
    await recover();
    await click("Tạo sản phẩm");
    await pathIs("/admin/products");
    await text(productName);
    const response = await dataForProduct();
    assert.equal(response.products.length, 1);
    product = response.products[0];
    assert.equal(product.variants.length, 3);
    const { product: stored } = await request(admin, "/api/admin/products/" + product.id);
    assert.ok(stored.images.some((img) => img.url === upload));
    await visit("/admin/products/" + product.id + "/edit");
    await label("Giá gốc (VNĐ) *", "339000");
    await label("Tồn kho *", "7", stored.variants.findIndex((variant) => variant.sku === choice + "-42"));
    await screenshot("03-admin-edit", "Chỉnh giá và tồn kho biến thể qua UI");
    await click("Lưu thay đổi");
    await pathIs("/admin/products");
    product = (await request(admin, "/api/admin/products/" + product.id)).product;
    assert.equal(product.basePrice, 339000);
    assert.equal(product.variants.find((variant) => variant.sku === choice + "-42").stock, 7);
  });

  await nextSuite("Storefront purchase");
  await check("E2E1 register/login, profile retry, address, variant, wishlist, coupon and receipt", async () => {
    await call("Network.clearBrowserCookies");
    await visit("/register");
    await text("Tạo tài khoản");
    await screenshot("04-register", "Form đăng ký của storefront");
    await fill({ ...buyer, confirmPassword: buyer.password });
    await click("Đăng ký tài khoản");
    await wait("location.pathname !== '/register'", "Registration did not redirect");
    await api("/api/auth/logout", "POST");
    await visit("/login");
    await screenshot("05-login", "Form đăng nhập khi chưa có phiên");
    await fill({ email: buyer.email, password: buyer.password });
    await click("Đăng nhập", { exact: true });
    await wait("location.pathname !== '/login'", "Login did not redirect");
    await signIn(customer, buyer);
    await visit("/account/profile");
    await label("Họ và tên", buyer.name + " Updated");
    await fail("/api/account/profile", (event) => event.request.method === "PATCH");
    await click("Lưu thay đổi");
    await text("Không thể kết nối máy chủ");
    assert.ok(await evaluate((name) => [...document.querySelectorAll("input")].some((node) => node.value === name), buyer.name + " Updated"));
    await screenshot("06-profile-error", "Lỗi mạng khi lưu hồ sơ và giữ dữ liệu form giả");
    await recover();
    await click("Lưu thay đổi");
    await text("Đã cập nhật thông tin cá nhân");
    await visit("/account/profile");
    assert.ok(await evaluate((name) => [...document.querySelectorAll("input")].some((node) => node.value === name), buyer.name + " Updated"));
    await visit("/account/addresses");
    await click("Thêm địa chỉ mới");
    for (const [hint, value] of [
      ["Họ tên người nhận *", contact.receiverName], ["Số điện thoại *", contact.receiverPhone],
      ["Số nhà, tên đường *", contact.shippingAddress], ["Phường / Xã *", contact.ward], ["Tỉnh / Thành phố *", contact.province],
    ]) await input("input[placeholder=" + q(hint) + "]", value);
    await click("Lưu địa chỉ");
    await text(contact.shippingAddress);
    await click("Sửa", { exact: true });
    await input("input[placeholder='Họ tên người nhận *']", contact.receiverName + " Edited");
    await click("Lưu địa chỉ");
    await text("Đã cập nhật địa chỉ");
    await visit("/products?q=" + encodeURIComponent(productName) + "&sort=price_asc&maxPrice=350000");
    await text(productName);
    await screenshot("07-catalog-filter", "Tìm sản phẩm với lọc giá và sắp xếp");
    await click(productName, { selector: "a" });
    await pathIs("/products/" + product.slug);
    await click("Fixture Trang", { exact: true });
    await wait("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='43' && b.disabled)", "Out-of-stock size is selectable");
    await wait("![...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='40')", "Previous color size still displayed");
    await click("42", { exact: true });
    await text(choice + "-42");
    await text("339.000");
    await screenshot("08-variant", "Màu, size, SKU, giá và size hết hàng của sản phẩm fixture");
    await click("Yêu thích", { all: true });
    await text("Đã thêm vào danh sách yêu thích");
    await click("Thêm vào giỏ");
    await text("Đã thêm " + productName + " (Size 42)");
    picked = (await api("/api/cart")).body.items[0];
    assert.equal(picked.variantId, product.variants.find((variant) => variant.sku === choice + "-42").id);
    await visit("/cart");
    await text(productName);
    await screenshot("09-cart", "Giỏ với đúng sản phẩm và biến thể");
    await visit("/checkout");
    await click(contact.receiverName + " Edited");
    await wait("document.querySelector('input[name=shippingAddress]')?.value === " + q(contact.shippingAddress), "Saved address was not selected");
    await input("input[placeholder*='WELCOME10']", coupon);
    await click("Áp dụng", { exact: true });
    await text("Giảm giá (" + coupon + ")");
    await screenshot("10-checkout", "Báo giá server, coupon, địa chỉ đã lưu và COD");
    await click("Xác nhận đặt hàng");
    await pathIs("/checkout/success");
    await text("Đặt hàng thành công");
    const code = await js("new URLSearchParams(location.search).get('code')");
    order = (await request(customer, "/api/storefront/orders/by-code/" + code)).order;
    assert.equal(order.shippingAddress, contact.shippingAddress);
    assert.equal(order.receiverName, contact.receiverName + " Edited");
    assert.equal(order.items[0].sku, choice + "-42");
    assert.equal(order.discountAmount, 12000);
    await screenshot("11-receipt", "Biên nhận COD thuộc tài khoản fixture");
    await visit("/account/orders");
    await text(code);
    await screenshot("12-order-history", "Lịch sử đơn hàng sau đặt COD");
  });

  await check("K25 browser wishlist loading error, retry, persistence and remove", async () => {
    await browserSession(buyer);
    await fail("/api/wishlist?requireAuth=true*");
    await visit("/wishlist");
    await text("Thử lại");
    await recover();
    await click("Thử lại");
    await text(productName);
    await visit("/wishlist");
    await text(productName);
    await visit("/products/" + product.slug);
    await click("Yêu thích", { all: true });
    await text("Đã bỏ khỏi danh sách yêu thích");
    await visit("/wishlist");
    await text("Danh sách yêu thích đang trống");
  });

  await nextSuite("Delivery and collection");
  await check("E2E2 K22 admin and customer browser timeline through separate COD collection", async () => {
    assert.ok(order, "Customer order required");
    await browserSession(creds);
    await visit("/admin/orders?q=" + encodeURIComponent(order.orderCode));
    await text(order.orderCode);
    await screenshot("13-admin-orders", "Quản trị đơn COD fixture");
    const phases = [["CONFIRMED", "Đã xác nhận"], ["PREPARING", "Đang chuẩn bị hàng"], ["SHIPPING", "Đang giao hàng"], ["DELIVERED", "Đã giao hàng"]];
    for (const [status, labelText] of phases) {
      await browserSession(creds);
      await visit("/admin/orders/" + order.id);
      await input("select", status);
      await click("Lưu trạng thái đơn hàng");
      await text("Đã cập nhật trạng thái đơn hàng");
      assert.equal((await inspect(order)).status, status);
      await browserSession(buyer);
      await visit("/account/orders/" + order.id);
      await text(labelText);
      await text("Chưa thanh toán");
    }
    const before = (await request(admin, "/api/admin/dashboard")).totalRevenue;
    await browserSession(creds);
    await visit("/admin/orders/" + order.id);
    await screenshot("14-cod-before", "Đã giao hàng, chờ xác nhận thực thu COD");
    await click("Xác nhận đã thu");
    await text("Đã xác nhận thu tiền COD");
    assert.equal((await request(admin, "/api/admin/dashboard")).totalRevenue - before, order.totalAmount);
    await visit("/admin");
    await screenshot("15-dashboard", "Dashboard sau xác nhận thực thu");
    await browserSession(buyer);
    await visit("/account/orders/" + order.id);
    await text("Đã thanh toán");
    const timeline = await evaluate(() => [...document.querySelectorAll("main ol li")].map((li) => li.innerText));
    assert.ok(timeline.length >= 5 && timeline[0].includes("Chờ xác nhận") && timeline.some((entry) => entry.includes("Đã giao hàng")));
    await evaluate(() => document.querySelector("main ol").scrollIntoView({ block: "center" }));
    await screenshot("16-customer-timeline", "Timeline theo thứ tự và thanh toán tách biệt");
  });

  await check("K24 desktop and mobile buyer review, live average and error recovery", async () => {
    await browserSession(buyer);
    await visit("/products/" + product.slug);
    const review = "Đánh giá fixture cho màu và kích thước đã mua.";
    await input("textarea", review);
    await click("4 sao", { all: true });
    await fail("/api/reviews", (event) => event.request.method === "POST");
    await click("Gửi đánh giá");
    await text("Không thể");
    assert.equal(await evaluate(() => document.querySelector("textarea").value), review);
    await recover();
    await click("Gửi đánh giá");
    await text(review);
    await text("4.0/5");
    await evaluate(() => [...document.querySelectorAll("section")].find((section) => section.querySelector("textarea")).scrollIntoView({ block: "start" }));
    await screenshot("17-review-desktop", "Đánh giá của khách đã nhận đơn COD và điểm cập nhật");
    await resize(390, 844);
    await visit("/products/" + product.slug);
    await text(review);
    await evaluate(() => document.querySelector("textarea").scrollIntoView({ block: "center" }));
    await screenshot("18-review-mobile", "Form và đánh giá trên mobile");
    await resize(1280, 800);
  });

  await nextSuite("Administration and retry");
  await check("A12 browser customer search, failed lock, lock and unlock", async () => {
    await browserSession(customerToLock);
    await browserSession(creds);
    await visit("/admin/customers?q=" + encodeURIComponent(customerToLock.email));
    await text(customerToLock.name);
    assert.equal(await evaluate(() => document.querySelectorAll("tbody tr").length), 1);
    await fail("/api/admin/customers/*", (event) => event.request.method === "PATCH");
    await click("Khóa tài khoản", { exact: true });
    await text("Không thể");
    await recover();
    await click("Khóa tài khoản", { exact: true });
    await text("Đã khóa tài khoản");
    await browserSession(customerToLock);
    await visit("/wishlist");
    await text("Đăng nhập để xem sản phẩm yêu thích");
    await browserSession(creds);
    await visit("/admin/customers?q=" + encodeURIComponent(customerToLock.email));
    await click("Mở khóa", { exact: true });
    await text("Đã mở khóa tài khoản");
    await screenshot("19-admin-customers", "Kết quả tìm kiếm và trạng thái tài khoản giả");
  });

  await check("E2E5 drop committed response, refresh and observe exactly one new COD order", async () => {
    await browserSession(buyer);
    await visit("/products/" + product.slug);
    await click("Fixture Trang", { exact: true });
    await click("Thêm vào giỏ");
    await text("Đã thêm " + productName + " (Size 42)");
    await visit("/checkout");
    await wait("document.querySelector('input[name=shippingAddress]')?.value === " + q(contact.shippingAddress), "Saved address missing on repeat order");
    const before = (await request(customer, "/api/orders")).orders.length;
    let dropped = false;
    await fail("/api/orders", (event) => {
      if (event.request.method !== "POST" || event.responseStatusCode !== 201) return false;
      dropped = true;
      return true;
    }, "Response");
    await click("Xác nhận đặt hàng");
    await text("Không nhận được phản hồi đặt hàng");
    assert.equal(dropped, true);
    assert.equal(await evaluate(() => document.querySelector("input[name=shippingAddress]").value), contact.shippingAddress);
    await screenshot("20-retry", "Sau khi mất phản hồi ghi đơn, CTA kiểm tra lại và giữ địa chỉ");
    await recover();
    await call("Page.reload");
    await pathIs("/checkout/success");
    assert.equal((await request(customer, "/api/orders")).orders.length, before + 1);
  });

  await check("K26 responsive viewport matrix, mobile menu, keyboard focus and modal", async () => {
    assert.ok(product && order);
    const findings = [];
    const pages = [];
    for (const [width, height] of [[360, 800], [390, 844], [768, 1024], [1280, 800], [1920, 1080]]) {
      await nextSuite("Viewport " + width + "x" + height);
      await resize(width, height);
      await browserSession(buyer);
      assert.equal((await api("/api/cart", "POST", { variantId: picked.variantId, quantity: 1 })).status, 201);
      const storefront = ["/", "/products", "/products/" + product.slug, "/cart", "/checkout", "/account", "/account/orders/" + order.id];
      if (width === 390) {
        await visit("/");
        await click("Mở menu điều hướng", { all: true });
        await click("Đóng menu", { all: true });
        await click("Mở menu điều hướng", { all: true });
        await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await wait("!document.querySelector('#mobile-navigation')", "Mobile navigation did not close on Escape");
      }
      async function checkPages(routes) {
        for (const route of routes) {
          await visit(route);
          const report = await evaluate(() => ({
            width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
            heading: Boolean(document.querySelector("h1")), buttons: document.querySelectorAll("button").length,
          }));
          pages.push({ viewport: width + "x" + height, page: route.replace(product.slug, "[slug]").replace(order.id, "[id]"), ...report });
          if (report.scrollWidth - report.width > 1 || !report.heading) findings.push(width + " " + route.split("/").slice(1, 3).join("/") + " " + JSON.stringify(report));
        }
      }
      await checkPages(storefront);
      await call("Network.deleteCookies", { name: "sneakerstore_session", url: "http://127.0.0.1:13006/" });
      await checkPages(["/login", "/register"]);
      await browserSession(creds);
      await checkPages(["/admin", "/admin/products", "/admin/products/new", "/admin/orders", "/admin/customers", "/admin/coupons"]);
      if (width === 390) {
        await screenshot("21-admin-mobile", "Quản trị coupon ở viewport 390×844");
        await browserSession(buyer);
        await visit("/products/" + product.slug);
        await click("Hướng dẫn chọn size");
        await wait("!!document.querySelector('dialog[open] table')", "Size-guide dialog did not open");
        await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await wait("!document.querySelector('dialog[open]')", "Size guide did not close on Escape");
        await visit("/login");
        assert.ok(await evaluate(() => [...document.querySelectorAll("form input[name]")].every((field) => field.labels?.length > 0)), "Login field without an accessible label");
        await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
        await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
        if (!await js("!!document.activeElement?.matches(':focus-visible')")) findings.push("390 no visible keyboard focus");
      }
    }
    writeFileSync("docs/task1-task6/phase-03/evidence/viewport-results.json", JSON.stringify({ pages, findings }, null, 2));
    assert.deepEqual(findings, [], "Responsive findings");
  });

  await nextSuite("Archive and verify order snapshot");
  await check("E2E4 soft-delete created product, preserve order snapshot", async () => {
    assert.ok(product && order);
    await browserSession(creds);
    await visit("/admin/products?q=" + encodeURIComponent(productName));
    await text(productName);
    await evaluate((name) => [...document.querySelectorAll("tr")].find((row) => row.innerText.includes(name)).querySelector('button[title="Xóa mềm"]').click(), productName);
    await text("Đã xóa");
    assert.equal((await customer("/products/" + product.slug)).status, 404);
    await browserSession(buyer);
    await visit("/account/orders/" + order.id);
    await text(productName);
    const saved = await inspect(order);
    assert.equal(saved.items[0].unitPrice, 339000);
    assert.equal(saved.items[0].productImage, upload);
    assert.equal((await customer(saved.items[0].productImage)).status, 200);
    await screenshot("22-retained-order", "Đơn vẫn hiển thị giá và ảnh snapshot sau khi xóa mềm");
  });
} finally {
  chrome.close();
  try {
    await request(admin, "/api/admin/coupons/" + discount.id, "PATCH", { isActive: false });
  } finally { process.disconnect?.(); }
}
done();
