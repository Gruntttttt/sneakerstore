INSERT INTO users (id,name,email,"passwordHash",role,"avatarUrl","updatedAt") VALUES
 ('buyer','Phase04 Buyer','buyer@fixture.invalid','disabled-fixture-value','CUSTOMER','/uploads/avatar.jpg',now()),
 ('admin','Phase04 Admin','admin@fixture.invalid','disabled-fixture-value','ADMIN',NULL,now());
INSERT INTO addresses (id,"userId","receiverName",phone,street,ward,province,"isDefault","updatedAt")
 VALUES ('address','buyer','Fixture receiver','0900000000','Duong fixture','Phuong fixture','Tinh fixture',true,now());
INSERT INTO brands (id,name,slug,"logoUrl","updatedAt") VALUES ('b','Fixture brand','fixture-brand','/uploads/brand.jpg',now());
INSERT INTO categories (id,name,slug,"imageUrl","updatedAt") VALUES ('c','Fixture category','fixture-category','/uploads/category.jpg',now());
INSERT INTO products (id,name,slug,description,"basePrice","salePrice","brandId","categoryId","isActive","deletedAt","ratingAvg","ratingCount","updatedAt") VALUES
 ('live','Fixture active product','fixture-active','Fixture',300000,275000,'b','c',true,NULL,4,1,now()),
 ('gone','Fixture archived product','fixture-archived','Fixture',220000,NULL,'b','c',false,now(),0,0,now());
INSERT INTO product_variants (id,"productId",sku,size,color,stock,"priceOverride","updatedAt") VALUES
 ('live-40','live','FIXTURE-SKU-40','40','Black',9,NULL,now()),
 ('live-41','live','FIXTURE-SKU-41','41','White',5,290000,now()),
 ('gone-42','gone','FIXTURE-SKU-42','42','Black',0,NULL,now());
INSERT INTO product_images (id,"productId",url,"isPrimary") VALUES
 ('active-img','live','/uploads/active.jpg',true), ('archived-img','gone','/uploads/archived.jpg',true);
INSERT INTO coupons (id,code,type,value,"usageLimit","usedCount","startsAt","expiresAt","updatedAt")
 VALUES ('coupon','FIXTURE04','FIXED',10000,5,1,now()-interval '1 day',now()+interval '1 day',now());
INSERT INTO orders (id,"orderCode","idempotencyKey","checkoutFingerprint","userId","receiverName","receiverPhone","receiverEmail",
 "shippingAddress",ward,province,subtotal,"discountAmount","shippingFee","totalAmount","couponCode",status,"paymentStatus","updatedAt") VALUES
 ('pending','FIXTURE-PENDING','fixture-intent-pending','fixture-fingerprint-pending','buyer','Fixture receiver','0900000000','buyer@fixture.invalid','Duong fixture','Phuong fixture','Tinh fixture',275000,10000,30000,295000,'FIXTURE04','PENDING','UNPAID',now()),
 ('paid','FIXTURE-PAID','fixture-intent-paid','fixture-fingerprint-paid','buyer','Fixture receiver','0900000000','buyer@fixture.invalid','Duong fixture','Phuong fixture','Tinh fixture',220000,0,30000,250000,NULL,'DELIVERED','PAID',now()),
 ('cancelled','FIXTURE-CANCELLED',NULL,NULL,'buyer','Fixture receiver','0900000000','buyer@fixture.invalid','Duong fixture','Phuong fixture','Tinh fixture',275000,0,30000,305000,NULL,'CANCELLED','UNPAID',now());
INSERT INTO order_items (id,"orderId","productId","variantId","productName","brandName","productImage",sku,size,color,"unitPrice",quantity,"lineTotal") VALUES
 ('line-pending','pending','live','live-40','Fixture active product','Fixture brand','/uploads/active.jpg','FIXTURE-SKU-40','40','Black',275000,1,275000),
 ('line-paid','paid','gone','gone-42','Fixture archived product','Fixture brand','/uploads/order-snapshot.jpg','FIXTURE-SKU-42','42','Black',220000,1,220000),
 ('line-cancelled','cancelled','live','live-40','Fixture active product','Fixture brand','/uploads/active.jpg','FIXTURE-SKU-40','40','Black',275000,1,275000);
INSERT INTO payments (id,"orderId",provider,amount,status,"paidAt","updatedAt") VALUES
 ('pay-pending','pending','COD',295000,'UNPAID',NULL,now()),
 ('pay-paid','paid','COD',250000,'PAID',now(),now()),
 ('pay-cancelled','cancelled','COD',305000,'UNPAID',NULL,now());
INSERT INTO order_status_history (id,"orderId","toStatus") VALUES
 ('history-pending','pending','PENDING'),('history-paid','paid','DELIVERED'),('history-cancelled','cancelled','CANCELLED');
INSERT INTO coupon_usages (id,"couponId","userId","orderId","discountAmount") VALUES ('usage','coupon','buyer','pending',10000);
INSERT INTO wishlists (id,"userId","productId") VALUES ('wishlist','buyer','live');
INSERT INTO reviews (id,"productId","userId","orderId",rating,comment,"updatedAt")
 VALUES ('review','gone','buyer','paid',4,'Synthetic review',now());
INSERT INTO banners (id,title,"imageUrl","updatedAt") VALUES ('banner','Fixture banner','/uploads/banner.jpg',now());
INSERT INTO store_settings (id,key,value,"updatedAt") VALUES ('shipping','shipping_fee','30000',now());
