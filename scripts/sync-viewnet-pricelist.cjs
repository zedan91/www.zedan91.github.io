'use strict';
const fs=require('node:fs'),path=require('node:path');
const {loadViewnetProducts,publicViewnetProducts}=require('../lib/azobss-viewnet-catalog-v1526');
const root=path.resolve(__dirname,'..');
const canonical='Upgrade-Parts/catalog-v1518.json',storefront='PC-Build/viewnet-storefront-v1526.json';
const fail=m=>{throw Error(m)};
const keys=(obj,allowed)=>{if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!allowed.includes(k)))fail('Unexpected or private field in feed');};
const str=(s,max=300)=>typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[<>\x00-\x1f]/.test(s);
function applyFeed(old,feed){
 keys(feed,['schema','supplier','currency','status','sourceDate','sourceSha256','products']);
 if(feed.schema!=='azobss-viewnet-price-feed-v1'||feed.supplier!=='viewnet'||feed.currency!=='MYR'||feed.status!=='complete')fail('Complete validated Viewnet feed required');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(feed.sourceDate)||!Number.isFinite(Date.parse(feed.sourceDate))||new Date(feed.sourceDate).toISOString().slice(0,10)!==feed.sourceDate||feed.sourceDate>new Date().toISOString().slice(0,10)||! /^[a-f0-9]{64}$/.test(feed.sourceSha256))fail('Invalid source date or checksum');
 if(feed.sourceDate<(old.latestSourceDate||old.date))fail('Refusing older supplier release');
 if(feed.sourceDate===old.latestSourceDate&&feed.sourceSha256===old.sourceFeed?.sha256&&old.sourceFeed?.status==='complete')return old;
 if(!Array.isArray(feed.products)||feed.products.length>10000)fail('Invalid products array');
 const prior=new Map(old.products.map(p=>[p.id,p])),categories=new Set(old.products.map(p=>p.category)),seen=new Set();let verified=0,notQuoted=0,newOptions=0;
 const products=feed.products.map(p=>{
  keys(p,['id','category','name','brand','specs','note','options']);
  if((!prior.has(p.id)&&!/^VNP-[a-f0-9]{12}$/.test(p.id))||seen.has(p.id)||!str(p.name)||!categories.has(p.category)||!Array.isArray(p.options)||!p.options.length||p.options.length>100)fail('Invalid or duplicate product '+p.id);
  seen.add(p.id);const prev=prior.get(p.id);
  if(prev&&(p.category!==prev.category||p.name!==prev.name||p.options.length<prev.options.length))fail('Existing identity/variant index changed '+p.id);
  if(p.brand!==undefined&&!str(p.brand,100)||p.note!==undefined&&!str(p.note,500)||p.specs!==undefined&&(!Array.isArray(p.specs)||p.specs.length>80||!p.specs.every(s=>str(s,500))))fail('Invalid metadata '+p.id);
  const options=p.options.map((o,i)=>{keys(o,['label','price','sourceStatus']);if(!str(o.label,150)||prev?.options[i]&&prev.options[i].label!==o.label)fail('Variant label/index changed '+p.id);if(i>=(prev?.options.length||0))newOptions++;
   if(o.sourceStatus==='not_quoted'){if(o.price!==null&&o.price!==0)fail('Unquoted option must have null or zero price');notQuoted++;return {label:o.label,price:0,sourceDate:feed.sourceDate,sourceStatus:'not_quoted'};}
   if(o.sourceStatus!=='verified'||!Number.isSafeInteger(o.price)||o.price<=0||o.price>200000||o.price%2!==0)fail('Invalid verified selling price '+p.id);verified++;return {label:o.label,price:o.price,sourceDate:feed.sourceDate,sourceStatus:'verified'};
  });
  return {...(prev||{id:p.id,name:p.name,category:p.category,image:'/assets/images/pc-product-unavailable.svg',imageKind:'illustration',specs:p.specs||[],...(p.brand?{brand:p.brand}:{}),...(p.note?{note:p.note}:{})}),options,sourceDate:feed.sourceDate};
 });
 if(old.products.some(p=>!seen.has(p.id)))fail('Missing existing ID; retain and mark every missing option not_quoted');
 const oldCount=old.products.flatMap(p=>p.options).filter(o=>o.sourceStatus!=='not_quoted').length;
 if(verified<Math.max(1,Math.floor(oldCount*.6)))fail('Verified count too low; manual review required');
 return {...old,latestSourceDate:feed.sourceDate,products,sourceFeed:{status:'complete',sha256:feed.sourceSha256,verifiedOptions:verified,notQuotedOptions:notQuoted,unverifiedOptions:0,newOptions}};
}

