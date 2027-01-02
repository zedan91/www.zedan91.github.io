import { canCreatePO } from '/assets/js/azobss-po-v1741.mjs';
import { shippingDirectory, refForLedger, readShipmentStatuses, shipmentLabels, shipmentRefKey, isPickupSale } from '/assets/js/azobss-admin-shipping-labels-v1799.js?v=1908';
/* AZOBSS PATCH 1064: Manual Invoice registered-customer autocomplete + existing safe website invoice/receipt overrides */
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';
import { getFirestore, collection, doc, documentId, where, orderBy, startAfter, getDocs, getDocFromServer, addDoc, setDoc, updateDoc, deleteDoc, query, limit, serverTimestamp, runTransaction } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js';

const firebaseConfig={apiKey:'AIzaSyDuf03esBSpddXAOwuP-uOmHVRp54pZyr8',authDomain:'azobss.firebaseapp.com',projectId:'azobss',storageBucket:'azobss.firebasestorage.app',messagingSenderId:'159277716405',appId:'1:159277716405:web:17d8924b6b6380e2b77ffc'};
const app=getApps().length?getApps()[0]:initializeApp(firebaseConfig);
const auth=getAuth(app);
const db=getFirestore(app);
const BACKEND='https://azobss-backend.onrender.com';
const MANUAL_SOURCE='admin-manual-sale';
const RECEIPT_DELIVERY_STATE_SOURCE='admin-receipt-delivery-state';
const AUTO_INVOICE_EDIT_SOURCE='admin-auto-invoice-edit';
let PAGE_SIZE=10;
const FIRESTORE_LIST_LIMIT=300;
const LOAD_CACHE_MS=60*1000;
const AUTO_PAYMENT_REFRESH_MS=5*60*1000;
const DEFAULT_MANUAL_TOYYIBPAY_FEE_RM=1;
const MAYBANK_PAYMENT_ACCOUNTS=new Set(['maybank-azobss','maybank-ahmad']);
const BANK_PAYMENT_METHODS=new Set(['maybank','bank transfer','qr payment','duitnow','duitnow qr','duitnow qr bank transfer']);
window.__azSalesReceiptsModuleVersion=1380;

let manualRows=[];
let websiteRows=[];
let visibleRows=[];
let parcelStatuses=new Map(),parcelRefresh=null,parcelStatusLoad='idle';
function parcelStatus(row){
 if(isPickupSale(row))return {state:'pickup'};
 const ref=refForLedger(row);
 return ref?parcelStatuses.get(shipmentRefKey(ref))||{state:'unknown'}:null;
}
function parcelStatusBadge(row){
 const status=parcelStatus(row);if(!status)return '';
 const label=shipmentLabels[status.state]||'Status penghantaran belum tersedia';
 const when=status.dispatchedAtMs?formatDate(status.dispatchedAtMs):'';
 return `<div class="az-sr-parcel-status"><span class="sl-dispatch-state" data-state="${esc(status.state)}">${esc(label)}</span>${when?`<div class="az-sr-subtext">${esc(when)}</div>`:''}</div>`;
}
async function refreshParcelStatuses(){
 const updates=new Map();
 parcelRefresh=updates;
 parcelStatusLoad='loading';
 applyFilters();
 try{
  const statuses=await readShipmentStatuses([...manualRows,...websiteRows].map(refForLedger).filter(Boolean));
  if(parcelRefresh!==updates)return;
  parcelStatuses=new Map([...statuses.map(status=>[shipmentRefKey(status),status]),...updates]);
  parcelStatusLoad='ready';
 }catch(error){
  if(parcelRefresh!==updates)return;
  parcelStatusLoad='failed';
  console.warn('Shipping status could not be loaded:',error.message);
 }
 parcelRefresh=null;
 applyFilters();
}
let currentPage=1;
let editingDocId='';
let editingOriginalStatus='';
let editingInvoiceNo='';
let editingReceiptNo='';
let editingQuotationNo='';
let salesReceiptDocView='all';
let editingSourceBookingId='';
let editingSourceBookingSnapshot=null;
let editingServiceNote=null;
let savingServiceDocument=false;
let editingMode='manual';
let editingWebsiteRowId='';
let editingAutoTargetKey='';
let editingAutoOverrideDocId='';
let loadingPromise=null;
const selectedRowIds=new Set();
let sharePanelContext=null;
let manualReceiptPollTimer=null;
let manualReceiptPollBusy=false;
let lastSuccessfulLoadAt=0;
const toyyibInvoicePromiseById=new Map();
const receiptDeliveryStateByKey=new Map();
const autoInvoiceEditByKey=new Map();

/* PATCH 1064: registered customer lookup for Create Manual Invoice */
const REGISTERED_CUSTOMER_LOOKUP_LIMIT=500;
let registeredCustomerCache=[];
let registeredCustomerLoaded=false;
let registeredCustomerLoadPromise=null;


const el=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const num=v=>{const n=Number(String(v??'').replace(/[^0-9.-]/g,''));return Number.isFinite(n)?n:0};
const money=v=>'RM'+num(v).toLocaleString('en-MY',{minimumFractionDigits:2,maximumFractionDigits:2});
const clampMoney=v=>Math.round(Math.max(0,num(v))*100)/100;
const validCustomerEmail=value=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value||'').trim().toLowerCase());


function registeredCustomerText(value){return String(value??'').trim()}
function registeredCustomerEmail(data={}){
  return registeredCustomerText(data.email||data.authEmail||data.realEmail||data.customerEmail).toLowerCase();
}
function registeredCustomerPhone(data={}){
  return registeredCustomerText(data.phone||data.phoneNumber||data.customerPhone||data.mobile||data.mobileNumber);
}
function registeredCustomerUsername(data={},docId=''){
  return registeredCustomerText(data.username||data.usernameKey||data.userName||data.memberName||docId);
}
function registeredCustomerName(data={},docId=''){
  return registeredCustomerText(
    data.fullName||data.name||data.displayName||data.profileName||data.customerName||
    data.realName||data.username||data.usernameKey||data.email||data.authEmail||docId
  );
}
function normalizeRegisteredCustomer(docSnap){
  const data=docSnap?.data?.()||{};
  const docId=registeredCustomerText(docSnap?.id);
  const name=registeredCustomerName(data,docId);
  const username=registeredCustomerUsername(data,docId);
  const phone=registeredCustomerPhone(data);
  const email=registeredCustomerEmail(data);
  const role=registeredCustomerText(data.role||data.accountRole||data.userRole||data.type);
  const uid=registeredCustomerText(data.uid);
  return {
    docId,name,username,phone:phone||data.whatsapp||data.whatsappNumber,email,role,uid,
    address:customerAddress(data)||data.shippingAddress||data.deliveryAddress,company:data.company||data.companyName,parts:{city:data.city,state:data.state,postcode:data.postcode,country:data.country,...data.shippingAddressParts},
    whatsapp:data.whatsapp,whatsappNumber:data.whatsappNumber,phoneNumber:data.phoneNumber,
    search:[name,username,phone,window.AZPhone.display(phone),email,role,data.displayName,data.fullName,data.realName,data.customerName]
      .map(v=>registeredCustomerText(v).toLowerCase()).filter(Boolean).join(' ')
  };
}
// Continue the original document-ID query only in the contact picker.
let directoryPages=null;
async function readDirectoryPages(name,size,account,visit,after=null){
  for(;;){
    const constraints=after?[startAfter(after),limit(size)]:[limit(size)];
    const snap=await getDocs(query(collection(db,name),...constraints));
    if(auth.currentUser?.uid!==account)throw Error('Sesi admin sudah tamat.');
    if(snap.metadata?.fromCache)throw Error('Direktori luar talian');
    snap.forEach(visit);
    if(snap.size<size)return;
    const next=snap.docs.at(-1);
    if(!next||next.id===after?.id)throw Error('Halaman berulang');
    after=next;
  }
}
async function directorySales(){
  const account=auth.currentUser?.uid;
  if(!account)return [];
  if(!directoryPages||loadingPromise)await loadData();
  const pages=directoryPages;
  if(!pages||pages.account!==account||auth.currentUser?.uid!==account)throw Error('Direktori belum tersedia');
  if(!pages.extra)pages.extra=Promise.all(Object.entries(pages.cursors).map(async([name,after])=>{
    const rows=[];
    if(after)await readDirectoryPages(name,FIRESTORE_LIST_LIMIT,account,d=>{
      const x=d.data()||{};
      if(isAdminTestRecord(x))return;
      if(name==='receipts'){
        if(x.source===MANUAL_SOURCE)rows.push(normalizeManual(d.id,x));
      }else if(!x.historyOnly&&!isManualInvoicePaymentOrder(x)&&!isInternalAutoCheckoutAttempt(x)){
        rows.push(normalizeWebsite(d.id,x,'purchaseLogs'));
      }
    },after);
    return rows;
  })).catch(e=>{pages.extra=null;throw e});
  const extra=await pages.extra;
  if(pages!==directoryPages||auth.currentUser?.uid!==account)return [];
  return [...websiteRows,...manualRows,...extra.flat()].sort((a,b)=>b.saleDateMs-a.saleDateMs);
}
async function loadRegisteredCustomerLookup({force=false}={}){
  if(registeredCustomerLoaded&&!force)return registeredCustomerCache;
  if(registeredCustomerLoadPromise&&!force)return registeredCustomerLoadPromise;
  const account=auth.currentUser?.uid;if(!account)return [];
  registeredCustomerLoadPromise=(async()=>{
    try{
      const rows=[];
      await readDirectoryPages('users',REGISTERED_CUSTOMER_LOOKUP_LIMIT,account,d=>rows.push(normalizeRegisteredCustomer(d)));
      if(auth.currentUser?.uid!==account)return [];
      registeredCustomerCache=rows
        .filter(row=>row.name||row.username||row.phone||row.email)
        .sort((a,b)=>(a.name||a.username).localeCompare(b.name||b.username,undefined,{sensitivity:'base'}));
      registeredCustomerLoaded=true;
      return registeredCustomerCache;
    }catch(error){
      console.warn('Registered customer lookup failed:',error);
      registeredCustomerLoaded=false;
      return [];
    }finally{
      registeredCustomerLoadPromise=null;
    }
  })();
  return registeredCustomerLoadPromise;
}
function hideRegisteredCustomerSuggestions(){document.dispatchEvent(new Event('azobss:close-directory'))}
let commissionStaffMatches=[];
let selectedCommissionStaff=null;
function commissionEligibleRole(role=''){return ['staff','manager','semiadmin'].includes(String(role||'').toLowerCase().replace(/[\s_-]+/g,''))}
function hideCommissionStaffSuggestions(){const box=el('salesReceiptCommissionStaffSuggestions');if(box){box.hidden=true;box.innerHTML=''}commissionStaffMatches=[];}
function renderSelectedCommissionStaff(){const box=el('salesReceiptCommissionStaffSelected');if(!box)return;if(!selectedCommissionStaff){box.textContent='No Staff/Manager selected';return}box.innerHTML=`<span><b>${esc(selectedCommissionStaff.name||selectedCommissionStaff.username)}</b><br>@${esc(selectedCommissionStaff.username)} • ${esc(selectedCommissionStaff.phone||selectedCommissionStaff.email||selectedCommissionStaff.role||'')}</span>`;}
function setCommissionStaff(row){selectedCommissionStaff=row||null;const map={salesReceiptCommissionStaffUsername:row?.username||'',salesReceiptCommissionStaffUid:row?.uid||'',salesReceiptCommissionStaffEmail:row?.email||'',salesReceiptCommissionStaffRole:row?.role||'',salesReceiptCommissionStaffName:row?.name||'',salesReceiptCommissionStaffPhone:row?.phone||''};Object.entries(map).forEach(([id,v])=>{if(el(id))el(id).value=v});if(el('salesReceiptCommissionStaffSearch'))el('salesReceiptCommissionStaffSearch').value=row?(row.name||row.username||''):'';renderSelectedCommissionStaff();hideCommissionStaffSuggestions();}
async function renderCommissionStaffSuggestions(){const input=el('salesReceiptCommissionStaffSearch'),box=el('salesReceiptCommissionStaffSuggestions');if(!input||!box||editingMode!=='manual')return;const q=String(input.value||'').trim().toLowerCase();if(!q){hideCommissionStaffSuggestions();return}if(!registeredCustomerLoaded)await loadRegisteredCustomerLookup();commissionStaffMatches=registeredCustomerCache.filter(r=>commissionEligibleRole(r.role)&&r.search.includes(q)).slice(0,8);box.innerHTML=commissionStaffMatches.length?commissionStaffMatches.map((r,i)=>`<button type="button" class="az-sr-customer-suggestion" data-sr-commission-staff-index="${i}"><b>${esc(r.name||r.username)}</b><span class="az-sr-customer-user">@${esc(r.username||'')}</span><small>${esc([r.phone,r.role,r.email].filter(Boolean).join(' • '))}</small></button>`).join(''):'<div class="az-sr-customer-suggestion-empty">No Staff/Manager found.</div>';box.hidden=false;}
function notify(message,error=false){
  let n=el('azSalesReceiptNotice');
  if(!n){n=document.createElement('div');n.id='azSalesReceiptNotice';n.className='az-sr-notice';document.body.appendChild(n)}
  n.textContent=message;n.classList.toggle('error',!!error);n.hidden=false;
  clearTimeout(notify._t);notify._t=setTimeout(()=>{n.hidden=true},4200);
}
const MY_TIME_ZONE='Asia/Kuala_Lumpur';
function malaysiaDateParts(ms=Date.now()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:MY_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms));
  const out={};parts.forEach(part=>{if(part.type!=='literal')out[part.type]=part.value});return out;
}
function localDateInput(ms=Date.now()){
  const p=malaysiaDateParts(ms);return `${p.year}-${p.month}-${p.day}`;
}
function localDateTimeInput(ms=Date.now()){
  const p=malaysiaDateParts(ms);return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
function malaysiaDateKey(ms=Date.now()){
  const p=malaysiaDateParts(ms);return `${p.year}${p.month}${p.day}`;
}
function parseMalaysiaDateTime(value){
  const m=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/);if(!m)return Date.now();
  const year=Number(m[1]),month=Number(m[2])-1,day=Number(m[3]),hour=Number(m[4]||0),minute=Number(m[5]||0);
  return Date.UTC(year,month,day,hour-8,minute,0,0);
}
function sameMalaysiaDate(a,b){return !!a&&!!b&&malaysiaDateKey(a)===malaysiaDateKey(b)}
function isLegacyArtificialNoon(ms){if(!ms)return false;const p=malaysiaDateParts(ms);return p.hour==='12'&&p.minute==='00'&&p.second==='00'}
function actualManualDateMs(primary,row={}){
  const raw=parseMs(primary);if(!raw)return parseMs(row.createdAtMs||row.createdAt||row.updatedAtMs||row.updatedAt);
  if(num(row.dateTimeVersion)>=739)return raw;
  const created=parseMs(row.createdAtMs||row.createdAt);
  return isLegacyArtificialNoon(raw)&&created&&sameMalaysiaDate(raw,created)?created:raw;
}
function parseMs(v){
  if(!v)return 0;if(typeof v==='number'&&Number.isFinite(v))return v;
  if(v?.toDate){const d=v.toDate();return d?.getTime?.()||0}
  if(typeof v==='object'){if(Number(v.seconds)>0)return Number(v.seconds)*1000;if(Number(v._seconds)>0)return Number(v._seconds)*1000}
  const t=Date.parse(String(v));return Number.isNaN(t)?0:t;
}
function receiptDeliveryKey(row={}){
  const source=String(row.source||'unknown').trim().toLowerCase();
  const sourceName=String(row.sourceName||'').trim().toLowerCase();
  const targetId=String(row.docId||row.id||row.orderId||row.billCode||row.paymentReference||row.receiptNo||row.invoiceNo||'').trim();
  return `${source}:${sourceName}:${targetId}`;
}
function receiptDeliveryStateDocIdFromKey(key=''){
  const text=String(key||'');let hash=2166136261;
  for(let i=0;i<text.length;i++){hash^=text.charCodeAt(i);hash=Math.imul(hash,16777619)}
  const slug=text.replace(/[^a-z0-9_-]+/gi,'_').replace(/^_+|_+$/g,'').slice(0,90)||'receipt';
  return `delivery-${slug}-${(hash>>>0).toString(36)}`;
}
function applyReceiptDeliveryState(row={}){
  const key=receiptDeliveryKey(row);const state=receiptDeliveryStateByKey.get(key);
  if(state){
    // An explicit admin/share state always wins, including Website rows manually marked NOT SENT.
    row.receiptSent=state.receiptSent===true;
    row.receiptSentAtMs=parseMs(state.receiptSentAtMs||state.receiptSentAt);
    row.receiptSentVia=String(state.receiptSentVia||'');
    row.receiptDeliveryStateDocId=String(state._docId||receiptDeliveryStateDocIdFromKey(key));
  }else{
    // Website purchases deliver their receipt automatically after payment. Manual sales must
    // remain NOT SENT until the admin shares the receipt or marks it as sent.
    const websiteAutoSent=row.source==='website'&&normalizeStatus(row.verifiedStatus||row.status)==='paid';
    row.receiptSent=websiteAutoSent;
    row.receiptSentAtMs=websiteAutoSent?(parseMs(row.paidAtMs||row.paymentPaidAtMs||row.saleDateMs)||0):0;
    row.receiptSentVia=websiteAutoSent?'website-auto-receipt':'';
    row.receiptDeliveryStateDocId=receiptDeliveryStateDocIdFromKey(key);
  }
  return row;
}
function autoInvoiceEditKey(row={}){
  return String(websiteDedupKey(row)||'').trim().toLowerCase();
}
function stableAutoEditHash(text=''){
  let h=2166136261>>>0;for(const ch of String(text)){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)>>>0}return h.toString(36);
}
function autoInvoiceEditDocIdFromKey(key=''){
  const text=String(key||'').trim().toLowerCase();const slug=text.replace(/[^a-z0-9_-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,60)||'website';
  return `auto_edit_${slug}_${stableAutoEditHash(text)}`;
}
function applyAutoInvoiceEdit(row={}){
  if(row.source!=='website')return row;
  // Preserve the actual payment gateway state before any admin-facing override is applied.
  // These verified fields are display/audit metadata only; the original purchaseLogs/premiumOrders record is never rewritten here.
  row.verifiedStatus=normalizeStatus(row.verifiedStatus||row.status);
  row.verifiedPaymentMethod=String(row.verifiedPaymentMethod||row.paymentMethod||'');
  const key=autoInvoiceEditKey(row);const state=autoInvoiceEditByKey.get(key);if(!state)return row;
  row.autoInvoiceEdited=true;row.autoInvoiceEditDocId=String(state._docId||autoInvoiceEditDocIdFromKey(key));
  row.customerName=String(state.customerName??row.customerName??'Customer');
  row.customerPhone=String(state.customerPhone??row.customerPhone??'');
  row.customerEmail=String(state.customerEmail??row.customerEmail??'');
  row.customerAddress=String(state.customerAddress??row.customerAddress??'');
  row.notes=String(state.notes??row.notes??'');
  row.showDepositTerms=state.showDepositTerms===true;
  if(Array.isArray(state.itemNames)&&state.itemNames.length){
    row.items=(row.items||[]).map((item,index)=>({...item,name:String(state.itemNames[index]??item.name??'Purchase')}));
  }
  const overrideStatus=String(state.statusOverride||'').trim();
  if(overrideStatus){
    const normalizedOverride=normalizeStatus(overrideStatus);
    if(['pending','paid','refunded','cancelled'].includes(normalizedOverride))row.status=normalizedOverride;
  }
  const overrideMethod=String(state.paymentMethodOverride||'').trim();
  if(overrideMethod)row.paymentMethod=overrideMethod;
  if(Object.hasOwn(state,'salesFilterMaybankAccount'))row.salesFilterMaybankAccount=MAYBANK_PAYMENT_ACCOUNTS.has(state.salesFilterMaybankAccount)?state.salesFilterMaybankAccount:'';
  row.adminStatusOverride=normalizeStatus(row.status)!==normalizeStatus(row.verifiedStatus);
  row.adminPaymentMethodOverride=String(row.paymentMethod||'').trim().toLowerCase()!==String(row.verifiedPaymentMethod||'').trim().toLowerCase();
  return row;
}
function receiptDeliveryBadge(row={}){
  if(normalizeStatus(row.status)!=='paid')return '';
  if(row.receiptSent===true){
    const sentAt=row.receiptSentAtMs?formatDate(row.receiptSentAtMs):'';
    const title=sentAt?`Receipt sent • ${sentAt}`:'Receipt sent';
    return `<div class="az-sr-delivery-badge sent" title="${esc(title)}">✓ RECEIPT SENT</div>`;
  }
  return '<div class="az-sr-delivery-badge not-sent" title="Paid, but the receipt has not been sent yet"><span class="az-sr-delivery-line">! RECEIPT</span><span class="az-sr-delivery-line">NOT SENT</span></div>';
}
async function setReceiptDeliveryState(row,sent,via='manual-toggle',button=null,{silent=false}={}){
  if(!row||normalizeStatus(row.status)!=='paid')return false;
  if(button){button.disabled=true;button.classList.add('busy')}
  try{
    const user=await waitForUser();if(!user)throw new Error('Admin login not ready. Please sign in again.');
    const targetKey=receiptDeliveryKey(row);if(!targetKey)throw new Error('Receipt record ID is missing.');
    const stateDocId=String(row.receiptDeliveryStateDocId||receiptDeliveryStateDocIdFromKey(targetKey));
    const now=Date.now();
    const payload={
      uid:user.uid,
      source:RECEIPT_DELIVERY_STATE_SOURCE,
      targetKey,
      targetSource:String(row.source||''),
      targetSourceName:String(row.sourceName||''),
      targetDocId:String(row.docId||row.id||''),
      documentNo:currentDocumentNo(row),
      customerName:String(row.customerName||''),
      receiptSent:sent===true,
      receiptSentAt:sent===true?serverTimestamp():null,
      receiptSentAtMs:sent===true?now:0,
      receiptSentVia:sent===true?String(via||'manual-toggle'):'',
      updatedAt:serverTimestamp(),
      updatedAtMs:now
    };
    await setDoc(doc(db,'receipts',stateDocId),payload,{merge:true});
    const state={...payload,_docId:stateDocId,receiptSentAtMs:payload.receiptSentAtMs};
    receiptDeliveryStateByKey.set(targetKey,state);
    row.receiptSent=payload.receiptSent;row.receiptSentAtMs=payload.receiptSentAtMs;row.receiptSentVia=payload.receiptSentVia;row.receiptDeliveryStateDocId=stateDocId;
    const cached=findRow(row.id);if(cached&&cached!==row){cached.receiptSent=row.receiptSent;cached.receiptSentAtMs=row.receiptSentAtMs;cached.receiptSentVia=row.receiptSentVia;cached.receiptDeliveryStateDocId=stateDocId}
    renderTable();
    if(!silent)notify(sent?'Receipt marked as SENT.':'Receipt marked as NOT SENT.');
    return true;
  }catch(error){console.error(error);if(!silent)notify('Could not update receipt sent status: '+(error?.message||error),true);return false}
  finally{if(button){button.disabled=false;button.classList.remove('busy')}}
}
async function autoMarkSharedReceipt(context,via){
  if(!context||context.mode!=='single'||documentType(context.type)!=='receipt'||normalizeStatus(context.row?.status)!=='paid'||context.row.receiptSent===true)return false;
  return setReceiptDeliveryState(context.row,true,via,null,{silent:true});
}

function rowDateMs(x={}){
  for(const v of [x.saleDateMs,x.paidAtMs,x.paymentPaidAtMs,x.createdAtMs,x.updatedAtMs,x.paidAt,x.paymentDate,x.createdAt,x.date,x.timestamp]){const ms=parseMs(v);if(ms)return ms}
  return 0;
}
function formatDate(ms){if(!ms)return '-';try{return new Date(ms).toLocaleString('en-MY',{timeZone:MY_TIME_ZONE,dateStyle:'medium',timeStyle:'short'})}catch(_e){return new Date(ms).toLocaleString('en-MY',{timeZone:MY_TIME_ZONE})}}
function normalizeStatus(v,paidFlag=false){
  const s=String(v||'').trim().toLowerCase();
  if(['quote-draft','quotation-draft','draft-quotation','draft'].includes(s))return 'quote-draft';
  if(['quote-sent','quotation-sent'].includes(s))return 'quote-sent';
  if(['quote-accepted','quotation-accepted','accepted-quotation'].includes(s))return 'quote-accepted';
  if(['quote-rejected','quotation-rejected','rejected-quotation'].includes(s))return 'quote-rejected';
  if(['quote-expired','quotation-expired'].includes(s))return 'quote-expired';
  // v1070: partial payment / 50% deposit remains an Invoice, not a full Paid receipt.
  if(
    s==='deposit-paid'||s==='deposit_50_paid'||s==='deposit50paid'||
    s==='50%-deposit-paid'||s==='50% deposit paid'||
    (s.includes('deposit')&&s.includes('paid'))
  )return 'deposit-paid';
  if((paidFlag&&!s)||['paid','verified','success','successful','completed','complete','approved','confirmed','settled'].includes(s))return 'paid';
  if(s.includes('refund'))return 'refunded';
  if(s.includes('cancel')||['void','aborted'].includes(s))return 'cancelled';
  if(s.includes('fail')||s.includes('reject')||s.includes('declin')||s.includes('error')||s.includes('expired'))return 'failed';
  return 'pending';
}
function isQuotationStatus(value){return normalizeStatus(value).startsWith('quote-')}
function documentKindForStatus(value){
  const status=normalizeStatus(value);
  if(status.startsWith('quote-'))return 'quotation';
  return status==='paid'||status==='refunded'?'receipt':'invoice';
}

function isRecognizedPayment(value){return normalizeStatus(value)==='paid'}
function deriveInvoiceNo(value){
  const source=String(value||'').trim();if(!source)return '';
  if(/^AZI-/i.test(source)||/^INV-/i.test(source))return source;
  if(/^AZR-/i.test(source))return source.replace(/^AZR-/i,'AZI-');
  return 'INV-'+source;
}
function deriveQuotationNo(value){
  const source=String(value||'').trim();if(!source)return '';
  if(/^AZQ-/i.test(source))return source;
  if(/^AZ[IR]-/i.test(source))return source.replace(/^AZ[IR]-/i,'AZQ-');
  return 'AZQ-'+source.replace(/^(INV-|RCP-)/i,'');
}
function deriveReceiptNo(value){
  const source=String(value||'').trim();if(!source)return '';
  if(/^AZR-/i.test(source))return source;
  if(/^AZI-/i.test(source))return source.replace(/^AZI-/i,'AZR-');
  if(/^INV-/i.test(source))return source.replace(/^INV-/i,'RCP-');
  return source;
}
function invoiceNoForRow(row={}){
  const explicit=String(row.invoiceNo||'').trim();if(explicit)return explicit;
  const stored=String(row.documentNo||'').trim();if(documentKindForStatus(row.status)==='invoice'&&stored)return deriveInvoiceNo(stored);
  return deriveInvoiceNo(row.receiptNo||row.orderId||row.paymentOrderId||row.billCode||row.paymentReference||row.id||'');
}
function receiptNoForRow(row={}){
  const explicit=String(row.receiptNo||'').trim();if(explicit&&!/^AZI-/i.test(explicit)&&!/^INV-/i.test(explicit))return explicit;
  const stored=String(row.documentNo||'').trim();if(documentKindForStatus(row.status)==='receipt'&&stored)return deriveReceiptNo(stored);
  return deriveReceiptNo(row.invoiceNo||explicit||row.orderId||row.paymentOrderId||row.billCode||row.paymentReference||row.id||'');
}
function quotationNoForRow(row={}){const explicit=String(row.quotationNo||'').trim();if(explicit)return explicit;return deriveQuotationNo(row.documentNo||row.invoiceNo||row.receiptNo||row.id||'')}
function currentDocumentNo(row={}){const kind=documentKindForStatus(row.status);return kind==='quotation'?quotationNoForRow(row):(kind==='receipt'?receiptNoForRow(row):invoiceNoForRow(row))}
function currentDocumentDateMs(row={}){const kind=documentKindForStatus(row.status);const receipt=kind==='receipt';const primary=receipt?(parseMs(row.paidAtMs||row.paymentPaidAtMs||row.paidAt)||num(row.saleDateMs)||rowDateMs(row)):(kind==='quotation'?(parseMs(row.quotationDateMs)||num(row.saleDateMs)||rowDateMs(row)):(parseMs(row.invoiceDateMs)||num(row.saleDateMs)||rowDateMs(row)));return row.source==='manual'?actualManualDateMs(primary,row):primary}
function depositPercent(row={}){return normalizeStatus(row.status)==='deposit-paid'?50:0}
function depositAmount(row={}){
  if(normalizeStatus(row.status)!=='deposit-paid')return 0;
  const stored=clampMoney(row.depositAmount);
  return stored>0?Math.min(stored,clampMoney(row.gross)):clampMoney(num(row.gross)*0.5);
}
function receivedAmount(row={}){
  const status=normalizeStatus(row.status);
  const gross=clampMoney(row.gross);
  if(status==='paid')return gross;
  if(status==='deposit-paid')return depositAmount(row);
  // v1461: allow arbitrary partial payments while the record remains an Invoice.
  const stored=clampMoney(row.paidGross||row.amountReceived||row.partialPaymentAmount);
  return Math.min(gross,stored);
}
function outstandingAmount(row={}){
  return clampMoney(Math.max(0,num(row.gross)-receivedAmount(row)));
}
function recognizedGross(row={}){return isRecognizedPayment(row.status)?num(row.gross):0}
function recognizedCosts(row={}){return isRecognizedPayment(row.status)?num(row.totalCost):0}
function recognizedProfit(row={}){return isRecognizedPayment(row.status)?num(row.profit):0}
function detectCategory(x={}){
  const product=x.product||{};
  const hay=[x.category,x.productCategory,x.productType,x.type,x.source,x.sourcePage,x.productName,x.productTitle,x.itemName,x.title,x.name,x.filename,x.productId,x.softwareId,x.cadId,product.category,product.type,product.name,product.title].map(v=>String(v||'').toLowerCase()).join(' ');
  if(/computer|komputer|desktop|laptop|notebook|monitor|printer|scanner|ram|memory|ssd|hdd|nvme|gpu|graphic card|graphics card|cpu|processor|motherboard|mainboard|keyboard|mouse|adapter|charger|battery|bateri|router|switch|network|networking|nas|server|hardware|pc\b/.test(hay))return 'computer-it';
  if(/brownie|food|makanan|physical|barang fizikal/.test(hay))return 'physical';
  if(/service|servis|repair|format|clone|cleaning|installation/.test(hay))return 'service';
  if(/pa\s*[/+-]?\s*bm|pabm|pelan akui|kadaster|jupem|batu sempadan/.test(hay))return 'pabm';
  if(/cad|autocad|lisp|vlx|dwg/.test(hay))return 'cad';
  if(/software|license|lesen|installer|download/.test(hay))return 'software';
  return 'other';
}
function categoryLabel(v){return ({physical:'Hardware','computer-it':'Computer & IT',software:'Software',service:'Service',cad:'CAD Tools',pabm:'PA/BM',mixed:'Mixed',other:'Other'})[v]||'Other'}
function extractAmount(x={}){
  for(const k of ['amount','saleAmount','total','totalAmount','price','paymentAmount','amountValue']){const n=num(x[k]);if(n>0)return n}
  const sen=num(x.amountSen||x.paymentAmountSen);return sen>0?sen/100:0;
}
function extractCost(x,keys){for(const k of keys){const n=num(x?.[k]);if(n>0)return n}return 0}
function normalizeJupemType(raw){
  const value=String(raw||'').trim().toUpperCase().replace(/[\s-]+/g,'_');
  if(['PA','PELAN_AKUI'].includes(value))return 'PA';
  if(['BM','BATU_ARAS','BATU_TANDA_ARAS'].includes(value))return 'BM';
  if(['SBM','STESEN_BATU_ARAS','STESEN_TANDA_ARAS'].includes(value))return 'SBM';
  if(['GPS','STESEN_GPS'].includes(value))return 'GPS';
  if(['SYIT_PIAWAI','SYIT_PIAWAI_(GAMBAR)','SYIT_PIAWAI_GAMBAR','LEMBAR_PIAWAI'].includes(value))return 'SYIT_PIAWAI';
  if(['NDCDB_C3','LOT_KADASTER_BERDIGIT_C3'].includes(value))return 'NDCDB_C3';
  if(['NDCDB','LOT_KADASTER_BERDIGIT','KADASTER'].includes(value))return 'NDCDB';
  return '';
}
function jupemTypeLabel(type){
  return ({PA:'Pelan Akui',BM:'BM',SBM:'SBM',GPS:'GPS',SYIT_PIAWAI:'Syit Piawai',NDCDB:'Lot Kadaster Berdigit',NDCDB_C3:'Lot Kadaster Berdigit C3'})[type]||'';
}

function jupemStateDisplay(raw){
  const state=String(raw||'').trim().toUpperCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
  if(!state)return '';
  const aliases={
    'WILAYAH PERSEKUTUAN KUALA LUMPUR':'WPKL',
    'WP KUALA LUMPUR':'WPKL',
    'KUALA LUMPUR':'WPKL',
    'WPKL':'WPKL',
    'WILAYAH PERSEKUTUAN PUTRAJAYA':'WP Putrajaya',
    'WP PUTRAJAYA':'WP Putrajaya',
    'WILAYAH PERSEKUTUAN LABUAN':'WP Labuan',
    'WP LABUAN':'WP Labuan'
  };
  if(aliases[state])return aliases[state];
  return state.toLowerCase().replace(/\b[a-z]/g,c=>c.toUpperCase());
}

function jupemStateAbbr(raw){
  const state=String(raw||'').trim().toUpperCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
  if(!state)return '';
  const map={
    'SELANGOR':'SGR','KELANTAN':'KTN','PAHANG':'PHG','JOHOR':'JHR','PERAK':'PRK',
    'KEDAH':'KDH','PERLIS':'PLS','TERENGGANU':'TRG','NEGERI SEMBILAN':'NSN',
    'MELAKA':'MLK','MALACCA':'MLK','PULAU PINANG':'PNG','PENANG':'PNG',
    'SABAH':'SBH','SARAWAK':'SWK',
    'WILAYAH PERSEKUTUAN KUALA LUMPUR':'WPKL','WP KUALA LUMPUR':'WPKL','KUALA LUMPUR':'WPKL','WPKL':'WPKL',
    'WILAYAH PERSEKUTUAN PUTRAJAYA':'WPPJ','WP PUTRAJAYA':'WPPJ','PUTRAJAYA':'WPPJ',
    'WILAYAH PERSEKUTUAN LABUAN':'WPL','WP LABUAN':'WPL','LABUAN':'WPL'
  };
  return map[state]||state.replace(/\s+/g,'');
}
function compactJupemItemName(raw={}){
  const type=normalizeJupemType(raw.productType||raw.product||raw.type||raw.itemType||raw.documentType||raw.category);
  if(!type)return '';
  let code=jupemItemCode(raw);
  const state=jupemStateAbbr(raw.negeri||raw.state||raw.stateName);
  let label='';
  if(type==='PA'){
    code=code.replace(/^PA\s*/i,'').replace(/\.TIF$/i,'').trim();
    label=code?`PA${code}`:'PA';
  }else if(type==='BM'){
    code=code.replace(/^BM\s*/i,'').trim();
    label=`BM${code?` ${code}`:''}`;
  }else if(type==='SBM'){
    code=code.replace(/^SBM\s*/i,'').trim();
    label=`SBM${code?` ${code}`:''}`;
  }else if(type==='GPS'){
    code=code.replace(/^GPS\s*/i,'').trim();
    label=`GPS${code?` ${code}`:''}`;
  }else if(type==='SYIT_PIAWAI'){
    label=`Syit${code?` ${code}`:''}`;
  }else if(type==='NDCDB_C3'){
    label='Lot Kadaster C3';
  }else if(type==='NDCDB'){
    label='Lot Kadaster';
  }
  return `${label}${state?` (${state})`:''}`.replace(/\s+/g,' ').trim();
}

function jupemItemCode(raw={}){
  return String(raw.itemCode||raw.stationNo||raw.stesen||raw.sheetName||raw.code||raw.noPA||raw.noPa||raw.noBM||raw.noBm||'').trim().toUpperCase().replace(/\s+/g,' ');
}
function detailedJupemItemName(raw={}){
  const type=normalizeJupemType(raw.productType||raw.product||raw.type||raw.itemType||raw.documentType||raw.category);
  if(!type)return '';
  const state=jupemStateDisplay(raw.negeri||raw.state||raw.stateName);
  let code=jupemItemCode(raw);
  const parts=[];
  if(type==='PA'){
    code=code.replace(/^PA\s*/i,'').replace(/\.TIF$/i,'').trim();
    parts.push('Pelan Akui',code?`PA${code}`:'');
  }else if(type==='BM'){
    parts.push('Benchmark BM',code);
  }else if(type==='SBM'){
    parts.push('Benchmark SBM',code);
  }else if(type==='GPS'){
    parts.push('GPS',code);
  }else if(type==='SYIT_PIAWAI'){
    parts.push('Syit Piawai (Gambar)',code);
  }else if(type==='NDCDB_C3'){
    parts.push('Lot Kadaster Berdigit C3');
  }else if(type==='NDCDB'){
    parts.push('Lot Kadaster Berdigit');
  }
  if(state)parts.push(state);
  return parts.filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
}
function jupemRawSalesItems(x={}){
  const p=x.product||{};
  const groups=[x.paBmItems,p.paBmItems,x.items,x.cartItems,x.selectedItems,x.purchaseItems,x.documents,x.orderItems,p.items].filter(Array.isArray);
  for(const rows of groups){
    const exact=rows.filter(item=>normalizeJupemType(item?.productType||item?.product||item?.type||item?.itemType||item?.documentType||item?.category));
    if(exact.length)return exact;
  }
  return normalizeJupemType(x.productType||x.product||x.type||x.itemType||x.documentType||x.category)?[x]:[];
}
function jupemSalesItems(x={},gross=0){
  const rawRows=jupemRawSalesItems(x);
  if(!rawRows.length)return [];
  const rows=rawRows.map(raw=>{
    const qty=Math.max(1,Math.round(num(raw?.qty||raw?.quantity||raw?.units||1)||1));
    const unitPrice=clampMoney(raw?.amount||raw?.unitPrice||raw?.price||raw?.saleAmount||0);
    return {category:'pabm',name:detailedJupemItemName(raw)||jupemTypeLabel(normalizeJupemType(raw?.productType||raw?.product||raw?.type)),compactName:compactJupemItemName(raw),qty,unitPrice,unitCost:0};
  }).filter(item=>item.name);
  if(!rows.length)return [];
  const explicit=rows.reduce((sum,item)=>sum+(num(item.qty)*num(item.unitPrice)),0);
  if(explicit<=0&&num(gross)>0){
    const qtyTotal=rows.reduce((sum,item)=>sum+Math.max(1,num(item.qty)||1),0)||1;
    rows.forEach(item=>{item.unitPrice=clampMoney(num(gross)/qtyTotal)});
  }
  return rows;
}
function totalRowQty(row={}){
  return (row.items||[]).reduce((sum,item)=>sum+Math.max(0,num(item?.qty)||0),0)||1;
}
function displayQty(value){
  const n=num(value);return Number.isInteger(n)?String(n):n.toFixed(2).replace(/0+$/,'').replace(/\.$/,'');
}

function detailedJupemProductName(x={}){
  const p=x.product||{};
  const arrays=[x.paBmItems,x.items,x.cartItems,x.selectedItems,x.purchaseItems,x.documents,x.orderItems,p.paBmItems,p.items].filter(Array.isArray);
  const counts=new Map();
  const add=(rawType,qty=1)=>{const type=normalizeJupemType(rawType);if(!type)return;const amount=Math.max(1,Math.round(num(qty)||1));counts.set(type,(counts.get(type)||0)+amount)};
  arrays.forEach(rows=>rows.forEach(item=>add(item?.productType||item?.product||item?.type||item?.itemType||item?.documentType||item?.category,item?.qty||item?.quantity||item?.units||1)));
  if(!counts.size)add(x.productType||x.product||x.type||x.itemType||x.documentType||x.category,1);
  if(!counts.size){
    const code=String(x.itemCode||x.code||x.noPA||x.noPa||x.noBM||x.noBm||x.stationNo||'').trim().toUpperCase();
    if(/^PA[-_\s]?\d/.test(code)||x.noPA||x.noPa)add('PA');
    else if(/^BM[-_\s]?\d/.test(code)||x.noBM||x.noBm)add('BM');
  }
  if(!counts.size){
    const rawName=String(x.productName||x.productTitle||x.itemName||x.title||x.name||p.name||p.title||'');
    const lower=rawName.toLowerCase();
    if(lower.includes('lot kadaster berdigit c3'))add('NDCDB_C3');
    else if(lower.includes('lot kadaster')||lower.includes('ndcdb'))add('NDCDB');
    if(lower.includes('pelan akui'))add('PA');
    if(/(^|[^a-z])sbm([^a-z]|$)/i.test(rawName))add('SBM');
    else if(/(^|[^a-z])bm([^a-z]|$)/i.test(rawName)&&!lower.includes('pa/bm'))add('BM');
    if(/(^|[^a-z])gps([^a-z]|$)/i.test(rawName))add('GPS');
    if(lower.includes('syit piawai')||lower.includes('lembar piawai'))add('SYIT_PIAWAI');
  }
  if(!counts.size)return '';
  const order=['PA','BM','SBM','GPS','SYIT_PIAWAI','NDCDB','NDCDB_C3'];
  return [...counts.entries()].sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0])).map(([type,count])=>`${jupemTypeLabel(type)} (${count} unit)`).join(' + ');
}
function isAdminTestRecord(x={}){
  if(x.isAdminTestPayment===true||x.testPayment===true||x.isTestPayment===true||x.adminTest===true)return true;
  const p=x.product||{};
  const fields=[x.orderId,x.id,x.docId,x.paymentOrderId,x.paymentReference,x.billCode,x.paymentMethod,x.paymentSource,x.paymentVerificationSource,x.source,x.createdBy,x.createdByAdmin,x.commissionSkippedReason,x.productName,x.productTitle,x.itemName,x.title,x.name,p.id,p.name,p.title];
  const hay=fields.map(v=>String(v||'').trim().toLowerCase()).join(' ');
  return /(^|[^a-z0-9])admin[-_ ]?test([^a-z0-9]|$)/.test(hay)||/(^|[^a-z0-9])pabmtest[-_a-z0-9]*/.test(hay)||hay.includes('jupem document test purchase');
}
function isManualInvoicePaymentOrder(x={}){return Boolean(x?.manualReceiptDocId)||x?.isManualSalesInvoice===true||String(x?.source||'').toLowerCase()==='admin-manual-invoice'||String(x?.productId||'').toLowerCase()==='manual-sales-invoice'}

