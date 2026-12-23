import crypto from 'node:crypto';
import net from 'node:net';
import {validateSettings,scheduledAt,malaysiaMonth,nextMonth} from './lucky-draw-model.js';
import {QUIZ_POLICY,QUIZ_TOTAL,quizQuestions,gradeQuiz} from './rewards-quiz.js';
export const REWARDS_POLICY='azobss-rewards-v1780';
export const INTEREST_POLICY='azobss-rewards-interest-v1795';
export const INTEREST_TTL_GROUPS=Object.freeze(['azobssInterestProfiles','azobssInterestTokens','azobssInterestLocks','azobssInterestReviews','azobssInterestReferralClaims']);
export const REWARDS_POINTS=Object.freeze({account:100,referral:200,share:50});
export const problem=(status,code,message)=>Object.assign(new Error(message),{status,code});
export function points(row){return (row?.accountVerified?100:0)+(row?.referralUid?200:0)+(row?.shareUid?50:0);}
export function qualified(row){return !!row&&row.accountVerified===true&&!!row.referralUid&&!!row.shareUid&&row.referralUid!==row.shareUid&&row.referralUid!==row.uid&&row.shareUid!==row.uid&&points(row)===350;}
export function validRewardEntry(row){return !!row&&typeof row.uid==="string"&&!!row.uid&&!row.deleted&&row.rewardsPolicy===REWARDS_POLICY&&row.rewardPoints===350&&row.accountVerified===true&&!!row.referralUid&&!!row.shareUid&&row.referralUid!==row.shareUid&&row.referralUid!==row.uid&&row.shareUid!==row.uid;}
export function validQuizRewardEntry(row){return validRewardEntry(row)&&row.quizPolicy===QUIZ_POLICY&&row.quizScore===QUIZ_TOTAL&&Number.isFinite(row.quizPassedAt)&&row.quizPassedAt<=row.joinedAtMs;}
export function canonicalIp(value){
 let ip=String(value||'').trim().toLowerCase();
 if(ip.startsWith('::ffff:')&&net.isIP(ip.slice(7))===4)ip=ip.slice(7);
 if(net.isIP(ip)===4)return ip;
 if(net.isIP(ip)===6){try{const normalized=new URL('http://['+ip+']').hostname.slice(1,-1);const mapped=normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);if(mapped){const a=parseInt(mapped[1],16),b=parseInt(mapped[2],16);return [a>>8,a&255,b>>8,b&255].join('.');}return normalized;}catch{}}
 return '';
}
export function clientIp(req,hops){
 if(!Number.isInteger(hops)||hops<0||hops>5)return '';
 if(hops===0)return canonicalIp(req.socket?.remoteAddress);
 const chain=String(req.headers['x-forwarded-for']||'').split(',').map(s=>s.trim());
 return chain.length>=hops?canonicalIp(chain[chain.length-hops]):'';
}
export function hashes({secret,key,ip,device}){
 if(typeof secret!=='string'||secret.length<32)throw problem(503,'REWARDS_SETUP','Rewards belum dikonfigurasi.');
 if(!canonicalIp(ip)||!/^dev_[a-zA-Z0-9_-]{12,100}$/.test(device||''))throw problem(400,'DEVICE_REQUIRED','Peranti atau rangkaian belum dapat disahkan.');
 const h=(type,value)=>crypto.createHmac('sha256',secret).update(JSON.stringify([key,type,value])).digest('hex');
 return {ipHash:h('ip',canonicalIp(ip)),deviceHash:h('device',device)};
}
export function validateVisitor(owner,visitor,kind,now){
 if(owner.uid===visitor.uid||owner.emailKey===visitor.emailKey)throw problem(409,'SELF_REWARD','Akaun sendiri tidak layak.');
 if(owner.deviceHash===visitor.deviceHash||owner.ipHash===visitor.ipHash)throw problem(409,'DUPLICATE_NETWORK_DEVICE','Peranti atau IP sama tidak layak.');
 if(kind==='referral'){
  if(!Number.isFinite(visitor.createdAt)||visitor.createdAt<owner.startedAt||visitor.createdAt>now||now-visitor.createdAt>72*3600000)throw problem(409,'NEW_ACCOUNT_REQUIRED','Referral mesti akaun baharu selepas jemputan dibuat (dalam 72 jam).');
  if(owner.shareUid===visitor.uid)throw problem(409,'DISTINCT_VISITOR','Gunakan seorang lagi pelawat untuk tugasan ini.');
 }else if(kind==='share'){
  if(!owner.referralUid)throw problem(409,'REFERRAL_FIRST','Lengkapkan referral dahulu.');
  if(owner.referralUid===visitor.uid||owner.referralDeviceHash===visitor.deviceHash||owner.referralIpHash===visitor.ipHash)throw problem(409,'DISTINCT_VISITOR','Perkongsian mesti disahkan oleh pelawat lain dengan peranti dan IP berbeza.');
 }else throw problem(400,'INVALID_ACTION','Tugasan tidak sah.');
}
export function createRewards({db,settings,monthRef,participantsRef,winnerRef,secret,hops,getIdentity,getAuthUser,guard,quizRequired=false,interestOnly=false,now=Date.now}){
 const keyNow=()=>malaysiaMonth(now());
 const activeKey=async()=>interestOnly?keyNow():settings.ensure?(await settings.ensure()).campaign.key:keyNow();
 const previewKey=async()=>interestOnly?keyNow():settings.get?(await settings.get()).campaign.key:keyNow();
 const digest=(type,value)=>crypto.createHmac('sha256',secret).update(JSON.stringify([type,value])).digest('hex');
 const root=key=>db.collection(interestOnly?'azobssRewardsInterestMonths':'azobssRewardsMonths').doc(key);
 const profiles=key=>root(key).collection(interestOnly?INTEREST_TTL_GROUPS[0]:'profiles');
 const tokens=key=>root(key).collection(interestOnly?INTEREST_TTL_GROUPS[1]:'tokens');
 const locks=key=>root(key).collection(interestOnly?INTEREST_TTL_GROUPS[2]:'locks');
 const reviews=key=>root(key).collection(interestOnly?INTEREST_TTL_GROUPS[3]:'reviews');
 const retained=(key,row)=>interestOnly?{...row,expiresAt:new Date(Date.parse(nextMonth(key)+'-01T00:00:00+08:00')+90*86400000)}:row;
 const consent=req=>req.body?.interestConsent===INTEREST_POLICY;
 const lockRefs=(key,row)=>[locks(key).doc('device_'+row.deviceHash),locks(key).doc('ip_'+row.ipHash),locks(key).doc('email_'+row.emailKey)];
 const getData=snap=>snap.exists?snap.data():null;
 const passed=row=>row?.quizPolicy===QUIZ_POLICY&&row?.quizScore===QUIZ_TOTAL&&Number.isFinite(row.quizPassedAt);
 const isEntry=quizRequired?validQuizRewardEntry:validRewardEntry;
 const status=row=>({points:points(row),accountVerified:!!row?.accountVerified,referralVerified:!!row?.referralUid,shareVerified:!!row?.shareUid,
  eligible:!interestOnly&&qualified(row)&&(!quizRequired||passed(row)),joined:!interestOnly&&!!row?.joined&&(!quizRequired||passed(row)),token:row?.token||'',policy:REWARDS_POLICY,monthKey:row?.monthKey||keyNow(),
  ...(interestOnly?{interestOnly:true,interestPolicy:INTEREST_POLICY,interestRegistered:row?.interestConsentVersion===INTEREST_POLICY,interestCompleted:row?.interestConsentVersion===INTEREST_POLICY&&qualified(row)}:
    quizRequired?{quizRequired:true,quizPassed:passed(row),quizScore:row?.quizScore??null,quizRetryAt:row?.quizRetryAt||0,...(qualified(row)&&!passed(row)?{quizQuestions:quizQuestions()}:{} )}:{})});
 async function identity(req,key){
  if(!db||!secret||secret.length<32)throw problem(503,'REWARDS_SETUP','Rewards belum dikonfigurasi. Hubungi AZOBSS.');
  const id=await getIdentity(req);
  if(!id?.uid||!/^[-a-z0-9_.]{1,80}$/i.test(id?.username||''))throw problem(401,'LOGIN_REQUIRED','Log masuk dan lengkapkan profil AZOBSS dahulu.');
  if(!id.authEmail)throw problem(403,'EMAIL_VERIFICATION_REQUIRED','Sahkan e-mel akaun dahulu.');
  const account=await getAuthUser(id.uid);
  if(!account||account.disabled||!account.emailVerified||String(account.email||'').toLowerCase()!==id.authEmail)throw problem(403,'EMAIL_VERIFICATION_REQUIRED','Akaun mesti aktif dengan e-mel disahkan.');
  const device=String(req.body?.deviceId||'');
  return {authEmail:id.authEmail,uid:id.uid,username:String(id.username).toLowerCase(),emailKey:digest('email',id.authEmail),createdAt:Date.parse(account.metadata?.creationTime),...hashes({secret,key,ip:clientIp(req,hops),device})};
 }
 function assertOpen(record,winner,key){
  const config=validateSettings(record?.config||{}), campaign=record?.campaign;
  if(interestOnly){if(!config.registrationOpen)throw problem(403,'DRAW_CLOSED','Pendaftaran minat dijeda.');return;}
  if((campaign&&(campaign.key!==key||campaign.status==="closed"))||winner.exists||!config.registrationOpen||(scheduledAt(config,campaign?.dueMonth||key)!==null&&now()>=scheduledAt(config,campaign?.dueMonth||key)))throw problem(403,'DRAW_CLOSED','Penyertaan ditutup atau dijeda.');
 }
 function checkLocks(snapshots,uid){
  if(snapshots.some(x=>x.exists&&x.data().uid!==uid))throw problem(409,'DUPLICATE_NETWORK_DEVICE','Akaun, e-mel, peranti atau IP ini telah digunakan oleh akaun lain bulan ini.');
 }
 function writeLocks(tx,refs,uid,key){for(const ref of refs)tx.set(ref,retained(key,{uid}),{merge:true});}
 async function recordReview(key,id,kind,error){
  if(!['DUPLICATE_NETWORK_DEVICE','DISTINCT_VISITOR','VISITOR_USED','SELF_REWARD','TEMPORARY_EMAIL'].includes(error.code))return;
  const ref=reviews(key).doc(digest('review',id.uid+'|'+kind+'|'+error.code));
  await db.runTransaction(async tx=>{const snap=await tx.get(ref),previous=getData(snap);tx.set(ref,retained(key,{username:id.username,kind,reason:error.code,state:'held',firstAt:previous?.firstAt||now(),lastAt:now(),attempts:(previous?.attempts||0)+1}));});
 }
 // Read-only account progress while campaign is closed. Never creates profiles,
 // tokens, locks, reward credits, or competition entries.
 async function preview(req,code='REWARDS_COMPLIANCE_PENDING'){
  const key=await previewKey(),id=await getIdentity(req);
  if(!id?.uid)throw problem(401,'LOGIN_REQUIRED','Log masuk untuk menyemak mata Rewards.');
  const account=await getAuthUser(id.uid);
  if(!account||account.disabled)throw problem(403,'LOGIN_REQUIRED','Akaun tidak aktif.');
  const verified=!!id.authEmail&&account.emailVerified===true&&String(account.email||'').toLowerCase()===id.authEmail;
  const base={...status({monthKey:key,accountVerified:verified}),eligible:false,joined:false,token:'',
   campaignPaused:true,previewOnly:true,campaignCode:code};
  if(!verified||!db)return base;
  return db.runTransaction(async tx=>{
   const row=getData(await tx.get(profiles(key).doc(id.uid)));
   if(!row||row.uid!==id.uid)return base;
   const validEntry=row.joined&&row.username?isEntry(getData(await tx.get(participantsRef(key).doc(row.username)))):false;
   return {...status({...row,accountVerified:true}),quizQuestions:undefined,eligible:false,joined:!!validEntry,token:'',
    campaignPaused:true,previewOnly:true,campaignCode:code,disqualified:!!row.joined&&(!quizRequired||passed(row))&&!validEntry};
  });
 }
 async function start(req){
  const key=await activeKey(),identityRow=await identity(req,key),{authEmail,...id}=identityRow,ref=profiles(key).doc(id.uid),refs=lockRefs(key,id);
  if(interestOnly&&!consent(req)){
   const previous=await db.runTransaction(async tx=>{
    const [snap,cfg]=await Promise.all([tx.get(ref),tx.get(settings.reference())]);
    assertOpen(cfg.exists?cfg.data():{},null,key);
    return getData(snap);
   });
   if(!previous)return {...status({monthKey:key,accountVerified:true}),interestConsentRequired:true};
  }
  try{await guard?.check(req,identityRow,'status',ref);}catch(error){await recordReview(key,id,'account',error).catch(()=>{});throw error;}
  return db.runTransaction(async tx=>{
   const [snap,winner,cfg,...ls]=await Promise.all([tx.get(ref),tx.get(winnerRef(key)),tx.get(settings.reference()),...refs.map(r=>tx.get(r))]);
   const previous=getData(snap);
   assertOpen(cfg.exists?cfg.data():{},winner,key);
   if(previous){
    if(previous.deviceHash!==id.deviceHash||previous.ipHash!==id.ipHash){
     // Do not rebind a campaign to a different device/IP. Read status only.
     return {...status(previous),quizQuestions:undefined,networkChanged:true,...(previous.joined&&(!quizRequired||passed(previous))?{disqualified:!isEntry(getData(await tx.get(participantsRef(key).doc(previous.username))))}:{})};
    }
    checkLocks(ls,id.uid);return {...status(previous),...(previous.joined&&(!quizRequired||passed(previous))?{disqualified:!isEntry(getData(await tx.get(participantsRef(key).doc(previous.username))))}:{})};
   }
   checkLocks(ls,id.uid);
   const token=crypto.randomBytes(24).toString('hex');
   if(interestOnly&&!consent(req))throw problem(403,'INTEREST_CONSENT_REQUIRED','Sahkan notis pendaftaran minat dahulu.');
   const row=retained(key,{...id,token,monthKey:key,accountVerified:true,startedAt:now(),joined:false,...(interestOnly?{interestConsentVersion:INTEREST_POLICY,interestConsentAt:now()}:{})});
   tx.create(ref,row);tx.create(tokens(key).doc(token),retained(key,{uid:id.uid}));writeLocks(tx,refs,id.uid,key);
   return status(row);
  }).catch(async error=>{await recordReview(key,id,'account',error).catch(()=>{});throw error;});
 }
 async function claim(req){
  if(interestOnly&&!consent(req))throw problem(403,'INTEREST_CONSENT_REQUIRED','Sahkan notis pendaftaran minat dahulu.');
  const key=await activeKey(),identityRow=await identity(req,key),{authEmail,...visitor}=identityRow;
  const token=String(req.body?.token||''),kind=String(req.body?.kind||'');
  if(!/^[a-f0-9]{48}$/.test(token)||!['referral','share'].includes(kind))throw problem(400,'INVALID_LINK','Pautan Rewards tidak sah atau tamat.');
  try{await guard?.check(req,identityRow,'claim');}catch(error){await recordReview(key,visitor,kind,error).catch(()=>{});throw error;}
  return db.runTransaction(async tx=>{
   const [target,winner,cfg]=await Promise.all([tx.get(tokens(key).doc(token)),tx.get(winnerRef(key)),tx.get(settings.reference())]);
   assertOpen(cfg.exists?cfg.data():{},winner,key);
   if(!target.exists)throw problem(404,'INVALID_LINK','Pautan Rewards tidak sah atau tamat.');
   const ownerRef=profiles(key).doc(target.data().uid),ownerSnap=await tx.get(ownerRef),owner=getData(ownerSnap);
   if(!owner)throw problem(404,'INVALID_LINK','Pautan Rewards tidak sah.');
   validateVisitor(owner,visitor,kind,now());
   const field=kind==='referral'?'referralUid':'shareUid';
   if(owner[field]){
    if(owner[field]===visitor.uid)return {ok:true,already:true};
    throw problem(409,'TASK_COMPLETED','Tugasan pemilik pautan sudah lengkap.');
   }
   // One visitor may validate one task per campaign; referral also one lifetime.
   const claimRef=locks(key).doc('visitor_'+digest('visitor',visitor.uid));
   const foreverRef=db.collection(interestOnly?INTEREST_TTL_GROUPS[4]:'azobssRewardsReferralClaims').doc(digest('referral',interestOnly?key+'|'+visitor.uid:visitor.uid));
   const refs=lockRefs(key,visitor);
   const [claimSnap,foreverSnap, ...ls]=await Promise.all([tx.get(claimRef),tx.get(foreverRef),...refs.map(r=>tx.get(r))]);
   checkLocks(ls,visitor.uid);
   if(claimSnap.exists||(kind==='referral'&&foreverSnap.exists))throw problem(409,'VISITOR_USED','Akaun ini sudah mengesahkan tugasan lain.');
   const next={...owner,[field]:visitor.uid,[kind+'DeviceHash']:visitor.deviceHash,[kind+'IpHash']:visitor.ipHash,[kind+'At']:now()};
   let entryRef=null,entry=null;
   if(!interestOnly&&!quizRequired&&qualified(next)&&!next.joined){
    entryRef=participantsRef(key).doc(owner.username);
    const existing=await tx.get(entryRef);
    if(existing.exists&&!existing.data().deleted&&validRewardEntry(existing.data()))throw problem(409,'ALREADY_JOINED','Penyertaan sudah direkodkan.');
    next.joined=true;
    entry={id:key+'_'+owner.username,monthKey:key,usernameKey:owner.username,uid:owner.uid,name:owner.username,inviteCode:owner.username,rewardsPolicy:REWARDS_POLICY,rewardPoints:350,accountVerified:true,referralUid:next.referralUid,shareUid:next.shareUid,referralCount:1,productShareCount:1,deviceFingerprint:owner.deviceHash,ipAddress:owner.ipHash,joinedAtMs:now(),joinedAt:new Date(now()).toISOString(),deleted:false};
   }
   tx.set(ownerRef,retained(key,next));tx.create(claimRef,retained(key,{uid:visitor.uid,owner:owner.uid,kind,at:now(),...(interestOnly?{interestConsentVersion:INTEREST_POLICY,interestConsentAt:now()}:{})}));
   if(kind==='referral')tx.create(foreverRef,retained(key,{owner:owner.uid,monthKey:key,at:now()}));
   writeLocks(tx,refs,visitor.uid,key);
   if(entryRef){tx.set(entryRef,entry);tx.set(monthRef(key),{updatedAtMs:now()},{merge:true});}
   return {ok:true,already:false};
  }).catch(async error=>{await recordReview(key,visitor,kind,error).catch(()=>{});throw error;});
 }
 async function submitQuiz(req){
  if(interestOnly)throw problem(403,'REWARDS_COMPLIANCE_PENDING','Pendaftaran minat sahaja; cabutan rasmi belum dibuka.');
  if(!quizRequired)throw problem(404,'QUIZ_UNAVAILABLE','Kuiz tidak tersedia.');
  const score=gradeQuiz(req.body?.answers);
  if(score===null)throw problem(400,'QUIZ_ANSWERS','Jawab semua lima soalan.');
  const key=await activeKey(),id=await identity(req,key),ref=profiles(key).doc(id.uid),refs=lockRefs(key,id);
  await guard?.check(req,id,'quiz');
  return db.runTransaction(async tx=>{
   const [snap,winner,cfg,...ls]=await Promise.all([tx.get(ref),tx.get(winnerRef(key)),tx.get(settings.reference()),...refs.map(r=>tx.get(r))]);
   assertOpen(cfg.exists?cfg.data():{},winner,key);
   const row=getData(snap);
   if(!qualified(row))throw problem(403,'QUIZ_NOT_ELIGIBLE','Lengkapkan 350 mata dahulu.');
   if(row.deviceHash!==id.deviceHash||row.ipHash!==id.ipHash)throw problem(409,'DUPLICATE_NETWORK_DEVICE','Gunakan peranti dan rangkaian asal.');
   checkLocks(ls,id.uid);
   const entryRef=participantsRef(key).doc(row.username),existing=getData(await tx.get(entryRef));
   if(existing&&(existing.deleted||existing.uid!==id.uid))throw problem(409,'ALREADY_JOINED','Penyertaan tidak boleh diubah. Hubungi AZOBSS.');
   if(passed(row)){
    if(!validQuizRewardEntry(existing))throw problem(409,'ALREADY_JOINED','Penyertaan perlu semakan AZOBSS.');
    return status(row);
   }
   const time=now();
   if(row.quizRetryAt>time)throw problem(429,'QUIZ_RETRY','Cuba semula selepas satu minit.');
   const next={...row,quizScore:score,quizAttempts:(row.quizAttempts||0)+1,quizLastAttemptAt:time};
   if(score!==QUIZ_TOTAL){next.quizRetryAt=time+60000;tx.set(ref,next);return status(next);}
   Object.assign(next,{quizPolicy:QUIZ_POLICY,quizPassedAt:time,quizRetryAt:0,joined:true});
   const entry={...existing,id:key+'_'+row.username,monthKey:key,usernameKey:row.username,uid:row.uid,name:existing?.name||row.username,inviteCode:row.username,
    rewardsPolicy:REWARDS_POLICY,rewardPoints:350,accountVerified:true,referralUid:row.referralUid,shareUid:row.shareUid,referralCount:1,productShareCount:1,
    deviceFingerprint:row.deviceHash,ipAddress:row.ipHash,joinedAtMs:time,joinedAt:new Date(time).toISOString(),deleted:false,
    quizPolicy:QUIZ_POLICY,quizScore:QUIZ_TOTAL,quizPassedAt:time};
   tx.set(ref,next);tx.set(entryRef,entry);tx.set(monthRef(key),{updatedAtMs:time},{merge:true});
   return status(next);
  });
 }
 async function audit(key,limit=80){
  if(!db)throw problem(503,'REWARDS_SETUP','Rewards belum dikonfigurasi.');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(key))throw problem(400,'INVALID_MONTH','Bulan tidak sah.');
  const snap=await profiles(key).get(),rows=snap.docs.map(doc=>doc.data());
  const clicks=rows.flatMap(row=>['referral','share'].filter(kind=>row[kind+'Uid']).map(kind=>({ref:row.username,valid:true,duplicate:false,reason:kind==='referral'?'REFERRAL_VERIFIED':'SHARE_VERIFIED',clickedAt:new Date(row[kind+'At']).toISOString()}))).sort((a,b)=>b.clickedAt.localeCompare(a.clickedAt));
  const reviewSnap=await reviews(key).get(),reviewRows=reviewSnap.docs.map(d=>d.data());
  const held=reviewRows.map(row=>({ref:row.username,valid:false,duplicate:row.reason!=='TEMPORARY_EMAIL',reason:'HELD_FOR_REVIEW: '+row.reason+' ('+row.kind+')',clickedAt:new Date(row.lastAt).toISOString()}));
  return {summary:{validClicks:clicks.length,uniqueSharers:rows.filter(row=>row.referralUid||row.shareUid).length,selfClicks:reviewRows.filter(x=>x.reason==='SELF_REWARD').length,duplicateClicks:reviewRows.filter(x=>!['SELF_REWARD','TEMPORARY_EMAIL'].includes(x.reason)).length,completed:rows.filter(qualified).length,held:reviewRows.length},clicks:[...clicks,...held].sort((a,b)=>b.clickedAt.localeCompare(a.clickedAt)).slice(0,limit)};
 }
 return {start,claim,status,audit,preview,submitQuiz};
}
