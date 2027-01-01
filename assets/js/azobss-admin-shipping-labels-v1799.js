/* Admin shipping label workspace; all saved label data is server-authorized. */
const BACKEND='https://azobss-backend.onrender.com/api/admin/shipping-labels';
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const localPhone=value=>globalThis.AZPhone?.display(value)??value;
const phoneText=value=>`<span title="${esc(window.AZPhone.title(value))}">${esc(localPhone(value))}</span>`;
const carriers=['J&T Express','Pos Laju','Ninja Van','GDEX','EasyParcel','DHL eCommerce','GrabExpress','Lalamove','Other'];
const excelOnlyProfiles=new Set(['easyparcel-official','gdex','grabexpress','poslaju']);
const csvOnlyProfiles=new Set(['lalamove']);
const date=value=>value?new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'}).format(value):'';
let orders=[],history=[],sender={},selected=new Map(),historySelection=new Set(),mode='prepare',busy=false,query='',nextHistory='';
let templateFile=null,templateInfo=null;
let queueFilter='',waybillUploadKey='',pendingWaybillUpload=null,printJob=null,noticeRun=0;
let whatsappComposer;
const maxBatch=50,maxParcels=10,maxWaybillBytes=2*1024*1024;
const dialog=$('azShippingDialog1799');
const request=async(action='',method='GET',data,timeout=65000)=>{
 const headers={'Content-Type':'application/json',...await window.azobssGetFirebaseAuthHeaders?.(true)};
 if(!headers.Authorization)throw new Error('Administrator sign-in is required.');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 let response;try{response=await fetch(BACKEND+action,{method,headers,cache:'no-store',signal:controller.signal,...(data?{body:JSON.stringify(data)}:{})});}
 catch(error){if(controller.signal.aborted)throw new Error('Server is taking too long. Please try again.');throw error;}finally{clearTimeout(timer);}
 if(response.ok&&/(application\/pdf|spreadsheetml|text\/csv)/.test(response.headers.get('content-type')||''))return response.blob();
 const result=await response.json().catch(()=>({}));
 if(!response.ok||result.ok!==true)throw new Error(result.error||'Shipping labels could not be loaded.');
 return result;
};
let copyNotice=null;
function notify(message,error=false,operation=null){
 copyNotice=operation;
 const el=$('azShippingFeedback1799');el.textContent=message;el.classList.toggle('error',error);
}
const queueLabels={packing:'Perlu Dibungkus','awaiting-waybill':'Menunggu Waybill',ready:'Sedia Dicetak',printed:'Sudah Dicetak'};
const queueActions={packingQueue:'packing',awaitingQueue:'awaiting-waybill',readyQueue:'ready',printedQueue:'printed'};
function printState(record,order){
 if(record?.printed)return 'printed';
 return statusFor(record,order).state==='not-shipped'?record?.waybillQueue||'packing':'';
}
async function refreshWaybillNotice(){
 const run=++noticeRun;
 try{
  const {ready=0}=await request('/waybills/notice','GET',undefined,10000);
  if(run!==noticeRun)return;
  const label='Sedia Dicetak'+(ready?' ('+(ready>maxBatch?'50+':ready)+')':'');
  const notice=$('azWaybillNotice1815');
  if(notice){notice.textContent=label;notice.hidden=!ready;}
  $('azWaybillReady1815').textContent=label;
 }catch(_){}
}
function closeWaybillPreview(){
 if(printJob)URL.revokeObjectURL(printJob.url);
 printJob=null;
 $('azWaybillPreview1815').hidden=true;
 $('azWaybillPdf1815').removeAttribute('href');
}
function updateSaved(records){
 for(const record of records){
  const index=history.findIndex(row=>row.key===record.key);
  if(index>=0)history[index]=record;else history.unshift(record);
  const draft=selected.get(record.key);
  if(draft)draft.revision=record.revision;
 }
 void refreshWaybillNotice();
}
function closeWaybillUpload(){
 pendingWaybillUpload=null;
 $('azWaybillUploadReview1816').hidden=true;
}
function queueView(filter){
 queueFilter=filter;mode='prepare';
 selected.clear();historySelection.clear();
 $('azShippingFilter1800').value='all';
 closeWaybillPreview();closeWaybillUpload();render();
}
function waybillControls(record,order){
 const state=printState(record,order),current=statusFor(record,order).state;
 const label=state?'<span class="sl-state">'+esc(queueLabels[state])+'</span>':'';
 return '<div class="sl-waybill-controls">'+label+
  (record?.waybill?'<span>'+record.waybill.pages+' halaman PDF</span>':'')+
  (record&&current==='not-shipped'?'<button type="button" data-sl-action="attachWaybill" data-key="'+esc(record.key)+'">'+(record.waybill?'Ganti PDF Waybill':'Muat Naik PDF Waybill')+'</button>':'')+'</div>';
}
function changedWaybillDetails(row,record){
 if(mode==='history'||!record)return false;
 const printInputs=data=>JSON.stringify([
  ['name','phone','address','postcode','state','city','country','addressType'].map(key=>String(data.recipient?.[key]||'').trim()),
  data.parcels.map(parcel=>['courier','trackingNumber','consignmentType','courierPaymentType'].map(key=>String(parcel[key]||'').trim()))
 ]);
 return printInputs(row)!==printInputs(record);
}
function setBusy(value){
 busy=value;
 for(const el of dialog.querySelectorAll('[data-sl-action], [data-copy-selector], [data-sl-select], [data-sl-history-select], [data-sl-field], [data-sl-parcel-field]'))el.disabled=value;
 for(const input of dialog.querySelectorAll("[data-lala-pin]"))updatePinButton(input);
 for(const card of dialog.querySelectorAll('.sl-edit-card'))refreshCopyControls(card);
 const rows=currentRows();
 const count=rows.length;
 const packButton=dialog.querySelector('[data-sl-action="pack"]');
 const printButton=dialog.querySelector('[data-sl-action="printWaybills"]');
 const reprintButton=dialog.querySelector('[data-sl-action="reprintWaybills"]');
 packButton.disabled=value||mode!=='prepare'||!count||rows.some(row=>statusFor(recordFor(row.key),orderFor(row.key)).state!=='not-shipped')||!rows.some(row=>!recordFor(row.key)?.packedAtMs);
 printButton.disabled=value||!count||!rows.every(row=>printState(recordFor(row.key),orderFor(row.key))==='ready'&&!changedWaybillDetails(row,recordFor(row.key)));
 reprintButton.disabled=value||!count||!rows.every(row=>printState(recordFor(row.key),orderFor(row.key))==='printed'&&!changedWaybillDetails(row,recordFor(row.key)));
 dialog.querySelector('[data-sl-action="confirmWaybillPrint"]').disabled=value||!printJob?.opened;
 const dispatchButton=dialog.querySelector('[data-sl-action="dispatch"]');
 if(dispatchButton){
  const pending=dispatchTargets(rows);
  const needsSave=pending.some(row=>needsDispatchSave(row));
  dispatchButton.disabled=value||!pending.length;
  dispatchButton.textContent=needsSave?'Simpan & tandakan dihantar':'Tandakan dihantar';
  dispatchButton.title=value?'Tunggu sehingga selesai':!count?'Pilih pesanan dahulu':!pending.length?'Tiada pesanan yang belum dihantar':'Sahkan serahan kepada kurier untuk '+pending.length+' pesanan';
 }
 for(const name of ['save','print','pdf','copyBatch','xlsx','csv','assignCourier']){const el=dialog.querySelector('[data-sl-action="'+name+'"]');if(el)el.disabled=value||!count||(['save','assignCourier'].includes(name)&&mode==='history')||(name==='csv'&&excelOnlyProfiles.has($('azShippingProfile1800')?.value))||(name==='xlsx'&&csvOnlyProfiles.has($('azShippingProfile1800')?.value));}
}
export const shipmentLabels=Object.freeze({'not-shipped':'Belum dihantar',shipped:'Sudah dihantar',delivered:'Sudah sampai',pickup:'Ambil sendiri'});
export const shipmentRefKey=ref=>ref.source+'|'+ref.id;
export const isPickupSale=row=>String(row?.status).toLowerCase()==='paid'&&/pickup|collection|ambil sendiri/i.test(String(row.shippingMethod||''));
export async function readShipmentStatuses(refs){
 const unique=[...new Map(refs.map(ref=>[shipmentRefKey(ref),ref])).values()];
 const batches=[];
 for(let i=0;i<unique.length;i+=maxBatch)batches.push(request('/status','POST',{refs:unique.slice(i,i+maxBatch)},8000));
 return (await Promise.all(batches)).flatMap(result=>result.statuses);
}
function statusFor(record,order){
 const fulfillment=order?.fulfillmentStatus||record?.fulfillmentStatus||'';
 const carrierStatus=['shipped','in-transit','delivered'].includes(fulfillment)?fulfillment:'';
 const dispatchedAtMs=record?.dispatchedAtMs||0;
 return {state:carrierStatus==='delivered'?'delivered':carrierStatus||dispatchedAtMs?'shipped':'not-shipped',dispatchedAtMs,carrierStatus};
}
function shipmentBadge(status){
 const when=status.dispatchedAtMs?` · ${date(status.dispatchedAtMs)}`:'';
 return `<span class="sl-dispatch-state" data-state="${esc(status.state)}">${esc(shipmentLabels[status.state]+when)}</span>`;
}
const orderFor=key=>orders.find(row=>row.key===key);
const recordFor=key=>history.find(row=>row.key===key);
export function refForLedger(row){
 if(!row||String(row.status).toLowerCase()!=='paid')return null;
 if(row.source==='manual'&&row.docId&&!isPickupSale(row)&&Array.isArray(row.items)&&row.items.some(item=>['physical','computer-it','hardware','computer','pc','electronics'].includes(String(item.procurementCategory||item.category).toLowerCase())))return {source:'manual',id:String(row.docId)};
 const pcId=String(row.orderId||row.paymentOrderId||'');
 if(pcId&&String(row.shippingMethod||'')==='Courier'&&(row.sourceName==='AZOBSS PC Build & Hardware'||String(row.raw?.source||'')==='pc-shop'||String(row.docId||'').startsWith('pcshop-')))return {source:'pc',id:pcId};
 return null;
}
const addressTypes=['Home','Office','School'];
const consignmentTypes=['Parcel','Document'];
const courierPaymentTypes=['Paid By Me','Paid By Receiver'];
const shippingSender=value=>({...value,address:String(value?.address||'').replace(/^Tingkat\s+1\s*,\s*/i,'')});
const selectChoices=(values,selected)=>values.map(value=>`<option value="${esc(value)}" ${value===(selected||values[0])?'selected':''}>${esc(value)}</option>`).join('');
function prepared(order){
 const saved=history.find(r=>r.key===order.key);
 const suggestions=order.suggestedParcels||[];
 const parcels=saved?.parcels?.map(p=>({...p}))||Array.from({length:order.trackingNumber?1:Math.max(1,suggestions.length)},(_,index)=>({number:index+1,courier:order.carrier||'',trackingNumber:index===0?order.trackingNumber||'':'',fragile:suggestions[index]?.fragile||false}));
 if(saved&&!order.trackingManaged&&order.trackingNumber&&!parcels.some(p=>p.trackingNumber)){Object.assign(parcels[0],{courier:order.carrier,trackingNumber:order.trackingNumber});}
 if(!saved&&parcels.length===1){
  const p=parcels[0];
  if(!p.contents)p.contents=order.items.map(i=>i.qty+' × '+i.name).join('; ').slice(0,500);
  if(p.quantity==null||p.quantity==='')p.quantity=order.items.reduce((n,i)=>n+i.qty,0);
  if((p.value==null||p.value==='')&&order.items.every(i=>i.unitPrice>0))p.value=Math.round(order.items.reduce((n,i)=>n+i.qty*i.unitPrice,0)*100)/100;
 }
 return {key:order.key,source:order.source,id:order.id,reference:order.reference,items:order.items,suggestions,revision:saved?.revision||0,
  recipient:{addressType:'Home',...order.recipient,...saved?.recipient},parcels:parcels.map(parcel=>({consignmentType:'Parcel',courierPaymentType:'Paid By Me',...parcel}))};
}
function selectOrder(key,checked){
 if(checked){
  if(selected.size>=maxBatch){notify('Select up to 50 orders per batch.',true);return;}
  const order=orders.find(row=>row.key===key);if(order&&!selected.has(key))selected.set(key,prepared(order));
 }else selected.delete(key);
}
function matches(row){
 const needle=query.toLowerCase();
 const record=mode==='history'?row:history.find(r=>r.key===row.key),recipient=record?.recipient||row.recipient;
 const ready=!!recipient?.name&&recipient.phone?.replace(/\D/g,'').length>=7&&recipient.address?.trim().length>=10;
 const hasTracking=record?tracked(record)>0:!!row.trackingNumber;
 const filter=$('azShippingFilter1800')?.value||'all';
 const state=statusFor(record,mode==='history'?orderFor(row.key):row).state;
 const pass=filter==='all'||filter===state||(filter==='shipped'&&state==='delivered')||(filter==='missing'&&!ready)||(filter==='ready'&&ready)||(filter==='tracked'&&hasTracking)||(filter==='untracked'&&!hasTracking);
 return (!queueFilter||printState(record,orderFor(row.key)||row)===queueFilter)&&pass&&(!needle||[row.reference,row.orderNo,recipient?.name,recipient?.phone,localPhone(recipient?.phone),recipient?.address,...(row.items||[]).map(x=>x.name),...(record?.parcels||[]).flatMap(x=>[x.courier,x.trackingNumber])].join(' ').toLowerCase().includes(needle));
}
function tracked(record){return record?.parcels?.filter(p=>p.trackingNumber).length||0;}
function renderList(){
 const list=$('azShippingList1799');
 if(mode==='history'){
  const rows=history.filter(matches);
  list.innerHTML=rows.length?rows.map(row=>`<label class="sl-list-card"><input type="checkbox" data-sl-history-select="${esc(row.key)}" ${historySelection.has(row.key)?'checked':''}><span><strong>${esc(row.reference)}</strong><small>${esc(row.recipient.name)} · ${phoneText(row.recipient.phone)}</small><small>${row.parcels.length} parcel(s) · ${tracked(row)} tracking recorded · ${esc(date(row.updatedAtMs))}</small><small>${esc(row.parcels.map(p=>p.trackingNumber).filter(Boolean).join(', '))}</small>${shipmentBadge(statusFor(row,orderFor(row.key)))}</span></label>`).join(''):'<p class="sl-empty">No saved shipping labels found.</p>';
  return;
 }
 const rows=orders.filter(matches);
 list.innerHTML=rows.length?rows.map(row=>{
  const record=history.find(r=>r.key===row.key);
  const recipient=record?.recipient||row.recipient;const complete=recipient.name&&recipient.phone?.replace(/\D/g,'').length>=7&&recipient.address?.trim().length>=10;const badge=!complete?'Missing address':record?tracked(record)?'Tracking recorded':'Label saved':'Ready to prepare';
  return `<label class="sl-list-card"><input type="checkbox" data-sl-select="${esc(row.key)}" ${selected.has(row.key)?'checked':''}><span><strong>${esc(row.reference)}</strong><small>${esc(row.recipient.name||'Recipient missing')} · ${phoneText(row.recipient.phone||'No phone')}</small><small>${esc(row.items.slice(0,2).map(i=>i.qty+' × '+i.name).join(', '))}${row.items.length>2?' + '+(row.items.length-2)+' more':''}</small><span class="sl-state">${esc(badge)}</span>${shipmentBadge(statusFor(record,row))}</span></label>`;
 }).join(''):'<p class="sl-empty">No eligible paid delivery orders found.</p>';
}
function parcelFields(key,parcel,index){
 const options=[...new Set([...carriers,parcel.courier].filter(Boolean))];
 return `<div class="sl-parcel"><b>Parcel ${index+1}</b><label>Courier<select data-sl-parcel-field="courier" data-key="${esc(key)}" data-index="${index}"><option value="">Select courier</option>${options.map(x=>`<option ${x===parcel.courier?'selected':''} value="${esc(x)}">${esc(x)}</option>`).join('')}</select></label><label>Tracking number<input maxlength="80" value="${esc(parcel.trackingNumber||'')}" data-sl-parcel-field="trackingNumber" data-key="${esc(key)}" data-index="${index}" placeholder="Enter when available"></label><label class="sl-fragile"><input type="checkbox" data-sl-parcel-field="fragile" data-key="${esc(key)}" data-index="${index}" ${parcel.fragile?'checked':''}> Fragile</label><label class="sl-wide">Tracking share link (GrabExpress / Lalamove, optional)<input type="url" maxlength="1024" data-sl-parcel-field="trackingLink" data-key="${esc(key)}" data-index="${index}" value="${esc(parcel.trackingLink||'')}" placeholder="Paste courier share link"></label></div>`;
}
function parcelDetails(key,parcel,index){
 const suggestion=selected.get(key)?.suggestions?.[index],hint=suggestion?.estimatedWeight;
 const input=(field,title,type='text',step='')=>`<label>${title}<input type="${type}" ${type==='number'?`min="0" step="${step||'any'}"`:''} data-sl-parcel-field="${field}" data-key="${esc(key)}" data-index="${index}" value="${esc(parcel[field]??'')}"></label>`;
 return `<div class="sl-packing"><label>Consignment type<select data-sl-parcel-field="consignmentType" data-key="${esc(key)}" data-index="${index}">${selectChoices(consignmentTypes,parcel.consignmentType)}</select></label><label>Courier payment type<select data-sl-parcel-field="courierPaymentType" data-key="${esc(key)}" data-index="${index}">${selectChoices(courierPaymentTypes,parcel.courierPaymentType)}</select></label><label class="sl-wide">Parcel contents<textarea rows="2" maxlength="500" data-sl-parcel-field="contents" data-key="${esc(key)}" data-index="${index}">${esc(parcel.contents||'')}</textarea></label>${input('quantity','Item quantity','number','1')}${input('value','Declared value (RM)','number','.01')}${input('weight','Packed weight (kg)','number','.001')}${input('length','Length (cm)','number','.1')}${input('width','Width (cm)','number','.1')}${input('height','Height (cm)','number','.1')}${input('hsCode','HS code (international)')}${input('originCountry','Country of origin')}<label>Dangerous goods (Ninja Van)<select data-sl-parcel-field="dangerousGoods" data-key="${esc(key)}" data-index="${index}"><option value="">Select</option><option value="no" ${parcel.dangerousGoods==='no'?'selected':''}>No</option><option value="yes" ${parcel.dangerousGoods==='yes'?'selected':''}>Yes</option></select></label>${hint?`<small class="sl-wide">Checkout estimate: ${esc(hint)} kg${suggestion.itemCount?' · '+esc(suggestion.itemCount)+' item(s)':''}. Confirm actual contents and packing.</small>`:''}</div>`;
}
function recipientFields(row){return `<label>Address type<select data-sl-field="addressType" data-key="${esc(row.key)}">${selectChoices(addressTypes,row.recipient.addressType)}</select></label>`+[['postcode','Postcode'],['city','City'],['state','State'],['country','Country'],['email','Email (optional)'],['company','Company (optional)']].map(([field,label])=>`<label>${label}<input data-sl-field="${field}" data-key="${esc(row.key)}" value="${esc(row.recipient[field]||'')}"></label>`).join('');}
// Copy tools are per card. Selecting a format never assigns a courier to a parcel.
const courierProfiles=new Map([
 ['EasyParcel',['Paste into Smart Address and check the receiver details. Email is included when available.','easy full name phone email postcode city state company country']],
 ['Ninja Van',['Use Smart paste customer details in Ninja Dashboard. Check all fields before saving.','ninja name phone email address postcode city state full company country']],
 ['GDEX',['Domestic myGDEX supplies +60. Paste each field separately. Use Address 2 only if the street exceeds 60 characters. Select Location after pasting the postcode.','name gdexPhone email gdex1 gdex2 postcode city state company full country']],
 ['DHL eCommerce',['Paste each field separately. Use Phone after +60 only if the form already shows +60. Leave missing email and company fields blank.','name phone dhlSubscriber email dhlStreet postcode city state country company full address']],
 ['GrabExpress',['Paste the destination into address search and confirm the map pin before entering contact details.','destination name phone address postcode city state']],
 ['Lalamove',['Copy drop-off details for reference only. Lalamove does not split a combined paste.','destination postcode city state']],
 ['Other',['Paste each field separately. Check the destination before booking.','name phone email company address postcode city state country full']]
]);
const bulkProfiles=new Map([['Pos Laju','poslaju'],['EasyParcel','easyparcel-official'],['Ninja Van','ninjavan'],['GDEX','gdex'],['GrabExpress','grabexpress'],['Lalamove','lalamove'],['DHL eCommerce','template'],['Other','template']]);
const fieldLabels={dhlSubscriber:'Phone after +60',dhlStreet:'Street address',coordinates:'Coordinates',lalaAddress:'Address',gdexPhone:'Phone',gdex1:'Address 1',gdex2:'Address 2',block:'Recipient details',stop:'Drop-off details',easy:'EasyParcel Smart Address',ninja:'Ninja Van Smart Paste',full:'Full address',destination:'Drop-off address',name:'Name',phone:'Phone',address:'Address',postcode:'Postcode',city:'City',state:'State',country:'Country',email:'Email',company:'Company'};
const cleanLine=v=>String(v??'').replace(/\s+/g,' ').trim();
// myGDEX domestic Receiver Details supplies +60 and separate locality fields.
function domesticStreet(r,carrier){
 const get=k=>cleanLine(r[k]);
 const post=courierText(r,'postcode');
 if(!/^\d{5}$/.test(post))throw new Error('Check the five-digit '+carrier+' postcode.');
 let street=courierText(r,'address').replace(/[,\s]+$/,'');
 // Only peel matching trailing fields. Never remove a locality embedded in a street name.
 for(const tail of ['Malaysia','MY','MYS',get('state'),get('city'),post]){
  if(!tail||!street.toLowerCase().endsWith(tail.toLowerCase()))continue;
  const before=street.slice(0,-tail.length);
  if(before&&!/[\s,]$/.test(before))continue;
  if(tail===post||/,\s*$/.test(before)||before.trim().split(/[\s,]+/).includes(post))
   street=before.replace(/[,\s]+$/,'');
 }
 if(!street||street.split(/[\s,]+/).includes(post))throw new Error('Check the '+carrier+' street and postcode before copying.');
 return street;
}
function gdexAddress(r){
 const street=domesticStreet(r,'GDEX');
 if(street.length<=60)return [street,''];
 // Prefer a word boundary, leaving room for all remaining characters in line 2.
 for(let i=60;i>=street.length-61&&i>0;i--){
  if(street[i]!==' ')continue;
  const second=street.slice(i+1);
  if(second.length<=60)return [street.slice(0,i),second];
 }
 throw new Error('GDEX needs two address lines of up to 60 characters each. Shorten or split the street address.');
}
function domesticSubscriber(r,carrier){
 const phone=courierText(r,'phone');
 if(globalThis.AZPhone?.parts(r.phone).foreign||!/^0[1-9]\d{7,9}$/.test(phone))throw new Error('Check the Malaysian '+carrier+' phone number.');
 return phone.slice(1);
}
function gdexText(r,field){
 const country=cleanLine(r.country);
 if(!/^(?:MY|MYS|Malaysia)?$/i.test(country))throw new Error('Use a Malaysian address for domestic GDEX.');
 if(field==='gdexPhone')return domesticSubscriber(r,'GDEX');
 const lines=gdexAddress(r);
 if(field==='gdex2'&&!lines[1])throw new Error('Address 2 is not needed. Leave it blank.');
 return lines[field==='gdex1'?0:1];
}

