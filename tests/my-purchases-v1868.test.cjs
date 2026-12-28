'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../deploy-server.js'),'utf8').replaceAll('\r','');
function load(name){
 const i=src.indexOf('function '+name+'(');
 assert(i>=0,name);
 return Function('return '+src.slice(i,src.indexOf('\n}',i)+2))();
}
const group=load('azGroupPaBmPurchases');
const item={productType:'PA',itemCode:'P1',negeri:'Selangor',variant:'A'};
const parent=(orderId,items=[item])=>({row:{orderId,paBmItems:items},pub:{recordId:orderId,source:'premiumOrders',amount:10,receiptUrl:'receipt'}});
const log=(orderId,fields={},active=false)=>({row:{...item,...fields,paymentOrderId:orderId},pub:{source:'purchaseLogs',recordId:'log-'+orderId,itemCode:item.itemCode,downloadExpired:!active,downloadActive:active,raw:{productType:'PA',firestoreId:'log-'+orderId}}});
test('one receipt per paid order, one download per variant and no second count from profile',()=>{
 const a=log('1',{historyOnly:true}),b=log('1',{variant:'B'},true);
 const other={...item,variant:'B'};
 for(const reverse of [false,true]){
  const input=[a,b,{...b,embedded:true,pub:{...b.pub,recordId:'embedded',raw:{productType:'PA'}}},parent('1',[item,other])];
  const rows=group(reverse?input.reverse():input);
  assert.equal(rows.length,1);assert.equal(rows[0].amount,10);assert.equal(rows[0].receiptUrl,'receipt');
  assert.equal(rows[0].purchaseItems.length,2);assert.equal(rows[0].purchaseItems[0].raw,null);
  assert.equal(rows[0].purchaseItems[1].raw.firestoreId,'log-1');assert(rows[0].downloadActive);
 }
});
test('repeat purchases, partial orders and unrelated products keep their own rows',()=>{
 const software={row:{orderId:'soft'},pub:{source:'premiumOrders',recordId:'soft',downloadActive:true}};
 const rows=group([parent('a',[item,{...item,itemCode:'P2'}]),parent('b'),log('a'),log('b'),software,log('legacy')]);
 assert.equal(rows.length,4);assert.equal(rows.find(r=>r.orderId==='a').purchaseItems.length,1);
 assert(rows.includes(software.pub));assert(rows.some(x=>x.recordId==='log-legacy'));
});
test('hidden orders and orphaned history do not reappear through another source',()=>{
 assert.deepEqual(group([{...parent('a'),hidden:true},log('a'),log('old',{historyOnly:true})]),[]);
 const rows=group([parent('b'),{...log('b',{},true),hidden:true}]);
 assert.equal(rows.length,1);assert(!rows[0].downloadActive);
});
test('history-only access stays disabled even if an expiry is moved forward',()=>{
 const r={historyOnly:true,status:'paid',downloadExpiresAtMs:Date.now()+86400000};
 assert.equal(load('azobssRecordExpiresAtMs')(r),0);
 const status=load('azMyPurchasesPaBmDownloadMeta')(r);
 assert.equal(status.active,false);assert.equal(status.expired,true);assert.equal(status.used,null);
});
