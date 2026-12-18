// Dedicated performance fixture for a disposable, migrated database.
export function fixtureSpec(datasetId, accountCount = 2, stock = 20) {
  if (!/^[a-z0-9][a-z0-9-]{7,23}$/.test(datasetId) ||
      !Number.isInteger(accountCount) || accountCount < 1 || accountCount > 5 ||
      !Number.isInteger(stock) || stock < 2 || stock > 100) {
    throw new Error("Expected an 8–24 character dataset ID, 1–5 accounts, and stock of 2–100");
  }
  const key = "perf-" + datasetId;
  return {
    datasetId, slug: key, productId: key + "-product", variantId: key + "-variant",
    brandId: key + "-brand", categoryId: key + "-category",
    sku: key.toUpperCase() + "-42", stock,
    accounts: Array.from({ length: accountCount }, (_, index) => ({
      id: key + "-user-" + (index + 1), cartId: key + "-cart-" + (index + 1),
      email: key + "-" + (index + 1) + "@example.invalid",
      name: "Performance fixture " + key + " " + (index + 1),
    })),
  };
}

export async function seedFixture(db, spec, passwordHashes) {
  if (passwordHashes.length !== spec.accounts.length ||
      passwordHashes.some((hash) => typeof hash !== "string" || !hash.startsWith("$argon2id$"))) {
    throw new Error("Each dedicated user needs an Argon2id password hash");
  }

  await db.transaction(async (tx) => {
    await tx.query('INSERT INTO brands (id, name, slug, "updatedAt") VALUES ($1,$2,$3,now())',
      [spec.brandId, "Synthetic performance brand", spec.slug]);
    await tx.query('INSERT INTO categories (id, name, slug, "updatedAt") VALUES ($1,$2,$3,now())',
      [spec.categoryId, "Synthetic performance category", spec.slug]);
    await tx.query(`INSERT INTO products (id, name, slug, "skuPrefix", description, "basePrice", "brandId", "categoryId", "updatedAt")
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())`,
      [spec.productId, "Synthetic performance product", spec.slug, spec.sku, "For isolated performance tests only",
        100000, spec.brandId, spec.categoryId]);
    await tx.query(`INSERT INTO product_variants (id, "productId", sku, size, color, stock, "updatedAt")
      VALUES ($1,$2,$3,'42','Fixture',$4,now())`, [spec.variantId, spec.productId, spec.sku, spec.stock]);

    for (const [index, account] of spec.accounts.entries()) {
      await tx.query(`INSERT INTO users (id,name,email,"passwordHash",role,"updatedAt")
        VALUES ($1,$2,$3,$4,'CUSTOMER',now())`, [account.id, account.name, account.email, passwordHashes[index]]);
      await tx.query('INSERT INTO carts (id,"userId","updatedAt") VALUES ($1,$2,now())', [account.cartId, account.id]);
    }
  });
}

export async function cleanupRun(db, spec, runId) {
  if (!/^[A-Za-z0-9_-]{8,48}$/.test(runId)) throw new Error("Invalid run ID");
  const pattern = "^k6-" + runId + "-[1-9][0-9]*-[0-9]+$";
  const datasetUsers = spec.accounts.map((entry) => entry.id);
  const datasetCarts = spec.accounts.map((entry) => entry.cartId);

  return db.transaction(async (tx) => {
    const fixture = await tx.query(`SELECT v.stock,p."soldCount" FROM product_variants v
      JOIN products p ON p.id=v."productId" WHERE v.id=$1 AND v.sku=$2 AND p.id=$3 AND p.slug=$4
      FOR UPDATE OF v,p`, [spec.variantId, spec.sku, spec.productId, spec.slug]);
    if (fixture.rows.length !== 1 || fixture.rows[0].stock !== spec.stock || fixture.rows[0].soldCount !== 0) {
      throw new Error("Fixture stock is not reconciled. Cancel and verify fixture orders first.");
    }

    const identity = await tx.query(`SELECT u.id,u.email,u.name,c.id AS "cartId" FROM users u JOIN carts c
      ON c."userId"=u.id WHERE u.id=ANY($1::text[]) AND u.role='CUSTOMER' AND c."guestToken" IS NULL FOR UPDATE OF u,c`, [datasetUsers]);
    if (identity.rows.length !== datasetUsers.length || identity.rows.some((row) => {
      const account = spec.accounts.find((entry) => entry.id === row.id);
      return row.email !== account.email || row.name !== account.name || row.cartId !== account.cartId;
    })) throw new Error("Fixture account/cart identity is not intact");

    const cartContents = await tx.query('SELECT "variantId" FROM cart_items WHERE "cartId"=ANY($1::text[]) FOR UPDATE',
      [datasetCarts]);
    if (cartContents.rows.some((row) => row.variantId !== spec.variantId)) {
      throw new Error("Fixture cart contains unrelated data; no changes made");
    }

    const orders = await tx.query(`SELECT id, status, "paymentStatus", "paymentMethod" FROM orders
      WHERE "userId"=ANY($1::text[]) AND note ~ $2 FOR UPDATE`, [datasetUsers, pattern]);
    for (const order of orders.rows) {
      if (order.status !== "CANCELLED" || order.paymentStatus !== "UNPAID" || order.paymentMethod !== "COD") {
        throw new Error("Cleanup only accepts cancelled, unpaid COD fixture orders");
      }
      const proof = await tx.query(`SELECT
        EXISTS (SELECT 1 FROM order_items WHERE "orderId"=$1) AS has_items,
        EXISTS (SELECT 1 FROM order_items WHERE "orderId"=$1 AND
          ("productId" IS DISTINCT FROM $2 OR "variantId" IS DISTINCT FROM $3 OR sku IS DISTINCT FROM $4)) AS foreign_items,
        EXISTS (SELECT 1 FROM payments WHERE "orderId"=$1 AND
          (provider<>'COD' OR status<>'UNPAID' OR "transactionId" IS NOT NULL OR "paidAt" IS NOT NULL)) AS unsafe_payments,
        EXISTS (SELECT 1 FROM coupon_usages WHERE "orderId"=$1) AS coupons,
        EXISTS (SELECT 1 FROM reviews WHERE "orderId"=$1) AS reviews`, [order.id, spec.productId, spec.variantId, spec.sku]);
      const related = proof.rows[0];
      if (!related.has_items || related.foreign_items || related.unsafe_payments || related.coupons || related.reviews) {
        throw new Error("Order has unrelated or unreconciled records; no changes made");
      }
    }

    const removedOrders = await tx.query('DELETE FROM orders WHERE id=ANY($1::text[])',
      [orders.rows.map((order) => order.id)]);
    const removedCartItems = await tx.query('DELETE FROM cart_items WHERE "cartId"=ANY($1::text[]) AND "variantId"=$2',
      [datasetCarts, spec.variantId]);
    return { orders: removedOrders.affectedRows, cartItems: removedCartItems.affectedRows };
  });
}
