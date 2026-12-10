'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {applyInput,applyVerificationReport,snapshot}=require('../scripts/sync-viewnet-pricelist.cjs');
const base=require('../Upgrade-Parts/catalog-v1518.json');
const report=()=>base.products.flatMap(p=>p.options.map((o,i)=>({id:`${p.id}--${i}`,status:o.sourceStatus==='previous'?'unverified':o.sourceStatus==='not_quoted'?'not_quoted':'verified',oldPrice:o.price||null,price:o.price||null,sourceDate:o.sourceDate||p.sourceDate||base.date})));
test('Drive verification array retains historical status, updates current prices, hides withdrawn variants, is idempotent',()=>{
 const r=report(),v=r.find(x=>x.status==='verified'),h=r.find(x=>x.status==='unverified'),w=r.find(x=>x.status==='verified'&&x!==v);
 v.price+=2;w.status='not_quoted';w.price=null;
 const next=applyInput(base,r),pub=snapshot(next);
 assert.equal(next.sourceFeed.status,'partial');
 assert.equal(pub.products.find(x=>x.id===v.id).price,v.price);
 assert.equal(pub.products.find(x=>x.id===h.id).sourceStatus,'previous');
 assert.equal(pub.products.find(x=>x.id===h.id).priceCheckedAt.slice(0,10),h.sourceDate);
 assert.ok(pub.withdrawnIds.includes(w.id));assert.ok(!pub.products.some(x=>x.id===w.id));
 assert.equal(applyVerificationReport(next,r),next);
});
test('Drive report rejects unknown/missing/duplicate IDs, private fields, malformed prices, stale or altered historical data',()=>{
 for(const mutate of [r=>r.pop(),r=>r[0].id='VNP-unknown--0',r=>r[0]=r[1],r=>r[0].cost=100,r=>r[0].price=101,r=>r[0].sourceDate='2020-01-01',r=>r.find(x=>x.status==='unverified').price+=2]){
  const r=report();mutate(r);assert.throws(()=>applyInput(base,r));
 }
});