// Public verification-report compatibility: prices only, keyed to immutable catalogue variants.
// An unverified price is historical reference, never current/confirmed stock.
function applyVerificationReport(old,report){
 const crypto=require('node:crypto');
 const expected=new Map(old.products.flatMap(p=>p.options.map((o,i)=>[`${p.id}--${i}`,o])));
 if(!Array.isArray(report)||report.length!==expected.size||report.length>50000)fail('Verification report must cover every known variant; new models require full feed');
 const dateOK=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d&&d<=new Date().toISOString().slice(0,10);
 const priceOK=p=>Number.isSafeInteger(p)&&p>0&&p<=200000&&p%2===0;
 const rows=new Map();
 for(const r of report){
  keys(r,['id','status','oldPrice','price','sourceDate']);
  if(!expected.has(r.id)||rows.has(r.id)||!dateOK(r.sourceDate)||!['verified','new_verified','unverified','not_quoted'].includes(r.status))fail('Invalid, duplicate or unknown variant in verification report');
  if(r.oldPrice!==null&&r.oldPrice!==0&&!priceOK(r.oldPrice))fail('Invalid old selling price');
  if(r.status==='not_quoted'?(r.price!==null&&(!priceOK(r.price)||r.price!==r.oldPrice)):!priceOK(r.price))fail('Invalid selling price for '+r.id);
  rows.set(r.id,r);
 }
 // An already-withdrawn option can remain hidden with its original source date.
 const historicalWithdrawal=r=>{const o=expected.get(r.id);return r.status==='not_quoted'&&o?.sourceStatus==='not_quoted'&&r.sourceDate===o.sourceDate&&Number(o.price)===0&&(r.price===null||r.price===0);};
 const dates=report.filter(r=>r.status!=='unverified'&&!historicalWithdrawal(r)).map(r=>r.sourceDate);
 if(!dates.length)fail('No verified source date');
 const latest=dates.reduce((a,b)=>a>b?a:b);
 if(latest<(old.latestSourceDate||old.date)||dates.some(d=>d!==latest))fail('Older or mixed current source dates');
 const digest=crypto.createHash('sha256').update(JSON.stringify([...rows.values()].sort((a,b)=>a.id.localeCompare(b.id)))).digest('hex');
 if(old.sourceFeed?.reportContentSha256===digest)return old;
 let verified=0,notQuoted=0,unverified=0,newOptions=0;
 const products=old.products.map(p=>({...p,options:p.options.map((o,i)=>{
  const r=rows.get(`${p.id}--${i}`);
  if(r.status==='unverified'){
   if(r.sourceDate>=latest||o.sourceStatus==='not_quoted'||o.price!==r.price||r.sourceDate!==(o.sourceDate||p.sourceDate||old.date))fail('Unverified historical price cannot be changed or restored: '+r.id);
   unverified++;return {...o,sourceStatus:'previous',sourceDate:r.sourceDate};
  }
  if(r.status==='not_quoted'){notQuoted++;return {...o,price:0,sourceDate:historicalWithdrawal(r)?r.sourceDate:latest,sourceStatus:'not_quoted'};}
  verified++;if(r.status==='new_verified')newOptions++;
  return {...o,price:r.price,sourceDate:latest,sourceStatus:'verified'};
 })}));
 const oldCount=[...expected.values()].filter(o=>o.sourceStatus!=='not_quoted').length;
 if(verified<Math.max(1,Math.floor(oldCount*.6)))fail('Too few verified variants; manual review required');
 return {...old,latestSourceDate:latest,products,sourceFeed:{status:unverified?'partial':'complete',...(latest===old.latestSourceDate&&old.sourceFeed?.sha256?{sha256:old.sourceFeed.sha256}:{}),reportContentSha256:digest,verifiedOptions:verified,notQuotedOptions:notQuoted,unverifiedOptions:unverified,newOptions}};
}
function applyInput(old,input){return Array.isArray(input)?applyVerificationReport(old,input):applyFeed(old,input);}

function snapshot(data){const products=publicViewnetProducts(loadViewnetProducts({rootDir:root,env:{},catalogData:data}));return {version:1707,currency:'MYR',date:data.date,latestSourceDate:data.latestSourceDate,sourceFeed:data.sourceFeed,withdrawnIds:data.products.flatMap(p=>p.options.map((o,i)=>o.sourceStatus==='not_quoted'?`${p.id}--${i}`:null).filter(Boolean)),products};}
function write(file,data){const full=path.join(root,file),tmp=full+'.tmp';fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n');fs.renameSync(tmp,full);}
if(require.main===module){try{const old=JSON.parse(fs.readFileSync(path.join(root,canonical),'utf8'));const next=process.argv[2]==='--rebuild'?old:process.argv[2]==='--input'&&process.argv[3]?applyInput(old,JSON.parse(fs.readFileSync(process.argv[3],'utf8'))):fail('Usage: --input file.json or --rebuild');const pub=snapshot(next);if(next!==old)write(canonical,next);write(storefront,pub);console.log('Viewnet:',next.latestSourceDate,next.sourceFeed.status,pub.products.length,'priced options');}catch(e){console.error('Viewnet sync rejected:',e.message);process.exitCode=1;}}
module.exports={applyFeed,applyVerificationReport,applyInput,snapshot};