function productName(x={}){const exact=detailedJupemProductName(x);if(exact)return exact;const p=x.product||{};return String(x.productName||x.productTitle||x.itemName||x.title||x.name||x.filename||x.itemCode||p.name||p.title||x.productId||'Website Purchase')}
function customerName(x={}){const u=x.user||{};return String(x.customerName||x.buyerName||x.displayName||x.username||x.usernameKey||u.displayName||u.username||x.email||x.buyerEmail||u.email||'Customer')}
function customerEmail(x={}){const u=x.user||{};return String(x.customerEmail||x.email||x.buyerEmail||u.email||'')}
function customerPhone(x={}){const u=x.user||{};return String(x.customerPhone||x.phone||x.phoneNumber||x.buyerPhone||u.phone||u.phoneNumber||'')}
function customerAddress(x={}){const u=x.user||{};return String(x.customerAddress||x.billingAddress||x.buyerAddress||x.fullAddress||x.address||u.customerAddress||u.billingAddress||u.fullAddress||u.address||'')}
function automaticReceiptNo(x,id){return String(x.receiptNo||x.invoiceNo||x.orderId||x.paymentOrderId||x.billCode||x.paymentReference||('WEB-'+String(id||'').slice(0,10).toUpperCase()))}
function websiteDeleteRef(x={},id='',sourceName='purchaseLogs'){
  const collectionName=sourceName==='premiumOrders'?'premiumOrders':'purchaseLogs';
  return {
    source:sourceName,
    collection:collectionName,
    docId:String(x.docId||x.firestoreId||(collectionName==='purchaseLogs'?id:'')||''),
    id:String(x.id||id||''),
    orderId:String(x.orderId||x.paymentOrderId||''),
    billCode:String(x.billCode||x.billcode||''),
    paymentReference:String(x.paymentReference||x.transactionId||x.txnId||''),
    productId:String(x.productId||x.softwareId||x.cadId||x.itemCode||x.product?.id||''),
    status:String(x.status||x.paymentStatus||''),
    category:String(x.category||''),
    amount:num(x.amount||x.total||x.totalAmount||x.price||0)
  };
}
function mergeDeleteRefs(...groups){
  const out=[];const seen=new Set();
  groups.flat().filter(Boolean).forEach(ref=>{
    const key=[ref.collection,ref.docId,ref.id,ref.orderId,ref.billCode,ref.paymentReference].map(v=>String(v||'').trim()).join('|');
    if(!key||seen.has(key))return;seen.add(key);out.push(ref);
  });
  return out;
}
function manualCalc(items=[],extras={}){
  const clean=items.map(i=>({category:String(i.category||'other'),name:String(i.name||'Item'),qty:Math.max(0,num(i.qty)),unitPrice:clampMoney(i.unitPrice),unitCost:clampMoney(i.unitCost),serialNumber:String(i.serialNumber||'').trim(),warrantyUntil:String(i.warrantyUntil||'').slice(0,10)}));
  const subtotal=clean.reduce((s,i)=>s+i.qty*i.unitPrice,0);
  const productCost=clean.reduce((s,i)=>s+i.qty*i.unitCost,0);
  const discount=clampMoney(extras.discount);
  const shippingCharge=clampMoney(extras.shippingCharge);
  const shippingCost=clampMoney(extras.shippingCost);
  const paymentFee=clampMoney(extras.paymentFee);
  const commission=clampMoney(extras.commission);
  const otherCost=clampMoney(extras.otherCost);
  const gross=Math.max(0,subtotal-discount+shippingCharge);
  const totalCost=productCost+shippingCost+paymentFee+commission+otherCost;
  return {items:clean,subtotal,productCost,discount,shippingCharge,shippingCost,paymentFee,commission,otherCost,gross,totalCost,profit:gross-totalCost};
}
function normalizeManual(id,x={}){
  const fallbackItems=[{category:x.category||'other',name:x.productName||x.itemName||'Item',qty:num(x.quantity)||1,unitPrice:num(x.unitPrice||x.price||x.gross),unitCost:num(x.unitCost||x.productCost)}];
  const c=manualCalc(Array.isArray(x.items)&&x.items.length?x.items:fallbackItems,x);
  if(Array.isArray(x.items))c.items=c.items.map((item,i)=>({...item,bundleType:x.items[i]?.bundleType||'',specs:Array.isArray(x.items[i]?.specs)?x.items[i].specs:[],bundleComponents:Array.isArray(x.items[i]?.bundleComponents)?x.items[i].bundleComponents:[],supplierSku:x.items[i]?.supplierSku||x.items[i]?.sku||'',unit:x.items[i]?.unit||'',optionLabel:x.items[i]?.optionLabel||''}));
  const categories=[...new Set(c.items.map(i=>i.category))];
  const status=normalizeStatus(x.status);const legacyNo=String(x.documentNo||x.quotationNo||x.receiptNo||x.invoiceNo||'').trim();
  const quotationNo=String(x.quotationNo||(isQuotationStatus(status)?deriveQuotationNo(legacyNo||('AZQ-'+id.slice(0,8).toUpperCase())):''));
  const invoiceNo=String(x.invoiceNo||(!isQuotationStatus(status)?deriveInvoiceNo(legacyNo||('AZR-'+id.slice(0,8).toUpperCase())):''));
  const receiptNo=String(x.receiptNo||((status==='paid'||status==='refunded')?deriveReceiptNo(legacyNo||invoiceNo):''));
  const row={...x,...c,ledgerAliases:[],id,docId:id,source:'manual',editable:true,quotationNo,invoiceNo,receiptNo,documentType:documentKindForStatus(status),paymentRecognized:isRecognizedPayment(status),customerName:String(x.customerName||'Customer'),customerPhone:String(x.customerPhone||''),customerEmail:String(x.customerEmail||''),customerAddress:String(x.customerAddress||x.billingAddress||x.fullAddress||x.address||''),status,paymentMethod:String(x.paymentMethod||'Bank Transfer'),saleDateMs:actualManualDateMs(rowDateMs(x),x)||Date.now(),categories,category:categories.length===1?categories[0]:'mixed'};
  row.documentNo=currentDocumentNo(row);row.depositPercent=depositPercent(row);row.depositAmount=depositAmount(row);row.paidGross=receivedAmount(row);row.recognizedTotalCost=recognizedCosts(row);row.recognizedProfit=recognizedProfit(row);row.amountDue=outstandingAmount(row);return row;
}
function isInternalAutoCheckoutAttempt(x={}){
  const publicPa=x.publicPaPurchase===true||/^public-pa-rm\d+$/i.test(String(x.productId||''))||
    /^public-pa(?:-|$)/i.test(String(x.source||x.paymentSource||''));
  const pcInvoicePayment=[x.source,x.paymentSource,x.productId]
    .some(value=>String(value||'').trim().toLowerCase()==='pc-invoice-payment');
  const status=normalizeStatus(x.status||x.paymentStatus,x.paid===true);
  const unverifiedPublicPa=publicPa&&!isRecognizedPayment(status)&&status!=='refunded';
  return pcInvoicePayment||unverifiedPublicPa|| x.hiddenFromSalesReceipts===true || x.autoDuplicateSuperseded===true || String(x.cancelReason||'').toLowerCase()==='duplicate-auto-checkout-paid' || x.checkoutCreateFailed===true;
}
function normalizeWebsite(id,x={},sourceName='purchaseLogs'){
  const status=normalizeStatus(x.status||x.paymentStatus,x.paid===true);
  const gross=clampMoney(extractAmount(x));
  const paBmSalesItems=jupemSalesItems(x,gross);
  const genericItems=!paBmSalesItems.length&&Array.isArray(x.items)?x.items.map(item=>({bundleType:item?.bundleType||'',bundleComponents:Array.isArray(item?.bundleComponents)?item.bundleComponents:[],optionLabel:item?.optionLabel||'',procurementCategory:String(item?.category||detectCategory(x)),specs:Array.isArray(item?.specs)?item.specs:[],supplierSku:item?.supplierSku||item?.sku||'',unit:item?.unit||'',category:String(item?.category||'computer-it'),name:String(item?.name||item?.productName||'PC / Hardware'),qty:Math.max(1,num(item?.qty||item?.quantity||1)||1),unitPrice:clampMoney(item?.unitPrice||item?.price||0),unitCost:clampMoney(item?.unitCost||item?.cost||0),serialNumber:String(item?.serialNumber||'').trim(),warrantyUntil:String(item?.warrantyUntil||'').slice(0,10)})).filter(item=>item.name):[];
  const items=paBmSalesItems.length?paBmSalesItems:(genericItems.length?genericItems:[{category:detectCategory(x),name:productName(x),qty:1,unitPrice:gross,unitCost:0}]);
  const categories=[...new Set(items.map(i=>i.category||'other'))];
  const category=paBmSalesItems.length?'pabm':(categories.length===1?categories[0]:detectCategory(x));
  const explicitFee=extractCost(x,['paymentFee','gatewayFee','transactionFee','toyyibPayFee','processingFee']);
  const recordedPaymentMethod=String(x.paymentMethod||x.paymentSource||x.gateway||'');
  const method=recordedPaymentMethod||'ToyyibPay';
  const paymentFee=explicitFee>0?explicitFee:(status==='paid'&&/toyyib|online|gateway/i.test(method)?1:0);
  const commission=extractCost(x,['commission','commissionAmount','staffCommission','affiliateCommission']);
  const productCost=items.reduce((sum,item)=>sum+num(item.qty)*num(item.unitCost),0);
  const shippingCost=extractCost(x,['shippingCost','courierCost','deliveryCost']);
  const otherCost=extractCost(x,['otherCost']);
  const totalCost=productCost+shippingCost+paymentFee+commission+otherCost;
  const subtotal=items.reduce((sum,item)=>sum+num(item.qty)*num(item.unitPrice),0)||gross;
  const baseNo=automaticReceiptNo(x,id);
  const row={
    ...x,id:`${sourceName}:${id}`,docId:id,ledgerAliases:[],source:'website',sourceName,editable:true,autoEditable:true,
    deleteRefs:[websiteDeleteRef(x,id,sourceName)],
    invoiceNo:String(x.invoiceNo||deriveInvoiceNo(baseNo)),receiptNo:String(x.receiptNo||deriveReceiptNo(baseNo)),
    documentType:documentKindForStatus(status),paymentRecognized:isRecognizedPayment(status),
    customerName:customerName(x),customerPhone:customerPhone(x),customerEmail:customerEmail(x),customerAddress:customerAddress(x),status,paymentMethod:method,recordedPaymentMethod,
    saleDateMs:rowDateMs(x),items,categories,category,
    subtotal,discount:clampMoney(x.discount||0),productCost,shippingCost,paymentFee,commission,otherCost,gross,totalCost,profit:gross-totalCost
  };
  row.documentNo=currentDocumentNo(row);row.depositPercent=depositPercent(row);row.depositAmount=depositAmount(row);row.paidGross=receivedAmount(row);row.recognizedTotalCost=recognizedCosts(row);row.recognizedProfit=recognizedProfit(row);row.amountDue=outstandingAmount(row);return row;
}
function websiteDedupKey(row){
  const raw=row.raw||row;
  return String(raw.orderId||raw.paymentOrderId||raw.billCode||raw.paymentReference||raw.receiptNo||row.receiptNo||row.id).toLowerCase();
}
function az1370CheckoutFingerprint(row={}){return String(row.checkoutFingerprint||row.raw?.checkoutFingerprint||'').trim().toLowerCase()}
function az1370NewestCartItemMs(row={}){return (Array.isArray(row.paBmItems)?row.paBmItems:[]).reduce((m,item)=>Math.max(m,Number(item?.createdAtMs||item?.addedAtMs||0)||0),0)}
function az1370PaidMs(row={}){return parseMs(row.paidAtMs||row.paymentPaidAtMs||row.paidAt||row.paymentVerifiedAt||row.verifiedAt)||0}
function filterStalePaidDuplicateWebsiteRows(rows=[]){
  const paidByFp=new Map();
  rows.forEach(row=>{const fp=az1370CheckoutFingerprint(row);if(!fp||normalizeStatus(row.status)!=='paid')return;const prev=paidByFp.get(fp);if(!prev||az1370PaidMs(row)>az1370PaidMs(prev))paidByFp.set(fp,row)});
  return rows.filter(row=>{
    if(normalizeStatus(row.status)!=='pending')return true;
    const fp=az1370CheckoutFingerprint(row);if(!fp)return true;
    const paid=paidByFp.get(fp);if(!paid)return true;
    const paidMs=az1370PaidMs(paid);const cartMs=az1370NewestCartItemMs(row);
    // Same pre-payment item timestamp means this Pending order came from the stale
    // cart that should have been cleared by the earlier Paid transaction.
    if(paidMs&&cartMs&&cartMs<=paidMs+5000)return false;
    return true;
  });
}
async function waitForUser(){
  if(auth.currentUser)return auth.currentUser;
  return await new Promise(resolve=>{let done=false;let off=()=>{};off=onAuthStateChanged(auth,u=>{if(done)return;done=true;off();resolve(u)});setTimeout(()=>{if(done)return;done=true;off();resolve(auth.currentUser)},7000)});
}
async function loadPremiumOrders(user,force=false){
  try{
    const headers={};
    if(user){headers.Authorization='Bearer '+await user.getIdToken()}
    try{const key=sessionStorage.getItem('azobssAdminApiKey')||localStorage.getItem('azobssAdminApiKey')||localStorage.getItem('azobssLuckyDrawAdminKey')||'';if(key)headers['x-admin-key']=key}catch(_e){}
    const res=await fetch(BACKEND+'/api/admin/export?type=premiumOrders&format=json&limit=300'+(force?'':'&view=ledger'),{headers,cache:'no-store'});
    if(!res.ok)throw new Error('premiumOrders HTTP '+res.status);
    const data=await res.json();return Array.isArray(data.records)?data.records:[];
  }catch(e){console.warn('Sales & Receipts premiumOrders read skipped:',e);return []}
}
async function loadData(options={}){
  const force=options===true||options?.force===true;
  const info=el('salesReceiptResultInfo');
  const hasCachedRows=manualRows.length>0||websiteRows.length>0;
  if(!force&&hasCachedRows&&lastSuccessfulLoadAt&&Date.now()-lastSuccessfulLoadAt<LOAD_CACHE_MS){
    applyFilters();
    if(info)info.textContent=`Loaded ${manualRows.length} manual quotation / invoice / receipt record(s) and ${websiteRows.length} website sale record(s). Cached to save Firestore quota.`;
    return;
  }
  if(loadingPromise)return loadingPromise;
  loadingPromise=(async()=>{
    if(info)info.textContent='Loading quotations, invoices, receipts and website sales...';
    const user=await waitForUser();if(!user)throw new Error('Admin login not ready. Please sign in again.');
    const [receiptSnap,purchaseSnap,premium]=await Promise.all([
      getDocs(query(collection(db,'receipts'),limit(FIRESTORE_LIST_LIMIT))),
      getDocs(query(collection(db,'purchaseLogs'),limit(FIRESTORE_LIST_LIMIT))),
      loadPremiumOrders(user,force)
    ]);
    if(auth.currentUser?.uid!==user.uid)return;
    const tail=s=>s.size===FIRESTORE_LIST_LIMIT?s.docs.at(-1):null;
    const cursors={receipts:tail(receiptSnap),purchaseLogs:tail(purchaseSnap)};
    const receiptDocs=[];receiptSnap.forEach(d=>receiptDocs.push({id:d.id,data:d.data()||{}}));
    receiptDeliveryStateByKey.clear();autoInvoiceEditByKey.clear();
    receiptDocs.forEach(entry=>{const x=entry.data;if(String(x.source||'')===RECEIPT_DELIVERY_STATE_SOURCE&&String(x.targetKey||''))receiptDeliveryStateByKey.set(String(x.targetKey),{...x,_docId:entry.id});if(String(x.source||'')===AUTO_INVOICE_EDIT_SOURCE&&String(x.targetKey||''))autoInvoiceEditByKey.set(String(x.targetKey).toLowerCase(),{...x,_docId:entry.id})});
    const nextManual=[];receiptDocs.forEach(entry=>{const x=entry.data;if(String(x.source||'')===MANUAL_SOURCE)nextManual.push(applyReceiptDeliveryState(normalizeManual(entry.id,x)))});
    manualRows=nextManual;
    const map=new Map();
    const purchaseKeys=new Map();
    const addWebsitePurchase = d => {
      const x = d.data() || {};
      if (x.historyOnly || isManualInvoicePaymentOrder(x)) return; // The paid order already contributes the full sale.
      if (isAdminTestRecord(x) || isInternalAutoCheckoutAttempt(x)) return;
      const row = normalizeWebsite(d.id,x,'purchaseLogs');
      if(map.has(row.id))return;
      map.set(row.id,row);
      const key=saleIdentities(row)[0];
      if(key && (!purchaseKeys.has(key)||row.status==='paid'))purchaseKeys.set(key,row);
    };
    purchaseSnap.forEach(addWebsitePurchase);
    if (purchaseSnap.size === FIRESTORE_LIST_LIMIT) {
      // The default query is ordered by document ID and may omit pcshop-* records.
      const pcPurchases = await getDocs(query(collection(db,'purchaseLogs'),
        where('source','==','pc-shop'),
        orderBy(documentId(),'desc'), limit(FIRESTORE_LIST_LIMIT)));
      pcPurchases.forEach(addWebsitePurchase);
    }
    if(auth.currentUser?.uid!==user.uid)return;
    directoryPages={account:user.uid,cursors};
    premium.forEach((x,i)=>{
      if(x.historyOnly||isAdminTestRecord(x)||isManualInvoicePaymentOrder(x)||isInternalAutoCheckoutAttempt(x))return;
      const id=String(x.orderId||x.docId||x.id||x.billCode||('premium-'+i));const row=normalizeWebsite(id,x,'premiumOrders');const k=row.id;const existing=purchaseKeys.get(saleIdentities(row)[0]);
      if(existing && row.status==='refunded')existing.status='refunded';
      if(!existing || (existing.status==='paid' && (row.status!=='paid'||Math.round(existing.gross*100)!==Math.round(row.gross*100)))){map.set(k,row);return}
      existing.ledgerAliases=[...new Set([...saleIdentities(existing),...saleIdentities(row)])];
      existing.deleteRefs=mergeDeleteRefs(existing.deleteRefs,row.deleteRefs);
      if(!existing.recordedPaymentMethod&&row.recordedPaymentMethod){existing.recordedPaymentMethod=row.recordedPaymentMethod;existing.paymentMethod=row.recordedPaymentMethod;}
      for(const field of ['bankAccountNumber','bankAccountName','bankAccount']){
        if(!existing[field]&&row[field])existing[field]=row[field];
      }
      const exactItems=jupemSalesItems(x,row.gross);
      if(exactItems.length){
        existing.paBmItems=Array.isArray(x.paBmItems)?x.paBmItems:existing.paBmItems;
        existing.items=exactItems;existing.categories=['pabm'];existing.category='pabm';
        existing.gross=row.gross;existing.subtotal=row.subtotal;existing.paymentFee=row.paymentFee;existing.commission=row.commission;existing.otherCost=row.otherCost;existing.totalCost=row.totalCost;existing.profit=row.profit;
      }
      if(num(row.paymentFee)>num(existing.paymentFee)){
        existing.paymentFee=num(row.paymentFee);
        existing.totalCost=num(existing.paymentFee)+num(existing.commission)+num(existing.otherCost)+num(existing.productCost)+num(existing.shippingCost);
        existing.profit=num(existing.gross)-num(existing.totalCost);
      }
      if(existing.status!=='paid'&&row.status==='paid')existing.status='paid';
      existing.customerName=existing.customerName||row.customerName;existing.customerPhone=existing.customerPhone||row.customerPhone;existing.customerEmail=existing.customerEmail||row.customerEmail;existing.customerAddress=existing.customerAddress||row.customerAddress;
      existing.invoiceNo=existing.invoiceNo||row.invoiceNo;existing.receiptNo=existing.receiptNo||row.receiptNo;
      existing.documentType=documentKindForStatus(existing.status);existing.paymentRecognized=isRecognizedPayment(existing.status);existing.documentNo=currentDocumentNo(existing);existing.depositPercent=depositPercent(existing);existing.depositAmount=depositAmount(existing);existing.paidGross=receivedAmount(existing);existing.recognizedTotalCost=recognizedCosts(existing);existing.recognizedProfit=recognizedProfit(existing);existing.amountDue=outstandingAmount(existing);
    });
    if(auth.currentUser?.uid!==user.uid)return;
    websiteRows=filterStalePaidDuplicateWebsiteRows([...map.values()].filter(row=>!isAdminTestRecord(row))).map(row=>applyReceiptDeliveryState(applyAutoInvoiceEdit(row)));
    selectedRowIds.clear();
    currentPage=1;lastSuccessfulLoadAt=Date.now();void refreshParcelStatuses();
    try{window.dispatchEvent(new CustomEvent('azobss:sales-receipts-updated',{detail:{manual:manualRows.length,website:websiteRows.length}}))}catch(_e){}
    if(info)info.textContent=`Loaded ${manualRows.length} manual quotation / invoice / receipt record(s) and ${websiteRows.length} website sale record(s).`;
  })().catch(e=>{
    const message=String(e?.message||e||'Failed to load sales receipts.');
    const quota=/RESOURCE_EXHAUSTED|quota exceeded/i.test(message);
    if(quota&&(manualRows.length||websiteRows.length)){
      console.warn('Firestore quota reached; keeping cached Sales & Receipts rows:',e);
      applyFilters();
      if(info)info.textContent=`Using cached records because the Firestore quota is temporarily exhausted. Manual Refresh can be tried later.`;
      notify('Firestore quota is temporarily exhausted. Existing cached records are still available.',true);
      return;
    }
    notify(message,true);if(info)info.textContent='Load failed: '+message;throw e;
  }).finally(()=>{loadingPromise=null});
  return loadingPromise;
}
function categoriesForRow(row){return Array.isArray(row.categories)&&row.categories.length?row.categories:[row.category||'other']}
function rowMatchesCategory(row,filter){if(filter==='all')return true;if(filter==='digital')return categoriesForRow(row).some(c=>['software','cad','pabm'].includes(c));return categoriesForRow(row).includes(filter)}
// Compare payment identities before date/source filters. Never write to receipts.
function saleIdentities(row){
  const keys=[];
  for(const [type,value] of [['order',row.orderId],['order',row.paymentOrderId],['bill',row.billCode]]){
    const v=String(value??'').trim().toLowerCase();
    if(v && !/^(?:0+|n\/?a|none|null|undefined|manual|cash|pending|unknown|-+)$/.test(v))keys.push(type+':'+v);
  }
  return [...new Set([...keys,...(row.ledgerAliases||[])])];
}
// Match a single settlement to its PA/BM item logs before user filters.
// Older PA/BM checkouts stored one package line. Only trust a precise
// package label if every item log also agrees on its product type.
function settlementUnits(parent,children){
  const items=parent.items||[];
  const qty=items.reduce((n,i)=>n+Number(i.qty),0);
  if(qty!==1||items.length!==1||parent.paBmItems?.length)return qty;
  const hints=[parent.productName,parent.productTitle,parent.itemName,items[0].name]
    .map(n=>String(n||'').trim().match(/^(PA|BM|Pelan Akui)\s*\(\s*([1-9]\d{0,3})\s+unit\s*\)$/i))
    .filter(Boolean);
  // detailedJupemProductName synthesizes 'BM (1 unit)' even when a raw
  // productName contains an explicit multi-unit BM pack.
  const pack=hints[0];
  if(!pack)return qty;
  const type=pack[1].toUpperCase()==='BM'?'BM':'PA';
  const n=Number(pack[2]);
  if(n!==children.length||hints.some(h=>Number(h[2])>1&&Number(h[2])!==n))return qty;
  const codes=new Set();
  for(const child of children){
    const item=child.items?.[0];
    const label=String(item?.compactName||item?.name||'').trim().toUpperCase();
    if(!(type==='PA'?/^PA\s*\d/:/^BM\s+[A-Z0-9]/).test(label))return qty;
    codes.add(label.replace(/\s+/g,''));
  }
  return codes.size===n?n:qty;
}
function reconciledPaBm(parent,children){
  if(parent.source!=='website'||parent.sourceName!=='premiumOrders'||parent.category!=='pabm'||
     !parent.receiptNo||children.length<2)return false;
  const cents=x=>Math.round(Number(x)*100);
  const qty=row=>(row.items||[]).reduce((n,i)=>n+Number(i.qty),0);
  const distinct=new Set(),ids=saleIdentities(parent);
  if(settlementUnits(parent,children)!==children.length||!ids.length||!(cents(parent.gross)>0))return false;
  const norm=v=>String(v||'').trim().toLowerCase();
  for(const child of children){
    if(child.source!=='website'||child.sourceName!=='purchaseLogs'||child.category!=='pabm'||
       child.receiptNo!==parent.receiptNo||!child.id||distinct.has(child.id)||qty(child)!==1||
       !(cents(child.gross)>0)||!saleIdentities(child).some(id=>ids.includes(id)))return false;
    for(const k of ['uid','userId','customerEmail','billCode','currency','recordedPaymentMethod']){
      if(norm(parent[k])&&norm(child[k])&&norm(parent[k])!==norm(child[k]))return false;
    }
    if(cents(child.paymentFee)>0&&cents(child.paymentFee)!==cents(parent.paymentFee))return false;
    distinct.add(child.id);
  }
  // The gateway fee belongs to the settlement only, not each purchase log.
  return ['gross','productCost','commission','shippingCost','otherCost'].every(k=>
    cents(parent[k]??0)===children.reduce((n,c)=>n+cents(c[k]??0),0));
}
function auditSalesRows(input){
  const seen=new Map(),numbers=new Set(),held=new Map();
  // Resolve chains such as order -> payment order -> gateway bill even if the bridge is loaded last.
  const parents=new Map();
  function root(key){
    let v=key;
    while(parents.has(v))v=parents.get(v);
    if(v!==key)parents.set(key,v);
    return v;
  }
  for(const r of input){
    if(r.status!=='paid')continue;
    const [first,...rest]=saleIdentities(r);
    for(const alias of rest){const a=root(alias),b=root(first);if(a!==b)parents.set(a,b)}
  }
  const groups=new Map(),details=new Map(),parts=new Set(),review=new Map();
  for(const r of input){
    if(r.status!=='paid')continue;
    const id=root(saleIdentities(r)[0]);if(!id)continue;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(r);
  }
  for(const group of groups.values()){
    const parent=group.find(r=>r.sourceName==='premiumOrders');
    if(!parent)continue;
    const children=group.filter(r=>r!==parent);
    if(reconciledPaBm(parent,children)){
      details.set(parent,children);
      for(const child of children)parts.add(child);
    }else if(parent.category==="pabm"&&children.length&&children.every(r=>r.sourceName==="purchaseLogs"&&r.category==="pabm")){
      const sum=children.reduce((n,r)=>n+Math.round(r.gross*100),0);
      const why=sum!==Math.round(parent.gross*100)?"Jumlah item berbeza":settlementUnits(parent,children)!==children.length?"Kuantiti belum sepadan":"Semak butiran bayaran dan kos";
      for(const child of children)review.set(child,why);
    }
  }
  let conflicts=0,numberWarnings=0;
  const rank=r=>r.source==='manual'?0:r.sourceName==='premiumOrders'?1:2;
  for(const row of input.slice().sort((a,b)=>rank(a)-rank(b)||String(a.id).localeCompare(String(b.id)))){
    if(row.source==='manual' && row.documentNo){
      const number=String(row.documentNo).trim().toUpperCase();
      if(numbers.has(number))numberWarnings++;
      numbers.add(number);
    }
    if(row.status!=='paid'||parts.has(row))continue;
    const key=root(saleIdentities(row)[0]);
    if(!key)continue;
    const first=seen.get(key);
    if(!first){seen.set(key,row);continue;}
    const conflict=Math.round(first.gross*100)!==Math.round(row.gross*100) ||
      Math.round((first.totalCost||0)*100)!==Math.round((row.totalCost||0)*100);
    if(conflict)conflicts++;
    held.set(row,conflict?(review.get(row)||'Payment conflict · review'):'Repeated payment');
  }
  return {held,conflicts,numberWarnings,details,parts,rows:input.filter(r=>!held.has(r)&&!parts.has(r))};
}
let heldSales=new Map(),paBmDetails=new Map();

