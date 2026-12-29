(function(){
 'use strict';
 const model=window.azdmOfferModel,dialog=document.getElementById('softwarePackageDialog'),root=document.getElementById('azdm-license');
 if(!model||!dialog||!root)return;
 const $=s=>root.querySelector(s),plan=$('[name="azdm-plan"]'),quantity=$('[name="azdm-quantity"]'),buyToyyib=$('[data-azdm-buy]'),buyStripe=$('[data-azdm-buy-stripe]'),message=$('[data-azdm-message]');
 const buyChip=$('[data-azdm-buy-chip]'),buyBank=$('[data-azdm-buy-bank]'),bankDetails=$('[data-package-bank-details]');
 const providerButtons={chip:buyChip,'bank-transfer':buyBank,toyyibpay:buyToyyib,stripe:buyStripe};
 const paymentButtons=Object.values(providerButtons).filter(Boolean);
 const base='https://azobss-backend.onrender.com',money=v=>'RM'+(v/100).toFixed(2);
 function cleanRef(v){return String(v||'').trim().toLowerCase().replace(/[^a-z0-9_]/g,'').slice(0,40);}
 function parse(v){try{return v?JSON.parse(v):null}catch(_e){return null}}
 function staffReferral(productId){
  try{
   const id=String(productId||'').trim();
   const qs=new URLSearchParams(location.search);
   const urlProduct=String(qs.get('p')||qs.get('product')||'').trim();
   const urlRef=cleanRef(qs.get('r')||qs.get('ref')||'');
   if(urlRef&&(!urlProduct||!id||urlProduct===id)) return {username:urlRef,ref:urlRef,productId:id||urlProduct,sourcePage:'Software',openedAt:new Date().toISOString(),source:'package-url-ref'};
   if(id){
    const direct=parse(localStorage.getItem('azobssStaffShareReferral_'+id)||sessionStorage.getItem('azobssStaffShareReferral_'+id)||'');
    const ref=cleanRef(direct?.username||direct?.ref||'');if(ref)return {...direct,username:ref,ref,productId:id,sourcePage:'Software'};
   }
   const catalog=parse(localStorage.getItem('azobssSoftwareCatalogReferral')||'');
   const catalogRef=cleanRef(catalog?.username||catalog?.ref||'');
   const exp=Number(catalog?.expiresAtMs||0)||0;
   if(catalogRef&&(!exp||exp>Date.now()))return {...catalog,username:catalogRef,ref:catalogRef,productId:id||catalog?.productId||'',sourcePage:'Software',source:catalog?.source||'software-catalog-share'};
   const last=parse(localStorage.getItem('azobssLuckyLastProductShareOpen')||'');
   const lastRef=cleanRef(last?.ref||'');
   if(lastRef&&(!id||!last?.productId||String(last.productId)===id)&&last?.noCommission!==true&&last?.shareKind!=='free')return {username:lastRef,ref:lastRef,productId:id||last?.productId||'',sourcePage:last?.sourcePage||'Software',openedAt:last?.at||'',source:'last-product-open'};
  }catch(_e){}
  return null;
 }
 let offer=null,available=false,paymentMethods={toyyibpay:false,stripe:false},stripeMode='',requestId='',requestSelection='',pollTimer,pollCount=0,generation=0;
 const rows=document.getElementById('softwarePackageRows'),enabled=document.getElementById('softwarePackagesEnabled'),fields=document.getElementById('softwarePackageFields');
 let oldOffer=null;
 function toggleEditorFields(){fields.hidden=!enabled.checked;fields.querySelectorAll('input,select,button').forEach(x=>x.disabled=!enabled.checked);}
 async function headers(wait=false){
  for(let i=0;i<(wait?20:1);i++){
   const h=typeof window.azobssGetFirebaseAuthHeaders==='function'?await window.azobssGetFirebaseAuthHeaders(!!wait):{};
   if(h?.Authorization)return {...h,'Content-Type':'application/json'};
   if(wait)await new Promise(r=>setTimeout(r,200));
  }throw Error('Please sign in to your AZOBSS account first.');
 }
 async function call(path,options={}){
  const r=await fetch(base+path,{...options,cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(30000)});
  const d=await r.json();if(!r.ok||d.ok===false)throw Error(d.error||'Service is currently unavailable.');return d;
 }
 function signIn(){document.querySelector('#siteSignInButton,#loginButton,#loginBtn,[data-open-login]')?.click();}
 function row(p){
  const block=document.createElement('div');block.className='az-package-plan';block.dataset.planId=p.id;
  for(const [key,title,value,type,min,max] of [['label','Nama pakej',p.label,'text'],['days','Tempoh (hari)',p.days,'number',0,36500],['quantity','PC tetap (0 = pilih)',p.quantity,'number',0,100],['minimum','Minimum PC',p.min_quantity||1,'number',1,100],['price','Harga (RM)',p.amount_cents/100,'number',0.01,100000]]){
   const label=document.createElement('label');label.textContent=title;const input=document.createElement('input');input.dataset.packageField=key;input.value=value;input.type=type;
   if(type==='number'){input.min=min;input.max=max;input.step=key==='price'?'0.01':'1';}else input.maxLength=60;
   label.append(input);block.append(label);
  }
  const hint=document.createElement('small');hint.textContent='Tempoh 0 = tiada tamat. PC tetap 0 = customer pilih, harga setiap PC; minimum 2 = 2+ PCs. PC tetap > 0 = harga jumlah pakej, minimum mesti 1.';
  const remove=document.createElement('button');remove.type='button';remove.textContent='Buang pakej';remove.addEventListener('click',()=>block.remove());block.append(hint,remove);rows.append(block);
 }
 function loadEditor(item){
  oldOffer=item?.softwarePackages||null;
  const current=oldOffer||{...model.defaults(),enabled:false,product_id:item?.productId||'NEW',name:item?.name||'Software',fulfilment:'download',bulk_minimum:0,bulk_unit_cents:0,plans:[{id:'standard',label:'Standard',days:0,quantity:0,amount_cents:Math.max(100,Math.round(Number(String(item?.price||'10').replace(/[^\d.]/g,''))*100)||1000)}]};
  enabled.checked=current.enabled===true;fields.hidden=!enabled.checked;rows.replaceChildren();current.plans.forEach(row);
  document.getElementById('softwarePackageFulfilment').value=current.fulfilment||'azdm';
  document.getElementById('softwarePackageMax').value=current.max_quantity||100;
  document.getElementById('softwarePackageBulkMin').value=current.bulk_minimum||0;
  document.getElementById('softwarePackageBulkPrice').value=(current.bulk_unit_cents||0)/100;
  document.getElementById('softwareSupportEnabled').checked=item?.supportEnabled!==false;
  toggleEditorFields();
 }
 function readEditor(){
  const name=document.getElementById('softwareAdminName').value.trim(),id=document.getElementById('softwareAdminProductId').value.trim();
  const plans=[...rows.children].map(x=>{const v=k=>x.querySelector('[data-package-field="'+k+'"]').value;return {id:x.dataset.planId,label:v('label'),days:Number(v('days')),quantity:Number(v('quantity')),min_quantity:Number(v('minimum')),amount_cents:Math.round(Number(v('price'))*100)};});
  const value={enabled:enabled.checked,product_id:id,name,fulfilment:document.getElementById('softwarePackageFulfilment').value,max_quantity:Number(document.getElementById('softwarePackageMax').value),bulk_minimum:Number(document.getElementById('softwarePackageBulkMin').value),bulk_unit_cents:Math.round(Number(document.getElementById('softwarePackageBulkPrice').value)*100),plans};
  const result=enabled.checked?model.normalize(value):null;
  if(result&&document.getElementById('softwareAdminSubscriptionEnabled')?.checked)throw Error('Choose one sales method: software plans or the existing activation-code system.');
  return {softwarePackages:result,supportEnabled:document.getElementById('softwareSupportEnabled').checked};
 }
 async function saveEditor(item){
  const value=item.softwarePackages;
  if(oldOffer?.fulfilment==='azdm'&&oldOffer.enabled&&(!value||value.fulfilment!=='azdm'||value.product_id!==oldOffer.product_id))
   await call('/api/azdm/offers',{method:'POST',headers:await headers(),body:JSON.stringify({...oldOffer,enabled:false})});
  if(value?.fulfilment==='azdm')await call('/api/azdm/offers',{method:'POST',headers:await headers(),body:JSON.stringify(value)});
 }
 window.azdmSoftwareEditorLoad=loadEditor;window.azdmSoftwareEditorRead=readEditor;window.azdmSoftwareEditorSave=saveEditor;
 enabled.addEventListener('change',()=>{toggleEditorFields();if(enabled.checked){const type=document.getElementById('softwareAdminType');if(type.value!=='premium'){type.value='premium';type.dispatchEvent(new Event('change'));}}});
 document.getElementById('softwarePackageAdd').addEventListener('click',()=>{if(rows.children.length<10)row({id:'pack-'+crypto.randomUUID().slice(0,12),label:'New Plan',days:0,quantity:0,amount_cents:1000});});loadEditor(null);
 function calculate(){
  if(!offer){paymentButtons.forEach(b=>b.disabled=true);return;}const p=offer.plans.find(x=>x.id===plan.value);if(!p){paymentButtons.forEach(b=>b.disabled=true);return;}
  quantity.min=p.min_quantity||1;quantity.max=offer.max_quantity;quantity.disabled=p.quantity>0;if(p.quantity)quantity.value=p.quantity;
  try{const q=model.quote(offer,plan.value,Number(quantity.value));
   const pcs=q.quantity===1?'PC':'PCs';
   $('[data-azdm-summary]').textContent=q.fixed?`${q.quantity} ${pcs} = ${money(q.total_cents)}`:`${q.quantity} ${pcs} × ${money(q.unit_cents)} = ${money(q.total_cents)}`;
   $('[data-azdm-saving]').textContent=p.min_quantity?`Minimum ${p.min_quantity} PCs · ${money(q.unit_cents)} per PC.`:q.discount?'Bulk purchase discount applied.':!p.quantity&&p.days===0&&offer.bulk_minimum?`Buy ${offer.bulk_minimum} PCs or more in one purchase: ${money(offer.bulk_unit_cents)} per PC.`:'';
   if(offer.fulfilment==='azdm')$('[data-package-activation]').textContent=`After payment is verified, you receive ${q.quantity} unique serial ${q.quantity===1?'key':'keys'} via your AZOBSS account email. One key activates one PC.`;
   for(const [provider,button] of Object.entries(providerButtons)) if(button)button.disabled=!available||!paymentMethods[provider];
  }catch(e){$('[data-azdm-summary]').textContent=`Enter a whole number of PCs between ${quantity.min} and ${offer.max_quantity}.`;$('[data-azdm-saving]').textContent='';if(offer.fulfilment==='azdm')$('[data-package-activation]').textContent='Each PC receives a separate serial key after payment is verified.';paymentButtons.forEach(b=>b.disabled=true);}
 }
 function selectPlan(){const p=offer?.plans.find(x=>x.id===plan.value);if(p)quantity.value=p.quantity||Math.max(p.min_quantity||1,Math.min(offer.max_quantity,Number(quantity.value)||1));calculate();}
 function support(name='Software'){
  const d=document.getElementById('softwareSupportDialog');d.querySelector('[data-support-name]').textContent='Support for '+name;
  d.querySelector('[data-support-email]').href='mailto:zedan9107@gmail.com?subject='+encodeURIComponent('Support '+name);
  d.querySelector('[data-support-whatsapp]').href='https://wa.me/'+(window.AZStore?.digits||'601135600723')+'?text='+encodeURIComponent('I need help with '+name+'.');d.showModal();
 }
 async function open(productId,name='',mode='download'){
  const current=++generation;offer=null;available=false;paymentMethods={toyyibpay:false,stripe:false};stripeMode='';plan.replaceChildren();message.textContent='Loading plan options…';$('[data-azdm-summary]').textContent='';paymentButtons.forEach(b=>b.disabled=true);
  paymentButtons.forEach(button=>{button.hidden=true;});bankDetails.hidden=true;bankDetails.replaceChildren();
  document.getElementById('softwarePackageTitle').textContent=name?name+' · Choose Plan':'Choose Plan';if(!dialog.open)dialog.showModal();
  try{const d=await call((mode==='azdm'?'/api/azdm/catalog':'/api/software-packages/catalog')+'?product_id='+encodeURIComponent(productId));if(current!==generation)return;
   offer=model.normalize(d.offer);available=d.enabled===true;
   if(offer.fulfilment==='azdm'){paymentMethods=d.payment_methods||{};stripeMode=String(d.stripe_mode||'');}
   else {
    const settings=await window.AZOBSSBusinessCheckout.options('software');if(current!==generation)return;
    paymentMethods={chip:settings.chip,'bank-transfer':Boolean(settings.bank),toyyibpay:settings.toyyibpay,stripe:settings.stripe};
   }
   for(const [provider,button] of Object.entries(providerButtons)) if(button)button.hidden=!paymentMethods[provider];
   // Group AZDM terms together, then show single-PC before multi-PC choices.
   const plans=offer.fulfilment==='azdm'?[...offer.plans].sort((a,b)=>(a.days===0?Infinity:a.days)-(b.days===0?Infinity:b.days)||(a.quantity||a.min_quantity||1)-(b.quantity||b.min_quantity||1)):offer.plans;
   for(const p of plans){const o=document.createElement('option');o.value=p.id;o.textContent=p.label+(p.quantity?' · '+p.quantity+(p.quantity===1?' PC':' PCs'):p.min_quantity?' · '+p.min_quantity+'+ PCs':'')+' · '+money(p.amount_cents)+(p.quantity?'':' / PC');plan.append(o);}
   document.getElementById('softwarePackageTitle').textContent=offer.name+' · Choose Plan';quantity.value=1;
   $('[data-package-order-box]').hidden=offer.fulfilment!=='azdm';$('[data-azdm-orders]').replaceChildren();
   $('[data-package-activation]').textContent=offer.fulfilment==='azdm'?'After payment is verified, each PC receives one unique serial key via your AZOBSS account email.':'Payment and download use your AZOBSS account. Any account-specific pricing will be verified during checkout.';
   const methods=[];if(paymentMethods.toyyibpay)methods.push('ToyyibPay / FPX');if(paymentMethods.stripe)methods.push('Stripe / Card');
   message.textContent=!available?'Purchasing is not available yet. Contact Support for assistance.':(d.sandbox||stripeMode==='test')?`Payment test mode${methods.length?' · '+methods.join(' + '):''}.`:'';selectPlan();syncAccount();
  }catch(e){if(current===generation)message.textContent=e.message;}
 }
 window.azSoftwarePackagesOpen=open;
 document.addEventListener('click',e=>{
  const b=e.target.closest('[data-software-package-buy]');if(b){e.preventDefault();e.stopImmediatePropagation();open(b.dataset.softwarePackageBuy,b.dataset.productName,b.dataset.packageMode);return;}
  const help=e.target.closest('[data-software-support]');if(help){e.preventDefault();e.stopImmediatePropagation();support(help.dataset.productName||'Software');}
 },true);
 root.querySelector('[data-package-close]').addEventListener('click',()=>dialog.close());document.querySelector('[data-support-close]').addEventListener('click',()=>document.getElementById('softwareSupportDialog').close());
 $('[data-package-support]').addEventListener('click',()=>support(offer?.name||'Software'));$('[data-azdm-signin]').addEventListener('click',signIn);plan.addEventListener('change',selectPlan);quantity.addEventListener('input',calculate);
 const states={paid:'Payment verified.',pending:'Payment not yet verified.',cancelled:'Payment cancelled. Start a new checkout if needed.',creating:'Payment bill is being prepared.',creation_failed:'Payment bill could not be created.'};
 async function refreshOrders(){try{const d=await call('/api/azdm/orders',{headers:await headers(true)}),out=$('[data-azdm-orders]');out.replaceChildren();for(const r of d.orders){const p=document.createElement('p');const method={stripe:'Stripe',chip:'CHIP','bank-transfer':'Bank Transfer',toyyibpay:'ToyyibPay'}[String(r.payment_method||'').toLowerCase()]||'Payment';p.textContent=r.product_name+' · '+r.quantity+' PC · '+money(r.amount_cents)+' · '+method+' — '+(states[r.status]||r.status);out.append(p);}if(!d.orders.length)out.textContent='No orders yet.';}catch(e){$('[data-azdm-orders]').textContent=e.message;}}
 async function checkStatus(id){clearTimeout(pollTimer);try{const d=await call('/api/azdm/status?azdm_order='+encodeURIComponent(id),{headers:await headers(true)});message.textContent=(states[d.status]||d.status)+' Order ID: '+id;if(d.status==='paid'){requestId='';await refreshOrders();}else if(d.status==='pending'&&pollCount++<12)pollTimer=setTimeout(()=>checkStatus(id),5000);}catch(e){message.textContent=e.message;}}
 $('[data-azdm-refresh]').addEventListener('click',refreshOrders);
 function paymentUrlAllowed(url,method){
  if(url.protocol!=='https:')return false;const host=url.hostname.toLowerCase();
  if(method==='chip')return host==='gate.chip-in.asia'&&!url.username&&!url.password&&!url.port;
  if(method==='stripe')return host==='checkout.stripe.com'||host.endsWith('.stripe.com');
  return ['toyyibpay.com','dev.toyyibpay.com'].includes(host);
 }
 async function startCheckout(paymentMethod,button){
  if(!offer||!available||!button||button.disabled)return;paymentButtons.forEach(b=>b.disabled=true);
  try{const h=await headers(true),q=model.quote(offer,plan.value,Number(quantity.value));message.textContent='Preparing payment…';let result;
   if(offer.fulfilment==='azdm'){
    const selection=JSON.stringify([offer,plan.value,q.quantity,paymentMethod]);if(!requestId||requestSelection!==selection){requestId=crypto.randomUUID();requestSelection=selection;}
    try{const old=JSON.parse(sessionStorage.getItem('azdm-package-request')||'null');if(old?.selection===selection&&Date.now()-old.created<3*86400000)requestId=old.id;sessionStorage.setItem('azdm-package-request',JSON.stringify({id:requestId,selection,created:Date.now()}));}catch{}
    result=await call('/api/azdm/checkout',{method:'POST',headers:h,body:JSON.stringify({software_id:offer.product_id,plan:plan.value,quantity:q.quantity,request_id:requestId,payment_method:paymentMethod,staff_referral:staffReferral(offer.product_id)})});
    }else{
    const ref=staffReferral(offer.product_id);
    const endpoint={chip:'/api/chip/digital-checkout','bank-transfer':'/api/site/bank-transfer',stripe:'/api/stripe/digital-checkout',toyyibpay:'/api/create-payment'}[paymentMethod];
    result=await call(endpoint,{method:'POST',headers:h,body:JSON.stringify({product:{productId:offer.product_id,staffReferral:ref},productId:offer.product_id,softwarePackageId:plan.value,packageQuantity:q.quantity,staffReferral:ref,returnUrl:location.href.split('#')[0]})});
   }
   if(paymentMethod==='bank-transfer'){await window.AZOBSSBusinessCheckout.digitalBankRequest(bankDetails,result);calculate();return;}
   const url=new URL(result.payment_url||result.paymentUrl||result.url);if(!paymentUrlAllowed(url,paymentMethod))throw Error('Invalid payment link.');location.assign(url.href);
  }catch(e){message.textContent=e.message;if(/sign in/i.test(e.message))signIn();if(/order has changed|already been paid|previous payment|previous bill/i.test(e.message)){requestId='';requestSelection='';try{sessionStorage.removeItem('azdm-package-request');}catch{}}calculate();}
 }
 for(const [provider,button] of Object.entries(providerButtons)) button?.addEventListener('click',()=>startCheckout(provider,button));
 async function syncAccount(){try{await headers();$('[data-azdm-signin]').hidden=true;}catch{$('[data-azdm-signin]').hidden=false;$('[data-azdm-orders]').replaceChildren();clearTimeout(pollTimer);requestId='';}}
 window.addEventListener('azobss-auth-changed',()=>{generation++;clearTimeout(pollTimer);$('[data-azdm-orders]').replaceChildren();message.textContent='';requestId='';syncAccount();});dialog.addEventListener('close',()=>{generation++;clearTimeout(pollTimer);});
 const query=new URLSearchParams(location.search);if(query.get('azdm_order'))open(query.get('azdm_software')||'AZDM','AZDM','azdm').then(async()=>{await window.AZOBSSBusinessCheckout?.cancelReturn();await checkStatus(query.get('azdm_order'));});
})();
