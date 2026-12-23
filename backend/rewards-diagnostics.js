import crypto from 'node:crypto';
import assert from 'node:assert/strict';
class FakeDb{
 constructor(){this.data=new Map();this.queue=Promise.resolve();}
 collection(name){return this.coll(name);}
 coll(path){return {doc:id=>this.ref(path+'/'+id),get:async()=>({docs:[...this.data].filter(([k])=>k.startsWith(path+'/')&&!k.slice(path.length+1).includes('/')).map(([k,v])=>({data:()=>structuredClone(v)}))})};}
 ref(path){return {path,collection:name=>this.coll(path+'/'+name),get:async()=>this.snap({path})};}
 snap(ref){return {exists:this.data.has(ref.path),data:()=>structuredClone(this.data.get(ref.path))};}
 runTransaction(fn){const p=this.queue.then(async()=>{const writes=[];const tx={get:async ref=>{assert.equal(writes.length,0,'Firestore reads must precede writes');return this.snap(ref);},set:(ref,value,options)=>writes.push({ref,value,options}),create:(ref,value)=>{assert.ok(!this.data.has(ref.path));writes.push({ref,value});}};const result=await fn(tx);for(const {ref,value,options} of writes)this.data.set(ref.path,{...(options?.merge?this.data.get(ref.path):{}),...structuredClone(value)});return result;});this.queue=p.catch(()=>{});return p;}
}
async function env(options={}){
 const {createRewards}=await import("./lucky-draw-rewards.js"),db=new FakeDb();let clock=Date.parse('2030-06-10T00:00:00Z');const date=()=>clock;
 const {createSettingsStore}=await import('./lucky-draw-settings.js');const actualSettings=createSettingsStore({db,now:date});
 const cfg=actualSettings.reference(),winner=key=>db.ref('draw/'+key+'/meta/winner'),participants=key=>db.coll('draw/'+key+'/participants');
 const {createRewardGuard}=await import('./rewards-guard.js');
 const accounts=new Map();const guard=createRewardGuard({db,secret:'x'.repeat(64),now:date,...options});const r=createRewards({guard,db,settings:actualSettings,monthRef:key=>db.ref('draw/'+key),participantsRef:participants,winnerRef:winner,secret:'x'.repeat(64),hops:0,getIdentity:async req=>req.identity,getAuthUser:async uid=>accounts.get(uid),quizRequired:true,now:date});
 function req(uid,ip,device=uid,createdAt=clock,verified=true,emailOverride){
  const email=emailOverride||uid+'@example.test';accounts.set(uid,{email,emailVerified:verified,disabled:false,metadata:{creationTime:new Date(createdAt).toISOString()}});
  return {identity:{uid,username:uid,authEmail:email,emailVerified:verified},headers:{},socket:{remoteAddress:ip},body:{deviceId:'dev_'+device.padEnd(20,'x')}};
 }
 function advance(ms=1000){clock+=ms;}
 function claim(visitor,token,kind){visitor.body={...visitor.body,token,kind};return r.claim(visitor);}
 return {r,db,req,advance,claim,now:date,winner,cfg,actualSettings};
}

// Executes production eligibility logic with synthetic accounts and a fresh in-memory DB.
// No production Firestore, draw runner, payments, emails or real participant records are used.
export async function simulateRewards(){
 const {r,db,req,advance,claim}=await env();
 const owner=req('owner','192.0.2.1'),first=await r.start(owner),token=first.token;
 assert.equal(first.points,100);
 await assert.rejects(()=>claim(owner,token,'referral'),e=>e.code==='SELF_REWARD');
 await assert.rejects(()=>r.start(req('sameip','192.0.2.1')),e=>e.code==='DUPLICATE_NETWORK_DEVICE');
 await assert.rejects(()=>r.start(req('samedevice','192.0.2.5','owner')),e=>e.code==='DUPLICATE_NETWORK_DEVICE');
 advance();const referral=req('newcustomer','192.0.2.2');
 await claim(referral,token,'referral');const second=await r.start(owner);assert.equal(second.points,300);assert.equal(second.joined,false);
 await assert.rejects(()=>claim(referral,token,'share'),e=>e.code==='DISTINCT_VISITOR');
 advance();const visitor=req('sharevisitor','192.0.2.3');await claim(visitor,token,'share');
 const third=await r.start(owner);assert.equal(third.points,350);assert.equal(third.joined,false);
 owner.body={...owner.body,answers:{q1:'1',q2:'2',q3:'3',q4:'0',q5:'1'}};
 const quiz=await r.submitQuiz(owner);assert.equal(quiz.quizScore,5);assert.equal(quiz.joined,true);
 await claim(visitor,token,'share');assert.equal([...db.data.keys()].filter(k=>k.includes('/participants/')).length,1);
 return {mode:'simulation',steps:[first.points,second.points,third.points],joined:true,quizScore:quiz.quizScore,quizPassed:true,duplicateBlocked:true,selfReferralBlocked:true,distinctVisitorEnforced:true,oneEntry:true};
}
// A unique document in a dedicated diagnostics collection; never uses campaign/user collections.
export async function firestoreProbe(db){
 if(!db)return {ok:false,read:false,write:false,cleanup:false,error:'firestore_unavailable'};
 const ref=db.collection('azobssSystemDiagnostics').doc('probe-'+crypto.randomUUID());
 const nonce=crypto.randomUUID();let write=false,read=false,cleanup=false;
 try{await ref.create({nonce,createdAtMs:Date.now(),purpose:'admin-health-probe'});write=true;
 const snap=await ref.get();read=snap.exists&&snap.data()?.nonce===nonce;
 }catch{/* Return only status, not credentials or internal errors. */}
 finally{try{await ref.delete();cleanup=!(await ref.get()).exists;}catch{}}
 return {ok:write&&read&&cleanup,write,read,cleanup};
}