function paidRows(rows){return rows.filter(r=>r.status==='paid')}
function categoryGross(row,categorySet){
  const subtotal=num(row.subtotal)||num(row.gross);if(subtotal<=0)return 0;
  const gross=num(row.gross);const factor=gross/subtotal;
  return (row.items||[]).filter(i=>categorySet.has(i.category)).reduce((s,i)=>s+num(i.qty)*num(i.unitPrice)*factor,0);
}
function updateKpis(rows){
  const paid=paidRows(rows);const gross=paid.reduce((s,r)=>s+num(r.gross),0);const costs=paid.reduce((s,r)=>s+num(r.totalCost),0);const profit=paid.reduce((s,r)=>s+num(r.profit),0);
  const physical=paid.reduce((s,r)=>s+categoryGross(r,new Set(['physical','computer-it'])),0);
  const digital=paid.reduce((s,r)=>s+categoryGross(r,new Set(['software','cad','pabm'])),0);
  const pending=rows.filter(r=>['pending','deposit-paid'].includes(normalizeStatus(r.status))).length;
  const set=(id,v)=>{if(el(id))el(id).textContent=v};
  set('srGrossSales',money(gross));set('srTotalCosts',money(costs));set('srNetProfit',money(profit));set('srPhysicalSales',money(physical));set('srSoftwareSales',money(digital));set('srPendingCount',String(pending));
}
function paymentFilterKey(value){
  return String(value??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}
function paymentFilterGroup(row){
  if(isQuotationStatus(row.status))return '';
  const method=paymentFilterKey(row.adminPaymentMethodOverride?row.paymentMethod:row.recordedPaymentMethod??row.paymentMethod);
  if(['chip','chip collect'].includes(method))return 'chip';
  if(['toyyibpay','toyyib pay'].includes(method))return 'toyyibpay';
  const containsBankMethod=BANK_PAYMENT_METHODS.has(method)||/\bmaybank\b/.test(method);
  if(!containsBankMethod)return '';
  if(MAYBANK_PAYMENT_ACCOUNTS.has(row.salesFilterMaybankAccount))return row.salesFilterMaybankAccount;
  const accountName=paymentFilterKey(row.bankAccountName||row.bankAccount?.accountName);
  const accountNumber=String(row.bankAccountNumber||row.bankAccount?.accountNumber||'').replace(/\D/g,'');
  const business=accountNumber==='562405751585'||/\bazobss(?: enterprise)?\b/.test(method)||accountName==='azobss enterprise';
  const personal=accountNumber==='162405194110'||/\bahmad zaidan(?: bin omar)?\b/.test(method)||['ahmad zaidan','ahmad zaidan bin omar'].includes(accountName);
  if(business&&personal)return 'maybank-unspecified';
  if(business)return 'maybank-azobss';
  if(personal)return 'maybank-ahmad';
  // The website's bank-transfer checkout points to the AZOBSS business account.
  if(row.source==='website'&&!row.adminPaymentMethodOverride&&method==='bank transfer'
    &&String(row.recordedPaymentMethod).trim().toLowerCase()==='bank-transfer')return 'maybank-azobss';
  return 'maybank-unspecified';
}
function getFilters(){return {q:String(el('salesReceiptSearch')?.value||'').trim().toLowerCase(),category:el('salesReceiptCategory')?.value||'all',status:el('salesReceiptStatus')?.value||'all',source:el('salesReceiptSource')?.value||'all',payment:el('salesReceiptPaymentFilter')?.value||'all',shipment:el('salesReceiptShipmentFilter1813')?.value||'all',sort:el('salesReceiptSort')?.value||'newest',from:el('salesReceiptFrom')?.value||'',to:el('salesReceiptTo')?.value||''}}
function applyFilters(){
  const f=getFilters();let rows=[...manualRows,...websiteRows];
  const audit=auditSalesRows(rows);heldSales=audit.held;paBmDetails=audit.details;
  rows=rows.filter(row=>!audit.parts.has(row));
  const notice=el('srAccountingAudit');
  if(notice){
    notice.hidden=!(heldSales.size||audit.numberWarnings);
    notice.textContent='All loaded records · '+heldSales.size+' repeated payments excluded from totals, Analytics and CSV ('+audit.conflicts+' conflicts to review). '+audit.numberWarnings+' repeated manual document numbers for review. Original records retained.';
  }
  const unshipped=el('salesReceiptUnshipped');
  unshipped?.setAttribute('aria-pressed',String(f.shipment==='not-shipped'));
  const from=f.from?new Date(f.from+'T00:00:00').getTime():0;const to=f.to?new Date(f.to+'T23:59:59.999').getTime():0;
  rows=rows.filter(r=>{
    const hay=[r.documentNo,r.invoiceNo,r.receiptNo,r.customerName,r.customerEmail,r.customerPhone,window.AZPhone.display(r.customerPhone),r.customerAddress,r.sourceServiceIntakeReference,r.paymentMethod,r.status,r.sourceName,...(paBmDetails.get(r)||[]).flatMap(d=>d.items.map(i=>[i.name,i.compactName].join(" "))),...(r.items||[]).map(i=>i.name),...categoriesForRow(r)].join(' ').toLowerCase();
    const statusMatch=f.status==='all'||(f.status==='paid-not-sent'?r.status==='paid'&&r.receiptSent!==true:r.status===f.status);
    const kind=documentKindForStatus(r.status);
    const viewMatch=salesReceiptDocView==='all'||(salesReceiptDocView==='quotation'?kind==='quotation':salesReceiptDocView==='invoice'?kind==='invoice':salesReceiptDocView==='receipt'?kind==='receipt':salesReceiptDocView==='pending'?['pending','deposit-paid'].includes(normalizeStatus(r.status)):salesReceiptDocView==='paid'?normalizeStatus(r.status)==='paid':true);
    const sourceMatch=f.source==='service-note'?isServiceNoteSale(r):f.source==='all'||r.source===f.source;
    const shipment=f.shipment==='all'?'':parcelStatus(r)?.state;
    const shipmentMatch=f.shipment==='all'||f.shipment===shipment||(f.shipment==='shipped'&&shipment==='delivered');
    return shipmentMatch&&viewMatch&&(!f.q||hay.includes(f.q))&&statusMatch&&sourceMatch&&(f.payment==='all'||paymentFilterGroup(r)===f.payment)&&rowMatchesCategory(r,f.category)&&(!from||r.saleDateMs>=from)&&(!to||r.saleDateMs<=to);
  });
  rows.sort((a,b)=>{
    if(f.sort==='oldest')return a.saleDateMs-b.saleDateMs;
    if(f.sort==='gross-high')return recognizedGross(b)-recognizedGross(a);
    if(f.sort==='profit-high')return recognizedProfit(b)-recognizedProfit(a);
    if(f.sort==='az')return String(a.customerName).localeCompare(String(b.customerName));
    return b.saleDateMs-a.saleDateMs;
  });
  visibleRows=rows;
  const visibleIds=new Set(rows.map(r=>r.id));for(const id of [...selectedRowIds])if(!visibleIds.has(id))selectedRowIds.delete(id);
  const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));if(currentPage>pages)currentPage=pages;
  updateKpis(rows.filter(r=>!heldSales.has(r)));renderTable();
}
function statusText(status){
  const normalized=normalizeStatus(status);
  const quoteLabels={'quote-draft':'QUOTATION DRAFT','quote-sent':'QUOTATION SENT','quote-accepted':'QUOTATION ACCEPTED','quote-rejected':'QUOTATION REJECTED','quote-expired':'QUOTATION EXPIRED'};
  if(quoteLabels[normalized])return quoteLabels[normalized];
  return normalized==='deposit-paid'?'DEPOSIT 50% PAID':normalized.toUpperCase();
}
function statusDisplayLabel(row={}){
  let label=statusText(row.status);
  if(normalizeStatus(row.status)==='pending'&&receivedAmount(row)>0&&outstandingAmount(row)>0)label='PARTIALLY PAID';
  return row.source==='website'&&row.adminStatusOverride?`${label} · MANUAL OVERRIDE`:label;
}
function statusPill(status,row=null){const normalized=normalizeStatus(status);const label=row?statusDisplayLabel(row):statusText(normalized);return `<span class="az-sr-pill ${esc(normalized)}">${esc(label)}</span>`}
function paymentMethodDisplay(row={}){const method=String(row.paymentMethod||'-');return row.source==='website'&&row.adminPaymentMethodOverride?`${method} · Admin override`:method}
function isServiceNoteSale(row){return row.source==='manual'&&Boolean(row.sourceServiceIntakeId);}
function sourcePill(row){
  const label=isServiceNoteSale(row)?'SERVICE NOTE':row.source==='manual'?'MANUAL':'WEBSITE';
  return `<span class="az-sr-pill ${row.source==='manual'?'manual':'website'}">${label}</span>`;
}
function emptySalesMessage(){
  if(getFilters().shipment!=='not-shipped')return 'No quotation, invoice or receipt matches the current filter.';
  if(parcelStatusLoad==='idle'||parcelStatusLoad==='loading')return 'Menyemak status penghantaran…';
  if(parcelStatusLoad==='failed')return 'Status penghantaran tidak dapat dimuatkan. Tekan Refresh Sales.';
  return 'Tiada pesanan belum dihantar yang sepadan dengan tapisan.';
}
function currentPageRows(){const start=(currentPage-1)*PAGE_SIZE;return visibleRows.slice(start,start+PAGE_SIZE)}
function getSelectedRows(){return [...selectedRowIds].map(findRow).filter(Boolean)}
function updateBulkUI(){
  const count=selectedRowIds.size;const page=currentPageRows();
  const countEl=el('salesReceiptSelectedCount');if(countEl)countEl.textContent=`${count} selected`;
  if(el('salesReceiptBulkShipping'))el('salesReceiptBulkShipping').disabled=!getSelectedRows().some(refForLedger);
  ['salesReceiptBulkDownload','salesReceiptBulkCopyLink','salesReceiptBulkShare','salesReceiptBulkDelete'].forEach(id=>{const button=el(id);if(button)button.disabled=count===0});
  const allFiltered=el('salesReceiptSelectAllFiltered');if(allFiltered){const selectedVisible=visibleRows.filter(r=>selectedRowIds.has(r.id)).length;allFiltered.checked=visibleRows.length>0&&selectedVisible===visibleRows.length;allFiltered.indeterminate=selectedVisible>0&&selectedVisible<visibleRows.length;allFiltered.disabled=visibleRows.length===0}
  const selectPage=el('salesReceiptSelectPage');if(selectPage){const selectedPage=page.filter(r=>selectedRowIds.has(r.id)).length;selectPage.checked=page.length>0&&selectedPage===page.length;selectPage.indeterminate=selectedPage>0&&selectedPage<page.length;selectPage.disabled=page.length===0}
  document.querySelectorAll('[data-sr-select]').forEach(cb=>{cb.checked=selectedRowIds.has(cb.dataset.srSelect||'');cb.closest('tr')?.classList.toggle('az-sr-row-selected',cb.checked)});
}
function setRowsSelected(rows,checked){rows.forEach(r=>{if(checked)selectedRowIds.add(r.id);else selectedRowIds.delete(r.id)});updateBulkUI()}
export function actionIcon(name){
  const icons={
    'service-note':'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7m-7 4h6"/></svg>',
    download:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/></svg>',
    quotation:'<svg class="az-sr-doc-letter-icon" viewBox="0 0 24 24" aria-hidden="true"><path class="az-sr-doc-paper" opacity=".42" d="M4 1.5h11l5 5V22.5H4Z"/><path class="az-sr-doc-fold" opacity=".42" d="M15 1.5V7h5"/><text x="12" y="18" text-anchor="middle" style="fill:currentColor;stroke:none;font:900 16px Arial,sans-serif">Q</text></svg>',
    invoice:'<svg class="az-sr-doc-letter-icon" viewBox="0 0 24 24" aria-hidden="true"><path class="az-sr-doc-paper" opacity=".42" d="M4 1.5h11l5 5V22.5H4Z"/><path class="az-sr-doc-fold" opacity=".42" d="M15 1.5V7h5"/><text x="12" y="18" text-anchor="middle" style="fill:currentColor;stroke:none;font:900 16px Arial,sans-serif">I</text></svg>',
    receipt:'<svg class="az-sr-doc-letter-icon" viewBox="0 0 24 24" aria-hidden="true"><path class="az-sr-doc-paper" opacity=".42" d="M4.5 1.5h15v21l-2.5-1.8-2.5 1.8-2.5-1.8-2.5 1.8-2.5-1.8-2.5 1.8Z"/><path class="az-sr-doc-fold" opacity=".28" d="M7.5 5h9M7.5 8h9"/><text x="12" y="18" text-anchor="middle" style="fill:currentColor;stroke:none;font:900 15px Arial,sans-serif">R</text></svg>',
    link:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 20l1.1-1.1"/></svg>',
    share:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0-4 4m4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/></svg>',
    whatsapp:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4.1A8 8 0 1 1 20 11.5Z"/><path d="M9 8.5c.5 2.4 2.1 4 4.5 4.9l1.2-1.2 1.8.9c-.5 1.6-1.6 2.4-3.2 2-3.7-.9-6-3.2-6.8-6.8-.4-1.6.4-2.7 2-3.2l.9 1.8L9 8.5Z"/></svg>',
    telegram:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 17-7-4 16-5-6-4 3 1-5 9-6-11 5Z"/></svg>',
    print:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v6H7Z"/></svg>',
    edit:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16-1 5 5-1L19 9l-4-4L4 16ZM13.5 6.5l4 4"/></svg>',
    pay:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4Z"/><path d="M7 8h3v3H7Zm7 0h3v3h-3ZM7 14h3v3H7Zm7 0h1m2 0h1m-4 2h4"/></svg>',
    delivery:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v12H3Z"/><path d="m4 7 8 6 8-6"/><path d="M12 16v.01"/></svg>',
    deliverysent:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v12H3Z"/><path d="m4 7 8 6 8-6"/><path d="m15.5 15.5 1.5 1.5 3-3"/></svg>',
    accept:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
    convert:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13m-5-5 5 5-5 5"/></svg>',
    delete:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 14H7L6 7m4 4v6m4-6v6"/></svg>'
  };
  return icons[name]||'';
}
function iconActionButton(kind,title,attrs=''){
  // Avoid the global `.whatsapp` floating-button style used elsewhere on the site.
  // The action still keeps the WhatsApp icon/behaviour, but uses a scoped class.
  const cssKind=kind==='whatsapp'?'wa':(kind==='copylink'?'link':kind);
  return `<button class="az-sr-icon-btn ${cssKind}" ${attrs} type="button" title="${esc(title)}" aria-label="${esc(title)}">${actionIcon(kind==='copylink'?'link':kind)}<span class="az-sr-visually-hidden">${esc(title)}</span></button>`;
}
function renderTable(){
  const tbody=el('salesReceiptTableBody');if(!tbody)return;
  const pages=Math.max(1,Math.ceil(visibleRows.length/PAGE_SIZE));const start=(currentPage-1)*PAGE_SIZE;const pageRows=visibleRows.slice(start,start+PAGE_SIZE);
  tbody.innerHTML=pageRows.map(r=>{
    const isPaBmRow=categoriesForRow(r).includes('pabm');const itemNames=(r.items||[]).map(i=>isPaBmRow?(i.compactName||i.name):i.name).filter(Boolean);const qtyText=displayQty(paBmDetails.get(r)?.length||totalRowQty(r));
    let itemHtml='';
    if(isPaBmRow){
      const first=itemNames.slice(0,2),more=itemNames.slice(2);
      const line=(name,index,total)=>`<div class="az-sr-pabm-item">${esc(name)}${index<total-1?',':''}</div>`;
      itemHtml=`<div class="az-sr-pabm-list">${first.map((name,index)=>line(name,index,first.length+(more.length?1:0))).join('')}${more.length?`<div class="az-sr-pabm-more" data-sr-items-more-panel="${esc(r.id)}" hidden>${more.map((name,index)=>line(name,index,more.length)).join('')}</div><button class="az-sr-items-more-btn" type="button" data-sr-items-more="${esc(r.id)}" aria-expanded="false">+${more.length} more ▾</button>`:''}</div>`;
    }else{
      const itemText=itemNames.slice(0,2).join(', ')+(itemNames.length>2?` +${itemNames.length-2}`:'');
      itemHtml=`<div>${esc(itemText||'Purchase')}</div>`;
    }
    const parts=paBmDetails.get(r);
    if(parts&&totalRowQty(r)===1)itemHtml='<div>'+esc((parts[0].items[0].compactName||parts[0].items[0].name||'').startsWith('BM')?'BM':'PA')+' ('+parts.length+' unit)</div>';
    if(parts)itemHtml+='<details class="az-payment-parts"><summary>'+parts.length+' item · 1 bayaran</summary>'+parts.map(p=>'<div>'+esc(p.items.map(i=>i.compactName||i.name).join(', '))+' · '+money(p.gross)+'</div>').join('')+'</details>';
    const docType=documentKindForStatus(r.status);const docLabel=docType==='quotation'?'QUOTATION':(docType==='invoice'?'INVOICE':'RECEIPT');const docNo=currentDocumentNo(r);const rowId=esc(r.id);const label=docType==='quotation'?'Quotation':(docType==='invoice'?'Invoice':'Receipt');const selected=selectedRowIds.has(r.id);
    const actions=[];
    if(isRecognizedPayment(r.status)){
      actions.push(iconActionButton('invoice','Download original Invoice PDF',`data-sr-doc-download="invoice" data-sr-row="${rowId}"`));
    }
    actions.push(
      iconActionButton(docType,`Download ${label} PDF`,`data-sr-doc-download="${docType}" data-sr-row="${rowId}"`),
      window.AZOBSSCustomerWhatsApp1542?.action(r.customerPhone,{className:'az-sr-icon-btn wa',iconOnly:true})||iconActionButton('whatsapp','Customer contact unavailable — refresh this page','disabled data-customer-whatsapp'),
      iconActionButton('share',`Share ${label} options`,`data-sr-doc-share="panel" data-sr-doc-type="${docType}" data-sr-row="${rowId}"`),
      iconActionButton('print',`Print ${label}`,`data-sr-doc-print="${docType}" data-sr-row="${rowId}"`)
    );
    if(r.source==='website'&&r.sourceName==='premiumOrders'&&r.paymentMethod==='chip'&&r.status==='pending'&&
      ['software','cad'].includes(r.category)&&r.orderId){
      actions.push('<button class="btn" type="button" data-sr-chip-cancel="'+rowId+'">Cancel CHIP</button>');
    }
    if(r.source==='manual'&&docType==='quotation'){
      if(normalizeStatus(r.status)!=='quote-accepted')actions.push(iconActionButton('accept','Accept quotation',`data-sr-quote-accept="${rowId}"`));
      if(['quote-accepted','quote-sent','quote-draft'].includes(normalizeStatus(r.status)))actions.push(iconActionButton('convert','Convert quotation to invoice',`data-sr-quote-convert="${rowId}"`));
    }
    if(r.source==='manual'&&docType==='invoice'&&['pending','deposit-paid'].includes(normalizeStatus(r.status))&&el('salesReceiptChipLinkDialog'))actions.push(
      '<button class="btn" type="button" data-sr-chip-link="'+rowId+'">CHIP Link</button>');
    if(r.source==='manual'&&docType==='invoice'&&normalizeStatus(r.status)==='pending'&&rowUsesToyyibPay(r))actions.push(iconActionButton('pay','Open ToyyibPay payment page',`data-sr-open-payment="${rowId}"`));
    if(normalizeStatus(r.status)==='paid'){
      const nextSent=r.receiptSent===true?'0':'1';
      actions.push(iconActionButton(r.receiptSent===true?'deliverysent':'delivery',r.receiptSent===true?'Mark receipt as NOT SENT':'Mark receipt as SENT',`data-sr-receipt-sent-toggle="${rowId}" data-sr-next-sent="${nextSent}"`));
    }
    if(refForLedger(r))actions.push(`<button class="az-sr-icon-btn" type="button" title="Buka Shipping Labels untuk pesanan ini" aria-label="Buka Shipping Labels untuk pesanan ini" data-sr-shipping="${rowId}">Ship</button>`);
    if(canCreatePO(r))actions.push(`<button class="az-sr-icon-btn po" type="button" title="Create Purchase Order" aria-label="Create Purchase Order" data-sr-create-po="${rowId}">PO</button>`);
    if(r.editable)actions.push(iconActionButton('edit',`Edit ${label}`,`data-sr-edit="${rowId}"`));
    actions.push(iconActionButton('delete',`Delete ${label}`,`data-sr-delete-row="${rowId}"`));
    const paid=isRecognizedPayment(r.status);
    const depositPaid=normalizeStatus(r.status)==='deposit-paid';
    const partialReceived=!paid&&!depositPaid?receivedAmount(r):0;
    const grossCell=paid
      ? money(r.gross)
      : depositPaid
        ? `<span class="az-sr-deposit-received">${money(receivedAmount(r))}</span><div class="az-sr-subtext az-sr-due">Due ${money(outstandingAmount(r))}</div>`
        : partialReceived>0
          ? `<span class="az-sr-deposit-received">${money(partialReceived)}</span><div class="az-sr-subtext az-sr-due">Due ${money(outstandingAmount(r))}</div>`
          : `<span class="az-sr-unrecognized">${money(0)}</span><div class="az-sr-subtext az-sr-due">Due ${money(outstandingAmount(r))}</div>`;
    const costCell=paid?money(r.totalCost):`<span class="az-sr-unrecognized">${money(0)}</span>`;
    const profitValue=paid?num(r.profit):0;
    const profitCell=paid?money(profitValue):`<span class="az-sr-unrecognized">${money(0)}</span><div class="az-sr-subtext">Not recognized</div>`;
    const serviceRef=isServiceNoteSale(r)?`<div class="az-sr-subtext">${esc(r.sourceServiceIntakeReference)}</div>`:'';
    return `<tr class="${selected?'az-sr-row-selected':''}" data-sr-table-row="${rowId}"><td class="az-sr-select-cell"><input class="az-sr-row-select" type="checkbox" data-sr-select="${rowId}" aria-label="Select ${esc(label)} ${esc(docNo)}"${selected?' checked':''}></td><td><div class="az-sr-doc-kind ${docType}">${docLabel}</div><div class="az-sr-receipt-no">${esc(docNo)}</div><div class="az-sr-subtext">${formatDate(currentDocumentDateMs(r))}</div></td><td><div class="az-sr-customer">${esc(r.customerName)}</div><div class="az-sr-subtext" title="${esc(window.AZPhone.title(r.customerPhone))}">${esc(window.AZPhone.display(r.customerPhone)||r.customerEmail||'-')}</div></td><td>${sourcePill(r)}${serviceRef}<div class="az-sr-subtext">${esc(categoryLabel(r.category))}</div></td><td class="az-sr-items-payment">${itemHtml}<div class="az-sr-subtext">${esc(paymentMethodDisplay(r))}</div></td><td class="az-sr-qty-cell">${esc(qtyText)}</td><td>${statusPill(r.status,r)}${receiptDeliveryBadge(r)}${parcelStatusBadge(r)}${heldSales.has(r)?'<div class="az-sr-subtext">'+esc(heldSales.get(r))+' · excluded</div>':''}</td><td class="az-sr-money">${grossCell}</td><td class="az-sr-money">${costCell}</td><td class="az-sr-money ${profitValue>=0?'az-sr-profit':'az-sr-loss'}">${profitCell}</td><td><div class="az-sr-actions">${actions.join('')}</div></td></tr>`;
  }).join('')||`<tr><td colspan="11"><div class="az-sr-empty" role="status">${esc(emptySalesMessage())}</div></td></tr>`;
  if(el('salesReceiptPageInfo'))el('salesReceiptPageInfo').textContent=`Page ${currentPage} / ${pages} • ${visibleRows.length} record(s)`;
  if(el('salesReceiptPrev'))el('salesReceiptPrev').disabled=currentPage<=1;if(el('salesReceiptNext'))el('salesReceiptNext').disabled=currentPage>=pages;
  updateBulkUI();
}
function parseManualDocumentSequence(value){
  // Legacy 4-digit document numbers remain readable. New numbers use 6 digits.
  const match=String(value||'').trim().match(/^AZ([QIR])-(\d{8})-(\d{4,})$/i);if(!match)return null;
  const letter=match[1].toUpperCase();return {kind:letter==='Q'?'quotation':(letter==='I'?'invoice':'receipt'),dateKey:match[2],sequence:Number(match[3])||0};
}
function sequenceState(rows=[...manualRows,...websiteRows],excludeId=''){
  // v1050: the numeric sequence is global across Manual + NEW Automatic sales. Historical automatic IDs are preserved. The YYYYMMDD part
  // remains in the document number for quick human-readable date reference.
  const usedExact=new Set();let maxGlobal=0;
  rows.forEach(row=>{
    if(excludeId&&String(row.docId||row.id)===String(excludeId))return;
    const rowKeys=new Set();
    [row.invoiceNo,row.receiptNo,row.documentNo,currentDocumentNo(row)].filter(Boolean).forEach(value=>{
      const parsed=parseManualDocumentSequence(value);if(!parsed)return;
      rowKeys.add(`${parsed.dateKey}-${parsed.sequence}`);
      maxGlobal=Math.max(maxGlobal,parsed.sequence);
    });
    rowKeys.forEach(key=>usedExact.add(key));
  });
  return {usedExact,maxGlobal};
}
function nextDocumentNo(type='receipt',dateMs=Date.now(),rows=manualRows,excludeId=''){
  const kind=type==='quotation'?'quotation':(type==='invoice'?'invoice':'receipt');const prefix=kind==='quotation'?'AZQ':(kind==='invoice'?'AZI':'AZR');const date=malaysiaDateKey(dateMs);const state=sequenceState(rows,excludeId);const next=state.maxGlobal+1;
  return `${prefix}-${date}-${String(next).padStart(6,'0')}`;
}
async function freshManualRows(){
  const snap=await getDocs(query(collection(db,'receipts'),limit(FIRESTORE_LIST_LIMIT)));const rows=[];
  snap.forEach(d=>{const data=d.data()||{};if(String(data.source||'')===MANUAL_SOURCE)rows.push(normalizeManual(d.id,data))});return rows;
}
async function reserveGlobalDocumentPair(dateMs=Date.now(),headers){
  const response=await fetch(BACKEND+'/api/admin/sales-document-sequence',{
    method:'POST',headers:headers||await adminBackendHeaders(),body:JSON.stringify({action:'reserve',dateMs:Number(dateMs||Date.now())}),cache:'no-store'
  });
  const text=await response.text();let data={};try{data=JSON.parse(text)}catch(_e){}
  if(!response.ok||data.ok===false||!data.invoiceNo||!data.receiptNo)throw new Error(data.error||`Sales sequence HTTP ${response.status}`);
  return data;
}
async function ensureUniqueManualNumbers(kind,dateMs,excludeId=''){
  const current=kind==='quotation'?editingQuotationNo:(kind==='invoice'?editingInvoiceNo:editingReceiptNo);const parsed=parseManualDocumentSequence(current);
  // Existing documents keep their number. When a Pending invoice becomes Paid,
  // AZR is derived from the same AZI sequence instead of consuming a second sequence.
  if(excludeId&&parsed)return current;
  if(excludeId&&kind==='invoice'&&editingQuotationNo){editingInvoiceNo=deriveInvoiceNo(editingQuotationNo);return editingInvoiceNo;}
  if(excludeId&&kind==='receipt'&&editingInvoiceNo){
    const invoiceParsed=parseManualDocumentSequence(editingInvoiceNo);
    if(invoiceParsed){
      editingReceiptNo=`AZR-${malaysiaDateKey(dateMs)}-${String(invoiceParsed.sequence).padStart(6,'0')}`;
      return editingReceiptNo;
    }
  }
  try{
    const reserved=await reserveGlobalDocumentPair(dateMs);
    editingInvoiceNo=String(reserved.invoiceNo||'').trim();
    if(kind==='quotation'){editingQuotationNo=deriveQuotationNo(editingInvoiceNo);editingInvoiceNo='';editingReceiptNo='';return editingQuotationNo;}
    if(kind==='receipt')editingReceiptNo=String(reserved.receiptNo||'').trim();
    else if(!editingReceiptNo)editingReceiptNo='';
    return kind==='invoice'?editingInvoiceNo:editingReceiptNo;
  }catch(error){
    console.warn('Central sales sequence unavailable; using local compatibility fallback:',error);
  }
  const rows=await freshManualRows();const state=sequenceState([...rows,...websiteRows],excludeId);const dateKey=malaysiaDateKey(dateMs);
  const currentFallback=kind==='quotation'?editingQuotationNo:(kind==='invoice'?editingInvoiceNo:editingReceiptNo);const parsedFallback=parseManualDocumentSequence(currentFallback);
  const exactFree=parsedFallback&&parsedFallback.dateKey===dateKey&&!state.usedExact.has(`${dateKey}-${parsedFallback.sequence}`);
  if(exactFree&&!excludeId&&parsedFallback.sequence>state.maxGlobal)return currentFallback;
  const sequence=state.maxGlobal+1;
  const suffix=`${dateKey}-${String(sequence).padStart(6,'0')}`;
  if(kind==='quotation'){editingQuotationNo=`AZQ-${suffix}`;editingInvoiceNo='';editingReceiptNo='';return editingQuotationNo;}
  editingInvoiceNo=`AZI-${suffix}`;
  if(kind==='receipt')editingReceiptNo=`AZR-${suffix}`;
  return kind==='invoice'?editingInvoiceNo:editingReceiptNo;
}
function categoryOptions(selected='other'){return ['physical','computer-it','software','service','cad','pabm','other'].map(v=>`<option value="${v}"${v===selected?' selected':''}>${categoryLabel(v)}</option>`).join('')}
function addItemRow(item={}){
  const box=el('salesReceiptItems');if(!box)return;
  const row=document.createElement('div');row.className='az-sr-item-row';
  row.innerHTML=`<label>Category<select data-sr-item-category>${categoryOptions(item.category||'other')}</select></label><label class="az-sr-item-name">Product / Service<input data-sr-item-name value="${esc(item.name||'')}" placeholder="Product name"></label><label>Quantity<input data-sr-item-qty type="number" min="0.01" step="0.01" value="${num(item.qty)||1}"></label><label>Unit price (RM)<input data-sr-item-price type="number" min="0" step="0.01" value="${num(item.unitPrice)||0}"></label><label>Unit cost (RM)<input data-sr-item-cost type="number" min="0" step="0.01" value="${num(item.unitCost)||0}"></label><label class="az-sr-item-serial">Serial No.<input data-sr-item-serial value="${esc(item.serialNumber||'')}" placeholder="Optional serial"></label><label class="az-sr-item-warranty">Warranty Until<input data-sr-item-warranty type="date" value="${esc(String(item.warrantyUntil||'').slice(0,10))}"></label><button class="az-sr-remove-item" type="button" title="Remove item">×</button>`;
  box.appendChild(row);
  row.querySelectorAll('input,select').forEach(field=>field.addEventListener('input',recalcForm));
  const remove=row.querySelector('.az-sr-remove-item');
  remove.setAttribute('aria-label','Remove item');
  remove.addEventListener('click',()=>{
    const neighbor=row.nextElementSibling||row.previousElementSibling;
    row.remove();
    recalcForm();
    (neighbor?.querySelector('.az-sr-remove-item')||el('salesReceiptAddItem'))?.focus();
  });
  recalcForm();
}
function collectFormItems(){return [...document.querySelectorAll('#salesReceiptItems .az-sr-item-row')].map(row=>({category:row.querySelector('[data-sr-item-category]')?.value||'other',name:String(row.querySelector('[data-sr-item-name]')?.value||'').trim(),qty:num(row.querySelector('[data-sr-item-qty]')?.value)||1,unitPrice:num(row.querySelector('[data-sr-item-price]')?.value),unitCost:num(row.querySelector('[data-sr-item-cost]')?.value),serialNumber:String(row.querySelector('[data-sr-item-serial]')?.value||'').trim(),warrantyUntil:String(row.querySelector('[data-sr-item-warranty]')?.value||'').slice(0,10)}))}
function formExtras(){return {discount:num(el('salesReceiptDiscount')?.value),shippingCharge:num(el('salesReceiptShippingCharge')?.value),shippingCost:num(el('salesReceiptShippingCost')?.value),paymentFee:num(el('salesReceiptPaymentFee')?.value),commission:num(el('salesReceiptCommission')?.value),otherCost:num(el('salesReceiptOtherCost')?.value)}}
function manualFormUsesToyyibPay(){
  const method=String(el('salesReceiptPaymentMethod')?.value||'');
  return /toyyib/i.test(method);
}
function paymentMethodIsMaybank(value){
  return /^maybank$/i.test(String(value||'').trim());
}
function manualFormUsesMaybank(){
  return paymentMethodIsMaybank(el('salesReceiptPaymentMethod')?.value);
}
function rowUsesToyyibPay(row={}){
  return /toyyib/i.test(String(row.paymentMethod||row.verifiedPaymentMethod||''));
}
function rowUsesMaybank(row={}){
  return paymentMethodIsMaybank(row.paymentMethod||row.verifiedPaymentMethod||'');
}
function pendingMaybankPaymentText(row={}){
  const status=normalizeStatus(row.status);
  if(documentKindForStatus(status)!=='invoice'||!['pending','deposit-paid'].includes(status)||!rowUsesMaybank(row))return '';
  return `Pay remaining ${money(outstandingAmount(row))} to AZOBSS ENTERPRISE | Maybank account number: 562405751585 | QR is included in the invoice PDF.`;
}
function syncManualPaymentFeeDefault(){
  if(editingMode==='website')return;
  const input=el('salesReceiptPaymentFee');if(!input)return;
  if(manualFormUsesToyyibPay()){
    if(num(input.value)<=0){input.value=String(DEFAULT_MANUAL_TOYYIBPAY_FEE_RM);input.dataset.autoToyyibFee='1'}
  }else if(input.dataset.autoToyyibFee==='1'){
    input.value='0';delete input.dataset.autoToyyibFee;
  }
}
function syncToyyibCustomerRequirements(){
  const email=el('salesReceiptCustomerEmail');
  const label=el('salesReceiptCustomerEmailLabelText');
  if(email){
    email.required=false;
    email.placeholder='customer@email.com';
    email.removeAttribute('aria-required');
  }
  if(label)label.textContent='Email (Optional)';
}
let commissionSyncLock=false;
function grossBeforeCommission(){const i=collectFormItems();const ex=formExtras();ex.commission=0;return manualCalc(i,ex).gross;}
function syncCommissionAmountFromPercent(){if(commissionSyncLock)return;commissionSyncLock=true;try{const pct=Math.max(0,Math.min(100,num(el('salesReceiptCommissionPercent')?.value)));const gross=grossBeforeCommission();if(el('salesReceiptCommission'))el('salesReceiptCommission').value=(gross*pct/100).toFixed(2);}finally{commissionSyncLock=false}}
function syncCommissionPercentFromAmount(){if(commissionSyncLock)return;commissionSyncLock=true;try{const gross=grossBeforeCommission(),amt=num(el('salesReceiptCommission')?.value);if(el('salesReceiptCommissionPercent'))el('salesReceiptCommissionPercent').value=gross?((amt/gross)*100).toFixed(2):'0';}finally{commissionSyncLock=false}}
function recalcForm(){
  if(!commissionSyncLock&&String(el('salesReceiptCommissionPercent')?.value||'').trim()!=='')syncCommissionAmountFromPercent();
  const c=manualCalc(collectFormItems(),formExtras());const status=normalizeStatus(el('salesReceiptFormStatus')?.value);const recognized=isRecognizedPayment(status);const depositPaid=status==='deposit-paid';
  const set=(id,v)=>{if(el(id))el(id).textContent=money(v)};
  const manualReceived=Math.min(c.gross,clampMoney(el('salesReceiptAmountReceived')?.value||0));
  const formAmountDue=recognized?0:(depositPaid?clampMoney(c.gross*0.5):clampMoney(Math.max(0,c.gross-manualReceived)));
  set('salesReceiptCalcSubtotal',c.subtotal);set('salesReceiptCalcProductCost',c.productCost);set('salesReceiptCalcGross',recognized?c.gross:formAmountDue);set('salesReceiptCalcCosts',recognized?c.totalCost:0);set('salesReceiptCalcProfit',recognized?c.profit:0);
  if(el('salesReceiptCalcGrossLabel'))el('salesReceiptCalcGrossLabel').textContent=recognized?'Total Paid':(depositPaid?'Balance Due (50%)':(manualReceived>0?'Outstanding Balance':'Amount Due'));
  if(el('salesReceiptCalcCostsLabel'))el('salesReceiptCalcCostsLabel').textContent=recognized?'Recognized Costs':'Costs (after Paid)';
  if(el('salesReceiptCalcProfitLabel'))el('salesReceiptCalcProfitLabel').textContent=recognized?'Net Profit':'Net Profit (after Paid)';
}
function setFormControlLocked(id,locked,title=''){
  const node=el(id);if(!node)return;node.disabled=!!locked;node.title=locked?title:'';
}
function syncMaybankAccountField(){
  const select=el('salesReceiptMaybankAccount');
  if(!select)return;
  const status=normalizeStatus(el('salesReceiptFormStatus')?.value);
  const method=paymentFilterKey(el('salesReceiptPaymentMethod')?.value);
  const enabled=['paid','deposit-paid','refunded'].includes(status)&&BANK_PAYMENT_METHODS.has(method);
  select.disabled=!enabled;
  el('salesReceiptMaybankAccountLabel').hidden=!enabled;
}
function selectedMaybankAccount(){
  const select=el('salesReceiptMaybankAccount');
  return select&&!select.disabled&&MAYBANK_PAYMENT_ACCOUNTS.has(select.value)?select.value:'';
}
function configureFormMode(row=null){
  syncMaybankAccountField();
  const website=editingMode==='website';
  const lockedTitle='Automatic website purchase: document number, amount, date, quantity, price and accounting values stay locked to the original transaction.';
  ['salesReceiptSaleDate','salesReceiptDiscount','salesReceiptShippingCharge','salesReceiptShippingCost','salesReceiptPaymentFee','salesReceiptCommissionPercent','salesReceiptCommission','salesReceiptOtherCost','salesReceiptCommissionStaffSearch','salesReceiptCommissionStaffClear'].forEach(id=>setFormControlLocked(id,website,lockedTitle));
  if(website){
    setFormControlLocked('salesReceiptFormStatus',false);
    setFormControlLocked('salesReceiptPaymentMethod',false);
  }else{
    setFormControlLocked('salesReceiptFormStatus',false);
    // v1067: Pending manual invoices can use ToyyibPay OR Maybank.
    setFormControlLocked('salesReceiptPaymentMethod',false);
  }
  const add=el('salesReceiptAddItem');if(add){add.hidden=website;add.disabled=website}
  document.querySelectorAll('#salesReceiptItems .az-sr-item-row').forEach(itemRow=>{
    itemRow.querySelectorAll('[data-sr-item-category],[data-sr-item-qty],[data-sr-item-price],[data-sr-item-cost]').forEach(node=>{node.disabled=website;node.title=website?lockedTitle:''});
    const name=itemRow.querySelector('[data-sr-item-name]');if(name){name.disabled=false;name.title=website?'You may edit the description shown on the invoice / receipt.':''}
    const remove=itemRow.querySelector('.az-sr-remove-item');if(remove){remove.hidden=website;remove.disabled=website}
  });
  const depositTermsToggle=el('salesReceiptShowDepositTerms');
  const depositTermsWrap=document.querySelector('[data-sr-deposit-terms-toggle]');
  const currentKind=documentKindForStatus(el('salesReceiptFormStatus')?.value);
  const invoiceMode=currentKind==='invoice';const quotationMode=currentKind==='quotation';
  const quoteFields=el('salesReceiptQuoteFields');if(quoteFields)quoteFields.hidden=!quotationMode;
  const paymentLabel=el('salesReceiptPaymentMethodLabel');if(paymentLabel)paymentLabel.style.display=quotationMode?'none':'';
  setFormControlLocked('salesReceiptPaymentMethod',quotationMode,quotationMode?'Quotation has no payment method until converted to Invoice.':'');
  const commissionCard=document.querySelector('.az1194-invoice-commission-card');if(commissionCard)commissionCard.style.display=quotationMode?'none':'';
  if(depositTermsWrap)depositTermsWrap.hidden=!invoiceMode;
  if(depositTermsToggle){depositTermsToggle.disabled=!invoiceMode;depositTermsToggle.title=invoiceMode?'Tick to show Deposit Terms on the invoice PDF.':'Deposit Terms apply to invoices only.'}
  const note=document.querySelector('.az-sr-status-note');if(note){
    if(website){
      const sourceRow=row||findRow(editingWebsiteRowId)||{};
      const verifiedStatus=normalizeStatus(sourceRow.verifiedStatus||sourceRow.status);
      const verifiedMethod=String(sourceRow.verifiedPaymentMethod||sourceRow.paymentMethod||'-');
      note.innerHTML=`<b>Website Auto Invoice / Receipt</b> — Status and Payment Method may be changed by Admin as a <b>manual override</b>. Verified transaction: <b>${esc(verifiedStatus.toUpperCase())}</b> • <b>${esc(verifiedMethod)}</b>. Original gateway IDs, amount and order references remain untouched. <b>Manual Paid does not unlock customer downloads or become a ToyyibPay verified payment.</b>`;
    }else if(documentKindForStatus(el('salesReceiptFormStatus')?.value)==='quotation')note.innerHTML='<b>Quotation</b> ialah tawaran harga sahaja dan <b>bukan tuntutan bayaran</b>. Ia tidak masuk Gross, Costs atau Net Profit. Selepas customer setuju, gunakan <b>Convert to Invoice</b>.';
    else note.innerHTML='<b>Pending = Invoice</b> (belum dikira sebagai jualan) &nbsp;•&nbsp; <b>Paid = Receipt</b> (terus masuk Gross, Costs dan Net Profit).';
  }
}
function syncFormDocumentMode(initial=false){
  const input=el('salesReceiptReceiptNo');if(!input)return;
  const status=normalizeStatus(el('salesReceiptFormStatus')?.value);const kind=documentKindForStatus(status);const label=kind==='quotation'?'Quotation':(kind==='invoice'?'Invoice':'Receipt');
  if(editingMode==='website'){
    input.value=kind==='invoice'?editingInvoiceNo:editingReceiptNo;input.dataset.mode=kind;
    if(el('salesReceiptDocumentNoLabel'))el('salesReceiptDocumentNoLabel').textContent=label+' No';
    if(el('salesReceiptDialogTitle'))el('salesReceiptDialogTitle').textContent=`Edit Website ${label}`;
    if(el('salesReceiptItemsTitle'))el('salesReceiptItemsTitle').textContent=label+' Items';
    if(el('salesReceiptSave'))el('salesReceiptSave').textContent='Save '+label+' Changes';
    syncToyyibCustomerRequirements();configureFormMode();return;
  }
  const previous=input.dataset.mode||'';
  if(!initial&&previous==='quotation')editingQuotationNo=String(input.value||editingQuotationNo).trim();
  if(!initial&&previous==='invoice')editingInvoiceNo=String(input.value||editingInvoiceNo).trim();
  if(!initial&&previous==='receipt')editingReceiptNo=String(input.value||editingReceiptNo).trim();
  if(kind==='quotation'){if(!editingQuotationNo)editingQuotationNo=editingInvoiceNo?deriveQuotationNo(editingInvoiceNo):nextDocumentNo('quotation');input.value=editingQuotationNo}
  else if(kind==='invoice'){if(!editingInvoiceNo)editingInvoiceNo=editingQuotationNo?deriveInvoiceNo(editingQuotationNo):(editingReceiptNo?deriveInvoiceNo(editingReceiptNo):nextDocumentNo('invoice'));input.value=editingInvoiceNo}
  else{if(!editingReceiptNo)editingReceiptNo=editingInvoiceNo?deriveReceiptNo(editingInvoiceNo):nextDocumentNo('receipt');input.value=editingReceiptNo}
  input.dataset.mode=kind;
  if(el('salesReceiptDocumentNoLabel'))el('salesReceiptDocumentNoLabel').textContent=label+' No';
  if(el('salesReceiptDialogTitle'))el('salesReceiptDialogTitle').textContent=`${editingDocId?'Edit':'Create'} Manual ${label}`;
  if(el('salesReceiptItemsTitle'))el('salesReceiptItemsTitle').textContent=label+' Items';
  if(el('salesReceiptSave'))el('salesReceiptSave').textContent='Save '+label;
  const paymentSelect=el('salesReceiptPaymentMethod');
  if(paymentSelect){
    paymentSelect.disabled=false;
    paymentSelect.title='';
    if(status==='pending'&&!String(paymentSelect.value||'').trim())paymentSelect.value='Maybank';
  }
  syncManualPaymentFeeDefault();syncToyyibCustomerRequirements();configureFormMode();
  const serviceReference=el('salesReceiptServiceNoteRef');
  if(serviceReference){
    serviceReference.hidden=!editingServiceNote;
    serviceReference.textContent=editingServiceNote
      ?'Service Note '+editingServiceNote.reference+(status==='paid'&&editingOriginalStatus!=='paid'
        ?' · Sahkan jumlah, kaedah dan penerimaan bayaran sebelum simpan resit.':'')
      :'';
  }
}
function openForm(row=null){
  const poButton=el('salesReceiptCreatePO');
  if(poButton){poButton.hidden=!canCreatePO(row);poButton.dataset.srCreatePo=row?.id||'';}
  editingMode=row?.source==='website'?'website':'manual';
  editingWebsiteRowId=editingMode==='website'?String(row?.id||''):'';
  editingAutoTargetKey=editingMode==='website'?autoInvoiceEditKey(row):'';
  editingAutoOverrideDocId=editingMode==='website'?String(row?.autoInvoiceEditDocId||autoInvoiceEditDocIdFromKey(editingAutoTargetKey)):'';
  editingDocId=editingMode==='manual'?(row?.docId||''):'';editingOriginalStatus=normalizeStatus(row?.status||'pending');editingQuotationNo=row?quotationNoForRow(row):'';editingInvoiceNo=row?invoiceNoForRow(row):'';editingReceiptNo=row?receiptNoForRow(row):'';
  editingSourceBookingId=editingMode==='manual'?String(row?.sourceBookingId||row?.bookingId||'').trim():'';editingSourceBookingSnapshot=editingMode==='manual'?(row?.sourceBookingSnapshot||null):null;
  editingServiceNote=editingMode==='manual'&&row?.sourceServiceIntakeId
    ?{id:row.sourceServiceIntakeId,reference:row.sourceServiceIntakeReference,existing:row.docId?row:null}
    :null;
  const paymentSelect=el('salesReceiptPaymentMethod');
  paymentSelect.querySelector('[data-sr-existing-payment-method]')?.remove();
  const payment=String(row?.paymentMethod||(editingMode==='website'?(row?.verifiedPaymentMethod||'Other'):'Maybank'));
  let option=Array.from(paymentSelect.options).find(entry=>entry.value.toLowerCase()===payment.toLowerCase());
  if(!option){
    option=new Option(payment,payment);
    option.dataset.srExistingPaymentMethod='';
    paymentSelect.add(option);
  }
  paymentSelect.value=option.value;
  const accountSelect=el('salesReceiptMaybankAccount');
  if(accountSelect)accountSelect.value=MAYBANK_PAYMENT_ACCOUNTS.has(row?.salesFilterMaybankAccount)?row.salesFilterMaybankAccount:'';
  const documentDateMs=row?currentDocumentDateMs(row):0;
  el('salesReceiptSaleDate').value=localDateTimeInput(documentDateMs||Date.now());
  el('salesReceiptFormStatus').value=row?.status||'pending';el('salesReceiptCustomerName').value=row?.customerName||'';window.AZPhone.set(el('salesReceiptCustomerPhone'),row?.customerPhone);el('salesReceiptCustomerEmail').value=row?.customerEmail||'';el('salesReceiptCustomerAddress').value=row?.customerAddress||'';el('salesReceiptDiscount').value=num(row?.discount)||0;el('salesReceiptShippingCharge').value=num(row?.shippingCharge)||0;el('salesReceiptShippingCost').value=num(row?.shippingCost)||0;
  if(el('salesReceiptCustomerType'))el('salesReceiptCustomerType').value=row?.customerType||'individual';if(el('salesReceiptCustomerTin'))el('salesReceiptCustomerTin').value=row?.customerTin||'';if(el('salesReceiptCustomerIdType'))el('salesReceiptCustomerIdType').value=row?.customerIdType||'';if(el('salesReceiptCustomerIdNo'))el('salesReceiptCustomerIdNo').value=row?.customerIdNo||row?.customerBrn||'';if(el('salesReceiptDueDate'))el('salesReceiptDueDate').value=String(row?.dueDate||'').slice(0,10);if(el('salesReceiptPaymentTerms'))el('salesReceiptPaymentTerms').value=row?.paymentTerms||'';
  if(el('salesReceiptAmountReceived'))el('salesReceiptAmountReceived').value=row?receivedAmount(row):0;
  if(el('salesReceiptPaymentReference'))el('salesReceiptPaymentReference').value=row?.paymentReference||'';
  const paymentFeeInput=el('salesReceiptPaymentFee');if(paymentFeeInput){paymentFeeInput.value=num(row?.paymentFee)||0;delete paymentFeeInput.dataset.autoToyyibFee}
  el('salesReceiptCommission').value=num(row?.commission)||0;if(el('salesReceiptCommissionPercent'))el('salesReceiptCommissionPercent').value=num(row?.commissionPercent||row?.commissionRate)||(num(row?.gross)>0?((num(row?.commission)/num(row?.gross))*100).toFixed(2):0);el('salesReceiptOtherCost').value=num(row?.otherCost)||0;
  const savedStaff=(row?.commissionStaffUsername||row?.commissionStaffUid)?{username:row.commissionStaffUsername||'',uid:row.commissionStaffUid||'',email:row.commissionStaffEmail||'',role:row.commissionStaffRole||'',name:row.commissionStaffName||row.commissionStaffUsername||'',phone:row.commissionStaffPhone||''}:null;setCommissionStaff(savedStaff);el('salesReceiptNotes').value=row?.notes||'';
  const depositTermsToggle=el('salesReceiptShowDepositTerms');if(depositTermsToggle)depositTermsToggle.checked=row?.showDepositTerms===true;
  const quoteValid=el('salesReceiptQuoteValidUntil');if(quoteValid)quoteValid.value=String(row?.quotationValidUntil||'').slice(0,10);
  const numberInput=el('salesReceiptReceiptNo');numberInput.value='';numberInput.dataset.mode='';syncFormDocumentMode(true);
  const box=el('salesReceiptItems');box.innerHTML='';(row?.items?.length?row.items:[{category:'other',name:'',qty:1,unitPrice:0,unitCost:0}]).forEach(addItemRow);configureFormMode(row);recalcForm();hideRegisteredCustomerSuggestions();el('salesReceiptDialog').hidden=false;document.body.style.overflow='hidden';
  if(editingMode==='manual')loadRegisteredCustomerLookup().catch(()=>{});
  setTimeout(()=>el('salesReceiptCustomerName')?.focus(),50);
}
function openQuotationForm(){openForm({source:'manual',status:'quote-draft',customerName:'',items:[{category:'other',name:'',qty:1,unitPrice:0,unitCost:0}],paymentMethod:'Other',quotationValidUntil:''});editingDocId='';editingOriginalStatus='quote-draft';syncFormDocumentMode(true);}
function closeForm(){
  editingServiceNote=null;
  const reference=el('salesReceiptServiceNoteRef');
  if(reference){reference.hidden=true;reference.textContent='';}
  hideRegisteredCustomerSuggestions();hideCommissionStaffSuggestions();selectedCommissionStaff=null;
  el('salesReceiptDialog').hidden=true;document.body.style.overflow='';editingDocId='';editingOriginalStatus='';editingInvoiceNo='';editingReceiptNo='';editingSourceBookingId='';editingSourceBookingSnapshot=null;editingMode='manual';editingWebsiteRowId='';editingAutoTargetKey='';editingAutoOverrideDocId='';configureFormMode();
}
async function saveWebsiteEditForm(){
  const user=await waitForUser();if(!user)return notify('Admin login not ready. Please sign in again.',true);
  const row=findRow(editingWebsiteRowId);if(!row||row.source!=='website')return notify('Website invoice / receipt record is no longer available. Refresh and try again.',true);
  const customer=String(el('salesReceiptCustomerName')?.value||'').trim();const customerEmail=String(el('salesReceiptCustomerEmail')?.value||'').trim().toLowerCase();const items=collectFormItems();
  if(!customer)return notify('Enter customer name.',true);if(customerEmail&&!validCustomerEmail(customerEmail)){el('salesReceiptCustomerEmail')?.focus();return notify('Enter a valid email address or leave it blank.',true)}if(!items.length||items.some(i=>!i.name))return notify('Enter a description for every item.',true);
  const targetKey=editingAutoTargetKey||autoInvoiceEditKey(row);if(!targetKey)return notify('Automatic transaction key is missing. Refresh and try again.',true);
  const overrideId=editingAutoOverrideDocId||autoInvoiceEditDocIdFromKey(targetKey);const now=Date.now();
  const verifiedStatus=normalizeStatus(row.verifiedStatus||row.status);
  const verifiedPaymentMethod=String(row.verifiedPaymentMethod||row.paymentMethod||'').trim();
  const desiredStatus=normalizeStatus(el('salesReceiptFormStatus')?.value||row.status);
  const desiredPaymentMethod=String(el('salesReceiptPaymentMethod')?.value||row.paymentMethod||'Other').trim()||'Other';
  if(!['pending','paid','refunded','cancelled'].includes(desiredStatus))return notify('Choose a valid status: Pending, Paid, Refunded or Cancelled.',true);
  const statusOverride=desiredStatus!==verifiedStatus?desiredStatus:'';
  const paymentMethodOverride=desiredPaymentMethod.toLowerCase()!==verifiedPaymentMethod.toLowerCase()?desiredPaymentMethod:'';
  const payload={uid:user.uid,source:AUTO_INVOICE_EDIT_SOURCE,targetKey,targetSourceName:String(row.sourceName||''),targetDocId:String(row.docId||''),targetOrderId:String(row.orderId||row.paymentOrderId||''),invoiceNo:invoiceNoForRow(row),receiptNo:receiptNoForRow(row),customerName:customer,customerPhone:window.AZPhone.read(el('salesReceiptCustomerPhone')),customerEmail,customerAddress:String(el('salesReceiptCustomerAddress')?.value||'').trim(),itemNames:items.map(i=>String(i.name||'').trim()),notes:String(el('salesReceiptNotes')?.value||'').trim(),showDepositTerms:el('salesReceiptShowDepositTerms')?.checked===true,statusOverride,paymentMethodOverride,salesFilterMaybankAccount:selectedMaybankAccount(),verifiedStatusSnapshot:verifiedStatus,verifiedPaymentMethodSnapshot:verifiedPaymentMethod,overrideUpdatedAtMs:now,updatedAt:serverTimestamp(),updatedAtMs:now,editedByUid:user.uid,editedByEmail:user.email||''};
  const btn=el('salesReceiptSave');const label=documentKindForStatus(desiredStatus)==='invoice'?'Invoice':'Receipt';btn.disabled=true;btn.textContent='Saving...';
  try{
    await setDoc(doc(db,'receipts',overrideId),payload,{merge:true});autoInvoiceEditByKey.set(targetKey.toLowerCase(),{...payload,_docId:overrideId});applyAutoInvoiceEdit(row);closeForm();
    const overrideNotes=[];if(statusOverride)overrideNotes.push(`${verifiedStatus.toUpperCase()} → ${desiredStatus.toUpperCase()} (Manual Override)`);if(paymentMethodOverride)overrideNotes.push(`${verifiedPaymentMethod||'-'} → ${desiredPaymentMethod}`);
    notify(`Website ${label.toLowerCase()} updated.${overrideNotes.length?' '+overrideNotes.join(' • ')+'.':''} Verified payment/order data was not changed.`);await loadData({force:true});
  }catch(e){console.error(e);notify('Save failed: '+(e.message||e),true)}finally{btn.disabled=false;btn.textContent='Save '+label+' Changes'}
}
async function syncManualInvoiceCommission(savedId,payload,c){
  try{const headers=await adminBackendHeaders();const productName=(payload.items||[]).map(i=>i.name).filter(Boolean).slice(0,3).join(' + ')||('Manual Invoice '+(payload.invoiceNo||payload.documentNo||savedId));const res=await fetch(BACKEND+'/api/admin/manual-invoice-commission',{method:'POST',headers,body:JSON.stringify({invoiceDocId:savedId,invoiceNo:payload.invoiceNo||payload.documentNo||'',paymentStatus:payload.status,saleAmount:c.gross,commissionAmount:c.commission,commissionRate:payload.commissionPercent||0,staffUsername:payload.commissionStaffUsername||'',staffUid:payload.commissionStaffUid||'',staffEmail:payload.commissionStaffEmail||'',staffRole:payload.commissionStaffRole||'',customerName:payload.customerName||'',productName,note:'Linked from Sales & Receipts manual invoice.'})});const data=await res.json().catch(()=>({}));if(!res.ok||data.ok===false)throw new Error(data.error||`HTTP ${res.status}`);return data;}catch(error){console.error('Manual invoice commission sync failed:',error);throw error;}
}
async function saveForm(){
  if(!editingServiceNote)return saveSalesDocument();
  if(savingServiceDocument)return;
  savingServiceDocument=true;
  const controls=['salesReceiptSave','salesReceiptDialogClose','salesReceiptCancel'].map(el);
  controls.forEach(control=>control.disabled=true);
  try{await saveSalesDocument();}
  catch(error){notify('Save failed: '+error.message,true);}
  finally{
    savingServiceDocument=false;
    controls.forEach(control=>control.disabled=false);
  }
}
async function saveSalesDocument(){
  if(editingMode==='website')return saveWebsiteEditForm();
  const user=await waitForUser();if(!user)return notify('Admin login not ready.',true);
  const customer=String(el('salesReceiptCustomerName')?.value||'').trim();const items=collectFormItems();if(!customer)return notify('Enter customer name.',true);if(!items.length||items.some(i=>!i.name))return notify('Enter a name for every item.',true);if(items.some(i=>i.qty<=0))return notify('Quantity must be more than zero.',true);
  const status=normalizeStatus(el('salesReceiptFormStatus')?.value);const kind=documentKindForStatus(status);const recognized=isRecognizedPayment(status);const numberInput=el('salesReceiptReceiptNo');
  const customerEmail=String(el('salesReceiptCustomerEmail')?.value||'').trim().toLowerCase();
  if(customerEmail&&!validCustomerEmail(customerEmail)){
    el('salesReceiptCustomerEmail')?.focus();
    return notify('Enter a valid customer email or leave the email field blank.',true);
  }
  if(kind==='quotation')editingQuotationNo=String(numberInput?.value||editingQuotationNo||nextDocumentNo('quotation')).trim();
  else if(kind==='invoice')editingInvoiceNo=String(numberInput?.value||editingInvoiceNo||(editingQuotationNo?deriveInvoiceNo(editingQuotationNo):(editingReceiptNo?deriveInvoiceNo(editingReceiptNo):nextDocumentNo('invoice')))).trim();
  else editingReceiptNo=String(numberInput?.value||editingReceiptNo||(editingInvoiceNo?deriveReceiptNo(editingInvoiceNo):nextDocumentNo('receipt'))).trim();
  const c=manualCalc(items,formExtras());const commissionPercent=num(el('salesReceiptCommissionPercent')?.value);if(c.commission>0&&!selectedCommissionStaff)return notify('Pilih Staff / Manager untuk commission ini.',true);const dateRaw=el('salesReceiptSaleDate')?.value||localDateTimeInput();const saleDateMs=parseMalaysiaDateTime(dateRaw);const categories=[...new Set(c.items.map(i=>i.category))];
  const serviceNote=editingServiceNote;
  const existing=serviceNote?.existing||manualRows.find(r=>r.docId===editingDocId);
  const transitionedToPaid=status==='paid'&&editingOriginalStatus!=='paid';
  const transitionedToDeposit=status==='deposit-paid'&&editingOriginalStatus!=='deposit-paid';
  if(serviceNote&&status==='paid'&&(!editingDocId||transitionedToPaid)&&c.gross<=0){
    return notify('Masukkan jumlah bayaran sebenar sebelum simpan resit.',true);
  }
  await ensureUniqueManualNumbers(kind,saleDateMs,editingDocId);if(numberInput)numberInput.value=kind==='quotation'?editingQuotationNo:(kind==='invoice'?editingInvoiceNo:editingReceiptNo);
  const documentNo=kind==='quotation'?editingQuotationNo:(kind==='invoice'?editingInvoiceNo:editingReceiptNo);
  const depositPaid=status==='deposit-paid';const depositValue=depositPaid?clampMoney(c.gross*0.5):0;const requestedReceived=clampMoney(el('salesReceiptAmountReceived')?.value||existing?.paidGross||0);const paidGross=recognized?c.gross:(depositPaid?depositValue:Math.min(c.gross,requestedReceived));const payload={uid:user.uid,source:MANUAL_SOURCE,documentType:kind,documentNo,quotationNo:editingQuotationNo||'',invoiceNo:kind==='quotation'?'':(editingInvoiceNo||''),receiptNo:editingReceiptNo||'',quotationDateMs:kind==='quotation'?(num(existing?.quotationDateMs)||saleDateMs):(num(existing?.quotationDateMs)||0),quotationValidUntil:String(el('salesReceiptQuoteValidUntil')?.value||existing?.quotationValidUntil||'').slice(0,10),paymentRecognized:recognized,depositPercent:depositPaid?50:0,depositAmount:depositValue,amountDue:recognized?0:clampMoney(Math.max(0,c.gross-paidGross)),paidGross,partialPaymentAmount:paidGross,recognizedTotalCost:recognized?c.totalCost:0,recognizedProfit:recognized?c.profit:0,invoiceDateMs:num(existing?.invoiceDateMs)||(kind==='invoice'?saleDateMs:(num(existing?.saleDateMs)||saleDateMs)),customerName:customer,customerPhone:window.AZPhone.read(el('salesReceiptCustomerPhone')),customerEmail,customerAddress:String(el('salesReceiptCustomerAddress')?.value||'').trim(),customerType:String(el('salesReceiptCustomerType')?.value||existing?.customerType||'individual'),customerTin:String(el('salesReceiptCustomerTin')?.value||'').trim(),customerIdType:String(el('salesReceiptCustomerIdType')?.value||'').trim(),customerIdNo:String(el('salesReceiptCustomerIdNo')?.value||'').trim(),customerBrn:String(el('salesReceiptCustomerIdType')?.value||'')==='BRN'?String(el('salesReceiptCustomerIdNo')?.value||'').trim():'',dueDate:String(el('salesReceiptDueDate')?.value||'').slice(0,10),paymentTerms:String(el('salesReceiptPaymentTerms')?.value||'').trim(),paymentReference:String(el('salesReceiptPaymentReference')?.value||'').trim(),status,paymentMethod:kind==='quotation'?'Not Applicable':(String(el('salesReceiptPaymentMethod')?.value||'Maybank').trim()||'Maybank'),saleDate:dateRaw.slice(0,10),saleDateTime:dateRaw,saleDateMs,dateTimeVersion:1461,items:c.items,categories,category:categories.length===1?categories[0]:'mixed',subtotal:c.subtotal,discount:c.discount,shippingCharge:c.shippingCharge,gross:c.gross,productCost:c.productCost,shippingCost:c.shippingCost,paymentFee:c.paymentFee,commission:c.commission,commissionPercent,commissionRate:commissionPercent,commissionStaffUsername:selectedCommissionStaff?.username||'',commissionStaffUid:selectedCommissionStaff?.uid||'',commissionStaffEmail:selectedCommissionStaff?.email||'',commissionStaffRole:selectedCommissionStaff?.role||'',commissionStaffName:selectedCommissionStaff?.name||'',commissionStaffPhone:selectedCommissionStaff?.phone||'',otherCost:c.otherCost,totalCost:c.totalCost,profit:c.profit,notes:String(el('salesReceiptNotes')?.value||'').trim(),showDepositTerms:el('salesReceiptShowDepositTerms')?.checked===true,sourceBookingId:editingSourceBookingId||'',sourceBookingCollection:editingSourceBookingId?'serviceBookings':'',sourceBookingLinked:Boolean(editingSourceBookingId),sourceBookingDevice:editingSourceBookingSnapshot?.device||'',updatedAt:serverTimestamp(),updatedAtMs:Date.now(),createdByUid:user.uid,createdByEmail:user.email||''};
  payload.salesFilterMaybankAccount=selectedMaybankAccount();
  if(serviceNote){
    payload.sourceServiceIntakeId=serviceNote.id;
    payload.sourceServiceIntakeReference=serviceNote.reference;
    if(existing&&isQuotationStatus(existing.status)&&kind!=='quotation'){
      payload.quotationStatusBeforeConversion=existing.status;
      payload.quotationConvertedAtMs=Date.now();
    }
  }
  if(recognized){payload.paidAtMs=num(existing?.paidAtMs)||(transitionedToPaid?Date.now():saleDateMs);if(transitionedToPaid||!editingDocId)payload.paidAt=serverTimestamp()}
  if(depositPaid){payload.depositPaidAtMs=num(existing?.depositPaidAtMs)||(transitionedToDeposit?Date.now():saleDateMs);if(transitionedToDeposit||!editingDocId)payload.depositPaidAt=serverTimestamp()}
  const wasEditing=Boolean(editingDocId);const editId=editingDocId;const btn=el('salesReceiptSave');const label=kind==='quotation'?'Quotation':(kind==='invoice'?'Invoice':'Receipt');btn.disabled=true;btn.textContent='Saving...';
  try{
    let savedId=editId;
    const createdFields={createdAt:serverTimestamp(),createdAtMs:Date.now()};
    if(serviceNote){
      const ref=doc(db,'receipts',editId||'service-note-'+serviceNote.id);
      await runTransaction(db,async tx=>{
        const snapshot=await tx.get(ref);
        if(wasEditing){
          const current=snapshot.exists()?snapshot.data():null;
          if(!current||current.sourceServiceIntakeId!==serviceNote.id||current.updatedAtMs!==existing?.updatedAtMs){
            throw new Error('Dokumen telah berubah. Buka semula melalui Service Note.');
          }
          tx.update(ref,payload);
        }else{
          if(snapshot.exists())throw new Error('Dokumen sudah wujud. Buka semula melalui Service Note.');
          tx.set(ref,{...payload,...createdFields});
        }
      });
      savedId=ref.id;
      serviceNote.existing={...existing,...payload,docId:savedId};
    }else if(wasEditing)await updateDoc(doc(db,'receipts',editId),payload);
    else{
      const created=await addDoc(collection(db,'receipts'),{...payload,...createdFields});
      savedId=created.id;
    }
    if(!wasEditing){
      // Keep the newly created record attached to the open form. If ToyyibPay fails,
      // the next Save updates this same invoice instead of creating a duplicate.
      editingDocId=savedId;
      editingOriginalStatus=status;
    }
    let commissionWarning='';
    if(kind!=='quotation'){try{await syncManualInvoiceCommission(savedId,payload,c);}catch(error){commissionWarning=' Commission belum berjaya sync: '+(error.message||error);}}
    let toyyibReady=false;
    if(kind==='invoice'&&status==='pending'&&/toyyib/i.test(String(payload.paymentMethod||''))){
      const draftRow=normalizeManual(savedId,{...(existing||{}),...payload,docId:savedId,id:savedId});
      await ensureToyyibPayInvoice(draftRow,{silent:true});toyyibReady=true;
    }
    const sourceBookingId=editingSourceBookingId;
    let bookingLinkWarning='';
    if(sourceBookingId){
      try{
        const headers=await adminBackendHeaders();
        const response=await fetch(BACKEND+'/api/admin/service-bookings-action',{method:'POST',headers,body:JSON.stringify({bookingId:sourceBookingId,action:'link-invoice',invoiceDocId:savedId,invoiceNo:editingInvoiceNo||'',receiptNo:editingReceiptNo||'',amount:c.gross,invoiceStatus:status==='paid'?'paid':status==='cancelled'?'cancelled':'pending',paymentStatus:status==='paid'?'paid':status==='refunded'?'refunded':status==='cancelled'?'cancelled':'unpaid'})});
        const data=await response.json().catch(()=>({}));if(!response.ok||data.ok===false)throw new Error(data.error||`HTTP ${response.status}`);
      }catch(error){bookingLinkWarning=' Tempahan asal belum berjaya dipautkan: '+(error.message||error);}
    }
    closeForm();
    if(transitionedToPaid)notify((serviceNote?'Receipt saved and included in sales, costs and net profit.':
      'Payment marked Paid. Invoice converted to Receipt and included in sales, costs and net profit.')+
      bookingLinkWarning+commissionWarning,Boolean(bookingLinkWarning||commissionWarning));
    else notify(`${label} ${wasEditing?'updated':'created'}${toyyibReady?' with ToyyibPay QR':''}.${bookingLinkWarning}${commissionWarning}`,Boolean(bookingLinkWarning||commissionWarning));
    await loadData({force:true});
    if(sourceBookingId&&typeof window.loadServiceBookings==='function')window.loadServiceBookings(true);
  }
  catch(e){console.error(e);notify('Save failed: '+(e.message||e),true)}finally{btn.disabled=false;btn.textContent='Save '+label}
}
export async function openServiceNoteDocument(selection=null){
  if(!el('salesReceiptDialog'))return false;
  const url=new URL(location.href);
  const id=selection?.id||url.searchParams.get('serviceNote')||'';
  const kind=selection?.kind||url.searchParams.get('document');
  if(!/^[a-f0-9]{64}$/.test(id)||!['quotation','invoice','receipt'].includes(kind))return;
  try{
    const user=await waitForUser();
    if(!user)throw new Error('Log masuk sebagai admin untuk membuka rekod serahan.');
    const response=await fetch(BACKEND+'/api/admin/service-intake?'+new URLSearchParams({id,status:'1'}),{
      headers:{Authorization:'Bearer '+await user.getIdToken()},cache:'no-store',signal:AbortSignal.timeout(30000)
    });
    const note=await response.json();
    if(!response.ok||!note.ok||note.id!==id||!note.receivedAtMs||!note.name||!note.phone){
      throw new Error(note.error||'Rekod serahan pelanggan belum tersedia.');
    }
    const snapshot=await getDocFromServer(doc(db,'receipts','service-note-'+id));
    if(auth.currentUser?.uid!==user.uid)return;
    if(!el('salesReceiptDialog').hidden)throw new Error('Tutup borang semasa dan muat semula halaman untuk membuka rekod serahan.');
    const status={quotation:'quote-draft',invoice:'pending',receipt:'paid'}[kind];
    const existing=snapshot.exists()?normalizeManual(snapshot.id,snapshot.data()):null;
    const contact={customerName:note.name,customerPhone:'+'+note.phone,customerEmail:note.email||''};
    if(existing){
      const priorKind=documentKindForStatus(existing.status);
      const closed=['cancelled','failed','refunded','quote-rejected','quote-expired'].includes(existing.status);
      const advance=!closed&&((priorKind==='quotation'&&kind!=='quotation')||(priorKind==='invoice'&&kind==='receipt'));
      const editableContact=!closed&&existing.status!=='paid'&&
        (priorKind==='quotation'||['pending','deposit-paid'].includes(existing.status));
      openForm(editableContact?{...existing,...contact,customerEmail:contact.customerEmail||existing.customerEmail}:existing);
      if(advance){
        el('salesReceiptFormStatus').value=status;
        if(priorKind==='quotation'){
          el('salesReceiptPaymentMethod').value=kind==='invoice'?'Maybank':'Other';
          editingInvoiceNo=editingQuotationNo.replace(/^AZQ-/i,'AZI-');
        }
        if(priorKind==='quotation'||kind==='receipt')el('salesReceiptSaleDate').value=localDateTimeInput(Date.now());
        syncFormDocumentMode(false);
        recalcForm();
      }
    }else{
      openForm({source:'manual',...contact,status,
        paymentMethod:kind==='invoice'?'Maybank':'Other',
        sourceServiceIntakeId:id,sourceServiceIntakeReference:note.reference});
      // A new receipt draft only records payment when the administrator saves it.
      editingOriginalStatus='';
      syncFormDocumentMode(false);
    }
    if(!selection){
      url.searchParams.delete('serviceNote');
      url.searchParams.delete('document');
      history.replaceState(history.state,'',url);
    }
    return true;
  }catch(error){
    if(selection)throw error;
    notify('Service Note: '+error.message,true);
    return false;
  }
}
function findRow(id){return [...manualRows,...websiteRows].find(r=>r.id===id)}
async function updateQuotationStatus(id,status,button=null){
  const row=manualRows.find(r=>r.id===id);if(!row||documentKindForStatus(row.status)!=='quotation')return;
  if(button)button.disabled=true;
  try{await updateDoc(doc(db,'receipts',row.docId),{status,documentType:'quotation',updatedAt:serverTimestamp(),updatedAtMs:Date.now()});notify(`Quotation ${quotationNoForRow(row)} marked ${status.replace('quote-','').toUpperCase()}.`);await loadData({force:true});}catch(e){notify('Quotation update failed: '+(e.message||e),true)}finally{if(button)button.disabled=false}
}
async function convertQuotationToInvoice(id,button=null){
  const row=manualRows.find(r=>r.id===id);if(!row||documentKindForStatus(row.status)!=='quotation')return;
  if(!confirm(`Convert quotation ${quotationNoForRow(row)} to Invoice?\n\nQuotation history will be preserved on the same record.`))return;
  if(button)button.disabled=true;
  try{
    const quotationNo=quotationNoForRow(row);
    const invoiceNo=row.sourceServiceIntakeId?quotationNo.replace(/^AZQ-/i,'AZI-'):deriveInvoiceNo(quotationNo);
    const now=Date.now();
    await updateDoc(doc(db,'receipts',row.docId),{status:'pending',documentType:'invoice',documentNo:invoiceNo,quotationNo,quotationStatusBeforeConversion:normalizeStatus(row.status),quotationConvertedAtMs:now,invoiceNo,invoiceDateMs:now,receiptNo:'',paymentRecognized:false,amountDue:num(row.gross),paymentMethod:row.paymentMethod&&row.paymentMethod!=='Not Applicable'?row.paymentMethod:'ToyyibPay',updatedAt:serverTimestamp(),updatedAtMs:now});
    notify(`Quotation ${quotationNo} converted to Invoice ${invoiceNo}.`);await loadData({force:true});
  }catch(e){notify('Convert to Invoice failed: '+(e.message||e),true)}finally{if(button)button.disabled=false}
}
async function deleteManual(id){const row=manualRows.find(r=>r.id===id);if(!row)return;const _kind=documentKindForStatus(row.status);const label=_kind==='quotation'?'quotation':(_kind==='invoice'?'invoice':'receipt');if(!confirm(`Delete ${label} ${currentDocumentNo(row)}? This cannot be undone.`))return;try{await syncManualInvoiceCommission(row.docId,{invoiceNo:row.invoiceNo||row.documentNo||'',status:'void',gross:num(row.gross),commissionPercent:0,commissionStaffUsername:'',commissionStaffUid:'',commissionStaffEmail:'',items:Array.isArray(row.items)?row.items:[],customerName:row.customerName||''},{gross:num(row.gross),commission:0});await deleteDoc(doc(db,'receipts',row.docId));notify(`${label[0].toUpperCase()+label.slice(1)} deleted. Unpaid linked commission was voided.`);await loadData({force:true})}catch(e){notify('Delete failed: '+(e.message||e),true)}}
async function adminBackendHeaders(){
  const headers={'Content-Type':'application/json'};const user=await waitForUser();
  if(user)headers.Authorization='Bearer '+await user.getIdToken();
  try{const key=sessionStorage.getItem('azobssAdminApiKey')||localStorage.getItem('azobssAdminApiKey')||localStorage.getItem('azobssLuckyDrawAdminKey')||'';if(key)headers['x-admin-key']=key}catch(_e){}
  return headers;
}

