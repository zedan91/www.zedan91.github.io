'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),Store=require('../lib/azobss-store-location'),D=require('../lib/azobss-tech-delivery');
const {createTechDelivery}=require('../lib/azobss-tech-delivery-routes');
function mock(){
 const data=new Map();
 const db={collection:n=>({doc:id=>({id:n+'/'+id,async get(){const v=data.get(this.id);return {exists:v!==undefined,data:()=>structuredClone(v)}}})}),runTransaction:fn=>fn({get:d=>d.get(),set:(d,v)=>data.set(d.id,structuredClone(v))})};
 const router=createTechDelivery({getDb:()=>db,getAdminIdentity:async r=>({isAdmin:r.admin}),parseBody:async r=>r.body,json:(_,status,body)=>({status,body})});
 const call=(method,admin,body,path='/api/admin/pc-shop/store-location')=>router.handle({method,admin,body},{},{pathname:path});
 return {data,db,call,router};
}
const sample={...Store.view(),name:'Test',address:'Fixture Store 123',cid:'',latitude:4.1,longitude:102,phone:'0123456789',hours:'Sat 10 am',appointment:false};
test('location profile is public, updates and revision controls require admin',async()=>{
 const {call,data}=mock();
 assert.equal((await call('GET',false)).status,403);
 assert.equal((await call('PUT',false,{revision:0,location:sample})).status,403);
 assert.equal(data.size,0);
 const before=(await call('GET',false,null,'/api/pc-shop/store-location')).body.location;
 assert.equal(before.mapsListingUrl,'https://www.google.com/maps?cid=4345884322807141097');
 assert.deepEqual([before.latitude,before.longitude],[3.2554988,101.6941377]);
 assert.equal((await call('PUT',true,{revision:0,location:{...sample,privateKey:'discard'}})).status,200);
 assert.equal((await call('PUT',true,{revision:0,location:sample})).status,409);
 const after=(await call('GET',false,null,'/api/pc-shop/store-location')).body.location;
 assert.equal(after.revision,1);assert.equal(after.phone,'+60123456789');assert.equal(after.privateKey,undefined);
 assert.equal(after.mapsListingUrl,'https://www.google.com/maps/search/?api=1&query=4.1%2C102');
});
test('invalid fields and stale Google profile pins are rejected',async()=>{
 const {call,data}=mock();
 for(const patch of [{latitude:400},{longitude:null},{cid:'https://other.invalid/'},{cid:Store.view().cid},{hours:'<script>'},{phone:'000'},{appointment:'true'},{address:''}]){
  assert.equal((await call('PUT',true,{revision:0,location:{...sample,...patch}})).status,400);
 }
 assert.equal(data.size,0);
});
test('store update leaves delivery origin, courier rates, pickup charge and earlier orders intact',async()=>{
 const {router,db,call,data}=mock();
 const original=structuredClone(D.DEFAULTS);
 data.set('settings/pcShopDelivery',original);
 const before=await router.settings(db),path='/api/pc-shop/shipping-settings';
 const first=await router.receive(db,null,before,D.PICKUP,{});
 const price=async()=>{const {location,...rates}=(await call('GET',false,null,path)).body;return rates};
 const rates=await price();
 await Store.save(db,{revision:0,location:sample},{uid:'test'});
 assert.deepEqual(await router.settings(db),before);assert.deepEqual(await price(),rates);
 assert.deepEqual(data.get('settings/pcShopDelivery'),original);
 const latest=await router.checkoutReceiving(db,null,D.PICKUP,{customerPhone:'0123456789'});
 assert.equal(latest.pickupLocation.address,sample.address);
 assert.equal(first.pickupLocation.address,Store.view().address);assert.equal(latest.delivery.charge,0);
 assert.equal((await call('GET',false,null,path)).body.location.latitude,4.1);
});
