BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_export_snapshot();
SELECT key, value FROM (
  SELECT 'postgres_version_num' AS key, current_setting('server_version_num') AS value
  UNION ALL SELECT 'db_snapshot_utc', to_char(transaction_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  UNION ALL SELECT 'tables', count(*)::text FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'
  UNION ALL SELECT 'migrations', count(*)::text FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
  UNION ALL SELECT 'catalog_view', (to_regclass('public.catalog_product_prices') IS NOT NULL)::text
  UNION ALL SELECT 'checkout_fingerprint', EXISTS(
    SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='checkoutFingerprint'
  )::text
  UNION ALL SELECT 'stock_check', EXISTS(
    SELECT FROM pg_constraint WHERE conrelid='public.product_variants'::regclass AND conname='product_variants_stock_nonnegative'
  )::text
  UNION ALL SELECT 'users', count(*)::text FROM public.users
  UNION ALL SELECT 'admins', count(*)::text FROM public.users WHERE role='ADMIN'
  UNION ALL SELECT 'addresses', count(*)::text FROM public.addresses
  UNION ALL SELECT 'products', count(*)::text FROM public.products
  UNION ALL SELECT 'products_deleted', count(*)::text FROM public.products WHERE "deletedAt" IS NOT NULL
  UNION ALL SELECT 'variants', count(*)::text FROM public.product_variants
  UNION ALL SELECT 'stock_units', COALESCE(sum(stock),0)::text FROM public.product_variants
  UNION ALL SELECT 'orders', count(*)::text FROM public.orders
  UNION ALL SELECT 'cod_paid', count(*)::text FROM public.orders WHERE "paymentMethod"='COD' AND "paymentStatus"='PAID'
  UNION ALL SELECT 'cod_unpaid', count(*)::text FROM public.orders WHERE "paymentMethod"='COD' AND "paymentStatus"='UNPAID' AND status<>'CANCELLED'
  UNION ALL SELECT 'orders_cancelled', count(*)::text FROM public.orders WHERE status='CANCELLED'
  UNION ALL SELECT 'order_items', count(*)::text FROM public.order_items
  UNION ALL SELECT 'payments', count(*)::text FROM public.payments
  UNION ALL SELECT 'coupons', count(*)::text FROM public.coupons
  UNION ALL SELECT 'coupon_usages', count(*)::text FROM public.coupon_usages
  UNION ALL SELECT 'reviews', count(*)::text FROM public.reviews
  UNION ALL SELECT 'wishlists', count(*)::text FROM public.wishlists
  UNION ALL SELECT 'banners', count(*)::text FROM public.banners
  UNION ALL SELECT 'store_settings', count(*)::text FROM public.store_settings
  UNION ALL SELECT 'order_keys', count(*)::text FROM public.orders WHERE "idempotencyKey" IS NOT NULL
) AS counts ORDER BY key;
SELECT 'migration', migration_name FROM public._prisma_migrations
WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;
SELECT to_regclass('public.catalog_product_prices') IS NOT NULL AS has_catalog \gset
\if :has_catalog
SELECT 'catalog_price_rows', count(*) FROM public.catalog_product_prices;
SELECT 'catalog_min_price', COALESCE(min("catalogPrice"),0) FROM public.catalog_product_prices;
\endif
SELECT EXISTS(
  SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='checkoutFingerprint'
) AS has_fingerprint \gset
\if :has_fingerprint
SELECT 'order_fingerprints', count(*) FROM public.orders WHERE "checkoutFingerprint" IS NOT NULL;
\endif
WITH urls AS (
  SELECT url FROM public.product_images
  UNION ALL SELECT "productImage" FROM public.order_items
  UNION ALL SELECT "imageUrl" FROM public.banners
  UNION ALL SELECT "imageUrl" FROM public.categories
  UNION ALL SELECT "logoUrl" FROM public.brands
  UNION ALL SELECT "avatarUrl" FROM public.users
)
SELECT 'upload_ref', substring(url FROM 10) FROM urls
WHERE url ~ '^/uploads/[a-zA-Z0-9_][a-zA-Z0-9_.-]*$'
UNION ALL
SELECT 'invalid_upload_ref_count', count(*)::text FROM urls
WHERE url LIKE '/uploads/%' AND url !~ '^/uploads/[a-zA-Z0-9_][a-zA-Z0-9_.-]*$';
SELECT 'T16_SNAPSHOT_READY';
