const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const purchase=import('../backend/lucky-draw-purchase.js'),model=import('../backend/lucky-draw-model.js'),settings=import('../backend/lucky-draw-settings.js');
const buyer='qa-buyer-1550',paid=()=>({orderId:'QA-PAID-1550',user:{uid:buyer},product:{licenseProduct:'solattime',fulfilment:'solattime'},status:'paid',amountSen:3900,paymentVerifiedAt:'2026-10-01T00:00:00Z'});
test('only a private verified paid Liyabudun order owned by the signed-in UID qualifies',async()=>{
 const {qualifyingPurchase:q}=await purchase;assert.equal(q(paid(),buyer),true);assert.equal(q(paid(),'another-user'),false);
 for(const patch of [{status:'pending'},{status:'refunded'},{paymentStatus:'refunded'},{paymentVerifiedAt:''},{amountSen:0},{amountSen:3900.5},{deleted:true},{isAdminTestPayment:true},{testPayment:true},{testMode:true},{refundedAt:'date'},{chargebackAt:'date'},{product:{id:'AZSW-372165',name:'Liyabudun'}},{product:{licenseProduct:'other',fulfilment:'solattime'}},{user:{uid:'someone-else'}}])assert.equal(q({...paid(),...patch},buyer),false,JSON.stringify(patch));
 assert.equal(q({...paid(),paymentVerifiedAt:'',toyyibVerifiedAt:'date'},buyer),true);assert.equal(q({...paid(),paymentVerifiedAt:'',stripeVerifiedAt:'date'},buyer),true);
});
test('Firestore purchase lookup paginates the signed UID only and reveals no licence, amount or email',async()=>{
 const {createPurchaseChecker}=await purchase;let gets=0;const secret={serial:'NEVER-PUBLIC',email:'private@example.invalid'};
 const query={where(field,op,uid){assert.equal(field,'user.uid');assert.equal(uid,buyer);return this;},orderBy(name){assert.equal(name,'__name__');return this;},limit(n){assert.equal(n,100);return this;},startAfter(){return this;},async get(){gets++;return {docs:gets===1?Array.from({length:100},(_,i)=>({id:'pending-'+i,data:()=>({...paid(),status:'pending'})})):[{id:'QA-FOUND',data:()=>({...paid(),...secret})}]};}};
 const find=createPurchaseChecker({getDb:()=>({collection(name){assert.equal(name,'premiumOrders');return query;}})});
 assert.deepEqual(await find({uid:buyer}),{orderId:'QA-FOUND'});assert.equal(gets,2);assert.equal(await find({}),null);
});
test('purchase failures are propagated and no client share or local flags are consulted',async()=>{
 const {createPurchaseChecker}=await purchase;const find=createPurchaseChecker({getDb:()=>({collection(){throw Error('offline');}})});await assert.rejects(()=>find({uid:buyer}),/offline/);
 const local=createPurchaseChecker({getDb:()=>null,readOrders:()=>[paid()]});assert.deepEqual(await local({uid:buyer}),{orderId:'QA-PAID-1550'});assert.equal(await local({uid:'other'}),null);
});
// v1780: historical purchase checker tests above retained; Rewards replaces purchase eligibility.
test('participant identity and purchase proof cannot be rewritten through the admin editor',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../backend/server.js'),'utf8');
 const start=source.indexOf('app.patch("/api/lucky-draw/entries/:id"'),end=source.indexOf('app.delete("/api/lucky-draw/entries/:id"',start),route=source.slice(start,end);
 let handler,lookups=0,patches=0,offline=true;
 const requireAdmin=()=>{};
 const sandbox={
   app:{patch:(route,auth,edit)=>{assert.equal(auth,requireAdmin);handler=edit;}},
   requireAdmin,
   activeLuckyKey:async()=>{lookups++;if(offline)throw Error('Firestore unavailable');return '2026-11';},
   cleanText:value=>String(value).trim(),useLuckyDrawFirestore:()=>true,
   luckyDrawPatchParticipantFirestore:async(key,id,patch)=>{
     patches++;assert.equal(key,'2026-11');assert.equal(id,'participant-1');
     assert.deepEqual(Object.keys(patch),['name','phone','contactEmail']);
     return {id,...patch};
   }
 };
 vm.createContext(sandbox);vm.runInContext(route,sandbox);
 function response(){return {statusCode:200,status(value){this.statusCode=value;return this;},json(body){this.body=body;return this;}};}
 for(const field of ['uid','usernameKey','purchaseOrderId','purchasePolicy','rewardsPolicy','rewardPoints','referralUid','shareUid','deleted','joinedAtMs','deviceFingerprint','ipAddress']){
   const res=response();await handler({body:{[field]:'forged'},query:{}},res);assert.equal(res.statusCode,400,field);
 }
 for(const body of [null,[],42]){
   const res=response();await handler({body,query:{}},res);assert.equal(res.statusCode,400);
 }
 assert.equal(lookups,0);assert.equal(patches,0);
 let res=response();await handler({body:{name:'Valid'},query:{}},res);assert.equal(res.statusCode,503);assert.equal(patches,0);
 offline=false;res=response();
 await handler({body:{name:' Valid ',phone:'0123456789',contactEmail:'qa@example.test'},query:{},params:{id:'participant-1'}},res);
 assert.equal(res.statusCode,200);assert.equal(res.body.entry.name,'Valid');assert.equal(patches,1);
});
