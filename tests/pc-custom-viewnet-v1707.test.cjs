'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {applyFeed,snapshot}=require('../scripts/sync-viewnet-pricelist.cjs');
const custom=require('../assets/js/azobss-custom-pc-v1707'),builder=require('../assets/js/azobss-pc-builder-v1546'),compat=require('../assets/js/azobss-pc-compatibility');
const base=require('../Upgrade-Parts/catalog-v1518.json'),pub=require('../PC-Build/viewnet-storefront-v1526.json');
const templates=JSON.parse(fs.readFileSync(path.join(__dirname,'../PC-Build/Build-Sendiri/index.html'),'utf8').match(/const BUILDER_TEMPLATES=(\[.*?\]);/)[1]);
const example=()=>({schema:'azobss-viewnet-price-feed-v1',supplier:'viewnet',currency:'MYR',status:'complete',sourceDate:base.latestSourceDate,sourceSha256:'a'.repeat(64),products:base.products.map(p=>({id:p.id,name:p.name,category:p.category,options:p.options.map(o=>({label:o.label,price:o.sourceStatus==='not_quoted'?null:o.price,sourceStatus:o.sourceStatus==='not_quoted'?'not_quoted':'verified'}))}))});
// Supplier availability changes. Derive the expected sellable profiles from the exact
// required component IDs and current source date, not a fixed count of 17.
const current=p=>p?.price>0&&String(p.priceCheckedAt||'').slice(0,10)===pub.latestSourceDate&&p.sourceStatus==='verified'&&p.availability!=='unavailable';
const rowsById=new Map(pub.products.map(p=>[p.id,p]));
const expectedReady=custom.profiles.filter(p=>custom.bundleParts(p).every(part=>current(rowsById.get(part.productId)))).map(p=>p.id).sort();
test('public snapshot exactly matches canonical and hides all unquoted rows',()=>{assert.deepEqual(snapshot(base),pub);assert.equal(pub.products.length+pub.withdrawnIds.length,base.products.flatMap(p=>p.options).length);for(const p of pub.products){assert.ok(!pub.withdrawnIds.includes(p.id));for(const k of ['cost','sourcePrice','unitCost','snapshotPrice','sourceLine'])assert.ok(!Object.hasOwn(p,k));}});
test('feed refuses partial, old, missing, private and variant reorder',()=>{for(const mutate of [f=>f.status='partial',f=>f.sourceDate='2020-01-01',f=>f.products.pop(),f=>f.products[0].options[0].cost=100,f=>f.products[0].options[0].label='wrong']){const f=example();mutate(f);assert.throws(()=>applyFeed(base,f));}});
test('complete feed retains IDs, accepts a price update, and is idempotent',()=>{const f=example();f.products[0].options[0].price+=2;const next=applyFeed(base,f);assert.equal(next.products[0].id,base.products[0].id);assert.equal(next.products[0].options[0].price,f.products[0].options[0].price);assert.equal(next.sourceFeed.status,'complete');assert.equal(applyFeed(next,f),next);});
test('custom profiles use verified exact IDs and dynamic totals, ordered by price',()=>{
 const resolve=products=>custom.resolve(builder.catalog(products,templates),pub.latestSourceDate,compat);
 const profiles=resolve(pub.products),ready=profiles.filter(p=>p.ready);
 assert.equal(profiles.length,17);
 assert.deepEqual(ready.map(p=>p.id).sort(),expectedReady);
 for(const p of profiles.filter(p=>!p.ready)){
  const missing=custom.bundleParts(p).filter(part=>!current(rowsById.get(part.productId))).map(part=>part.productId).sort();
  assert.ok(missing.length>0);
  assert.deepEqual([...p.missing].sort(),missing);
  assert.equal(p.total,null);
 }
 for(const p of ready){
  assert.equal(p.total,p.entries.reduce((n,e)=>n+e.p.price*e.qty,0));
  assert.deepEqual(p.check.errors,[]);
 }
 assert.deepEqual(ready.map(p=>p.total),ready.map(p=>p.total).sort((a,b)=>a-b));
 if(ready.length){
  const initial=ready[0],id=initial.entries[0].p.id;
  const filtered=pub.products.filter(p=>p.id!==id);
  const unavailable=pub.products.map(p=>p.id===id?{...p,availability:'unavailable'}:p);
  const historical=pub.products.map(p=>p.id===id?{...p,sourceStatus:'previous'}:p);
  for(const products of [filtered,unavailable,historical])assert.equal(resolve(products).find(p=>p.id===initial.id).ready,false);
 }
});
test('All derives ready Custom PC cards from current visible components and lists one price per set',()=>{
 const policy={ok:true,hiddenProductIds:[],hiddenStoreIds:[]};
 const cards=(live=[],visibility=policy)=>custom.storefrontRows(pub,live,visibility,builder,compat);
 const rows=cards();
 assert.deepEqual(rows.map(row=>row.id).sort(),expectedReady.map(custom.bundleId).sort());
 for(const row of rows){
  assert.equal(row.price,row.customProfile.total);
  assert.equal(row.category,'Custom PC');
 }
 const radeon=rows.find(row=>row.id==='CUSTOM-PC-gaming-radeon-mid');
 if(radeon){
  assert.match(radeon.specs.join(' '),/RX9070XT/);
  assert.match(radeon.image,/frame-4000d-v1716.webp$/);
 }
 const p=radeon||rows[0];
 if(p){
  const id=p.id,entry=p.customProfile.entries.find(e=>e.cat==='gpu')||p.customProfile.entries[0];
  const component=rowsById.get(entry.p.id);
  assert.ok(!cards([{...component,availability:'unavailable'}]).some(row=>row.id===id));
  assert.ok(!cards([],{...policy,hiddenProductIds:[component.sourceRecordId]}).some(row=>row.id===id));
  assert.equal(custom.profileVisible(p.customProfile,{...policy,hiddenProductIds:[id.toLowerCase()]}),false);
 }
 assert.deepEqual(cards([],{...policy,hiddenStoreIds:['viewnet']}),[]);
 assert.deepEqual(cards([],null),[]);
});
