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
async function googleSync(auth){
  const user=auth.currentUser;
  if(!user)throw Error('Sila log masuk semula.');
  const {GoogleAuthProvider,reauthenticateWithPopup}=await import('https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js');
  const provider=new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/contacts.readonly');
  provider.setCustomParameters({prompt:'select_account'});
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
    return googleRows(people,groups);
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
export function searchDirectory(rows,query,role){
  const terms=fold(query).split(' ').filter(Boolean);
  const numeric=/^[+()\d\s.-]+$/.test(query)?digits(query).replace(/^0060|^60/,'0'):'';
  const results=new Map();
  for(const r of rows){
    if(r.role!==role&&!(r.role==='registered'&&role!=='courier'))continue;
    const phone=clean(r.phone);
    if(role==='courier'&&(digits(phone).length<7||!/^\+?[\d ().-]+$/.test(phone)))continue;
    const name=clean(r.name)||clean(r.company)||clean(r.username)||phone||clean(r.email);
    if(!name)continue;
    const display=globalThis.AZPhone?.display(phone)||phone;
    const hay=fold([name,display,phone,r.email,r.company,r.username,r.tags,r.address,r.city,r.postcode,r.state,r.source].join(' '));
    if(numeric?![digits(display),digits(phone),digits(phone).replace(/^60/,'0')].some(n=>n.includes(numeric)):!terms.every(t=>hay.includes(t)))continue;
    const key=JSON.stringify([fold(name),digits(display),fold(r.email),fold(r.address),fold(r.company),r.postcode,r.city,r.state,r.country]);
    if(!results.has(key))results.set(key,{...r,name,phone,display});
  }
  return [...results.values()].sort((a,b)=>Number(b.role===role)-Number(a.role===role)||
    Number(fold(b.name).startsWith(fold(query)))-Number(fold(a.name).startsWith(fold(query))));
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
  const style=document.createElement('link');style.rel='stylesheet';style.href='/assets/css/azobss-admin-directory-v1908.css';document.head.append(style);
  let unwatch;
  const typed=new WeakMap();
  let owner='',active=null,google=[],vcf=[],refresh=null,last=0,loading=false,status='',watch=false,session=0;
  const valid=()=>owner&&auth.currentUser?.uid===owner;
  function close(){
    if(!active)return;
    active.input.setAttribute('aria-expanded','false');active.box.remove();active=null;
  }
  function reset(){
    close();session++;owner='';google=[];vcf=[];refresh=null;last=0;loading=false;status='';
  }
  function pick(ctx,row){
    if(active!==ctx||!valid()||!ctx.input.isConnected||!ctx.input.getClientRects().length||ctx.input.disabled||
       target(ctx.input)?.role!==ctx.role)return close();
    const {inputs,role,biz}=ctx;
    const invoice=inputs.name?.id==='salesReceiptCustomerName';
    const privateFields=(biz?['azBizPartyBrn','azBizPartyTin']:invoice?['salesReceiptCustomerTin','salesReceiptCustomerIdNo']:[]).map(byId).filter(Boolean);
    const values=role==='courier'?{phone:row.phone}:row;
    if(role!=='courier'&&(privateFields.some(el=>el.value.trim())||Object.entries(inputs).some(([k,el])=>el!==ctx.input&&el.value.trim()&&
      !['country'].includes(k)&&fold(el.value)!==fold(k==='phone'?row.display:row[k])))&&
      !window.confirm('Gantikan maklumat kenalan dengan '+row.name+'? Medan yang tiada dalam pilihan ini termasuk TIN dan nombor ID lama akan dikosongkan.'))return;
    close();
    for(const el of privateFields)el.value='';
    for(const [k,el] of Object.entries(inputs)){
      if(el.disabled||el.readOnly)continue;
      const value=clean(values[k]);
      if(k==='phone'&&role!=='courier'&&window.AZPhone)window.AZPhone.set(el,value);
      else el.value=value;
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
    }
    ctx.input.dispatchEvent(new Event('azobss:contact-selected',{bubbles:true}));
  }
  function place(){
    if(!active)return;
    const {input,box}=active,b=input.getBoundingClientRect();
    if(!input.isConnected||!b.width||b.bottom<0||b.top>innerHeight)return close();
    const width=Math.min(innerWidth-20,Math.max(380,b.width));
    const below=innerHeight-b.bottom-12,above=b.top-12,up=below<255&&above>below;
    Object.assign(box.style,{width:width+'px',left:Math.max(10,Math.min(b.left,innerWidth-width-10))+'px',
      top:up?'auto':(b.bottom+5)+'px',bottom:up?(innerHeight-b.top+5)+'px':'auto',maxHeight:Math.max(120,Math.min(390,up?above:below))+'px'});
  }
  function render(){
    const ctx=active;if(!ctx||!valid())return;
    const {list,role,search,info,more,link}=ctx;
    const hits=searchDirectory([...google,...vcf,...ctx.records],search.value,role);
    ctx.index=-1;ctx.hits=hits.slice(0,ctx.limit);list.replaceChildren();
    for(const row of ctx.hits){
      const btn=node('button','','az-dir-row');
      btn.append(node('strong',row.name),node('small',[row.display,row.email,row.source].filter(Boolean).join(' · ')));
      if(row.address&&role!=='courier')btn.append(node('small',row.address));
      btn.onclick=()=>pick(ctx,row);list.append(btn);
    }
    if(!hits.length)list.append(node('p',ctx.busy?'Memuatkan…':role==='courier'?'Tiada padanan. Gunakan label AZOBSS - Courier atau masukkan nombor sendiri.':'Tiada padanan. Anda boleh isi sendiri.'));
    more.hidden=hits.length<=ctx.limit;
    link.disabled=loading;link.textContent=loading?'Memuatkan…':refresh?'Segarkan Google':'Sambung Google';
    info.textContent=[status,ctx.status].filter(Boolean).join(' · ')||'Google baca sahaja · vCard WhatsApp berlabel AZOBSS atau nama mengikut kategori';
    place();
  }
  async function sync(connect){
    if(!valid()||loading)return;
    loading=true;const seq=session;
    try{
      const run=connect?await googleSync(auth):refresh;
      if(!run||seq!==session||!valid())return;
      const rows=await run();
      if(seq!==session||!valid())return;
      google=rows;refresh=run;last=Date.now();status=rows.length+' kenalan Google berlabel AZOBSS';
    }catch{
      if(seq===session){google=[];refresh=null;status='Google tidak bersambung. Semak izin Contacts dan People API atau buka fail .vcf.';}
    }finally{if(seq===session){loading=false;render();}}
  }
  async function open(input){
    const to=target(input);if(!to||!valid()||!input.isConnected||!input.getClientRects().length)return;
    if(active?.input===input)return;
    close();
    const box=node('div','','az-directory'),search=node('input',''),list=node('div','','az-dir-list');
    box.setAttribute('role','region');box.setAttribute('aria-label','Carian kenalan');
    const more=node('button','Lihat lagi'),link=node('button','Sambung Google'),file=node('button','Buka .vcf');
    const header=node('div','','az-dir-head'),exit=node('button','×'),footer=node('div','','az-dir-foot'),info=node('small','');
    const ctx=active={input,...to,box,search,list,more,info,link,limit:20,records:[],busy:to.role!=='courier'};
    search.type='search';search.autocomplete='off';search.placeholder=to.role==='courier'?'Cari kaunter courier…':to.role==='supplier'?'Cari pembekal atau pengguna…':'Cari nama, telefon, e-mel atau alamat…';
    if(typed.get(input)===input.value)search.value=input.value;
    typed.delete(input);
    search.setAttribute('aria-label',search.placeholder);exit.setAttribute('aria-label','Tutup carian');
    exit.onclick=close;header.append(search,exit);footer.append(link,file);
    if(refresh||vcf.length){
      const clear=node('button','Putuskan');clear.onclick=()=>{session++;google=[];vcf=[];loading=false;refresh=null;status='';close();};
      footer.append(clear);
    }
    box.append(header,list,more,footer,info);
    (input.closest('dialog[open]')||document.body).append(box);
    if(box.showPopover){box.popover='manual';box.showPopover();}
    input.setAttribute('aria-expanded','true');
    more.onclick=()=>{ctx.limit+=20;render()};
    search.oninput=()=>{ctx.limit=20;render()};
    link.onclick=()=>{void sync(!refresh);render()};
    file.onclick=()=>{
      const picker=node('input','');picker.type='file';picker.accept='.vcf,text/vcard';
      const seq=session;
      picker.onchange=async()=>{
        const f=picker.files?.[0];if(!f)return;
        if(f.size>5000000){ctx.status='Had vCard 5 MB';render();return;}
        const rows=cards(await f.text());if(seq!==session||!valid())return;
        vcf=rows;ctx.status=rows.length+' kenalan vCard untuk sesi ini';render();
      };picker.click();
    };
    render();
    if(refresh&&Date.now()-last>300000)void sync(false);
    if(to.role==='courier')return;
    const [u,s]=await Promise.allSettled([users(),sales()]);
    if(ctx!==active||!valid())return;
    if(u.status==='rejected'||s.status==='rejected')ctx.status='Sebahagian rekod belum dimuatkan';
    const records=(u.value||[]).map(r=>({...r.parts,name:r.name,username:r.username,phone:r.phone,
      email:r.email,address:r.address,company:r.company,role:'registered',source:'Berdaftar'}));
    if(to.role==='customer'){
      for(const r of s.value||[]){
        const addr=r.shippingAddress||r.deliveryAddress;
        records.push({...r.shippingAddressParts,name:r.customerName,phone:r.customerPhone||r.whatsappNumber,
          email:r.customerEmail,address:clean(r.customerAddress)||clean(addr)||addr?.fullAddress,company:r.customerCompany,
          role:'customer',source:r.source==='website'?'Pembelian online':'Jualan'});
      }
      for(const r of shipping())records.push({...r,role:'customer',source:'Penghantaran'});
    }
    ctx.records=records;ctx.busy=false;render();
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
    if(valid())void open(input);
  }
  document.addEventListener('focusin',e=>{if(active&&!active.box.contains(e.target)&&e.target!==active.input)close();focus(e)});
  document.addEventListener('click',focus);
  document.addEventListener('input',e=>{
    if(!e.isTrusted||!target(e.target))return;
    if(active?.input!==e.target){typed.set(e.target,e.target.value);focus(e);}
    if(active?.input===e.target){active.search.value=e.target.value;active.limit=20;render();}
  });
  document.addEventListener('pointerdown',e=>{if(active&&e.target!==active.input&&!active.box.contains(e.target))close()},true);
  document.addEventListener('azobss:close-directory',close);
  document.addEventListener('keydown',e=>{
    const c=active;if(!c)return;
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();return;}
    if(e.target!==c.input&&e.target!==c.search)return;
    if(e.key==='Enter'&&e.target===c.search&&c.index<0){e.preventDefault();e.stopImmediatePropagation();return;}
    if(e.key==='Enter'&&c.index>=0){e.preventDefault();e.stopImmediatePropagation();pick(c,c.hits[c.index]);return;}
    if(!['ArrowDown','ArrowUp'].includes(e.key)||!c.hits.length)return;
    e.preventDefault();c.index=Math.max(0,Math.min(c.hits.length-1,c.index+(e.key==='ArrowDown'?1:-1)));
    Array.from(c.list.children).forEach((n,i)=>n.classList.toggle('az-active',i===c.index));
    c.list.children[c.index].scrollIntoView({block:'nearest'});
  },true);
  window.addEventListener('scroll',e=>{if(active&&!active.box.contains(e.target))place()},true);
  window.addEventListener('resize',place);
  window.addEventListener('pagehide',()=>{reset();watch=false;unwatch?.();});
  document.addEventListener('close',e=>{if(active&&e.target.contains(active.input))close()},true);
  if(target(document.activeElement))focus({target:document.activeElement});
}
