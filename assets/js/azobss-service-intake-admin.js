import {observeCounterAdmin,firefoxWhatsAppBridgeReady,prepareFirefoxPdfAttachment,openServiceNoteDocument} from './azobss-admin-sales-receipts.js?v=1636';

import {setupServiceSignature} from './azobss-service-signature.js?v=1631';
import {setupIntakeEquipment} from './azobss-service-intake-fields.js?v=1638';

const endpoint='https://azobss-backend.onrender.com/api/admin/service-intake';
const el=id=>document.getElementById(id);
const form=el('intakeForm');
const equipment=setupIntakeEquipment(form);
const contactForm=el('intakeContactForm');
const searchForm=el('intakeSearch');
const manualForm=el('intakeManualForm');
const manualSignature=setupServiceSignature(el('intakeManualSignature'),el('intakeManualErase'));
const status=el('intakeAdminStatus');
const dashboardDialog=el('salesServiceIntakeDialog');
let salesHandoff=false,resolveAccess;
const firstAccess=new Promise(resolve=>{resolveAccess=resolve;});
const statusLabels={received:'Barang diterima',checking:'Dalam pemeriksaan',assessed:'Anggaran tersedia',collected:'Barang dipulangkan'};
const formatDate=new Intl.DateTimeFormat('ms-MY',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'});
let user,unsubscribe,invitation,active,dirty=false,saving=false,pollTimer,detailSequence=0;
let objectUrls=[];
let recordCursor=null,recordSequence=0,searchTimer;
let contactDirty=false,savingContact=false;
let retryPhoto=null,pdfState=null,manualAttempt=null,inviteGeneration=0;

function message(text='',error=false){
  status.textContent=text;
  status.toggleAttribute('data-error',error);
}
async function request(params={},options={}){
  const account=user;
  if(!account)throw new Error('Log masuk sebagai admin dahulu.');
  const headers={Authorization:'Bearer '+await account.getIdToken(),...options.headers};
  const response=await fetch(endpoint+'?'+new URLSearchParams(params),{
    ...options,headers,cache:'no-store',signal:AbortSignal.timeout(45000)
  });
  if(account!==user)throw new Error('Sesi admin berubah.');
  if(response.ok&&options.binary)return response.blob();
  const data=await response.json();
  if(!response.ok||!data.ok)throw new Error(data.error||'Sistem serahan belum tersedia.');
  return data;
}
function post(params,body){
  return request(params,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
}

async function refreshRecords(append=false){
  clearTimeout(searchTimer);
  const sequence=++recordSequence;
  const button=el('intakeRefresh');
  const older=el('intakeOlder');
  const feedback=el('intakeSearchStatus');
  const list=el('intakeRecords');
  const filters=Object.fromEntries(new FormData(searchForm));
  button.disabled=older.disabled=true;
  if(!append){
    list.replaceChildren();
    recordCursor=null;
    older.hidden=true;
  }
  feedback.textContent='Mencari Service Note…';
  feedback.removeAttribute('data-error');
  try{
    const data=await post({action:'search'},{...filters,after:recordCursor});
    if(sequence!==recordSequence)return;
    for(const row of data.records){
      const li=document.createElement('li');
      const control=document.createElement('button');
      const number=document.createElement('span');
      const reference=document.createElement('strong');
      const customer=document.createElement('span');
      const meta=document.createElement('span');
      control.type='button';
      control.className='counter-secondary';
      control.dataset.noteId=row.id;
      number.className='intake-number';
      number.textContent=(list.children.length+1)+'.';
      reference.textContent=row.reference;
      customer.textContent=[row.name,row.phone?'+'+row.phone:''].filter(Boolean).join(' · ');
      meta.className='intake-meta';
      meta.textContent=formatDate.format(row.receivedAtMs)+' · '+statusLabels[row.status];
      control.append(number,reference,customer,meta);
      li.append(control);
      list.append(li);
    }
    recordCursor=data.nextCursor||null;
    older.hidden=!recordCursor;
    const count=list.children.length;
    feedback.textContent=count?count+' rekod dipaparkan.':(recordCursor
      ?'Tiada padanan dalam kumpulan ini. Tekan Muat Lagi untuk sambung.'
      :'Tiada Service Note sepadan.');
  }catch(error){
    if(user&&sequence===recordSequence){
      feedback.textContent=error.message;
      feedback.setAttribute('data-error','');
    }
  }finally{
    if(sequence===recordSequence)button.disabled=older.disabled=false;
  }
}

function stopPoll(){clearTimeout(pollTimer);pollTimer=null;}
async function checkInvitation(current){
  if(!user||invitation!==current)return;
  if(current.expiresAtMs<=Date.now()){
    current.pending=false;
    el('intakeQrStatus').textContent='QR tamat tempoh. Jana QR baharu.';
    el('intakeCopy').hidden=true;
    el('intakeQr').hidden=true;
    return;
  }
  try{
    const received=await request({id:current.id,status:'1'});
    if(invitation!==current)return;
    if(received.receivedAtMs){
      current.pending=false;
      el('intakeQrStatus').textContent='Bukti serahan diterima.';
      el('intakeCopy').hidden=true;
      el('intakeQr').hidden=true;
      refreshRecords();
      if(dashboardDialog&&!dashboardDialog.open)return;
      if(!dirty&&!contactDirty&&!saving&&!savingContact&&!el('intakeManualSave').disabled)await openNote(received.id,false);
      else message('Serahan baharu diterima. Buka rekodnya selepas simpan nota semasa.');
      return;
    }
  }catch{
    if(invitation===current&&user)el('intakeQrStatus').textContent='Menyemak penghantaran semula…';
  }
  if(invitation===current&&user)pollTimer=setTimeout(()=>checkInvitation(current),5000);
}

async function createQr(){
  const button=el('intakeCreate');
  if(button.disabled)return;
  const generation=++inviteGeneration;
  button.disabled=true;
  message('Menjana QR…');
  try{
    const created=await post({action:'create'},{});
    if(generation!==inviteGeneration||el('intakeManualSave').disabled)return;
    stopPoll();
    created.pending=true;
    invitation=created;
    el('intakeQr').src=created.qr;
    el('intakeQr').hidden=false;
    el('intakeCopy').hidden=false;
    el('intakeReference').textContent=created.reference;
    el('intakeQrStatus').textContent='Menunggu pelanggan. Sah sehingga '+formatDate.format(created.expiresAtMs)+'.';
    el('intakeQrBox').hidden=false;
    message();
    pollTimer=setTimeout(()=>checkInvitation(created),2500);
  }catch(error){if(user)message(error.message,true);}
  finally{button.disabled=false;}
}

function manualMessage(text='',error=false){
  const node=el('intakeManualStatus');
  node.textContent=text;
  node.toggleAttribute('data-error',error);
}
async function submitManual(event){
  event.preventDefault();
  const button=el('intakeManualSave');
  if(!user||button.disabled||saving||savingContact)return;
  if((dirty||contactDirty)&&!confirm('Buka serahan baharu tanpa menyimpan nota semasa?'))return;
  const fields=new FormData(manualForm);
  manualAttempt??={requestId:crypto.randomUUID(),id:invitation?.pending?invitation.id:''};
  const operation=manualAttempt;
  const account=user;
  button.disabled=true;
  manualMessage('Menyimpan serahan…');
  try{
    const result=await post({action:'manual',...(operation.id?{id:operation.id}:{})},{
      requestId:operation.requestId,name:fields.get('name'),phone:fields.get('phone'),email:fields.get('email'),signature:manualSignature.value()
    });
    if(user!==account)return;
    manualAttempt=null;
    manualForm.reset();
    manualSignature.clear();
    if(!invitation||invitation.id===result.id||!operation.id){
      if(invitation)invitation.pending=false;
      inviteGeneration++;
      stopPoll();
      el('intakeQrStatus').textContent='Serahan direkodkan di kaunter.';
      el('intakeCopy').hidden=true;
      el('intakeQr').hidden=true;
    }
    manualMessage('Serahan disimpan. Isi butiran barang di bawah.');
    refreshRecords();
    await openNote(result.id,false);
  }catch(error){if(user===account)manualMessage(error.message,true);}
  finally{button.disabled=false;}
}

function clearPhotos(){
  objectUrls.forEach(url=>URL.revokeObjectURL(url));
  objectUrls=[];
  el('intakePhotos').replaceChildren();
}
async function showPhotos(record){
  clearPhotos();
  const root=el('intakePhotos');
  for(const [index,id] of record.photoIds.entries()){
    try{
      const blob=await request({id:record.id,photo:id},{binary:true});
      if(active!==record)return;
      const source=URL.createObjectURL(blob);
      objectUrls.push(source);
      const link=document.createElement('a');
      link.href=source;link.target='_blank';link.rel='noopener';
      const image=document.createElement('img');
      image.src=source;image.alt='Gambar penerimaan '+(index+1);
      link.append(image);root.append(link);
    }catch(error){if(active===record&&user)message(error.message,true);}
  }
}
const shareDialog=el('intakePdfDialog');
let shareVisit=0;

function closePdfDialog(){
  shareVisit++;
  if(shareDialog.open)shareDialog.close();
}
function resetPdf(){
  closePdfDialog();
  pdfState=null;
  el('intakePdfDirect').hidden=true;
  el('intakePdfDownload').disabled=true;
  for(const id of ['intakePdfBridge','intakePdfShare','intakePdfRetry','intakeWhatsApp','intakeCopyCaption','intakePdfBridgeGuide'])el(id).hidden=true;
  el('intakePdfBridge').disabled=false;
  el('intakePdfBridgeLabel').textContent='Sediakan PDF + nota di WhatsApp';
  el('intakePdfShare').disabled=false;
  el('intakeWhatsApp').removeAttribute('href');
  el('intakePdfRecipient').textContent='';
  pdfHelp('');
}
function pdfHelp(text){
  el('intakePdfHelp').textContent=text;
}
function showShare(record){
  resetPdf();
  el('intakePdfDirect').hidden=!record?.details||dirty||contactDirty;
}
function nativeFileShare(file){
  try{return !!navigator.share&&navigator.canShare?.({files:[file]})===true;}
  catch{return false;}
}
function currentPdf(state){
  return pdfState===state&&active===state.record&&!dirty&&!contactDirty&&!!user;
}
function preparePdf(){
  if(!active?.details||dirty||contactDirty)return null;
  if(pdfState&&currentPdf(pdfState))return pdfState.file?pdfState:pdfState.task;
  const state={record:active,file:null,bridgeStarted:false,bridgePending:false,bridgePhase:''};
  pdfState=state;
  el('intakePdfRetry').hidden=true;
  pdfHelp('Menyediakan PDF Service Note…');
  state.task=loadPdf(state);
  return state.task;
}
async function loadPdf(state){
  try{
    const {id,revision,reference}=state.record;
    const data=await post({id,action:'prepare-document'},{revision});
    if(!currentPdf(state))return;
    const decoded=typeof data.pdfBase64==='string'&&atob(data.pdfBase64);
    if(!decoded||!decoded.startsWith('%PDF-'))throw new Error('PDF Service Note belum tersedia.');
    const bytes=Uint8Array.from(decoded,character=>character.charCodeAt(0));
    state.file=new File([bytes],'AZOBSS-Service-Note-'+reference+'.pdf',{type:'application/pdf'});
    return state;
  }catch(error){
    if(currentPdf(state)){
      pdfState=null;
      el('intakePdfRetry').hidden=false;
      const reason=error.name==='TypeError'?'Sambungan ke Service Note terganggu.':
        error.name==='TimeoutError'?'Penyediaan PDF mengambil masa terlalu lama.':error.message;
      pdfHelp(reason+' Cuba lagi untuk menyediakan lampiran.');
    }
  }
}
function showPdfActions(state){
  const whatsapp=el('intakeWhatsApp');
  const target=window.AZOBSSCustomerWhatsApp1542?.url?.(state.record.phone);
  const hasBridge=firefoxWhatsAppBridgeReady();
  const bridgeDone=['attached','needs-caption'].includes(state.bridgePhase);
  const fallback=!bridgeDone&&!state.bridgePending&&(!hasBridge||state.bridgeStarted);
  if(target){
    const chat=new URL(target);
    chat.searchParams.set('text',captionFor(state));
    whatsapp.href=chat.href;
  }else whatsapp.removeAttribute('href');
  whatsapp.hidden=!target||!fallback;
  el('intakePdfBridge').hidden=!hasBridge&&!state.bridgeStarted;
  el('intakePdfBridge').disabled=state.bridgeStarted;
  el('intakePdfShare').hidden=!fallback||!nativeFileShare(state.file);
  el('intakePdfBridgeGuide').hidden=hasBridge||!/Firefox/i.test(navigator.userAgent);
  el('intakePdfDownload').disabled=false;
  const ready=hasBridge?'Semak nombor dan lampiran sebelum tekan Send dalam WhatsApp Web.':
    'Pilih Buka WhatsApp dengan Nota, kemudian lampirkan PDF yang dimuat turun.';
  pdfHelp(state.bridgeMessage||state.file.name+' · '+ready);
}
function downloadPdf(){
  const state=pdfState;
  if(!state?.file||!currentPdf(state))return false;
  const address=URL.createObjectURL(new Blob([state.file],{type:'application/octet-stream'}));
  const link=document.createElement('a');
  link.href=address;link.download=state.file.name;link.rel='noopener';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(address),10000);
  pdfHelp('Fail dimuat turun. Dalam chat pelanggan, pilih lampiran Dokumen dan pilih '+state.file.name+'.');
  return true;
}
function captionFor(state){
  const {name,reference,details}=state.record;
  const device=[details.deviceType,details.brand,details.model].filter(Boolean).join(' ');
  return ['Salam '+name+',',
    'Dilampirkan Service Note '+reference+' sebagai bukti serahan barang kepada AZOBSS ENTERPRISE.',
    device?'Barang diserahkan: '+device+'.':'',
    'Sila rujuk PDF untuk butiran serahan. Terima kasih.'].filter(Boolean).join('\n');
}
async function attachPdfInFirefox(state=pdfState){
  if(!state?.file||!currentPdf(state)||state.bridgeStarted)return;
  if(!firefoxWhatsAppBridgeReady()){
    pdfHelp('Firefox Bridge belum sedia. Muat turun dan buka WhatsApp untuk lampirkan fail.');
    return;
  }
  state.bridgeStarted=true;
  state.bridgePending=true;
  el('intakePdfBridgeLabel').textContent='Menyediakan PDF + nota…';
  state.bridgeMessage='Menyemak nombor +'+state.record.phone+' dan menyediakan lampiran…';
  showPdfActions(state);
  try{
    const result=await prepareFirefoxPdfAttachment(state.file,state.record.phone,captionFor(state),
      ()=>currentPdf(state)&&shareDialog.open,
      (phase,detail)=>finishPdfAttachment(state,phase,detail));
    if(!currentPdf(state)||!state.bridgePending)return;
    if(result.status==='cancelled'){
      state.bridgeStarted=false;
      state.bridgePending=false;
      state.bridgeMessage='';
      el('intakePdfBridgeLabel').textContent='Sediakan PDF + nota di WhatsApp';
      showPdfActions(state);
      return;
    }
    if(!result.ok)finishPdfAttachment(state,result.status,result.message);
  }catch(error){
    finishPdfAttachment(state,'error',error.message);
  }
}
function finishPdfAttachment(state,phase,detail){
  if(!currentPdf(state)||!state.bridgePending)return;
  state.bridgePending=false;
  state.bridgePhase=phase;
  const label=el('intakePdfBridgeLabel');
  if(phase==='attached'){
    label.textContent='PDF + nota sedia — semak WhatsApp';
    state.bridgeMessage='Semak penerima +'+state.record.phone+' dan pratonton PDF dalam WhatsApp, kemudian tekan Send.';
  }else if(phase==='needs-caption'){
    label.textContent='PDF sedia — salin nota WhatsApp';
    el('intakeCopyCaption').hidden=false;
    state.bridgeMessage='PDF sudah tersedia dalam WhatsApp. Salin nota dan tampal pada pratonton sebelum tekan Send.';
  }else{
    label.textContent='Semak tab WhatsApp';
    state.bridgeMessage=(detail?detail+' ':'')+'Gunakan Buka WhatsApp dengan Nota jika PDF belum dilampirkan.';
  }
  showPdfActions(state);
}
async function copyCaption(){
  const state=pdfState;
  if(!state?.file||!currentPdf(state))return;
  try{
    await navigator.clipboard.writeText(captionFor(state));
    if(currentPdf(state))pdfHelp('Nota disalin. Tampal pada pratonton PDF dalam WhatsApp.');
  }catch{
    if(currentPdf(state))pdfHelp(captionFor(state));
  }
}
async function sharePdf(){
  const state=pdfState;
  const button=el('intakePdfShare');
  if(!state?.file||!currentPdf(state)||button.disabled||state.bridgePending)return;
  if(!nativeFileShare(state.file)){
    pdfHelp('Muat turun PDF untuk dilampirkan sebagai Dokumen di WhatsApp.');
    return;
  }
  button.disabled=true;
  try{
    await navigator.share({files:[state.file],title:'Nota Serahan Servis',text:captionFor(state)});
    if(currentPdf(state))pdfHelp('Semak penerima +'+state.record.phone+' dan penghantaran dalam WhatsApp.');
  }catch(error){
    if(currentPdf(state)&&error.name!=='AbortError')pdfHelp('Kongsi fail belum berjaya. Muat turun PDF dan lampirkan melalui WhatsApp.');
  }finally{if(currentPdf(state))button.disabled=false;}
}
async function directPdf(){
  if(!active?.details||dirty||contactDirty)return;
  const visit=++shareVisit;
  el('intakePdfRecipient').textContent=[active.reference,active.name,'+'+active.phone].join(' · ');
  if(!shareDialog.open)shareDialog.showModal();
  const state=await preparePdf();
  if(!state?.file||!currentPdf(state)||visit!==shareVisit||!shareDialog.open)return;
  showPdfActions(state);
  if(firefoxWhatsAppBridgeReady()&&!state.bridgeStarted)await attachPdfInFirefox(state);
}

function contactMessage(value='',error=false){
  const feedback=el('intakeContactStatus');
  feedback.textContent=value;
  feedback.toggleAttribute('data-error',error);
}
function updateContactActions(){
  el('intakeContactSave').disabled=!contactDirty||savingContact||saving;
  for(const link of el('noteSalesActions').querySelectorAll('[data-document]')){
    const available=active&&!contactDirty&&!savingContact;
    link.setAttribute('aria-disabled',String(!available));
    if(available){
      const params=new URLSearchParams({tab:'salesreceipts',serviceNote:active.id,document:link.dataset.document});
      link.href='/admin/?'+params;
    }else link.removeAttribute('href');
  }
}
function fillContact(row){
  el('noteCustomer').value=row.name;
  el('notePhone').value='+'+row.phone;
  el('noteEmail').value=row.email||'';
  contactDirty=false;
  updateContactActions();
}
async function saveContact(event){
  event.preventDefault();
  if(!active||!contactDirty||savingContact||saving)return;
  const record=active;
  const data={...Object.fromEntries(new FormData(contactForm)),revision:record.revision};
  savingContact=true;
  for(const field of contactForm.elements)field.disabled=true;
  try{
    const saved=await post({id:record.id,action:'contact'},data);
    if(active!==record)return;
    Object.assign(record,{revision:saved.revision,name:saved.name,phone:saved.phone,email:saved.email});
    fillContact(record);
    showShare(record);
    contactMessage('Maklumat pelanggan disimpan.');
    refreshRecords();
  }catch(error){
    if(active===record)contactMessage(error.message,true);
  }finally{
    if(active===record){
      savingContact=false;
      for(const field of contactForm.elements)field.disabled=false;
      updateContactActions();
    }
  }
}

async function openNote(id,prompt=true){
  if(saving||savingContact||salesHandoff)return;
  if((dirty||contactDirty)&&prompt&&!confirm('Tutup nota tanpa menyimpan perubahan?'))return;
  const sequence=++detailSequence;
  el('intakeNote').hidden=true;
  try{
    const row=await request({id});
    if(sequence!==detailSequence)return;
    if(!row.receivedAtMs)throw new Error('Rekod belum menerima bukti serahan.');
    active=row;dirty=false;retryPhoto=null;
    form.reset();
    const d=row.details||{};
    for(const field of form.elements){
      if(field.name&&Object.hasOwn(d,field.name))field.value=d[field.name];
    }
    equipment.restore(d);
    for(const bound of ['Min','Max']){
      const sen=d['estimate'+bound+'Sen'];
      form.elements.namedItem('estimate'+bound).value=sen==null?'':(sen/100).toFixed(2);
    }
    if(!d.status)form.elements.namedItem('status').value='received';
    el('noteReference').textContent=row.reference;
    for(const field of contactForm.elements)field.disabled=false;
    fillContact(row);
    contactMessage();
    el('noteReceivedAt').textContent=formatDate.format(row.receivedAtMs);
    el('noteSignature').hidden=!row.signature;
    el('noteSignatureMissing').hidden=!!row.signature;
    if(row.signature)el('noteSignature').src=row.signature;
    else el('noteSignature').removeAttribute('src');
    el('intakeNote').hidden=false;
    if(dashboardDialog)showDashboardDialog('record');
    else el('intakeNote').scrollIntoView({block:'start'});
    showShare(row);
    message();
    showPhotos(row);
  }catch(error){
    if(user&&sequence===detailSequence){
      el('intakeNote').hidden=!active;
      message(error.message,true);
    }
  }
}

async function saveNote(event){
  event.preventDefault();
  if(!active||saving||savingContact)return;
  const account=active;
  const data={...Object.fromEntries(new FormData(form)),...equipment.accessoryValues(),revision:account.revision};
  equipment.close();
  bySaveEnabled(false);
  try{
    const saved=await post({id:account.id,action:'save'},data);
    if(active!==account)return;
    account.revision=saved.revision;
    account.details=saved.details;
    dirty=false;
    showShare(account);
    message('Nota disimpan. PDF sedia untuk disediakan dan dihantar ke nombor pelanggan.');
    refreshRecords();
  }catch(error){if(active===account)message(error.message,true);}
  finally{if(active===account)bySaveEnabled(true);}
}
function bySaveEnabled(enabled){
  saving=!enabled;
  for(const field of form.elements)field.disabled=!enabled;
  updateContactActions();
}

async function compress(file){
  if(file.size>25*1024*1024)throw new Error('Fail gambar terlalu besar.');
  let bitmap;
  try{
    bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
    const scale=Math.min(1,1280/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext('2d',{alpha:false});
    context.fillStyle='#fff';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.8));
    if(jpeg)return jpeg;
  }catch{
    if(file.size<=5*1024*1024&&['image/jpeg','image/png','image/webp'].includes(file.type))return file;
  }finally{bitmap?.close();}
  throw new Error('Gambar tidak dapat dibaca. Cuba JPEG, PNG atau WebP.');
}