function reusableToyyibInvoiceData(row={}){
  const expectedAmount=Math.round(num(row.gross)*100)/100;
  const savedAmount=num(row.toyyibBillAmount)||(num(row.toyyibBillAmountSen)/100);
  const amountMatches=expectedAmount>0&&savedAmount>0&&Math.abs(expectedAmount-savedAmount)<=0.005;
  return Number(row.toyyibPayorPrefillVersion||0)>=763&&Number(row.toyyibBillAmountVersion||0)>=765&&amountMatches&&!!(String(row.paymentUrl||row.toyyibPaymentUrl||'').trim()&&String(row.billCode||row.toyyibBillCode||'').trim()&&String(row.toyyibQrJpegBase64||'').trim());
}
async function ensureToyyibPayInvoice(row,{silent=false}={}){
  if(!row||row.source!=='manual'||documentKindForStatus(row.status)!=='invoice'||normalizeStatus(row.status)!=='pending')return row;
  if(!rowUsesToyyibPay(row))return row;
  row.paymentMethod='ToyyibPay';
  if(reusableToyyibInvoiceData(row))return row;
  if(num(row.gross)<=0)throw new Error('Invoice total must be more than RM0.00 before generating ToyyibPay QR.');
  const promiseKey=String(row.docId||row.id||invoiceNoForRow(row)||'manual-invoice');
  if(toyyibInvoicePromiseById.has(promiseKey))return toyyibInvoicePromiseById.get(promiseKey);
  const task=(async()=>{
    try{
      const res=await fetch(BACKEND+'/api/admin/sales-invoice/toyyibpay-bill',{method:'POST',headers:await adminBackendHeaders(),body:JSON.stringify({receiptId:row.docId}),cache:'no-store'});
      const text=await res.text();let data={};try{data=JSON.parse(text)}catch(_e){}
      if(!res.ok||data.ok===false)throw new Error(data.error||`ToyyibPay invoice HTTP ${res.status}`);
      Object.assign(row,{toyyibOrderId:data.orderId||row.toyyibOrderId||'',billCode:data.billCode||row.billCode||'',toyyibBillCode:data.billCode||row.toyyibBillCode||'',paymentUrl:data.paymentUrl||row.paymentUrl||'',toyyibPaymentUrl:data.paymentUrl||row.toyyibPaymentUrl||'',toyyibQrJpegBase64:data.qrJpegBase64||row.toyyibQrJpegBase64||'',toyyibPayorPrefillVersion:Number(data.toyyibPayorPrefillVersion||row.toyyibPayorPrefillVersion||0),toyyibBillAmountVersion:Number(data.toyyibBillAmountVersion||row.toyyibBillAmountVersion||0),toyyibBillAmount:num(data.amount)||num(row.toyyibBillAmount),toyyibBillAmountSen:num(data.amountSen)||num(row.toyyibBillAmountSen),paymentMethod:'ToyyibPay'});
      if(data.status==='paid'||data.alreadyPaid){row.status='paid';row.documentType='receipt';row.receiptNo=data.receiptNo||row.receiptNo||deriveReceiptNo(row.invoiceNo);row.documentNo=row.receiptNo;row.amountDue=0;row.paymentRecognized=true}
      if(!silent)notify(data.status==='paid'?`Payment verified. ${invoiceNoForRow(row)} is now a Paid receipt.`:`ToyyibPay QR ready for invoice ${invoiceNoForRow(row)}.`);
      return row;
    }catch(error){
      const message=String(error?.message||error||'');
      if(/RESOURCE_EXHAUSTED|quota exceeded/i.test(message)&&reusableToyyibInvoiceData(row)){
        console.warn('Firestore quota reached; reusing the ToyyibPay bill already stored on this invoice.');
        return row;
      }
      throw error;
    }finally{
      toyyibInvoicePromiseById.delete(promiseKey);
    }
  })();
  toyyibInvoicePromiseById.set(promiseKey,task);
  return task;
}
function openChipInvoiceLink(row) {
  const dialog = el('salesReceiptChipLinkDialog');
  const form = dialog.querySelector('form');
  const result = dialog.querySelector('[data-chip-link-result]');
  const status = dialog.querySelector('[data-chip-link-status]');
  const submit = form.querySelector('[type="submit"]');
  const copy = dialog.querySelector('[data-chip-copy-link]');
  const close = dialog.querySelector('[data-chip-close-link]');
  dialog.querySelector('[data-chip-invoice-number]').textContent = row.invoiceNo;
  form.reset();
  const existingSection = row.chipInvoiceLink?.sectionKey;
  if (existingSection && row.chipInvoiceLink.due * 1000 > Date.now()) {
    form.elements.namedItem('section').value = existingSection;
  }
  result.value = '';
  result.hidden = true;
  copy.hidden = true;
  status.textContent = '';
  close.onclick = () => dialog.close();
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(result.value);
      status.textContent = 'Payment link copied.';
    } catch {
      result.select();
      status.textContent = 'Copy the selected payment link.';
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    submit.disabled = true;
    status.textContent = 'Creating payment link…';
    result.hidden = true;
    copy.hidden = true;
    try {
      const response = await fetch(BACKEND + '/api/admin/sales-invoice/chip-link', {
        method:'POST', headers:await adminBackendHeaders(),
        body:JSON.stringify({ receiptId:row.docId, section:form.elements.namedItem('section').value }),
        cache:'no-store'
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'The payment link could not be created.');
      const url = new URL(data.paymentUrl);
      if (url.origin !== 'https://gate.chip-in.asia' || url.username || url.password) throw new Error('The payment link is invalid.');
      row.chipInvoiceLink = { paymentUrl:url.href, due:data.due, sectionKey:form.elements.namedItem('section').value };
      result.value = url.href;
      result.hidden = false;
      copy.hidden = false;
      status.textContent = data.section + ' · ' + money(data.amountSen / 100) + ' · Expires ' +
        new Date(data.due * 1000).toLocaleDateString('en-MY', { timeZone:'Asia/Kuala_Lumpur' });
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
  dialog.showModal();
}

async function prepareRowForPdf(row,type='receipt'){
  const docType=documentType(type);
  if(docType==='invoice'&&row?.source==='manual'&&normalizeStatus(row.status)==='pending'&&rowUsesToyyibPay(row)){
    return await ensureToyyibPayInvoice(row,{silent:true});
  }
  return row;
}

async function deleteAutoInvoiceEditOverride(row={}){
  try{const key=autoInvoiceEditKey(row);if(!key)return false;const overrideId=String(row.autoInvoiceEditDocId||autoInvoiceEditDocIdFromKey(key));await deleteDoc(doc(db,'receipts',overrideId));autoInvoiceEditByKey.delete(key);return true}catch(error){console.warn('Website invoice edit override cleanup skipped:',error);return false}
}
async function deleteWebsiteRecord(id,button=null){
  const row=websiteRows.find(r=>r.id===id);if(!row)return;
  const label=documentKindForStatus(row.status)==='invoice'?'invoice':'receipt';const paidWarning=isRecognizedPayment(row.status)?'\n\nWarning: this is a Paid record and deleting it removes it from sales and profit totals.':'';
  if(!confirm(`Delete website ${label} ${currentDocumentNo(row)}?\n\nThis permanently removes the related website payment record(s).${paidWarning}`))return;
  const refs=mergeDeleteRefs(row.deleteRefs||[websiteDeleteRef(row,row.docId,row.sourceName)]);
  if(!refs.length)return notify('No deletable website record reference was found.',true);
  if(button){button.disabled=true;button.classList.add('busy')}
  try{
    const res=await fetch(BACKEND+'/api/admin/payment-logs/delete',{method:'POST',headers:await adminBackendHeaders(),body:JSON.stringify({records:refs}),cache:'no-store'});
    const text=await res.text();let data={};try{data=JSON.parse(text)}catch(_e){throw new Error('Invalid backend response while deleting the website record.')}if(!res.ok||data.ok===false)throw new Error(data.error||`Delete HTTP ${res.status}`);
    await deleteAutoInvoiceEditOverride(row);notify(`Deleted ${data.deleted||refs.length} website payment record(s).`);await loadData({force:true});
  }catch(error){
    console.warn('Backend website record delete failed:',error);
    let removed=0;const errors=[];
    for(const ref of refs){
      if(ref.collection!=='purchaseLogs'||!ref.docId)continue;
      try{await deleteDoc(doc(db,'purchaseLogs',ref.docId));removed++}catch(e){errors.push(e?.message||String(e))}
    }
    if(removed){await deleteAutoInvoiceEditOverride(row);notify(`Deleted ${removed} Firestore purchase record(s). Render backend is still required to remove any premium-order backup.`);await loadData({force:true})}
    else notify('Website record delete failed: '+(error?.message||error)+(errors.length?' • '+errors[0]:''),true);
  }finally{if(button){button.disabled=false;button.classList.remove('busy')}}
}
async function deleteRow(id,button=null){
  const row=findRow(id);if(!row)return;
  if(row.source==='manual')return deleteManual(id);
  return deleteWebsiteRecord(id,button);
}
function documentType(value){const v=String(value||'').toLowerCase();return v==='quotation'?'quotation':(v==='invoice'?'invoice':'receipt')}
function documentNo(row,type){
  const api=pdfApi();if(api?.documentNumber)return api.documentNumber(row,type);
  return documentType(type)==='quotation'?quotationNoForRow(row):documentType(type)==='invoice'?invoiceNoForRow(row):receiptNoForRow(row);
}
function customerDocumentHtml(row,type='receipt'){
  const docType=documentType(type);const isInvoice=docType==='invoice';const title=isInvoice?'INVOICE':'RECEIPT';const docNo=documentNo(row,docType);
  const itemRows=(row.items||[]).map((i,index)=>`<tr><td class="no">${index+1}</td><td class="description">${esc(i.name)}</td><td>${esc(categoryLabel(i.category))}</td><td class="qty">${num(i.qty)}</td><td class="amount">${money(i.unitPrice)}</td><td class="amount strong">${money(num(i.qty)*num(i.unitPrice))}</td></tr>`).join('');
  const finalLabel=isInvoice?'Total Payable':(normalizeStatus(row.status)==='paid'?'Total Paid':'Total');
  const rightTitle=isInvoice?'Billing Details':'Payment Details';
  const rightBody=isInvoice?`<div><b>Payment Method</b><div>${esc(paymentMethodDisplay(row))}</div></div><div style="margin-top:8px"><b>Status</b><div><span class="status">${esc(statusDisplayLabel(row))}</span></div></div>`:`<div><b>Payment Method</b><div>${esc(paymentMethodDisplay(row))}</div></div>${row.invoiceNo?`<div style="margin-top:8px"><b>Invoice Reference</b><div>${esc(row.invoiceNo)}</div></div>`:''}<div style="margin-top:8px"><b>Status</b><div><span class="status">${esc(statusDisplayLabel(row))}</span></div></div>`;
  const footer=isInvoice?'This invoice requests payment and is not proof that payment has been received.':'Thank you for your purchase. This computer-generated receipt records the payment status shown above.';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docNo)}</title><style>@page{size:A4;margin:16mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#4b5563;margin:0}.head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #cbd5e1;padding-bottom:14px}.brandline{display:flex;align-items:center;gap:10px}.brand-logo{width:36px;height:36px;display:block;border-radius:7px;object-fit:cover}.brand{font-size:36px;line-height:36px;font-weight:900;letter-spacing:.2px}.muted{color:#64748b;font-size:12px}.doc-title{text-align:right}.doc-title h2{margin:0;font-size:24px;color:#334155}.status{display:inline-block;border:1px solid #94a3b8;border-radius:999px;padding:5px 10px;font-weight:800}.info{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:22px 0}.box{border:1px solid #cbd5e1;border-radius:10px;padding:12px}.box b{display:block;color:#475569;margin-bottom:4px}.customer-address{white-space:pre-line;margin-top:6px;line-height:1.35}table{width:100%;border-collapse:collapse;margin-top:16px;table-layout:fixed}th,td{border:1px solid #d7dee8;padding:9px 7px;font-size:12px;vertical-align:middle;text-align:center}th{background:#e2e8f0;color:#334155;text-transform:uppercase;font-size:10px;letter-spacing:.04em;height:38px}.no{width:6%}.description{width:37%;text-align:left;font-weight:700;line-height:1.35}.no,.qty{text-align:center}.amount{text-align:right}.strong{font-weight:900;color:#0f172a}.totals{width:360px;max-width:100%;margin:18px 0 0 auto;border:1px solid #cbd5e1;padding:10px 14px;background:#f8fafc}.totals div{display:flex;justify-content:space-between;padding:6px 0}.grand{font-size:18px;font-weight:900;border-top:1px solid #cbd5e1;margin-top:6px;padding-top:10px!important;color:#0f172a}.foot{margin-top:34px;text-align:center;color:#64748b;font-size:11px}.note{margin-top:22px;background:#fff;border-color:#cbd5e1;color:#374151}@media print{button{display:none}}</style></head><body><div class="head"><div><div class="brandline"><img class="brand-logo" src="/favicon-192x192.png" alt="AZOBSS logo"><div class="brand">AZOBSS</div></div><div class="muted">www.azobss.com</div></div><div class="doc-title"><h2>${title}</h2><div>${esc(docNo)}</div><div class="muted">${formatDate(docType==='receipt'?currentDocumentDateMs(row):(num(row.invoiceDateMs)||row.saleDateMs))}</div></div></div><div class="info"><div class="box"><b>${isInvoice?'Bill To':'Customer'}</b><div>${esc(row.customerName)}</div><div class="muted">${esc(window.AZPhone.display(row.customerPhone))}</div><div class="muted">${esc(row.customerEmail||'')}</div>${row.customerAddress?`<div class="muted customer-address"><b>Address</b>${esc(row.customerAddress)}</div>`:''}</div><div class="box"><b>${rightTitle}</b>${rightBody}</div></div><table><thead><tr><th style="width:6%">No.</th><th style="width:37%">Description</th><th style="width:15%">Category</th><th style="width:8%">Qty</th><th style="width:16%">Unit Price</th><th style="width:18%">Amount</th></tr></thead><tbody>${itemRows}</tbody></table><div class="totals"><div><span>Subtotal</span><b>${money(row.subtotal)}</b></div>${num(row.discount)>0?`<div><span>Discount</span><b>- ${money(row.discount)}</b></div>`:''}${num(row.shippingCharge)>0?`<div><span>Shipping</span><b>${money(row.shippingCharge)}</b></div>`:''}<div class="grand"><span>${finalLabel}</span><span>${money(row.gross)}</span></div></div>${isInvoice&&normalizeStatus(row.status)==='pending'&&rowUsesMaybank(row)?`<div class="box" style="background:#fff;border-color:#cbd5e1;color:#0f172a"><b>Maybank Payment</b><div>AZOBSS ENTERPRISE</div><div><b>Account No.</b> 562405751585</div><div style="margin-top:10px"><span style="display:block;width:216px;max-width:100%;aspect-ratio:1;position:relative;overflow:hidden;background:#fff"><span style="position:absolute;inset:8.333%;overflow:hidden"><img src="/assets/images/azobss-enterprise-duitnow-qr.jpg" alt="DuitNow QR AZOBSS ENTERPRISE" style="position:absolute;width:161.295%;max-width:none;height:auto;left:-31.175%;top:-48.494%"></span></span></div></div>`:''}${row.notes?`<div class="box note"><b>Notes</b><div>${esc(row.notes)}</div></div>`:''}<div class="foot">${footer}</div><script>setTimeout(()=>{window.focus();window.print()},350)<\/script></body></html>`;
}
async function printDocument(row,type='receipt',button=null){
  const printWindow=window.open('','_blank','width=980,height=780');
  if(!printWindow)return notify('Popup blocked. Allow popups to print the PDF.',true);
  if(button){button.disabled=true;button.classList.add('busy')}
  let objectUrl='';let temp=null;let printTriggered=false;
  const triggerPrint=()=>{
    if(printTriggered||printWindow.closed)return;
    try{printWindow.focus();printWindow.print();printTriggered=true;notify('Print preview opened from the temporary backend PDF.')}catch(error){console.warn('Automatic PDF print trigger was blocked:',error);notify('The PDF opened in a new window. Use its Print button if the dialog does not open automatically.',true)}
  };
  try{
    temp=await createDocumentTemporary(row,type);
    const file=await fetchTemporaryFile(temp);
    objectUrl=URL.createObjectURL(file);
    try{printWindow.opener=null}catch(_e){}
    try{printWindow.addEventListener('load',()=>setTimeout(triggerPrint,500),{once:true})}catch(_e){}
    printWindow.location.replace(objectUrl);
    setTimeout(triggerPrint,1800);
    await deleteTemporaryDocument(temp).catch(()=>{});
    if(sharePanelContext?.temp?.id===temp.id)sharePanelContext.temp=null;
    setTimeout(()=>{if(objectUrl)URL.revokeObjectURL(objectUrl)},300000);
  }catch(error){
    console.error(error);try{printWindow.close()}catch(_e){}if(objectUrl)URL.revokeObjectURL(objectUrl);notify('PDF print generation failed: '+(error.message||error),true)
  }finally{if(button){button.disabled=false;button.classList.remove('busy')}}
}
function pdfApi(){return window.AZOBSSAdminSalesReceiptPDF||null}
function toyyibPayPaymentUrl(row,type='invoice'){
  if(documentType(type)!=='invoice'||!rowUsesToyyibPay(row))return '';
  return String(row?.paymentUrl||row?.toyyibPaymentUrl||'').trim();
}
function documentShareText(row,type,fileName=''){
  const docType=documentType(type);const label=docType==='quotation'?'Quotation':docType==='invoice'?'Invoice':'Receipt';
  const chipLink = docType === 'invoice' && ['pending','deposit-paid'].includes(normalizeStatus(row.status)) &&
    row.chipInvoiceLink?.due * 1000 > Date.now() ? row.chipInvoiceLink.paymentUrl : '';
  const paymentUrl = chipLink ? '' : toyyibPayPaymentUrl(row,docType);
  const maybankText=docType==='invoice'?pendingMaybankPaymentText(row):'';
  const status=statusDisplayLabel(row);
  const shareStatus=docType==='invoice'&&/^PENDING(?: · MANUAL OVERRIDE)?$/.test(status)
    ?'Awaiting payment'
    :status;
  return [`AZOBSS ${label} ${documentNo(row,docType)}`,`Customer: ${row.customerName||'Customer'}`,`${docType==='invoice'?'Amount Due':'Total'}: ${money(docType==='invoice'?outstandingAmount(row):row.gross)}`,`Status: ${shareStatus}`,docType==='quotation'?'Quotation only — no payment is requested.':'',docType==='quotation'&&row.quotationValidUntil?`Valid until: ${row.quotationValidUntil}`:'',chipLink?`Pay with CHIP: ${chipLink}`:'',paymentUrl?`Pay via ToyyibPay: ${paymentUrl}`:'',maybankText,row.notes?`Notes:\n${String(row.notes).trim()}`:'',fileName?`PDF: ${fileName}`:''].filter(Boolean).join('\n');
}
async function downloadDocumentPdf(row,type='receipt',button=null){
  if(button){button.disabled=true;button.classList.add('busy')}
  let temp=null;
  try{
    temp=await createDocumentTemporary(row,type);
    const file=await fetchTemporaryFile(temp);
    downloadBlobFile(file,file.name||temp.filename);
    await deleteTemporaryDocument(temp).catch(()=>{});
    if(sharePanelContext?.temp?.id===temp.id)sharePanelContext.temp=null;
    notify(`PDF downloaded: ${file.name||temp.filename}`);
    return file.name||temp.filename;
  }catch(e){
    console.error('Temporary backend PDF download failed:',e);
    try{
      const localFile=await createDocumentFile(row,type);
      downloadBlobFile(localFile,localFile.name);
      notify(`PDF downloaded locally because the temporary backend/quota was unavailable: ${localFile.name}`);
      return localFile.name;
    }catch(localError){
      console.error(localError);
      const message=String(localError?.message||e?.message||localError||e);
      notify('PDF download failed: '+message,true);return '';
    }
  }finally{if(button){button.disabled=false;button.classList.remove('busy')}}
}
function normalizeWhatsAppPhone(value){if(window.AZOBSSCustomerWhatsApp1542?.phone)return window.AZOBSSCustomerWhatsApp1542.phone(value);let phone=String(value||'').replace(/\D/g,'');if(phone.startsWith('0'))phone='60'+phone.slice(1);return /^[1-9]\d{7,14}$/.test(phone)?phone:''}
async function copyPlainText(value){
  const text=String(value||'');if(!text)throw new Error('Nothing to copy.');
  if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(text);return}
  const area=document.createElement('textarea');area.value=text;area.setAttribute('readonly','');area.style.position='fixed';area.style.opacity='0';area.style.pointerEvents='none';document.body.appendChild(area);area.select();const ok=document.execCommand('copy');area.remove();if(!ok)throw new Error('Clipboard access was blocked by the browser.');
}
async function createTemporaryBlob(blob,filename,reference,contentType='application/pdf'){
  if(!blob||!Number(blob.size))throw new Error('Generated file is empty.');
  const headers=await adminBackendHeaders();
  headers['Content-Type']=contentType;
  headers['X-AZOBSS-Filename']=encodeURIComponent(filename||'AZOBSS-Document.pdf');
  headers['X-AZOBSS-Document-No']=encodeURIComponent(reference||'AZOBSS-DOCUMENT');
  let res;
  try{
    res=await fetch(BACKEND+'/api/admin/sales-document/temp',{method:'POST',headers,body:blob,cache:'no-store'});
  }catch(error){
    throw new Error('Temporary PDF backend could not be reached. Wait for Render redeploy, then refresh. '+(error?.message||error));
  }
  const text=await res.text();let data={};try{data=JSON.parse(text)}catch(_e){}
  if(!res.ok||data.ok===false||!data.viewUrl||!data.deleteUrl)throw new Error(data.error||`Temporary document HTTP ${res.status}`);
  return data;
}
async function createDocumentFile(row,type='receipt'){
  const api=pdfApi();if(!api)throw new Error('PDF generator is unavailable. Refresh this page and try again.');
  const prepared=await prepareRowForPdf(row,type);
  return api.createFile(prepared,type);
}
async function createDocumentTemporary(row,type='receipt'){
  const file=await createDocumentFile(row,type);
  return createTemporaryBlob(file,file.name,documentNo(row,type),'application/pdf');
}
function temporaryDataIsValid(data){return !!(data&&data.id&&data.viewUrl&&Date.parse(data.expiresAt||0)>Date.now()+15000)}
async function ensureSharePanelTemporary(button=null){
  const context=sharePanelContext;if(!context)throw new Error('Share panel context is unavailable.');
  if(temporaryDataIsValid(context.temp))return context.temp;
  if(context.tempPromise)return context.tempPromise;
  if(button){button.disabled=true;button.classList.add('busy')}
  context.tempPromise=(async()=>context.mode==='single'?createDocumentTemporary(context.row,context.type):createSelectedBundleTemporary(context.rows||[]))();
  try{context.temp=await context.tempPromise;return context.temp}
  finally{context.tempPromise=null;if(button){button.disabled=false;button.classList.remove('busy')}}
}
async function fetchTemporaryFile(data){
  if(!data?.viewUrl)throw new Error('Temporary document URL is missing.');
  const res=await fetch(data.viewUrl,{cache:'no-store'});if(!res.ok)throw new Error(`Temporary PDF HTTP ${res.status}`);
  const blob=await res.blob();return new File([blob],data.filename||'AZOBSS-Document.pdf',{type:data.contentType||blob.type||'application/pdf',lastModified:Date.now()});
}
async function deleteTemporaryDocument(data){
  if(!data?.deleteUrl)return false;
  const res=await fetch(data.deleteUrl,{method:'DELETE',headers:await adminBackendHeaders(),cache:'no-store'});
  if(res.status===404)return true;
  if(!res.ok){const text=await res.text();throw new Error(text||`Temporary cleanup HTTP ${res.status}`)}
  return true;
}
function isFirefoxDesktop(){
  const ua=String(navigator.userAgent||'');
  return /Firefox\/\d+/i.test(ua)&&!/Android|Mobile|Tablet/i.test(ua);
}
const AZ_SR_FIREFOX_WA_BRIDGE_VERSION=1552;
const azSrFirefoxBridgeWaiters=new Map();
const azSrFirefoxAttachmentResults=new Map();
function firefoxWhatsAppBridgeVersion(){
  const raw=document.documentElement?.getAttribute('data-azobss-firefox-whatsapp-pdf-bridge')||'';
  const n=Number(raw);return Number.isFinite(n)?n:0;
}
function firefoxWhatsAppBridgeReady(){
  const version=document.documentElement?.getAttribute('data-azobss-firefox-whatsapp-extension-version')||'';
  return firefoxWhatsAppBridgeVersion()>=AZ_SR_FIREFOX_WA_BRIDGE_VERSION &&
    window.AZOBSSCustomerWhatsApp1542?.bridgeReady?.()===true &&
    /^\d+\.\d+\.\d+$/.test(version) && version.localeCompare('1.3.4',undefined,{numeric:true})>=0;
}
function blobToDataUrl(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(reader.error||new Error('Could not read PDF bytes.'));reader.readAsDataURL(blob)})}
export function waitForFirefoxBridgeReady(timeoutMs=1000){return new Promise(resolve=>{const started=Date.now();const tick=()=>{if(firefoxWhatsAppBridgeReady())return resolve(true);if(Date.now()-started>=timeoutMs)return resolve(false);setTimeout(tick,80)};tick()})}
function waitForFirefoxBridgeAcceptance(requestId,timeoutMs=120000){return new Promise(resolve=>{const timer=setTimeout(()=>{azSrFirefoxBridgeWaiters.delete(requestId);resolve({ok:false,status:'timeout',message:'Chat pelanggan belum dapat disahkan oleh Firefox bridge.'})},timeoutMs);azSrFirefoxBridgeWaiters.set(requestId,{resolve:data=>{clearTimeout(timer);azSrFirefoxBridgeWaiters.delete(requestId);resolve(data)}})})}
window.addEventListener('message',event=>{
  if(event.source!==window||event.origin!==location.origin)return;
  const data=event.data;if(!data||data.type!=='AZOBSS_FIREFOX_WA_PDF_BRIDGE_STATUS')return;
  const requestId=String(data.requestId||'');const status=String(data.status||'');
  const waiter=azSrFirefoxBridgeWaiters.get(requestId);if(waiter&&['accepted','error'].includes(status))waiter.resolve({ok:status==='accepted',...data});
  const attachmentResult=azSrFirefoxAttachmentResults.get(requestId);
  if(attachmentResult&&['attached','needs-caption','error','closed'].includes(status)){
    clearTimeout(attachmentResult.timer);
    azSrFirefoxAttachmentResults.delete(requestId);
    attachmentResult.onResult(status,data.message);
  }
});
function downloadBlobFile(blob,name,{forceAttachment=false}={}){
  // Firefox Desktop can be configured to open PDFs in its built-in viewer even when a
  // download is triggered.  Re-wrapping the bytes as octet-stream keeps this fallback
  // as a real download instead of unexpectedly opening a PDF preview tab.
  const payload=forceAttachment?new Blob([blob],{type:'application/octet-stream'}):blob;
  const url=URL.createObjectURL(payload);const a=document.createElement('a');a.href=url;a.download=name||'AZOBSS-Document.pdf';a.rel='noopener';a.style.display='none';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),isFirefoxDesktop()?10000:2500);return name;
}
async function copyDocumentShareLink(row,type='receipt',button=null){
  if(button){button.disabled=true;button.classList.add('busy')}
  try{const data=await createDocumentTemporary(row,type);await copyPlainText(data.shareUrl);notify(`Temporary PDF link copied. It expires automatically at ${new Date(data.expiresAt).toLocaleTimeString('en-MY',{hour:'2-digit',minute:'2-digit'})}.`);return data.shareUrl}
  catch(e){console.error(e);notify('Could not create/copy temporary PDF link: '+(e.message||e),true);return ''}
  finally{if(button){button.disabled=false;button.classList.remove('busy')}}
}
function setDirectShareWindow(targetWindow,url){
  if(targetWindow&&!targetWindow.closed){try{targetWindow.location.replace(url);return true}catch(_e){try{targetWindow.location.href=url;return true}catch(__e){}}}
  const opened=window.open(url,'_blank','noopener');return !!opened;
}
function temporaryShareText(row,type,shareUrl){
  // Keep temporary-link WhatsApp/Telegram text identical to the actual-PDF share text.
  // This is payment-method aware, so a dormant ToyyibPay URL can never leak into a
  // Maybank invoice after the admin changes Payment Method.
  return documentShareText(row,type,shareUrl);
}
function temporaryDirectShareUrl(row,type,target,shareUrl){
  const text=temporaryShareText(row,type,shareUrl);
  if(target==='whatsapp'){
    return window.AZOBSSCustomerWhatsApp1542?.url(row.customerPhone)||'https://web.whatsapp.com/';
  }
  return `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(text.replace(`PDF: ${shareUrl}`,'').trim())}`;
}
function nativeFileShareSupported(files){
  if(!navigator.share)return false;try{return !navigator.canShare||navigator.canShare({files})}catch(_e){return false}
}
async function prepareSingleActualPdf(context){
  if(!context||context.mode!=='single')throw new Error('A single quotation, invoice or receipt is required.');
  const docType=documentType(context.type);
  const api=pdfApi();if(!api)throw new Error('PDF generator is unavailable. Refresh this page and try again.');
  const prepared=await prepareRowForPdf(context.row,docType);
  const file=api.createFile(prepared,docType);
  if(!(file instanceof File)||!file.size)throw new Error('Generated PDF file is empty.');
  const title=`AZOBSS ${docType==='quotation'?'Quotation':docType==='invoice'?'Invoice':'Receipt'} ${documentNo(prepared,docType)}`;
  const text=documentShareText(prepared,docType);
  return {file,title,text,row:prepared,docType};
}
async function ensureLocalSharePdf(context){
 if(context.localPrepared)return context.localPrepared;
 if(!context.localPreparing)context.localPreparing=prepareSingleActualPdf(context).then(payload=>{context.localPrepared=payload;return payload;}).finally(()=>{context.localPreparing=null;});
 return context.localPreparing;
}
function showLocalShareDetails(context,payload){
 const detail=el('salesReceiptLocalShareDetails');if(!detail||sharePanelContext!==context)return;
 detail.hidden=false;
 const number=normalizeWhatsAppPhone(payload.row?.customerPhone);
 setSharePanelText('salesReceiptLocalSharePhone',number?'Customer: '+window.AZPhone.display('+'+number):'Customer number unavailable — verify the recipient yourself.');
 const note=el('salesReceiptLocalShareNote');if(note)note.value=payload.text;
 setSharePanelText('salesReceiptLocalShareFile',payload.file.name);
}
async function tryNativeSinglePdfShare(context,button=null){
 if(context.systemSharing)return {ok:false,busy:true};
 if(button){button.disabled=true;button.classList.add('busy')}
 try{
  if(!context.localPrepared){
   const prepared=await ensureLocalSharePdf(context);showLocalShareDetails(context,prepared);
   try{await copyPlainText(prepared.text);}catch{}
   setSharePanelText(isFirefoxDesktop()?'salesReceiptShareSystemLabel':'salesReceiptShareNativeLabel','Share prepared PDF — system');
   notify(nativeFileShareSupported([prepared.file])?'PDF prepared. Click Share prepared PDF to open the system share window; select WhatsApp and verify the customer yourself.':'PDF prepared. System file sharing is unavailable here. Use Existing WhatsApp tab — no add-on to download and attach it manually.');
   return {ok:false,preparedOnly:true,prepared};
  }
  const prepared=context.localPrepared;
  if(!nativeFileShareSupported([prepared.file])){notify('System file sharing is unavailable. Use Existing WhatsApp tab — no add-on. No WhatsApp tab was opened.',true);return {ok:false,supported:false,prepared};}
  context.systemSharing=true;
  // The second physical click calls share BEFORE any await or clipboard operation.
  const sharing=navigator.share({files:[prepared.file],title:prepared.title,text:prepared.text});
  await sharing;
  notify('System share window completed. Verify the recipient and delivery in WhatsApp; the receipt has not been marked sent.');
  return {ok:true,supported:true,prepared};
 }catch(error){
  if(error?.name==='AbortError')return {ok:false,cancelled:true};
  notify('Could not share PDF: '+(error?.message||error)+'. Use the no-add-on option. No WhatsApp tab was opened.',true);return {ok:false,error};
 }finally{context.systemSharing=false;if(button){button.disabled=false;button.classList.remove('busy')}}
}
function whatsappMessageUrl(row,type,text){return window.AZOBSSCustomerWhatsApp1542?.url(row?.customerPhone)||'';}
function openDirectUrl(url){
  try{const opened=window.open(url,'_blank','noopener');if(opened)return true}catch(_e){}
  return false;
}
async function firefoxPhysicalPdfToWhatsAppWeb(context,button=null){
  if(context.firefoxTransfer){notify('PDF ini sudah diproses atau dihentikan. Semak preview WhatsApp dahulu; tiada lampiran semula automatik.',true);return false;}
  context.firefoxTransfer={phase:'preparing'};
  if(button){button.disabled=true;button.classList.add('busy')}
  try{
    const ready=await waitForFirefoxBridgeReady(900);
    if(!ready){
      context.firefoxTransfer.phase='requires-update';
      setSharePanelText('salesReceiptShareNativeLabel','Install signed Firefox Bridge 1.3.4');
      setSharePanelText('salesReceiptShareNativeDesc','Disable/remove the old bridge to stop its queue. Use the optional Firefox Bridge guide at /azobss-firefox-whatsapp-pdf-bridge/INSTALL.html, then refresh Admin and WhatsApp. No PDF was queued.');
      notify('Untuk tindakan automatik ini, pasang Firefox Bridge bertandatangan 1.3.4. Disable/remove bridge lama dahulu untuk menghentikan queue lama. Pasang versi baharu melalui panduan Firefox Bridge; kemudian refresh Admin dan WhatsApp. Tiada PDF dihantar.',true);return false;
    }
    const payload=await prepareSingleActualPdf(context);
    context.firefoxTransfer.phase='queued';
    const response=await prepareFirefoxPdfAttachment(payload.file,payload.row?.customerPhone,payload.text,{
      onResult(status,message){
        const accepted=context.firefoxTransfer.phase==='accepted';
        context.firefoxTransfer.phase=status;
        if(sharePanelContext===context&&button){
          setSharePanelText('salesReceiptShareNativeLabel',status==='attached'?'PDF + note prepared — review WhatsApp':
            status==='needs-caption'?'Review preview / Copy Message':'Stopped — no automatic retry');
        }
        if(status==='attached')notify(message||'PDF dan nota sedia. Semak WhatsApp dan tekan Send.');
        if(status==='needs-caption')notify((message||'Nota belum dapat diisi.')+' Gunakan Copy Message dan tampal pada pratonton.',true);
        if(status==='closed'||status==='timeout'||(status==='error'&&accepted)){
          notify(message||'Penyediaan lampiran WhatsApp terhenti. Semak pratonton WhatsApp dahulu.',true);
        }
      }
    });
    if(!response?.ok){context.firefoxTransfer.phase='error';notify('Bridge belum mengesahkan permintaan: '+(response?.message||response?.status||'unknown error')+'. Semak WhatsApp dahulu.',true);return false;}
    if(context.firefoxTransfer.phase!=='queued')return context.firefoxTransfer.phase==='attached';
    context.firefoxTransfer.phase='accepted';
    notify(`${payload.file.name} dan nota diminta sekali sahaja. Semak preview WhatsApp sebelum menekan Send.`);return true;
  }catch(error){context.firefoxTransfer.phase='error';notify('Persediaan PDF dihentikan: '+(error?.message||error)+'. Semak WhatsApp; tiada retry automatik.',true);return false;}
  finally{if(button){button.disabled=true;button.classList.remove('busy')}}
}