// A recipient pin must never default to the sender or a postcode centroid.
function lalaPair(value){
 const m=cleanLine(value).match(/^([+-]?\d{1,2}(?:\.\d+)?)\s*,\s*([+-]?\d{1,3}(?:\.\d+)?)$/);
 if(!m)return '';
 const lat=Number(m[1]),lng=Number(m[2]);
 // Catch reversed pairs and obviously out-of-area values for Lalamove Malaysia.
 return lat>=0.8&&lat<=7.5&&lng>=99&&lng<=120 ? lat+', '+lng : '';
}
function lalaStorePin(r,store=window.AZStore?.current){
 if(!store?.address||!r?.address||!/^(?:MY|MYS|Malaysia)?$/i.test(cleanLine(r.country)))return '';
 const norm=value=>cleanLine(value).toLowerCase().replace(/[,\s]+/g,' ').trim()
  .replace(/^(?:tingkat|level) 1 /,'').replace(/ (?:malaysia|mys?)$/,'')
  .replace(/\bpinggiran batu caves 68100 batu caves\b/,'taman pinggiran 68100 batu caves');
 const address=norm(r.address),expected=norm(store.address);
 if(!expected||address!==expected||!expected.match(/\b\d{5}\b/))return '';
 if(['postcode','city','state'].some(k=>cleanLine(r[k])&&!(' '+expected+' ').includes(' '+norm(r[k])+' ')))return '';
 return lalaPair(store.latitude+', '+store.longitude);
}
function lalaCoordinates(r,manual=''){
 const pin=cleanLine(manual)?lalaPair(manual):lalaStorePin(r);
 if(!pin)throw new Error('Enter a checked Malaysian pin as latitude, longitude.');
 return pin;
}
function copyRecipientForKey(key){
 return (mode==='history'?history.find(row=>row.key===key):selected.get(key))?.recipient;
}
// Keep this warning separate from transient search, selection and copy feedback.
// Only a flag is retained in the tab. No recipient or clipboard data is persisted.
const warningKey='azobss.shipping.clipboardBlocked';
let manualCopy=null;
function resetManual(){
 if(!manualCopy)return;
 const {panel}=manualCopy;
 panel.querySelector('[data-manual-text]').value='';
 panel.querySelector('[data-manual-check]').value='';
 panel.querySelector('[data-manual-preview]').hidden=true;
 manualCopy=null;
}
function clipboardWarning(active){
 if(dialog){
  $('azClipboardWarning1901').hidden=!active;
  dialog.classList.toggle('sl-copy-blocked',active);
 }
 if(!active)resetManual();
 try{
  if(active)sessionStorage.setItem(warningKey,'1');
  else sessionStorage.removeItem(warningKey);
 }catch{}
}
function manualPanel(key,fields,pin){
 const prompt=fields.includes('block')?'<option value="" selected disabled>Choose field</option>':'';
 const options=prompt+fields.map(f=>'<option value="'+f+'"'+(f==='lalaAddress'?' selected':'')+(f==='coordinates'&&!pin?' disabled':'')+'>'+esc(fieldLabels[f])+'</option>').join('');
 return `<div class="sl-manual" data-key="${esc(key)}">
  <div class="sl-manual-actions"><strong>Manual copy</strong>
   <select aria-label="Manual copy field" data-manual-field>${options}</select>
   <button type="button" data-sl-action="manualSelect" data-key="${esc(key)}">Select text</button>
  </div>
  <div data-manual-preview hidden>
   <label><span data-manual-label></span><textarea rows="2" readonly data-manual-text spellcheck="false" autocomplete="off" aria-label="Text to copy"></textarea></label>
   <p>Press Ctrl+C or use Copy. Paste below to verify before using the courier form.</p>
   <input type="text" data-manual-check aria-label="Paste to verify" placeholder="Paste to verify" autocomplete="off" spellcheck="false">
   <span role="status" data-manual-result></span>
  </div>
 </div>`;
}
function manualValue(panel,field){
 const r=copyRecipientForKey(panel.dataset.key);
 if(!r)throw new Error('Select the recipient again.');
 const pin=panel.closest('.sl-lala')?.querySelector('[data-lala-pin]')?.value;
 return courierText(r,field,pin);
}
function chooseManualField(panel,field){
 const picker=panel.querySelector('[data-manual-field]');
 if(field!==undefined)picker.value=field;
 const selected=picker.selectedOptions[0];
 const valid=!!selected&&!selected.disabled&&!!picker.value;
 panel.querySelector('[data-sl-action="manualSelect"]').disabled=busy||!valid;
 return valid?picker.value:'';
}
function selectManual(panel,field){
 resetManual();
 const picker=panel.querySelector('[data-manual-field]');
 const chosen=chooseManualField(panel,field);
 if(!chosen)throw new Error('Select an available field first.');
 const value=manualValue(panel,chosen);
 if(!value)throw new Error('Nothing to copy.');
 const output=panel.querySelector('[data-manual-text]');
 panel.querySelector('[data-manual-label]').textContent=fieldLabels[picker.value]+' · '+panel.closest('.sl-edit-card').querySelector('h3').textContent;
 panel.querySelector('[data-manual-result]').textContent='';
 panel.querySelector('[data-manual-preview]').hidden=false;
 output.value=value;
 manualCopy={panel,field:picker.value};
 output.focus({preventScroll:true});
 output.select();
 panel.scrollIntoView({block:'nearest'});
}
// Only compare a paste into the focused check field of the current panel.
function verifyManual(event){
 if(!event.target.hasAttribute('data-manual-check'))return;
 event.preventDefault();
 const panel=event.target.closest('.sl-manual');
 if(document.activeElement!==event.target||manualCopy?.panel!==panel||busy||pendingWrite)return;
 const {field}=manualCopy;
 const text=panel.querySelector('[data-manual-text]').value;
 let current='';
 try{current=manualValue(panel,field);}catch{}
 if(!current||current!==text||event.clipboardData?.getData('text/plain')!==current){
  panel.querySelector('[data-manual-result]').textContent='Does not match. Select and copy the current field again.';
  return;
 }
 shippingCopy={key:panel.dataset.key,text:current,field};
 clipboardWarning(false);
 notify('Manual copy verified · '+fieldLabels[field]+'. Check the details after pasting.',false,{key:panel.dataset.key});
}

