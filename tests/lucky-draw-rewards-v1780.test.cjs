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
async function env(quizRequired=false,interestOnly=false){
 const {createRewards}=await M,db=new FakeDb();let clock=Date.parse('2026-12-21T00:00:00Z');const date=()=>clock;
 const cfg=db.ref('config/current'),winner=key=>db.ref('draw/'+key+'/meta/winner'),participants=key=>db.coll('draw/'+key+'/participants');
 const accounts=new Map();const r=createRewards({db,settings:{reference:()=>cfg},monthRef:key=>db.ref('draw/'+key),participantsRef:participants,winnerRef:winner,secret:'x'.repeat(64),hops:0,getIdentity:async req=>req.identity,getAuthUser:async uid=>accounts.get(uid),quizRequired,interestOnly,now:date});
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
const rightAnswers={q1:'1',q2:'2',q3:'3',q4:'0',q5:'1'};
async function quizEnvironment(){
 const e=await env(true),owner=e.req('quizowner','192.0.2.1'),token=(await e.r.start(owner)).token;
 const submit=answers=>{owner.body={...owner.body,answers};return e.r.submitQuiz(owner);};
 const earn=async()=>{e.advance();await e.claim(e.req('quizfriend','192.0.2.2'),token,'referral');e.advance();await e.claim(e.req('quizvisitor','192.0.2.3'),token,'share');};
 return {...e,owner,submit,earn};
}
test('quiz requires 350 verified points; answers are server-only and exactly five',async()=>{
 const {r,db,owner,submit,earn}=await quizEnvironment();
 await assert.rejects(()=>submit(rightAnswers),e=>e.code==='QUIZ_NOT_ELIGIBLE');
 await earn();const status=await r.start(owner);
 assert.equal(status.points,350);assert.equal(status.joined,false);assert.equal(status.eligible,false);assert.equal(status.quizQuestions.length,5);
 assert.ok(status.quizQuestions.every(q=>!Object.hasOwn(q,'answer')&&q.choices.length===4));
 assert.equal([...db.data.keys()].filter(k=>k.includes('/participants/')).length,0);
 await assert.rejects(()=>submit({q1:'1'}),e=>e.code==='QUIZ_ANSWERS');
 await assert.rejects(()=>submit({...rightAnswers,score:5}),e=>e.code==='QUIZ_ANSWERS');
 await assert.rejects(()=>submit({...rightAnswers,q1:1}),e=>e.code==='QUIZ_ANSWERS');
});
test('incorrect quiz stays unentered; cooldown, correct retry and concurrent submissions create one verified entry',async()=>{
 const {r,db,owner,submit,earn,advance}=await quizEnvironment();await earn();
 const wrong=await submit({...rightAnswers,q1:'0'});assert.equal(wrong.quizScore,4);assert.equal(wrong.joined,false);
 assert.equal([...db.data.keys()].filter(k=>k.includes('/participants/')).length,0);
 await assert.rejects(()=>submit(rightAnswers),e=>e.code==='QUIZ_RETRY');
 advance(60001);
 const [a,b]=await Promise.all([submit(rightAnswers),submit(rightAnswers)]);
 assert.equal(a.quizScore,5);assert.equal(a.joined,true);assert.equal(b.joined,true);
 const entry=db.data.get('draw/2026-12/participants/quizowner');
 assert.equal((await M).validQuizRewardEntry(entry),true);assert.equal((await M).validQuizRewardEntry({...entry,quizScore:4}),false);
 assert.equal([...db.data.keys()].filter(k=>k.includes('/participants/')).length,1);
 const status=await r.start(owner);assert.equal(status.quizPassed,true);assert.equal(status.quizQuestions,undefined);
});
test('quiz cannot be submitted from a different device, after cutoff, or after an administrative removal',async()=>{
 const {r,db,owner,submit,earn,req,winner}=await quizEnvironment();await earn();
 const other=req('quizowner','192.0.2.8','other');
 other.body={...other.body,answers:rightAnswers};
 await assert.rejects(()=>r.submitQuiz(other),e=>e.code==='DUPLICATE_NETWORK_DEVICE');
 await submit(rightAnswers);
 const ref='draw/2026-12/participants/quizowner';db.data.set(ref,{...db.data.get(ref),deleted:true});
 await assert.rejects(()=>submit(rightAnswers),e=>e.code==='ALREADY_JOINED');
 db.data.set(winner('2026-12').path,{winner:'other'});
 await assert.rejects(()=>submit(rightAnswers),e=>e.code==='DRAW_CLOSED');
});
test('an existing active pre-quiz participant needs quiz; an old record is upgraded once without duplicating identity',async()=>{
 const {r,db,owner,submit,earn}=await quizEnvironment();await earn();
 const key='azobssRewardsMonths/2026-12/profiles/quizowner',row=db.data.get(key);
 db.data.set(key,{...row,joined:true});
 const entryRef='draw/2026-12/participants/quizowner';
 db.data.set(entryRef,{uid:row.uid,usernameKey:row.username,accountVerified:true,referralUid:row.referralUid,shareUid:row.shareUid,rewardsPolicy:'azobss-rewards-v1780',rewardPoints:350,joinedAtMs:1,deleted:false});
 const status=await r.start(owner);assert.equal(status.joined,false);assert.equal(status.disqualified,undefined);
 assert.equal((await M).validQuizRewardEntry(db.data.get(entryRef)),false);
 assert.equal((await submit(rightAnswers)).joined,true);
 assert.equal((await M).validQuizRewardEntry(db.data.get(entryRef)),true);
 assert.equal([...db.data.keys()].filter(k=>k.includes('/participants/')).length,1);
});
test('interest enrollment requires consent, records 100/300/350, and never creates official entries or quiz',async()=>{
 const {INTEREST_POLICY}=await M,{r,db,req,advance,claim}=await env(true,true);
 const owner=req('interestowner','192.0.2.1');const preview=await r.start(owner);
 assert.equal(preview.points,100);assert.equal(preview.interestConsentRequired,true);assert.equal(preview.token,'');assert.equal(db.data.size,0);
 owner.body.interestConsent=INTEREST_POLICY;
 const started=await r.start(owner);assert.equal(started.interestRegistered,true);assert.equal(started.points,100);assert.equal(started.eligible,false);
 const token=started.token;assert.match(token,/^[a-f0-9]{48}$/);
 advance();const referral=req('interestfriend','192.0.2.2');
 await assert.rejects(()=>claim(referral,token,'referral'),e=>e.code==='INTEREST_CONSENT_REQUIRED');
 referral.body.interestConsent=INTEREST_POLICY;await claim(referral,token,'referral');
 assert.equal((await r.start(owner)).points,300);
 advance();const visitor=req('interestvisitor','192.0.2.3');visitor.body.interestConsent=INTEREST_POLICY;
 await claim(visitor,token,'share');
 const complete=await r.start(owner);assert.equal(complete.points,350);assert.equal(complete.interestCompleted,true);
 assert.equal(complete.joined,false);assert.equal(complete.eligible,false);assert.equal(complete.quizQuestions,undefined);
 owner.body.answers=rightAnswers;await assert.rejects(()=>r.submitQuiz(owner),e=>e.code==='REWARDS_COMPLIANCE_PENDING');
 assert.ok([...db.data.keys()].every(key=>key.startsWith('azobssRewardsInterestMonths/')||key.startsWith('azobssInterestReferralClaims/')));
 for(const row of db.data.values())assert.equal(row.expiresAt.toISOString(),'2027-03-31T16:00:00.000Z');
});
test('interest registration uses calendar month and admin pause applies even before consent',async()=>{
 const {INTEREST_POLICY}=await M,{r,db,req,advance,cfg}=await env(true,true);
 db.data.set(cfg.path,{config:{registrationOpen:false}});
 const owner=req('interestmonth','192.0.2.1');
 await assert.rejects(()=>r.start(owner),e=>e.code==='DRAW_CLOSED');
 db.data.set(cfg.path,{config:{registrationOpen:true}});
 owner.body.interestConsent=INTEREST_POLICY;const dec=await r.start(owner);
 advance(15*86400000);const jan=await r.start(owner);
 assert.equal(dec.monthKey,'2026-12');assert.equal(jan.monthKey,'2027-01');
 assert.notEqual(dec.token,jan.token);assert.equal(jan.points,100);
});
