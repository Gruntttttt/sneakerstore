import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "../../phase-03/test/chromium.mjs";

const buyerEmail="buyer@fixture.invalid";
const adminEmail="admin@fixture.invalid";
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
function client(origin) {
  const cookies=new Map();
  return async (route,options={})=>{
    const url=new URL(route,origin);
    assert.equal(url.origin,origin);
    const headers={cookie:[...cookies.values()].join("; ")};
    if(options.json) headers["content-type"]="application/json";
    const res=await fetch(url,{method:options.method??"GET",headers,
      body:options.json?JSON.stringify(options.json):options.body,redirect:"manual",signal:AbortSignal.timeout(8000)});
    for(const header of res.headers.getSetCookie()){
      const cookie=header.split(";")[0];
      cookies.set(cookie.slice(0,cookie.indexOf("=")),cookie);
    }
    assert.equal(res.status,options.code??200,(options.method??"GET")+" "+route);
    if(options.content==="bytes")return Buffer.from(await res.arrayBuffer());
    if(options.content==="text")return res.text();
    return res.json();
  };
}

export async function runBusiness({base,back,buyerPassword,adminPassword,evidence,mediaDir,imageHashes,localVersion}) {
  const buyer=client(base), admin=client(base), visitor=client(base), api=client(back);
  const results=[];
  async function check(name,callback){
    const start=Date.now();
    try {
      await callback();
      results.push("PASS "+name+" ms="+(Date.now()-start));
    } catch(error) {
      results.push("FAIL "+name+" "+error.message);
      throw error;
    } finally {writeFileSync(path.join(evidence,"business.log"),results.join("\n")+"\n");}
  }
  const logIn=(session,email,password)=>session("/api/auth/login",{method:"POST",json:{email,password}});
  await check("API and frontend restore endpoint readiness, seeded fixture customer and admin sign-in",async()=>{
    assert.ok((await api("/api/health")).database==="up");
    assert.equal((await api("/api/health/live")).version,localVersion);
    assert.equal((await visitor("/frontend-health")).version,localVersion);
    assert.equal((await logIn(buyer,buyerEmail,buyerPassword)).user.id,"buyer");
    assert.equal((await logIn(admin,adminEmail,adminPassword)).user.role,"ADMIN");
    await visitor("/api/admin/dashboard",{code:401});
    await buyer("/api/admin/dashboard",{code:403});
  });
  await check("customer profile, default address and wishlist restored",async()=>{
    assert.equal((await buyer("/api/account/overview")).user.name,"Phase04 Buyer");
    const {addresses}=await buyer("/api/account/addresses");
    assert.equal(addresses.length,1);
    assert.equal(addresses[0].id,"address");
    assert.equal(addresses[0].isDefault,true);
    assert.deepEqual((await buyer("/api/wishlist")).productIds,["live"]);
  });
  await check("catalog effective price, SKU, stock and published review on restored product",async()=>{
    const {products}=await visitor("/api/products");
    assert.deepEqual(products.map(x=>x.id),["live"]);
    assert.equal(products[0].catalogPrice,275000);
    const {product}=await buyer("/api/storefront/products/fixture-active");
    assert.deepEqual(product.variants.map(({sku,size,color,stock,priceOverride})=>[sku,size,color,stock,priceOverride]),
      [["FIXTURE-SKU-40","40","Black",9,null],["FIXTURE-SKU-41","41","White",5,290000]]);
    assert.equal(product.ratingAvg,5);
    assert.equal(product.reviews[0].comment,"Recovery fixture review shown on the active product");
    await visitor("/api/storefront/products/recovery-hidden",{code:404});
    await visitor("/api/storefront/products/fixture-archived",{code:404});
  });
  await check("restored image bytes through frontend reverse proxy, including hidden/deleted and order snapshot",async()=>{
    assert.equal(Object.keys(imageHashes).length,8);
    for(const [file, hash] of Object.entries(imageHashes)) assert.equal(sha(await visitor("/uploads/"+file,{content:"bytes"})),hash,file);
    const home=await visitor("/api/storefront/home");
    assert.ok(home.heroBanners.some(b=>b.imageUrl==="/uploads/banner.jpg"));
    await visitor("/uploads/after-backup.jpg",{code:404,content:"text"});
  });
  await check("customer order history, timeline and separate COD delivery and collection",async()=>{
    const {orders}=await buyer("/api/orders");
    assert.deepEqual(orders.map(x=>x.id).sort(),["cancelled","paid","pending"]);
    const delivered=(await buyer("/api/orders/pending")).order;
    const paid=(await buyer("/api/orders/paid")).order;
    const cancelled=(await buyer("/api/orders/cancelled")).order;
    assert.equal(delivered.status,"DELIVERED");
    assert.equal(delivered.paymentStatus,"UNPAID");
    assert.equal(delivered.statusHistory[0].toStatus,"DELIVERED");
    assert.equal(paid.paymentStatus,"PAID");
    assert.equal(paid.payments[0].amount,250000);
    assert.equal(paid.items[0].productImage,"/uploads/order-snapshot.jpg");
    assert.equal(paid.items[0].productName,"Fixture archived product");
    assert.equal(cancelled.status,"CANCELLED");
    await visitor("/api/orders/paid",{code:401});
  });
  await check("admin dashboard, paid revenue, inventory, customers, coupon and order management",async()=>{
    const dash=await admin("/api/admin/dashboard");
    assert.equal(dash.totalRevenue,250000);
    assert.equal(dash.totalOrders,3);
    assert.equal(dash.ordersByStatus.DELIVERED,2);
    assert.equal(dash.ordersByPaymentStatus.PAID,1);
    const hidden=(await admin("/api/admin/products/inactive")).product;
    assert.equal(hidden.isActive,false);
    assert.equal(hidden.variants[0].stock,4);
    assert.equal((await admin("/api/admin/customers?q=Phase04")).users.length,2);
    const coupon=(await admin("/api/admin/coupons")).coupons.find(x=>x.code==="FIXTURE04");
    assert.equal(coupon.usedCount,1);
    assert.equal((await admin("/api/admin/orders")).orders.length,3);
  });
  await check("Chromium serves restored snapshot on catalog, customer order, dashboard and mobile detail",async()=>{
    const chrome=await chromium();
    const navigate=async (route)=>{
      await chrome.call("Page.navigate",{url:base+route});
      await chrome.wait("location.pathname === "+JSON.stringify(route)+" && document.readyState==='complete'","Recovery browser navigation "+route);
    };
    const browserLogin=async (email,password)=>assert.equal(await chrome.evaluate(async (data)=>{
      const response=await fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
      return response.status;
    },{email,password}),200);
    const shot=async (name,feature,viewport)=>{
      const {data}=await chrome.call("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
      writeFileSync(path.join(evidence,name+".png"),Buffer.from(data,"base64"));
      appendFileSync(path.join(evidence,"screenshots.tsv"),[name+".png",feature,viewport,new Date().toISOString()].join("\t")+"\n");
    };
    try {
      await navigate("/products");
      await chrome.text("Fixture active product");
      await chrome.wait("[...document.images].some(img=>img.src.endsWith('/uploads/active.jpg') && img.naturalWidth>0)","Restored catalog image");
      await shot("recovery-catalog","Catalog restored from encrypted backup","1280×800");
      await browserLogin(buyerEmail,buyerPassword);
      await navigate("/account/orders/paid");
      await chrome.text("Fixture archived product");
      await chrome.text("Đã thanh toán");
      await chrome.wait("[...document.images].some(img=>img.src.endsWith('/uploads/order-snapshot.jpg') && img.naturalWidth>0)","Old snapshot image");
      await shot("recovery-order","Historical order and snapshot image","1280×800");
      await browserLogin(adminEmail,adminPassword);
      await navigate("/admin");
      await chrome.text("250.000");
      await shot("recovery-dashboard","Recovered COD receipts, independent from delivery","1280×800");
      await chrome.resize(390,844);
      await navigate("/products/fixture-active");
      await chrome.text("Fixture active product");
      await shot("recovery-mobile","Restored product on mobile","390×844");
    } finally {chrome.close();}
  });
  await check("new COD quote and coupon, inventory debit once, W05 retry and one cancellation restock",async()=>{
    const stock=async()=>((await admin("/api/admin/products/live")).product.variants.find(x=>x.id==="live-41").stock);
    const before=await stock();
    assert.equal(before,5);
    await buyer("/api/cart",{method:"POST",code:201,json:{variantId:"live-41",quantity:1}});
    const {quote}=await buyer("/api/orders/quote",{method:"POST",json:{couponCode:"FIXTURE04"}});
    assert.equal(quote.lines[0].unitPrice,290000);
    assert.equal(quote.discountAmount,10000);
    assert.equal(quote.shippingFee,30000);
    const payload={receiverName:"Fixture receiver",receiverPhone:"0900000000",receiverEmail:buyerEmail,
      shippingAddress:"Duong fixture",ward:"Phuong fixture",province:"Tinh fixture",paymentMethod:"COD",
      couponCode:"FIXTURE04",quoteId:quote.quoteId,idempotencyKey:randomUUID()};
    const {order}=await buyer("/api/orders",{method:"POST",code:201,json:payload});
    assert.equal(order.totalAmount,quote.totalAmount);
    assert.equal(order.items[0].sku,"FIXTURE-SKU-41");
    assert.equal(await stock(),before-1);
    const replay=await buyer("/api/orders",{method:"POST",json:payload});
    assert.equal(replay.order.id,order.id);
    assert.equal(replay.deduplicated,true);
    assert.equal(await stock(),before-1);
    const newOrder=(await buyer("/api/orders/"+order.id)).order;
    assert.equal(newOrder.payments.length,1);
    assert.equal((await buyer("/api/orders")).orders.length,4);
    await buyer("/api/orders/"+order.id+"/cancel",{method:"POST"});
    assert.equal(await stock(),before);
    const second=await fetch(base+"/api/health");
    assert.ok(second.ok);
    const final=(await buyer("/api/orders/"+order.id)).order;
    assert.equal(final.status,"CANCELLED");
    await buyer("/api/orders/"+order.id+"/cancel",{method:"POST",code:400});
    assert.equal(await stock(),before);
    const coupon=(await admin("/api/admin/coupons")).coupons.find(x=>x.code==="FIXTURE04");
    assert.equal(coupon.usedCount,2);
    assert.equal((await admin("/api/admin/dashboard")).totalRevenue,250000);
  });
  await check("admin uploads new image to recovered writable mount, reverse proxy reads identical bytes",async()=>{
    const form=new FormData();
    form.append("file",new Blob([readFileSync(path.join(mediaDir,"active.jpg"))],{type:"image/jpeg"}),"phase05-new.jpg");
    const data=await admin("/api/upload",{method:"POST",body:form,code:201});
    assert.match(data.url,/^\/uploads\/[0-9]+-[0-9a-f]+\.(?:jpe?g|png|webp)$/);
    const file=readFileSync(path.join(mediaDir,path.posix.basename(data.url)));
    assert.equal(sha(await visitor(data.url,{content:"bytes"})),sha(file));
  });
  return results;
}

export async function negativeBusinessSmoke(base) {
  const check=client(base);
  assert.equal((await check("/api/health")).database,"up");
  try {
    const {products}=await check("/api/products");
    assert.ok(products.some(x=>x.id==="intentional-negative-control"));
    return false;
  } catch(error) {
    return error instanceof assert.AssertionError;
  }
}