async function prepareManualWhatsAppPdf(context,button=null){
 if(context.manualPreparing)return false;
 context.manualPreparing=true;
 if(button){button.disabled=true;button.classList.add('busy')}
 try{
  const payload=await ensureLocalSharePdf(context);showLocalShareDetails(context,payload);
  if(!context.manualDownloaded){downloadBlobFile(payload.file,payload.file.name,{forceAttachment:isFirefoxDesktop()});context.manualDownloaded=true;}
  let copied=false;try{await copyPlainText(payload.text);copied=true;}catch{}
  notify((copied?'Document note copied. ':'Copy the note shown below. ')+'Switch to your existing WhatsApp tab, find the customer number shown here, attach '+payload.file.name+' from Downloads and paste the note in its caption. Review before Send. No new tab was opened.');
  return true;
 }catch(error){notify('Could not prepare PDF: '+(error?.message||error),true);return false;}
 finally{context.manualPreparing=false;if(button){button.disabled=false;button.classList.remove('busy')}}
}
async function shareTemporaryFile(data,title,text,button=null,{preferredApp=''}={}){
  if(button){button.disabled=true;button.classList.add('busy')}
  try{
    const file=await fetchTemporaryFile(data);
    if(!nativeFileShareSupported([file]))throw new Error('This browser cannot share PDF files directly. Use Copy PDF Link instead.');
    // Keep the exact message available as a fallback because some desktop share targets
    // accept the PDF file but may ignore the accompanying text/caption.
    let copied=false;
    try{await copyPlainText(text);copied=true}catch(_e){}
    if(preferredApp)notify(`Actual PDF and message are ready. Choose ${preferredApp} in the Share window.`);
    await navigator.share({files:[file],title,text});
    await deleteTemporaryDocument(data).catch(()=>{});
    if(sharePanelContext?.temp?.id===data.id)sharePanelContext.temp=null;
    const copyNote=copied?' The same message and payment link were copied for quick Paste if the app omitted the caption.':'';
    notify(`Actual PDF file shared successfully.${copyNote}`);
    return true;
  }catch(e){if(e&&e.name==='AbortError')return false;console.error(e);notify('PDF file sharing failed: '+(e.message||e),true);return false}
  finally{if(button){button.disabled=false;button.classList.remove('busy')}}
}
async function shareSingleActualPdfWithMessage(context,button=null,preferredApp='WhatsApp'){
  if(!context||context.mode!=='single')throw new Error('A single invoice or receipt is required.');
  const docType=documentType(context.type);
  const title=`AZOBSS ${docType==='invoice'?'Invoice':'Receipt'} ${documentNo(context.row,docType)}`;
  try{
    const data=await ensureSharePanelTemporary(button);
    const text=documentShareText(context.row,docType);
    return shareTemporaryFile(data,title,text,button,{preferredApp});
  }catch(backendError){
    console.warn('Temporary backend share unavailable; using browser-generated PDF directly:',backendError);
    const file=await createDocumentFile(context.row,docType);
    const text=documentShareText(context.row,docType);
    if(!nativeFileShareSupported([file]))throw backendError;
    try{await copyPlainText(text)}catch(_e){}
    if(preferredApp)notify(`Actual PDF and message are ready locally. Choose ${preferredApp} in the Share window.`);
    await navigator.share({files:[file],title,text});
    notify('Actual PDF shared directly from the browser without using backend storage.');
    return true;
  }
}
async function shareDocumentPdf(row,type,button=null){
  try{const temp=await createDocumentTemporary(row,type);return shareTemporaryFile(temp,`AZOBSS ${documentType(type)==='invoice'?'Invoice':'Receipt'} ${documentNo(row,type)}`,documentShareText(row,type),button)}
  catch(e){console.error(e);notify('Could not prepare the temporary PDF: '+(e.message||e),true)}
}
function closeSharePanel(){const panel=el('salesReceiptSharePanel');if(panel)panel.hidden=true;sharePanelContext=null}
function setSharePanelText(id,value){const node=el(id);if(node)node.textContent=value}
function openSharePanel(row,type='receipt'){
  if(!row)return;const docType=documentType(type);const label=docType==='quotation'?'Quotation':docType==='invoice'?'Invoice':'Receipt';
  sharePanelContext={mode:'single',row,type:docType,temp:null,tempPromise:null};
  setSharePanelText('salesReceiptShareTitle',`Share ${label}`);setSharePanelText('salesReceiptShareMeta',`${documentNo(row,docType)} • ${row.customerName||'Customer'} • ${money(row.gross)}`);
  const firefoxDesktop=isFirefoxDesktop();
  const guide=el('salesReceiptBridgeGuide');if(guide){guide.hidden=!firefoxDesktop||firefoxWhatsAppBridgeReady();}
  const system=el('salesReceiptShareSystem');if(system){system.hidden=!firefoxDesktop;system.disabled=false;}
  const manual=el('salesReceiptShareManual');if(manual){manual.hidden=false;manual.disabled=false;}
  const detail=el('salesReceiptLocalShareDetails');if(detail)detail.hidden=true;
  setSharePanelText('salesReceiptShareSystemLabel','System share — no add-on');
  setSharePanelText('salesReceiptShareNativeLabel',firefoxDesktop?'Firefox Bridge — optional':'Chrome / Edge — no add-on');
  setSharePanelText('salesReceiptShareNativeDesc',firefoxDesktop?'Reuse the existing WhatsApp tab, verify the customer and prepare one PDF + note. Requires signed Firefox Bridge 1.3.4. You press Send.':'Prepare the PDF first, then click again for the system share window. Select WhatsApp and the customer yourself. AZOBSS opens no WhatsApp tab.');
  const isMaybankInvoice=docType==='invoice'&&['pending','deposit-paid'].includes(normalizeStatus(row.status))&&rowUsesMaybank(row);
  const isToyyibInvoice=docType==='invoice'&&normalizeStatus(row.status)==='pending'&&rowUsesToyyibPay(row);
  setSharePanelText('salesReceiptShareWhatsAppLabel','WhatsApp Customer');
  setSharePanelText('salesReceiptShareTelegramLabel',docType==='quotation'?'Telegram Quotation Link':docType==='invoice'?(isMaybankInvoice?'Telegram Invoice + Maybank':isToyyibInvoice?'Telegram Invoice + Payment Link':'Telegram Invoice Link'):'Telegram Receipt Link');
  setSharePanelText('salesReceiptShareLinkLabel',`Copy ${label} PDF Link`);
  setSharePanelText('salesReceiptShareWhatsAppDesc',firefoxWhatsAppBridgeReady()?'Open and verify the customer in the existing WhatsApp tab.':'Copy customer number and switch to your existing WhatsApp tab. No add-on or new tab.');
  setSharePanelText('salesReceiptShareTelegramDesc',docType==='quotation'?'Open Telegram with the temporary quotation PDF link.':docType==='invoice'?(isToyyibInvoice?'Open Telegram with the temporary invoice PDF link and ToyyibPay payment link.':isMaybankInvoice?'Open Telegram with the temporary invoice PDF link and Maybank payment details.':'Open Telegram with the temporary invoice PDF link.'):'Open Telegram with the temporary receipt PDF link.');
  setSharePanelText('salesReceiptShareLinkDesc',`Copy the temporary ${label.toLowerCase()} PDF link.`);
  setSharePanelText('salesReceiptShareMessageDesc','Copy the document note and relevant payment details for pasting into WhatsApp. No temporary PDF link is needed.');
  setSharePanelText('salesReceiptShareDownloadLabel','Download PDF');
  if(el('salesReceiptSharePrint'))el('salesReceiptSharePrint').hidden=false;
  const panel=el('salesReceiptSharePanel');if(panel){const nativeButton=panel.querySelector('[data-sr-share-action="native"]');if(nativeButton){nativeButton.disabled=false;nativeButton.title='Prepare and test the actual PDF file when clicked.';delete nativeButton.dataset.srFallbackWhatsappUrl}panel.hidden=false;nativeButton?.focus()}
}

