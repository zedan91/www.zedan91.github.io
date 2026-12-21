'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const custom=require('../assets/js/azobss-custom-pc-v1707');
const {catalog}=require('./fixtures/custom-pc-catalog.cjs');
const {customerDocument}=require('../lib/azobss-pc-documents-v1541');
const resolvePart=part=>{
 const p=catalog.find(x=>x.id===part.productId);
 if(!p||p.sourceStatus!=='verified'||p.snapshotCheckedAt.slice(0,10)!==p.sourceLatestDate)return null;
 return {name:p.name,category:p.category,unitPrice:p.snapshotSellingPrice,unitCost:100,priceCheckedAt:p.snapshotCheckedAt};
};
test('backend reconstructs every package using actual canonical catalogue, ignoring forged price or BOM',()=>{
 for(const p of custom.profiles){
  const item=custom.resolveBundle({productId:custom.bundleId(p.id),qty:2,unitPrice:1,bundleComponents:[]},resolvePart);
  const missing=custom.bundleParts(p).filter(part=>!resolvePart(part));
  if(missing.length){assert.equal(item,null,p.id+' must reject missing or unverified parts');continue;}
  assert.ok(item,p.id);assert.equal(item.qty,2);assert.equal(item.bundleComponents.length,p.parts.length);
  assert.equal(item.unitPrice,item.bundleComponents.reduce((s,c)=>s+c.unitPrice*c.qty,0));
  assert.equal(item.unitCost,p.parts.reduce((s,c)=>s+(c[3]||1)*100,0));
  assert.ok(item.bundleComponents.every(c=>!Object.hasOwn(c,'unitCost')));
  assert.equal(item.itemType,'pc-build');
 }
});
test('unknown ID, unavailable component, invalid quantity and stale component all fail closed',()=>{
 const p=custom.profiles[0],id=custom.bundleId(p.id);
 assert.equal(custom.resolveBundle({productId:id,qty:1},()=>null),null);
 for(const qty of [0,1.5,21,'bad',-1])assert.equal(custom.resolveBundle({productId:id,qty},resolvePart),null);
 assert.equal(custom.resolveBundle({productId:'CUSTOM-PC-forged',qty:1},resolvePart),null);
 assert.equal(custom.resolveBundle({productId:id,qty:1},part=>part.productId===custom.bundleParts(p)[0].productId?null:resolvePart(part)),null);
});
test('component limit includes overlapping packages and standalone products',()=>{
 const p=custom.profiles[0],item=custom.resolveBundle({productId:custom.bundleId(p.id),qty:custom.maxBundleQty(p)},resolvePart);
 assert.ok(custom.withinComponentLimits([item]));
 const ram=item.bundleComponents.find(c=>c.qty>1);
 assert.equal(custom.withinComponentLimits([item,{productId:ram.productId,qty:1}]),false);
});
test('unknown costs do not produce a partial profit',()=>{
 const p=custom.profiles[0],item=custom.resolveBundle({productId:custom.bundleId(p.id),qty:1},part=>({...resolvePart(part),unitCost:0}));
 assert.equal(item.unitCost,0);assert.equal(item.unitCostVerified,false);
});
test('invoice and receipt price a package once, with the component list under its name',()=>{
 const item=custom.resolveBundle({productId:custom.bundleId(custom.profiles[0].id),qty:2},resolvePart);
 const total=item.unitPrice*item.qty;
 const row={orderId:'AZO-2026-000001',invoiceNo:'AZI-2026-000001',receiptNo:'AZR-2026-000001',priceConfirmed:true,directCheckout:true,paymentStatus:'paid',confirmedTotal:total,confirmedItemTotal:total,items:[{...item,confirmedUnitPrice:item.unitPrice}],createdAtMs:Date.now()};
 for(const kind of ['invoice','receipt']){
  const doc=customerDocument(row,kind);
  assert.equal(doc.items.length,1);assert.equal(doc.pdf.items.length,1);
  assert.equal(doc.pdf.items[0].amount,total);assert.match(doc.pdf.items[0].name,/Custom PC/);
  assert.ok(doc.pdf.items[0].name.includes(item.specs[0]));assert.ok(!JSON.stringify(doc).includes('unitCost'));
 }
});

