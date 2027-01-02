// Admin-only search. Keep external contacts and the OAuth grant in this tab's memory only.
const clean=v=>typeof v==='string'||typeof v==='number'?String(v).trim():'';
const fold=v=>clean(v).normalize('NFKD').replace(/\p{Mark}/gu,'').toLowerCase().replace(/\s+/g,' ');
const digits=v=>clean(v).replace(/\D/g,'');
const labels={
  courier:/^azobss\s*-\s*courier$/i,
  supplier:/^azobss\s*-\s*(dealer it|dealer printer|supplier)$/i,
  customer:/^azobss\s*-\s*customer(?: software)?$/i
};
function roleFor(names){
  if(names.some(v=>/personal|perlu semakan/i.test(v)))return '';
  const roles=Object.keys(labels).filter(k=>names.some(n=>labels[k].test(n)));
  return roles.length===1?roles[0]:'';
}
export function googleRows(people,groups){
  const names=new Map(groups.map(g=>[g.resourceName,g.name]));
  return people.flatMap(person=>{
    const tags=(person.memberships||[]).map(m=>names.get(m.contactGroupMembership?.contactGroupResourceName)).filter(Boolean);
    const role=roleFor(tags);
    if(!role)return [];
    const a=person.addresses?.[0]||{};
    const phones=person.phoneNumbers?.length?person.phoneNumbers:[{}];
    return phones.map(p=>({name:person.names?.[0]?.displayName,company:person.organizations?.[0]?.name,
      phone:p.canonicalForm||p.value,email:person.emailAddresses?.[0]?.value,address:a.formattedValue,
      postcode:a.postalCode,state:a.region,city:a.city,country:a.country,role,
      tags:tags.filter(n=>labels[role].test(n)).join(' '),source:'Google Contacts'}));
  });
}
// Match Malaysian local and international forms, including copied WhatsApp links.
// Only the phone keys are needed for exclusion. Never store or log the roster.
export function phoneKey(value){
  let text=clean(value).normalize('NFKC');
  if(!text)return '';
  if(/^https?:\/\//i.test(text)){
    try{
      const url=new URL(text);
      if(url.hostname==='wa.me')text=url.pathname;
      else if(/^(?:api|web)\.whatsapp\.com$/i.test(url.hostname))text=url.searchParams.get('phone')||'';
      else return '';
    }catch{return '';}
  }
  const d=digits(text.replace(/(?:;ext=|\bext\.?\s*|\bx)\d+$/i,'')).replace(/^00/,'');
  if(d.length<7)return '';
  if(/^60(?=0?[1-9]\d{7,9}$)/.test(d))return '0'+d.slice(2).replace(/^0/,'');
  if(!/^\s*(?:\+|00)/.test(text)&&/^1\d{8,9}$/.test(d))return '0'+d;
  return d;
}
const personalTag=name=>/^(?:019\s*[-–—]\s*)?personal(?:\s*[-–—:]|\s*$)/i.test(clean(name));
const businessTag=name=>/^(?:011\s*[-–—]\s*)?azobss(?:\s*[-–—:]|\s*$)/i.test(clean(name));
const manualPrivate=scope=>scope==='personal'||scope==='everyone';
const googleOnly=scope=>scope==='business'||manualPrivate(scope);
const scopeRole=scope=>scope==='registeredSuppliers'?'supplier':scope;

// Keep Google card identity separate from the phone choices displayed for that card.
function buildBook(people,groupNames,privateKeys,phoneId,emailId){
  const book=[],seen=new Set(),totals={everyone:0,personal:0,business:0};
  for(const p of people){
    if(p.resourceName&&seen.has(p.resourceName))continue;
    if(p.resourceName)seen.add(p.resourceName);
    const tags=(p.memberships||[]).map(m=>groupNames.get(m.contactGroupMembership?.contactGroupResourceName)).filter(Boolean);
    const numbers=new Map(),emails=(p.emailAddresses||[]).map(e=>clean(e.value)).filter(Boolean);
    for(const n of p.phoneNumbers||[]){
      const phone=clean(n.canonicalForm||n.value);
      if(phone&&!numbers.has(phoneKey(phone)||phone))numbers.set(phoneKey(phone)||phone,phone);
    }
    const privateCard=tags.some(personalTag);
    const overlap=[...numbers.values()].some(n=>privateKeys.has(phoneId(n)))||emails.some(e=>privateKeys.has(emailId(e)));
    const business=!privateCard&&!overlap&&tags.some(businessTag)&&!tags.some(t=>/perlu semakan/i.test(t));
    const section=privateCard?'personal':business?'business':'other';
    const card=++totals.everyone;
    if(section!=='other')totals[section]++;
    const a=p.addresses?.[0]||{},company=clean(p.organizations?.[0]?.name);
    const name=clean(p.names?.[0]?.displayName)||company||emails[0]||numbers.values().next().value||'Tanpa nama';
    const detail=tags.filter(t=>(businessTag(t)||personalTag(t))&&!/^(personal|azobss)$/i.test(t)).join(' · ');
    const source=privateCard?'Personal':business?'AZOBSS':overlap?'Semak · Personal':'Lain-lain';
    for(const phone of numbers.size?numbers.values():['']){
      book.push({card,section,name,phone,company,role:'google',email:emails[0],emails,
        address:a.formattedValue,postcode:a.postalCode,state:a.region,city:a.city,country:a.country,
        source,detail,tags:[source,...tags,...emails,...(p.addresses||[]).map(a=>a.formattedValue)].join(' ')});
    }
  }
  return {book,totals};
}
export function directoryMatches(snapshot,scope,query,records=[],vcf=[],allowed=snapshot?.allowed){
  if(!snapshot||!allowed)return [];
  if(scope==='all'){
    // Keep Google card IDs and separate delivery addresses. Website aliases of
    // private or conflicting numbers require confirmation even in all contacts.
    const extra=records.filter(r=>r.role==='registered'||r.role==='customer').map(r=>{
      const check=!allowed(r,'customer');
      return check?{...r,review:true,detail:'Semak kategori sebelum guna'}:r;
    });
    return searchDirectory([...snapshot.book,...extra],query,'all');
  }
  if(googleOnly(scope)){
    const rows=snapshot.book.filter(r=>scope==='everyone'||scope===r.section);
    return searchDirectory(rows,query,'google');
  }
  const role=scopeRole(scope);
  if(!Object.hasOwn(labels,role))return [];
  return searchDirectory([...snapshot.rows,...vcf,...records],query,role,allowed)
    .filter(row=>role!=='supplier'||scope==='registeredSuppliers'||row.role==='supplier');
}

