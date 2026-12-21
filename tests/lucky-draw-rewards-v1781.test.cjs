const {test}=require('node:test'),assert=require('node:assert/strict');
const M=import('../backend/lucky-draw-rewards.js');
class FakeDb{
 constructor(){this.data=new Map();this.queue=Promise.resolve();}
 collection(name){return this.coll(name);}
 coll(path){return {doc:id=>this.ref(path+'/'+id),get:async()=>({docs:[...this.data].filter(([k])=>k.startsWith(path+'/')&&!k.slice(path.length+1).includes('/')).map(([k,v])=>({data:()=>structuredClone(v)}))})};}
 ref(path){return {path,collection:name=>this.coll(path+'/'+name)};}
 snap(ref){return {exists:this.data.has(ref.path),data:()=>structuredClone(this.data.get(ref.path))};}
 runTransaction(fn){const p=this.queue.then(async()=>{const writes=[];const tx={get:async ref=>{assert.equal(writes.length,0,'Firestore reads must precede writes');return this.snap(ref);},set:(ref,value,options)=>writes.push({ref,value,options}),create:(ref,value)=>{assert.ok(!this.data.has(ref.path));writes.push({ref,value});}};const result=await fn(tx);for(const {ref,value,options} of writes)this.data.set(ref.path,{...(options?.merge?this.data.get(ref.path):{}),...structuredClone(value)});return result;});this.queue=p.catch(()=>{});return p;}
}
async function env(){
 const {createRewards}=await M,db=new FakeDb();let clock=Date.parse('2026-12-21T00:00:00Z');const date=()=>clock;
 const cfg=db.ref('config/current'),winner=key=>db.ref('draw/'+key+'/meta/winner'),participants=key=>db.coll('draw/'+key+'/participants');
 const accounts=new Map();const r=createRewards({db,settings:{reference:()=>cfg},monthRef:key=>db.ref('draw/'+key),participantsRef:participants,winnerRef:winner,secret:'x'.repeat(64),hops:0,getIdentity:async req=>req.identity,getAuthUser:async uid=>accounts.get(uid),now:date});
 function req(uid,ip,device=uid,createdAt=clock,verified=true){
  const email=uid+'@example.test';accounts.set(uid,{email,emailVerified:verified,disabled:false,metadata:{creationTime:new Date(createdAt).toISOString()}});
  return {identity:{uid,username:uid,authEmail:email,emailVerified:verified},headers:{},socket:{remoteAddress:ip},body:{deviceId:'dev_'+device.padEnd(20,'x')}};
 }
 function advance(ms=1000){clock+=ms;}
 function claim(visitor,token,kind){visitor.body={...visitor.body,token,kind};return r.claim(visitor);}
 return {r,db,req,advance,claim,now:date,winner,cfg};
}
test('100 + 200 + 50; no paid order; automatic transaction creates a single entry',async()=>{
 const {r,db,req,advance,claim}=await env(),o=req('owner','192.0.2.1');let st=await r.start(o);assert.equal(st.points,100);const token=st.token;
 advance();const a=req('newcustomer','192.0.2.2');await claim(a,token,'referral');st=await r.start(o);assert.equal(st.points,300);assert.equal(st.joined,false);
 advance();const b=req('sharevisitor','192.0.2.3');await claim(b,token,'share');st=await r.start(o);assert.equal(st.points,350);assert.equal(st.joined,true);assert.equal(st.eligible,true);
 const entry=db.data.get('draw/2026-12/participants/owner');assert.equal(entry.rewardPoints,350);assert.equal((await M).validRewardEntry(entry),true);
 assert.equal((await claim(b,token,'share')).already,true);assert.equal([...db.data.keys()].filter(k=>k.includes('/participants/')).length,1);
});
test('referral must be a new verified account; self referral and premature share fail',async()=>{
 const {r,req,advance,claim,now}=await env(),o=req('owner','192.0.2.1'),token=(await r.start(o)).token;
 await assert.rejects(()=>claim(o,token,'referral'),e=>e.code==='SELF_REWARD');
 const old=req('old','192.0.2.2','old',now()-10000);await assert.rejects(()=>claim(old,token,'referral'),e=>e.code==='NEW_ACCOUNT_REQUIRED');
 const no=req('unverified','192.0.2.3','no',now(),false);await assert.rejects(()=>claim(no,token,'referral'),e=>e.code==='EMAIL_VERIFICATION_REQUIRED');
 advance();await assert.rejects(()=>claim(req('share','192.0.2.4'),token,'share'),e=>e.code==='REFERRAL_FIRST');
});
test('same IP OR browser ID blocks different accounts; strict locks serialize duplicate starts',async()=>{
 const {r,req}=await env();await r.start(req('owner','192.0.2.1','same'));
 await assert.rejects(()=>r.start(req('second','192.0.2.1','other')),e=>e.code==='DUPLICATE_NETWORK_DEVICE');
 await assert.rejects(()=>r.start(req('third','192.0.2.2','same')),e=>e.code==='DUPLICATE_NETWORK_DEVICE');
 const results=await Promise.allSettled([r.start(req('a','192.0.2.9')),r.start(req('b','192.0.2.9'))]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
});
test('same visitor, device or IP cannot complete both tasks; no double-credit across owners',async()=>{
 const {r,req,advance,claim}=await env(),o=req('owner','192.0.2.1'),p=req('owner2','192.0.2.7'),token=(await r.start(o)).token,t2=(await r.start(p)).token;
 advance();const a=req('friend','192.0.2.2','friend');await claim(a,token,'referral');
 await assert.rejects(()=>claim(a,token,'share'),e=>e.code==='DISTINCT_VISITOR');
 await assert.rejects(()=>claim(a,t2,'referral'),e=>e.code==='VISITOR_USED');
 await assert.rejects(()=>claim(req('third','192.0.2.2','different'),token,'share'),e=>e.code==='DISTINCT_VISITOR');
 await assert.rejects(()=>claim(req('fourth','192.0.2.8','friend'),token,'share'),e=>e.code==='DISTINCT_VISITOR');
});
test('closed or paused campaign never creates new entries',async()=>{
 const {r,db,req,advance,claim,winner}=await env(),token=(await r.start(req('owner','192.0.2.1'))).token;
 advance();db.data.set(winner('2026-12').path,{winner:'x'});await assert.rejects(()=>claim(req('friend','192.0.2.2'),token,'referral'),e=>e.code==='DRAW_CLOSED');
 await assert.rejects(()=>r.start(req('other','192.0.2.3')),e=>e.code==='DRAW_CLOSED');
});
test('IP canonicalization, proxy hop selection, missing secret or device fail closed',async()=>{
 const {canonicalIp,clientIp,hashes}=await M;
 assert.equal(canonicalIp('::ffff:c000:201'),'192.0.2.1');
 assert.equal(canonicalIp('2001:0db8:0:0:0:0:0:1'),'2001:db8::1');
 assert.equal(clientIp({headers:{'x-forwarded-for':'203.0.113.99, 192.0.2.1'}},1),'192.0.2.1');
 assert.throws(()=>hashes({secret:'short',key:'2026-12',ip:'192.0.2.1',device:'dev_'+ 'x'.repeat(20)}));
 assert.throws(()=>hashes({secret:'x'.repeat(64),key:'2026-12',ip:'192.0.2.1',device:''}));
});
test('legacy purchase entries and forged incomplete reward rows cannot enter draw',async()=>{
 const {validRewardEntry,qualified}=await M;assert.equal(validRewardEntry({purchasePolicy:'liyabudun-paid-v1550',purchaseOrderId:'paid'}),false);
 assert.equal(qualified({uid:'x',accountVerified:true,referralUid:'a',shareUid:'a'}),false);
 assert.equal(validRewardEntry({uid:'x',rewardsPolicy:'azobss-rewards-v1780',rewardPoints:350,accountVerified:true,referralUid:'a'}),false);
});

test('v1781 duplicate attempts remain blocked, with durable deduplicated audit records',async()=>{
 const {r,req,db}=await env();await r.start(req('owner','192.0.2.1','owner'));
 const second=req('second','192.0.2.1','second');
 for(let i=0;i<2;i++)await assert.rejects(()=>r.start(second),e=>e.code==='DUPLICATE_NETWORK_DEVICE');
 const reviews=[...db.data].filter(([key])=>key.includes('/reviews/'));assert.equal(reviews.length,1);assert.equal(reviews[0][1].attempts,2);
 assert.equal([...db.data.keys()].filter(key=>key.includes('/participants/')).length,0);
 const audit=await r.audit('2026-12');assert.equal(audit.summary.held,1);assert.equal(audit.clicks[0].duplicate,true);
});
