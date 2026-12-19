SELECT 'role.'||rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole
FROM pg_roles WHERE rolname IN ('ss_owner','ss_app','ss_readonly') ORDER BY rolname;
SELECT 'object_owner',tableowner FROM pg_tables WHERE schemaname='public' AND tablename='orders';
SELECT 'permissions_verified',
  (SELECT count(*)=3 FROM pg_roles WHERE rolname IN ('ss_owner','ss_app','ss_readonly')
    AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
    AND rolcanlogin=(rolname<>'ss_readonly'))
  AND has_table_privilege('ss_app','public.orders','SELECT,INSERT,UPDATE,DELETE')
  AND has_table_privilege('ss_app','public.catalog_product_prices','SELECT')
  AND NOT has_schema_privilege('ss_app','public','CREATE')
  AND NOT has_table_privilege('ss_app','public._prisma_migrations','SELECT')
  AND has_table_privilege('ss_readonly','public.orders','SELECT')
  AND NOT has_table_privilege('ss_readonly','public.orders','UPDATE')
  AND (SELECT tableowner='ss_owner' FROM pg_tables WHERE schemaname='public' AND tablename='orders');
DO $check$
BEGIN
  UPDATE public.product_variants SET stock=-1 WHERE id='live-40';
  RAISE EXCEPTION 'negative stock was allowed';
EXCEPTION WHEN check_violation THEN
  IF SQLERRM NOT LIKE '%product_variants_stock_nonnegative%' THEN RAISE; END IF;
END;
$check$;
SELECT 'stock_write_guard', stock=9 FROM public.product_variants WHERE id='live-40';