export function directorySnapshot(people,groups){
  const privateGroups=new Set(groups.filter(g=>personalTag(g.name)).map(g=>g.resourceName).filter(Boolean));
  const groupNames=new Map(groups.map(g=>[g.resourceName,g.name]));
  const roots=new Set(groups.filter(g=>/^(?:019\s*[-–—]\s*)?personal$/i.test(clean(g.name))).map(g=>g.resourceName));
  const index=new Map(),privateKeys=new Set();
  let hasRoot=false,hasPrivatePhone=false;
  const phoneId=value=>{const k=phoneKey(value);return k&&'p:'+k};
  const emailId=value=>clean(value)&&'e:'+clean(value).toLowerCase();
  // Conflicting roles or a private/review identifier always override another source.
  for(const person of people){
    const memberships=(person.memberships||[]).map(m=>m.contactGroupMembership?.contactGroupResourceName);
    const tags=memberships.map(id=>groupNames.get(id)).filter(Boolean);
    const privateContact=memberships.some(id=>privateGroups.has(id));
    if(memberships.some(id=>roots.has(id)))hasRoot=true;
    const phones=(person.phoneNumbers||[]).flatMap(p=>[phoneId(p.canonicalForm),phoneId(p.value)]).filter(Boolean);
    if(privateContact&&phones.length)hasPrivatePhone=true;
    const role=roleFor(tags);
    if(!privateContact&&!role&&!tags.some(t=>/perlu semakan/i.test(t)||Object.values(labels).some(re=>re.test(t))))continue;
    for(const k of [...phones,...(person.emailAddresses||[]).map(e=>emailId(e.value))]){
      if(!k)continue;
      if(privateContact)privateKeys.add(k);
      index.set(k,privateContact||!role||(index.has(k)&&index.get(k)!==role)?'blocked':role);
    }
  }
  if(!hasRoot||!hasPrivatePhone)throw Error('personal-label');
  function withCards(imported){
    const roles=new Map(index);
    for(const row of imported){
      for(const id of [phoneId(row.phone),emailId(row.email)]){
        if(id)roles.set(id,roles.has(id)&&roles.get(id)!==row.role?'blocked':row.role);
      }
    }
    return function allowed(row,scope){
      const expected=scope||(row.role==='registered'?null:row.role);
      const ids=[row.phone,row.whatsapp,row.whatsappNumber,row.customerPhone,row.phoneNumber,
        /^[+()\d .-]+$/.test(clean(row.name))?row.name:''].map(phoneId);
      ids.push(emailId(row.email),emailId(row.customerEmail));
      const known=ids.map(k=>roles.get(k)).filter(Boolean);
      if(known.some(role=>role==='blocked'||(expected&&role!==expected)))return false;
      // A registered account can supplement a PO only for a verified dealer or supplier.
      if(row.role==='registered'&&scope==='supplier'&&!known.includes('supplier'))return false;
      const suffix=clean(row.name).match(/ - (Dealer IT|Dealer Printer|Supplier|Courier|Customer(?: Software)?|Family|Friends|Others|Kerja Ukur|Khidmat Pelanggan|Bilik Sewa|Rumah Sewa|Praktikal|Personal|Perlu Semakan)$/i);
      return !suffix||!!expected&&labels[expected]?.test('AZOBSS - '+suffix[1]);
    };
  }
  const allowed=withCards([]);
  return {...buildBook(people,groupNames,privateKeys,phoneId,emailId),allowed,withCards,rows:googleRows(people,groups).filter(row=>allowed(row,row.role))};
}
// Only an opt-out flag is persisted. No Google access tokens or contact data on disk.
export function googleParameters(user,automatic){
  const hint=user?.providerData?.find(p=>p.providerId==='google.com')?.email||
    (user?.emailVerified?user.email:'');
  if(automatic&&!hint)return null;
  return {...(hint?{login_hint:hint}:{}),...(automatic?{prompt:'none'}:{})};
}
async function googleSync(auth,automatic){
  const user=auth.currentUser;
  if(!user)throw Error('Sila log masuk semula.');
  const {GoogleAuthProvider,reauthenticateWithPopup}=await import('https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js');
  const provider=new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/contacts.readonly');
  if(auth.currentUser?.uid!==user.uid)throw Error('session');
  provider.setCustomParameters(googleParameters(user,automatic));
  const result=await reauthenticateWithPopup(user,provider);
  const token=GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if(!token||result.user.uid!==user.uid)throw Error('Google ID tidak sepadan.');
  return async()=>{
    async function list(path,field,params={}){
      const rows=[];
      let pageToken='';
      do{
        const search=new URLSearchParams({pageSize:'1000',...params});
        if(pageToken)search.set('pageToken',pageToken);
        const response=await fetch('https://people.googleapis.com/v1/'+path+'?'+search,{
          headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit',redirect:'error',
          signal:AbortSignal.timeout(20000)
        });
        if(!response.ok)throw Error('Google '+response.status);
        const data=await response.json();
        rows.push(...(data[field]||[]));pageToken=data.nextPageToken;
      }while(pageToken);
      return rows;
    }
    const groups=await list('contactGroups','contactGroups',{groupFields:'name,groupType'});
    const people=await list('people/me/connections','connections',{personFields:'names,emailAddresses,phoneNumbers,addresses,organizations,memberships',sources:'READ_SOURCE_TYPE_CONTACT'});
    return directorySnapshot(people,groups);
  };
}
// WhatsApp shares selected contacts as vCards. No chat scraping or message access.
export function cards(raw){
  return raw.replace(/\r?\n[ \t]/g,'').split(/BEGIN:VCARD/i).slice(1).flatMap(block=>{
    const lines=block.split(/END:VCARD/i)[0].split(/\r?\n/);
    const get=k=>lines.filter(l=>l.split(/[:;]/)[0].split('.').pop().toUpperCase()===k)
      .map(l=>l.slice(l.indexOf(':')+1).replace(/\\([,;\\])/g,'$1').replace(/\\n/gi,' ').trim());
    const name=get('FN')[0]||get('N')[0]?.split(';').reverse().join(' ').trim();
    const labels=get('CATEGORIES').flatMap(v=>v.split(',')).map(v=>v.trim());
    const match=name?.match(/ - (Dealer IT|Dealer Printer|Customer(?: Software)?|Supplier|Courier)$/i);
    if(match)labels.push('AZOBSS - '+match[1]);
    const role=roleFor(labels);
    if(!role||!name)return [];
    return get('TEL').filter(v=>digits(v).length>=7).map(phone=>({role,name,phone:phone.replace(/^tel:/i,''),
      email:get('EMAIL')[0],company:get('ORG')[0]?.split(';')[0],address:get('ADR')[0]?.split(';').filter(Boolean).join(', '),source:'vCard',tags:labels.join(' ')}));
  });
}
export function searchDirectory(rows,query,role,allowed=()=>true){
  const terms=fold(query).split(' ').filter(Boolean);
  const numeric=/^[+()\d\s.-]+$/.test(query)?digits(query).replace(/^0060|^60/,'0'):'';
  const results=new Map();
  for(const r of rows){
    if(!allowed(r,role))continue;
    if(role!=='all'&&r.role!==role&&!(r.role==='registered'&&role!=='courier'))continue;
    const phone=clean(r.phone);
    if(role==='courier'&&(digits(phone).length<7||!/^\+?[\d ().-]+$/.test(phone)))continue;
    const name=clean(r.name)||clean(r.company)||clean(r.username)||phone||clean(r.email);
    if(!name)continue;
    const display=globalThis.AZPhone?.display(phone)||phone;
    const hay=fold([name,display,phone,r.email,r.company,r.username,r.tags,r.address,r.city,r.postcode,r.state,r.source].join(' '));
    const phones=[digits(display),digits(phone),phoneKey(phone)];
    const phoneMatch=numeric&&phones.some(n=>n.includes(numeric)||n.includes(digits(query)));
    if(!phoneMatch&&!terms.every(t=>hay.includes(t)||(/^\d+$/.test(t)&&phones.some(n=>n.includes(t)))))continue;
    const key=JSON.stringify([r.card,r.billingUid,r.label,fold(name),phoneKey(phone)||digits(display),fold(r.email),fold(r.address),fold(r.company),r.postcode,r.city,r.state,r.country]);
    if(!results.has(key))results.set(key,{...r,name,phone,display});
  }
  return [...results.values()].sort((a,b)=>Number(b.role===role)-Number(a.role===role)||
    Number(fold(b.name).startsWith(fold(query)))-Number(fold(a.name).startsWith(fold(query))));
}
export function checkoutRow(r){
  const a=r.shippingAddress||r.deliveryAddress||{},c=r.checkoutContact||{};
  const parts=r.shippingAddressParts||a;
  const city=clean(parts.city||c.city),postcode=clean(parts.postcode||c.postcode);
  const state=clean(parts.state||c.state),country=clean(parts.country||c.country);
  const street=clean(a.street||a.address);
  const address=clean(a)||clean(a.fullAddress)||(street?[street,[postcode,city].filter(Boolean).join(' '),state,country].filter(Boolean).join(', '):clean(r.customerAddress));
  return {name:r.customerName||[c.firstName,c.lastName].filter(Boolean).join(' '),phone:r.customerPhone||c.phone||r.whatsappNumber,
    whatsapp:r.whatsapp,whatsappNumber:r.whatsappNumber,phoneNumber:r.phoneNumber,email:r.customerEmail||c.email,address,city,postcode,state,country,company:r.customerCompany||c.company,
    role:'customer',source:r.source==='website'?'Pembelian online':'Jualan'};
}
// Payment identifiers are requested only for a selected billing contact.
async function savedProfilePage(auth,params){
  const user=auth.currentUser;
  if(!user)throw Error('Sesi tamat');
  const res=await fetch('https://azobss-backend.onrender.com/api/admin/pc-shop/customer-profiles?'+new URLSearchParams(params),{
    headers:{Authorization:'Bearer '+await user.getIdToken()},cache:'no-store',signal:AbortSignal.timeout(15000)});
  const data=await res.json();
  if(!res.ok||!data.ok||user!==auth.currentUser)throw Error('Profil tidak tersedia');
  return data;
}
export function savedProfileRows(profiles,users){
  const byUid=new Map(users.filter(u=>u.uid).map(u=>[u.uid,u]));
  return profiles.flatMap(p=>{
    const u=byUid.get(p.uid)||{};
    const name=p.fullName||u.name,phone=p.phone||u.phone,email=p.email||u.email;
    const info={name,phone,email,company:p.company,role:'registered',source:'Profil pelanggan',username:u.username};
    const rows=[];
    if(p.company||p.billingAddress||p.companyEmail)rows.push({...info,name:p.company||name,email:p.companyEmail||email,
      tags:[name,phone,email].join(' '),source:'Bil syarikat',address:p.billingAddress,billingUid:p.uid,revision:p.revision});
    
    for(const [i,a] of [...p.addresses.entries()].sort(([i],[j])=>Number(j===p.main)-Number(i===p.main))){
      const address=[a.street,[a.postcode,a.city].filter(Boolean).join(' '),a.state,a.country].filter(Boolean).join(', ');
      rows.push({...info,...a,name:a.recipient||name,phone:a.phone||phone,address,tags:[a.label,name,phone,email].join(' '),
        detail:[a.label,i===p.main?'★ Utama':''].filter(Boolean).join(' · '),source:'Alamat pelanggan'});
    }
    if(p.fullName||p.phone||p.email)rows.push(info);
    return rows;
  });
}
async function profilePages(auth){
  const all=[];let cursor='';
  do{
    const data=await savedProfilePage(auth,cursor?{cursor}:{});
    all.push(...data.profiles);
    if(data.next&&data.next===cursor)throw Error('Halaman berulang');
    cursor=data.next;
  }while(cursor);
  return all;
}

