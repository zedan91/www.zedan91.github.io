import crypto from 'node:crypto';
import {problem} from './lucky-draw-rewards.js';
// Deliberately conservative exact-domain list; configurable additions, not an exhaustive reputation service.
const defaults=['mailinator.com','guerrillamail.com','guerrillamail.net','guerrillamail.org','guerrillamail.biz','guerrillamail.de','sharklasers.com','grr.la','yopmail.com','yopmail.fr','10minutemail.com','10minutemail.net','temp-mail.org','tempmail.com','dispostable.com','trashmail.com','getnada.com','maildrop.cc','throwawaymail.com','mintemail.com','emailondeck.com','moakt.com','mailnesia.com','fakeinbox.com'];
export function disposableEmail(email,extra=''){
 const domain=String(email||'').trim().toLowerCase().split('@').pop().replace(/\.$/,'');
 return [...defaults,...String(extra).toLowerCase().split(/[,\s]+/).filter(x=>/^[a-z0-9.-]+\.[a-z]{2,}$/.test(x))].some(x=>domain===x||domain.endsWith('.'+x));
}
export function createRewardGuard({db,secret,sitekey='',turnstileSecret='',extraDomains='',hostnames='www.azobss.com,azobss.com',now=Date.now,fetcher=globalThis.fetch}){
 const configured=!!(sitekey&&turnstileSecret);
 const partial=!!(sitekey||turnstileSecret)&&!configured;
 const hash=(type,value)=>crypto.createHmac('sha256',secret).update(JSON.stringify([type,value])).digest('hex');
 const coll=()=>db.collection('azobssRewardsGuard');
 const allowed=new Set(String(hostnames).split(',').map(s=>s.trim().toLowerCase()).filter(Boolean));
 const limits={status:[40,160],claim:[8,32],quiz:[8,32]};
 async function rate(id,action){
  const minute=Math.floor(now()/60000);
  const refs=[coll().doc(hash(action+'-uid',id.uid)),coll().doc(hash(action+'-ip',id.ipHash))];
  await db.runTransaction(async tx=>{
   const snaps=await Promise.all(refs.map(ref=>tx.get(ref)));
   const counts=snaps.map(s=>s.exists&&s.data().minute===minute?Number(s.data().count)||0:0);
   if(counts.some((c,i)=>c>=limits[action][i]))throw problem(429,'REWARDS_RATE_LIMIT','Terlalu banyak semakan. Cuba lagi dalam satu minit.');
   refs.forEach((ref,i)=>tx.set(ref,{minute,count:counts[i]+1,expiresAt:new Date((minute+2)*60000)}));
  });
 }
 async function verify(req,action){
  if(partial)throw problem(503,'REWARDS_BOT_SETUP','Pengesahan keselamatan belum dikonfigurasi sepenuhnya.');
  if(!configured)return;
  const token=typeof req.body?.turnstileToken==='string'?req.body.turnstileToken:'';
  if(!token||token.length>2048)throw Object.assign(problem(403,'REWARDS_BOT_REQUIRED','Pengesahan keselamatan automatik diperlukan.'),{sitekey});
  let data;
  try{
   const response=await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:turnstileSecret,response:token}),signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw Error('siteverify');
   data=await response.json();
  }catch{throw problem(503,'REWARDS_BOT_UNAVAILABLE','Pengesahan keselamatan tidak tersedia. Cuba semula.');}
  if(data.success!==true||data.action!=='rewards_'+action||!allowed.has(String(data.hostname||'').toLowerCase()))throw problem(403,'REWARDS_BOT_FAILED','Pengesahan keselamatan gagal. Cuba semula.');
  const ref=coll().doc(hash('turnstile',token));
  await db.runTransaction(async tx=>{
   if((await tx.get(ref)).exists)throw problem(403,'REWARDS_BOT_FAILED','Pengesahan keselamatan telah digunakan. Cuba semula.');
   tx.create(ref,{expiresAt:new Date(now()+600000)});
  });
 }
 async function check(req,id,action,profileRef){
  await rate(id,action);
  if(disposableEmail(id.authEmail,extraDomains))throw problem(403,'TEMPORARY_EMAIL','Gunakan alamat e-mel kekal yang telah disahkan.');
  if(partial)throw problem(503,'REWARDS_BOT_SETUP','Pengesahan keselamatan belum dikonfigurasi sepenuhnya.');
  if(action==='status'){
   // A read-only refresh of an existing monthly profile does not need another challenge.
   const exists=await db.runTransaction(async tx=>(await tx.get(profileRef)).exists);
   if(exists)return;
  }
  await verify(req,action);
 }
 return {check};
}
