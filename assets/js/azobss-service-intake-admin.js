import {observeCounterAdmin,firefoxWhatsAppBridgeReady,prepareFirefoxPdfAttachment} from './azobss-admin-sales-receipts.js?v=1630';

import {setupServiceSignature} from './azobss-service-signature.js?v=1631';

const endpoint='https://azobss-backend.onrender.com/api/admin/service-intake';
const el=id=>document.getElementById(id);
const form=el('intakeForm');
const manualForm=el('intakeManualForm');
const manualSignature=setupServiceSignature(el('intakeManualSignature'),el('intakeManualErase'));
const status=el('intakeAdminStatus');
const statusLabels={received:'Barang diterima',checking:'Dalam pemeriksaan',assessed:'Anggaran tersedia',collected:'Barang dipulangkan'};
const formatDate=new Intl.DateTimeFormat('ms-MY',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'});
let user,unsubscribe,invitation,active,dirty=false,saving=false,pollTimer,detailSequence=0;
let objectUrls=[];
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

async function refreshRecords(){
  const button=el('intakeRefresh');
  if(button.disabled)return;
  button.disabled=true;
  try{
    const data=await request();
    const list=el('intakeRecords');
    list.replaceChildren();
    if(!data.records.length){
      list.append(Object.assign(document.createElement('li'),{textContent:'Belum ada barang diserahkan.'}));
      return;
    }
    for(const row of data.records){
      const li=document.createElement('li');
      const control=document.createElement('button');
      const meta=document.createElement('span');
      control.type='button';
      control.className='counter-secondary';
      control.textContent=row.name||row.reference;
      control.dataset.noteId=row.id;
      meta.textContent=row.reference+' · '+formatDate.format(row.receivedAtMs)+' · '+statusLabels[row.status];
      control.append(meta);
      li.append(control);list.append(li);
    }
  }catch(error){if(user)message(error.message,true);}
  finally{button.disabled=false;}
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
      if(!dirty&&!saving&&!el('intakeManualSave').disabled)await openNote(received.id,false);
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
  if(!user||button.disabled||saving)return;
  if(dirty&&!confirm('Buka serahan baharu tanpa menyimpan nota semasa?'))return;
  const fields=new FormData(manualForm);
  manualAttempt??={requestId:crypto.randomUUID(),id:invitation?.pending?invitation.id:''};
  const operation=manualAttempt;
  const account=user;
  button.disabled=true;
  manualMessage('Menyimpan serahan…');
  try{
    const result=await post({action:'manual',...(operation.id?{id:operation.id}:{})},{
      requestId:operation.requestId,name:fields.get('name'),phone:fields.get('phone'),signature:manualSignature.value()
    });
    if(user!==account)return;
    manualAttempt=null;
    manualForm.reset();
    manualSignature.clear();
    manualForm.querySelector('details').open=false;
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
function resetPdf(){
  pdfState=null;
  for(const id of ['intakePdfDirect','intakePdfPrepare','intakePdfShare','intakePdfDownload']){
    el(id).hidden=true;
    el(id).disabled=false;
  }
  const link=el('intakeWhatsApp');
  link.hidden=true;link.removeAttribute('href');
  el('intakePdfHelp').hidden=true;
  el('intakePdfHelp').textContent='';
}
function pdfHelp(text){
  const hint=el('intakePdfHelp');
  hint.textContent=text;
  hint.hidden=!text;
}
function showShare(record){
  resetPdf();
  el('intakePdfDirect').hidden=el('intakePdfPrepare').hidden=!record?.details||dirty;
}
function nativeFileShare(file){
  try{return !!navigator.share&&navigator.canShare?.({files:[file]})===true;}
  catch{return false;}
}
function currentPdf(state){
  return pdfState===state&&active===state.record&&!dirty&&!!user;
}
function preparePdf(){
  if(!active?.details||dirty)return null;
  if(pdfState?.file&&currentPdf(pdfState))return pdfState;
  if(pdfState?.task&&currentPdf(pdfState))return pdfState.task;
  const prepare=el('intakePdfPrepare');
  const state={record:active,file:null,bridgeStarted:false};
  pdfState=state;
  prepare.disabled=true;
  pdfHelp('Menyediakan PDF Service Note…');
  state.task=loadPdf(state,prepare);
  return state.task;
}
async function loadPdf(state,prepare){
  try{
    const {id,revision,reference}=state.record;
    const bytes=await request({id,action:'pdf',revision:String(revision)},{binary:true});
    if(!currentPdf(state))return;
    if(bytes.type!=='application/pdf'||!bytes.size)throw new Error('Sistem belum dapat menyediakan PDF.');
    const file=new File([bytes],'AZOBSS-Service-Note-'+reference+'.pdf',{type:'application/pdf'});
    state.file=file;
    prepare.hidden=true;
    const bridge=firefoxWhatsAppBridgeReady();
    el('intakePdfShare').hidden=!bridge&&!nativeFileShare(file);
    el('intakePdfShare').textContent=bridge?'Lampir PDF di WhatsApp':'Kongsi PDF';
    el('intakePdfDownload').hidden=false;
    pdfHelp(file.name+' · Penerima: +'+state.record.phone);
    return state;
  }catch(error){if(currentPdf(state))pdfHelp(error.message);}
  finally{state.task=null;if(currentPdf(state))prepare.disabled=false;}
}
function downloadPdf(){
  const state=pdfState;
  if(!state?.file||!currentPdf(state))return;
  const address=URL.createObjectURL(new Blob([state.file],{type:'application/octet-stream'}));
  const link=document.createElement('a');
  link.href=address;link.download=state.file.name;link.rel='noopener';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(address),10000);
  const whatsapp=el('intakeWhatsApp');
  whatsapp.href='https://wa.me/'+encodeURIComponent(state.record.phone);
  whatsapp.hidden=false;
  pdfHelp('Buka WhatsApp pelanggan, pilih lampiran Dokumen, dan pilih '+state.file.name+'.');
}
async function sharePdf(){
  const state=pdfState;
  const button=el('intakePdfShare');
  if(!state?.file||!currentPdf(state)||button.disabled)return;
  button.disabled=true;
  const phone=state.record.phone;
  const caption='AZOBSS ENTERPRISE - Nota Serahan Servis '+state.record.reference;
  try{
    if(firefoxWhatsAppBridgeReady()){
      if(state.bridgeStarted)return;
      state.bridgeStarted=true;
      pdfHelp('Menyediakan lampiran untuk +'+phone+' di WhatsApp Web…');
      const result=await prepareFirefoxPdfAttachment(state.file,phone,caption,()=>currentPdf(state));
      if(!currentPdf(state))return;
      if(!result.ok)throw new Error(result.message||'Lampiran belum disahkan.');
      pdfHelp('Semak lampiran PDF dan nombor +'+phone+' dalam WhatsApp sebelum tekan Hantar.');
    }else if(nativeFileShare(state.file)){
      await navigator.share({files:[state.file],title:'Nota Serahan Servis',text:caption});
      if(currentPdf(state))pdfHelp('Semak penerima +'+phone+' dan penghantaran dalam WhatsApp.');
    }else pdfHelp('Muat turun PDF untuk dilampirkan sebagai Dokumen di WhatsApp.');
  }catch(error){
    if(!currentPdf(state)||error.name==='AbortError')return;
    pdfHelp(state.bridgeStarted?'Lampiran belum disahkan. Semak WhatsApp dahulu sebelum muat turun atau lampir semula.':'Kongsi fail belum berjaya. Muat turun PDF dan lampirkan melalui WhatsApp.');
  }finally{if(currentPdf(state))button.disabled=state.bridgeStarted;}
}

async function directPdf(){
  const record=active;
  const button=el('intakePdfDirect');
  if(!record?.details||dirty||button.disabled)return;
  if(pdfState?.bridgeStarted){
    pdfHelp('Semak lampiran yang telah disediakan untuk +'+record.phone+' dalam WhatsApp.');
    return;
  }
  button.disabled=true;
  const bridge=firefoxWhatsAppBridgeReady();
  const popup=bridge?null:window.open('about:blank','_blank');
  if(popup)popup.opener=null;
  try{
    const state=await preparePdf();
    if(!state?.file||!currentPdf(state)||record!==active){popup?.close();return;}
    if(bridge){
      await sharePdf();
      return;
    }
    downloadPdf();
    const link=el('intakeWhatsApp');
    if(popup&&!popup.closed)popup.location.replace(link.href);
    else link.focus();
  }catch{
    popup?.close();
    if(record===active)pdfHelp('Buka WhatsApp Pelanggan selepas muat turun PDF.');
  }finally{if(record===active)button.disabled=false;}
}

async function openNote(id,prompt=true){
  if(saving)return;
  if(dirty&&prompt&&!confirm('Tutup nota tanpa menyimpan perubahan?'))return;
  const sequence=++detailSequence;
  try{
    const row=await request({id});
    if(sequence!==detailSequence||!row.receivedAtMs)return;
    active=row;dirty=false;retryPhoto=null;
    form.reset();
    const d=row.details||{};
    for(const field of form.elements){
      if(field.name&&Object.hasOwn(d,field.name))field.value=d[field.name];
    }
    for(const bound of ['Min','Max']){
      const sen=d['estimate'+bound+'Sen'];
      form.elements.namedItem('estimate'+bound).value=sen==null?'':(sen/100).toFixed(2);
    }
    if(!d.status)form.elements.namedItem('status').value='received';
    el('noteReference').textContent=row.reference;
    el('noteCustomer').textContent=row.name;
    el('notePhone').textContent='+'+row.phone;
    el('noteReceivedAt').textContent=formatDate.format(row.receivedAtMs);
    el('noteSignature').hidden=!row.signature;
    el('noteSignatureMissing').hidden=!!row.signature;
    if(row.signature)el('noteSignature').src=row.signature;
    else el('noteSignature').removeAttribute('src');
    el('intakeNote').hidden=false;
    showShare(row);
    message();
    showPhotos(row);
    el('intakeNote').scrollIntoView({block:'start'});
  }catch(error){if(user&&sequence===detailSequence)message(error.message,true);}
}

async function saveNote(event){
  event.preventDefault();
  if(!active||saving)return;
  const account=active;
  const data={...Object.fromEntries(new FormData(form)),revision:account.revision};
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
  active=null;invitation=null;dirty=false;retryPhoto=null;manualAttempt=null;
  manualForm.reset();manualSignature.clear();manualMessage();
  stopPoll();clearPhotos();form.reset();bySaveEnabled(true);
  el('intakeNote').hidden=true;el('intakeQrBox').hidden=true;
  el('intakeQr').removeAttribute('src');el('noteSignature').removeAttribute('src');
  el('intakeRecords').replaceChildren();
  for(const id of ['noteCustomer','notePhone','noteReceivedAt','noteReference','intakeReference','intakeQrStatus'])el(id).textContent='';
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
    if(user){refreshRecords();createQr();}
  });
}
el('intakeCreate').onclick=createQr;
el('intakeRefresh').onclick=refreshRecords;
el('intakeAccessRetry').onclick=checkAccess;
el('intakePdfPrepare').onclick=preparePdf;
el('intakePdfDirect').onclick=directPdf;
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
window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
checkAccess();

