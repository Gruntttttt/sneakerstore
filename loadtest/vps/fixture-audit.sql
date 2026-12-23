-- Run with a read-only PostgreSQL role and -v fixture_user_id=... -v fixture_sku=... -v run_tag=...
-- The output excludes IDs, contact fields, session tokens and order contents.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '2s';

WITH
  fixture_user AS (
    SELECT id, role::text, "isLocked" FROM users WHERE id = :'fixture_user_id'
  ),
  fixture_variant AS (
    SELECT v.id, v.stock, v."isActive" AS variant_active,
           p."isActive" AND p."deletedAt" IS NULL AS product_active, p."soldCount"
    FROM product_variants v JOIN products p ON p.id = v."productId"
    WHERE v.sku = :'fixture_sku'
  ),
  cart_refs AS (
    SELECT c."userId", i.quantity, i."variantId"
    FROM cart_items i JOIN carts c ON c.id = i."cartId"
    WHERE c."userId" = :'fixture_user_id'
       OR i."variantId" IN (SELECT id FROM fixture_variant)
  ),
  order_refs AS (
    SELECT DISTINCT o.id, o."userId", o.status::text, o."paymentMethod"::text,
                    o."paymentStatus"::text, o.note = :'run_tag' AS has_run_tag
    FROM orders o JOIN order_items i ON i."orderId" = o.id
    WHERE o."userId" = :'fixture_user_id'
       OR i."variantId" IN (SELECT id FROM fixture_variant)
  )
SELECT json_build_object(
  'captured_at_utc', clock_timestamp() AT TIME ZONE 'UTC',
  'read_only', current_setting('transaction_read_only') = 'on',
  'customer_unlocked', COALESCE((SELECT role = 'CUSTOMER' AND NOT "isLocked" FROM fixture_user), false),
  'variant_found', EXISTS (SELECT 1 FROM fixture_variant),
  'stock', (SELECT stock FROM fixture_variant),
  'sold_count', (SELECT "soldCount" FROM fixture_variant),
  'product_active', (SELECT product_active FROM fixture_variant),
  'variant_active', (SELECT variant_active FROM fixture_variant),
  'fixture_cart_items', (SELECT count(*) FROM cart_refs WHERE "userId" = :'fixture_user_id'),
  'sku_in_other_carts', (SELECT count(*) FROM cart_refs WHERE "userId" IS DISTINCT FROM :'fixture_user_id'),
  'sku_or_fixture_noncancelled_orders', (SELECT count(*) FROM order_refs WHERE status <> 'CANCELLED'),
  'tagged_orders', (SELECT count(*) FROM order_refs WHERE has_run_tag),
  'tagged_cancelled_unpaid_cod', (
    SELECT count(*) FROM order_refs WHERE has_run_tag AND "userId" = :'fixture_user_id'
      AND status = 'CANCELLED' AND "paymentMethod" = 'COD' AND "paymentStatus" = 'UNPAID'
  )
);
ROLLBACK;
