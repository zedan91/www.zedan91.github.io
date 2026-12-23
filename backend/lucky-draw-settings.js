import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {DEFAULTS,validateSettings,eligibleEntries,malaysiaMonth,campaignFrom,campaignDeadline,newCampaign,nextMonth} from './lucky-draw-model.js';
import {validRewardEntry,validQuizRewardEntry} from './lucky-draw-rewards.js';
import {QUIZ_POLICY} from './rewards-quiz.js';
export const problem=(status,message)=>Object.assign(new Error(message),{status});
export function atomicJson(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+'.'+crypto.randomUUID()+'.tmp';try{fs.writeFileSync(temp,JSON.stringify(value,null,2));fs.renameSync(temp,file);}finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}}
export function createSettingsStore({db,file,readJson,now=Date.now}){
 const reference=()=>db.collection('luckyDrawConfig').doc('current');
 function clean(record){
  const campaign=campaignFrom(record,now()),config=validateSettings(record?.config||{});
  if(record?.campaignPolicy!==1)config.minParticipants=50;
  const locked=!!record?.campaign&&campaign.status==='open';
  return {config,revision:Number.isInteger(record?.revision)?record.revision:0,campaign,campaignLocked:locked,nextDrawAt:campaignDeadline(config,campaign)};
 }
 async function get(){if(db){const snap=await reference().get();return clean(snap.exists?snap.data():{});}return clean(readJson(file,{}));}
 // Atomic active campaign pointer, retained across months while below minimum.
 async function ensure(){
  if(!db)throw problem(503,'Firestore diperlukan untuk cabutan rasmi.');
  return db.runTransaction(async tx=>{
   const ref=reference(),snap=await tx.get(ref),old=snap.exists?snap.data():{},data=clean(old);
   let campaign=data.campaign;
   if(campaign.status==='closed'&&malaysiaMonth(now())>(campaign.completedMonth||campaign.dueMonth)){
    campaign=newCampaign(malaysiaMonth(now()),data.config.minParticipants);
   }
   if(!old.campaign||old.campaignPolicy!==1||campaign.key!==data.campaign.key){
    const next={...old,config:data.config,campaign,campaignPolicy:1,revision:data.revision};tx.set(ref,next);return clean(next);
   }
   return data;
  });
 }
 async function save(value,expected,actor){
  const config=validateSettings(value);if(!Number.isInteger(expected)||expected<0)throw problem(400,'Versi tetapan tidak sah.');
  const update=old=>{
   const previous=clean(old);if(previous.revision!==expected)throw problem(409,'Tetapan telah berubah. Muat semula sebelum menyimpan.');
   if(previous.campaignLocked&&config.minParticipants!==previous.campaign.minParticipants)throw problem(409,'Minimum peserta dikunci sepanjang kempen aktif.');
   return {...old,config,campaignPolicy:1,revision:expected+1,updatedAt:new Date(now()).toISOString(),updatedBy:String(actor||'admin').slice(0,160),audit:[...(old?.audit||[]).slice(-49),{revision:expected+1,time:new Date(now()).toISOString(),by:String(actor||'admin').slice(0,160)}]};
  };
  if(db)return db.runTransaction(async tx=>{const doc=reference(),snapshot=await tx.get(doc),next=update(snapshot.exists?snapshot.data():{});tx.set(doc,next);return clean(next);});
  const next=update(readJson(file,{}));atomicJson(file,next);return clean(next);
 }
 return {get,save,ensure,reference,defaults:DEFAULTS};
}
export function createDrawRunner({db,settings,monthRef,participantsRef,winnerRef,quizRequired=false,now=Date.now,randomInt=crypto.randomInt}){
 async function run(key,source='schedule'){
  if(source!=='schedule')throw problem(403,'Cabutan rasmi hanya dijalankan mengikut jadual.');
  if(!db)throw problem(503,'Firestore diperlukan untuk cabutan rasmi.');
  const active=await settings.ensure();
  if(key&&key!==active.campaign.key)throw problem(409,'Kempen telah berubah.');
  key=active.campaign.key;
  return db.runTransaction(async tx=>{
   const cref=settings.reference(),wref=winnerRef(key),mref=monthRef(key);
   const [cfg,existing,entries]=await Promise.all([tx.get(cref),tx.get(wref),tx.get(participantsRef(key).where('deleted','==',false))]);
   const record=cfg.data(),campaign=campaignFrom(record,now()),config=validateSettings(record.config||{});
   if(campaign.key!==key)throw problem(409,'Kempen telah berubah.');
   // Existing result is authoritative, including results written by previous release.
   if(existing.exists){
    if(campaign.status!=='closed')tx.set(cref,{campaign:{...campaign,status:'closed',completedMonth:malaysiaMonth(existing.data().selectedAtMs||now())}},{merge:true});
    return {winner:existing.data(),alreadySelected:true};
   }
   if(campaign.status==='closed')throw problem(409,'Kempen ditutup; keputusan tidak boleh dicipta semula.');
   const time=now(),due=campaignDeadline(config,campaign);
   if(time<due)throw problem(409,'Cabutan belum dijadualkan.');
   // Late scheduler must not admit entries after the original cutoff.
   const eligible=quizRequired?validQuizRewardEntry:validRewardEntry;
   const pool=eligibleEntries(entries.docs.map(doc=>({id:doc.id,...doc.data()})).filter(row=>eligible(row)&&Number.isFinite(row.joinedAtMs)&&row.joinedAtMs<=due),key);
   if(pool.length<campaign.minParticipants){
    let dueMonth=nextMonth(campaign.dueMonth),count=1;
    while(campaignDeadline(config,{dueMonth})<=time){dueMonth=nextMonth(dueMonth);count++;}
    const next={...campaign,dueMonth,postponements:(campaign.postponements||0)+count,lastDeferredAt:time,lastDeferredTotal:pool.length};
    tx.set(cref,{campaign:next},{merge:true});
    tx.set(mref,{drawStatus:'deferred',nextDrawAt:campaignDeadline(config,next),updatedAtMs:time},{merge:true});
    return {deferred:true,campaign:next,total:pool.length};
   }
   const selected=pool[randomInt(pool.length)];
   const winner={monthKey:key,monthName:new Date(campaign.dueMonth+'-01T00:00:00+08:00').toLocaleDateString('ms-MY',{timeZone:'Asia/Kuala_Lumpur',month:'long',year:'numeric'}),usernameKey:selected.usernameKey,name:selected.name||selected.usernameKey,participantTotal:pool.length,selectedAtMs:time,selectedAt:new Date(time).toISOString(),scheduledAt:due,selectedBy:'schedule',method:'crypto.randomInt',drawId:crypto.randomUUID()};
   if(quizRequired)winner.quizPolicy=QUIZ_POLICY;
   tx.set(wref,winner);
   tx.set(mref,{winnerUsername:winner.usernameKey,winnerSelectedAt:winner.selectedAt,drawStatus:'closed',updatedAtMs:time},{merge:true});
   tx.set(cref,{campaign:{...campaign,status:'closed',completedMonth:malaysiaMonth(time)}},{merge:true});
   return {winner,alreadySelected:false};
  });
 }
 return {run};
}
