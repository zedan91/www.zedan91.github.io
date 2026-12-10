'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {applyFeed,snapshot}=require('../scripts/sync-viewnet-pricelist.cjs');
const custom=require('../assets/js/azobss-custom-pc-v1707'),builder=require('../assets/js/azobss-pc-builder-v1546'),compat=require('../assets/js/azobss-pc-compatibility');
const base=require('../Upgrade-Parts/catalog-v1518.json'),pub=require('../PC-Build/viewnet-storefront-v1526.json');
const templates=JSON.parse(fs.readFileSync(path.join(__dirname,'../PC-Build/Build-Sendiri/index.html'),'utf8').match(/const BUILDER_TEMPLATES=(\[.*?\]);/)[1]);
const example=()=>({schema:'azobss-viewnet-price-feed-v1',supplier:'viewnet',currency:'MYR',status:'complete',sourceDate:base.latestSourceDate,sourceSha256:'a'.repeat(64),products:base.products.map(p=>({id:p.id,name:p.name,category:p.category,options:p.options.map(o=>({label:o.label,price:o.sourceStatus==='not_quoted'?null:o.price,sourceStatus:o.sourceStatus==='not_quoted'?'not_quoted':'verified'}))}))});
test('public snapshot exactly matches canonical and hides all unquoted rows',()=>{assert.deepEqual(snapshot(base),pub);assert.equal(pub.products.length+pub.withdrawnIds.length,base.products.flatMap(p=>p.options).length);for(const p of pub.products){assert.ok(!pub.withdrawnIds.includes(p.id));for(const k of ['cost','sourcePrice','unitCost','snapshotPrice','sourceLine'])assert.ok(!Object.hasOwn(p,k));}});
test('feed refuses partial, old, missing, private and variant reorder',()=>{for(const mutate of [f=>f.status='partial',f=>f.sourceDate='2020-01-01',f=>f.products.pop(),f=>f.products[0].options[0].cost=100,f=>f.products[0].options[0].label='wrong']){const f=example();mutate(f);assert.throws(()=>applyFeed(base,f));}});
test('complete feed retains IDs, accepts a price update, and is idempotent',()=>{const f=example();f.products[0].options[0].price+=2;const next=applyFeed(base,f);assert.equal(next.products[0].id,base.products[0].id);assert.equal(next.products[0].options[0].price,f.products[0].options[0].price);assert.equal(next.sourceFeed.status,'complete');assert.equal(applyFeed(next,f),next);});
test('custom profiles use verified exact IDs and dynamic totals, ordered by price',()=>{
 const resolve=products=>custom.resolve(builder.catalog(products,templates),pub.latestSourceDate,compat);
 const profiles=resolve(pub.products),ready=profiles.filter(p=>p.ready);
 assert.equal(profiles.length,16);
 assert.equal(ready.length,profiles.length);
 for(const p of ready){
  assert.equal(p.total,p.entries.reduce((n,e)=>n+e.p.price*e.qty,0));
  assert.deepEqual(p.check.errors,[]);
 }
 assert.deepEqual(ready.map(p=>p.total),ready.map(p=>p.total).sort((a,b)=>a-b));
 const initial=ready[0],id=initial.entries[0].p.id;
 const filtered=pub.products.filter(p=>p.id!==id);
 const unavailable=pub.products.map(p=>p.id===id?{...p,availability:'unavailable'}:p);
 for(const products of [filtered,unavailable])assert.equal(resolve(products).find(p=>p.id===initial.id).ready,false);
});
