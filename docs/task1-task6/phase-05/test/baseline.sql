BEGIN READ ONLY;
SELECT format('SELECT %L,count(*)::text FROM %I.%I', 'table.'||tablename,schemaname,tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename \gexec
SELECT 'registrations.migrations',count(*) FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;
SELECT 'migration.'||migration_name,checksum FROM public._prisma_migrations ORDER BY migration_name;
SELECT 'schema.indexes',count(*) FROM pg_indexes WHERE schemaname='public';
SELECT 'schema.foreign_keys',count(*) FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace;
SELECT 'schema.stock_check_validated',convalidated FROM pg_constraint
WHERE conrelid='public.product_variants'::regclass AND conname='product_variants_stock_nonnegative';
SELECT 'schema.stock_check_expression',pg_get_constraintdef(oid) FROM pg_constraint
WHERE conrelid='public.product_variants'::regclass AND conname='product_variants_stock_nonnegative';
SELECT 'schema.catalog_view_rows',count(*) FROM public.catalog_product_prices;
SELECT 'schema.catalog_active_price',"catalogPrice" FROM public.catalog_product_prices WHERE "productId"='live';
SELECT 'schema.fingerprints',count(*) FROM public.orders WHERE "checkoutFingerprint" IS NOT NULL;
SELECT 'schema.idempotency_keys',count(*) FROM public.orders WHERE "idempotencyKey" IS NOT NULL;
SELECT 'schema.known_fingerprint_key_pairs',count(*) FROM public.orders
WHERE (id='pending' AND "checkoutFingerprint"='fixture-fingerprint-pending' AND "idempotencyKey"='fixture-intent-pending')
   OR (id='paid' AND "checkoutFingerprint"='fixture-fingerprint-paid' AND "idempotencyKey"='fixture-intent-paid');
SELECT 'commerce.stock_total',sum(stock) FROM public.product_variants;
SELECT 'commerce.override_cents',max("priceOverride") FROM public.product_variants;
SELECT 'commerce.coupon_usage',count(*) FROM public.coupon_usages;
SELECT 'commerce.uncollected_delivered',count(*) FROM public.orders WHERE status='DELIVERED' AND "paymentStatus"='UNPAID';
SELECT 'commerce.cod_paid_total',coalesce(sum(p.amount),0) FROM public.payments p JOIN public.orders o ON o.id=p."orderId"
WHERE p.provider='COD' AND p.status='PAID' AND p."paidAt" IS NOT NULL AND o."paymentStatus"='PAID' AND o.status<>'CANCELLED';
SELECT 'commerce.cancelled',count(*) FROM public.orders WHERE status='CANCELLED';
SELECT 'commerce.active_products',count(*) FROM public.products WHERE "isActive" AND "deletedAt" IS NULL;
SELECT 'commerce.inactive_products',count(*) FROM public.products WHERE NOT "isActive" AND "deletedAt" IS NULL;
SELECT 'commerce.deleted_products',count(*) FROM public.products WHERE "deletedAt" IS NOT NULL;
SELECT 'dr.before_snapshot',count(*) FROM public.store_settings WHERE key='dr_before_snapshot';
SELECT 'dr.after_snapshot',count(*) FROM public.store_settings WHERE key='dr_after_snapshot';
ROLLBACK;