async function upload(event){
  const record=active;
  if(!record)return;
  const inputs=[el('intakeFiles'),el('intakeCamera')];
  const files=Array.from(event.target.files);
  const limit=8-record.photoIds.length;
  event.target.value='';
  if(!files.length)return;
  if(files.length>limit){message('Maksimum 8 gambar bagi satu serahan.',true);return;}
  inputs.forEach(input=>{input.disabled=true;});
  try{
    for(const file of files){
      if(active!==record)return;
      const key=[file.name,file.size,file.lastModified].join(':');
      const photoId=retryPhoto?.key===key?retryPhoto.id:crypto.randomUUID();
      retryPhoto={key,id:photoId};
      message('Menyimpan gambar bukti penerimaan…');
      const jpeg=await compress(file);
      const response=await request({id:record.id,action:'photo',photo:photoId},{method:'POST',body:jpeg});
      if(active!==record)return;
      record.photoIds=response.photoIds;
      retryPhoto=null;
    }
    if(active===record)message('Gambar bukti penerimaan disimpan.');
  }catch(error){if(active===record)message(error.message,true);}
  finally{
    inputs.forEach(input=>{input.disabled=false;});
    if(active===record)showPhotos(record);
  }
}

function hideNote(){
  ++detailSequence;
  ++inviteGeneration;
  dashboardDialog?.close();
  active=null;invitation=null;dirty=false;contactDirty=false;savingContact=false;retryPhoto=null;manualAttempt=null;
  manualForm.reset();manualSignature.clear();manualMessage();
  stopPoll();clearPhotos();form.reset();equipment.restore({});bySaveEnabled(true);
  el('intakeNote').hidden=true;el('intakeQrBox').hidden=true;el('intakeCopy').hidden=true;
  el('intakeQr').removeAttribute('src');el('noteSignature').removeAttribute('src');
  ++recordSequence;
  clearTimeout(searchTimer);
  recordCursor=null;
  searchForm.reset();
  contactForm.reset();
  contactMessage();
  el('intakeSearchStatus').textContent='';
  el('intakeOlder').hidden=true;
  el('intakeRecords').replaceChildren();
  for(const id of ['noteReceivedAt','noteReference','intakeReference','intakeQrStatus'])el(id).textContent='';
  resetPdf();
  message();
}
function checkAccess(){
  unsubscribe?.();
  unsubscribe=observeCounterAdmin(result=>{
    if(result.state!=='ready'&&user)hideNote();
    user=result.user;
    el('intakeApp').hidden=!user;
    el('intakeAccess').hidden=!!user;
    el('intakeAccessRetry').hidden=result.state!=='unavailable';
    const messages={checking:'Menyemak akses admin…','signed-out':'Log masuk sebagai admin melalui Mod Kaunter.',
      denied:'Service Note hanya untuk admin.',unavailable:'Akses admin belum dapat disahkan.'};
    el('intakeAccess').textContent=messages[result.state]||'';
    if(result.state!=='checking')resolveAccess();
    if(user){
      refreshRecords();
      if(!dashboardDialog)createQr();
    }
  });
}
function showDashboardDialog(mode){
  dashboardDialog.dataset.intakeMode=mode;
  const reference=el('salesServiceIntakeReference');
  reference.hidden=mode!=='record';
  reference.querySelector('b').textContent=mode==='record'?el('noteReference').textContent:'';
  el('salesServiceIntakeTitle').textContent=mode==='create'?'Create Service Note':'Service Note';
  el('salesServiceIntakeCreatePane').hidden=mode!=='create';
  if(!dashboardDialog.open)dashboardDialog.showModal();
  dashboardDialog.scrollTop=0;
}
function canLeaveDashboardNote(){
  if(saving||savingContact||salesHandoff||el('intakeManualSave').disabled)return false;
  return !(dirty||contactDirty)||confirm('Tutup Service Note tanpa menyimpan perubahan?');
}
function closeDashboardNote(){
  if(canLeaveDashboardNote())dashboardDialog.close();
}
export async function openDashboardServiceNote(){
  await firstAccess;
  if(!dashboardDialog||!user)return false;
  if(dashboardDialog.open)return true;
  ++detailSequence;
  active=null;
  dirty=contactDirty=false;
  clearPhotos();
  resetPdf();
  el('intakeNote').hidden=true;
  showDashboardDialog('create');
  if(!invitation?.pending||invitation.expiresAtMs<=Date.now())void createQr();
  else message();
  return true;
}
if(dashboardDialog){
  el('salesServiceIntakeClose').addEventListener('click',closeDashboardNote);
  dashboardDialog.addEventListener('cancel',event=>{
    event.preventDefault();
    closeDashboardNote();
  });
  dashboardDialog.addEventListener('close',()=>{
    ++detailSequence;
    dirty=contactDirty=false;
    equipment.close();
    resetPdf();
  });
  el('noteSalesActions').addEventListener('click',async event=>{
    const link=event.target.closest('a[data-document][href]');
    if(!link||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    if(!active||!canLeaveDashboardNote())return;
    salesHandoff=true;
    const record=active;
    try{
      if(await openServiceNoteDocument({id:record.id,kind:link.dataset.document}))dashboardDialog.close();
    }catch(error){message(error.message,true);}
    finally{salesHandoff=false;}
  });
}
el('intakeCreate').onclick=createQr;
el('intakeRefresh').onclick=()=>refreshRecords();
el('intakeOlder').onclick=()=>refreshRecords(true);
searchForm.addEventListener('submit',event=>{
  event.preventDefault();
  refreshRecords();
});
searchForm.addEventListener('input',()=>{
  ++recordSequence;
  clearTimeout(searchTimer);
  el('intakeOlder').disabled=true;
  searchTimer=setTimeout(()=>refreshRecords(),220);
});
searchForm.addEventListener('reset',()=>setTimeout(()=>{if(user)refreshRecords();},0));
contactForm.addEventListener('input',()=>{
  if(!active)return;
  contactDirty=el('noteCustomer').value.trim()!==active.name||
    el('notePhone').value.trim()!=='+'+active.phone||el('noteEmail').value.trim()!==(active.email||'');
  updateContactActions();
  showShare(active);
  contactMessage(contactDirty?'Simpan perubahan sebelum membuka dokumen atau menyediakan PDF.':'');
});
contactForm.addEventListener('submit',saveContact);
el('intakeAccessRetry').onclick=checkAccess;
el('intakePdfDirect').onclick=directPdf;
el('intakePdfRetry').onclick=directPdf;
el('intakePdfClose').onclick=closePdfDialog;
shareDialog.addEventListener('cancel',()=>{shareVisit++;});
el('intakePdfBridge').onclick=()=>attachPdfInFirefox();
el('intakeCopyCaption').onclick=copyCaption;
el('intakeWhatsApp').onclick=event=>{
  if(pdfState?.bridgePending){
    event.preventDefault();
    pdfHelp('Tunggu semakan lampiran pada tab WhatsApp sedia ada.');
    return;
  }
  if(!downloadPdf())event.preventDefault();
};
manualForm.addEventListener('submit',submitManual);
el('intakePdfShare').onclick=sharePdf;
el('intakePdfDownload').onclick=downloadPdf;
el('intakeRecords').onclick=event=>{
  const button=event.target.closest('[data-note-id]');
  if(button)openNote(button.dataset.noteId);
};
el('intakeCopy').onclick=async()=>{
  if(!invitation)return;
  try{await navigator.clipboard.writeText(invitation.url);message('Pautan borang disalin.');}
  catch{message('Pautan belum dapat disalin. Pelanggan boleh imbas QR.',true);}
};
form.addEventListener('input',()=>{if(active){dirty=true;showShare(active);}});
form.addEventListener('submit',saveNote);
el('intakeFiles').onchange=upload;
el('intakeCamera').onchange=upload;
window.addEventListener('beforeunload',event=>{if(dirty||contactDirty){event.preventDefault();event.returnValue='';}});
checkAccess();

