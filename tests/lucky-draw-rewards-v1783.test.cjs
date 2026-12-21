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
async function env(options={}){
 const {createRewards}=await M,db=new FakeDb();let clock=Date.parse('2026-12-21T00:00:00Z');const date=()=>clock;
 const cfg=db.ref('config/current'),winner=key=>db.ref('draw/'+key+'/meta/winner'),participants=key=>db.coll('draw/'+key+'/participants');
 const {createRewardGuard}=await import('../backend/rewards-guard.js');
 const accounts=new Map();const guard=createRewardGuard({db,secret:'x'.repeat(64),now:date,...options});const r=createRewards({guard,db,settings:{reference:()=>cfg},monthRef:key=>db.ref('draw/'+key),participantsRef:participants,winnerRef:winner,secret:'x'.repeat(64),hops:0,getIdentity:async req=>req.identity,getAuthUser:async uid=>accounts.get(uid),now:date});
 function req(uid,ip,device=uid,createdAt=clock,verified=true,emailOverride){
  const email=emailOverride||uid+'@example.test';accounts.set(uid,{email,emailVerified:verified,disabled:false,metadata:{creationTime:new Date(createdAt).toISOString()}});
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

test('disposable email domains rejected before points; ordinary email remains eligible',async()=>{
 const {r,req,db}=await env(),{disposableEmail}=await import('../backend/rewards-guard.js');
 assert.equal(disposableEmail('x@sub.mailinator.com'),true);
 assert.equal(disposableEmail('x@notmailinator.com'),false);
 assert.equal(disposableEmail('x@gmail.com'),false);
 await assert.rejects(()=>r.start(req('temp','192.0.2.5','temp',undefined,true,'x@mailinator.com')),e=>e.code==='TEMPORARY_EMAIL');
 assert.equal([...db.data.keys()].filter(k=>k.includes('/profiles/')).length,0);
 assert.equal((await r.start(req('normal','192.0.2.6'))).points,100);
});
test('rate limit shared across transactions and recovers after minute',async()=>{
 const {r,req,advance,db}=await env(),o=req('owner','192.0.2.1');
 for(let i=0;i<40;i++)assert.equal((await r.start(o)).points,100);
 await assert.rejects(()=>r.start(o),e=>e.code==='REWARDS_RATE_LIMIT');
 advance(60000);assert.equal((await r.start(o)).points,100);
 assert.equal([...db.data.keys()].filter(k=>k.startsWith('azobssRewardsGuard/')).length,2);
});
test('invisible challenge required when configured, verified action+hostname, no repeat status challenge, replay denied',async()=>{
 let calls=0;
 const {r,req,advance,claim,db}=await env({sitekey:'site_test_key',turnstileSecret:'secret',fetcher:async(url,options)=>{
  calls++;const {response}=JSON.parse(options.body);
  return {ok:true,json:async()=>({success:response!=='invalid',action:response==='start-token'?'rewards_status':'rewards_claim',hostname:response==='bad-host'?'other.example':'www.azobss.com'})};
 }});
 const o=req('owner','192.0.2.1');
 await assert.rejects(()=>r.start(o),e=>e.code==='REWARDS_BOT_REQUIRED'&&e.sitekey==='site_test_key');
 o.body.turnstileToken='start-token';const token=(await r.start(o)).token;
 delete o.body.turnstileToken;assert.equal((await r.start(o)).points,100);assert.equal(calls,1);
 advance();const a=req('visitor','192.0.2.2');a.body.turnstileToken='bad-host';
 await assert.rejects(()=>claim(a,token,'referral'),e=>e.code==='REWARDS_BOT_FAILED');
 a.body.turnstileToken='ref-token';await claim(a,token,'referral');
 const b=req('visitor2','192.0.2.3');b.body.turnstileToken='ref-token';
 await assert.rejects(()=>claim(b,token,'share'),e=>e.code==='REWARDS_BOT_FAILED');
 assert.equal((await r.start(o)).points,300);
 assert.equal([...db.data.keys()].filter(k=>k.includes('/participants/')).length,0);
});
test('partial Turnstile configuration fails closed',async()=>{
 const {r,req}=await env({sitekey:'site_test_key'});
 await assert.rejects(()=>r.start(req('owner','192.0.2.1')),e=>e.code==='REWARDS_BOT_SETUP');
});

test('configured invisible verification permits full normal 350-point flow; rejects wrong action and invalid token',async()=>{
 const {r,req,advance,claim}=await env({sitekey:'site_test_key',turnstileSecret:'secret',fetcher:async(url,options)=>{
  const {response}=JSON.parse(options.body);
  return {ok:true,json:async()=>({success:response!=='invalid',action:response.startsWith('start')?'rewards_status':'rewards_claim',hostname:'www.azobss.com'})};
 }});
 const o=req('owner','192.0.2.1');o.body.turnstileToken='start1';const token=(await r.start(o)).token;
 advance();const a=req('visitor','192.0.2.2');a.body.turnstileToken='start2';
 await assert.rejects(()=>claim(a,token,'referral'),e=>e.code==='REWARDS_BOT_FAILED');
 a.body.turnstileToken='invalid';await assert.rejects(()=>claim(a,token,'referral'),e=>e.code==='REWARDS_BOT_FAILED');
 a.body.turnstileToken='ref1';await claim(a,token,'referral');
 advance();const b=req('visitor2','192.0.2.3');b.body.turnstileToken='share1';await claim(b,token,'share');
 delete o.body.turnstileToken;const status=await r.start(o);assert.equal(status.points,350);assert.equal(status.joined,true);
});
test('claim attempts rate-limited even on invalid target; no extra entry',async()=>{
 const {r,req,claim,advance}=await env(),a=req('visitor','192.0.2.2');
 for(let i=0;i<8;i++)await assert.rejects(()=>claim(a,'a'.repeat(48),'referral'),e=>e.code==='INVALID_LINK');
 await assert.rejects(()=>claim(a,'a'.repeat(48),'referral'),e=>e.code==='REWARDS_RATE_LIMIT');
 advance(60000);await assert.rejects(()=>claim(a,'a'.repeat(48),'referral'),e=>e.code==='INVALID_LINK');
});

test('v1783 closed compliance preview shows 100 for a verified existing account without any writes or token',async()=>{
 const {r,db,req,now}=await env();
 const old=req('existing','192.0.2.15','existing',now()-30*86400000);
 old.body={};
 const st=await r.preview(old);
 assert.equal(st.points,100);assert.equal(st.accountVerified,true);assert.equal(st.campaignPaused,true);
 assert.equal(st.previewOnly,true);assert.equal(st.token,'');assert.equal(st.eligible,false);assert.equal(st.joined,false);
 assert.equal(db.data.size,0);
});
test('v1783 preview never trusts browser verification or missing identity',async()=>{
 const {r,db,req,now}=await env();
 const user=req('unverified','192.0.2.15','unverified',now(),false);
 user.identity.emailVerified=true;user.body.accountVerified=true;user.body.points=350;
 const st=await r.preview(user);
 assert.equal(st.points,0);assert.equal(st.accountVerified,false);assert.equal(st.token,'');assert.equal(db.data.size,0);
 await assert.rejects(()=>r.preview({body:{uid:'unverified',points:350}}),e=>e.code==='LOGIN_REQUIRED');
});
test('v1783 pause preserves genuine past progress but no token, locks or new entry',async()=>{
 const {r,db,req,advance,claim,winner}=await env(),o=req('owner','192.0.2.1'),token=(await r.start(o)).token;
 advance();await claim(req('friend','192.0.2.2'),token,'referral');
 db.data.set(winner('2026-12').path,{winner:'x'});
 const before=structuredClone(db.data);
 const st=await r.preview(o,'DRAW_CLOSED');
 assert.equal(st.points,300);assert.equal(st.referralVerified,true);assert.equal(st.token,'');assert.equal(st.eligible,false);assert.equal(st.joined,false);
 assert.deepEqual(db.data,before);
 await assert.rejects(()=>r.start(o),e=>e.code==='DRAW_CLOSED');
});
test('v1783 verified account can progress normally after campaign opens, preview does not consume locks',async()=>{
 const {r,db,req}=await env(),a=req('owner','192.0.2.1');
 assert.equal((await r.preview(a)).points,100);assert.equal(db.data.size,0);
 const st=await r.start(a);assert.equal(st.points,100);assert.match(st.token,/^[a-f0-9]{48}$/);
});
