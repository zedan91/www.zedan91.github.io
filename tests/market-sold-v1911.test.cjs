'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const market=require('../lib/azobss-market-checkout');
const {createPcShopRuntime}=require('../lib/azobss-pc-shop-runtime');
function fixture(stock,status='active'){
 const row={title:'Demo',price:99,onlineCheckout:true,status},writes=[];
 const db={collection:name=>({doc:id=>({name,id})}),runTransaction:async work=>work(tx)};
 const tx={get:async ref=>({data:()=>ref.id!=='test'?undefined:ref.name==='marketListings'?row:stock}),
  update(ref,patch){a.equal(ref.name,'marketListings');a.deepEqual(Object.keys(patch).sort(),['status','updatedAt']);writes.push(ref.id);Object.assign(row,patch)}};
 const api=createPcShopRuntime({rootDir:require("path").resolve(__dirname,".."),getDb:()=>db,getUserIdentity:async()=>null,getAdminIdentity:async req=>({isAdmin:req.admin}),readBody:req=>req.body,send:(res,code,body)=>({code,...JSON.parse(body)})});
 const request=(status,admin=true,productId='MARKET-test')=>api.handle({method:'POST',admin,body:{status,productId}},{},{pathname:'/api/admin/pc-shop/market-status',query:{}});
 return {request,db,tx,writes,row}
}
test('Market status requires admin and validates target and state',async()=>{
 const {request,writes}=fixture();
 a.equal((await request('sold',false)).code,403);
 a.equal((await request('deleted')).code,400);
 a.equal((await request('sold',true,'MARKET-x/y')).code,400);
 a.equal((await request('sold',true,'MARKET-missing')).code,404);
 a.equal((await fixture(undefined,'deleted').request('active')).code,404);
 a.deepEqual(writes,[]);
});
test('Sold is idempotent, blocks even a stale cart, and relists without altering product fields',async()=>{
 const {request,db,tx,writes,row}=fixture();
 const cart=[{productId:'MARKET-test',name:'Demo',unitPrice:99}];
 a.equal((await request('sold')).status,'sold');
 a.equal((await request('sold')).code,200);
 a.deepEqual(writes,['test']);
 await a.rejects(market.prepareHolds(db,tx,cart,Date.now()),{code:'market_unavailable'});
 a.equal((await request('active')).code,200);
 a.equal((await market.prepareHolds(db,tx,cart,Date.now())).length,1);
 a.equal(row.onlineCheckout,true);a.equal(row.price,99)
});
test('Reserved and in-progress payment cannot be overridden',async()=>{
 for(const stock of [{state:'reserved',expiresAtMs:Date.now()+90000},{state:'reserved',expiresAtMs:1,attemptId:'attempt'}]){
 const {request,writes}=fixture(stock);
 a.equal((await request('sold')).code,409);a.deepEqual(writes,[])}
 a.equal((await fixture({state:'reserved',expiresAtMs:1}).request('sold')).code,200);
});
test('Online sale cannot be reopened by a manual relist',async()=>{
 const {request,row}=fixture({state:'sold'});
 a.equal((await request('sold')).code,200);
 a.equal((await request('active')).code,409);a.equal(row.status,'sold');
});

