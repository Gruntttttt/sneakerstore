-- Keep the CASE rules in sync with getEffectivePrice; contract tests compare both paths.
CREATE VIEW "catalog_product_prices" AS
SELECT p.id AS "productId",
       COALESCE(v."stockMin", v."activeMin", fallback.price) AS "catalogPrice",
       COALESCE(v."stockMax", v."activeMax", fallback.price) > COALESCE(v."stockMin", v."activeMin", fallback.price) AS "catalogPriceVaries"
FROM "products" p
CROSS JOIN LATERAL (
    SELECT CASE WHEN p."salePrice" > 0 AND p."salePrice" < p."basePrice"
                THEN p."salePrice" ELSE p."basePrice" END AS price
) fallback
LEFT JOIN LATERAL (
    SELECT MIN(priced.amount) FILTER (WHERE priced.stock > 0) AS "stockMin",
           MAX(priced.amount) FILTER (WHERE priced.stock > 0) AS "stockMax",
           MIN(priced.amount) AS "activeMin",
           MAX(priced.amount) AS "activeMax"
    FROM (
        SELECT pv.stock, CASE WHEN pv."priceOverride" > 0 THEN pv."priceOverride" ELSE fallback.price END AS amount
        FROM "product_variants" pv
        WHERE pv."productId" = p.id AND pv."isActive"
    ) priced
) v ON true;
