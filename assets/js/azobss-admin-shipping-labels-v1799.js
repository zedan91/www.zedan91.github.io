/* Admin shipping label workspace; all saved label data is server-authorized. */
const BACKEND='https://azobss-backend.onrender.com/api/admin/shipping-labels';
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const carriers=['J&T Express','Pos Laju','Ninja Van','GDEX','DHL eCommerce','Lalamove','Other'];
const date=value=>value?new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'}).format(value):'';
let orders=[],history=[],sender={},selected=new Map(),historySelection=new Set(),mode='prepare',busy=false,query='',nextHistory='';
const maxBatch=50,maxParcels=10;
const dialog=$('azShippingDialog1799');
const request=async(action='',method='GET',data)=>{
 const headers={'Content-Type':'application/json',...await window.azobssGetFirebaseAuthHeaders?.(true)};
 if(!headers.Authorization)throw new Error('Administrator sign-in is required.');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),65000);
 let response;try{response=await fetch(BACKEND+action,{method,headers,cache:'no-store',signal:controller.signal,...(data?{body:JSON.stringify(data)}:{})});}
 catch(error){if(controller.signal.aborted)throw new Error('Server is taking too long. Please try again.');throw error;}finally{clearTimeout(timer);}
 if(response.ok&&response.headers.get('content-type')?.includes('application/pdf'))return response.blob();
 const result=await response.json().catch(()=>({}));
 if(!response.ok||result.ok!==true)throw new Error(result.error||'Shipping labels could not be loaded.');
 return result;
};
function notify(message,error=false){
 const el=$('azShippingFeedback1799');el.textContent=message;el.classList.toggle('error',error);
}
function setBusy(value){
 busy=value;
 for(const el of dialog.querySelectorAll('[data-sl-action], [data-sl-select], [data-sl-history-select], [data-sl-field], [data-sl-parcel-field]'))el.disabled=value;
 const count=mode==='history'?historySelection.size:selected.size;
 for(const name of ['save','print','pdf','copyBatch']){const el=dialog.querySelector('[data-sl-action="'+name+'"]');if(el)el.disabled=value||!count||(name==='save'&&mode==='history');}
}
export function refForLedger(row){
 if(!row||String(row.status).toLowerCase()!=='paid')return null;
 if(row.source==='manual'&&row.docId&&!/pickup|collection|ambil sendiri/i.test(String(row.shippingMethod||''))&&Array.isArray(row.items)&&row.items.some(item=>['physical','computer-it','hardware','computer','pc','electronics'].includes(String(item.procurementCategory||item.category).toLowerCase())))return {source:'manual',id:String(row.docId)};
 const pcId=String(row.orderId||row.paymentOrderId||'');
 if(pcId&&String(row.shippingMethod||'')==='Courier'&&(row.sourceName==='AZOBSS PC Build & Hardware'||String(row.raw?.source||'')==='pc-shop'||String(row.docId||'').startsWith('pcshop-')))return {source:'pc',id:pcId};
 return null;
}
function prepared(order){
 const saved=history.find(r=>r.key===order.key);
 return {key:order.key,source:order.source,id:order.id,reference:order.reference,items:order.items,revision:saved?.revision||0,
  recipient:{...(saved?.recipient||order.recipient)},parcels:saved?.parcels?.map(p=>({...p}))||[{number:1,courier:order.carrier||'',trackingNumber:order.trackingNumber||'',fragile:false}]};
}
function selectOrder(key,checked){
 if(checked){
  if(selected.size>=maxBatch){notify('Select up to 50 orders per batch.',true);return;}
  const order=orders.find(row=>row.key===key);if(order&&!selected.has(key))selected.set(key,prepared(order));
 }else selected.delete(key);
}
function matches(row){
 const needle=query.toLowerCase();
 return !needle||[row.reference,row.orderNo,row.recipient?.name,row.recipient?.phone,row.recipient?.address,...(row.items||[]).map(x=>x.name),...(row.parcels||[]).flatMap(x=>[x.courier,x.trackingNumber])].join(' ').toLowerCase().includes(needle);
}
function tracked(record){return record?.parcels?.filter(p=>p.trackingNumber).length||0;}
function renderList(){
 const list=$('azShippingList1799');
 if(mode==='history'){
  const rows=history.filter(matches);
  list.innerHTML=rows.length?rows.map(row=>`<label class="sl-list-card"><input type="checkbox" data-sl-history-select="${esc(row.key)}" ${historySelection.has(row.key)?'checked':''}><span><strong>${esc(row.reference)}</strong><small>${esc(row.recipient.name)} · ${esc(row.recipient.phone)}</small><small>${row.parcels.length} parcel(s) · ${tracked(row)} tracking recorded · ${esc(date(row.updatedAtMs))}</small><small>${esc(row.parcels.map(p=>p.trackingNumber).filter(Boolean).join(', '))}</small></span></label>`).join(''):'<p class="sl-empty">No saved shipping labels found.</p>';
  return;
 }
 const rows=orders.filter(matches);
 list.innerHTML=rows.length?rows.map(row=>{
  const record=history.find(r=>r.key===row.key);
  const badge=record?tracked(record)?'Tracking recorded':'Label saved':'Ready to prepare';
  return `<label class="sl-list-card"><input type="checkbox" data-sl-select="${esc(row.key)}" ${selected.has(row.key)?'checked':''}><span><strong>${esc(row.reference)}</strong><small>${esc(row.recipient.name||'Recipient missing')} · ${esc(row.recipient.phone||'No phone')}</small><small>${esc(row.items.slice(0,2).map(i=>i.qty+' × '+i.name).join(', '))}${row.items.length>2?' + '+(row.items.length-2)+' more':''}</small><span class="sl-state">${esc(badge)}</span></span></label>`;
 }).join(''):'<p class="sl-empty">No eligible paid delivery orders found.</p>';
}
function parcelFields(key,parcel,index){
 const options=[...new Set([...carriers,parcel.courier].filter(Boolean))];
 return `<div class="sl-parcel"><b>Parcel ${index+1}</b><label>Courier<select data-sl-parcel-field="courier" data-key="${esc(key)}" data-index="${index}"><option value="">Select courier</option>${options.map(x=>`<option ${x===parcel.courier?'selected':''} value="${esc(x)}">${esc(x)}</option>`).join('')}</select></label><label>Tracking number<input maxlength="80" value="${esc(parcel.trackingNumber||'')}" data-sl-parcel-field="trackingNumber" data-key="${esc(key)}" data-index="${index}" placeholder="Enter when available"></label><label class="sl-fragile"><input type="checkbox" data-sl-parcel-field="fragile" data-key="${esc(key)}" data-index="${index}" ${parcel.fragile?'checked':''}> Fragile</label></div>`;
}
function renderDetails(){
 const host=$('azShippingDetails1799');
 if(mode==='history'){
  const rows=history.filter(record=>historySelection.has(record.key));
  host.innerHTML=rows.length?rows.map(record=>`<article class="sl-edit-card"><header><h3>${esc(record.reference)}</h3><span>${record.parcels.length} parcel(s)</span></header><div class="sl-address-text"><strong>${esc(record.recipient.name)}</strong><br>${esc(record.recipient.phone)}<br>${esc(record.recipient.address)}</div><div class="sl-quick-actions"><button type="button" data-sl-action="copyRecipient" data-key="${esc(record.key)}">Copy Recipient</button><button type="button" data-sl-action="copyAll" data-key="${esc(record.key)}">Copy All Details</button></div><ul class="sl-record-tracking">${record.parcels.map(p=>`<li>Parcel ${p.number} · ${esc(p.courier||'No courier')} · ${esc(p.trackingNumber||'No tracking number')}</li>`).join('')}</ul><details><summary>Shipping history (${record.history?.length||0})</summary><ol>${(record.history||[]).slice().reverse().map(event=>`<li>${esc(date(event.atMs))} · ${esc(event.action)}<br>${esc((event.parcels||[]).map(p=>p.trackingNumber||'Label prepared').join(', '))}</li>`).join('')}</ol></details></article>`).join(''):'<p class="sl-empty">Select a past shipment to see tracking and print labels again.</p>';
 }else{
  host.innerHTML=selected.size?[...selected.values()].map(row=>`<article class="sl-edit-card"><header><h3>${esc(row.reference)}</h3><label>Parcels<select data-sl-field="count" data-key="${esc(row.key)}">${Array.from({length:maxParcels},(_,i)=>`<option value="${i+1}" ${row.parcels.length===i+1?'selected':''}>${i+1}</option>`).join('')}</select></label></header><div class="sl-recipient"><label>Recipient name<input data-sl-field="name" data-key="${esc(row.key)}" value="${esc(row.recipient.name)}" maxlength="120"></label><label>Phone<input data-sl-field="phone" data-key="${esc(row.key)}" value="${esc(row.recipient.phone)}" maxlength="40"></label><label class="sl-wide">Delivery address<textarea rows="3" data-sl-field="address" data-key="${esc(row.key)}" maxlength="500">${esc(row.recipient.address)}</textarea></label></div><div class="sl-quick-actions"><button type="button" data-sl-action="copyRecipient" data-key="${esc(row.key)}">Copy Recipient</button><button type="button" data-sl-action="copyAll" data-key="${esc(row.key)}">Copy All Details</button></div><div class="sl-parcels">${row.parcels.map((parcel,index)=>parcelFields(row.key,parcel,index)).join('')}</div></article>`).join(''):'<p class="sl-empty">Select one or more orders to prepare shipping labels.</p>';
 }
 const rows=mode==='history'?history.filter(r=>historySelection.has(r.key)):[...selected.values()];
 $('azShippingSelected1799').textContent=`${rows.length} orders · ${rows.reduce((n,row)=>n+row.parcels.length,0)} labels`;
 setBusy(busy);
}
function render(){
 $('azShippingSender1799').textContent=[sender.name,sender.address,sender.phone].filter(Boolean).join(' · ');
 $('azShippingPrepare1799').ariaPressed=String(mode==='prepare');$('azShippingHistory1799').ariaPressed=String(mode==='history');
 $('azShippingMore1799').hidden=mode!=='history'||!nextHistory;
 renderList();renderDetails();
}
async function refresh(refs=[]){
 setBusy(true);notify('Loading paid delivery orders…');
 try{
  const result=refs.length?await request('/list','POST',{refs:refs.slice(0,maxBatch)}):await request();orders=result.orders||[];history=result.history||[];sender=result.sender||{};nextHistory=result.nextHistory||'';
  selected.clear();historySelection.clear();
  for(const ref of refs){const order=orders.find(row=>row.source===ref.source&&row.id===ref.id);if(order)selectOrder(order.key,true);}
  notify(refs.length&&selected.size!==refs.length?'Some selected records are not eligible paid delivery orders or are outside the recent record list.':'Choose orders or search by receipt, customer or tracking number.');
 }catch(error){notify(error.message,true);}
 finally{setBusy(false);render();}
}
async function open(refs=[]){
 if(!dialog.open)dialog.showModal();
 mode='prepare';query='';$('azShippingSearch1799').value='';
 await refresh(refs);
}
function currentRows(){
 return mode==='history'?history.filter(row=>historySelection.has(row.key)):[...selected.values()];
}
function validateSelection(){
 const rows=currentRows();
 if(!rows.length)throw new Error('Select at least one order.');
 if(mode==='prepare')for(const row of rows){
  const r=row.recipient;
  if(!r.name.trim()||r.address.trim().length<10||r.phone.replace(/\D/g,'').length<7)throw new Error('Complete recipient details for '+row.reference+'.');
  if(row.parcels.some(p=>p.trackingNumber.trim()&&!p.courier.trim()))throw new Error('Choose a courier for each tracking number.');
 }
 return rows;
}
async function save(){
 const rows=validateSelection();
 if(mode==='history')return rows;
 const response=await request('/save','POST',{entries:rows.map(({source,id,revision,recipient,parcels})=>({source,id,revision,recipient,parcels}))});
 const records=response.records;
 records.forEach(record=>{
  const i=history.findIndex(r=>r.key===record.key);if(i>=0)history[i]=record;else history.unshift(record);
  const current=selected.get(record.key);if(current)Object.assign(current,{revision:record.revision,recipient:{...record.recipient},parcels:record.parcels.map(p=>({...p}))});
 });
 return records;
}
const addressText=value=>[value.name,value.phone,value.address].filter(Boolean).join('\n');
function allText(record){return ['Order: '+record.reference,'FROM',addressText(record.sender||sender),'TO',addressText(record.recipient),...record.parcels.map((p,i)=>'Parcel '+(i+1)+'/'+record.parcels.length+' | '+[p.courier,p.trackingNumber,p.fragile?'Fragile':''].filter(Boolean).join(' | '))].join('\n');}
async function copy(text){
 if(!text)throw new Error('Nothing to copy.');
 if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return;}
 const el=document.createElement('textarea');el.value=text;dialog.appendChild(el);el.select();const ok=document.execCommand('copy');el.remove();if(!ok)throw new Error('Clipboard is unavailable.');
}
function download(blob,paper){
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='AZOBSS-shipping-labels-'+paper+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function printHtml(records,paper,popup){
 const size=paper==='A4'?{w:210,h:297,cols:2,rows:2}:paper==='A5'?{w:210,h:148,cols:2,rows:1}:{w:105,h:148,cols:1,rows:1};
 const labels=records.flatMap(record=>record.parcels.map(parcel=>`<article class="label"><header>AZOBSS / SHIPPING LABEL</header><div class="recipient"><small>TO / RECIPIENT</small><b>${esc(record.recipient.name)}</b><b>${esc(record.recipient.phone)}</b><span>${esc(record.recipient.address)}</span></div><div class="sender"><small>FROM / SENDER</small><b>${esc(record.sender.name)}</b><b>${esc(record.sender.phone)}</b><span>${esc(record.sender.address)}</span></div><footer><b>Order: ${esc(record.reference)} | Parcel ${parcel.number}/${record.parcels.length}</b><span>${esc(parcel.courier||'Courier: not assigned')}</span><span>Tracking: ${esc(parcel.trackingNumber||'not recorded')}</span>${parcel.fragile?'<b>FRAGILE - HANDLE WITH CARE</b>':''}</footer></article>`));
 const per=size.cols*size.rows,sheets=[];for(let i=0;i<labels.length;i+=per)sheets.push('<section class="sheet">'+labels.slice(i,i+per).join('')+'</section>');
 popup.document.open();popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>AZOBSS Shipping Labels</title><style>@page{size:${size.w}mm ${size.h}mm;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif;color:#111827}.sheet{width:${size.w}mm;height:${size.h}mm;padding:4.2mm;display:grid;grid-template-columns:repeat(${size.cols},minmax(0,1fr));grid-template-rows:repeat(${size.rows},minmax(0,1fr));gap:2.8mm;break-after:page}.sheet:last-child{break-after:auto}.label{border:1px solid #111827;border-radius:2mm;padding:4mm;display:flex;flex-direction:column;gap:2mm;overflow-wrap:anywhere;overflow:hidden}header{font-size:11pt;font-weight:800;border-bottom:1px solid;padding-bottom:2mm}.recipient,.sender,footer{display:flex;flex-direction:column;gap:1mm;white-space:pre-wrap}.recipient{font-size:10pt;min-height:53mm;border-bottom:1px solid #9ca3af;padding-bottom:2mm}.recipient b:first-of-type{font-size:12pt}.sender{font-size:8.5pt;flex:1;border-bottom:1px solid #9ca3af;padding-bottom:2mm}small{font-weight:bold;font-size:7.5pt}footer{font-size:8pt}.compact .recipient,.compact .sender,.compact footer{font-size:8pt}.compact .recipient b:first-of-type{font-size:10pt}@media screen{body{background:#e5e7eb}.sheet{margin:12px auto;background:white}}</style></head><body>${sheets.join('')}</body></html>`);popup.document.close();
 for(const label of popup.document.querySelectorAll('.label')){if(label.scrollHeight>label.clientHeight+1)label.classList.add('compact');if(label.scrollHeight>label.clientHeight+1)throw new Error('An address is too long for a readable label. Shorten the address while retaining delivery details.');}
 popup.focus();popup.print();
}
async function perform(action,key){
 if(busy)return;
 const paper=$('azShippingPaper1799').value;
 if(action==='close'){dialog.close();return;}
 if(action==='refresh'){await refresh();return;}
 if(action==='moreHistory'){
  if(!nextHistory)return;
  setBusy(true);try{const result=await request('/history?after='+encodeURIComponent(nextHistory));for(const row of result.history||[]){if(!history.some(item=>item.key===row.key))history.push(row);}nextHistory=result.nextHistory||'';notify('Shipping history loaded.');}catch(error){notify(error.message,true);}finally{setBusy(false);render();}return;
 }
 if(action==='selectAll'){
  const keys=(mode==='history'?history:orders).filter(matches).slice(0,maxBatch).map(r=>r.key);
  if(mode==='history')historySelection=new Set(keys);else keys.forEach(k=>selectOrder(k,true));
  render();return;
 }
 if(action==='clear'){selected.clear();historySelection.clear();render();return;}
 const record=mode==='history'?history.find(r=>r.key===key):selected.get(key);
 if(['copySender','copyRecipient','copyAll','copyBatch'].includes(action)){
  try{
   const text=action==='copySender'?addressText(sender):action==='copyRecipient'?addressText(record.recipient):action==='copyAll'?allText(record):currentRows().map(allText).join('\n\n-----------\n\n');
   await copy(text);notify('Copied to clipboard.');
  }catch(error){notify(error.message,true);}return;
 }
 if(!['save','pdf','print'].includes(action))return;
 let popup=null;
 try{
  validateSelection();
  if(action==='print'){popup=window.open('','_blank');if(!popup)throw new Error('Allow pop-ups to print shipping labels.');popup.document.body.textContent='Preparing labels…';}
  setBusy(true);notify('Saving shipping labels…');
  const records=await save();
  if(action==='pdf'){notify('Generating PDF…');download(await request('/pdf','POST',{keys:records.map(r=>r.key),paper}),paper);}
  if(action==='print')printHtml(records,paper,popup);
  notify(`${records.length} order(s), ${records.reduce((n,row)=>n+row.parcels.length,0)} label(s) ready.`);
 }catch(error){if(popup&&!popup.closed)popup.close();notify(error.message,true);}
 finally{setBusy(false);render();}
}
if(dialog){
 $('azShippingOpen1799')?.addEventListener('click',()=>open());
 $('azShippingSearch1799').addEventListener('input',e=>{query=e.target.value;renderList();});
 ['prepare','history'].forEach(value=>$('azShipping'+(value==='prepare'?'Prepare':'History')+'1799').addEventListener('click',()=>{if(!busy){mode=value;render();}}));
 dialog.addEventListener('click',e=>{const button=e.target.closest('[data-sl-action]');if(button){e.preventDefault();perform(button.dataset.slAction,button.dataset.key);}});
 dialog.addEventListener('change',e=>{
  const el=e.target;
  if(el.dataset.slSelect){selectOrder(el.dataset.slSelect,el.checked);render();return;}
  if(el.dataset.slHistorySelect){if(el.checked&&historySelection.size<maxBatch)historySelection.add(el.dataset.slHistorySelect);else historySelection.delete(el.dataset.slHistorySelect);render();return;}
  const row=selected.get(el.dataset.key);
  if(row&&el.dataset.slField==='count'){const count=Number(el.value);row.parcels=Array.from({length:count},(_,i)=>row.parcels[i]||{number:i+1,courier:row.parcels[0]?.courier||'',trackingNumber:'',fragile:false});renderDetails();}
 });
 dialog.addEventListener('input',e=>{
  const el=e.target,row=selected.get(el.dataset.key);if(!row)return;
  if(el.dataset.slField&&el.dataset.slField!=='count')row.recipient[el.dataset.slField]=el.value;
  if(el.dataset.slParcelField){const parcel=row.parcels[Number(el.dataset.index)];if(parcel)parcel[el.dataset.slParcelField]=el.type==='checkbox'?el.checked:el.value;}
 });
 window.AZOBSSShippingLabels=Object.freeze({open,refForLedger});
}

