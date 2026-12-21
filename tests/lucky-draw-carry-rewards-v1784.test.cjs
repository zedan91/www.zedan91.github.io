const {test}=require('node:test'),assert=require('node:assert/strict');
const M=import('../backend/lucky-draw-rewards.js');
class FakeDb{
 constructor(){this.data=new Map();this.queue=Promise.resolve();}
 collection(name){return this.coll(name);}
 coll(path){return {doc:id=>this.ref(path+'/'+id),get:async()=>({docs:[...this.data].filter(([k])=>k.startsWith(path+'/')&&!k.slice(path.length+1).includes('/')).map(([k,v])=>({data:()=>structuredClone(v)}))})};}
 ref(path){return {path,collection:name=>this.coll(path+'/'+name),get:async()=>this.snap({path})};}
 snap(ref){return {exists:this.data.has(ref.path),data:()=>structuredClone(this.data.get(ref.path))};}
 runTransaction(fn){const p=this.queue.then(async()=>{const writes=[];const tx={get:async ref=>{assert.equal(writes.length,0,'Firestore reads must precede writes');return this.snap(ref);},set:(ref,value,options)=>writes.push({ref,value,options}),create:(ref,value)=>{assert.ok(!this.data.has(ref.path));writes.push({ref,value});}};const result=await fn(tx);for(const {ref,value,options} of writes)this.data.set(ref.path,{...(options?.merge?this.data.get(ref.path):{}),...structuredClone(value)});return result;});this.queue=p.catch(()=>{});return p;}
}
async function env(options={}){
 const {createRewards}=await M,db=new FakeDb();let clock=Date.parse('2026-12-21T00:00:00Z');const date=()=>clock;
 const {createSettingsStore}=await import('../backend/lucky-draw-settings.js');const actualSettings=createSettingsStore({db,now:date});
 const cfg=actualSettings.reference(),winner=key=>db.ref('draw/'+key+'/meta/winner'),participants=key=>db.coll('draw/'+key+'/participants');
 const {createRewardGuard}=await import('../backend/rewards-guard.js');
 const accounts=new Map();const guard=createRewardGuard({db,secret:'x'.repeat(64),now:date,...options});const r=createRewards({guard,db,settings:actualSettings,monthRef:key=>db.ref('draw/'+key),participantsRef:participants,winnerRef:winner,secret:'x'.repeat(64),hops:0,getIdentity:async req=>req.identity,getAuthUser:async uid=>accounts.get(uid),now:date});
 function req(uid,ip,device=uid,createdAt=clock,verified=true,emailOverride){
  const email=emailOverride||uid+'@example.test';accounts.set(uid,{email,emailVerified:verified,disabled:false,metadata:{creationTime:new Date(createdAt).toISOString()}});
  return {identity:{uid,username:uid,authEmail:email,emailVerified:verified},headers:{},socket:{remoteAddress:ip},body:{deviceId:'dev_'+device.padEnd(20,'x')}};
 }
 function advance(ms=1000){clock+=ms;}
 function claim(visitor,token,kind){visitor.body={...visitor.body,token,kind};return r.claim(visitor);}
 return {r,db,req,advance,claim,now:date,winner,cfg,actualSettings};
}
test('real rewards start and claims keep original campaign and locks after rollover',async()=>{
 const {r,db,req,advance,claim,now,cfg,actualSettings}=await env();
 const owner=req('owner','192.0.2.1'),token=(await r.start(owner)).token;
 advance();await claim(req('newcustomer','192.0.2.2'),token,'referral');assert.equal((await r.start(owner)).points,300);
 advance(Date.parse('2027-01-01T00:00:00Z')-now());
 await assert.rejects(()=>r.start(owner),e=>e.code==='DRAW_CLOSED');
 const state=db.data.get(cfg.path);state.campaign={...state.campaign,dueMonth:'2027-01',postponements:1};db.data.set(cfg.path,state);
 assert.equal((await r.start(owner)).points,300);
 await assert.rejects(()=>r.start(req('duplicate','192.0.2.1')),e=>e.code==='DUPLICATE_NETWORK_DEVICE');
 await claim(req('sharevisitor','192.0.2.3'),token,'share');
 const status=await r.start(owner);assert.equal(status.points,350);assert.equal(status.joined,true);assert.equal(status.monthKey,'2026-12');
 assert.ok(db.data.has('draw/2026-12/participants/owner'));assert.equal(db.data.has('draw/2027-01/participants/owner'),false);
});