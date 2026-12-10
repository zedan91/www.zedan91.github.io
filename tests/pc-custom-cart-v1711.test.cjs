'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const custom=require('../assets/js/azobss-custom-pc-v1707'),builder=require('../assets/js/azobss-pc-builder-v1546'),compat=require('../assets/js/azobss-pc-compatibility');
const pub=require('../PC-Build/viewnet-storefront-v1526.json');
const html=fs.readFileSync(path.join(__dirname,'../PC-Build/Build-Sendiri/index.html'),'utf8');
const templates=JSON.parse(html.match(/const BUILDER_TEMPLATES=(\[.*?\]);/)[1]);
const profiles=custom.resolve(builder.catalog(pub.products,templates),pub.latestSourceDate,compat);
const ready=profiles.filter(p=>p.ready);
test('each available Custom PC adds every real catalogue variant at the selected quantity and price',()=>{
 assert.ok(ready.length>0);
 for(const profile of ready){
  const {items,selection}=custom.prepareCart(profile,[]);
  assert.equal(items.length,profile.entries.length);
  assert.equal(items.reduce((sum,p)=>sum+p.qty*p.unitPrice,0),profile.total);
  assert.deepEqual(custom.selectCheckoutItems(items,selection),items);
  assert.ok(items.every(p=>p.requiresConfirmation&&p.itemType==='hardware'&&!Object.hasOwn(p,'sourcePrice')));
 }
});
test('existing cart is preserved; Buy Now selects only this build and quantities, even for overlapping models',()=>{
 const p=ready[0],id=p.entries[0].p.id;
 const original=[{productId:'unrelated',qty:3},{productId:id,qty:4,techPayments:{pending:1}}];
 const copy=JSON.stringify(original);
 const {items,selection}=custom.prepareCart(p,original);
 assert.equal(JSON.stringify(original),copy);
 assert.equal(items.find(x=>x.productId===id).qty,4+p.entries[0].qty);
 assert.deepEqual(items.find(x=>x.productId===id).techPayments,{pending:1});
 const chosen=custom.selectCheckoutItems(items,selection);
 assert.ok(!chosen.some(x=>x.productId==='unrelated'));
 assert.equal(chosen.find(x=>x.productId===id).qty,p.entries[0].qty);
});
test('invalid, missing or incomplete selection fails closed, never checks out entire cart',()=>{
 const p=ready[0],{items,selection}=custom.prepareCart(p,[]);
 for(const invalid of [[],{},null,[[selection[0][0],0]],[[selection[0][0],21]],[[selection[0][0],1.1]],[selection[0],selection[0]],[['unrelated',1]]])assert.throws(()=>custom.selectCheckoutItems(items,invalid));
 assert.throws(()=>custom.selectCheckoutItems(items.slice(1),selection));
 assert.throws(()=>custom.selectCheckoutItems(items.map((x,i)=>i===0?{...x,qty:0}:x),selection));
});
test('limits reject entire addition and do not mutate cart or silently truncate quantities',()=>{
 const p=ready[0],existing=[{productId:p.entries[0].p.id,qty:20}],copy=JSON.stringify(existing);
 assert.throws(()=>custom.prepareCart(p,existing));assert.equal(JSON.stringify(existing),copy);
 assert.throws(()=>custom.prepareCart(p,Array.from({length:24},(_,i)=>({productId:'existing-'+i,qty:1}))));
 assert.throws(()=>custom.prepareCart({...p,ready:false},[]));
});
test('selection is carried across the existing checkout route and revalidated after auth and pending-order refresh',()=>{
 const shop=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-pc-shop-v1487.js'),'utf8');
 const checkout=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-checkout.js'),'utf8');
 assert.match(html,/data-custom-cart.*Add to Cart.*data-custom-buy.*Buy Now.*data-custom-profile.*Customize PC/);
 assert.match(html,/hub\.saveTech\(result\.items\)/);
 assert.match(html,/url\.searchParams\.set\('custom',JSON\.stringify\(result\.selection\)\)/);
 assert.match(checkout,/validateSelection\(JSON\.parse\(params\.get\('custom'\)\)\)/);
 assert.match(checkout,/azobssPcRequestQuote\(selection\)/);
 const flow=shop.slice(shop.indexOf('async function openCheckout('),shop.indexOf('function removeSubmittedItems'));
 assert.ok(flow.indexOf('refreshTechCheckouts')<flow.indexOf('selectCheckoutItems'));
 assert.match(flow,/customSelection!==null\?window\.AZOBSSCustomPC1707\.selectCheckoutItems\(cart,customSelection\)/);
 assert.match(flow,/openDeliveryCheckout\(\{newRequest:true,directCheckout/);
});
