(function(){
 'use strict';
 const base='https://azobss-backend.onrender.com',selected=new Set();let state={hiddenProductIds:[],hiddenStoreIds:[]},ready=false,admin=false,mode='all',rows=[],busy=false;
 const policyEndpoint='https://azobss-download-gateway.zedan9107.workers.dev/pc-catalog-visibility';
 const model=()=>window.AZOBSSPcModel,key=v=>String(v||'').toLowerCase();
 const hidden=p=>state.hiddenProductIds.includes(key(p.id||p.productId))||state.hiddenStoreIds.includes(model()?.storeKey(p));
 function visible(p,isAdmin=false){return ready&&(isAdmin?(mode==='hidden'?hidden(p):mode==='visible'?!hidden(p):true):!hidden(p));}
 let pending=null,failed=false,retryTimer;
 function status(){return ready?'ready':failed?'unavailable':'loading';}
 function changed(){
  window.dispatchEvent(new CustomEvent('azobss:pc-visibility-change'));
  decorate();
 }
 function accept(data,requiredRevision=0){
  if(!data?.ok||!Array.isArray(data.hiddenProductIds)||!Array.isArray(data.hiddenStoreIds)||!Number.isSafeInteger(data.revision)||data.revision<requiredRevision)return false;
  if(ready&&state.revision>=data.revision)return true;
  state=data;ready=true;failed=false;clearTimeout(retryTimer);changed();
  return true;
 }
 function refresh(requiredRevision=0){
  if(pending)return requiredRevision?pending.then(()=>ready&&state.revision>=requiredRevision?true:refresh(requiredRevision)):pending;
  if(!ready&&failed){failed=false;changed();}
  pending=(async()=>{
   for(const [url,timeout] of [[policyEndpoint,3000],[base+'/api/pc-shop/visibility',22000]]){
    try{
     const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(timeout)});
     if(response.ok&&accept(await response.json(),requiredRevision))return true;
    }catch{/* Try the other source while keeping visibility gated. */}
    if(ready&&state.revision>=requiredRevision)return true;
   }
   if(!ready){failed=true;changed();}
   return false;
  })().finally(()=>{pending=null;});
  return pending;
 }
 async function auth(){const h={...(await window.azobssGetFirebaseAuthHeaders?.(true)||{})};const k=sessionStorage.getItem('azobssAdminApiKey')||localStorage.getItem('azobssAdminApiKey')||localStorage.getItem('azobssLuckyDrawAdminKey');if(k)h['x-admin-key']=k;if(!h.Authorization&&!h['x-admin-key'])throw Error('Sign in as administrator first.');return {...h,'Content-Type':'application/json'};}
 async function save(payload){if(busy)return;const amount=payload.storeId?(model()?.stores[payload.storeId]||payload.storeId):payload.ids.length+' selected cards';if(!confirm((payload.hidden?'Hide ':'Show ')+amount+'? Existing customer requests will be retained.'))return;busy=true;decorate();try{const r=await fetch(base+'/api/admin/pc-shop/visibility',{method:'POST',headers:await auth(),body:JSON.stringify(payload),signal:AbortSignal.timeout(25000)}),d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Unable to save visibility.');selected.clear();if(!await refresh(d.revision))throw Error('Saved. Refresh the page to verify visibility.');}catch(e){alert(e.message);}finally{busy=false;decorate();}}
 function controls(){const toolbar=document.querySelector('.az-pc-shop-head');if(!toolbar)return;let panel=document.getElementById('azPcVisibility1537');if(!panel){panel=document.createElement('div');panel.id='azPcVisibility1537';panel.className='az-pc-visibility1537';panel.innerHTML='<label>Admin view <select data-pc-visible-mode><option value="all">All cards</option><option value="visible">Visible cards</option><option value="hidden">Hidden cards</option></select></label><label><input type="checkbox" data-pc-select-page> Select this page</label><span data-pc-selected-count>0 selected</span><button type="button" data-pc-bulk-hide>Hide selected</button><button type="button" data-pc-bulk-show>Show selected</button><label>Supplier <select data-pc-hide-store>'+Object.entries(model()?.stores||{}).map(([id,name])=>'<option value="'+id+'">'+name+'</option>').join('')+'</select></label><button type="button" data-pc-store-hide>Hide supplier</button><button type="button" data-pc-store-show>Show supplier</button><span data-pc-store-state></span>';toolbar.after(panel);panel.querySelector('[data-pc-visible-mode]').onchange=e=>{mode=e.target.value;selected.clear();changed();};panel.querySelector('[data-pc-select-page]').onchange=e=>{for(const card of document.querySelectorAll('[data-store-product]')){const id=card.dataset.storeProduct;if(e.target.checked){if(selected.size<100)selected.add(id);}else selected.delete(id);}decorate();};for(const [attr,value] of [['hide',true],['show',false]]){panel.querySelector('[data-pc-bulk-'+attr+']').onclick=()=>{if(selected.size)save({ids:[...selected],hidden:value});};panel.querySelector('[data-pc-store-'+attr+']').onclick=()=>save({storeId:panel.querySelector('[data-pc-hide-store]').value,hidden:value});}panel.querySelector('[data-pc-hide-store]').onchange=decorate;}
  panel.hidden=!admin;panel.querySelector('[data-pc-selected-count]').textContent=selected.size+' selected';for(const b of panel.querySelectorAll('button'))b.disabled=busy||((b.hasAttribute('data-pc-bulk-hide')||b.hasAttribute('data-pc-bulk-show'))&&!selected.size);const sid=panel.querySelector('[data-pc-hide-store]').value;const hiddenStore=state.hiddenStoreIds.includes(sid),status=panel.querySelector('[data-pc-store-state]'),selector=panel.querySelector('[data-pc-hide-store]');
  status.setAttribute('role','status');status.dataset.state=!ready?'unknown':hiddenStore?'hidden':'visible';
  status.textContent=!ready?'Visibility not confirmed':(model()?.stores[sid]||sid)+(hiddenStore?' · Hidden from customers':' · Visible to customers');
  for(const option of selector.options)option.textContent=(model()?.stores[option.value]||option.value)+(ready&&state.hiddenStoreIds.includes(option.value)?' · Hidden':'');
  panel.querySelector('[data-pc-store-hide]').disabled=busy||!ready||!sid||hiddenStore;
  panel.querySelector('[data-pc-store-show]').disabled=busy||!ready||!sid||!hiddenStore;
 }
 function decorate(){controls();for(const card of document.querySelectorAll('[data-store-product]')){const id=card.dataset.storeProduct,p=rows.find(x=>String(x.id)===id)||{id};card.classList.toggle('az-pc-hidden-card1537',hidden(p));let label=card.querySelector('[data-pc-select-label]');if(!admin){label?.remove();continue;}if(!label){label=document.createElement('label');label.dataset.pcSelectLabel='1';label.className='az-pc-select-card1537';const input=document.createElement('input');input.type='checkbox';input.dataset.pcSelect=id;label.append(input,document.createTextNode(' Select'));input.onchange=()=>{if(input.checked){if(selected.size>=100){input.checked=false;alert('Select up to100 cards.');return;}selected.add(id);}else selected.delete(id);decorate();};card.querySelector('.az-store-product-copy')?.prepend(label);}label.querySelector('input').checked=selected.has(id);label.querySelector('input').disabled=busy;let badge=card.querySelector('[data-pc-hidden-badge]');if(hidden(p)&&!badge){badge=document.createElement('small');badge.dataset.pcHiddenBadge='1';badge.textContent='Hidden from customers';label.after(badge);}if(!hidden(p))badge?.remove();}}
 window.AZOBSSPcVisibility={visible,hidden,refresh,accept,status,policy:()=>ready?state:null,setRows(next,isAdmin){rows=next;admin=isAdmin===true;decorate();}};
 window.addEventListener('azobss:pc-catalog-render',decorate);document.addEventListener('DOMContentLoaded',decorate,{once:true});window.addEventListener('focus',()=>refresh());setInterval(()=>{if(!document.hidden)refresh();},60000);refresh().then(ok=>{if(!ok&&!ready)retryTimer=setTimeout(refresh,1500);});
})();
