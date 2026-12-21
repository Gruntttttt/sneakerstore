UPDATE orders SET status='DELIVERED' WHERE id='pending';
UPDATE order_status_history SET "toStatus"='DELIVERED' WHERE "orderId"='pending';
INSERT INTO products (id,name,slug,description,"basePrice","brandId","categoryId","isActive","updatedAt")
VALUES ('inactive','Recovery hidden product','recovery-hidden','Fixture',200000,'b','c',false,now());
INSERT INTO product_images (id,"productId",url,"isPrimary")
VALUES ('inactive-img','inactive','/uploads/inactive.jpg',true);
INSERT INTO product_variants (id,"productId",sku,size,color,stock,"updatedAt")
VALUES ('inactive-40','inactive','RECOVERY-HIDDEN-40','40','Black',4,now());
INSERT INTO reviews (id,"productId","userId","orderId",rating,comment,"updatedAt")
VALUES ('review-active','live','buyer','pending',5,'Recovery fixture review shown on the active product',now());
UPDATE products SET "ratingAvg"=5,"ratingCount"=1 WHERE id='live';