test('actual order endpoint saves one package, recalculates prices and rejects missing parts',async()=>{
 const os=require('node:os'),{createPcShopRuntime}=require('../lib/azobss-pc-shop-runtime');
 const source=fs.readFileSync(require.resolve('./pc-request-flow-v1530.test.cjs'),'utf8');
 const code=source.slice(source.indexOf('function fixture(){'),source.indexOf("\ntest('"));
 const fixture=Function('fs','path','os','assert','createPcShopRuntime','return ('+code+')')(fs,path,os,assert,createPcShopRuntime);
 const id=custom.bundleId('gaming-radeon-mid'),preset=custom.bundleProfile(id);
 const parts=custom.bundleParts(preset);
 const products=catalog.filter(p=>parts.some(c=>c.productId===p.id));
 const expected=custom.resolveBundle({productId:id,qty:2},resolvePart);
 const f=fixture(undefined,undefined,products);
 try{
  const r=await f.createCurrent({items:[{productId:id,qty:2,unitPrice:1,bundleComponents:[]}]});
  assert.equal(r.status,201,JSON.stringify(r.body));
  assert.equal(r.body.order.items.length,1);
  assert.equal(r.body.order.items[0].qty,2);
  assert.equal(r.body.order.referenceSubtotal,expected.unitPrice*2);
  assert.equal(r.body.order.items[0].bundleComponents.length,parts.length);
  assert.ok(!JSON.stringify(r.body).includes('unitCost'));
  const stored=f.row(r.body.order.orderId);assert.equal(stored.items.length,1);
  const q=await f.call('POST','/api/pc-shop/orders',{action:'price-checkout',items:[{productId:id,qty:1}]});
  assert.equal(q.status,200,JSON.stringify(q.body));assert.equal(q.body.items.length,1);assert.equal(q.body.subtotal,expected.unitPrice);
 }finally{f.close();}
 const missing=fixture(undefined,undefined,products.slice(1));
 try{
  const r=await missing.call('POST','/api/pc-shop/orders',{action:'price-checkout',items:[{productId:id,qty:1}]});
  assert.equal(r.status,409);assert.equal(r.body.unavailableItems[0].productId,id);
 }finally{missing.close();}
 const tuned=custom.bundleId('gaming-budget')+'~r1.s1.w1.m1.k1.p1';
 const configured=custom.bundleProfile(tuned);
 const packageParts=custom.bundleParts(configured);
 const optionProducts=catalog.filter(p=>packageParts.some(part=>part.productId===p.id));
 const optionFixture=fixture(undefined,undefined,optionProducts);
 try{
  const call=productId=>optionFixture.call('POST','/api/pc-shop/orders',{action:'price-checkout',items:[{productId,qty:1,unitPrice:1}]});
  const q=await call(tuned);
  assert.equal(q.status,200,JSON.stringify(q.body));
  assert.equal(q.body.items.length,1);
  const canonical=packageParts.reduce((sum,part)=>sum+resolvePart(part).unitPrice*part.qty,0);
  assert.equal(q.body.subtotal,canonical);
  assert.equal(q.body.delivery.shippingParcels.length,2);
  assert.equal(q.body.delivery.shippingParcels.reduce((n,parcel)=>n+parcel.itemCount,0),4);
  for(const invalid of [tuned+'.m2',custom.bundleId('gaming-budget')+'~r2',custom.bundleId('gaming-budget')+'~m1.r1']){
   assert.equal((await call(invalid)).status,409);
  }
 }finally{optionFixture.close();}
});
test('cooler and chassis upgrades share a server-validated compatibility matrix',()=>{
 const office=custom.bundleId('office-multitask');
 const high=custom.bundleId('gaming-high');
 for(const invalid of [office+'~c2',office+'~h1.c2',high+'~h3',high+'~c5.h3']){
  assert.equal(custom.resolveBundle({productId:invalid,qty:1},resolvePart),null,invalid);
 }
 for(const [id,cooler,frame] of [
  [office+'~c1','VNP-1e2046384577--0','VNP-e181218c6fbc--0'],
  [office+'~c2.h1','VNP-069521532b9c--0','VNP-965ec680ad89--0'],
  [high+'~c4.h3','VNP-21d0c6b58a92--0','VNP-16e3f3a31894--0']
 ]){
  const item=custom.resolveBundle({productId:id,qty:1,unitPrice:1},resolvePart);
  assert.ok(item,id);assert.equal(item.bundleComponents.length,custom.bundleProfile(id.split('~')[0]).parts.length);
  assert.ok(item.bundleComponents.some(part=>part.productId===cooler));
  assert.ok(item.bundleComponents.some(part=>part.productId===frame));
  assert.equal(item.unitPrice,item.bundleComponents.reduce((total,part)=>total+part.unitPrice*part.qty,0));
  assert.equal(item.shippingExtras.length,0);
 }
});