function openBulkSharePanel(){
  for(const id of ['salesReceiptShareSystem','salesReceiptShareManual','salesReceiptLocalShareDetails','salesReceiptBridgeGuide']){const node=el(id);if(node)node.hidden=true;}
  const rows=getSelectedRows();if(!rows.length)return notify('Select at least one record first.',true);
  sharePanelContext={mode:'bulk',rows,temp:null,tempPromise:null};setSharePanelText('salesReceiptShareTitle','Share Selected Documents');setSharePanelText('salesReceiptShareMeta',`${rows.length} selected document(s) in one temporary ZIP`);setSharePanelText('salesReceiptShareNativeLabel','Share Actual ZIP File');setSharePanelText('salesReceiptShareWhatsAppLabel','Open WhatsApp Web');setSharePanelText('salesReceiptShareTelegramLabel','Telegram ZIP Link');setSharePanelText('salesReceiptShareLinkLabel','Copy ZIP Link');setSharePanelText('salesReceiptShareWhatsAppDesc','Open WhatsApp Web.');setSharePanelText('salesReceiptShareTelegramDesc','Open Telegram with the temporary ZIP link.');setSharePanelText('salesReceiptShareLinkDesc','Copy the temporary ZIP link.');setSharePanelText('salesReceiptShareMessageDesc','Copy a summary and the temporary ZIP link.');setSharePanelText('salesReceiptShareDownloadLabel','Download ZIP');if(el('salesReceiptSharePrint'))el('salesReceiptSharePrint').hidden=true;const panel=el('salesReceiptSharePanel');if(panel){panel.hidden=false;panel.querySelector('[data-sr-share-action="native"]')?.focus()}
}
async function openTemporaryApp(target,context,button=null,{fileShareFallback=false}={}){
  const targetWindow=window.open('about:blank','_blank');
  if(!targetWindow){notify(`${target==='whatsapp'?'WhatsApp':'Telegram'} popup was blocked. Allow popups for AZOBSS and try again.`,true);return false}
  try{targetWindow.opener=null}catch(_e){}
  if(button){button.disabled=true;button.classList.add('busy')}
  try{
    const data=await ensureSharePanelTemporary();let url='';
    if(context.mode==='single')url=temporaryDirectShareUrl(context.row,context.type,target,data.shareUrl);
    else{const text=`${bulkShareSummary(context.rows||[])}
ZIP: ${data.shareUrl}`;url=target==='whatsapp'?`https://wa.me/?text=${encodeURIComponent(text)}`:`https://t.me/share/url?url=${encodeURIComponent(data.shareUrl)}&text=${encodeURIComponent(bulkShareSummary(context.rows||[]))}`}
    if(!setDirectShareWindow(targetWindow,url))throw new Error(`${target==='whatsapp'?'WhatsApp':'Telegram'} popup was blocked.`);
    notify(fileShareFallback?`This browser cannot attach PDF files directly. Opened ${target==='whatsapp'?'WhatsApp':'Telegram'} with the secure temporary PDF link instead.`:`Opened ${target==='whatsapp'?'WhatsApp':'Telegram'} with a temporary backend link. No local download was created.`);
    return true;
  }catch(e){try{targetWindow.close()}catch(_e){}console.error(e);notify('Could not open the app with the temporary file: '+(e.message||e),true);return false}
  finally{if(button){button.disabled=false;button.classList.remove('busy')}}
}
async function runSharePanelAction(action,button=null){
  const context=sharePanelContext;if(!context)return;
  if(action==='whatsapp'){
    const rows=context.mode==='single'?[context.row]:context.rows||[];
    const recipients=[...new Set(rows.map(row=>window.AZOBSSCustomerWhatsApp1542?.url(row.customerPhone)||'').filter(Boolean))];
    const url=rows.length&&recipients.length===1&&rows.every(row=>window.AZOBSSCustomerWhatsApp1542?.url(row.customerPhone)===recipients[0])?recipients[0]:context.mode==='bulk'?'https://web.whatsapp.com/':'';
    if(!url){notify('Customer phone unavailable or invalid.',true);return false;}
    return window.AZOBSSCustomerWhatsApp1542.openURL(url);
  }
  if(action==='telegram')return openTemporaryApp('telegram',context,button);
  if(action==='link'){
    if(button){button.disabled=true;button.classList.add('busy')}
    try{const data=await ensureSharePanelTemporary();await copyPlainText(data.shareUrl);notify('Temporary backend link copied. It will delete itself automatically.')}catch(e){notify('Could not copy the temporary link: '+(e.message||e),true)}finally{if(button){button.disabled=false;button.classList.remove('busy')}}return;
  }
  if(action==='message'){
    if(button){button.disabled=true;button.classList.add('busy')}
    try{let text;if(context.mode==='single')text=documentShareText(context.row,context.type);else{const data=await ensureSharePanelTemporary();text=`${bulkShareSummary(context.rows||[])}\nZIP: ${data.shareUrl}`;}await copyPlainText(text);notify('Document message copied. Paste once into WhatsApp.')}catch(e){notify('Could not copy message: '+(e.message||e),true)}finally{if(button){button.disabled=false;button.classList.remove('busy')}}return;
  }
  if(action==='manual'&&context.mode==='single')return prepareManualWhatsAppPdf(context,button);
  if(action==='system'&&context.mode==='single')return tryNativeSinglePdfShare(context,button);
  if(action==='copy-phone'&&context.mode==='single'){
    const number=normalizeWhatsAppPhone(context.row?.customerPhone);if(!number)return notify('Customer phone unavailable or invalid.',true);
    try{await copyPlainText(window.AZPhone.display('+'+number));notify('Customer number copied. Switch to your existing WhatsApp tab.');}catch{notify('Copy the customer number shown above manually.',true);}return;
  }
  if(action==='native'){
    if(context.mode==='single'){
      if(isFirefoxDesktop())return firefoxPhysicalPdfToWhatsAppWeb(context,button);
      return tryNativeSinglePdfShare(context,button);
    }
    try{const data=await ensureSharePanelTemporary(button);const title=`AZOBSS ${context.rows.length} selected document(s)`;const text=bulkShareSummary(context.rows);return await shareTemporaryFile(data,title,text,button)}catch(e){notify('Could not prepare temporary share file: '+(e.message||e),true)}return;
  }
  if(action==='download'){
    if(context.mode==='single')return downloadDocumentPdf(context.row,context.type,button);
    return bulkDownloadSelected(button);
  }
  if(action==='print'&&context.mode==='single')return printDocument(context.row,context.type,button);
}

