import {
  observeCounterAdmin,saveCounterDocument,calculateCounterSale,createDocumentFile,
  createDocumentTemporary,documentShareText,normalizeWhatsAppPhone
} from './azobss-admin-sales-receipts.js?v=1897';

const byId=id=>document.getElementById(id);
const form=byId('counterForm');
const fields=byId('counterFields');
const itemBox=byId('counterItems');
const preview=byId('counterCustomer');
const saveButton=byId('counterSave');
const whatsapp=byId('counterWhatsApp');
const money=value=>'RM'+Number(value).toLocaleString('en-MY',{minimumFractionDigits:2,maximumFractionDigits:2});
const quantity=value=>Number(value).toLocaleString('en-MY',{maximumFractionDigits:2});
const localDate=new Intl.DateTimeFormat('ms-MY',{dateStyle:'medium',timeZone:'Asia/Kuala_Lumpur'});
const actionIds=['counterDownload','counterPrint','counterShare'];
let user,attempt,saved,dirty=false,busy=false,accessUnsubscribe;

function status(message='',error=false){
  const node=byId('counterStatus');
  node.textContent=message;
  node.toggleAttribute('data-error',error);
}

function addItem(focus=false){
  if(itemBox.children.length>=100)return;
  const row=byId('counterItemTemplate').content.firstElementChild.cloneNode(true);
  itemBox.appendChild(row);
  syncItems();
  if(focus)row.querySelector('[name=itemName]').focus();
}

function syncItems(){
  const rows=Array.from(itemBox.children);
  byId('counterAdd').disabled=rows.length>=100;
  rows.forEach((row,index)=>{
    const remove=row.querySelector('.counter-remove');
    remove.disabled=rows.length===1;
    remove.setAttribute('aria-label','Buang item '+(index+1));
  });
}

function readDraft(){
  const text=name=>form.elements.namedItem(name).value.trim();
  const items=Array.from(itemBox.children,row=>{
    const read=name=>row.querySelector('[name='+name+']').value.trim();
    return {name:read('itemName'),category:read('itemCategory'),qty:Number(read('qty')),unitPrice:Number(read('unitPrice'))};
  });
  return {kind:text('kind'),dueDate:text('dueDate'),paymentMethod:text('paymentMethod'),customerName:text('customerName'),
    customerPhone:window.AZPhone.read(form.elements.namedItem('customerPhone')),customerEmail:text('customerEmail'),customerAddress:text('customerAddress'),
    notes:text('notes'),discount:Number(text('discount')),shippingCharge:Number(text('shippingCharge')),items};
}

function validDraft(){
  if(!form.reportValidity())return null;
  const draft=readDraft();
  if(!draft.customerName||draft.items.some(item=>!item.name)){
    status('Isi nama pelanggan dan perihal setiap item.',true);
    return null;
  }
  if(draft.kind==='invoice'&&calculateCounterSale(draft.items,draft).gross<=0){
    status('Jumlah invois mesti melebihi RM0.00.',true);
    return null;
  }
  return draft;
}

function syncDraft(){
  const draft=readDraft();
  const isInvoice=draft.kind==='invoice';
  byId('counterTitle').textContent=isInvoice?'Invois':'Sebut harga';
  byId('counterDateLabel').textContent=isInvoice?'Tarikh akhir bayaran':'Sah sehingga';
  byId('counterPayment').hidden=!isInvoice;
  byId('counterTotal').textContent=money(calculateCounterSale(draft.items,draft).gross);
  saveButton.textContent=isInvoice?'Simpan Invois':'Simpan Sebut Harga';
}

function closePreview(){
  if(document.fullscreenElement===preview)document.exitFullscreen().catch(()=>{});
  if(preview.open)preview.close();
}

