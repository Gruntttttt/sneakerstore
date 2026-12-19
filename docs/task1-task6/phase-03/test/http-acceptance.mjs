import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { adminCredentials, buy, contact, fixtureClient, person, productName, register, request, runId, signIn, suite } from "./support.mjs";

const { check, done } = suite("PHASE03 HTTP");
const admin = fixtureClient();
const customer = fixtureClient();
const other = fixtureClient();
const guest = fixtureClient();
const buyer = person("Buyer");
const outsider = person("Other");
const image = "/images/shoes/sneaker-01.jpg";
const category = (await (async () => {
  await signIn(admin, adminCredentials());
  await register(customer, buyer);
  await register(other, outsider);
  return request(admin, "/api/admin/categories", "POST", { name: productName }, 201);
})()).category;
const { brands } = await request(admin, "/api/admin/brands");
const catalogProduct = (suffix, stock = 6) => ({
  name: productName + " " + suffix, description: "Synthetic catalog acceptance fixture for Phase 03",
  categoryId: category.id, brandId: brands[0].id, gender: "UNISEX", basePrice: 225000,
  images: [{ url: image }], variants: [{ size: "40", color: "Den", stock, priceOverride: 240000, sku: randomUUID() }],
});
const { product } = await request(admin, "/api/admin/products", "POST", catalogProduct("Main"), 201);
const { product: alternate } = await request(admin, "/api/admin/products", "POST", catalogProduct("Alternate"), 201);
const variant = product.variants[0];
let firstOrder;
const orderURL = (order) => "/api/orders/" + order.id;
const adminOrder = (order) => "/api/admin/orders/" + order.id;
const notice = (client, URL, code) => request(client, URL, "GET", undefined, code);
const internalProduct = () => request(admin, "/api/admin/products/" + product.id);
const readStock = async () => (await internalProduct()).product.variants.find((item) => item.id === variant.id).stock;