const AZ_SR_CRC_TABLE=(()=>{const table=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);table[n]=c>>>0}return table})();
function crc32(bytes){let crc=0xffffffff;for(const value of bytes)crc=AZ_SR_CRC_TABLE[(crc^value)&0xff]^(crc>>>8);return (crc^0xffffffff)>>>0}
function zipDosTime(ms=Date.now()){const d=new Date(ms);const year=Math.max(1980,d.getFullYear());return {time:((d.getHours()&31)<<11)|((d.getMinutes()&63)<<5)|((Math.floor(d.getSeconds()/2))&31),date:(((year-1980)&127)<<9)|(((d.getMonth()+1)&15)<<5)|(d.getDate()&31)}}
function write16(view,offset,value){view.setUint16(offset,value&0xffff,true)}
function write32(view,offset,value){view.setUint32(offset,value>>>0,true)}
function concatUint8(parts){const size=parts.reduce((sum,p)=>sum+p.length,0);const out=new Uint8Array(size);let offset=0;for(const part of parts){out.set(part,offset);offset+=part.length}return out}
function buildStoredZip(entries){
  const encoder=new TextEncoder();const locals=[];const centrals=[];let offset=0;
  for(const entry of entries){const nameBytes=encoder.encode(entry.name);const data=entry.bytes instanceof Uint8Array?entry.bytes:new Uint8Array(entry.bytes);const crc=crc32(data);const dt=zipDosTime(entry.lastModified||Date.now());
    const local=new Uint8Array(30+nameBytes.length);const lv=new DataView(local.buffer);write32(lv,0,0x04034b50);write16(lv,4,20);write16(lv,6,0x0800);write16(lv,8,0);write16(lv,10,dt.time);write16(lv,12,dt.date);write32(lv,14,crc);write32(lv,18,data.length);write32(lv,22,data.length);write16(lv,26,nameBytes.length);write16(lv,28,0);local.set(nameBytes,30);locals.push(local,data);
    const central=new Uint8Array(46+nameBytes.length);const cv=new DataView(central.buffer);write32(cv,0,0x02014b50);write16(cv,4,20);write16(cv,6,20);write16(cv,8,0x0800);write16(cv,10,0);write16(cv,12,dt.time);write16(cv,14,dt.date);write32(cv,16,crc);write32(cv,20,data.length);write32(cv,24,data.length);write16(cv,28,nameBytes.length);write16(cv,30,0);write16(cv,32,0);write16(cv,34,0);write16(cv,36,0);write32(cv,38,0);write32(cv,42,offset);central.set(nameBytes,46);centrals.push(central);offset+=local.length+data.length;
  }
  const centralBytes=concatUint8(centrals);const end=new Uint8Array(22);const ev=new DataView(end.buffer);write32(ev,0,0x06054b50);write16(ev,4,0);write16(ev,6,0);write16(ev,8,entries.length);write16(ev,10,entries.length);write32(ev,12,centralBytes.length);write32(ev,16,offset);write16(ev,20,0);return concatUint8([...locals,centralBytes,end]);
}
async function uniquePdfEntries(rows){const api=pdfApi();if(!api)throw new Error('PDF generator is unavailable.');const used=new Map();const out=[];for(const original of rows){const type=documentKindForStatus(original.status);const row=await prepareRowForPdf(original,type);let name=api.filename(row,type);const count=(used.get(name)||0)+1;used.set(name,count);if(count>1)name=name.replace(/\.pdf$/i,`-${count}.pdf`);out.push({name,bytes:api.buildBytes(row,type),row,type,lastModified:Date.now()})}return out}
function bulkZipName(count){return `AZOBSS-Invoices-Receipts-${localDateInput()}-${count}-files.zip`}
function downloadBytes(bytes,name,type='application/octet-stream'){const url=URL.createObjectURL(new Blob([bytes],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2500);return name}
async function createSelectedBundleTemporary(rows){
  if(!rows.length)throw new Error('Select at least one record first.');
  const entries=await uniquePdfEntries(rows);const zipBytes=buildStoredZip(entries);const zipName=bulkZipName(entries.length);const blob=new Blob([zipBytes],{type:'application/zip'});return createTemporaryBlob(blob,zipName,`BULK-${localDateInput()}-${entries.length}`,'application/zip');
}
async function bulkDownloadSelected(button=null){
  const rows=getSelectedRows();if(!rows.length)return notify('Select at least one record first.',true);if(button){button.disabled=true;button.classList.add('busy')}
  let temp=null;try{temp=await createSelectedBundleTemporary(rows);const file=await fetchTemporaryFile(temp);downloadBlobFile(file,file.name||temp.filename);await deleteTemporaryDocument(temp).catch(()=>{});if(sharePanelContext?.temp?.id===temp.id)sharePanelContext.temp=null;notify(`Downloaded ${rows.length} selected document(s) from the temporary backend ZIP.`)}catch(e){console.error(e);notify('Bulk download failed: '+(e.message||e),true)}finally{if(button){button.classList.remove('busy');button.disabled=false;updateBulkUI()}}
}
function bulkShareSummary(rows){const docs=rows.slice(0,8).map(r=>`${documentKindForStatus(r.status)==='invoice'?'Invoice':'Receipt'} ${currentDocumentNo(r)} - ${r.customerName}`);return [`AZOBSS selected documents: ${rows.length}`,...docs,rows.length>8?`+${rows.length-8} more document(s)`:'' ].filter(Boolean).join('\n')}
async function bulkCopyLinkSelected(button=null){
  const rows=getSelectedRows();if(!rows.length)return notify('Select at least one record first.',true);if(button){button.disabled=true;button.classList.add('busy')}
  try{const data=await createSelectedBundleTemporary(rows);await copyPlainText(data.shareUrl);notify(`Temporary ZIP link copied for ${rows.length} selected document(s).`)}catch(e){console.error(e);notify('Bulk link failed: '+(e.message||e),true)}finally{if(button){button.classList.remove('busy');button.disabled=false;updateBulkUI()}}
}
async function bulkShareSelected(button=null){
  const rows=getSelectedRows();if(!rows.length)return notify('Select at least one record first.',true);const customers=new Set(rows.map(r=>normalizeWhatsAppPhone(r.customerPhone)||String(r.customerEmail||r.customerName||'').toLowerCase()));if(customers.size>1&&!confirm(`${rows.length} selected documents belong to ${customers.size} different customers. They will be shared together. Continue?`))return;
  let temp=null;try{temp=await createSelectedBundleTemporary(rows);return await shareTemporaryFile(temp,`AZOBSS ${rows.length} selected document(s)`,bulkShareSummary(rows),button)}catch(e){console.error(e);notify('Bulk file sharing failed: '+(e.message||e),true)}finally{updateBulkUI()}
}
async function bulkDeleteSelected(button=null){
  const rows=getSelectedRows();if(!rows.length)return notify('Select at least one record first.',true);const paid=rows.filter(r=>isRecognizedPayment(r.status)).length;const manual=rows.filter(r=>r.source==='manual');const website=rows.filter(r=>r.source==='website');const warning=paid?`\n\nWarning: ${paid} Paid record(s) will be removed from sales and profit totals.`:'';
  if(!confirm(`Delete ${rows.length} selected record(s)?\n\nManual: ${manual.length}\nWebsite: ${website.length}${warning}\n\nThis cannot be undone.`))return;if(button){button.disabled=true;button.classList.add('busy')}
  let deleted=0;const errors=[];
  try{
    const manualResults=await Promise.allSettled(manual.map(row=>deleteDoc(doc(db,'receipts',row.docId))));manualResults.forEach(result=>{if(result.status==='fulfilled')deleted++;else errors.push(result.reason?.message||String(result.reason))});
    const refs=mergeDeleteRefs(...website.map(row=>row.deleteRefs||[websiteDeleteRef(row,row.docId,row.sourceName)]));
    if(refs.length){try{const res=await fetch(BACKEND+'/api/admin/payment-logs/delete',{method:'POST',headers:await adminBackendHeaders(),body:JSON.stringify({records:refs}),cache:'no-store'});const text=await res.text();let data={};try{data=JSON.parse(text)}catch(_e){}if(!res.ok||data.ok===false)throw new Error(data.error||`Delete HTTP ${res.status}`);deleted+=website.length}catch(error){console.warn('Bulk backend website delete failed:',error);let fallbackDeleted=0;for(const ref of refs){if(ref.collection!=='purchaseLogs'||!ref.docId)continue;try{await deleteDoc(doc(db,'purchaseLogs',ref.docId));fallbackDeleted++}catch(e){errors.push(e?.message||String(e))}}const websiteWithPurchaseRef=website.filter(row=>(row.deleteRefs||[]).some(ref=>ref.collection==='purchaseLogs'&&ref.docId)).length;deleted+=Math.min(fallbackDeleted,websiteWithPurchaseRef);if(!fallbackDeleted)errors.push(error?.message||String(error))}}
    selectedRowIds.clear();await loadData({force:true});if(errors.length)notify(`Deleted ${deleted} record(s). ${errors.length} operation(s) could not be completed.`,true);else notify(`Deleted ${rows.length} selected record(s).`)
  }catch(e){console.error(e);notify('Bulk delete failed: '+(e.message||e),true)}finally{if(button){button.classList.remove('busy');updateBulkUI()}}
}
function csvCell(v){const s=String(v??'');return /[",\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s}
function exportCsv(){
  const headers=['Document Type','Document No','Invoice No','Receipt No','Date','Source','Status','Customer','Phone','Email','Address','Categories','Items','Payment Method','Invoice Amount / Total','Paid Gross','Product Cost','Shipping Charged','Shipping Cost','Payment Fee','Commission','Other Cost','Recognized Costs','Net Profit'];
  const rows=visibleRows.filter(r=>!heldSales.has(r)).map(r=>[documentKindForStatus(r.status),currentDocumentNo(r),r.invoiceNo||'',r.receiptNo||'',new Date(r.saleDateMs||0).toISOString(),r.source,r.status,r.customerName,r.customerPhone,r.customerEmail,r.customerAddress||'',categoriesForRow(r).map(categoryLabel).join(' | '),(r.items||[]).map(i=>`${i.name} x${i.qty}`).join(' | '),r.paymentMethod,num(r.gross).toFixed(2),receivedAmount(r).toFixed(2),num(r.productCost).toFixed(2),num(r.shippingCharge).toFixed(2),num(r.shippingCost).toFixed(2),num(r.paymentFee).toFixed(2),num(r.commission).toFixed(2),num(r.otherCost).toFixed(2),recognizedCosts(r).toFixed(2),recognizedProfit(r).toFixed(2)]);
  const csv='\ufeff'+[headers,...rows].map(r=>r.map(csvCell).join(',')).join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='AZOBSS-Sales-Invoices-Receipts-'+localDateInput()+'.csv';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);notify('CSV exported.')
}
function selectSalesReceiptView(view){
  for(const button of el('salesReceiptDocViews')?.querySelectorAll('[data-sr-doc-view]')||[]){
    const selected=button.dataset.srDocView===view;
    button.classList.toggle('active',selected);
    button.setAttribute('aria-pressed',String(selected));
  }
  const service=view==='service-notes',purchasing=view==='purchase-orders';
  for(const id of ['salesReceiptLedgerPanel','salesReceiptSummary','salesReceiptRefresh','salesReceiptExport']){
    if(el(id))el(id).hidden=service||purchasing;
  }
  if(el('salesReceiptServiceNotesPanel'))el('salesReceiptServiceNotesPanel').hidden=!service;
  if(el('salesReceiptPurchaseOrdersPanel'))el('salesReceiptPurchaseOrdersPanel').hidden=!purchasing;
  document.dispatchEvent(new CustomEvent('azobss:sales-receipts-view',{detail:{view}}));
}
function clearFilters(){salesReceiptDocView='all';selectSalesReceiptView('all');['salesReceiptSearch','salesReceiptFrom','salesReceiptTo'].forEach(id=>{if(el(id))el(id).value=''});if(el('salesReceiptCategory'))el('salesReceiptCategory').value='all';if(el('salesReceiptStatus'))el('salesReceiptStatus').value='all';if(el('salesReceiptSource'))el('salesReceiptSource').value='all';if(el('salesReceiptPaymentFilter'))el('salesReceiptPaymentFilter').value='all';if(el('salesReceiptShipmentFilter1813'))el('salesReceiptShipmentFilter1813').value='all';if(el('salesReceiptSort'))el('salesReceiptSort').value='newest';currentPage=1;applyFilters()}
async function createPoFromReceipt(button){
  const row=findRow(button.dataset.srCreatePo);
  if(!canCreatePO(row))return notify('Only saved paid hardware receipts can create a purchase order.',true);
  if(!window.AZOBSSBusinessOps?.openFromReceipt)return notify('Purchase Orders is loading. Refresh the Admin page and retry.',true);
  if(button.disabled)return;
  button.disabled=true;
  try{await window.AZOBSSBusinessOps.openFromReceipt(row);}
  catch(error){notify(error?.message||'Purchase order could not be prepared.',true);}
  finally{button.disabled=false;}
}
function bind(){
  if(window.__azSalesReceiptsBound)return;window.__azSalesReceiptsBound=true;
  window.addEventListener('azobss:shipment-status-changed',event=>{
    for(const status of event.detail||[]){
      const key=shipmentRefKey(status);
      parcelStatuses.set(key,status);
      parcelRefresh?.set(key,status);
    }
    applyFilters();
  });
  document.addEventListener('click',e=>{const po=e.target.closest('[data-sr-create-po]');if(po){e.preventDefault();createPoFromReceipt(po);}});
  document.addEventListener('click',e=>{const button=e.target.closest('[data-sr-shipping]');if(button){const ref=refForLedger(findRow(button.dataset.srShipping));if(ref)window.AZOBSSShippingLabels.open([ref]);}});
  el('salesReceiptUnshipped')?.addEventListener('click',()=>{
    const filter=el('salesReceiptShipmentFilter1813');
    filter.value=filter.value==='not-shipped'?'all':'not-shipped';
    filter.dispatchEvent(new Event('change'));
  });
  el('salesReceiptPageSize')?.addEventListener('change',event=>{
    const value=Number(event.target.value);
    if([10,25,50].includes(value)){PAGE_SIZE=value;currentPage=1;renderTable();}
  });
  el('salesReceiptBulkShipping')?.addEventListener('click',()=>window.AZOBSSShippingLabels.open(getSelectedRows().map(refForLedger).filter(Boolean)));
  ['salesReceiptSearch','salesReceiptCategory','salesReceiptStatus','salesReceiptSource','salesReceiptPaymentFilter','salesReceiptShipmentFilter1813','salesReceiptSort','salesReceiptFrom','salesReceiptTo'].forEach(id=>el(id)?.addEventListener(id==='salesReceiptSearch'?'input':'change',()=>{currentPage=1;applyFilters()}));
  el('salesReceiptNewQuotation')?.addEventListener('click',openQuotationForm);el('salesReceiptNew')?.addEventListener('click',()=>openForm());el('salesReceiptRefresh')?.addEventListener('click',()=>loadData({force:true}));el('salesReceiptExport')?.addEventListener('click',exportCsv);el('salesReceiptClearFilters')?.addEventListener('click',clearFilters);el('salesReceiptPrev')?.addEventListener('click',()=>{if(currentPage>1){currentPage--;renderTable()}});el('salesReceiptNext')?.addEventListener('click',()=>{const p=Math.ceil(visibleRows.length/PAGE_SIZE);if(currentPage<p){currentPage++;renderTable()}});
  el('salesReceiptDocViews')?.addEventListener('click',e=>{
    const button=e.target.closest('[data-sr-doc-view]');
    if(!button)return;
    const view=button.dataset.srDocView;
    selectSalesReceiptView(view);
    if(view==='service-notes'||view==='purchase-orders')return;
    salesReceiptDocView=view;
    currentPage=1;
    applyFilters();
  });
  el('salesReceiptSelectAllFiltered')?.addEventListener('change',e=>setRowsSelected(visibleRows,e.target.checked));el('salesReceiptSelectPage')?.addEventListener('change',e=>setRowsSelected(currentPageRows(),e.target.checked));
  el('salesReceiptBulkDownload')?.addEventListener('click',e=>bulkDownloadSelected(e.currentTarget));el('salesReceiptBulkCopyLink')?.addEventListener('click',e=>bulkCopyLinkSelected(e.currentTarget));el('salesReceiptBulkShare')?.addEventListener('click',openBulkSharePanel);el('salesReceiptBulkDelete')?.addEventListener('click',e=>bulkDeleteSelected(e.currentTarget));
  document.addEventListener('pointerdown',e=>{

    if(!e.target.closest('.az1194-invoice-staff-lookup'))hideCommissionStaffSuggestions();
  });
  const staffSearch=el('salesReceiptCommissionStaffSearch');staffSearch?.addEventListener('focus',()=>renderCommissionStaffSuggestions().catch(()=>{}));staffSearch?.addEventListener('input',()=>{selectedCommissionStaff=null;renderSelectedCommissionStaff();renderCommissionStaffSuggestions().catch(()=>{})});el('salesReceiptCommissionStaffSuggestions')?.addEventListener('pointerdown',e=>{const b=e.target.closest('[data-sr-commission-staff-index]');if(!b)return;e.preventDefault();setCommissionStaff(commissionStaffMatches[Number(b.dataset.srCommissionStaffIndex)]);});el('salesReceiptCommissionStaffClear')?.addEventListener('click',()=>setCommissionStaff(null));
  el('salesReceiptAddItem')?.addEventListener('click',()=>addItemRow({category:'other',name:'',qty:1,unitPrice:0,unitCost:0}));el('salesReceiptDialogClose')?.addEventListener('click',closeForm);el('salesReceiptCancel')?.addEventListener('click',closeForm);el('salesReceiptSave')?.addEventListener('click',saveForm);el('salesReceiptDialog')?.addEventListener('click',e=>{if(e.target===el('salesReceiptDialog')){e.preventDefault();e.stopPropagation()}});
  el('salesReceiptShareClose')?.addEventListener('click',closeSharePanel);el('salesReceiptSharePanel')?.addEventListener('click',e=>{if(e.target===el('salesReceiptSharePanel')){closeSharePanel();return}const action=e.target.closest('[data-sr-share-action]');if(action)runSharePanelAction(action.dataset.srShareAction,action)});
  ['salesReceiptDiscount','salesReceiptShippingCharge','salesReceiptShippingCost','salesReceiptOtherCost'].forEach(id=>el(id)?.addEventListener('input',recalcForm));
  el('salesReceiptCommissionPercent')?.addEventListener('input',()=>{syncCommissionAmountFromPercent();recalcForm()});el('salesReceiptCommission')?.addEventListener('input',()=>{syncCommissionPercentFromAmount();recalcForm()});
  el('salesReceiptPaymentFee')?.addEventListener('input',e=>{delete e.currentTarget.dataset.autoToyyibFee;recalcForm()});
  el('salesReceiptFormStatus')?.addEventListener('change',()=>syncFormDocumentMode(false));
  el('salesReceiptPaymentMethod')?.addEventListener('change',()=>{syncMaybankAccountField();syncManualPaymentFeeDefault();syncToyyibCustomerRequirements();recalcForm()});
  document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(!el('salesReceiptSharePanel')?.hidden){closeSharePanel();return}if(!el('salesReceiptDialog')?.hidden){e.preventDefault();return}});
  document.addEventListener('change',e=>{const checkbox=e.target.closest('[data-sr-select]');if(!checkbox)return;const id=checkbox.dataset.srSelect;if(checkbox.checked)selectedRowIds.add(id);else selectedRowIds.delete(id);updateBulkUI()});
  document.addEventListener('click', async e => {
    const button = e.target.closest('[data-sr-chip-cancel]');
    const row = button && findRow(button.dataset.srChipCancel);
    if (!row || !confirm('Cancel the unpaid CHIP checkout for ' + row.invoiceNo + '?')) return;
    button.disabled = true;
    try {
      const response = await fetch(BACKEND + '/api/admin/site/chip-cancel', {
        method:'POST', headers:await adminBackendHeaders(), body:JSON.stringify({orderId:row.orderId}), cache:'no-store'
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'CHIP cancellation could not be verified.');
      if (data.status === 'pending') throw new Error('CHIP has not confirmed cancellation. Check again once processing is complete.');
      await loadData({force:true});
      notify(data.status === 'cancelled' ? 'CHIP checkout cancelled.' : 'CHIP confirmed that this payment was already paid.');
    } catch (error) {
      notify(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  document.addEventListener('click', e => {
    const button = e.target.closest('[data-sr-chip-link]');
    const row = button && findRow(button.dataset.srChipLink);
    if (row) openChipInvoiceLink(row);
  });
  document.addEventListener('click',e=>{const quoteAccept=e.target.closest('[data-sr-quote-accept]');if(quoteAccept){updateQuotationStatus(quoteAccept.dataset.srQuoteAccept,'quote-accepted',quoteAccept);return}const quoteConvert=e.target.closest('[data-sr-quote-convert]');if(quoteConvert){convertQuotationToInvoice(quoteConvert.dataset.srQuoteConvert,quoteConvert);return}const moreBtn=e.target.closest('[data-sr-items-more]');if(moreBtn){const rowId=moreBtn.dataset.srItemsMore;const panel=document.querySelector(`[data-sr-items-more-panel="${CSS.escape(rowId)}"]`);if(panel){const open=moreBtn.getAttribute('aria-expanded')==='true';panel.hidden=open;moreBtn.setAttribute('aria-expanded',open?'false':'true');moreBtn.textContent=open?`+${panel.children.length} more ▾`:'Show less ▴';}return}const edit=e.target.closest('[data-sr-edit]');if(edit){const row=findRow(edit.dataset.srEdit);if(row)openForm(row);return}const del=e.target.closest('[data-sr-delete-row]');if(del){deleteRow(del.dataset.srDeleteRow,del);return}const dl=e.target.closest('[data-sr-doc-download]');if(dl){const row=findRow(dl.dataset.srRow);if(row)downloadDocumentPdf(row,dl.dataset.srDocDownload,dl);return}const cp=e.target.closest('[data-sr-doc-copy]');if(cp){const row=findRow(cp.dataset.srRow);if(row)copyDocumentShareLink(row,cp.dataset.srDocCopy,cp);return}const pr=e.target.closest('[data-sr-doc-print]');if(pr){const row=findRow(pr.dataset.srRow);if(row)printDocument(row,pr.dataset.srDocPrint,pr);return}const share=e.target.closest('[data-sr-doc-share]');if(share){const row=findRow(share.dataset.srRow);if(row)openSharePanel(row,share.dataset.srDocType);return}const sentToggle=e.target.closest('[data-sr-receipt-sent-toggle]');if(sentToggle){const row=findRow(sentToggle.dataset.srReceiptSentToggle);if(row)setReceiptDeliveryState(row,sentToggle.dataset.srNextSent==='1','manual-toggle',sentToggle);return}const pay=e.target.closest('[data-sr-open-payment]');if(pay){const row=findRow(pay.dataset.srOpenPayment);if(row){pay.disabled=true;ensureToyyibPayInvoice(row,{silent:true}).then(r=>{if(r.paymentUrl)window.open(r.paymentUrl,'_blank','noopener');else throw new Error('ToyyibPay payment URL is missing.')}).catch(err=>notify('Could not open ToyyibPay: '+(err.message||err),true)).finally(()=>{pay.disabled=false})}}});
}
function startManualReceiptPaymentWatch(){
  // Quota saver: check only every five minutes and only while a Pending manual
  // invoice exists. The former 15-second full reload could consume the free
  // Firestore daily read quota very quickly.
  if(manualReceiptPollTimer)return;
  manualReceiptPollTimer=window.azobssLongSessionInterval(async()=>{
    const section=el('salesreceipts');
    const dialogOpen=el('salesReceiptDialog')?.hidden===false;
    const hasPendingManual=manualRows.some(row=>row.source==='manual'&&normalizeStatus(row.status)==='pending');
    if(!section?.classList.contains('active')||document.hidden||dialogOpen||!hasPendingManual||manualReceiptPollBusy||loadingPromise)return;
    if(lastSuccessfulLoadAt&&Date.now()-lastSuccessfulLoadAt<AUTO_PAYMENT_REFRESH_MS-5000)return;
    manualReceiptPollBusy=true;
    try{await loadData({force:true})}catch(error){console.warn('ToyyibPay receipt status refresh skipped:',error)}finally{manualReceiptPollBusy=false}
  },AUTO_PAYMENT_REFRESH_MS);
}

let salesReceiptsAutoLoadQueued=false;
async function autoLoadSalesReceiptsWhenActive(){
  const section=el('salesreceipts');
  if(!section?.classList.contains('active'))return;
  if(salesReceiptsAutoLoadQueued)return loadingPromise||Promise.resolve();
  salesReceiptsAutoLoadQueued=true;
  try{
    bind();
    return await loadData();
  }catch(error){
    console.error('Sales & Receipts automatic load failed:',error);
  }finally{
    salesReceiptsAutoLoadQueued=false;
  }
}

function serviceBookingDraftCategory(item={}){
  const name=String(item.name||'').trim().toLowerCase();
  // LCD/screen panels and keyboards are replacement hardware, not labour-only services.
  return /(lcd|screen|skrin|display|panel|keyboard|papan\s*kekunci)/i.test(name)?'physical':'service';
}
function serviceBookingInvoicePrefill(booking={}){
  const bookingId=String(booking.bookingId||booking.id||'').trim();
  const services=Array.isArray(booking.services)?booking.services:[];
  const logistics=Array.isArray(booking.logistics)?booking.logistics:[];
  const items=[...services,...logistics].map(item=>({category:serviceBookingDraftCategory(item),name:String(item.name||'Servis IT').trim(),qty:1,unitPrice:clampMoney(item.minPrice??item.price??0),unitCost:0})).filter(item=>item.name);
  const finalPrice=clampMoney(booking.finalPrice||0);
  if(!items.length)items.push({category:'service',name:`Pemeriksaan / servis ${booking.deviceBrand||''} ${booking.deviceModel||''}`.trim(),qty:1,unitPrice:finalPrice||clampMoney(booking.estimatedMinimum||0),unitCost:0});
  let subtotal=items.reduce((sum,item)=>sum+num(item.qty)*num(item.unitPrice),0),discount=0;
  if(finalPrice>0){
    if(subtotal<=0){items[0].unitPrice=finalPrice;subtotal=finalPrice}
    else if(finalPrice>subtotal)items.push({category:'service',name:'Pelarasan harga akhir / komponen',qty:1,unitPrice:clampMoney(finalPrice-subtotal),unitCost:0});
    else if(finalPrice<subtotal)discount=clampMoney(subtotal-finalPrice);
  }
  const device=[booking.deviceType,booking.deviceBrand,booking.deviceModel].filter(Boolean).join(' ');
  const issueText=(Array.isArray(booking.issues)?booking.issues:[]).join(', ');
  // Use the server-recorded booking timestamp. This is created when the customer
  // presses "Hantar Tempahan melalui WhatsApp", so the draft invoice never falls
  // back to Unix epoch (01/01/1970) when opened from Service Bookings.
  const bookingCreatedMs=num(booking.createdAtMs)||parseMs(booking.createdAt)||num(booking.updatedAtMs)||parseMs(booking.updatedAt)||Date.now();
  const notes=[device?`Peranti: ${device}`:'',booking.deviceSerial?`Serial: ${booking.deviceSerial}`:'',issueText?`Masalah: ${issueText}`:'',booking.problemDetails?`Catatan: ${booking.problemDetails}`:'',booking.extraRequests?`Permintaan tambahan: ${booking.extraRequests}`:'',`Anggaran asal: ${booking.estimateDisplay||money(booking.estimatedMinimum||0)}`,booking.serviceMethod?`Cara serahan: ${booking.serviceMethod}`:''].filter(Boolean).join('\n');
  return {status:'pending',paymentMethod:'Maybank',saleDateMs:bookingCreatedMs,invoiceDateMs:bookingCreatedMs,saleDateTime:localDateTimeInput(bookingCreatedMs),createdAtMs:bookingCreatedMs,customerName:booking.customerName||'',customerPhone:booking.customerPhone||'',customerEmail:booking.customerEmail||'',customerAddress:[booking.floorUnit,booking.fullAddress||booking.customerArea].filter(Boolean).join(', '),items,discount,shippingCharge:0,shippingCost:0,paymentFee:0,commission:0,otherCost:0,notes,sourceBookingId:bookingId,sourceBookingSnapshot:{device,estimateDisplay:booking.estimateDisplay||'',finalPrice,bookingCreatedMs}};
}
if(el('salesreceipts')){
window.azSalesReceiptsOpenFromServiceBooking=function(booking={}){bind();openForm(serviceBookingInvoicePrefill(booking));};
window.azSalesReceiptsOpenServiceInvoice=async function(invoiceDocId=''){
  bind();await loadData();const id=String(invoiceDocId||'').trim();const row=manualRows.find(item=>String(item.docId||item.id)===id);
  if(!row){notify('Rekod invois tidak ditemui. Gunakan carian Invoice No dalam Sales & Receipts.',true);return false;}
  openForm(row);return true;
};

window.azSalesReceiptsLoad=async function(){bind();return loadData()};

/* AZOBSS v1380: canonical ledger bridge for Admin > Analytics.
   Analytics must use the exact same normalized/manual+website rows as Sales & Receipts,
   including admin status overrides, payment fees, commissions and all internal costs. */
function analyticsLedgerSnapshotRows(){
  return auditSalesRows([...manualRows,...websiteRows]).rows.map(row=>({
    ...row,
    items:Array.isArray(row.items)?row.items.map(item=>({...item})):[],
    categories:Array.isArray(row.categories)?[...row.categories]:[]
  }));
}
window.azSalesReceiptsAnalyticsSnapshot=async function(options={}){
  bind();
  const force=options&&options.force===true;
  await loadData({force});
  return {
    ok:true,
    source:'sales-receipts-ledger',
    generatedAt:Date.now(),
    rows:analyticsLedgerSnapshotRows()
  };
};
window.azSalesReceiptsGetLedgerRows=function(){return analyticsLedgerSnapshotRows()};
window.AZOBSSSalesReceipts=Object.freeze({
  version:'1461',
  getRows:()=>analyticsLedgerSnapshotRows(),
  reload:async()=>{await loadData({force:true});return analyticsLedgerSnapshotRows()},
  recalc:()=>recalcForm(),
  openById:async id=>{await loadData();const row=findRow(String(id||''));if(row){openForm(row);return true}return false}
});
bind();

// The admin tab can be opened before this ES module finishes importing Firebase.
// Load immediately when the section is already active, when auth becomes ready,
// and whenever the section later receives the active class.
const queueSalesReceiptsAutoLoad=()=>setTimeout(()=>autoLoadSalesReceiptsWhenActive(),0);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',queueSalesReceiptsAutoLoad,{once:true});
else queueSalesReceiptsAutoLoad();
void openServiceNoteDocument();
// Include paid checkout recipients even when the shipping dialog is closed.
// Cache only the recipient fields briefly in memory for this signed-in admin.
let directoryRecipients=null;
async function checkoutRecipients(){
  const user=auth.currentUser;
  if(!user)return [];
  const current=shippingDirectory();
  if(current.length)return current;
  if(directoryRecipients?.uid===user.uid&&Date.now()<directoryRecipients.until)return directoryRecipients.rows;
  const request={uid:user.uid,until:Date.now()+60000};
  directoryRecipients=request;
  request.rows=(async()=>{
    const token=await user.getIdToken();
    if(auth.currentUser?.uid!==user.uid)return [];
    const res=await fetch(BACKEND+'/api/admin/shipping-labels',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!res.ok)throw Error('Penghantaran tidak tersedia');
    const data=await res.json();
    if(!data.ok||auth.currentUser?.uid!==user.uid)throw Error('Sesi penghantaran tidak tersedia');
    return [...(data.orders||[]),...(data.history||[])].flatMap(({recipient:r})=>r?[{
      name:r.name,phone:r.phone,email:r.email,company:r.company,address:r.address,
      city:r.city,state:r.state,postcode:r.postcode,country:r.country
    }]:[]);
  })().catch(e=>{if(directoryRecipients===request)directoryRecipients=null;throw e;});
  return request.rows;
}
let directoryUser;
onAuthStateChanged(auth,user=>{
  if(directoryUser!==user?.uid){
    directoryPages=null;directoryRecipients=null;
    registeredCustomerLoaded=false;registeredCustomerCache=[];registeredCustomerLoadPromise=null;
    if(directoryUser){manualRows=[];websiteRows=[];}
    directoryUser=user?.uid;
  }
  if(user){startManualReceiptPaymentWatch();queueSalesReceiptsAutoLoad()}
});
if(location.pathname.startsWith('/admin/')){
  import('/assets/js/azobss-admin-directory-v1908.mjs?v=1922').then(({mountDirectory})=>mountDirectory({
    auth,observeCounterAdmin,
    async users(){
      const rows=await loadRegisteredCustomerLookup();
      if(!registeredCustomerLoaded)throw Error('Pengguna belum dimuatkan');
      return rows;
    },
    sales:directorySales,
    shipping:checkoutRecipients
  })).catch(()=>console.warn('Carian kenalan tidak dapat dimuatkan.'));
}
const salesReceiptsSection=el('salesreceipts');
  new MutationObserver(()=>{
    if(salesReceiptsSection.classList.contains('active'))queueSalesReceiptsAutoLoad();
  }).observe(salesReceiptsSection,{attributes:true,attributeFilter:['class']});
}

export function observeCounterAdmin(callback){
  let generation=0;
  const unsubscribe=onAuthStateChanged(auth,async user=>{
    const check=++generation;
    callback({state:user?'checking':'signed-out'});
    if(!user)return;
    try{
      const response=await fetch(BACKEND+'/api/admin/sales-document-sequence',{
        headers:{Authorization:'Bearer '+await user.getIdToken()},cache:'no-store',
        signal:AbortSignal.timeout(45000)
      });
      if(check!==generation)return;
      if(response.status===401||response.status===403)return callback({state:'denied'});
      const data=await response.json();
      if(check===generation)callback(response.ok&&data.ok===true?{state:'ready',user}:{state:'unavailable'});
    }catch{if(check===generation)callback({state:'unavailable'});}
  },()=>callback({state:'unavailable'}));
  return ()=>{generation++;unsubscribe();};
}

export async function saveCounterDocument(user,draft,attempt){
  if(!user||auth.currentUser?.uid!==user.uid)throw new Error('Sesi admin sudah tamat.');
  const kind=draft.kind;
  const isInvoice=kind==='invoice';
  const status=isInvoice?'pending':'quote-draft';
  const paymentMethod=isInvoice?draft.paymentMethod:'Not Applicable';
  const totals=manualCalc(draft.items,draft);
  if(!attempt.number){
    const headers={'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()};
    const reserved=await reserveGlobalDocumentPair(attempt.dateMs,headers);
    attempt.number=isInvoice?reserved.invoiceNo:deriveQuotationNo(reserved.invoiceNo);
  }
  if(auth.currentUser?.uid!==user.uid)throw new Error('Sesi admin sudah tamat.');
  const categories=[...new Set(totals.items.map(item=>item.category))];
  const payload={
    ...totals,source:MANUAL_SOURCE,uid:user.uid,createdByUid:user.uid,createdByEmail:user.email||'',
    documentType:kind,documentNo:attempt.number,quotationNo:isInvoice?'':attempt.number,
    invoiceNo:isInvoice?attempt.number:'',receiptNo:'',status,paymentMethod,paymentRecognized:false,
    quotationDateMs:isInvoice?0:attempt.dateMs,
    invoiceDateMs:isInvoice?attempt.dateMs:0,quotationValidUntil:isInvoice?'':draft.dueDate,
    dueDate:isInvoice?draft.dueDate:'',customerName:draft.customerName,customerPhone:draft.customerPhone,
    customerEmail:draft.customerEmail,customerAddress:draft.customerAddress,customerType:'individual',
    notes:draft.notes,categories,category:categories.length===1?categories[0]:'mixed',
    saleDate:localDateInput(attempt.dateMs),
    saleDateTime:localDateTimeInput(attempt.dateMs),dateTimeVersion:1461,saleDateMs:attempt.dateMs,
    amountDue:isInvoice?totals.gross:0,paidGross:0,recognizedTotalCost:0,recognizedProfit:0,
    createdAt:serverTimestamp(),updatedAt:serverTimestamp(),createdAtMs:attempt.dateMs,updatedAtMs:attempt.dateMs
  };
  const ref=doc(db,'receipts',attempt.id);
  const saved=await runTransaction(db,async transaction=>{
    const current=await transaction.get(ref);
    if(current.exists()){
      const existing=current.data();
      if(existing.createdByUid!==user.uid||existing.documentNo!==attempt.number)throw new Error('Rujukan dokumen tidak sepadan.');
      return existing;
    }
    transaction.set(ref,payload);
    return payload;
  });
  return normalizeManual(attempt.id,saved);
}
export {manualCalc as calculateCounterSale,createDocumentFile,createDocumentTemporary,documentShareText,normalizeWhatsAppPhone,firefoxWhatsAppBridgeReady};

export async function prepareFirefoxPdfAttachment(file,phone,caption,{isCurrent=()=>true,onResult,existingOnly=false}={}){
  if(!await waitForFirefoxBridgeReady(900))return {ok:false,status:'requires-update'};
  const recipient=normalizeWhatsAppPhone(phone);
  if(!recipient)return {ok:false,status:'invalid-phone',message:'Nombor WhatsApp pelanggan tidak sah.'};
  const dataUrl=await blobToDataUrl(file);
  if(!isCurrent())return {ok:false,status:'cancelled'};
  // Keep the caption on hand if WhatsApp cannot accept it in the PDF preview.
  let captionCopied=false;
  try{await copyPlainText(caption);captionCopied=true;}catch{}
  if(!isCurrent())return {ok:false,status:'cancelled'};

  const requestId='azsr-wa-'+crypto.randomUUID();
  const acceptance=waitForFirefoxBridgeAcceptance(requestId);
  const timer=setTimeout(()=>{
    azSrFirefoxAttachmentResults.delete(requestId);
    onResult?.('timeout');
  },150000);
  azSrFirefoxAttachmentResults.set(requestId,{timer,onResult:(status,message)=>onResult?.(status,message,captionCopied)});
  window.postMessage({type:'AZOBSS_FIREFOX_WA_PDF_SHARE_REQUEST',bridgeVersion:AZ_SR_FIREFOX_WA_BRIDGE_VERSION,
    requestId,filename:file.name,dataUrl,caption,phone:recipient,existingOnly},location.origin);
  const response=await acceptance;
  if(!response.ok&&response.status!=='timeout'){
    clearTimeout(timer);
    azSrFirefoxAttachmentResults.delete(requestId);
  }
  return response;
}
