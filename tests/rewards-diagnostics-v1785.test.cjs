const {test}=require('node:test'),assert=require('node:assert/strict');
const D=import('../backend/rewards-diagnostics.js'),M=import('../backend/lucky-draw-model.js');
test('actual Rewards engine passes three tasks in isolated simulation',async()=>{
 const r=await (await D).simulateRewards();assert.deepEqual(r.steps,[100,300,350]);assert.ok(r.joined&&r.oneEntry&&r.duplicateBlocked&&r.selfReferralBlocked&&r.distinctVisitorEnforced);
});
test('isolated Firestore diagnostic creates, reads and deletes one document',async()=>{
 const docs=new Map();let collection;
 const db={collection(n){collection=n;return {doc(id){return {async create(d){assert.ok(!docs.has(id));docs.set(id,d)},async get(){return {exists:docs.has(id),data:()=>docs.get(id)}},async delete(){docs.delete(id)}}}}}};
 assert.deepEqual(await (await D).firestoreProbe(db),{ok:true,write:true,read:true,cleanup:true});assert.equal(collection,'azobssSystemDiagnostics');assert.equal(docs.size,0);
});
test('Firestore probe reports cleanup failure, never falsely passes',async()=>{
 const db={collection:()=>({doc:()=>({create:async()=>{},get:async()=>({exists:true,data:()=>({})}),delete:async()=>{throw Error('denied')}})})};
 const result=await (await D).firestoreProbe(db);assert.equal(result.ok,false);assert.equal(result.cleanup,false);
});
test('missing Firestore is explicitly unavailable',async()=>{assert.equal((await (await D).firestoreProbe(null)).ok,false)});
test('public campaign phases distinguish compliance lock, deadline and pause',async()=>{
 const {publicCampaignState:p}=await M;const base={ready:true,approved:true,winner:null,registrationOpen:true,deadline:100,now:50};
 assert.equal(p({...base,ready:false}),'checking');assert.equal(p({...base,approved:false}),'not-open');assert.equal(p({...base,winner:{id:'winner'}}),'completed');assert.equal(p({...base,registrationOpen:false}),'paused');assert.equal(p({...base,now:100}),'deadline');assert.equal(p(base),'open');
});