function lalaTools(key,r,link){
 const pin=lalaStorePin(r);
 let address='';
 try{address=courierText(r,'destination')}catch{}
 const maps=address?'<a target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&amp;query='+encodeURIComponent(address)+'">Check address on Maps ↗</a>':'';
 const fields=['name','phone','lalaAddress','coordinates'];
 const buttons=fields.map(field=>`<button type="button" data-sl-action="courierCopy" data-key="${esc(key)}" data-copy-profile="Lalamove" data-copy-field="${field}"${field==="coordinates"&&!pin?' disabled title="Enter verified recipient coordinates first."':""}>Copy ${fieldLabels[field]}</button>`).join('');
 return `<section class="sl-lala" aria-label="Lalamove recipient">
 <div class="sl-lala-title"><strong>Lalamove</strong>${link}</div>
 <p>Paste coordinates or the address in Drop-off location. Check the unit and pin, then paste the name and phone separately in Delivery Info.</p>
 <div class="sl-quick-actions">${buttons}</div>
 <div class="sl-lala-location">${pin?'<span>AZOBSS entrance · '+esc(pin)+'</span>':'<label>Enter verified recipient coordinates · not saved<input data-lala-pin type="text" maxlength="60" autocomplete="off" placeholder="Latitude, longitude" aria-label="Recipient coordinates"></label>'}${maps}</div>
 ${manualPanel(key,fields,pin)}
 </section>`;
}
function updatePinButton(input){
 const button=input.closest('.sl-lala').querySelector('[data-copy-field="coordinates"]');
 const valid=!!lalaPair(input.value);
 button.disabled=busy||!valid;
 const picker=input.closest('.sl-lala').querySelector('[data-manual-field]');
 if(picker){
  picker.querySelector('[value="coordinates"]').disabled=!valid;
  if(!valid&&picker.value==='coordinates')picker.value='lalaAddress';
 }
 button.title=valid?'Copy verified coordinates':'Enter verified recipient coordinates first.';
 input.setAttribute('aria-invalid',String(!!input.value.trim()&&!valid));
}
// Track shipping copies in this tab only. Never clear unrelated clipboard content.
let shippingCopy=null;
async function clearShippingCopy(nextKey){
 const previous=shippingCopy;
 if(!previous||previous.key===nextKey||previous.clearing)return;
 previous.clearing=true;
 if(copyNotice)notify('');
 try{
  if(pendingWrite)await pendingWrite;
  if(shippingCopy!==previous)return;
  const normalize=t=>t.replace(/\r\n?/g,'\n');
  const matches=normalize(await navigator.clipboard.readText())===normalize(previous.text);
  if(shippingCopy!==previous||!matches)return;
  const task=navigator.clipboard.writeText('');
  pendingWrite=task;
  try{await task;}finally{if(pendingWrite===task)pendingWrite=null;}
 }catch{
  if(shippingCopy===previous){
   clipboardWarning(true);
   notify('Clipboard unavailable. The previous recipient details may remain. Copy again before pasting.',true);
  }
 }finally{
  if(shippingCopy===previous)shippingCopy=null;
 }
}
function checkRecipient(event){
 // Avoid moving the target between pointer down and click. Keyboard focus still switches immediately.
 if(event.type==='focusin'&&event.target.matches(':active'))return;
 const card=event.target.closest('.sl-edit-card');
 if(card&&manualCopy&&!card.contains(manualCopy.panel))resetManual();
 if(card&&copyNotice?.key&&card.querySelector('[data-copy-selector]')?.dataset.key!==copyNotice.key)notify('');
 if(card&&shippingCopy)void clearShippingCopy(card.querySelector('[data-copy-selector]')?.dataset.key);
}


