// Runs on an in-memory PostgreSQL instance; DATABASE_URL is deliberately unused.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { isAbsolute, join } from "node:path";
import { cleanupRun, fixtureSpec, seedFixture } from "./performance.mjs";

const deps = process.env.FIXTURE_DEPS_DIR;
if (!deps || !isAbsolute(deps)) throw new Error("Set FIXTURE_DEPS_DIR to the isolated dependency directory");
const require = createRequire(join(deps, "package.json"));
const { PGlite } = require("@electric-sql/pglite");
const { hash, verify } = require("@node-rs/argon2");
const db = new PGlite();
const migrations = new URL("../../backend/prisma/migrations/", import.meta.url);

async function count(table) {
  return Number((await db.query("SELECT count(*) AS n FROM " + table)).rows[0].n);
}

async function testOrder(id, account, run, status, spec) {
  const note = "k6-" + run + "-1-0";
  await db.query(`INSERT INTO orders (id,"orderCode","userId","receiverName","receiverPhone","receiverEmail",
    "shippingAddress",ward,province,note,subtotal,"totalAmount",status,"updatedAt")
    VALUES ($1,$1,$2,'Synthetic receiver','0000000000','fixture@example.invalid','Fixture','Fixture','Fixture',
     $3,100000,100000,$4,now())`, [id, account.id, note, status]);
  await db.query(`INSERT INTO order_items (id,"orderId","productId","variantId","productName","brandName",
    sku,size,color,"unitPrice",quantity,"lineTotal") VALUES ($1,$2,$3,$4,'Synthetic','Synthetic',$5,'42',
    'Fixture',100000,1,100000)`, [id + "-item", id, spec.productId, spec.variantId, spec.sku]);
}

try {
  const directories = (await readdir(migrations, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  assert(directories.length > 0);
  for (const name of directories) {
    await db.exec(await readFile(new URL(name + "/migration.sql", migrations), "utf8"));
  }
  const spec = fixtureSpec("local-check", 2, 20);
  const other = fixtureSpec("other-check", 1, 12);
  const passwords = spec.accounts.map(() => randomBytes(24).toString("hex"));
  const hashes = await Promise.all(passwords.map((p) => hash(p, {
    memoryCost: 19456, timeCost: 2, outputLen: 32, parallelism: 1,
  })));
  await seedFixture(db, spec, hashes);
  await seedFixture(db, other, [hashes[0]]);
  await assert.rejects(seedFixture(db, spec, hashes));
  assert.equal(await count("users"), 3);
  assert.equal(await count("carts"), 3);
  const users = await db.query('SELECT id,"passwordHash" FROM users WHERE id=ANY($1::text[]) ORDER BY id',
    [spec.accounts.map((account) => account.id)]);
  assert(await verify(users.rows[0].passwordHash, passwords[0]));
  assert(!await verify(users.rows[0].passwordHash, passwords[1]));
  const run = "verify-run";
  await testOrder("target", spec.accounts[0], run, "PENDING", spec);
  await testOrder("other-run", spec.accounts[1], "verify-run-more", "CANCELLED", spec);
  await testOrder("other-dataset", other.accounts[0], run, "CANCELLED", other);
  await db.query(`INSERT INTO cart_items (id,"cartId","variantId",quantity,"updatedAt") VALUES
    ('target-cart',$1,$2,1,now()),('other-cart',$3,$4,1,now())`,
    [spec.accounts[1].cartId, spec.variantId, other.accounts[0].cartId, other.variantId]);
  await assert.rejects(cleanupRun(db, spec, run), /cancelled/);
  assert.equal(await count("orders"), 3);
  assert.equal(await count("cart_items"), 2);
  await db.query("UPDATE orders SET status='CANCELLED' WHERE id='target'");
  await db.query("UPDATE product_variants SET stock=19 WHERE id=$1", [spec.variantId]);
  await assert.rejects(cleanupRun(db, spec, run), /reconciled/);
  await db.query("UPDATE product_variants SET stock=20 WHERE id=$1", [spec.variantId]);
  assert.deepEqual(await cleanupRun(db, spec, run), { orders: 1, cartItems: 1 });
  assert.deepEqual(await cleanupRun(db, spec, run), { orders: 0, cartItems: 0 });
  assert.equal(await count("order_items"), 2);
  assert.equal(await count("cart_items"), 1);
  assert.equal(await count("users"), 3);
  assert.deepEqual((await db.query("SELECT id FROM orders ORDER BY id")).rows.map((o) => o.id), ["other-dataset","other-run"]);
  console.log("Fixture pass: real PostgreSQL schema, isolated accounts/carts, Argon2 verification, stock guard and exact run cleanup.");
} finally {
  await db.close();
}
