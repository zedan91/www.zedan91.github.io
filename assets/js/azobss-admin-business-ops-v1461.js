/* AZOBSS v1461 — Business Documents & Mini Accounting workspace
   Integrated into Admin > Sales & Receipts.
   Business records reuse the existing Firestore `receipts` collection with a
   dedicated `source`, so current production rules remain compatible.
*/
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';
import { getFirestore, collection, doc, getDocs, addDoc, updateDoc, deleteDoc, query, where, limit, serverTimestamp, runTransaction } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js';

import { purchaseGroupedItems, poTotals, canCreatePO, poShipMode, poBlindShipping } from '/assets/js/azobss-po-v1741.mjs';
const VERSION='1741';
const PO_BUYER={name:'AZOBSS ENTERPRISE',brn:'202603287983 (CT0171167-W)',address:'Tingkat 1, 30-1B, Jalan Pinggiran 2/2, Pinggiran Batu Caves, 68100 Batu Caves, Selangor',phone:'011-3560 0723',email:'zedan9107@gmail.com',pic:'AHMAD ZAIDAN BIN OMAR',position:'Business Owner'};
let poSourceReceiptId='',poSourceReceiptNo='';
const firebaseConfig={apiKey:'AIzaSyDuf03esBSpddXAOwuP-uOmHVRp54pZyr8',authDomain:'azobss.firebaseapp.com',projectId:'azobss',storageBucket:'azobss.firebasestorage.app',messagingSenderId:'159277716405',appId:'1:159277716405:web:17d8924b6b6380e2b77ffc'};
const app=getApps().length?getApps()[0]:initializeApp(firebaseConfig);
const auth=getAuth(app),db=getFirestore(app);
const BUSINESS_SOURCE='admin-business-document-v1461';
const RECEIPTS_COLLECTION='receipts';
const READ_LIMIT=700;
const BACKUP_KEY='azobss-business-ops-backups-v1461';
const BACKUP_KEEP=7;
const HISTORY_KEY='azobss-business-ops-history-v1461';

const TYPE_META={
  'credit-note':{prefix:'AZCN',label:'Credit Note',short:'CN',party:'Customer',tone:'red'},
  'debit-note':{prefix:'AZDN',label:'Debit Note',short:'DN',party:'Customer',tone:'amber'},
  'delivery-order':{prefix:'AZDO',label:'Delivery Order',short:'DO',party:'Customer',tone:'blue'},
  'purchase-order':{prefix:'AZPO',label:'Purchase Order',short:'PO',party:'Supplier',tone:'violet'},
  'supplier-purchase':{prefix:'AZSP',label:'Supplier Purchase',short:'SP',party:'Supplier',tone:'cyan'},
  'expense':{prefix:'AZEX',label:'Expense',short:'EX',party:'Payee / Supplier',tone:'rose'},
  'payment':{prefix:'AZPAY',label:'Payment Record',short:'PAY',party:'Customer',tone:'green'}
};
const EXPENSE_CATEGORIES=['Stock / COGS','Tools / Equipment','Software / Subscription','Internet / Telco','Transport / Delivery','Rent / Utilities','Marketing / Advertising','Bank / Gateway Fee','Professional / Tax','Repair / Maintenance','Other'];
let businessDocs=[],editingId='',activeType='all',activeMonth='all',searchTerm='',modalItems=[];
let purchaseOrderLoadError='';

const el=id=>document.getElementById(id);
const clean=v=>String(v??'').trim();
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const num=v=>{const n=Number(String(v??'').replace(/[^0-9.-]/g,''));return Number.isFinite(n)?n:0};
const clamp=v=>Math.round(Math.max(0,num(v))*100)/100;
const money=v=>'RM'+num(v).toLocaleString('en-MY',{minimumFractionDigits:2,maximumFractionDigits:2});
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kuala_Lumpur'});
const currentYear=()=>Number(today().slice(0,4));
function parseMs(v){if(!v)return 0;if(typeof v==='number')return v;if(typeof v?.toMillis==='function')return v.toMillis();if(typeof v?.seconds==='number')return v.seconds*1000;const n=Date.parse(v);return Number.isFinite(n)?n:0}
function fmtDate(v){const ms=parseMs(v)||num(v);if(!ms)return '-';try{return new Date(ms).toLocaleDateString('en-MY',{timeZone:'Asia/Kuala_Lumpur',day:'2-digit',month:'short',year:'numeric'})}catch(_){return '-'}}
function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1600)}
function notify(message,bad=false){if(typeof window.toast==='function'){try{window.toast(message);return}catch(_){}}let node=el('azBizOpsToast');if(!node){node=document.createElement('div');node.id='azBizOpsToast';node.className='az-biz-toast';document.body.appendChild(node)}node.textContent=message;node.classList.toggle('bad',!!bad);node.classList.add('show');clearTimeout(node._timer);node._timer=setTimeout(()=>node.classList.remove('show'),3200)}
async function waitForUser(){if(auth.currentUser)return auth.currentUser;return await new Promise(resolve=>{let done=false,off=()=>{};off=onAuthStateChanged(auth,u=>{if(done)return;done=true;off();resolve(u)});setTimeout(()=>{if(done)return;done=true;off();resolve(auth.currentUser)},7000)})}
function salesApi(){return window.AZOBSSSalesReceipts||null}
function salesRows(){try{return salesApi()?.getRows?.()||window.azSalesReceiptsGetLedgerRows?.()||[]}catch(_){return []}}
function manualInvoices(){return salesRows().filter(r=>clean(r.invoiceNo)&&r.source==='manual'&&['invoice','receipt'].includes(clean(r.documentType)))}
function invoiceByNo(no){const key=clean(no).toLowerCase();return manualInvoices().find(r=>[r.invoiceNo,r.documentNo,r.receiptNo].some(v=>clean(v).toLowerCase()===key))}
function itemTotal(items=[]){return items.reduce((s,i)=>s+Math.max(.01,num(i.qty)||1)*clamp(i.unitPrice),0)}
function docTotal(row={}){if(['expense','payment'].includes(row.documentType))return clamp(row.amount||row.total);return clamp(row.total??row.amount??itemTotal(row.items||[]))}
function docDateMs(row={}){return parseMs(row.documentDateMs||row.dateMs||row.createdAtMs||row.updatedAtMs||row.createdAt)||0}
function docParty(row={}){return clean(row.partyName||row.customerName||row.supplierName||row.payeeName)||'-'}
function docStatus(row={}){const s=clean(row.status).toLowerCase();if(s)return s;if(['expense','supplier-purchase','payment'].includes(row.documentType))return 'paid';return 'draft'}
function normalizedDoc(id,x={}){const type=TYPE_META[x.documentType]?x.documentType:'expense';const items=Array.isArray(x.items)?x.items.map(i=>({name:clean(i.name||i.description||'Item'),qty:Math.max(.01,num(i.qty)||1),unitPrice:clamp(i.unitPrice||i.price),serialNumber:clean(i.serialNumber),warrantyUntil:clean(i.warrantyUntil).slice(0,10),category:clean(i.category||'other'),sku:clean(i.sku),unit:clean(i.unit)||'pcs',...(type==='purchase-order'?poItemFields(i):{})})):[];return {...x,id,docId:id,documentType:type,items,total:docTotal({...x,documentType:type,items}),status:docStatus(x)}}
function nextDocumentNo(type){const meta=TYPE_META[type]||TYPE_META.expense,year=currentYear();let max=0;for(const row of businessDocs){if(row.documentType!==type)continue;const m=clean(row.businessDocNo||row.documentNo).match(new RegExp(`^${meta.prefix}-${year}-(\\d{1,9})$`,'i'));if(m)max=Math.max(max,Number(m[1])||0)}return `${meta.prefix}-${year}-${String(max+1).padStart(6,'0')}`}