function refreshLala(card,key){
 if(manualCopy?.panel.dataset.key===key)resetManual();
 if(shippingCopy?.key===key)void clearShippingCopy();
 const tools=card?.querySelector('[data-copy-tools]');
 if(tools?.querySelector('.sl-lala')){
  tools.innerHTML=courierButtons(key,'Lalamove',true);
  refreshCopyControls(card);
 }
}


function courierText(r,field,manualPin=''){
 if(field==='coordinates')return lalaCoordinates(r,manualPin);
 if(field==='lalaAddress')return courierText(r,'destination');
 if(['gdexPhone','gdex1','gdex2'].includes(field))return gdexText(r,field);
 const get=k=>cleanLine(r[k]);
 if(field==='block'||field==='stop'){
  const fields=['name','phone','full'];
  if(field==='block'){
   if(get('company'))fields.splice(1,0,'company');
   if(get('email'))fields.push('email');
  }
  return fields.map(key=>courierText(r,key)).join('\n');
 }
 const isMY=/^(?:MY|MYS|Malaysia)?$/i.test(get('country'));
 const street=cleanLine(String(r.address||'').replace(/\s*[\r\n]+\s*/g,', '));
 if(field==='dhlSubscriber'||field==='dhlStreet'){
  if(!isMY)throw new Error('For international addresses, use Phone and Full address and check the country code.');
  return field==='dhlSubscriber'?domesticSubscriber(r,'DHL'):domesticStreet(r,'DHL');
 }
 const codes=isMY?[...street.matchAll(/\b\d{5}\b/g)].map(m=>m[0]):[];
 const postcode=get('postcode')||(codes.length===1?codes[0]:'');
 const phone=cleanLine(localPhone(r.phone));
 const smart=field==='easy'||field==='ninja';
 if(smart||field==='phone'){
  if(!/^\d{8,15}$/.test(phone))throw new Error('Check the recipient phone number.');
  if(field==='phone')return phone;
  if(!isMY||globalThis.AZPhone?.parts(r.phone).foreign||!/^0[1-9]\d{7,9}$/.test(phone))throw new Error('Use a Malaysian address and phone for domestic smart paste.');
 }
 if(field==='postcode'||smart||['destination','full'].includes(field)){
  if(isMY&&(codes.some(code=>code!==postcode)||codes.length>1||((postcode||smart)&&!/^\d{5}$/.test(postcode))))throw new Error('Check the five-digit postcode against the delivery address.');
 }
 if(smart||['destination','full'].includes(field)){
  if(!street)throw new Error('Missing delivery address.');
  let address=street;
  const norm=s=>' '+s.toLowerCase().replace(/[,\s.]+/g,' ').trim()+' ';
  for(const part of [postcode,get('city'),get('state'),isMY&&(get('country')||smart)?'Malaysia':get('country')]){
   if(part&&!norm(address).includes(norm(part))&&!(isMY&&part==='Malaysia'&&/[\s,]MYS?$/i.test(address)))address+=(part===get('city')&&postcode&&address.endsWith(postcode)?' ':', ')+part;
  }
  if(!smart)return address;
  if(!get('name'))throw new Error('Missing recipient name.');
  // Putting the phone before a long address preserves line 2 in EasyParcel's four-line preview.
  const lines=field==='ninja'||get('email')?[get('name'),phone,address]:[get('name'),address,phone];
  if(get('email'))lines.push(courierText(r,'email'));
  return lines.join('\n');
 }
 if(!['address','postcode','name','company','city','state','country','email'].includes(field))throw new Error('Select a recipient field.');
 const text=field==='address'?street:field==='postcode'?postcode:get(field);
 if(!text)throw new Error('No '+fieldLabels[field].toLowerCase()+' on this record.');
 if(field==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text))throw new Error('Check the recipient email.');
 return text;
}
// Use the same validators as the actual copy action, including derived fields.
function copyUnavailable(recipient,field,pin){
 try{
  if(!recipient)return 'Select the recipient again.';
  const value=field==='posSmartFill'?posSmartFill(recipient):
   field==='smartInput'?jtSmartInput(recipient):
   field==='copyRecipient'?addressText(recipient):courierText(recipient,field,pin);
  return value?.trim()?'':'Nothing to copy.';
 }catch(error){return error.message||'Check this field.';}
}
function refreshCopyControls(card){
 const key=card.querySelector('[data-copy-selector]')?.dataset.key;
 if(!key)return;
 const r=copyRecipientForKey(key);
 const pin=card.querySelector('[data-lala-pin]')?.value;
 const reasons=new Map();
 const reason=field=>{
  if(!reasons.has(field))reasons.set(field,copyUnavailable(r,field,pin));
  return reasons.get(field);
 };
 for(const button of card.querySelectorAll('[data-copy-field],[data-sl-action="posSmartFill"],[data-sl-action="smartInput"],[data-sl-action="copyRecipient"]')){
  const why=reason(button.dataset.copyField||button.dataset.slAction);
  button.disabled=busy||!!why;
  button.title=why;
 }
 for(const picker of card.querySelectorAll('[data-manual-field]')){
  for(const option of picker.options)option.disabled=!option.value||!!reason(option.value);
  if(!picker.selectedOptions.length||picker.selectedOptions[0].disabled){
   const prompt=picker.querySelector('option[value=""]');
   picker.value=prompt?'':Array.from(picker.options).find(o=>!o.disabled)?.value||'';
  }
  picker.disabled=busy||!Array.from(picker.options).some(o=>!o.disabled);
  chooseManualField(picker.closest('.sl-manual'));
 }
}

function courierButtons(key,profile,compact=false){
 const [hint,list]=courierProfiles.get(profile);
 const fields=compact?list.replace(/^(easy|ninja) /,''):list;
 const portal=Array.from(document.querySelectorAll('.sl-portal-links a')).find(a=>a.textContent.trim()===profile);
 const link=portal?.href?.startsWith('https://')?`<a href="${esc(portal.href)}" target="_blank" rel="noopener noreferrer" style="color:#89e9f4">Open ${esc(profile)} ↗</a>`:'';
 if(profile==='Lalamove'){
  const primary=lalaTools(key,copyRecipientForKey(key)||{},link);
  return primary+'<details><summary>Additional fields and bulk export</summary>'+courierExtras(key,profile,fields,hint,'')+'</details>';
 }
 const extras=courierExtras(key,profile,fields,hint,link);
 if(profile==='DHL eCommerce'){
  return '<section class="sl-dhl" aria-label="DHL eCommerce recipient"><strong>DHL eCommerce</strong>'+extras+manualPanel(key,['block',...fields.split(' ')])+'</section>';
 }
 return extras;
}
function courierExtras(key,profile,fields,hint,link){
 const buttons=[fields.startsWith('destination')?'stop':'block',...fields.split(' ')].map(field=>`<button type="button" data-sl-action="courierCopy" data-key="${esc(key)}" data-copy-profile="${esc(profile)}" data-copy-field="${field}">Copy ${fieldLabels[field]}</button>`);
 const format=bulkProfiles.get(profile)==='template'?'custom template':esc(profile);
 buttons.push(`<button type="button" data-sl-action="setBulkFormat" data-copy-profile="${esc(profile)}">Set bulk format · ${format}</button>`);
 return `<p style="font-size:12px;line-height:1.5;color:#c7dcee;margin:8px 0">${hint} ${link}</p><div class="sl-quick-actions">${buttons.join('')}</div>`;
}
function preferredCourier(row){
 const choices=new Set(row.parcels.map(p=>p.courier||''));
 const [only]=choices;
 return choices.size===1&&carriers.includes(only)?only:'';
}
function quickActions(key,profile){
 if(!carriers.includes(profile))return '';
 const smart={
  'J&T Express':['smartInput','J&T Smart Input'],
  'Pos Laju':['posSmartFill','Pos Malaysia Smart Fill'],
  'EasyParcel':['courierCopy','EasyParcel Smart Address','easy'],
  'Ninja Van':['courierCopy','Ninja Van Smart Paste','ninja']
 }[profile];
 const attrs=`data-key="${esc(key)}" data-copy-profile="${esc(profile)}"`;
 const primary=smart?`<button type="button" data-sl-action="${smart[0]}" ${attrs}${smart[2]?` data-copy-field="${smart[2]}"`:''}>Copy ${esc(smart[1])}</button>`:'';
 if(profile==='Pos Laju')return primary+'<button type="button" data-sl-action="setBulkFormat" data-copy-profile="Pos Laju">Set bulk format · Pos Laju</button>';
 if(!courierProfiles.has(profile))return primary;
 return primary+`<button type="button" data-sl-action="toggleCopyTools" ${attrs} aria-expanded="false">${smart?'Fields':'Copy '+esc(profile)}</button>`;
}
function courierPanel(row){
 const profile=preferredCourier(row),key=esc(row.key);
 const choices=carriers.map(c=>`<option value="${esc(c)}"${profile===c?' selected':''}>${esc(c)}</option>`).join('');
 return `<section class="sl-copy-panel">
 <div class="sl-copy-row"><label>Copy format only<select data-copy-selector data-key="${key}"><option value="">Select courier</option>${choices}</select></label>
 <div class="sl-quick-actions" data-copy-primary>${quickActions(row.key,profile)}</div>
 <div class="sl-quick-actions sl-copy-general"><button type="button" data-sl-action="copyRecipient" data-key="${key}">Copy Recipient</button><button type="button" data-sl-action="copyAll" data-key="${key}">Copy All Details</button></div></div>
 <div data-copy-tools hidden>${courierProfiles.has(profile)?courierButtons(row.key,profile,true):""}</div>
 </section>`;
}
function updateCopyPanel(card,profile){
 const selector=card.querySelector('[data-copy-selector]'),key=selector.dataset.key;
 resetManual();
 if(copyNotice)notify('');
 if(shippingCopy?.key===key)void clearShippingCopy();
 selector.value=profile;
 card.querySelector('[data-copy-primary]').innerHTML=quickActions(key,profile);
 const tools=card.querySelector('[data-copy-tools]');
 tools.hidden=true;
 tools.innerHTML=courierProfiles.has(profile)?courierButtons(key,profile,true):'';

 refreshCopyControls(card);
}

