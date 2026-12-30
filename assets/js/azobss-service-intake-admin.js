import {observeCounterAdmin,firefoxWhatsAppBridgeReady,waitForFirefoxBridgeReady,prepareFirefoxPdfAttachment,openServiceNoteDocument,actionIcon} from './azobss-admin-sales-receipts.js?v=1901';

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
let recordSearch=null,recordPage=1,loadingRecords=false,searchTimer;
const pageSize=el('intakePageSize');
let shownPageSize=pageSize.value;
const previousPage=el('intakePreviousPage');
const nextPage=el('intakeNextPage');
const pageLabel=el('intakePage');
const searchFeedback=el('intakeSearchStatus');
const selectedRecords=new Set();
const recordsList=el('intakeRecords');
const bulk=el('intakeBulk');
const selectAll=el('intakeSelectAll');
const deleteSelected=el('intakeDeleteSelected');
let deleting=false,rowDocumentBusy=false;
const rowActions=[
  ['service-note','Lihat PDF Service Note'],['whatsapp','Buka chat WhatsApp pelanggan'],
  ['share','Kongsi Service Note'],['print','Cetak Service Note'],['edit','Edit Service Note'],['delete','Padam Service Note']
];
function recordAction(kind,label){
  const button=document.createElement('button');
  button.type='button';
  button.className='az-sr-icon-btn '+(kind==='whatsapp'?'wa':kind);
  button.dataset.intakeAction=kind;
  button.title=label;
  button.setAttribute('aria-label',label);
  button.innerHTML=actionIcon(kind);
  return button;
}
function recordMessage(text='',error=false){
  const feedback=el('intakeRecordActionStatus');
  feedback.textContent=text;
  feedback.toggleAttribute('data-error',error);
}
function selectionChanged(){
  const boxes=[...recordsList.querySelectorAll('input[data-select-note]')];
  bulk.hidden=!boxes.length;
  const locked=deleting||loadingRecords;
  for(const box of boxes){
    box.checked=selectedRecords.has(box.value);
    box.disabled=locked;
  }
  selectAll.disabled=locked;
  selectAll.checked=!!boxes.length&&selectedRecords.size===boxes.length;
  selectAll.indeterminate=selectedRecords.size>0&&!selectAll.checked;
  el('intakeSelectedCount').textContent=selectedRecords.size+' dipilih';
  deleteSelected.disabled=locked||!selectedRecords.size;
}
async function deleteRecords(ids){
  if(!ids.length||deleting||loadingRecords||rowDocumentBusy||pdfState?.bridgePending)return;
  if(!confirm(ids.length===1?'Padam Service Note ini?':'Padam '+ids.length+' Service Note yang dipilih?'))return;
  deleting=true;
  recordMessage('Memadam Service Note…');
  updatePagination();
  selectionChanged();
  let count=0;
  try{
    for(let start=0;start<ids.length;start+=100){
      const data=await post({action:'delete'},{ids:ids.slice(start,start+100)});
      count+=data.deleted.length;
      for(const id of data.deleted)selectedRecords.delete(id);
      if(data.deleted.includes(active?.id)){
        active=null;
        clearPhotos();
        el('intakeNote').hidden=true;
        resetPdf();
      }
    }
    if(user)recordMessage(count+' Service Note dipadam.');
  }catch(error){
    if(user)recordMessage((count?count+' Service Note dipadam. ':'')+error.message,true);
  }finally{
    deleting=false;
    if(user)await refreshRecords(recordPage);
  }
}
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