async function loadBusinessDocs({silent=false}={}){
  const user=await waitForUser();
  if(!user){
    purchaseOrderLoadError='Admin login not ready.';
    renderPurchaseOrders();
    if(!silent)notify(purchaseOrderLoadError,true);
    return businessDocs;
  }
  try{
    const snap=await getDocs(query(collection(db,RECEIPTS_COLLECTION),where('source','==',BUSINESS_SOURCE),limit(READ_LIMIT)));
    const rows=[];
    snap.forEach(record=>{
      const data=record.data()||{};
      if(clean(data.source)===BUSINESS_SOURCE)rows.push(normalizedDoc(record.id,data));
    });
    businessDocs=rows.sort((a,b)=>docDateMs(b)-docDateMs(a));
    purchaseOrderLoadError='';
    makeLocalBackup();
    renderAll();
  }catch(error){
    console.error('[AZOBSS Business Ops] load failed',error);
    purchaseOrderLoadError='Purchase orders could not be loaded. Use Refresh POs to try again.';
    renderPurchaseOrders();
    if(!silent)notify('Business documents load failed: '+(error?.message||error),true);
  }
  return businessDocs;
}
function adjustments(invoiceNo){const key=clean(invoiceNo).toLowerCase();let credit=0,debit=0;businessDocs.forEach(row=>{if(clean(row.linkedInvoiceNo).toLowerCase()!==key||['cancelled','void'].includes(row.status))return;if(row.documentType==='credit-note')credit+=docTotal(row);if(row.documentType==='debit-note')debit+=docTotal(row)});return {credit,debit,net:debit-credit}}
function receivedForInvoice(row={}){const gross=clamp(row.gross),stored=clamp(row.paidGross||row.amountReceived||row.depositAmount);return clean(row.status).toLowerCase()==='paid'?gross:Math.min(gross,stored)}
function metrics(){const rows=salesRows(),paid=rows.filter(r=>clean(r.status).toLowerCase()==='paid'),gross=paid.reduce((s,r)=>s+num(r.gross),0),salesProfit=paid.reduce((s,r)=>s+num(r.profit||r.recognizedProfit),0),expenses=businessDocs.filter(r=>r.documentType==='expense'&&!['cancelled','void'].includes(r.status)).reduce((s,r)=>s+docTotal(r),0),supplierPurchases=businessDocs.filter(r=>r.documentType==='supplier-purchase'&&!['cancelled','void'].includes(r.status)).reduce((s,r)=>s+docTotal(r),0);let outstanding=0;rows.forEach(r=>{if(!clean(r.invoiceNo)||['cancelled','failed','refunded'].includes(clean(r.status).toLowerCase()))return;const adj=adjustments(r.invoiceNo),adjusted=Math.max(0,num(r.gross)+adj.net),received=receivedForInvoice(r);outstanding+=Math.max(0,adjusted-received)});return {gross,salesProfit,expenses,supplierPurchases,outstanding,netAfterExpenses:salesProfit-expenses}}
function filteredDocs(){return businessDocs.filter(row=>{const typeOk=activeType==='all'||row.documentType===activeType;let monthOk=true;const ms=docDateMs(row);if(activeMonth!=='all'&&ms)monthOk=new Date(ms).toLocaleDateString('en-CA',{timeZone:'Asia/Kuala_Lumpur'}).slice(0,7)===activeMonth;const hay=[row.businessDocNo,row.documentNo,row.linkedInvoiceNo,row.linkedPoNo,row.partyName,row.reference,row.expenseCategory,row.notes,...(row.items||[]).map(i=>`${i.name} ${i.serialNumber}`)].join(' ').toLowerCase();return typeOk&&monthOk&&(!searchTerm||hay.includes(searchTerm))})}
function renderKpis(){const m=metrics();[['azBizKpiOutstanding',m.outstanding],['azBizKpiSupplierPurchases',m.supplierPurchases],['azBizKpiExpenses',m.expenses],['azBizKpiSalesProfit',m.salesProfit],['azBizKpiNetAfterExpenses',m.netAfterExpenses]].forEach(([id,v])=>{if(el(id))el(id).textContent=money(v)})}
function renderDocumentRows(body,rows,purchasing=false){
  if(!body)return;
  body.innerHTML=rows.map(row=>{const meta=TYPE_META[row.documentType]||TYPE_META.expense,linked=clean(row.sourceReceiptNo||row.linkedInvoiceNo||row.linkedPoNo||row.reference);const descriptions=(row.items||[]).map(item=>item.name);
    const primary=purchasing?(descriptions[0]||'-'):meta.label;
    const extra=purchasing&&descriptions.length>1?' +'+(descriptions.length-1):'';return `<tr><td><span class="az-biz-type ${meta.tone}">${meta.short}</span><b>${esc(row.businessDocNo||row.documentNo||'-')}</b><small>${fmtDate(docDateMs(row))}</small></td><td><b>${esc(primary+extra)}</b><small>${linked?`Linked/Ref: ${esc(linked)}`:'Standalone'}</small></td><td><b>${esc(docParty(row))}</b><small title="${esc(window.AZPhone.title(row.partyPhone||row.customerPhone||row.supplierPhone))}">${esc(window.AZPhone.display(row.partyPhone||row.customerPhone||row.supplierPhone))}</small></td><td><span class="az-biz-status ${esc(row.status)}">${esc(row.status.toUpperCase())}</span></td><td class="az-biz-money">${row.documentType==='delivery-order'?'-':money(docTotal(row))}</td><td><div class="az-biz-row-actions"><button type="button" data-biz-pdf="${esc(row.id)}">PDF</button><button type="button" data-biz-edit="${esc(row.id)}">Edit</button><button type="button" data-biz-delete="${esc(row.id)}" class="danger">Delete</button></div></td></tr>`}).join('')||
    '<tr><td colspan="6"><div class="az-biz-empty">No document matches the current filter.</div></td></tr>';
}
function renderDocs(){
  const rows=filteredDocs();
  renderDocumentRows(el('azBizDocsBody'),rows);
  if(el('azBizDocCount'))el('azBizDocCount').textContent=rows.length+' document(s)';
}
function renderPurchaseOrders(){
  const body=el('salesReceiptPurchaseOrdersBody');
  if(!body)return;
  const search=clean(el('salesReceiptPurchaseOrdersSearch').value).toLowerCase();
  const status=el('salesReceiptPurchaseOrdersStatus').value;
  const rows=businessDocs.filter(row=>{
    if(row.documentType!=='purchase-order'||(status&&row.status!==status))return false;
    const text=[row.businessDocNo,docParty(row),row.reference,row.sourceReceiptNo,...row.items.map(item=>item.name)].join(' ').toLowerCase();
    return text.includes(search);
  });
  renderDocumentRows(body,rows,true);
  el('salesReceiptPurchaseOrdersFeedback').textContent=purchaseOrderLoadError||rows.length+' purchase order(s)';
}
function outstandingRows(){return salesRows().filter(r=>{if(!clean(r.invoiceNo)||['cancelled','failed','refunded'].includes(clean(r.status).toLowerCase()))return false;const adj=adjustments(r.invoiceNo),adjusted=Math.max(0,num(r.gross)+adj.net),received=receivedForInvoice(r);return adjusted-received>.004}).sort((a,b)=>num(b.amountDue)-num(a.amountDue))}
function renderOutstanding(){const body=el('azBizOutstandingBody');if(!body)return;const rows=outstandingRows();body.innerHTML=rows.slice(0,100).map(r=>{const adj=adjustments(r.invoiceNo),adjusted=Math.max(0,num(r.gross)+adj.net),received=receivedForInvoice(r),due=Math.max(0,adjusted-received);return `<tr><td><b>${esc(r.invoiceNo||r.documentNo)}</b><small>${fmtDate(r.invoiceDateMs||r.saleDateMs)}</small></td><td><b>${esc(r.customerName||'Customer')}</b><small title="${esc(window.AZPhone.title(r.customerPhone))}">${esc(window.AZPhone.display(r.customerPhone)||r.customerEmail||'')}</small></td><td class="az-biz-money">${money(adjusted)}</td><td class="az-biz-money received">${money(received)}</td><td class="az-biz-money due">${money(due)}</td><td><button class="btn green az-biz-mini-btn" data-biz-record-payment="${esc(r.invoiceNo)}" type="button">Record Payment</button></td></tr>`}).join('')||'<tr><td colspan="6"><div class="az-biz-empty">No outstanding invoice.</div></td></tr>'}
function warrantyRows(){const out=[];salesRows().forEach(row=>(row.items||[]).forEach(item=>{if(!clean(item.serialNumber)&&!clean(item.warrantyUntil))return;out.push({invoiceNo:row.invoiceNo||row.documentNo||'-',customerName:row.customerName||'Customer',product:item.name||'Item',serialNumber:item.serialNumber||'-',warrantyUntil:item.warrantyUntil||''})}));businessDocs.filter(r=>r.documentType==='delivery-order').forEach(row=>(row.items||[]).forEach(item=>{if(!clean(item.serialNumber)&&!clean(item.warrantyUntil))return;out.push({invoiceNo:row.linkedInvoiceNo||row.businessDocNo,customerName:docParty(row),product:item.name||'Item',serialNumber:item.serialNumber||'-',warrantyUntil:item.warrantyUntil||''})}));return out.sort((a,b)=>clean(a.warrantyUntil).localeCompare(clean(b.warrantyUntil)))}
function renderWarranty(){const body=el('azBizWarrantyBody');if(!body)return;body.innerHTML=warrantyRows().map(r=>{const expiry=r.warrantyUntil?Date.parse(r.warrantyUntil+'T23:59:59+08:00'):0,expired=expiry&&expiry<Date.now();return `<tr><td><b>${esc(r.product)}</b><small>${esc(r.invoiceNo)}</small></td><td><b>${esc(r.serialNumber)}</b></td><td>${esc(r.customerName)}</td><td><span class="az-biz-warranty ${expired?'expired':''}">${r.warrantyUntil?esc(r.warrantyUntil):'Not set'}</span></td></tr>`}).join('')||'<tr><td colspan="4"><div class="az-biz-empty">No serial / warranty data yet.</div></td></tr>'}
function renderMonths(){const select=el('azBizMonth');if(!select)return;const current=select.value||activeMonth,set=new Set();[...businessDocs,...salesRows()].forEach(row=>{const ms=docDateMs(row)||parseMs(row.saleDateMs||row.invoiceDateMs||row.paidAtMs);if(ms)set.add(new Date(ms).toLocaleDateString('en-CA',{timeZone:'Asia/Kuala_Lumpur'}).slice(0,7))});select.innerHTML='<option value="all">All Months</option>'+[...set].sort().reverse().map(v=>`<option value="${v}">${v}</option>`).join('');select.value=[...set].includes(current)?current:'all';activeMonth=select.value}
function renderAll(){renderKpis();renderDocs();renderPurchaseOrders();renderOutstanding();renderWarranty();renderMonths();updateBackupInfo()}