function reset(){
  closePreview();
  saved=null;attempt=null;dirty=false;busy=false;
  form.reset();
  fields.disabled=false;
  itemBox.replaceChildren();
  addItem();
  for(const id of actionIds){byId(id).hidden=true;byId(id).disabled=false;}
  byId('counterPreview').disabled=false;
  byId('counterNew').disabled=false;
  whatsapp.hidden=true;whatsapp.removeAttribute('href');
  saveButton.hidden=false;saveButton.disabled=false;
  byId('counterDocumentNo').textContent='';
  status();
  syncDraft();
}

function openPreview({fullscreen=true}={}){
  if(!user||busy)return false;
  const draft=attempt?.draft||validDraft();
  if(!draft)return false;
  const totals=saved||calculateCounterSale(draft.items,draft);
  const isInvoice=draft.kind==='invoice';
  const put=(id,value)=>{byId(id).textContent=value;};
  put('counterPreviewTitle',isInvoice?'Invois':'Sebut harga');
  put('previewReference',saved?.documentNo||'Draf untuk semakan');
  put('previewCustomer',draft.customerName);
  byId('previewDateRow').hidden=!draft.dueDate;
  put('previewDateLabel',isInvoice?'Tarikh akhir bayaran':'Sah sehingga');
  put('previewDate',draft.dueDate?localDate.format(new Date(draft.dueDate+'T00:00:00+08:00')):'');
  const rows=totals.items.map(item=>{
    const tr=document.createElement('tr');
    for(const value of [item.name,quantity(item.qty),money(item.unitPrice),money(item.qty*item.unitPrice)]){
      const td=document.createElement('td');
      td.textContent=value;
      tr.append(td);
    }
    return tr;
  });
  byId('previewItems').replaceChildren(...rows);
  put('previewSubtotal',money(totals.subtotal));
  byId('previewDiscountRow').hidden=totals.discount<=0;
  byId('previewShippingRow').hidden=totals.shippingCharge<=0;
  put('previewDiscount','−'+money(totals.discount));
  put('previewShipping',money(totals.shippingCharge));
  put('previewTotalLabel',isInvoice?'Jumlah perlu dibayar':'Jumlah sebut harga');
  put('previewTotal',money(totals.gross));
  put('previewNotes',draft.notes);
  if(!preview.open)preview.showModal();
  preview.scrollTop=0;
  if(fullscreen)preview.requestFullscreen?.().catch(()=>{});
  return true;
}

async function save(event){
  event.preventDefault();
  if(!user||busy||saved)return;
  if(!attempt){
    const draft=validDraft();
    if(!draft)return;
    attempt={id:'counter_'+crypto.randomUUID(),dateMs:Date.now(),draft};
  }
  const operation=attempt;
  busy=true;
  fields.disabled=true;
  saveButton.disabled=true;
  byId('counterNew').disabled=true;
  byId('counterPreview').disabled=true;
  status('Menyimpan dokumen…');
  saveButton.textContent='Menyimpan…';
  try{
    const row=await saveCounterDocument(user,operation.draft,operation);
    if(attempt!==operation)return;
    saved=row;
    dirty=false;
    saveButton.hidden=true;
    byId('counterDocumentNo').textContent=row.documentNo;
    for(const id of actionIds)byId(id).hidden=false;
    status('Dokumen disimpan dalam Sales & Receipts. Kos dalaman boleh diisi di Sales Records.');
  }catch(error){
    if(attempt!==operation)return;
    console.error('Counter document save failed',error);
    saveButton.textContent='Cuba Simpan Lagi';
    status('Simpanan belum dapat disahkan. Cuba lagi untuk menyambung dokumen yang sama.',true);
  }finally{
    if(attempt===operation){
      busy=false;
      saveButton.disabled=false;
      byId('counterNew').disabled=false;
      byId('counterPreview').disabled=false;
    }
  }
}

