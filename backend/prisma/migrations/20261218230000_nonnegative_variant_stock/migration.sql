-- Enforce the invariant on new writes without rewriting existing inventory.
ALTER TABLE "product_variants"
ADD CONSTRAINT "product_variants_stock_nonnegative" CHECK ("stock" >= 0) NOT VALID;