function makeLocalBackup(){try{const snapshot={version:VERSION,createdAt:new Date().toISOString(),sales:salesRows().map(r=>({id:r.id,source:r.source,documentNo:r.documentNo,quotationNo:r.quotationNo,invoiceNo:r.invoiceNo,receiptNo:r.receiptNo,status:r.status,customerName:r.customerName,customerPhone:r.customerPhone,customerEmail:r.customerEmail,customerAddress:r.customerAddress,gross:r.gross,paidGross:r.paidGross,amountDue:r.amountDue,totalCost:r.totalCost,profit:r.profit,paymentMethod:r.paymentMethod,saleDateMs:r.saleDateMs,items:r.items})),businessDocs};const current=JSON.parse(localStorage.getItem(BACKUP_KEY)||'[]'),day=snapshot.createdAt.slice(0,10),next=[snapshot,...current.filter(x=>clean(x.createdAt).slice(0,10)!==day)].slice(0,BACKUP_KEEP);localStorage.setItem(BACKUP_KEY,JSON.stringify(next))}catch(error){console.warn('[AZOBSS Business Ops] local backup skipped',error)}}
function updateBackupInfo(){const node=el('azBizBackupInfo');if(!node)return;try{const arr=JSON.parse(localStorage.getItem(BACKUP_KEY)||'[]');node.textContent=arr.length?`Cloud records + ${arr.length} local daily snapshot(s) • latest ${new Date(arr[0].createdAt).toLocaleString('en-MY')}`:'Cloud records active • local safety snapshot not created yet.'}catch(_){node.textContent='Cloud records active.'}}
function downloadBackup(){const snapshot={version:VERSION,exportedAt:new Date().toISOString(),business:{name:'AZOBSS ENTERPRISE',ssm:'202603287983 (CT0171167-W)'},sales:salesRows(),businessDocs};downloadBlob(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json;charset=utf-8'}),`AZOBSS-Accounting-Backup-${today()}.json`)}
function csvEscape(v){const s=String(v??'').replace(/\r?\n/g,' ').trim();return `"${s.replace(/"/g,'""')}"`}
function accountantRows(){const rows=[];salesRows().forEach(r=>rows.push({date:fmtDate(r.saleDateMs||r.invoiceDateMs||r.paidAtMs),type:(r.documentType||'sale').toUpperCase(),documentNo:r.documentNo||r.invoiceNo||r.receiptNo,party:r.customerName||'',reference:r.paymentReference||'',status:r.status||'',sales:num(r.gross),received:receivedForInvoice(r),cost:num(r.totalCost),expense:0,net:clean(r.status).toLowerCase()==='paid'?num(r.profit):0,notes:r.notes||''}));businessDocs.forEach(r=>{const total=docTotal(r);rows.push({date:fmtDate(docDateMs(r)),type:(TYPE_META[r.documentType]?.label||r.documentType).toUpperCase(),documentNo:r.businessDocNo||r.documentNo,party:docParty(r),reference:r.linkedInvoiceNo||r.linkedPoNo||r.reference||'',status:r.status||'',sales:r.documentType==='debit-note'?total:(r.documentType==='credit-note'?-total:0),received:r.documentType==='payment'?total:0,cost:r.documentType==='supplier-purchase'?total:0,expense:r.documentType==='expense'?total:0,net:r.documentType==='expense'?-total:0,notes:r.notes||''})});return rows}
function exportCsv(){const rows=accountantRows(),headers=['Date','Type','Document No','Customer / Supplier','Reference / Linked Doc','Status','Sales Adjustment (RM)','Received (RM)','Supplier Cost (RM)','Business Expense (RM)','Net Effect (RM)','Notes'],lines=[headers.map(csvEscape).join(',')];rows.forEach(r=>lines.push([r.date,r.type,r.documentNo,r.party,r.reference,r.status,r.sales.toFixed(2),r.received.toFixed(2),r.cost.toFixed(2),r.expense.toFixed(2),r.net.toFixed(2),r.notes].map(csvEscape).join(',')));downloadBlob(new Blob(['\ufeff'+lines.join('\n')],{type:'text/csv;charset=utf-8'}),`AZOBSS-Accountant-Export-${today()}.csv`)}
function exportExcel(){const rows=accountantRows(),headers=['Date','Type','Document No','Customer / Supplier','Reference / Linked Doc','Status','Sales Adjustment (RM)','Received (RM)','Supplier Cost (RM)','Business Expense (RM)','Net Effect (RM)','Notes'],xmlEsc=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),table=[headers,...rows.map(r=>[r.date,r.type,r.documentNo,r.party,r.reference,r.status,r.sales.toFixed(2),r.received.toFixed(2),r.cost.toFixed(2),r.expense.toFixed(2),r.net.toFixed(2),r.notes])],xml=`<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="AZOBSS Accounting"><Table>${table.map(row=>`<Row>${row.map(v=>`<Cell><Data ss:Type="String">${xmlEsc(v)}</Data></Cell>`).join('')}</Row>`).join('')}</Table></Worksheet></Workbook>`;downloadBlob(new Blob([xml],{type:'application/vnd.ms-excel'}),`AZOBSS-Accountant-Export-${today()}.xls`)}
function printReport(){const m=metrics(),rows=accountantRows(),w=window.open('','_blank','noopener,noreferrer,width=1100,height=800');if(!w)return notify('Popup blocked. Allow popups to print report.',true);w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>AZOBSS Accounting Report</title><style>body{font:12px Arial,sans-serif;color:#111827;margin:28px}h1{margin:0 0 4px;font-size:24px}.muted{color:#64748b}.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:20px 0}.k{border:1px solid #cbd5e1;border-radius:8px;padding:12px}.k b{display:block;font-size:18px;margin-top:6px}table{width:100%;border-collapse:collapse;font-size:10px}th,td{border:1px solid #d1d5db;padding:6px;text-align:left}th{background:#f1f5f9}@media print{button{display:none}}</style></head><body><h1>AZOBSS Accounting & Business Documents Report</h1><div class="muted">AZOBSS ENTERPRISE | SSM: 202603287983 (CT0171167-W) | Generated ${esc(new Date().toLocaleString('en-MY'))}</div><div class="kpis"><div class="k">Paid Gross Sales<b>${money(m.gross)}</b></div><div class="k">Sales Net Profit<b>${money(m.salesProfit)}</b></div><div class="k">Business Expenses<b>${money(m.expenses)}</b></div><div class="k">Net After Expenses<b>${money(m.netAfterExpenses)}</b></div><div class="k">Customer Outstanding<b>${money(m.outstanding)}</b></div><div class="k">Supplier Purchases<b>${money(m.supplierPurchases)}</b></div></div><table><thead><tr><th>Date</th><th>Type</th><th>Document</th><th>Party</th><th>Reference</th><th>Status</th><th>Sales</th><th>Received</th><th>Cost</th><th>Expense</th><th>Net</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.date)}</td><td>${esc(r.type)}</td><td>${esc(r.documentNo)}</td><td>${esc(r.party)}</td><td>${esc(r.reference)}</td><td>${esc(r.status)}</td><td>${money(r.sales)}</td><td>${money(r.received)}</td><td>${money(r.cost)}</td><td>${money(r.expense)}</td><td>${money(r.net)}</td></tr>`).join('')}</tbody></table><p class="muted">Supplier Purchases are tracked separately and are not automatically deducted again from Sales Net Profit, preventing double-counting of item costs already entered in invoices.</p><script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script></body></html>`);w.document.close()}

function insertUi(){const section=el('salesreceipts');if(!section||el('azBusinessOpsWorkspace'))return;const hero=section.querySelector('.az-sr-hero'),host=document.createElement('div');host.id='azBusinessOpsWorkspace';host.className='az-biz-workspace';host.innerHTML=`
<div class="card az-biz-launcher"><div class="az-biz-launcher-head"><div><h3>Business Documents & Accounting</h3><p>Quotation → Invoice → Payment → Receipt, plus adjustments, delivery, purchasing, expenses, warranty and tax-ready export.</p></div><span class="az-biz-version">v${VERSION}</span></div><div class="az-biz-actions"><button data-biz-new="credit-note">＋ Credit Note</button><button data-biz-new="debit-note">＋ Debit Note</button><button data-biz-new="delivery-order">＋ Delivery Order</button><button data-biz-new="purchase-order">＋ Purchase Order</button><button data-biz-new="supplier-purchase">＋ Supplier Purchase</button><button data-biz-new="expense">＋ Expense</button><button data-biz-new="payment" class="green">＋ Record Payment</button></div><div class="az-biz-export-actions"><button id="azBizExportCsv">CSV</button><button id="azBizExportExcel">Excel</button><button id="azBizPrintReport">Print / Save PDF</button><button id="azBizDownloadBackup">Backup JSON</button><span id="azBizBackupInfo">Preparing backup…</span></div></div>
<div class="grid az-biz-kpis"><div class="card"><span>Customer Outstanding</span><b id="azBizKpiOutstanding">RM0.00</b><small>After partial payments and CN/DN adjustments.</small></div><div class="card"><span>Supplier Purchases</span><b id="azBizKpiSupplierPurchases">RM0.00</b><small>Actual supplier/stock purchase records.</small></div><div class="card"><span>Business Expenses</span><b id="azBizKpiExpenses">RM0.00</b><small>Operating expenses outside per-sale item cost.</small></div><div class="card"><span>Sales Net Profit</span><b id="azBizKpiSalesProfit">RM0.00</b><small>Existing paid Sales & Receipts profit.</small></div><div class="card highlight"><span>Net After Expenses</span><b id="azBizKpiNetAfterExpenses">RM0.00</b><small>Sales Net Profit minus business expenses.</small></div></div>
<div class="card az-biz-panel"><div class="az-biz-tabs"><button class="active" data-biz-panel="documents">Documents</button><button data-biz-panel="outstanding">Outstanding</button><button data-biz-panel="warranty">Warranty / Serial</button></div><div data-biz-panel-body="documents"><div class="az-biz-filterbar"><input id="azBizSearch" placeholder="Search document / customer / supplier / invoice / serial..."><select id="azBizType"><option value="all">All Types</option>${Object.entries(TYPE_META).map(([k,m])=>`<option value="${k}">${m.label}</option>`).join('')}</select><select id="azBizMonth"><option value="all">All Months</option></select><button id="azBizRefresh">↻ Refresh</button><span id="azBizDocCount"></span></div><div class="az-biz-table-wrap"><table class="az-biz-table"><thead><tr><th>Document / Date</th><th>Type / Link</th><th>Customer / Supplier</th><th>Status</th><th>Amount</th><th>Actions</th></tr></thead><tbody id="azBizDocsBody"></tbody></table></div></div><div data-biz-panel-body="outstanding" hidden><div class="az-biz-table-wrap"><table class="az-biz-table"><thead><tr><th>Invoice</th><th>Customer</th><th>Adjusted Total</th><th>Received</th><th>Outstanding</th><th>Action</th></tr></thead><tbody id="azBizOutstandingBody"></tbody></table></div></div><div data-biz-panel-body="warranty" hidden><div class="az-biz-table-wrap"><table class="az-biz-table"><thead><tr><th>Product / Invoice</th><th>Serial No.</th><th>Customer</th><th>Warranty Until</th></tr></thead><tbody id="azBizWarrantyBody"></tbody></table></div></div></div>
<div id="azBizModal" class="az-biz-modal" hidden><div class="az-biz-dialog" role="dialog" aria-modal="true" aria-labelledby="azBizModalTitle"><div class="az-biz-dialog-head"><div><h3 id="azBizModalTitle">Business Document</h3><p id="azBizModalHint"></p></div><button type="button" id="azBizClose" aria-label="Close business document">×</button></div><div class="az-biz-form"><div class="az-biz-form-grid"><label>Document No<input id="azBizDocNo" readonly></label><label>Date<input id="azBizDate" type="date"></label><label>Status<select id="azBizStatus"><option value="draft">Draft</option><option value="issued">Issued</option><option value="sent">Sent</option><option value="received">Received</option><option value="paid">Paid</option><option value="cancelled">Cancelled</option></select></label><label id="azBizLinkedInvoiceLabel">Linked Invoice<input id="azBizLinkedInvoice" placeholder="AZI-2026..." list="azBizInvoiceList"></label><datalist id="azBizInvoiceList"></datalist><label id="azBizLinkedPoLabel">Linked PO<input id="azBizLinkedPo" placeholder="AZPO-2026-000001"></label><label>Reference<input id="azBizReference" placeholder="Supplier invoice / payment ref / reason"></label><label id="azBizExpenseCategoryLabel">Expense Category<select id="azBizExpenseCategory">${EXPENSE_CATEGORIES.map(x=>`<option>${x}</option>`).join('')}</select></label><label class="az-biz-span-2"><span id="azBizPartyLabel">Customer / Supplier</span><input id="azBizPartyName" placeholder="Name"></label><label>Phone<input id="azBizPartyPhone" placeholder="01XXXXXXXXX"></label><label>Email<input id="azBizPartyEmail" type="email" placeholder="name@example.com"></label><label>SSM / BRN<input id="azBizPartyBrn" placeholder="Optional"></label><label>TIN<input id="azBizPartyTin" placeholder="Optional"></label><label class="az-biz-span-4">Address<textarea id="azBizPartyAddress" rows="2" placeholder="Optional"></textarea></label></div><div id="azBizPOFields" class="az-biz-po-fields" hidden>
<div class="az-biz-po-notice" id="azBizPOSource"></div>
<div class="az-biz-form-grid">
<label class="az-biz-span-2">Buyer / Bill To<input value="AZOBSS ENTERPRISE" readonly></label><label class="az-biz-span-2">Buyer SSM<input value="202603287983 (CT0171167-W)" readonly></label>
<label class="az-biz-span-4">Buyer Address<input value="${esc(PO_BUYER.address)}" readonly></label>
<label>Buyer Phone<input value="${esc(window.AZPhone.display(PO_BUYER.phone))}" readonly></label><label>Buyer Email<input value="${esc(PO_BUYER.email)}" readonly></label><label class="az-biz-span-2">Buyer PIC<input value="${esc(PO_BUYER.pic)}" readonly></label>
<label>Expected Delivery Date<input id="azBizPODeliveryDate" type="date"></label><label>Valid Until (optional)<input id="azBizPOValidUntil" type="date"></label><label class="az-biz-span-2">Supplier PIC<input id="azBizPOSupplierPic" maxlength="120" placeholder="Supplier contact person"></label>
<div class="az-biz-span-4 az-biz-po-shipping-title">Ship To / Deliver To</div>
<label class="az-biz-span-4">Delivery destination<select id="azBizPOShipMode"><option value="azobss">AZOBSS premises</option><option value="external">Customer / other address (direct delivery)</option></select></label>
<label class="az-biz-span-2">Recipient / Company<input id="azBizPOShipName" maxlength="120" placeholder="Delivery recipient"></label>
<label class="az-biz-span-2">Delivery contact number<input id="azBizPOShipPhone" maxlength="40" placeholder="Optional"></label>
<label class="az-biz-span-4">Delivery address<textarea id="azBizPOShipTo" rows="2" maxlength="350"></textarea></label>
<div class="az-biz-span-4 az-biz-po-blind"><label class="az-biz-po-blind-toggle"><input id="azBizPOBlindShipping" type="checkbox"> Blind Shipping / Neutral Packaging</label><div id="azBizPOBlindHint" role="status"></div><div id="azBizPOBlindInstructions" hidden>Do not include dealer invoices, receipts, price tags or dealer promotional materials in the parcel. Send dealer invoice separately to AZOBSS. Use a plain packing slip or an AZOBSS delivery order if authorized; retain legally required shipping documents and warranty information.</div></div>
<label class="az-biz-span-2">Shipping Method<input id="azBizPOShippingMethod" maxlength="100" placeholder="Courier / pickup / dealer delivery"></label><label class="az-biz-span-2">Payment Terms<input id="azBizPOPaymentTerms" maxlength="160" placeholder="e.g. Bank transfer before delivery"></label>
<label class="az-biz-span-2">Authorized By<input id="azBizPOAuthorized" maxlength="120"></label>
<label class="az-biz-span-4">Delivery / Cancellation / Return Terms<textarea id="azBizPOTerms" rows="2" maxlength="600" placeholder="Enter supplier-agreed terms"></textarea></label>
</div></div><div id="azBizInvoiceLinkTools" class="az-biz-link-tools"><button id="azBizLoadInvoice">Load linked Invoice</button><span>Copies customer and item/serial data from Sales & Receipts.</span></div><div id="azBizItemsCard" class="az-biz-items-card"><div class="az-biz-items-head"><h4>Items</h4><button id="azBizAddItem">＋ Add Item</button></div><div id="azBizItems"></div></div><div id="azBizPOAmounts" class="az-biz-form-grid az-biz-po-fields" hidden><label>Discount (RM)<input id="azBizPODiscount" type="number" min="0" step="0.01" value="0"></label><label>Shipping / Handling (RM)<input id="azBizPOShipping" type="number" min="0" step="0.01" value="0"></label><label>SST (%)<input id="azBizPOTax" type="number" min="0" max="100" step="0.01" value="0"></label><div id="azBizPOBreakdown" class="az-biz-po-breakdown"></div></div><div id="azBizAmountCard" class="az-biz-amount-card"><label id="azBizAmountLabel">Amount (RM)<input id="azBizAmount" type="number" min="0" step="0.01" value="0"></label><div><span>Total</span><b id="azBizTotal">RM0.00</b></div></div><label class="az-biz-notes">Notes<textarea id="azBizNotes" rows="3" placeholder="Optional notes / reason / warranty / delivery details"></textarea></label><div class="az-biz-form-actions"><button id="azBizCancel">Cancel</button><button id="azBizSave" class="green">Save</button></div></div></div></div>`;
const legacy=document.createElement('details');
legacy.id='salesReceiptBusinessDocuments';
const summary=document.createElement('summary');
summary.className='btn gray';
summary.textContent='Business Documents & Accounting';
legacy.append(summary);
for(const part of [...host.children]){
  if(part.id!=='azBizModal')legacy.append(part);
}
host.prepend(legacy);
const ledger=el('salesReceiptLedgerPanel');
if(ledger)ledger.after(host);
else if(hero?.nextSibling)hero.parentNode.insertBefore(host,hero.nextSibling);
else section.appendChild(host);
bindUi();
}
function addModalItem(item={}){modalItems.push({name:clean(item.name||item.description),qty:Math.max(.01,num(item.qty)||1),unitPrice:clamp(item.unitPrice||item.price),serialNumber:clean(item.serialNumber),warrantyUntil:clean(item.warrantyUntil).slice(0,10),category:clean(item.category||'other'),sku:clean(item.sku),unit:clean(item.unit)||'pcs'});renderModalItems()}

function poItemFields(i={}){
 const fulfilment=['assembled','components'].includes(i.fulfilment)?i.fulfilment:'individual';
 return {fulfilment,components:Array.isArray(i.components)?i.components.map(c=>({name:clean(c.name),qty:Math.max(0,num(c.qty)),unitPrice:clamp(c.unitPrice),sku:clean(c.sku),unit:clean(c.unit)||'pcs'})):[],showComponentCosts:i.showComponentCosts===true};
}
function componentEditorText(item){
 return (item.components||[]).map(c=>[c.name,c.qty,c.unit||'pcs',c.sku||'',c.unitPrice||0].map(v=>String(v).replace(/\|/g,'/').replace(/[\r\n]/g,' ')).join(' | ')).join('\n');
}
function parseComponentEditor(value){
 return String(value||'').split(/\r?\n/).filter(l=>l.trim()).map(line=>{
   const [name,qty,unit,sku,price]=line.split('|').map(clean);
   return {name:name||'',qty:qty===undefined?1:Number(qty),unit:unit||'pcs',sku:sku||'',unitPrice:price===undefined||price===''?0:Number(price)};
 });
}
function renderModalItems(){
 const box=el('azBizItems');if(!box)return;
 const po=el('azBizModal')?.dataset.type==='purchase-order';
 box.innerHTML=modalItems.map((item,index)=>{
   const fields=poItemFields(item),group=fields.fulfilment!=='individual';
   return `<div class="az-biz-item-row${po?' az-biz-po-item':''}" data-biz-item="${index}"><label class="name">Description<input data-biz-item-name value="${esc(item.name)}" placeholder="Item / service"></label><label>Qty<input data-biz-item-qty type="number" min="0.01" step="0.01" value="${item.qty}"></label><label>${po?'Unit Cost (RM)':'Unit Price'}<input data-biz-item-price type="number" min="0" step="0.01" value="${item.unitPrice}"></label>${po?`<label>SKU<input data-biz-item-sku value="${esc(item.sku||'')}" placeholder="Optional"></label><label>Unit<input data-biz-item-unit value="${esc(group?'set':item.unit||'pcs')}" placeholder="pcs"></label><span class="az-biz-po-line">Line total <b>${money(num(item.qty)*num(item.unitPrice))}</b></span>`:`<label>Serial No.<input data-biz-item-serial value="${esc(item.serialNumber)}" placeholder="Optional"></label><label>Warranty Until<input data-biz-item-warranty type="date" value="${esc(item.warrantyUntil)}"></label>`}<button type="button" data-biz-item-remove="${index}">×</button>${po?`<div class="az-biz-po-package"><label>Fulfilment type<select data-biz-item-fulfilment><option value="individual"${fields.fulfilment==='individual'?' selected':''}>Individual product</option><option value="assembled"${fields.fulfilment==='assembled'?' selected':''}>Fully assembled & tested PC</option><option value="components"${fields.fulfilment==='components'?' selected':''}>Components only (per PC set)</option></select></label><div data-biz-package-fields${group?'':' hidden'}><p>Components per set: description | quantity | unit | SKU | dealer unit cost (RM). One component per line. Enter the agreed complete set cost above, including any assembly charge. Component costs are optional and not added twice.</p><textarea data-biz-item-components rows="5" placeholder="CPU: Intel Core i3-14100 | 1 | pcs | SKU | 0">${esc(componentEditorText(item))}</textarea><label class="az-biz-po-show-cost"><input type="checkbox" data-biz-item-show-cost${fields.showComponentCosts?' checked':''}> Show component unit costs in supplier PDF (reference only)</label><button type="button" data-biz-sum-cost>Use component subtotal as set cost</button></div></div>`:''}</div>`;
 }).join('');
 box.querySelectorAll('input,textarea,select').forEach(input=>input.addEventListener('input',syncModalItems));
 box.querySelectorAll('[data-biz-item-fulfilment]').forEach(input=>input.addEventListener('change',()=>{
   const row=input.closest('[data-biz-item]'),group=input.value!=='individual';
   row.querySelector('[data-biz-package-fields]').hidden=!group;
   row.querySelector('[data-biz-item-unit]').value=group?'set':'pcs';
   syncModalItems();
 }));
 box.querySelectorAll('[data-biz-sum-cost]').forEach(button=>button.addEventListener('click',()=>{
   const row=button.closest('[data-biz-item]'),components=parseComponentEditor(row.querySelector('[data-biz-item-components]').value);
   if(!components.length||components.some(c=>!c.name||!Number.isFinite(c.qty)||c.qty<=0||!Number.isFinite(c.unitPrice)||c.unitPrice<=0))return notify('Confirm every component quantity and dealer cost first.',true);
   row.querySelector('[data-biz-item-price]').value=clamp(components.reduce((sum,c)=>sum+c.qty*c.unitPrice,0));syncModalItems();
 }));
 syncModalTotal();
}
function syncModalItems(){
 const po=el('azBizModal')?.dataset.type==='purchase-order';
 modalItems=[...document.querySelectorAll('#azBizItems [data-biz-item]')].map(row=>{
   const val=key=>row.querySelector('[data-biz-item-'+key+']')?.value;
   const item={name:clean(val('name')),qty:Math.max(.01,num(val('qty'))||1),unitPrice:clamp(val('price')),serialNumber:clean(val('serial')),warrantyUntil:clean(val('warranty')).slice(0,10),category:'other',sku:clean(val('sku')),unit:clean(val('unit'))||'pcs'};
   if(po){item.fulfilment=val('fulfilment')||'individual';item.components=parseComponentEditor(val('components'));item.showComponentCosts=!!row.querySelector('[data-biz-item-show-cost]')?.checked;if(item.fulfilment!=='individual')item.unit='set';}
   return item;
 });
 document.querySelectorAll('#azBizItems [data-biz-item]').forEach((row,i)=>{const node=row.querySelector('.az-biz-po-line b');if(node)node.textContent=money(modalItems[i].qty*modalItems[i].unitPrice)});
 syncModalTotal();
}
function syncPOShipping({switchMode=false}={}){
 const mode=el('azBizPOShipMode'),address=el('azBizPOShipTo'),name=el('azBizPOShipName'),phone=el('azBizPOShipPhone'),blind=el('azBizPOBlindShipping');
 if(!mode||!address||!name||!phone||!blind)return;
 if(switchMode){
   if(mode.value==='azobss'){address.value=PO_BUYER.address;name.value=PO_BUYER.name;window.AZPhone.set(phone,PO_BUYER.phone);blind.checked=false;}
   else {address.value='';name.value='';window.AZPhone.set(phone,'');}
 }
 const external=poShipMode(address.value,PO_BUYER.address,mode.value)==='external';
 mode.value=external?'external':'azobss';
 address.readOnly=!external;name.readOnly=!external;phone.readOnly=!external;
 blind.checked=poBlindShipping(address.value,PO_BUYER.address,mode.value,blind.checked);
 blind.disabled=external;
 el('azBizPOBlindHint').textContent=external?'Automatically enabled for delivery outside AZOBSS. Enter only recipient details necessary for delivery.':'Optional for delivery to AZOBSS premises.';
 el('azBizPOBlindInstructions').hidden=!blind.checked;
}
function readPOExtras(){return {discount:num(el('azBizPODiscount')?.value),shipping:num(el('azBizPOShipping')?.value),taxRate:num(el('azBizPOTax')?.value)}}
function syncModalTotal(){const type=clean(el('azBizModal')?.dataset.type),totals=type==='purchase-order'?poTotals(modalItems,readPOExtras()):null,total=totals?totals.total:['expense','payment'].includes(type)?clamp(el('azBizAmount')?.value):itemTotal(modalItems);if(totals&&el('azBizPOBreakdown'))el('azBizPOBreakdown').textContent=`Subtotal ${money(totals.subtotal)} · SST ${money(totals.tax)}`;if(el('azBizTotal'))el('azBizTotal').textContent=type==='delivery-order'?'No charge':money(total)}
function configureModal(type){const meta=TYPE_META[type]||TYPE_META.expense;el('azBizModal').dataset.type=type;el('azBizPOFields').hidden=type!=='purchase-order';el('azBizPOAmounts').hidden=type!=='purchase-order';el('azBizModalTitle').textContent=(editingId?'Edit ':'Create ')+meta.label;el('azBizModalHint').textContent=type==='credit-note'?'Reduce an issued invoice value / record refund adjustment.':type==='debit-note'?'Add an extra charge after an invoice.':type==='delivery-order'?'Record physical goods delivered, serial numbers and warranty.':type==='purchase-order'?'AZOBSS order to a supplier / dealer.':type==='supplier-purchase'?'Record actual supplier invoice / stock purchase cost.':type==='expense'?'Record operating expense not already included as invoice item cost.':'Record partial/full customer payment against an invoice.';el('azBizPartyLabel').textContent=meta.party;const needsInvoice=['credit-note','debit-note','delivery-order','payment'].includes(type),needsPo=type==='supplier-purchase',amountOnly=['expense','payment'].includes(type);el('azBizLinkedInvoiceLabel').hidden=!needsInvoice;el('azBizInvoiceLinkTools').hidden=!needsInvoice;el('azBizLinkedPoLabel').hidden=!needsPo;el('azBizExpenseCategoryLabel').hidden=type!=='expense';el('azBizItemsCard').hidden=amountOnly;el('azBizAmountLabel').hidden=!amountOnly;el('azBizAmountCard').classList.toggle('amount-only',amountOnly);el('azBizStatus').value=['expense','supplier-purchase','payment'].includes(type)?'paid':'draft'}
function fillInvoiceList(){const list=el('azBizInvoiceList');if(!list)return;list.innerHTML=manualInvoices().map(r=>`<option value="${esc(r.invoiceNo||r.documentNo)}">${esc(r.customerName||'Customer')} • ${money(r.gross)}</option>`).join('')}
function openModal(type,row=null,prefill={}){if(!TYPE_META[type])return;editingId=row?.id||'';poSourceReceiptId=type==='purchase-order'?clean(row?.sourceReceiptId||prefill.sourceReceiptId):'';poSourceReceiptNo=type==='purchase-order'?clean(row?.sourceReceiptNo||prefill.sourceReceiptNo):'';fillInvoiceList();configureModal(type);el('azBizDocNo').value=row?.businessDocNo||row?.documentNo||nextDocumentNo(type);el('azBizDate').value=row?.documentDate||today();el('azBizStatus').querySelector('option[value="paid"]').disabled=type==='purchase-order'&&row?.status!=='paid';
el('azBizStatus').value=row?.status||(['expense','supplier-purchase','payment'].includes(type)?'paid':'draft');el('azBizLinkedInvoice').value=row?.linkedInvoiceNo||prefill.linkedInvoiceNo||'';el('azBizLinkedPo').value=row?.linkedPoNo||'';el('azBizReference').value=row?.reference||row?.supplierInvoiceNo||'';el('azBizExpenseCategory').value=row?.expenseCategory||'Other';el('azBizPartyName').value=row?.partyName||row?.customerName||row?.supplierName||'';window.AZPhone.set(el('azBizPartyPhone'),row?.partyPhone);el('azBizPartyEmail').value=row?.partyEmail||'';el('azBizPartyBrn').value=row?.partyBrn||'';el('azBizPartyTin').value=row?.partyTin||'';el('azBizPartyAddress').value=row?.partyAddress||'';el('azBizAmount').value=clamp(row?.amount||row?.total||prefill.amount||0);el('azBizNotes').value=row?.notes||'';
if(type==='purchase-order'){
 const fields={azBizPODeliveryDate:row?.deliveryDate||'',azBizPOValidUntil:row?.validUntil||'',azBizPOSupplierPic:row?.supplierPic||'',azBizPOShipTo:row?.shipTo||PO_BUYER.address,azBizPOShippingMethod:row?.shippingMethod||'',azBizPOPaymentTerms:row?.paymentTerms||'',azBizPOAuthorized:row?.authorizedBy||PO_BUYER.pic,azBizPOTerms:row?.deliveryTerms||'',azBizPODiscount:row?.poDiscount||0,azBizPOShipping:row?.poShipping||0,azBizPOTax:row?.poTaxRate||0};
 Object.entries(fields).forEach(([id,value])=>{el(id).value=value;});
 const mode=poShipMode(row?.shipTo,PO_BUYER.address,row?.shipToMode);
 el('azBizPOShipMode').value=mode;
 el('azBizPOShipTo').value=mode==='external'?(row?.shipTo||''):PO_BUYER.address;
 el('azBizPOShipName').value=mode==='external'?(row?.shipToName||''):PO_BUYER.name;
 window.AZPhone.set(el('azBizPOShipPhone'),mode==='external'?row?.shipToPhone:PO_BUYER.phone);
 el('azBizPOBlindShipping').checked=row?.blindShipping===true;
 syncPOShipping();
 el('azBizPOSource').textContent=(poSourceReceiptNo?'Internal source: '+poSourceReceiptNo+' · saved receipt remains unchanged. ':'')+'Supplier-facing PDF excludes customer billing details and selling price. For direct delivery, enter only necessary recipient details. Review all items, dealer prices and fulfilment mode. New Custom PC packages default to fully assembled and tested; change to components only when AZOBSS will assemble. '+(prefill.warnings||[]).join(' ');
}
modalItems=(Array.isArray(prefill.items)&&prefill.items.length?prefill.items:Array.isArray(row?.items)&&row.items.length?row.items:(['expense','payment'].includes(type)?[]:[{name:'',qty:1,unitPrice:0,serialNumber:'',warrantyUntil:''}])).map(i=>({...i}));renderModalItems();if(prefill.linkedInvoiceNo)loadLinkedInvoice(false);el('azBizModal').hidden=false;document.body.classList.add('az-biz-modal-open');setTimeout(()=>el(needsPartyFocus(type))?.focus(),40)}
function needsPartyFocus(type){return ['credit-note','debit-note','delivery-order','payment'].includes(type)?'azBizLinkedInvoice':'azBizPartyName'}
function closeModal(){editingId='';modalItems=[];poSourceReceiptId='';poSourceReceiptNo='';if(el('azBizModal'))el('azBizModal').hidden=true;document.body.classList.remove('az-biz-modal-open')}
function loadLinkedInvoice(showNotice=true){const row=invoiceByNo(el('azBizLinkedInvoice')?.value);if(!row){if(showNotice)notify('Linked invoice not found in loaded Sales & Receipts.',true);return false}el('azBizPartyName').value=row.customerName||'';window.AZPhone.set(el('azBizPartyPhone'),row.customerPhone);el('azBizPartyEmail').value=row.customerEmail||'';el('azBizPartyAddress').value=row.customerAddress||'';el('azBizPartyBrn').value=row.customerBrn||row.customerIdNo||'';el('azBizPartyTin').value=row.customerTin||'';const type=clean(el('azBizModal')?.dataset.type);if(type!=='payment'){modalItems=(row.items||[]).map(i=>({name:i.name||'Item',qty:num(i.qty)||1,unitPrice:num(i.unitPrice)||0,serialNumber:i.serialNumber||'',warrantyUntil:i.warrantyUntil||'',category:i.category||'other'}));if(!modalItems.length)modalItems=[{name:'',qty:1,unitPrice:0,serialNumber:'',warrantyUntil:''}];renderModalItems()}else{const due=Math.max(0,num(row.gross)+adjustments(row.invoiceNo).net-receivedForInvoice(row));el('azBizAmount').value=clamp(due);syncModalTotal()}if(showNotice)notify(`Loaded ${row.invoiceNo||row.documentNo}.`);return true}
async function snapshotHistory(row,action='update'){try{const item={at:new Date().toISOString(),action,parentDocId:row.id||row.docId||'',businessDocNo:row.businessDocNo||row.documentNo||'',documentType:row.documentType||'',snapshot:JSON.parse(JSON.stringify(row))};const current=JSON.parse(localStorage.getItem(HISTORY_KEY)||'[]');localStorage.setItem(HISTORY_KEY,JSON.stringify([item,...current].slice(0,200)))}catch(error){console.warn('[AZOBSS Business Ops] local history snapshot skipped',error)}}
async function applyPaymentDelta(invoiceNo,delta,reference=''){if(Math.abs(delta)<.005)return;const invoice=invoiceByNo(invoiceNo);if(!invoice||invoice.source!=='manual'||!invoice.docId)throw new Error('Linked manual invoice not found.');const gross=clamp(num(invoice.gross)+adjustments(invoice.invoiceNo).net),current=receivedForInvoice(invoice),next=Math.max(0,Math.min(gross,clamp(current+delta))),fully=next+0.005>=gross,patch={paidGross:next,partialPaymentAmount:next,amountDue:Math.max(0,gross-next),status:fully?'paid':'pending',paymentRecognized:fully,paymentReference:reference||invoice.paymentReference||'',lastPaymentAtMs:Date.now(),updatedAt:serverTimestamp(),updatedAtMs:Date.now()};if(fully){patch.receiptNo=invoice.receiptNo||String(invoice.invoiceNo||'').replace(/^AZI-/i,'AZR-');patch.documentNo=patch.receiptNo;patch.paidAt=serverTimestamp();patch.paidAtMs=Date.now();patch.recognizedTotalCost=num(invoice.totalCost);patch.recognizedProfit=num(invoice.profit)}else{patch.documentNo=invoice.invoiceNo||invoice.documentNo;patch.receiptNo='';patch.recognizedTotalCost=0;patch.recognizedProfit=0}await updateDoc(doc(db,RECEIPTS_COLLECTION,invoice.docId),patch)}
async function createPurchaseOrder(record){
  const parsed=/^AZPO-(\d{4})-(\d+)$/.exec(record.businessDocNo);
  if(!parsed)throw new Error('Purchase order number is invalid.');
  const [,year,number]=parsed;
  return runTransaction(db,async transaction=>{
    for(let offset=0;offset<30;offset++){
      const candidate='AZPO-'+year+'-'+String(Number(number)+offset).padStart(6,'0');
      const reference=doc(db,RECEIPTS_COLLECTION,candidate.toLowerCase());
      if((await transaction.get(reference)).exists())continue;
      transaction.set(reference,{...record,businessDocNo:candidate,documentNo:candidate});
      return reference.id;
    }
    throw new Error('Refresh the purchase order list and try saving again.');
  });
}
async function saveModal(){
  const save=el('azBizSave');
  if(save.disabled)return;
  save.disabled=true;
  try{await saveBusinessDocument(save);}
  finally{save.disabled=false;save.textContent='Save';}
}
async function saveBusinessDocument(btn){
  const user=await waitForUser();if(!user)return notify('Admin login not ready.',true);syncModalItems();const type=clean(el('azBizModal')?.dataset.type),meta=TYPE_META[type];if(!meta)return;const party=clean(el('azBizPartyName')?.value);if(!party)return notify(`${meta.party} name is required.`,true);const amountOnly=['expense','payment'].includes(type);if(!amountOnly&&(modalItems.length===0||modalItems.some(i=>!i.name)))return notify('Enter a description for every item.',true);
  if(type==='purchase-order'){
    const invalidExtra=['azBizPODiscount','azBizPOShipping','azBizPOTax','azBizPODeliveryDate','azBizPOValidUntil'].map(el).find(input=>input&&!input.checkValidity());
    if(invalidExtra){invalidExtra.focus();return notify('Check PO dates, discount, shipping and SST.',true);}
    if(num(el('azBizPODiscount').value)>itemTotal(modalItems))return notify('Discount cannot exceed subtotal.',true);
    syncPOShipping();
    const status=clean(el('azBizStatus').value);
     for(const item of modalItems){
       if(item.fulfilment==='individual'){item.components=[];item.showComponentCosts=false;continue;}
       if(item.components.some(c=>!c.name||!Number.isFinite(c.qty)||c.qty<=0||!Number.isFinite(c.unitPrice)||c.unitPrice<0))return notify('Check component descriptions, quantities and costs (use one line per component).',true);
       if(!Number.isInteger(item.qty))return notify('PC set quantity must be a whole number.',true);
       if(status!=='draft'&&!item.components.length)return notify('Add the PC component list before issuing.',true);
     }
    if(status!=='draft'&&el('azBizPOShipMode').value==='external'&&!clean(el('azBizPOShipName').value))return notify('Enter the delivery recipient name before issuing.',true);
    if(status!=='draft'&&modalItems.some(i=>i.unitPrice<=0))return notify('Confirm all supplier prices before issuing this PO.',true);
    if(status!=='draft'&&(!clean(el('azBizPOShipTo').value)||!clean(el('azBizPOAuthorized').value)||!clean(el('azBizPOPaymentTerms').value)))return notify('Enter ship-to address, payment terms and authorized person before issuing.',true);
    const poDate=clean(el('azBizDate').value);
    if([el('azBizPODeliveryDate').value,el('azBizPOValidUntil').value].some(d=>d&&d<poDate))return notify('Delivery and validity dates cannot precede the PO date.',true);
    const numericInputs=document.querySelectorAll('#azBizItems [data-biz-item-qty],#azBizItems [data-biz-item-price]');
    const invalid=[...numericInputs].find(input=>!input.value||!input.checkValidity());
    if(invalid){invalid.focus();return notify('Enter a valid quantity and unit price for every item.',true);}
  }
  const po=type==='purchase-order'?poTotals(modalItems,readPOExtras()):null;
  const total=po?po.total:amountOnly?clamp(el('azBizAmount')?.value):clamp(itemTotal(modalItems));if(total<=0&&!['delivery-order'].includes(type)&&!(po&&el('azBizStatus').value==='draft'))return notify('Amount / total must be more than RM0.00.',true);const linkedInvoiceNo=clean(el('azBizLinkedInvoice')?.value);if(['credit-note','debit-note','delivery-order','payment'].includes(type)&&!linkedInvoiceNo)return notify('Linked Invoice is required.',true);const old=editingId?businessDocs.find(r=>r.id===editingId):null,now=Date.now(),docNo=clean(el('azBizDocNo')?.value)||nextDocumentNo(type),payload={uid:user.uid,source:BUSINESS_SOURCE,documentType:type,businessDocNo:docNo,documentNo:docNo,documentDate:clean(el('azBizDate')?.value)||today(),documentDateMs:Date.parse((clean(el('azBizDate')?.value)||today())+'T12:00:00+08:00')||now,status:clean(el('azBizStatus')?.value)||'draft',linkedInvoiceNo,linkedPoNo:clean(el('azBizLinkedPo')?.value),reference:clean(el('azBizReference')?.value),expenseCategory:type==='expense'?clean(el('azBizExpenseCategory')?.value):'',partyName:party,partyPhone:clean(window.AZPhone.read(el('azBizPartyPhone'))),partyEmail:clean(el('azBizPartyEmail')?.value),partyAddress:clean(el('azBizPartyAddress')?.value),partyBrn:clean(el('azBizPartyBrn')?.value),partyTin:clean(el('azBizPartyTin')?.value),customerName:['credit-note','debit-note','delivery-order','payment'].includes(type)?party:'',supplierName:['purchase-order','supplier-purchase'].includes(type)?party:'',payeeName:type==='expense'?party:'',items:modalItems,total,amount:total,notes:clean(el('azBizNotes')?.value),updatedAt:serverTimestamp(),updatedAtMs:now,updatedByUid:user.uid,updatedByEmail:user.email||''};if(po)Object.assign(payload,{buyer:{...PO_BUYER},sourceReceiptId:poSourceReceiptId,sourceReceiptNo:poSourceReceiptNo,linkedInvoiceNo:'',deliveryDate:clean(el('azBizPODeliveryDate').value),validUntil:clean(el('azBizPOValidUntil').value),supplierPic:clean(el('azBizPOSupplierPic').value),shipTo:clean(el('azBizPOShipTo').value),shipToMode:el('azBizPOShipMode').value,shipToName:clean(el('azBizPOShipName').value),shipToPhone:clean(window.AZPhone.read(el('azBizPOShipPhone'))),blindShipping:poBlindShipping(el('azBizPOShipTo').value,PO_BUYER.address,el('azBizPOShipMode').value,el('azBizPOBlindShipping').checked),shippingMethod:clean(el('azBizPOShippingMethod').value),paymentTerms:clean(el('azBizPOPaymentTerms').value),authorizedBy:clean(el('azBizPOAuthorized').value),deliveryTerms:clean(el('azBizPOTerms').value),poSubtotal:po.subtotal,poDiscount:po.discount,poShipping:po.shipping,poTaxRate:po.taxRate,poTax:po.tax});
  btn.textContent='Saving…';try{if(old)await snapshotHistory(old,'before-update');if(editingId)await updateDoc(doc(db,RECEIPTS_COLLECTION,editingId),payload);else{
      const record={...payload,createdAt:serverTimestamp(),createdAtMs:now,createdByUid:user.uid,createdByEmail:user.email||''};
      if(type==='purchase-order')editingId=await createPurchaseOrder(record);
      else editingId=(await addDoc(collection(db,RECEIPTS_COLLECTION),record)).id;
    }if(old?.documentType==='payment'){if(clean(old.linkedInvoiceNo)!==linkedInvoiceNo){await applyPaymentDelta(old.linkedInvoiceNo,-docTotal(old),old.reference);await applyPaymentDelta(linkedInvoiceNo,total,payload.reference)}else await applyPaymentDelta(linkedInvoiceNo,total-docTotal(old),payload.reference)}else if(type==='payment')await applyPaymentDelta(linkedInvoiceNo,total,payload.reference);closeModal();if(type!=='purchase-order')await salesApi()?.reload?.();await loadBusinessDocs({silent:true});notify(`${meta.label} saved.`)}catch(error){console.error(error);notify('Save failed: '+(error?.message||error),true)}}
async function deleteBusinessDoc(id){const row=businessDocs.find(r=>r.id===id);if(!row)return;const label=TYPE_META[row.documentType]?.label||'document';if(!confirm(`Delete ${label} ${row.businessDocNo||row.documentNo}?\n\nA history snapshot is saved first.`))return;try{await snapshotHistory(row,'before-delete');if(row.documentType==='payment')await applyPaymentDelta(row.linkedInvoiceNo,-docTotal(row),`Reversed ${row.businessDocNo}`);await deleteDoc(doc(db,RECEIPTS_COLLECTION,id));await salesApi()?.reload?.();await loadBusinessDocs({silent:true});notify(`${label} deleted.`)}catch(error){notify('Delete failed: '+(error?.message||error),true)}}
function pdfRow(row){
  if(row.documentType==='purchase-order')return {documentType:'purchase-order',businessDocNo:row.businessDocNo||row.documentNo,documentNo:row.businessDocNo||row.documentNo,documentDateMs:row.documentDateMs,status:row.status,buyer:row.buyer||PO_BUYER,supplierName:docParty(row),partyName:docParty(row),partyPhone:row.partyPhone||'',partyEmail:row.partyEmail||'',partyAddress:row.partyAddress||'',partyBrn:row.partyBrn||'',supplierPic:row.supplierPic||'',shipTo:poShipMode(row.shipTo,PO_BUYER.address,row.shipToMode)==='external'?(row.shipTo||''):PO_BUYER.address,shipToMode:poShipMode(row.shipTo,PO_BUYER.address,row.shipToMode),shipToName:row.shipToName||(poShipMode(row.shipTo,PO_BUYER.address,row.shipToMode)==='azobss'?PO_BUYER.name:''),shipToPhone:row.shipToPhone||(poShipMode(row.shipTo,PO_BUYER.address,row.shipToMode)==='azobss'?PO_BUYER.phone:''),blindShipping:poBlindShipping(row.shipTo,PO_BUYER.address,row.shipToMode,row.blindShipping),deliveryDate:row.deliveryDate||'',validUntil:row.validUntil||'',shippingMethod:row.shippingMethod||'',paymentTerms:row.paymentTerms||'',authorizedBy:row.authorizedBy||PO_BUYER.pic,deliveryTerms:row.deliveryTerms||'',notes:row.notes||'',reference:row.reference||'',items:row.items.map(i=>({name:i.name,qty:i.qty,unitPrice:i.unitPrice,sku:i.sku||'',unit:i.unit||'pcs',...poItemFields(i)})),subtotal:row.poSubtotal??itemTotal(row.items),discount:row.poDiscount||0,shippingCharge:row.poShipping||0,taxRate:row.poTaxRate||0,tax:row.poTax||0,gross:docTotal(row)};
  const type=row.documentType,meta=TYPE_META[type]||TYPE_META.expense,total=docTotal(row);return {...row,businessDocNo:row.businessDocNo||row.documentNo,documentNo:row.businessDocNo||row.documentNo,status:row.status||'issued',customerName:docParty(row),customerPhone:row.partyPhone||'',customerEmail:row.partyEmail||'',customerAddress:row.partyAddress||'',paymentMethod:type==='payment'?(row.reference||'Payment Record'):(['supplier-purchase','expense'].includes(type)?'Business Record':'Not Applicable'),gross:type==='delivery-order'?0:total,subtotal:type==='delivery-order'?0:total,discount:0,shippingCharge:0,items:(row.items&&row.items.length)?row.items:[{name:row.notes||meta.label,qty:1,unitPrice:total,category:'other'}],notes:[clean(row.notes),clean(row.expenseCategory)?`Category: ${clean(row.expenseCategory)}`:'',clean(row.linkedInvoiceNo)?`Linked Invoice: ${clean(row.linkedInvoiceNo)}`:'',clean(row.linkedPoNo)?`Linked PO: ${clean(row.linkedPoNo)}`:'',clean(row.reference)?`Reference: ${clean(row.reference)}`:''].filter(Boolean).join('\n')}
}
function downloadBusinessPdf(id){const row=businessDocs.find(r=>r.id===id);if(!row)return;const pdf=window.AZOBSSAdminSalesReceiptPDF;if(!pdf||typeof pdf.download!=='function')return notify('PDF engine is not ready. Refresh the Admin page.',true);try{pdf.download(pdfRow(row),row.documentType)}catch(error){console.error(error);notify('PDF generation failed: '+(error?.message||error),true)}}

function handleBusinessDocumentAction(event){
  const edit=event.target.closest('[data-biz-edit]');if(edit){const row=businessDocs.find(r=>r.id===edit.dataset.bizEdit);if(row)openModal(row.documentType,row);return true;}const del=event.target.closest('[data-biz-delete]');if(del){deleteBusinessDoc(del.dataset.bizDelete);return true;}const pdf=event.target.closest('[data-biz-pdf]');if(pdf){downloadBusinessPdf(pdf.dataset.bizPdf);return true;}
  return false;
}
async function openFromReceipt(row){
 if(!canCreatePO(row))throw Error('No eligible paid hardware items in this receipt.');
 if(!el('azBizModal')||!el('azBizModal').hidden)throw Error('Close the existing business document first.');
 const {items,warnings}=purchaseGroupedItems(row);
 await loadBusinessDocs({silent:true});
 if(purchaseOrderLoadError)throw Error(purchaseOrderLoadError);
 if(!el('azBizModal').hidden)throw Error('Close the existing business document first.');
 const sourceReceiptId=clean(row.id),sourceReceiptNo=clean(row.receiptNo||row.documentNo);
 const existing=businessDocs.filter(x=>x.documentType==='purchase-order'&&x.sourceReceiptId===sourceReceiptId&&x.status!=='cancelled');
 if(existing.length&&!confirm('A purchase order already exists for this receipt ('+existing.map(x=>x.businessDocNo).join(', ')+'). Create another only if ordering from a different supplier?'))return false;
 openModal('purchase-order',null,{items,warnings,sourceReceiptId,sourceReceiptNo});return true;
}
function bindPurchaseOrders(){
  const panel=el('salesReceiptPurchaseOrdersPanel');
  if(!panel)return;
  panel.addEventListener('click',handleBusinessDocumentAction);
  document.addEventListener('azobss:sales-receipts-view',event=>{
    const legacy=el('salesReceiptBusinessDocuments');
    if(legacy)legacy.hidden=['service-notes','purchase-orders'].includes(event.detail.view);
  });
  el('salesReceiptPurchaseOrdersSearch').addEventListener('input',renderPurchaseOrders);
  el('salesReceiptPurchaseOrdersStatus').addEventListener('change',renderPurchaseOrders);
  el('salesReceiptPurchaseOrdersRefresh').addEventListener('click',()=>loadBusinessDocs());
  const create=el('salesReceiptNewPurchaseOrder');
  create.addEventListener('click',async()=>{
    if(create.disabled)return;
    create.disabled=true;
    try{
      await loadBusinessDocs({silent:true});
      if(purchaseOrderLoadError){notify(purchaseOrderLoadError,true);return;}
      el('salesReceiptDocViews')?.querySelector('[data-sr-doc-view="purchase-orders"]')?.click();
      openModal('purchase-order');
    }finally{create.disabled=false;}
  });
}
function bindUi(){const host=el('azBusinessOpsWorkspace');if(!host||host.dataset.bound==='1')return;host.dataset.bound='1';host.addEventListener('click',event=>{const n=event.target.closest('[data-biz-new]');if(n){openModal(n.dataset.bizNew);return}const p=event.target.closest('[data-biz-panel]');if(p){host.querySelectorAll('[data-biz-panel]').forEach(b=>b.classList.toggle('active',b===p));host.querySelectorAll('[data-biz-panel-body]').forEach(body=>body.hidden=body.dataset.bizPanelBody!==p.dataset.bizPanel);return}if(handleBusinessDocumentAction(event))return;const pay=event.target.closest('[data-biz-record-payment]');if(pay){openModal('payment',null,{linkedInvoiceNo:pay.dataset.bizRecordPayment});return}const rm=event.target.closest('[data-biz-item-remove]');if(rm){modalItems.splice(Number(rm.dataset.bizItemRemove),1);if(!modalItems.length)modalItems.push({name:'',qty:1,unitPrice:0,serialNumber:'',warrantyUntil:''});renderModalItems();return}});el('azBizSearch')?.addEventListener('input',e=>{searchTerm=clean(e.target.value).toLowerCase();renderDocs()});el('azBizType')?.addEventListener('change',e=>{activeType=e.target.value;renderDocs()});el('azBizMonth')?.addEventListener('change',e=>{activeMonth=e.target.value;renderDocs()});el('azBizRefresh')?.addEventListener('click',async()=>{await salesApi()?.reload?.();await loadBusinessDocs()});el('azBizExportCsv')?.addEventListener('click',exportCsv);el('azBizExportExcel')?.addEventListener('click',exportExcel);el('azBizPrintReport')?.addEventListener('click',printReport);el('azBizDownloadBackup')?.addEventListener('click',downloadBackup);const closeIfIdle=()=>{if(!el('azBizSave')?.disabled)closeModal();};el('azBizClose')?.addEventListener('click',closeIfIdle);el('azBizCancel')?.addEventListener('click',closeIfIdle);document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!el('azBizModal')?.hidden)closeIfIdle();});el('azBizSave')?.addEventListener('click',saveModal);el('azBizAddItem')?.addEventListener('click',()=>addModalItem({name:'',qty:1,unitPrice:0}));el('azBizAmount')?.addEventListener('input',syncModalTotal);el('azBizPOShipMode')?.addEventListener('change',()=>syncPOShipping({switchMode:true}));el('azBizPOShipTo')?.addEventListener('input',()=>syncPOShipping());el('azBizPOBlindShipping')?.addEventListener('change',()=>syncPOShipping());['azBizPODiscount','azBizPOShipping','azBizPOTax'].forEach(id=>el(id)?.addEventListener('input',syncModalTotal));el('azBizLoadInvoice')?.addEventListener('click',()=>loadLinkedInvoice(true));el('azBizLinkedInvoice')?.addEventListener('change',()=>{const type=clean(el('azBizModal')?.dataset.type);if(['delivery-order','payment'].includes(type))loadLinkedInvoice(false)});el('azBizModal')?.addEventListener('click',e=>{if(e.target===el('azBizModal'))closeIfIdle()})}
function injectSalesFormEnhancements(){const address=el('salesReceiptCustomerAddress')?.closest('label');if(address&&!el('salesReceiptCustomerType'))address.insertAdjacentHTML('afterend',`<div class="az-biz-myinvois-card az-sr-span-4"><div class="az-biz-myinvois-head"><b>MyInvois-ready Customer Details</b><span>Optional now — stored for future e-Invoice readiness.</span></div><div class="az-biz-myinvois-grid"><label>Customer Type<select id="salesReceiptCustomerType"><option value="individual">Individual</option><option value="business">Business</option></select></label><label>TIN<input id="salesReceiptCustomerTin" placeholder="Optional"></label><label>ID Type<select id="salesReceiptCustomerIdType"><option value="">Not set</option><option value="BRN">BRN / SSM</option><option value="NRIC">NRIC</option><option value="PASSPORT">Passport</option></select></label><label>BRN / NRIC / ID<input id="salesReceiptCustomerIdNo" placeholder="Optional"></label></div></div>`);const statusNote=document.querySelector('#salesReceiptDialog .az-sr-status-note');if(statusNote&&!el('salesReceiptDueDate'))statusNote.insertAdjacentHTML('afterend',`<div id="salesReceiptPaymentProgressFields" class="az-biz-payment-progress"><label>Due Date<input id="salesReceiptDueDate" type="date"></label><label>Payment Terms<input id="salesReceiptPaymentTerms" placeholder="Due on receipt / 7 days"></label><label>Amount Received (RM)<input id="salesReceiptAmountReceived" type="number" min="0" step="0.01" value="0"></label><label>Payment Reference<input id="salesReceiptPaymentReference" placeholder="Bank / QR / gateway reference"></label></div>`);el('salesReceiptAmountReceived')?.addEventListener('input',()=>salesApi()?.recalc?.()) }
function boot(){insertUi();bindPurchaseOrders();injectSalesFormEnhancements();loadBusinessDocs({silent:true});window.addEventListener('azobss:sales-receipts-updated',()=>{makeLocalBackup();renderAll()});const section=el('salesreceipts');if(section)new MutationObserver(()=>{if(section.classList.contains('active'))renderAll()}).observe(section,{attributes:true,attributeFilter:['class']})}
window.AZOBSSBusinessOps=Object.freeze({version:VERSION,reload:()=>loadBusinessDocs(),getDocuments:()=>businessDocs.map(x=>({...x})),open:type=>openModal(type),openFromReceipt});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