const byId=id=>document.getElementById(id);
const fields=['name','phone','email','address','company','postcode','city','state','country'];
function target(input){
  if(!input?.matches?.('input:not([disabled]):not([readonly]),textarea:not([disabled]):not([readonly])'))return;
  if(input.id==='azShippingWhatsAppNumber1805')return {role:'courier',inputs:{phone:input}};
  const card=input.closest('.sl-recipient');
  const service=input.closest('#intakeManualForm,#intakeContactForm');
  const counter=input.closest('#counterForm');
  const biz=input.closest('#azBizModal');
  const prefix=biz?'azBizParty':'salesReceiptCustomer';
  const inputs={};
  for(const key of fields){
    const el=card?card.querySelector('[data-sl-field="'+key+'"]'):service?service.elements.namedItem(key):counter?counter.elements.namedItem('customer'+key[0].toUpperCase()+key.slice(1)):byId(prefix+key[0].toUpperCase()+key.slice(1));
    if(el)inputs[key]=el;
  }
  if(!Object.values(inputs).includes(input))return;
  return {inputs,role:['purchase-order','supplier-purchase'].includes(biz?.dataset.type)?'supplier':'customer',card,biz};
}
function node(tag,text,cls=''){
  const el=document.createElement(tag);el.className=cls;el.textContent=text;
  if(tag==='button')el.type='button';
  return el;
}
export function mountDirectory({auth,observeCounterAdmin,users,sales,shipping}){
  const style=document.createElement('link');style.rel='stylesheet';style.href='/assets/css/azobss-admin-directory-v1908.css?v=1924';document.head.append(style);
  let unwatch,withCards=null,allowed=null,expiry,attempted=false;
  const preference=()=> 'azobss.directory.disabled.'+owner;
  function remember(disabled){
    try{if(disabled)localStorage.setItem(preference(),'1');else localStorage.removeItem(preference());}catch{}
  }
  function autoConnect(){
    if(!active||!valid()||loading||refresh||attempted||!googleParameters(auth.currentUser,true))return;
    if(!navigator.userActivation?.isActive)return;
    try{if(localStorage.getItem(preference()))return;}catch{return;}
    attempted=true;
    void sync(true,true);
  }
  const protectedSearch=()=>!!allowed&&!loading&&Date.now()-last<300000;
  function clearProtection(){
    clearTimeout(expiry);allowed=null;withCards=null;directory=null;refresh=null;last=0;
  }
  let profileCache;
  function profiles(){
    if(!profileCache||profileCache.uid!==owner||profileCache.until<Date.now()){
      const entry=profileCache={uid:owner,until:Date.now()+60000};
      entry.request=profilePages(auth).catch(e=>{if(entry===profileCache)profileCache=null;throw e});
    }
    return profileCache.request;
  }
  window.addEventListener('azobss:profile-updated',()=>{profileCache=null});
  const beforeEdit=new WeakMap();
  let owner='',active=null,directory=null,vcf=[],refresh=null,last=0,loading=false,status='',watch=false,session=0;
  const valid=()=>owner&&auth.currentUser?.uid===owner;
  function close(){
    if(!active)return;
    clearTimeout(expiry);
    active.input.setAttribute('aria-expanded','false');active.input.removeAttribute('aria-controls');active.input.removeAttribute('aria-activedescendant');active.box.remove();active=null;
  }
  function cancel(){
    if(!active)return;
    const {input,inputs,role,original,query}=active;
    close();
    if(!input.isConnected||input.value!==query||input.value===original)return;
    if(input===inputs.phone&&role!=='courier'&&window.AZPhone)window.AZPhone.set(input,original);
    else input.value=original;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function reset(){
    profileCache=null;close();session++;attempted=false;owner='';clearProtection();vcf=[];loading=false;status='';
  }
  function scopeMenu(ctx){
    const scope=ctx.scope=node('select','');
    scope.setAttribute('aria-label','Kategori carian kenalan');
    scope.autocomplete='off';
    scope.add(new Option('Semua Kenalan','all'));
    scope.add(new Option('Customer','customer'));
    scope.add(new Option('Dealer IT, Dealer Printer dan Supplier','supplier'));
    if(ctx.role==='supplier')scope.add(new Option('Termasuk akaun pembekal berdaftar','registeredSuppliers'));
    scope.add(new Option('Courier','courier'));
    scope.add(new Option('Semua AZOBSS','business'));
    scope.add(new Option('Personal','personal'));
    scope.add(new Option('Google sahaja (termasuk Personal)','everyone'));
    ctx.mode=scope.value='all';
    scope.onchange=()=>{
      if(active!==ctx||!valid())return;
      ctx.mode=scope.value;
      render();
      ctx.input.focus({preventScroll:true});
    };
    ctx.box.append(scope);
  }

  // Confirm only the field, never the parent form or an implicit first match.
  function acceptField(ctx){
    if(ctx!==active||ctx.accept.disabled)return;
    if(ctx.index<0)return close();
    const option=ctx.list.children[ctx.index];
    if(option&&!option.disabled)pick(ctx,ctx.hits[ctx.index]);
  }
  async function pick(ctx,row){
    if(active!==ctx||!valid()||!protectedSearch()||!ctx.hits.includes(row)||ctx.scope.value!==ctx.mode||
       (ctx.mode==='all'?(!row.card&&!['registered','customer'].includes(row.role)):googleOnly(ctx.mode)?!row.card||(ctx.mode!=='everyone'&&row.section!==ctx.mode):!allowed(row,scopeRole(ctx.mode)))||
       (ctx.role==='courier'&&digits(row.phone).length<7)||!ctx.input.isConnected||!ctx.input.getClientRects().length||ctx.input.disabled||
       target(ctx.input)?.role!==ctx.role)return close();
    const {inputs,role,biz}=ctx;
    const invoice=inputs.name?.id==='salesReceiptCustomerName';
    const privateFields=(biz?['azBizPartyBrn','azBizPartyTin']:invoice?['salesReceiptCustomerTin','salesReceiptCustomerIdNo']:[]).map(byId).filter(Boolean);
    const values=role==='courier'?{phone:row.phone}:row;
    if((row.review||(row.card&&row.section!=='business'))&&!window.confirm('Gunakan kenalan '+row.source+' ini dalam borang? Maklumat hanya disalin apabila anda sahkan.'))return cancel();
    if(role!=='courier'&&(privateFields.some(el=>el.value.trim())||Object.entries(inputs).some(([k,el])=>el!==ctx.input&&el.value.trim()&&
      !['country'].includes(k)&&fold(el.value)!==fold(k==='phone'?row.display:row[k])))&&
      !window.confirm('Gantikan maklumat kenalan dengan '+row.name+'? Medan yang tiada dalam pilihan ini termasuk TIN dan nombor ID lama akan dikosongkan.'))return cancel();
    let billing;
    if(row.billingUid&&privateFields.length){
      const original=[...Object.values(inputs),...privateFields].map(el=>[el,el.value]);
      if(ctx.picking)return;
      ctx.picking=true;
      try{
        billing=await savedProfilePage(auth,{billing:row.billingUid});
        if(billing.revision!==row.revision)throw Error('changed');
      }catch{
        profileCache=null;
        if(ctx===active){ctx.status='Buka semula carian untuk menyemak butiran bil.';render();}
        return;
      }finally{ctx.picking=false;}
      if(active!==ctx||!valid()||!protectedSearch()||!ctx.hits.includes(row)||ctx.scope.value!==ctx.mode||
        original.some(([el,value])=>!el.isConnected||el.value!==value)||target(ctx.input)?.role!==ctx.role)return;
    }
    close();
    for(const el of privateFields)el.value='';
    if(billing){
      for(const [id,val] of Object.entries(invoice?{salesReceiptCustomerTin:billing.tin,salesReceiptCustomerIdNo:billing.brn,
        salesReceiptCustomerType:'business',salesReceiptCustomerIdType:billing.brn?'BRN':''}:{azBizPartyTin:billing.tin,azBizPartyBrn:billing.brn})){
        const el=byId(id);if(el&&!el.disabled&&!el.readOnly)el.value=val||'';
      }
    }
    for(const [k,el] of Object.entries(inputs)){
      if(el.disabled||el.readOnly)continue;
      const value=clean(values[k]);
      if(k==='phone'&&role!=='courier'&&window.AZPhone)window.AZPhone.set(el,value);
      else el.value=value;
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
    }
    if(ctx.card&&row.label){
      const type=ctx.card.querySelector('[data-sl-field="addressType"]');
      const addressType=({home:'Home',office:'Office',other:'Other',rumah:'Home',pejabat:'Office','lain-lain':'Other'})[fold(row.label)];
      if(type&&addressType&&Array.from(type.options).some(o=>o.value===addressType)){
        type.value=addressType;type.dispatchEvent(new Event('change',{bubbles:true}));
      }
    }
    ctx.input.dispatchEvent(new Event('azobss:contact-selected',{bubbles:true}));
  }
  // Reserve real form space on phones, including landscape. Never nest the
  // interactive controls in the input's label or the courier number flex row.
  const compact=window.matchMedia('(max-width: 820px), (max-width: 1000px) and (max-height: 500px)');
  function positionMode(ctx){
    const {input,box}=ctx;
    if(ctx.inline===compact.matches)return;
    ctx.inline=compact.matches;
    box.classList.toggle('az-dir-inline',ctx.inline);
    if(ctx.inline){
      box.removeAttribute('popover');
      box.removeAttribute('style');
      (input.closest('label,.sl-wa-number')||input).after(box);
    }else{
      (input.closest('dialog[open]')||document.body).append(box);
      if(box.showPopover){box.popover='manual';box.showPopover();}
    }
  }
  function place(){
    if(!active)return;
    const {input,box}=active,b=input.getBoundingClientRect();
    if(!input.isConnected||!b.width)return close();
    positionMode(active);
    if(active.inline)return;
    if(b.bottom<0||b.top>innerHeight)return close();
    const width=Math.min(innerWidth-20,Math.max(380,b.width));
    const below=innerHeight-b.bottom-12,above=b.top-12,up=below<255&&above>below;
    Object.assign(box.style,{width:width+'px',left:Math.max(10,Math.min(b.left,innerWidth-width-10))+'px',
      top:up?'auto':(b.bottom+5)+'px',bottom:up?(innerHeight-b.top+5)+'px':'auto',maxHeight:Math.max(120,Math.min(390,up?above:below))+'px'});
  }
  function render(){
    const ctx=active;if(!ctx||!valid())return;
    const {list,role,query,info,link,scope,mode}=ctx;
    const ready=protectedSearch();
    const hits=ready?directoryMatches(directory,mode,query,ctx.records,vcf,allowed):[];
    const cards=googleOnly(mode)?new Set(hits.map(r=>r.card)).size:0;
    const busy=!googleOnly(mode)&&ctx.busy;
    scope.value=mode;
    scope.disabled=!ready;
    ctx.box.classList.toggle('az-dir-private',manualPrivate(mode)||mode==='all');
    clearTimeout(expiry);
    if(ready)expiry=setTimeout(()=>{if(active===ctx&&valid())void sync(false);},Math.max(1,last+300000-Date.now()));
    ctx.input.removeAttribute('aria-activedescendant');ctx.index=-1;ctx.hits=hits;const fragment=document.createDocumentFragment();
    for(const row of ctx.hits){
      const btn=node('button','','az-dir-row');
      btn.tabIndex=-1;btn.id='az-choice-'+fragment.childElementCount;btn.setAttribute('role','option');
      btn.append(node('strong',row.name),node('small',[row.display,row.email,row.source].filter(Boolean).join(' · ')));
      if(row.detail)btn.append(node('small',row.detail));
      if(role==='courier'&&digits(row.phone).length<7){btn.disabled=true;btn.append(node('small','Tiada nombor sesuai'));}
      if(row.address&&role!=='courier')btn.append(node('small',row.address));
      btn.onclick=()=>pick(ctx,row);fragment.append(btn);
    }
    const sameSearch=ctx.lastQuery===query&&ctx.lastMode===mode;
    const scroll=sameSearch?list.scrollTop:0;
    ctx.lastMode=mode;ctx.lastQuery=query;
    list.replaceChildren(fragment);list.scrollTop=scroll;
    if(!ready)list.append(node('p',loading?'Menyemak label Personal…':'Sambung Google untuk menapis nombor Personal sebelum memaparkan cadangan. Anda masih boleh isi secara manual.'));
    else if(!hits.length)list.append(node('p',busy?'Memuatkan…':mode==='courier'?'Tiada padanan. Gunakan label AZOBSS - Courier atau masukkan nombor sendiri.':'Tiada padanan. Anda boleh isi sendiri.'));
    ctx.count.textContent=ready?(googleOnly(mode)?cards+' kenalan'+(hits.length>cards?' · '+hits.length+' pilihan':''):hits.length+' padanan'+(busy?' · Memuatkan rekod…':'')):'';
    ctx.count.hidden=!ready;
    ctx.accept.disabled=false;
    ctx.accept.title='Kekalkan nilai medan dan tutup carian';
    ctx.clear.hidden=!refresh&&!vcf.length;
    ctx.file.disabled=!ready;
    link.disabled=loading;link.textContent=loading?'Memuatkan…':refresh?'Segarkan Google':'Sambung Google';
    info.textContent=[status,ready?((manualPrivate(mode)||mode==='all')?'Termasuk Personal':'Personal ditapis'):'',googleOnly(mode)?'':ctx.status].filter(Boolean).join(' · ')||'Google baca sahaja · vCard WhatsApp berlabel AZOBSS atau nama mengikut kategori';
    place();
  }
  async function sync(connect,automatic=false){
    if(!valid()||loading)return;
    loading=true;status='';render();const seq=session;
    try{
      if(connect)attempted=true;
      const run=connect?await googleSync(auth,automatic):refresh;
      if(!run||seq!==session||!valid())return;
      const snapshot=await run();
      if(seq!==session||!valid())return;
      remember(false);withCards=snapshot.withCards;allowed=withCards(vcf);directory=snapshot;refresh=run;last=Date.now();
      const {everyone,business,personal}=snapshot.totals;
      status='Google · '+everyone+' kenalan · '+business+' AZOBSS · '+personal+' Personal';
    }catch(error){
      if(seq===session){
        if(active)active.mode='all';
        clearProtection();
        status=error.message==='personal-label'?'Label Personal tidak ditemui atau tiada nombor. Semak akaun Google.':automatic?'Pengesahan diperlukan. Tekan Sambung Google dan benarkan tetingkap log masuk.':'Google tidak bersambung. Cuba sambung semula.';
        if(error.message==='Google 401')attempted=false;
      }
    }finally{if(seq===session){loading=false;render();}}
  }
  async function open(input){
    const to=target(input);if(!to||!valid()||!input.isConnected||!input.getClientRects().length)return;
    if(active?.input===input)return;
    close();
    const box=node('div','','az-directory'),list=node('div','','az-dir-list');
    box.setAttribute('role','region');box.setAttribute('aria-label','Carian kenalan');
    const count=node('small',''),link=node('button','Sambung Google'),file=node('button','Buka .vcf');
    const header=node('div','','az-dir-head'),exit=node('button','×'),footer=node('div','','az-dir-foot'),info=node('small','');
    const original=beforeEdit.get(input)??input.value;
    beforeEdit.delete(input);
    const ctx=active={input,...to,box,original,query:original===input.value?'':input.value,list,count,info,link,records:[],busy:true};
    count.setAttribute('role','status');
    box.append(header);
    scopeMenu(ctx);
    list.id='az-contact-options';list.setAttribute('role','listbox');
    list.setAttribute('aria-label','Cadangan kenalan');
    input.setAttribute('aria-controls',list.id);
    input.autocomplete='off';
    if(input.tagName==='INPUT'&&['text','tel','email','search'].includes(input.type)){
      input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');
    }
    exit.setAttribute('aria-label','Batal carian');exit.title='Batal carian dan pulihkan nilai asal (Esc)';
    const actions=node('div','','az-dir-actions');
    const accept=ctx.accept=node('button','','az-dir-accept');
    accept.setAttribute('aria-label','Sahkan medan');
    accept.onclick=()=>acceptField(ctx);
    exit.onclick=cancel;
    actions.append(accept,exit);
    header.append(count,actions);
    footer.append(link,file);
    const clear=node('button','Putuskan');
    clear.onclick=()=>{remember(true);attempted=true;session++;clearProtection();vcf=[];loading=false;status='';close();};
    ctx.clear=clear;ctx.file=file;footer.append(clear);
    box.append(list,footer,info);
    positionMode(ctx);
    if(ctx.inline)input.scrollIntoView({block:'nearest',inline:'nearest'});
    input.setAttribute('aria-expanded','true');
    link.onclick=()=>{void sync(!refresh);render()};
    file.onclick=()=>{
      const picker=node('input','');picker.type='file';picker.accept='.vcf,text/vcard';
      const seq=session;
      picker.onchange=async()=>{
        const f=picker.files?.[0];if(!f)return;
        if(f.size>5000000){ctx.status='Had vCard 5 MB';render();return;}
        const rows=cards(await f.text());if(seq!==session||!valid())return;
        if(!protectedSearch())return;
        allowed=withCards(rows);vcf=rows;ctx.status=vcf.filter(r=>allowed(r,r.role)).length+' kenalan vCard untuk sesi ini';render();
      };picker.click();
    };
    render();
    if(refresh&&!protectedSearch())void sync(false);
    else autoConnect();
    const add=async(load,convert)=>{
      try{
        const rows=await load();
        if(ctx===active&&valid())ctx.records.push(...rows.map(convert));
      }catch{ctx.status='Sebahagian rekod belum dimuatkan';}
    };
    let waiting=true;
    const registered=users();
    const saved=add(async()=>savedProfileRows(await profiles(),await registered),r=>r);
    const recipients=Promise.all([saved,add(shipping,r=>({...r,role:'customer',source:'Penghantaran'}))]).finally(()=>{waiting=false;});
    await Promise.all([
      add(()=>registered,r=>({...r.parts,name:r.name,username:r.username,phone:r.phone,
        email:r.email,address:r.address,company:r.company,whatsapp:r.whatsapp,whatsappNumber:r.whatsappNumber,phoneNumber:r.phoneNumber,role:'registered',source:'Berdaftar'})),
      add(sales,checkoutRow)
    ]);
    if(ctx!==active||!valid())return;
    if(waiting)render();
    await recipients;
    if(ctx!==active||!valid())return;
    ctx.busy=false;render();
  }
  function focus(event){
    const input=event.target;
    if(!target(input))return;
    if(!watch){
      watch=true;
      unwatch=observeCounterAdmin(({state,user})=>{
        if(state!=='ready'){reset();if(state==='unavailable'){watch=false;unwatch?.();}return;}
        if(owner!==user.uid)reset();owner=user.uid;
        if(target(document.activeElement))void open(document.activeElement);
      });
    }
    if(valid()){void open(input);autoConnect();}
  }
  // A touch may turn into a scroll. Collapsing an inline row on pointerdown
  // also moves the next field or button before the browser delivers its click.
  let pointing=false,releasePointer;
  const outside=el=>active&&el!==active.input&&!active.box.contains(el);
  document.addEventListener('pointerdown',e=>{
    clearTimeout(releasePointer);pointing=true;
    if(outside(e.target)&&!active.inline)close();
  },true);
  // Touch focus can arrive after pointerup but before the synthesized click.
  document.addEventListener('pointerup',()=>{
    releasePointer=setTimeout(()=>{pointing=false;},450);
  },true);
  document.addEventListener('pointercancel',()=>{pointing=false;},true);
  document.addEventListener('focusin',e=>{
    if(compact.matches&&pointing)return;
    if(outside(e.target)){
      close();
    }
    focus(e);
  });
  document.addEventListener('click',e=>{
    pointing=false;
    if(outside(e.target)&&active.inline)close();
  },true);
  document.addEventListener('click',focus);
  document.addEventListener('beforeinput',e=>{
    if(e.isTrusted&&active?.input!==e.target&&target(e.target))beforeEdit.set(e.target,e.target.value);
  },true);
  document.addEventListener('input',e=>{
    if(!e.isTrusted||!target(e.target))return;
    if(active?.input!==e.target){focus(e);}
    if(active?.input===e.target){active.query=e.target.value;render();}
  });
  document.addEventListener('azobss:close-directory',close);
  document.addEventListener('keydown',e=>{
    const c=active;if(!c)return;
    if(e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();cancel();return;}
    if(e.target!==c.input)return;
    if(e.key==='Enter'&&(c.index>=0||c.input.tagName!=='TEXTAREA')){
      e.preventDefault();e.stopImmediatePropagation();acceptField(c);return;
    }
    if(!['ArrowDown','ArrowUp'].includes(e.key)||!c.hits.length)return;
    e.preventDefault();c.index=Math.max(0,Math.min(c.hits.length-1,c.index+(e.key==='ArrowDown'?1:-1)));
    Array.from(c.list.children).forEach((n,i)=>n.classList.toggle('az-active',i===c.index));
    c.accept.disabled=c.list.children[c.index].disabled;
    c.accept.title=c.accept.disabled?'Tiada nombor sesuai':'Gunakan kenalan yang disorot';
    c.input.setAttribute('aria-activedescendant',c.list.children[c.index].id);
    c.list.children[c.index].scrollIntoView({block:'nearest'});
  },true);
  window.addEventListener('scroll',e=>{if(active&&!active.box.contains(e.target))place()},true);
  window.addEventListener('resize',place);
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='hidden'&&active){
      if(manualPrivate(active.mode))cancel();
      else if(active.mode==='all'&&protectedSearch())close();
    }
    if(document.visibilityState==='visible'&&active&&valid()&&refresh&&!loading)void sync(false);
  });
  window.addEventListener('pagehide',()=>{reset();watch=false;unwatch?.();});
  document.addEventListener('close',e=>{if(active&&e.target.contains(active.input))close()},true);
  if(target(document.activeElement))focus({target:document.activeElement});
}