function updatePagination(){
  const perPage=Number(pageSize.value);
  const total=recordSearch?.records.length||0;
  const locked=loadingRecords||deleting;
  el('intakePagination').hidden=!recordsList.children.length;
  previousPage.disabled=locked||recordPage<=1;
  nextPage.disabled=locked||(recordPage*perPage>=total&&recordSearch?.complete);
  pageSize.disabled=locked;
  el('intakeRefresh').disabled=locked;
  recordsList.setAttribute('aria-busy',String(loadingRecords));
  pageLabel.textContent='Halaman '+recordPage+
    (recordSearch?.complete&&total?' / '+Math.ceil(total/perPage):'');
}
function resetRecordSearch(){
  recordSearch=null;
  recordPage=1;
  loadingRecords=false;
  recordsList.replaceChildren();
  selectedRecords.clear();
  selectionChanged();
  updatePagination();
}
function refreshRecords(page=1){
  clearTimeout(searchTimer);
  resetRecordSearch();
  recordSearch={filters:Object.fromEntries(new FormData(searchForm)),records:[],ids:new Set(),cursor:null,complete:false};
  return showRecordPage(page);
}
function moveRecordPage(page){
  if(!recordSearch||loadingRecords||deleting||page<1)return;
  recordMessage();
  return showRecordPage(page);
}
async function showRecordPage(page){
  const search=recordSearch;
  const perPage=Number(pageSize.value);
  loadingRecords=true;
  updatePagination();
  selectionChanged();
  searchFeedback.textContent='Mencari Service Note…';
  searchFeedback.removeAttribute('data-error');
  try{
    // The API paginates the underlying records before applying text filters.
    // Scan another chunk when necessary so pages contain matching records only.
    while(!search.complete&&search.records.length<=page*perPage){
      const data=await post({action:'search'},{...search.filters,after:search.cursor});
      if(search!==recordSearch)return;
      for(const row of data.records){
        if(search.ids.has(row.id))continue;
        search.ids.add(row.id);
        search.records.push(row);
      }
      if(data.nextCursor&&data.nextCursor===search.cursor)throw new Error('Carian Service Note tidak dapat diteruskan. Muat semula senarai.');
      search.cursor=data.nextCursor||null;
      search.complete=!search.cursor;
    }
    recordPage=Math.min(page,Math.max(1,Math.ceil(search.records.length/perPage)));
    shownPageSize=pageSize.value;
    renderRecords(search,perPage);
  }catch(error){
    if(search===recordSearch){
      if(recordsList.children.length)pageSize.value=shownPageSize;
      searchFeedback.textContent=error.message;
      searchFeedback.setAttribute('data-error','');
    }
  }finally{
    if(search===recordSearch){
      loadingRecords=false;
      selectionChanged();
      updatePagination();
    }
  }
}
function renderRecords(search,perPage){
  const start=(recordPage-1)*perPage;
  const rows=search.records.slice(start,start+perPage);
  selectedRecords.clear();
  const list=document.createDocumentFragment();
  rows.forEach((row,index)=>{
    const li=document.createElement('li');
    li.dataset.id=row.id;
    const box=document.createElement('input');
    box.type='checkbox';
    box.value=row.id;
    box.dataset.selectNote='';
    box.setAttribute('aria-label','Pilih '+row.reference);
    const actions=document.createElement('div');
    actions.className='intake-record-actions';
    for(const [kind,label] of rowActions){
      const action=recordAction(kind,label);
      if(kind==='whatsapp'&&!window.AZOBSSCustomerWhatsApp1542?.phone(row.phone)){
        action.disabled=true;
        action.title='Nombor WhatsApp pelanggan belum tersedia.';
      }
      if(kind!=='edit'&&kind!=='delete'&&kind!=='whatsapp'&&row.hasDetails===false){
        action.disabled=true;
        action.title='Simpan butiran Service Note dahulu.';
      }
      actions.append(action);
    }
    const control=document.createElement('button');
    const number=document.createElement('span');
    const reference=document.createElement('strong');
    const customer=document.createElement('span');
    const meta=document.createElement('span');
    control.type='button';
    control.className='counter-secondary intake-record-open';
    control.dataset.noteId=row.id;
    number.className='intake-number';
    number.textContent=(start+index+1)+'.';
    reference.textContent=row.reference;
    customer.title=window.AZPhone.title('+'+row.phone);
    customer.textContent=[row.name,row.phone?window.AZPhone.display('+'+row.phone):''].filter(Boolean).join(' · ');
    meta.className='intake-meta';
    meta.textContent=formatDate.format(row.receivedAtMs)+' · '+statusLabels[row.status];
    control.append(number,reference,customer,meta);
    li.append(box,control,actions);
    list.append(li);
  });
  recordsList.start=start+1;
  recordsList.replaceChildren(list);
  searchFeedback.textContent=rows.length
    ?(start+1)+'–'+(start+rows.length)+(search.complete?' daripada '+search.records.length:'')+' rekod'
    :'Tiada Service Note sepadan.';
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
      requestId:operation.requestId,name:fields.get('name'),phone:window.AZPhone.read(manualForm.elements.namedItem('phone')),email:fields.get('email'),signature:manualSignature.value()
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
let shareRecord=null;

function closePdfDialog(){
  if(shareDialog.open)shareDialog.close();
}
function resetPdf(){
  closePdfDialog();
  pdfState=null;
  shareRecord=null;
  el('intakePdfDirect').hidden=true;
}
function pdfHelp(text){
  el('intakePdfHelp').textContent=text;
}
function showShare(record){
  resetPdf();
  el('intakePdfDirect').hidden=!record?.details||dirty||contactDirty;
  el('intakePdfDirect').disabled=false;
}
function nativeFileShare(file){
  try{return !!navigator.share&&navigator.canShare?.({files:[file]})===true;}
  catch{return false;}
}
function currentPdf(state){
  return pdfState===state&&state.account===user&&
    (state.mode!=='editor'||(active===state.record&&!dirty&&!contactDirty))&&
    (state.mode!=='share'||shareDialog.open);
}
function documentMessage(state,text,error=false){
  if(state.mode==='share')pdfHelp(text);
  else if(state.mode==='editor')message(text,error);
  else recordMessage(text,error);
}
async function loadPdf(state){
  const {id,revision,reference}=state.record;
  documentMessage(state,'Menyediakan PDF Service Note…');
  try{
    const data=await post({id,action:'prepare-document'},{revision});
    if(!currentPdf(state))return false;
    const decoded=typeof data.pdfBase64==='string'&&atob(data.pdfBase64);
    if(!decoded||!decoded.startsWith('%PDF-'))throw new Error('PDF Service Note belum tersedia.');
    const bytes=Uint8Array.from(decoded,character=>character.charCodeAt(0));
    state.file=new File([bytes],'AZOBSS-Service-Note-'+reference+'.pdf',{type:'application/pdf'});
    return true;
  }catch(error){
    if(currentPdf(state)){
      const reason=error.name==='TypeError'?'Sambungan ke Service Note terganggu.':
        error.name==='TimeoutError'?'Penyediaan PDF mengambil masa terlalu lama.':error.message;
      documentMessage(state,reason,true);
      if(state.mode==='share')el('intakePdfRetry').hidden=false;
    }
    return false;
  }
}
function showPdfActions(state){
  const hasBridge=firefoxWhatsAppBridgeReady();
  el('intakePdfBridge').hidden=!hasBridge;
  el('intakePdfBridge').disabled=state.bridgePending||state.bridgePhase==='attached'||state.bridgePhase==='needs-caption';
  el('intakePdfBridgeLabel').textContent=state.bridgePending?'Menyediakan PDF + nota…':
    state.bridgePhase==='attached'?'PDF + nota sedia — semak WhatsApp':
    state.bridgePhase==='needs-caption'?'PDF sedia — salin nota WhatsApp':'Sediakan PDF + nota di WhatsApp';
  el('intakeWhatsApp').hidden=state.bridgePending;
  el('intakeCopyCaption').hidden=state.bridgePending;
  el('intakePdfShare').hidden=state.bridgePending||!nativeFileShare(state.file);
  el('intakePdfShare').disabled=false;
  el('intakePdfBridgeGuide').hidden=hasBridge||!/Firefox/i.test(navigator.userAgent);
  el('intakePdfDownload').disabled=!state.file;
  el('intakePdfPrint').disabled=!state.file;
}
async function openShare(record){
  if(!record.details)throw new Error('Simpan Service Note dahulu untuk menyediakan PDF.');
  shareRecord=record;
  el('intakePdfRecipient').textContent=[record.reference,record.name,window.AZPhone.display('+'+record.phone)].join(' · ');
  for(const id of ['intakePdfBridge','intakePdfShare','intakePdfRetry','intakeWhatsApp','intakeCopyCaption','intakePdfBridgeGuide'])el(id).hidden=true;
  el('intakePdfDownload').disabled=el('intakePdfPrint').disabled=true;
  if(!shareDialog.open)shareDialog.showModal();
  const state={record,account:user,mode:'share'};
  pdfState=state;
  const [loaded]=await Promise.all([loadPdf(state),waitForFirefoxBridgeReady(900)]);
  if(loaded&&currentPdf(state)){
    showPdfActions(state);
    pdfHelp('PDF sedia untuk '+record.name+'.');
  }
}
function downloadPdf(state=pdfState){
  if(!state?.file||!currentPdf(state))return;
  const address=URL.createObjectURL(new Blob([state.file],{type:'application/octet-stream'}));
  const link=document.createElement('a');
  link.href=address;link.download=state.file.name;link.rel='noopener';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(address),10000);
}
function captionFor(state){
  const {name,reference,details}=state.record;
  const device=[details.deviceType,details.brand,details.model].filter(Boolean).join(' ');
  return ['Salam '+name+',',
    'Dilampirkan Service Note '+reference+' sebagai bukti serahan barang kepada AZOBSS ENTERPRISE.',
    device?'Barang diserahkan: '+device+'.':'',
    'Sila rujuk PDF untuk butiran serahan. Terima kasih.'].filter(Boolean).join('\n');
}
async function attachPdfInFirefox(state){
  if(!state?.file||!currentPdf(state)||state.bridgePending)return;
  state.bridgePending=true;
  documentMessage(state,'Menyemak nombor +'+state.record.phone+' dan menyediakan PDF bersama nota…');
  if(state.mode==='share')showPdfActions(state);
  try{
    const result=await prepareFirefoxPdfAttachment(state.file,state.record.phone,captionFor(state),
      {
        isCurrent:()=>currentPdf(state),
        onResult:(phase,detail,copied)=>finishPdfAttachment(state,phase,detail,copied),
        existingOnly:true
      });
    if(!result.ok)finishPdfAttachment(state,result.status,result.message);
  }catch(error){
    finishPdfAttachment(state,'error',error.message);
  }
}
function finishPdfAttachment(state,phase,detail,captionCopied=false){
  if(!currentPdf(state)||!state.bridgePending)return;
  state.bridgePending=false;
  state.bridgePhase=phase;
  const error=phase!=='attached'&&phase!=='needs-caption';
  if(phase==='attached'){
    documentMessage(state,'PDF dan nota sedia di WhatsApp. Semak penerima +'+state.record.phone+' dan tekan Send.');
  }else if(phase==='needs-caption'){
    documentMessage(state,captionCopied?
      'Semak lampiran di WhatsApp. Nota telah disalin untuk ditampal pada pratonton PDF sebelum menekan Send.':
      'Semak lampiran di WhatsApp. Gunakan ikon Kongsi untuk salin nota sebelum menekan Send.');
  }else{
    const reason=detail||(phase==='requires-update'?
      'Firefox Bridge belum sedia. Semak versi dalam Firefox dan muat semula tab Admin serta WhatsApp.':
      'Penyediaan WhatsApp belum selesai.');
    if(state.mode==='editor')offerManualWhatsApp(state,reason,true);
    else documentMessage(state,reason+' Gunakan pilihan manual di bawah.',error);
  }
  if(state.mode==='share')showPdfActions(state);
  if(state.mode==='editor')el('intakePdfDirect').disabled=false;
}
async function copyCaption(state,download=false){
  if(!state?.file||!currentPdf(state))return;
  try{
    if(download)downloadPdf(state);
    const copied=navigator.clipboard.writeText(captionFor(state));
    await copied;
    if(currentPdf(state))documentMessage(state,download?
      'PDF dimuat turun dan nota disalin. Dalam tab WhatsApp sedia ada, lampirkan PDF sebagai Dokumen dan tampal nota.':
      'Nota disalin. Tampal pada pratonton PDF dalam WhatsApp.');
  }catch{
    if(currentPdf(state))documentMessage(state,
      (download?'PDF dimuat turun. ':'')+'Salin nota di bawah untuk ditampal dalam WhatsApp: '+captionFor(state));
  }
}
function offerManualWhatsApp(state,reason='',error=false){
  documentMessage(state,(reason?reason+' ':'')+'PDF sedia untuk dilampirkan dalam tab WhatsApp sedia ada.',error);
  const feedback=state.mode==='editor'?status:el('intakeRecordActionStatus');
  const controls=document.createElement('span');
  controls.className='intake-whatsapp-fallback';
  const manual=document.createElement('button');
  manual.type='button';
  manual.className='counter-secondary';
  manual.textContent='Muat Turun PDF + Salin Nota';
  manual.addEventListener('click',()=>copyCaption(state,true));
  controls.append(manual);
  if(/Firefox/i.test(navigator.userAgent)){
    const guide=el('intakePdfBridgeGuide').querySelector('a').cloneNode();
    guide.textContent='Kemas kini Firefox Bridge';
    controls.append(guide);
  }
  feedback.append(controls);
}
async function sharePdf(){
  const state=pdfState;
  const button=el('intakePdfShare');
  if(!state?.file||!currentPdf(state)||button.disabled||state.bridgePending||!nativeFileShare(state.file))return;
  button.disabled=true;
  try{
    await navigator.share({files:[state.file],title:'Service Note',text:captionFor(state)});
    if(currentPdf(state))pdfHelp('Semak penerima +'+state.record.phone+' dan penghantaran dalam WhatsApp.');
  }catch(error){
    if(currentPdf(state)&&error.name!=='AbortError')pdfHelp('Kongsi fail belum berjaya. Muat turun PDF dan lampirkan melalui WhatsApp.');
  }finally{if(currentPdf(state))button.disabled=false;}
}
async function directPdf(record){
  if(!record?.details||pdfState?.bridgePending)return;
  const state={record,account:user,mode:'editor'};
  pdfState=state;
  el('intakePdfDirect').disabled=true;
  if(await loadPdf(state))await attachPdfInFirefox(state);
  if(!state.bridgePending)el('intakePdfDirect').disabled=false;
}
function presentPdf(state,popup,print){
  const address=URL.createObjectURL(state.file);
  popup.location.replace(address);
  const release=setInterval(()=>{
    if(popup.closed){clearInterval(release);URL.revokeObjectURL(address);}
  },1000);
  if(print)setTimeout(()=>{
    try{popup.focus();popup.print();}
    catch{documentMessage(state,'PDF dibuka. Pilih ikon cetak pada paparan PDF.');}
  },1400);
}
async function runRecordAction(id,kind){
  if(deleting||rowDocumentBusy||pdfState?.bridgePending||(pdfState?.mode==='editor'&&el('intakePdfDirect').disabled))return;
  if(kind==='delete'){await deleteRecords([id]);return;}
  if(kind==='edit'){await openNote(id);return;}
  let popup;
  if(kind==='service-note'||kind==='print'){
    popup=window.open('about:blank','_blank');
    if(!popup){recordMessage('Benarkan tetingkap timbul untuk membuka PDF.',true);return;}
    popup.opener=null;
    popup.document.body.textContent='Menyediakan PDF Service Note…';
  }
  rowDocumentBusy=true;
  recordMessage('Membuka Service Note…');
  try{
    const row=await request({id});
    if(kind==='whatsapp'){
      const whatsapp=window.AZOBSSCustomerWhatsApp1542;
      const address=whatsapp?.url(row.phone);
      if(!address)throw new Error('Nombor WhatsApp pelanggan tidak sah.');
      recordMessage();
      await whatsapp.openURL(address,{navigateOnly:true});
      return;
    }
    if(!row.details)throw new Error('Simpan Service Note dahulu untuk menyediakan PDF.');
    if(kind==='share'){recordMessage();await openShare(row);return;}
    const state={record:row,account:user,mode:'list'};
    pdfState=state;
    if(await loadPdf(state)){
      if(!popup.closed)presentPdf(state,popup,kind==='print');
      recordMessage();
    }else popup.close();
  }catch(error){
    popup?.close();
    if(user)recordMessage(error.message,true);
  }finally{rowDocumentBusy=false;}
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
  window.AZPhone.set(el('notePhone'),'+'+row.phone);
  el('noteEmail').value=row.email||'';
  contactDirty=false;
  updateContactActions();
}
async function saveContact(event){
  event.preventDefault();
  if(!active||!contactDirty||savingContact||saving)return;
  const record=active;
  const data={...Object.fromEntries(new FormData(contactForm)),phone:window.AZPhone.read(el('notePhone')),revision:record.revision};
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
  clearTimeout(searchTimer);
  resetRecordSearch();
  searchForm.reset();
  contactForm.reset();
  contactMessage();
  el('intakeSearchStatus').textContent='';
  pageSize.selectedIndex=0;
  shownPageSize=pageSize.value;
  updatePagination();
  recordMessage();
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
previousPage.onclick=()=>moveRecordPage(recordPage-1);
nextPage.onclick=()=>moveRecordPage(recordPage+1);
pageSize.onchange=()=>{
  if(recordSearch&&!loadingRecords&&!deleting){
    recordMessage();
    showRecordPage(1);
  }
};
searchForm.addEventListener('submit',event=>{
  event.preventDefault();
  refreshRecords();
});
searchForm.addEventListener('input',()=>{
  clearTimeout(searchTimer);
  resetRecordSearch();
  recordMessage();
  searchFeedback.textContent='Mencari Service Note…';
  searchFeedback.removeAttribute('data-error');
  searchTimer=setTimeout(()=>{if(user)refreshRecords();},220);
});
searchForm.addEventListener('reset',()=>setTimeout(()=>{if(user)refreshRecords();},0));
contactForm.addEventListener('input',()=>{
  if(!active)return;
  contactDirty=el('noteCustomer').value.trim()!==active.name||
    el('notePhone').value.trim()!==window.AZPhone.display('+'+active.phone)||el('noteEmail').value.trim()!==(active.email||'');
  updateContactActions();
  showShare(active);
  contactMessage(contactDirty?'Simpan perubahan sebelum membuka dokumen atau menyediakan PDF.':'');
});
contactForm.addEventListener('submit',saveContact);
el('intakeAccessRetry').onclick=checkAccess;
el('intakePdfDirect').onclick=()=>{if(!dirty&&!contactDirty)directPdf(active);};
el('intakePdfRetry').onclick=()=>{if(shareRecord)openShare(shareRecord).catch(error=>pdfHelp(error.message));};
el('intakePdfClose').onclick=closePdfDialog;
shareDialog.addEventListener('close',()=>{if(pdfState?.mode==='share')pdfState=null;shareRecord=null;});
el('intakePdfBridge').onclick=()=>attachPdfInFirefox(pdfState);
el('intakeCopyCaption').onclick=()=>copyCaption(pdfState);
el('intakeWhatsApp').onclick=()=>copyCaption(pdfState,true);
manualForm.addEventListener('submit',submitManual);
el('intakePdfShare').onclick=sharePdf;
el('intakePdfDownload').onclick=()=>downloadPdf();
el('intakePdfPrint').onclick=()=>{
  const state=pdfState;
  if(!state?.file||!currentPdf(state))return;
  const popup=window.open('about:blank','_blank');
  if(!popup){pdfHelp('Benarkan tetingkap timbul untuk mencetak PDF.');return;}
  popup.opener=null;
  presentPdf(state,popup,true);
};
deleteSelected.innerHTML=actionIcon('delete');
deleteSelected.onclick=()=>deleteRecords([...selectedRecords]);
selectAll.onchange=()=>{
  selectedRecords.clear();
  if(selectAll.checked)for(const box of recordsList.querySelectorAll('input[data-select-note]'))selectedRecords.add(box.value);
  selectionChanged();
};
recordsList.addEventListener('change',event=>{
  const box=event.target.closest('input[data-select-note]');
  if(!box)return;
  if(box.checked)selectedRecords.add(box.value);
  else selectedRecords.delete(box.value);
  selectionChanged();
});
recordsList.onclick=event=>{
  const action=event.target.closest('[data-intake-action]');
  if(action){runRecordAction(action.closest('li').dataset.id,action.dataset.intakeAction);return;}
  const button=event.target.closest('[data-note-id]');
  if(button)runRecordAction(button.dataset.noteId,'edit');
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