await check("K01 active banner link, valid assets, featured groups and inactive banner exclusion", async () => {
  const title = productName + " Banner";
  const linkUrl = "/categories/" + category.slug;
  const active = { title, imageUrl: image, linkUrl, position: "HERO", sortOrder: -1, isActive: true };
  const { banner } = await request(admin, "/api/admin/banners", "POST", active, 201);
  try {
    const home = await request(guest, "/api/storefront/home");
    assert.equal(home.heroBanners.find((item) => item.id === banner.id).linkUrl, linkUrl);
    assert.ok(home.newArrivals.length && home.bestSellers.length);
    const picture = await guest(image);
    assert.match(picture.headers.get("content-type"), /^image\//);
    await request(admin, "/api/admin/banners/" + banner.id, "PATCH", { isActive: false });
    assert.ok(!(await request(guest, "/api/storefront/home")).heroBanners.some((item) => item.id === banner.id));
  } finally { await request(admin, "/api/admin/banners/" + banner.id, "DELETE"); }
});

await check("K03 category membership, filter, sort, pagination, empty, disabled and missing cases", async () => {
  const categoryURL = "/api/storefront/categories/" + category.slug;
  assert.equal((await request(guest, categoryURL)).category.id, category.id);
  const params = "/api/products?category=" + category.slug + "&minPrice=240000&maxPrice=240000&sort=price_asc&limit=1&page=";
  const first = await request(guest, params + 1);
  const second = await request(guest, params + 2);
  assert.deepEqual([first.products[0].id, second.products[0].id].sort(), [product.id, alternate.id].sort());
  assert.equal((await request(guest, "/api/products?category=" + category.slug + "&maxPrice=1000")).products.length, 0);
  const categoryRoute = "/api/admin/categories/" + category.id;
  await request(admin, categoryRoute, "PATCH", { isActive: false });
  try {
    assert.equal((await guest("/categories/" + category.slug)).status, 404);
    const filters = await request(guest, "/api/storefront/filters");
    assert.ok(filters.categories.every((entry) => entry.slug !== category.slug));
  } finally { await request(admin, categoryRoute, "PATCH", { isActive: true }); }
  const empty = (await request(admin, "/api/admin/categories", "POST", { name: productName + " Empty" }, 201)).category;
  try {
    assert.equal((await request(guest, "/api/products?category=" + empty.slug)).products.length, 0);
    assert.equal((await guest("/categories/" + empty.slug)).status, 200);
    await request(admin, "/api/admin/categories/" + empty.id, "PATCH", { isActive: false });
    await notice(guest, "/api/storefront/categories/" + empty.slug, 404);
    assert.equal((await guest("/categories/" + empty.slug)).status, 404);
    await notice(guest, "/api/storefront/categories/t16-missing-" + runId, 404);
  } finally { await request(admin, "/api/admin/categories/" + empty.id, "DELETE"); }
});

await check("K13 profile validation, persistent updates, password change and existing session policy", async () => {
  const oldSession = fixtureClient();
  await signIn(oldSession, buyer);
  const update = { name: buyer.name + " Updated", phone: "0900000000" };
  await request(customer, "/api/account/profile", "PATCH", { name: "" }, 400);
  await request(customer, "/api/account/profile", "PATCH", update);
  const profile = (await request(customer, "/api/account/overview")).user;
  assert.equal(profile.name, update.name);
  assert.equal(profile.phone, update.phone);
  const password = person("Password").password;
  await request(customer, "/api/account/change-password", "POST", { currentPassword: buyer.password, newPassword: password, confirmPassword: password });
  await request(fixtureClient(), "/api/auth/login", "POST", buyer, 401);
  await signIn(fixtureClient(), { ...buyer, password });
  assert.equal((await request(oldSession, "/api/account/overview")).user.id, profile.id);
  buyer.password = password;
});

await check("K14 concurrent address writes, explicit default, removal and immutable order snapshot", async () => {
  const data = { receiverName: contact.receiverName, phone: contact.receiverPhone, street: contact.shippingAddress,
    ward: contact.ward, province: contact.province, isDefault: true };
  const created = await Promise.all([
    request(customer, "/api/account/addresses", "POST", data, 201),
    request(customer, "/api/account/addresses", "POST", { ...data, street: data.street + " B" }, 201),
  ]);
  const list = () => request(customer, "/api/account/addresses").then((result) => result.addresses);
  assert.equal((await list()).filter((entry) => entry.isDefault).length, 1);
  const addressURL = "/api/account/addresses/" + created[0].address.id;
  await request(customer, addressURL, "PATCH", { isDefault: true });
  const selected = (await list())[0];
  assert.equal(selected.id, created[0].address.id);
  ({ order: firstOrder } = await buy(customer, variant, buyer.email, undefined,
    { ...contact, shippingAddress: selected.street }));
  await request(customer, addressURL, "PATCH", { ...data, street: data.street + " Edited" });
  assert.equal((await request(customer, orderURL(firstOrder))).order.shippingAddress, selected.street);
  await request(customer, addressURL, "DELETE");
  assert.equal((await list()).filter((entry) => entry.isDefault).length, 1);
});

await check("K25 wishlist add/remove, account isolation, hidden product and expired session", async () => {
  const list = (client) => request(client, "/api/wishlist?requireAuth=true");
  const item = { productId: alternate.id };
  assert.equal((await list(customer)).items.length, 0);
  await request(customer, "/api/wishlist", "POST", item, 201);
  assert.deepEqual((await list(customer)).productIds, [alternate.id]);
  await request(customer, "/api/auth/logout", "POST");
  await signIn(customer, buyer);
  assert.deepEqual((await list(customer)).productIds, [alternate.id]);
  assert.equal((await list(other)).items.length, 0);
  await notice(guest, "/api/wishlist?requireAuth=true", 401);
  await request(admin, "/api/admin/products/" + alternate.id, "DELETE");
  assert.equal((await list(customer)).items.length, 0);
  assert.equal((await request(customer, "/api/wishlist", "POST", item)).wished, false);
});

await check("K21 K22 E2E2 order ownership, history, every delivery step, cash collection and dashboard", async () => {
  assert.deepEqual((await request(other, "/api/orders")).orders, []);
  firstOrder ??= (await buy(customer, variant, buyer.email)).order;
  await notice(other, orderURL(firstOrder), 403);
  await notice(other, "/api/storefront/orders/by-code/" + firstOrder.orderCode, 404);
  const states = ["PENDING", "CONFIRMED", "PREPARING", "SHIPPING", "DELIVERED"];
  for (const [index, status] of states.entries()) {
    if (index) await request(admin, adminOrder(firstOrder), "PATCH", { status });
    const order = (await request(customer, orderURL(firstOrder))).order;
    assert.equal(order.status, status);
    assert.equal(order.paymentStatus, "UNPAID");
    assert.deepEqual(order.statusHistory.map((entry) => entry.toStatus), states.slice(0, index + 1));
    const dates = order.statusHistory.map((entry) => Date.parse(entry.createdAt));
    assert.ok(dates.every((date, i) => i === 0 || dates[i - 1] <= date));
  }
  const before = (await request(admin, "/api/admin/dashboard")).totalRevenue;
  await request(admin, adminOrder(firstOrder), "PATCH", { confirmCodPayment: true });
  const paid = (await request(customer, orderURL(firstOrder))).order;
  assert.equal(paid.paymentStatus, "PAID");
  const after = (await request(admin, "/api/admin/dashboard")).totalRevenue;
  assert.equal(after - before, paid.totalAmount);
});

await check("K24 delivered buyer, validation, upsert, rating and moderation visibility", async () => {
  const review = { productId: product.id, title: "Fixture title", comment: "Synthetic review for Phase 03", rating: 4 };
  await request(other, "/api/reviews", "POST", review, 403);
  await request(customer, "/api/reviews", "POST", { ...review, rating: 6 }, 400);
  const created = await request(customer, "/api/reviews", "POST", review, 201);
  const read = () => request(guest, "/api/storefront/products/" + product.slug).then((body) => body.product);
  assert.equal((await read()).ratingAvg, 4);
  const again = await request(customer, "/api/reviews", "POST", { ...review, rating: 5 }, 201);
  assert.equal(again.review.id, created.review.id);
  assert.equal((await read()).ratingAvg, 5);
  assert.equal((await read()).ratingCount, 1);
  const route = "/api/admin/reviews/" + created.review.id;
  await request(admin, route, "PATCH", { status: "HIDDEN" });
  const hidden = await read();
  assert.equal(hidden.ratingCount, 0);
  assert.equal(hidden.ratingAvg, 0);
  assert.equal(hidden.reviews.length, 0);
  await request(admin, route, "PATCH", { status: "PUBLISHED" });
  assert.equal((await read()).ratingCount, 1);
});

await check("E2E3 cancellation, stock debit and restoration once, one use of fixture coupon", async () => {
  const code = "P03" + runId.toUpperCase();
  const { coupon } = await request(admin, "/api/admin/coupons", "POST", {
    code, type: "FIXED", value: 12000, usageLimit: 3,
    startsAt: new Date(Date.now() - 3600000).toISOString(), expiresAt: new Date(Date.now() + 86400000).toISOString(),
  }, 201);
  const before = await readStock();
  const { order, payload, quote } = await buy(customer, variant, buyer.email, code);
  assert.equal(quote.discountAmount, 12000);
  assert.equal(await readStock(), before - 1);
  const replay = await request(customer, "/api/orders", "POST", payload);
  assert.equal(replay.order.id, order.id);
  assert.equal(await readStock(), before - 1);
  const cancel = orderURL(order) + "/cancel";
  await request(customer, cancel, "POST");
  assert.equal(await readStock(), before);
  const repeated = await customer(cancel, { method: "POST" });
  assert.ok([200, 400, 409].includes(repeated.status));
  assert.equal(await readStock(), before);
  const history = (await request(customer, "/api/orders")).orders;
  assert.deepEqual(history.map((entry) => entry.id), [order.id, firstOrder.id]);
  assert.equal(history[0].status, "CANCELLED");
  const coupons = (await request(admin, "/api/admin/coupons")).coupons;
  assert.equal(coupons.find((entry) => entry.id === coupon.id).usedCount, 1);
  await request(admin, "/api/admin/coupons/" + coupon.id, "PATCH", { isActive: false });
});

await check("A12 search, session invalidation on lock and successful re-login after unlock", async () => {
  const results = (await request(admin, "/api/admin/customers?q=" + encodeURIComponent(outsider.email))).users;
  assert.equal(results.length, 1);
  const route = "/api/admin/customers/" + results[0].id;
  assert.equal((await request(admin, route, "PATCH", { isLocked: true })).user.isLocked, true);
  await notice(other, "/api/account/overview", 401);
  await notice(other, "/api/wishlist?requireAuth=true", 401);
  assert.equal((await request(admin, route, "PATCH", { isLocked: false })).user.isLocked, false);
  await signIn(other, outsider);
});

await check("K21 historical line remains after soft delete and stores original price and image", async () => {
  await request(admin, "/api/admin/products/" + product.id, "DELETE");
  await notice(guest, "/api/storefront/products/" + product.slug, 404);
  const snapshot = (await request(customer, orderURL(firstOrder))).order.items[0];
  assert.equal(snapshot.productImage, image);
  assert.equal(snapshot.productName, product.name);
  assert.equal(snapshot.unitPrice, 240000);
  assert.equal((await guest(snapshot.productImage)).status, 200);
});
done();