async function pdfAction(button,share=false){
  if(!user||!saved||button.disabled)return;
  const row=saved;
  const kind=attempt.draft.kind;
  button.disabled=true;
  status(share?'Menyediakan pautan PDF…':'Menyediakan PDF…');
  try{
    if(share){
      const temporary=await createDocumentTemporary(row,kind);
      if(row!==saved)return;
      const phone=normalizeWhatsAppPhone(row.customerPhone);
      const url=new URL(phone,'https://wa.me/');
      url.searchParams.set('text',[documentShareText(row,kind),temporary.viewUrl].join('\n\n'));
      whatsapp.href=url.href;
      whatsapp.hidden=false;
      whatsapp.focus();
      status('Pautan PDF sedia. Buka WhatsApp dan semak penerima sebelum hantar.');
    }else{
      const file=await createDocumentFile(row,kind);
      if(row!==saved)return;
      const url=URL.createObjectURL(file);
      const link=document.createElement('a');
      link.href=url;link.download=file.name;
      document.body.append(link);
      link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      status('PDF sedia dimuat turun.');
    }
  }catch(error){
    if(row!==saved)return;
    console.error('Counter document output failed',error);
    status(share?'Pautan belum dapat disediakan. Cuba lagi atau muat turun PDF untuk dikongsi.':'PDF belum dapat disediakan. Cuba lagi.',true);
  }finally{button.disabled=false;}
}

function print(){
  if(!saved||!openPreview({fullscreen:false}))return;
  document.body.classList.add('counter-printing');
  requestAnimationFrame(()=>window.print());
}

function startAccessCheck(){
  accessUnsubscribe?.();
  accessUnsubscribe=observeCounterAdmin(result=>{
    const ready=result.state==='ready';
    if(!ready&&user)reset();
    user=result.user;
    byId('counterApp').hidden=!ready;
    byId('counterAdminLink').hidden=!ready;
    byId('counterServiceLink').hidden=!ready;
    byId('counterAccess').hidden=ready;
    byId('counterLogin').hidden=!['signed-out','denied'].includes(result.state);
    byId('counterRetryAccess').hidden=result.state!=='unavailable';
    byId('counterAccessMessage').textContent={
      checking:'Menyemak akses admin…','signed-out':'Log masuk dengan akaun admin untuk membuka Mod Kaunter.',
      denied:'Mod Kaunter hanya untuk admin.',unavailable:'Akses admin belum dapat disahkan. Cuba lagi.'
    }[result.state]||'';
  });
}

form.addEventListener('input',()=>{dirty=true;syncDraft();});
form.addEventListener('change',()=>{dirty=true;syncDraft();});
form.addEventListener('submit',save);
itemBox.addEventListener('click',event=>{
  const remove=event.target.closest('.counter-remove');
  if(!remove||fields.disabled||itemBox.children.length<=1)return;
  remove.closest('.counter-item').remove();
  dirty=true;
  syncItems();
  syncDraft();
});
byId('counterAdd').onclick=()=>{dirty=true;addItem(true);};
byId('counterPreview').onclick=()=>openPreview();
byId('counterClosePreview').onclick=closePreview;
preview.addEventListener('close',()=>{byId('previewItems').replaceChildren();byId('previewCustomer').textContent='';byId('previewNotes').textContent='';document.body.classList.remove('counter-printing');});
window.addEventListener('afterprint',()=>document.body.classList.remove('counter-printing'));
byId('counterDownload').onclick=event=>pdfAction(event.currentTarget);
byId('counterShare').onclick=event=>pdfAction(event.currentTarget,true);
byId('counterPrint').onclick=print;
byId('counterNew').onclick=()=>{
  if(!busy&&(!dirty||confirm('Buang draf semasa dan buka dokumen baharu?'))){
    reset();form.elements.namedItem('customerName').focus();
  }
};
byId('counterRetryAccess').onclick=startAccessCheck;
window.addEventListener('beforeunload',event=>{
  if(dirty){event.preventDefault();event.returnValue='';}
});
reset();
startAccessCheck();