export function shippingDirectory(){
 return dialog?.open&&!busy?[...history,...orders].map(row=>({...row.recipient})):[];
}
function dispatchControls(record,order){
 const status=statusFor(record,order);
 return `<div class="sl-dispatch-controls">${shipmentBadge(status)}${record&&status.dispatchedAtMs&&!status.carrierStatus?`<button type="button" data-sl-action="undoDispatch" data-key="${esc(record.key)}">Batal tanda dihantar</button>`:''}</div>`;
}
function renderDetails(){
 resetManual();
 void clearShippingCopy();
 if(copyNotice)notify('');
 const host=$('azShippingDetails1799');
 if(mode==='history'){
  const rows=history.filter(record=>historySelection.has(record.key));
  host.innerHTML=rows.length?rows.map(record=>`<article class="sl-edit-card"><div class="sl-card-head"><header><h3>${esc(record.reference)}</h3><span>${record.parcels.length} parcel(s)</span></header>${quickActions(record.key)}</div>${courierPanel(record)}${dispatchControls(record,orderFor(record.key))}${waybillControls(record,orderFor(record.key))}<div class="sl-address-text"><strong>${esc(record.recipient.name)}</strong><br>${phoneText(record.recipient.phone)}<br>${esc(record.recipient.address)}<br>Address type: ${esc(record.recipient.addressType||'Home')}</div><ul class="sl-record-tracking">${record.parcels.map(p=>`<li>Parcel ${p.number} · ${esc(p.consignmentType||'Parcel')} · ${esc(p.courierPaymentType||'Paid By Me')} · ${esc(p.courier||'No courier')} · ${esc(p.trackingNumber||'No tracking number')}${p.trackingUrl&&/^https:\/\//i.test(p.trackingUrl)?' · <a href="'+esc(p.trackingUrl)+'" target="_blank" rel="noopener noreferrer">Track parcel ↗</a>':''}</li>`).join('')}</ul><details><summary>Shipping history (${record.history?.length||0})</summary><ol>${(record.history||[]).slice().reverse().map(event=>`<li>${esc(date(event.atMs))} · ${esc(event.action)}<br>${esc((event.parcels||[]).map(p=>p.trackingNumber||'Label prepared').join(', '))}</li>`).join('')}</ol></details></article>`).join(''):'<p class="sl-empty">Select a past shipment to see tracking and print labels again.</p>';
 }else{
  host.innerHTML=selected.size?[...selected.values()].map(row=>`<article class="sl-edit-card"><div class="sl-card-head"><header><h3>${esc(row.reference)}</h3><label>Parcels<select data-sl-field="count" data-key="${esc(row.key)}">${Array.from({length:maxParcels},(_,i)=>`<option value="${i+1}" ${row.parcels.length===i+1?'selected':''}>${i+1}</option>`).join('')}</select></label></header>${quickActions(row.key)}</div>${courierPanel(row)}${dispatchControls(recordFor(row.key),orderFor(row.key))}${waybillControls(recordFor(row.key),orderFor(row.key))}<div class="sl-recipient"><label>Recipient name<input data-sl-field="name" data-key="${esc(row.key)}" value="${esc(row.recipient.name)}" maxlength="120"></label><label>Phone<input data-sl-field="phone" data-key="${esc(row.key)}" title="${esc(window.AZPhone.title(row.recipient.phone))}" value="${esc(localPhone(row.recipient.phone))}" maxlength="40"></label><label class="sl-wide">Delivery address<textarea rows="3" data-sl-field="address" data-key="${esc(row.key)}" maxlength="500">${esc(row.recipient.address)}</textarea></label>${recipientFields(row)}</div><div class="sl-parcels">${row.parcels.map((parcel,index)=>parcelFields(row.key,parcel,index)+parcelDetails(row.key,parcel,index)).join('')}</div></article>`).join(''):'<p class="sl-empty">Select one or more orders to prepare shipping labels.</p>';
 }
 for(const input of host.querySelectorAll('[data-sl-field="phone"]'))window.AZPhone.set(input,selected.get(input.dataset.key).recipient.phone);
 const rows=mode==='history'?history.filter(r=>historySelection.has(r.key)):[...selected.values()];
 $('azShippingSelected1799').textContent=`${rows.length} orders · ${rows.reduce((n,row)=>n+row.parcels.length,0)} labels`;
 setBusy(busy);
}
function render(){
 $('azShippingSender1799').textContent=[sender.name,sender.address,localPhone(sender.phone)].filter(Boolean).join(' · ');
 $('azShippingPrepare1799').ariaPressed=String(mode==='prepare');$('azShippingHistory1799').ariaPressed=String(mode==='history');
 $('azShippingMore1799').hidden=mode!=='history'||!nextHistory;
 for(const [action,state] of Object.entries(queueActions))dialog.querySelector('[data-sl-action="'+action+'"]').setAttribute('aria-pressed',String(queueFilter===state));
 renderList();renderDetails();
}
async function refresh(refs=[]){
 setBusy(true);notify('Loading paid delivery orders…');
 try{
  const result=refs.length?await request('/list','POST',{refs:refs.slice(0,maxBatch)}):await request();orders=result.orders||[];history=(result.history||[]).map(record=>({...record,sender:shippingSender(record.sender)}));sender=shippingSender(result.sender||{});nextHistory=result.nextHistory||'';
  selected.clear();historySelection.clear();
  for(const ref of refs){const order=orders.find(row=>row.source===ref.source&&row.id===ref.id);if(order)selectOrder(order.key,true);}
  notify(refs.length&&selected.size!==refs.length?'Some selected records are not eligible paid delivery orders or are outside the recent record list.':'Choose orders or search by receipt, customer or tracking number.');
 }catch(error){notify(error.message,true);}
 finally{setBusy(false);render();void refreshWaybillNotice();}
}
async function open(refs=[],filter=''){
 if(!dialog.open)dialog.showModal();
 mode='prepare';queueFilter=filter;query='';$('azShippingSearch1799').value='';
 closeWaybillPreview();closeWaybillUpload();
 if($('azShippingFilter1800'))$('azShippingFilter1800').value='all';
 if($('azShippingParcelFilter1803'))$('azShippingParcelFilter1803').value='all';
 if($('azShippingPreview1800'))$('azShippingPreview1800').hidden=true;
 await refresh(refs);
}
function currentRows(){
 return mode==='history'?history.filter(row=>historySelection.has(row.key)):[...selected.values()];
}
function needsDispatchSave(row){
 if(mode!=='prepare')return false;
 const saved=recordFor(row.key);
 if(!saved)return true;
 if(changedWaybillDetails(row,saved))return true;
 const order=orderFor(row.key);
 if(!order)return false;
 const initial=prepared(order);
 return JSON.stringify([row.recipient,row.parcels])!==JSON.stringify([initial.recipient,initial.parcels]);
}
function dispatchTargets(rows){
 return rows.filter(row=>statusFor(recordFor(row.key),orderFor(row.key)).state==='not-shipped');
}
function validateSelection(rows=currentRows()){
 if(!rows.length)throw new Error('Select at least one order.');
 if(mode==='prepare')for(const row of rows){
  const r=row.recipient;
  if(!r.name.trim()||r.address.trim().length<10||r.phone.replace(/\D/g,'').length<7)throw new Error('Complete recipient details for '+row.reference+'.');
  if(row.parcels.some(p=>p.trackingNumber.trim()&&!p.courier.trim()))throw new Error('Choose a courier for each tracking number.');
 }
 return rows;
}
async function save(rows=currentRows()){
 validateSelection(rows);
 if(mode==='history')return rows;
 const response=await request('/save','POST',{entries:rows.map(({source,id,revision,recipient,parcels})=>({source,id,revision,recipient,parcels}))});
 const records=response.records;
 const noticeChanged=records.some(record=>(recordFor(record.key)?.waybillQueue==='ready')!==(record.waybillQueue==='ready'));
 records.forEach(record=>{
  const i=history.findIndex(r=>r.key===record.key);if(i>=0)history[i]=record;else history.unshift(record);
  const current=selected.get(record.key);if(current)Object.assign(current,{revision:record.revision,recipient:{...record.recipient},parcels:record.parcels.map(p=>({...p}))});
 });
 if(noticeChanged)void refreshWaybillNotice();
 return records;
}
const addressText=value=>[value.name,localPhone(value.phone),value.address].filter(Boolean).join('\n');
// SendParcel Pro treats each line as a field. The postcode supplies the state and city.
export function posSmartFill(recipient={}){
 const line=value=>String(value??'').replace(/\s+/g,' ').trim();
 const name=line(recipient.name),phone=line(localPhone(recipient.phone)),email=line(recipient.email);
 const address=String(recipient.address||'').trim().replace(/\s*[\r\n]+\s*/g,', ').replace(/\s+/g,' ');
 if(!name||!address)throw new Error('Complete the recipient name and address before copying.');
 if(!/^(?:MY|MYS|Malaysia)?$/i.test(line(recipient.country))||globalThis.AZPhone?.parts(recipient.phone).foreign)
  throw new Error('Pos Malaysia Smart Fill requires a Malaysian address and phone number.');
 if(!/^0[1-9]\d{7,9}$/.test(phone))throw new Error('Check the Malaysian recipient phone number.');
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Check the recipient email or leave it blank.');
 const found=[...address.matchAll(/\b\d{5}\b/g)];
 const postcode=line(recipient.postcode)||found[0]?.[0];
 if(!postcode||!/^\d{5}$/.test(postcode)||found.length>1||(found.length&&found[0][0]!==postcode))
  throw new Error('Check the delivery address and use one matching five-digit postcode.');
 let street=address;
 if(found.length){
  const i=found[0].index, before=address.slice(0,i),after=address.slice(i+5);
  // Only omit a recognised locality suffix. Keep extra delivery instructions and unit details.
  const norm=s=>line(s).replace(/[,\s]+/g,' ').trim().toLowerCase();
  const suffix=norm(after);
  const expected=[recipient.city,recipient.state,'Malaysia'].map(norm).filter(Boolean);
  let remaining=suffix;
  for(const part of expected){
   if(remaining===part||remaining.startsWith(part+' '))remaining=remaining.slice(part.length).trim();
  }
  street=remaining?before+' '+after:before;
 }
 street=line(street).replace(/^[,\s]+|[,\s]+$/g,'').replace(/\s*,\s*(?:,\s*)*/g,', ');
 if(!street||street.length>200)throw new Error('Check the street address (1–200 characters).');
 const text=[name,phone,street+' '+postcode,email].filter(Boolean).join('\n');
 if(text.length>500)throw new Error('Pos Malaysia Smart Fill accepts up to 500 characters.');
 return text;
}
export function jtSmartInput(recipient){
 const name=String(recipient?.name||'').trim(),address=String(recipient?.address||'').trim();
 if(!name||!address)throw new Error('Complete recipient name and address before copying.');
 const original=String(recipient.phone||'').trim();
 if(globalThis.AZPhone?.parts(original).foreign)throw new Error('J&T Smart Input requires a Malaysian number.');
 const raw=String(localPhone(original));
 if(!/^\+?[\d\s().-]+$/.test(raw))throw new Error('Check the Malaysian recipient phone number.');
 let digits=raw.replace(/\D/g,'');
 if(digits.startsWith('0060'))digits='0'+digits.slice(4);
 else if(digits.startsWith('60'))digits='0'+digits.slice(2);
 if(!/^0\d{8,10}$/.test(digits))throw new Error('J&T Smart Input requires a valid Malaysian local phone number.');
 const normalized=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const parts=[recipient.postcode,recipient.city,recipient.state,recipient.country].map(value=>String(value||'').trim()).filter(Boolean);
 let full=address;
 for(const part of parts)if(!(' '+normalized(full)+' ').includes(' '+normalized(part)+' '))full+=' '+part;
 return [name,digits,full].join(' ').replace(/\s+/g,' ').trim();
}
function allText(record){return ['Order: '+record.reference,'FROM',addressText(record.sender||sender),'TO',addressText(record.recipient),'Address type: '+(record.recipient.addressType||'Home'),...record.parcels.map((p,i)=>['Parcel '+(i+1)+'/'+record.parcels.length,[p.courier,p.trackingNumber,p.fragile?'Fragile':''].filter(Boolean).join(' | '),'Consignment type: '+(p.consignmentType||'Parcel'),'Courier payment type: '+(p.courierPaymentType||'Paid By Me'),p.contents?'Contents: '+p.contents:'',p.quantity?'Quantity: '+p.quantity:'',p.value!=null&&p.value!==''?'Value: RM '+p.value:'',p.trackingNumber&&(p.trackingLink||p.trackingUrl)?'Track: '+(p.trackingLink||p.trackingUrl):'',p.weight?'Packed weight: '+p.weight+' kg':'',p.length&&p.width&&p.height?'Dimensions: '+[p.length,p.width,p.height].join(' × ')+' cm':''].filter(Boolean).join('\n'))].join('\n');}
// Serialize overlapping writes without delaying the first click.
let pendingWrite=null;
async function writeShippingText(text){
 if(navigator.clipboard?.writeText){
  await navigator.clipboard.writeText(text);
  return;
 }
 const previous=document.activeElement;
 const field=document.createElement('textarea');
 field.readOnly=true;
 field.value=text;
 field.style.cssText='position:fixed;top:0;left:0;opacity:0;pointer-events:none;';
 dialog.appendChild(field);
 try{
  field.focus({preventScroll:true});
  field.select();
  if(!document.execCommand('copy'))throw new Error('Clipboard is unavailable.');
 }finally{
  field.remove();
  if(previous?.isConnected)previous.focus({preventScroll:true});
 }
}
async function copy(text,recipientKey,field){
 if(!text)throw new Error('Nothing to copy.');
 const entry=recipientKey?{key:recipientKey,text,field}:null;
 shippingCopy=entry;
 const write=()=>writeShippingText(text);
 const task=pendingWrite?pendingWrite.then(write,write):write();
 pendingWrite=task;
 try{await task;}
 catch{if(shippingCopy===entry)shippingCopy=null;throw new Error('Copy failed. Do not paste the previous clipboard contents.');}
 finally{if(pendingWrite===task)pendingWrite=null;}
}
function download(blob,paper,filename){
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename||'AZOBSS-shipping-labels-'+paper+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function printHtml(records,paper,popup){
 const size=paper==='A4'?{w:210,h:297,cols:2,rows:2}:paper==='A5'?{w:210,h:148,cols:2,rows:1}:{w:105,h:148,cols:1,rows:1};
 const labels=records.flatMap(record=>record.parcels.map(parcel=>`<article class="label"><header>AZOBSS / SHIPPING LABEL</header><div class="recipient"><small>TO / RECIPIENT - ${esc(record.recipient.addressType||'Home')}</small><b>${esc(record.recipient.name)}</b><b>${esc(localPhone(record.recipient.phone))}</b><span>${esc(record.recipient.address)}</span></div><div class="sender"><small>FROM / SENDER</small><b>${esc(record.sender.name)}</b><b>${esc(localPhone(record.sender.phone))}</b><span>${esc(record.sender.address)}</span></div><footer><b>Order: ${esc(record.reference)} | ${esc(parcel.consignmentType||'Parcel')} ${parcel.number}/${record.parcels.length}</b><span>${esc(parcel.courier||'Courier: not assigned')}</span><span>Tracking: ${esc(parcel.trackingNumber||'not recorded')}</span>${parcel.courierPaymentType==='Paid By Receiver'?'<span>Courier charge: Paid By Receiver</span>':''}${parcel.fragile?'<b>FRAGILE - HANDLE WITH CARE</b>':''}</footer></article>`));
 const per=size.cols*size.rows,sheets=[];for(let i=0;i<labels.length;i+=per)sheets.push('<section class="sheet">'+labels.slice(i,i+per).join('')+'</section>');
 popup.document.open();popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>AZOBSS Shipping Labels</title><style>@page{size:${size.w}mm ${size.h}mm;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif;color:#111827}.sheet{width:${size.w}mm;height:${size.h}mm;padding:4.2mm;display:grid;grid-template-columns:repeat(${size.cols},minmax(0,1fr));grid-template-rows:repeat(${size.rows},minmax(0,1fr));gap:2.8mm;break-after:page}.sheet:last-child{break-after:auto}.label{border:1px solid #111827;border-radius:2mm;padding:4mm;display:flex;flex-direction:column;gap:2mm;overflow-wrap:anywhere;overflow:hidden}header{font-size:11pt;font-weight:800;border-bottom:1px solid;padding-bottom:2mm}.recipient,.sender,footer{display:flex;flex-direction:column;gap:1mm;white-space:pre-wrap}.recipient{font-size:10pt;min-height:53mm;border-bottom:1px solid #9ca3af;padding-bottom:2mm}.recipient b:first-of-type{font-size:12pt}.sender{font-size:8.5pt;flex:1;border-bottom:1px solid #9ca3af;padding-bottom:2mm}small{font-weight:bold;font-size:7.5pt}footer{font-size:8pt}.compact .recipient,.compact .sender,.compact footer{font-size:8pt}.compact .recipient b:first-of-type{font-size:10pt}@media screen{body{background:#e5e7eb}.sheet{margin:12px auto;background:white}}</style></head><body>${sheets.join('')}</body></html>`);popup.document.close();
 for(const label of popup.document.querySelectorAll('.label')){if(label.scrollHeight>label.clientHeight+1)label.classList.add('compact');if(label.scrollHeight>label.clientHeight+1)throw new Error('An address is too long for a readable label. Shorten the address while retaining delivery details.');}
 // The visible preview lets an administrator confirm the recipient before printing.
}
async function templatePayload(){
 const file=$('azShippingFile1800').files[0];if(!file)throw new Error('Choose a blank XLSX or CSV template.');
 if(file.size>1048576)throw new Error('Maximum template size is 1 MB.');
 if(!templateFile||templateFile.file!==file){
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});
  templateFile={file,data,format:file.name.toLowerCase().endsWith('.csv')?'csv':'xlsx'};
 }
 return {data:templateFile.data,format:templateFile.format,sheet:Number($('azShippingSheet1800').value),headerRow:Number($('azShippingHeader1800').value)};
}
async function inspectTemplate(){
 const template=await templatePayload(),result=await request('/template','POST',{template});
 templateInfo={template,result};
 $('azShippingSheet1800').innerHTML=result.sheets.map((name,i)=>'<option value="'+i+'" '+(i===template.sheet?'selected':'')+'>'+esc(name)+'</option>').join('');
 $('azShippingMapping1800').innerHTML=result.columns.map(col=>'<label>'+esc(col.label||'Blank column')+'<select data-sl-map="'+col.index+'"><option value="">Leave blank</option>'+Object.entries(result.fields).map(([key,label])=>'<option value="'+key+'" '+(key===col.field?'selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>').join('');
 notify('Review the template columns before exporting.');
}
async function exportSelected(format){
 const profile=$('azShippingProfile1800').value;
 const filter=$('azShippingParcelFilter1803')?.value||'all',courier=$('azShippingCourier1800').value;
 if(filter==='untrackedByCourier'&&!courier)throw new Error('Select the courier to filter untracked parcels.');
 const {blob,filename,records}=await prepareExport(profile,format,filter==='untrackedByCourier'?'untracked:'+courier:filter);
 download(blob,null,filename);
 const counts=records.map(r=>r.parcels.filter(p=>filter==='all'||!p.trackingNumber&&(filter!=='untrackedByCourier'||p.courier===courier)).length);
 notify(counts.filter(Boolean).length+' order(s) exported; '+counts.reduce((n,count)=>n+count,0)+(profile==='lalamove'?' parcel(s) prepared for the route. Review stops before booking.':' parcel row(s). Review before booking.'));
}
async function prepareExport(profile,format,parcelFilter='all',expectedKeys=null){
 const body={profile,format,parcelFilter};
 if(excelOnlyProfiles.has(profile)&&format!=='xlsx')throw new Error('This official courier template uses Excel.');
 if(csvOnlyProfiles.has(profile)&&format!=='csv')throw new Error('Lalamove route import requires CSV.');
 if(profile==='template'){
  const template=await templatePayload();
  if(!templateInfo||JSON.stringify(templateInfo.template)!==JSON.stringify(template))throw new Error('Read the template columns and review the mapping first.');
  body.template=template;body.mapping=[...dialog.querySelectorAll('[data-sl-map]')].map(el=>el.value);
  format=template.format;
 }
 if(expectedKeys&&JSON.stringify(currentRows().map(r=>r.key))!==JSON.stringify(expectedKeys))throw new Error('Selected orders changed. Reopen WhatsApp sharing to prepare the correct file.');
 const records=await save();
 const blob=await request('/export','POST',{...body,keys:records.map(r=>r.key)});
 return {blob,filename:profile==='counter-csv'?'AZOBSS-counter-shipments.'+format:'AZOBSS-shipments-'+profile+'.'+format,records};
}
async function perform(action,key,button){
 if(busy)return;
 const paper=$('azShippingPaper1799').value;
 if(action==='manualSelect'){
  try{selectManual(button.closest('.sl-manual'));}catch(err){notify(err.message,true);}
  return;
 }
 if(action==='toggleCopyTools'){
  const tools=button.closest('.sl-edit-card').querySelector('[data-copy-tools]');
  tools.hidden=!tools.hidden;
  button.setAttribute('aria-expanded',String(!tools.hidden));
  if(tools.hidden)resetManual();
  return;
 }
 if(action==='setBulkFormat'){
  const select=$('azShippingProfile1800');
  select.value=bulkProfiles.get(button.dataset.copyProfile);
  select.dispatchEvent(new Event('change',{bubbles:true}));
  $('azShippingExport1800').open=true;
  select.focus();
  notify('Bulk format selected for all selected orders. Check selection and parcel filter before export.');
  return;
 }
 if(action==='whatsappCourier'||action==='scanCourierQr'){
  try{
   const {createShippingWhatsApp}=await import('./azobss-shipping-whatsapp-v1805.js?v=1907');
   if(!whatsappComposer)whatsappComposer=createShippingWhatsApp(dialog,copy,{
    prepare:async(profile,format,keys)=>{
     setBusy(true);
     try{return await prepareExport(profile,format,'all',keys);}
     finally{setBusy(false);render();}
    },
    mappedFormat:()=>templateInfo?.template?.format||'',
    preferredProfile:rows=>{
     const courier=$('azShippingCourier1800').value;
     const parcels=[...new Set(rows.flatMap(row=>row.parcels.map(p=>p.courier)).filter(Boolean))];
     const carrierProfile={'Pos Laju':'poslaju','EasyParcel':'easyparcel-official','Ninja Van':'ninjavan','GDEX':'gdex','GrabExpress':'grabexpress','Lalamove':'lalamove'}[courier||(parcels.length===1?parcels[0]:'')];
     const chosen=$('azShippingProfile1800').value;
     return chosen!=='manifest'?chosen:carrierProfile||'manifest';
    }
   });
   await whatsappComposer.open(currentRows(),sender,action==='scanCourierQr');
  }catch(error){notify(error.message,true);}
  return;
 }
 if(Object.hasOwn(queueActions,action)){queueView(queueActions[action]);return;}
 if(action==='attachWaybill'){
  const record=recordFor(key);
  if(!record||!record.parcels.every(parcel=>parcel.courier&&parcel.trackingNumber)){
   notify('Simpan kurier dan tracking untuk semua bungkusan dahulu.',true);return;
  }
  const draft=selected.get(key);
  if(draft&&changedWaybillDetails(draft,record)){notify('Simpan perubahan penerima atau tracking sebelum memuat naik waybill.',true);return;}
  waybillUploadKey=key;$('azWaybillFile1815').click();return;
 }
 if(action==='cancelWaybillUpload'){closeWaybillUpload();return;}
 if(action==='confirmWaybillUpload'){
  if(!pendingWaybillUpload)return;
  const {file,record}=pendingWaybillUpload;
  setBusy(true);
  try{
   const data=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(new Error('Fail PDF tidak dapat dibaca.'));
    reader.readAsDataURL(file);
   });
   const {records}=await request('/waybills/attach','POST',{key:record.key,revision:record.revision,pdf:data});
   updateSaved(records);
   closeWaybillUpload();
   notify(records[0]?.waybillQueue==='ready'?'Sedia Dicetak: '+record.reference+'.':'PDF waybill disimpan. Tandakan dibungkus apabila bungkusan siap.');
  }catch(error){
   $('azWaybillUploadFeedback1816').textContent=error.message;
   notify(error.message,true);
  }finally{setBusy(false);render();}
  return;
 }
 if(action==='cancelWaybillPrint'){closeWaybillPreview();setBusy(false);return;}
 if(action==='pack'){
  if(!window.confirm('Sahkan semua bungkusan bagi pesanan dipilih sudah siap dibungkus.'))return;
  setBusy(true);
  try{
   const saved=await save();
   const {records}=await request('/waybills/pack','POST',{entries:saved.map(({key,revision})=>({key,revision}))});
   updateSaved(records);notify(records.length+' pesanan ditanda sudah dibungkus.');
   if(queueFilter)selected.clear();
  }catch(error){notify(error.message,true);}
  finally{setBusy(false);render();}
  return;
 }
 if(action==='printWaybills'||action==='reprintWaybills'){
  const reprint=action==='reprintWaybills',records=currentRows().map(row=>recordFor(row.key));
  if(!records.length||records.some(row=>!row))return;
  closeWaybillPreview();
  $('azShippingPreview1800').hidden=true;
  setBusy(true);
  try{
   const jobId=crypto.randomUUID();
   const file=await request('/waybills/batch','POST',{jobId,reprint,entries:records.map(({key,revision})=>({key,revision}))});
   const url=URL.createObjectURL(file);
   printJob={jobId,url,opened:false};
   $('azWaybillPdf1815').href=url;
   $('azWaybillBatchTitle1815').textContent=(reprint?'Cetak semula ':'Cetak ')+records.length+' waybill pesanan';
   $('azWaybillPreview1815').hidden=false;
   $('azWaybillPdf1815').focus();
  }catch(error){notify(error.message,true);}
  finally{setBusy(false);}
  return;
 }
 if(action==='confirmWaybillPrint'){
  if(!printJob?.opened)return;
  setBusy(true);notify('Menyimpan pengesahan cetakan…');
  try{
   const {records}=await request('/waybills/confirm','POST',{jobId:printJob.jobId});
   updateSaved(records);closeWaybillPreview();
   if(!records.length)await refresh();
   if(queueFilter==='ready'){selected.clear();historySelection.clear();}
   notify('Cetakan waybill telah disahkan.');
  }catch(error){notify(error.message,true);}
  finally{setBusy(false);render();}
  return;
 }
 if(action==='close'){dialog.close();return;}
 if(action==='closePreview'){$('azShippingPreview1800').hidden=true;return;}
 if(action==='printNow'){$('azShippingPrintFrame1800').contentWindow.focus();$('azShippingPrintFrame1800').contentWindow.print();return;}
 if(action==='inspectTemplate'){
  setBusy(true);try{await inspectTemplate();}catch(error){notify(error.message,true);}finally{setBusy(false);}return;
 }
 if(action==='assignCourier'){
  const courier=$('azShippingCourier1800').value;
  if(!courier){notify('Select a courier first.',true);return;}
  for(const row of selected.values())for(const parcel of row.parcels)if(!parcel.trackingNumber){parcel.courier=courier;parcel.trackingLink='';}
  renderDetails();notify('Courier applied to selected parcels without tracking.');return;
 }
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
 if(action==='dispatch'||action==='undoDispatch'){
  const shipped=action==='dispatch';
  if(busy)return;
  const targets=shipped?dispatchTargets(currentRows()):[recordFor(key)].filter(Boolean);
  if(!targets.length)return;
  const pending=shipped&&mode==='prepare'?targets.filter(row=>needsDispatchSave(row)):[];
  try{if(pending.length)validateSelection(pending);}catch(error){notify(error.message,true);return;}
  const refs=targets.map(row=>row.reference).join(', ');
  const prefix=pending.length?'Simpan '+pending.length+' label dan tandakan':'Tandakan';
  const confirmed=window.confirm(shipped?prefix+' '+targets.length+' pesanan sebagai dihantar?\n'+refs+'\nSahkan semua bungkusan ini telah diserahkan kepada kurier. Tiada tempahan kurier dibuat.':'Batal tanda dihantar untuk '+refs+'?');
  if(!confirmed)return;
  setBusy(true);
  try{
   if(pending.length){
    const saved=await save(pending);
    if(saved.length!==pending.length||!pending.every(row=>saved.some(r=>r.key===row.key&&r.revision===row.revision))){
     throw new Error('Sebahagian label belum disahkan. Semak semula sebelum menanda penghantaran.');
    }
   }
   const records=targets.map(row=>recordFor(row.key));
   if(records.some((row,i)=>!row||row.revision!==targets[i].revision))throw new Error('Semak semula label sebelum menanda penghantaran.');
   const result=await request('/dispatch','POST',{shipped,entries:records.map(({key,revision})=>({key,revision}))});
   for(const updated of result.records){
    const index=history.findIndex(row=>row.key===updated.key);
    history[index]=updated;
    const draft=selected.get(updated.key);if(draft)draft.revision=updated.revision;
   }
   window.dispatchEvent(new CustomEvent('azobss:shipment-status-changed',{detail:result.records.map(record=>({source:record.source,id:record.id,...statusFor(record,orderFor(record.key))}))}));
   void refreshWaybillNotice();
   notify(shipped?`${result.records.length} pesanan ditandakan sudah dihantar.`:'Tanda dihantar dibatalkan.');
  }catch(error){notify(error.message,true);}finally{setBusy(false);render();}
  return;
 }
 const record=mode==='history'?history.find(r=>r.key===key):selected.get(key);
 if(['copySender','copyRecipient','copyAll','copyBatch','smartInput','posSmartFill','courierCopy'].includes(action)){
  resetManual();
  const operation={key};
  const target=action==='copySender'?'sender':action==='copyBatch'?'selected orders':record?.reference;
  notify('Copying '+(target||'selection')+'…',false,operation);
  try{
   if(!target)throw new Error('Select the recipient again.');
   const field=button?.dataset.copyField,profile=button?.dataset.copyProfile;
   // Bind the exact field before clipboard I/O, even when an older write is pending.
   const panel=action==='courierCopy'&&(profile==='Lalamove'||profile==='DHL eCommerce')
    ?button.closest?.('[data-copy-tools]')?.querySelector('.sl-manual'):null;
   if(panel?.dataset?.key===key&&panel)chooseManualField(panel,field);
   const text=action==='courierCopy'?courierText(record.recipient,field,field==='coordinates'?button.closest?.('.sl-lala')?.querySelector('[data-lala-pin]')?.value:''):action==='copySender'?addressText(sender):action==='copyRecipient'?addressText(record.recipient):action==='posSmartFill'?posSmartFill(record.recipient):action==='smartInput'?jtSmartInput(record.recipient):action==='copyAll'?allText(record):currentRows().map(allText).join('\n\n-----------\n\n');
   try{await copy(text,action==='copySender'?null:action==='copyBatch'?'*':key,field||action);}
   catch(err){
    if(copyNotice===operation)clipboardWarning(true);
    if(copyNotice===operation&&panel?.isConnected&&panel.dataset.key===key&&
       panel.querySelector('[data-manual-field]').value===field)selectManual(panel,field);
    throw err;
   }
   if(copyNotice===operation){
    clipboardWarning(false);
    const label=(field==='easy'||field==='ninja')?' for '+fieldLabels[field]+' ('+(text.split('\n').length===4?'with email':'no email')+')':action==='courierCopy'?' · '+profile+' · '+fieldLabels[field]:action==='posSmartFill'?' for Pos Malaysia Smart Fill':action==='smartInput'?' for J&T Smart Input':'';
    notify('Copied '+target+label+'. Check the details after pasting.',false,operation);
   }
  }catch(error){if(copyNotice===operation)notify(error.message+(action==='courierCopy'&&!error.message.includes('Do not paste')?' Do not paste the previous clipboard contents.':''),true,operation);}
  return;
 }
 if(!['save','pdf','print','xlsx','csv'].includes(action))return;
 try{
  validateSelection();
  setBusy(true);notify('Saving shipping labels…');
  if(action==='xlsx'||action==='csv'){await exportSelected(action);return;}
  const records=await save();
  if(action==='pdf'){notify('Generating PDF…');download(await request('/pdf','POST',{keys:records.map(r=>r.key),paper}),paper);}
  if(action==='print'){$('azShippingPreview1800').hidden=false;printHtml(records,paper,$('azShippingPrintFrame1800').contentWindow);}
  notify(`${records.length} order(s), ${records.reduce((n,row)=>n+row.parcels.length,0)} label(s) ready.`);
 }catch(error){$('azShippingPreview1800').hidden=true;notify(error.message,true);}
 finally{setBusy(false);render();}
}
if(dialog){
 try{if(sessionStorage.getItem(warningKey)==='1')clipboardWarning(true);}catch{}
 dialog.addEventListener('paste',verifyManual);
 dialog.addEventListener('copy',e=>{
  if(document.activeElement===e.target&&manualCopy&&manualCopy.panel.contains(e.target)&&e.target.hasAttribute('data-manual-text')){
   shippingCopy={key:manualCopy.panel.dataset.key,text:e.target.value,field:manualCopy.field};
  }
 });
 window.addEventListener('az-store-updated',()=>{
  for(const selector of dialog.querySelectorAll('[data-copy-selector]')){
   if(selector.value==='Lalamove')refreshLala(selector.closest('.sl-edit-card'),selector.dataset.key);
  }
 });

 $('azShippingOpen1799')?.addEventListener('click',()=>open());
 $('azWaybillNotice1815')?.addEventListener('click',()=>open([],'ready'));
 window.addEventListener('azobss:sales-receipts-updated',refreshWaybillNotice);
 $('azWaybillPdf1815').addEventListener('click',()=>{
  if(printJob){printJob.opened=true;setBusy(busy);}
 });
 dialog.addEventListener('close',()=>{resetManual();if(copyNotice)notify('');closeWaybillPreview();closeWaybillUpload();});
 $('azWaybillFile1815').addEventListener('change',event=>{
  const file=event.target.files[0],record=recordFor(waybillUploadKey);
  event.target.value='';waybillUploadKey='';
  if(!file||!record)return;
  if(file.size>maxWaybillBytes){notify('Fail PDF maksimum 2 MB.',true);return;}
  pendingWaybillUpload={file,record};
  $('azWaybillUploadFile1816').textContent=file.name;
  $('azWaybillUploadOrder1816').textContent=record.reference+' · '+record.recipient.name;
  $('azWaybillUploadTracking1816').textContent=record.parcels.map(parcel=>parcel.trackingNumber).join(', ');
  $('azWaybillUploadFeedback1816').textContent='';
  $('azWaybillUploadReview1816').hidden=false;
  dialog.querySelector('[data-sl-action="confirmWaybillUpload"]').focus();
 });
 $('azShippingSearch1799').addEventListener('input',e=>{query=e.target.value;renderList();});
 $('azShippingFilter1800')?.addEventListener('change',renderList);
 $('azShippingProfile1800')?.addEventListener('change',e=>{$('azShippingTemplate1800').hidden=e.target.value!=='template';setBusy(busy);});
 $('azShippingFile1800')?.addEventListener('change',()=>{templateFile=null;templateInfo=null;$('azShippingMapping1800').textContent='';$('azShippingSheet1800').innerHTML='<option value="0">First sheet</option>';});
 ['prepare','history'].forEach(value=>$('azShipping'+(value==='prepare'?'Prepare':'History')+'1799').addEventListener('click',()=>{if(!busy){mode=value;queueFilter='';render();}}));
 dialog.addEventListener('pointerdown',e=>{
  // A denied clipboard read inserts the warning and shifts the buttons.
  // For enabled actions let checkRecipient do cleanup on click, after pointerup.
  // Disabled buttons receive no click and still require pointerdown cleanup.
  if(e.target.closest('button[data-sl-action]:enabled'))return;
  const card=e.target.closest('.sl-edit-card');
  if(card&&shippingCopy)void clearShippingCopy(card.querySelector('[data-copy-selector]')?.dataset.key);
 },true);
 dialog.addEventListener('focusin',checkRecipient);
 dialog.addEventListener('click',checkRecipient);
 dialog.addEventListener('click',e=>{const button=e.target.closest('[data-sl-action]');if(button&&!button.disabled){e.preventDefault();perform(button.dataset.slAction,button.dataset.key,button);}});
 dialog.addEventListener('change',e=>{
  const el=e.target;
  if(el.hasAttribute('data-manual-field')){chooseManualField(el.closest('.sl-manual'));return;}
  if(el.hasAttribute('data-copy-selector')){updateCopyPanel(el.closest('.sl-edit-card'),el.value);return;}
  if(el.dataset.slSelect){selectOrder(el.dataset.slSelect,el.checked);render();return;}
  if(el.dataset.slHistorySelect){if(el.checked&&historySelection.size<maxBatch)historySelection.add(el.dataset.slHistorySelect);else historySelection.delete(el.dataset.slHistorySelect);render();return;}
  if(el.dataset.slParcelField==='dangerousGoods'){const parcel=selected.get(el.dataset.key)?.parcels[Number(el.dataset.index)];if(parcel)parcel.dangerousGoods=el.value;return;}
  const row=selected.get(el.dataset.key);
  if(row&&el.dataset.slField==='count'){const count=Number(el.value);if(count<row.parcels.length&&row.parcels.slice(count).some(p=>p.trackingNumber)){notify('Remove existing tracking details before reducing parcel count.',true);renderDetails();return;}row.parcels=Array.from({length:count},(_,i)=>row.parcels[i]||{number:i+1,courier:row.parcels[0]?.courier||'',trackingNumber:'',fragile:false,consignmentType:'Parcel',courierPaymentType:'Paid By Me'});renderDetails();}
 });
 dialog.addEventListener('input',e=>{
  if(copyNotice)notify('');
  const el=e.target;
  if(el.hasAttribute('data-manual-check')){el.value='';return;}
  if(el.hasAttribute('data-manual-field')||el.hasAttribute('data-lala-pin')||el.dataset.slField)resetManual();
  if(el.hasAttribute('data-lala-pin')){
   updatePinButton(el);
   refreshCopyControls(el.closest('.sl-edit-card'));
   if(shippingCopy?.field==='coordinates'&&lalaPair(el.value)!==shippingCopy.text)void clearShippingCopy();
   return;
  }
  const row=selected.get(el.dataset.key);if(!row)return;
  if(el.dataset.slField&&shippingCopy?.key===el.dataset.key)void clearShippingCopy();
  if(el.dataset.slField&&el.dataset.slField!=='count')row.recipient[el.dataset.slField]=el.dataset.slField==='phone'?window.AZPhone.read(el):el.value;
  if(['address','postcode','city','state','country'].includes(el.dataset.slField))refreshLala(el.closest('.sl-edit-card'),el.dataset.key);
  if(el.dataset.slParcelField){const parcel=row.parcels[Number(el.dataset.index)];if(parcel){
  parcel[el.dataset.slParcelField]=el.type==='checkbox'?el.checked:el.value;
  if(el.dataset.slParcelField==='courier')updateCopyPanel(el.closest('.sl-edit-card'),preferredCourier(row));
  if(el.dataset.slParcelField==='trackingNumber'&&!el.value.trim()||el.dataset.slParcelField==='courier'){parcel.trackingLink='';const link=dialog.querySelector('[data-sl-parcel-field="trackingLink"][data-key="'+el.dataset.key+'"][data-index="'+el.dataset.index+'"]');if(link)link.value='';}
 }}
  setBusy(busy);
 });
 window.AZOBSSShippingLabels=Object.freeze({open,refForLedger});
 document.addEventListener('azobss:contact-selected',e=>{
   const card=e.target.closest('.sl-edit-card');
   if(!card||busy||mode!=='prepare')return;
   const key=e.target.dataset.key;
   if(!selected.has(key))return;
   const pin=card.querySelector('[data-lala-pin]');
   if(pin)pin.value='';
   resetManual();
   if(shippingCopy?.key===key)void clearShippingCopy();
   refreshLala(card,key);
   refreshCopyControls(card);
 });
}

