const {test}=require('node:test'),assert=require('node:assert/strict');
class DB {
 constructor(){this.data=new Map();this.queue=Promise.resolve();}
 collection(p){return this.coll(p);}
 coll(p){return {doc:id=>this.ref(p+'/'+id),where:(field,op,value)=>({query:p,field,value})};}
 ref(path){return {path};}
 snap(ref){if(ref.query){return {docs:[...this.data].filter(([k,v])=>k.startsWith(ref.query+'/')&&!k.slice(ref.query.length+1).includes('/')&&v[ref.field]===ref.value).map(([k,v])=>({id:k.split('/').pop(),data:()=>structuredClone(v)}))};}
 return {exists:this.data.has(ref.path),data:()=>structuredClone(this.data.get(ref.path))};}
 runTransaction(fn){const p=this.queue.then(async()=>{const writes=[];const tx={get:async ref=>{assert.equal(writes.length,0);return this.snap(ref);},set:(ref,value,options)=>writes.push({ref,value,options})};const result=await fn(tx);for(const {ref,value,options} of writes)this.data.set(ref.path,{...(options?.merge?this.data.get(ref.path):{}),...structuredClone(value)});return result;});this.queue=p.catch(()=>{});return p;}
}
async function env(){
 const {createSettingsStore,createDrawRunner}=await import('../backend/lucky-draw-settings.js');
 const model=await import('../backend/lucky-draw-model.js'),db=new DB();let t=Date.parse('2026-12-21T00:00:00Z'),rng=0;
 const now=()=>t,monthRef=key=>db.ref('months/'+key),participantsRef=key=>db.coll('months/'+key+'/participants'),winnerRef=key=>db.ref('months/'+key+'/meta/winner');
 // settings.get uses direct document reads.
 const orig=db.ref.bind(db);db.ref=path=>{const ref=orig(path);ref.get=async()=>db.snap(ref);return ref;};
 const settings=createSettingsStore({db,now});
 const runner=createDrawRunner({db,settings,monthRef,participantsRef,winnerRef,now,randomInt:n=>{rng++;return n-1;}});
 function add(key,i,at=t,extra={}){db.data.set('months/'+key+'/participants/p'+i,{id:'p'+i,monthKey:key,usernameKey:'p'+i,uid:'u'+i,accountVerified:true,referralUid:'r'+i,shareUid:'s'+i,rewardsPolicy:'azobss-rewards-v1780',rewardPoints:350,deleted:false,joinedAtMs:at,...extra});}
 return {model,db,settings,runner,add,clock:v=>t=Date.parse(v),rng:()=>rng,winnerRef};
}
test('migration defaults 50, exactly end of month 22 MYT, leap year and year rollover',async()=>{
 const {model,settings,db}=await env();
 db.data.set('luckyDrawConfig/current',{config:{minParticipants:100,drawHour:12,scheduleMode:'manual'},revision:4});
 const c=await settings.ensure();assert.equal(c.campaign.minParticipants,50);assert.equal(c.nextDrawAt,Date.parse('2026-12-31T14:00:00Z'));
 assert.equal(model.scheduledAt(model.DEFAULTS,'2028-02'),Date.parse('2028-02-29T14:00:00Z'));assert.equal(model.nextMonth('2026-12'),'2027-01');
});
test('50 reached early does not draw; manual rejected; threshold frozen',async()=>{
 const {settings,runner,add,rng}=await env();const state=await settings.ensure();for(let i=0;i<50;i++)add('2026-12',i);
 await assert.rejects(()=>runner.run('2026-12','admin'),e=>e.status===403);await assert.rejects(()=>runner.run('2026-12'),e=>e.status===409);
 await assert.rejects(()=>settings.save({...state.config,minParticipants:75},state.revision,'admin'),e=>e.status===409);assert.equal(rng(),0);
});
test('49 entries retain same campaign and records, January adds 1, concurrent ticks select only once',async()=>{
 const {settings,runner,add,clock,rng,db}=await env();await settings.ensure();for(let i=0;i<49;i++)add('2026-12',i);
 clock('2026-12-31T14:00:00Z');const a=await runner.run();assert.equal(a.deferred,true);assert.equal(a.total,49);assert.equal(a.campaign.key,'2026-12');assert.equal(a.campaign.dueMonth,'2027-01');assert.equal(rng(),0);
 clock('2027-01-03T00:00:00Z');assert.equal((await settings.ensure()).campaign.key,'2026-12');add('2026-12',49);
 clock('2027-01-31T14:00:00Z');const [b,c]=await Promise.all([runner.run(),runner.run()]);assert.equal(b.winner.drawId,c.winner.drawId);assert.equal(b.winner.participantTotal,50);assert.equal(rng(),1);assert.equal((await settings.get()).campaign.status,'closed');
 assert.equal([...db.data.keys()].filter(x=>x.includes('/participants/')).length,50);
 clock('2027-02-01T00:00:00Z');assert.equal((await settings.ensure()).campaign.key,'2027-02');
});
test('late restart after month boundary draws original eligible pool, filters late/legacy/duplicate/deleted rows',async()=>{
 const {settings,runner,add,clock,rng}=await env();await settings.ensure();for(let i=0;i<50;i++)add('2026-12',i);
 add('2026-12',51,undefined,{uid:'u0'});add('2026-12',52,undefined,{deleted:true});add('2026-12',53,undefined,{rewardPoints:100});add('2026-12',54,Date.parse('2027-01-01T00:00:00Z'));
 clock('2027-01-02T00:00:00Z');const {winner}=await runner.run();assert.equal(winner.participantTotal,50);assert.equal(winner.scheduledAt,Date.parse('2026-12-31T14:00:00Z'));assert.equal(rng(),1);assert.equal((await settings.ensure()).campaign.key,'2026-12');
});
test('multi-month downtime below threshold keeps campaign, next future month, no result',async()=>{
 const {settings,runner,clock,rng}=await env();await settings.ensure();clock('2027-03-01T00:00:00Z');const out=await runner.run();assert.equal(out.deferred,true);assert.equal(out.campaign.key,'2026-12');assert.equal(out.campaign.dueMonth,'2027-03');assert.equal(out.campaign.postponements,3);assert.equal(rng(),0);
});
test('closed result is not regenerated even if winner document is missing',async()=>{
 const {settings,runner,add,clock,db}=await env();await settings.ensure();for(let i=0;i<50;i++)add('2026-12',i);
 clock('2026-12-31T14:00:00Z');await runner.run();db.data.delete('months/2026-12/meta/winner');await assert.rejects(()=>runner.run(),e=>e.status===409);
});
test('no Firestore, no official draw',async()=>{const {createDrawRunner}=await import('../backend/lucky-draw-settings.js');await assert.rejects(()=>createDrawRunner({db:null}).run(),e=>e.status===503);});
