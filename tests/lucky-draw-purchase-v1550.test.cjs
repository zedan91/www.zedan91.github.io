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
test('participant identity and purchase proof cannot be rewritten through the admin editor',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../backend/server.js'),'utf8'),start=source.indexOf('app.patch("/api/lucky-draw/entries/:id"'),end=source.indexOf('app.delete("/api/lucky-draw/entries/:id"',start),route=source.slice(start,end);
 let handler;const sandbox={app:{patch:(route,...fn)=>handler=fn.at(-1)},requireAdmin:()=>{},monthKey:()=> '2026-11'};vm.createContext(sandbox);vm.runInContext(route,sandbox);
 return Promise.all(['uid','usernameKey','purchaseOrderId','purchasePolicy','rewardsPolicy','rewardPoints','referralUid','shareUid','deleted','joinedAtMs'].map(async field=>{let status=200;const res={status(n){status=n;return this;},json(){}};await handler({body:{[field]:'forged'},query:{}},res);assert.equal(status,400,field);}));
});