test('recommended RAM preserves capacity and enforces cooler/case fit in checkout pricing',()=>{
 for(const id of ['office-basic~r3','gaming-budget~r5','gaming-x3d~r7.c4.h3','workstation-pro~r7','gaming-entry~r7','gaming-x3d~r7.r8']){
  assert.equal(custom.resolveBundle({productId:custom.bundleId(id),qty:1},resolvePart),null,id);
 }
 for(const [id,ram,qty] of [
  ['gaming-budget~r3','VNP-03a896d3b18b--0',2],
  ['gaming-entry~r5.c1','VNP-00e805235c88--0',2],
  ['gaming-x3d~r7','VNP-2a6a058e7ed7--0',1],
  ['gaming-x3d~r8.c4.h3','VNP-dc863194c8b0--0',2],
  ['workstation-pro~r11','VNP-478f8fb3fb4d--1',2]
 ]){
  const item=custom.resolveBundle({productId:custom.bundleId(id),qty:1,unitPrice:1},resolvePart);
  assert.ok(item,id);
  const memory=item.bundleComponents.filter(p=>p.productId===ram);
  assert.equal(memory.length,1,id);
  assert.equal(memory[0].qty,qty,id);
  assert.equal(item.unitPrice,item.bundleComponents.reduce((sum,p)=>sum+p.unitPrice*p.qty,0));
 }
});

test('checkout and order endpoints reject a previously quoted component in a saved set, then accept the verified set',async()=>{
 const os=require('node:os'),{createPcShopRuntime}=require('../lib/azobss-pc-shop-runtime');
 const source=fs.readFileSync(require.resolve('./pc-request-flow-v1530.test.cjs'),'utf8');
 const code=source.slice(source.indexOf('function fixture(){'),source.indexOf("\ntest('"));
 const fixture=Function('fs','path','os','assert','createPcShopRuntime','return ('+code+')')(fs,path,os,assert,createPcShopRuntime);
 const id=custom.bundleId('gaming-budget'),parts=custom.bundleParts(custom.bundleProfile(id));
 const verified=catalog.filter(p=>parts.some(c=>c.productId===p.id));
 const psu=parts.find(part=>part.cat==='psu').productId;
 const partial=verified.map(p=>p.id===psu?{...p,sourceStatus:'previous',snapshotCheckedAt:'2026-12-10T00:00:00+08:00'}:p);
 const unavailable=fixture(undefined,undefined,partial);
 try{
  const item={productId:id,qty:1,unitPrice:1};
  const estimate=await unavailable.call('POST','/api/pc-shop/orders',{action:'price-checkout',items:[item]});
  assert.equal(estimate.status,409);assert.equal(estimate.body.unavailableItems[0].productId,id);
  const pay=await unavailable.call('POST','/api/pc-shop/orders',{action:'pay-now',items:[item]});
  assert.equal(pay.status,409);
  const quote=await unavailable.createCurrent({items:[item]});
  assert.equal(quote.status,400);
  assert.equal([...unavailable.saved.keys()].filter(k=>k.startsWith('pcShopOrders/')).length,0);
 }finally{unavailable.close();}
 const available=fixture(undefined,undefined,verified);
 try{
  const estimate=await available.call('POST','/api/pc-shop/orders',{action:'price-checkout',items:[{productId:id,qty:1}]});
  assert.equal(estimate.status,200);
  assert.equal(estimate.body.subtotal,custom.resolveBundle({productId:id,qty:1},resolvePart).unitPrice);
 }finally{available.close();}
});

test('Creator Studio CPU revision cannot silently replace an older cart configuration',()=>{
 assert.equal(custom.bundleProfile('CUSTOM-PC-creator-studio'),null);
 assert.equal(custom.bundleProfile('CUSTOM-PC-creator-studio~r5'),null);
 const revised=custom.bundleProfile('CUSTOM-PC-creator-studio-9700x');
 assert.ok(revised);
 assert.equal(custom.bundleParts(revised).find(part=>part.cat==='amd-cpu').productId,'VNP-b31f65a284e4--0');
});