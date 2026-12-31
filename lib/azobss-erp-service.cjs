'use strict';

const {codec,COLLECTIONS,saleProjection,assertId}=require('./azobss-finance-service.cjs');
const {cents,dateOnly,fail,fingerprintText,period,text}=require('./azobss-finance-model.cjs');
const {makeOperations}=require('./azobss-finance-operations.cjs');
const {party,invoiceLines,buildUbl,generalBuyer}=require('./azobss-erp-myinvois.cjs');
const receiptFields=require('../assets/js/azobss-receipt-fields');
const name='azBusinessErpRecords';
const docs='azBusinessDocuments';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const firestoreId=/^[A-Za-z0-9_-]{1,180}$/;
const views=['supplier','po','reminder','gmail','invoice','asset'];
const reminderTypes=['invoice-due','warranty','rma','license','agreement','document-review','backup'];
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const dayMs=86400000;

function required(value,label,max=180) {
  const result=text(value,max+1);
  if (!result || result.length>max || /[\p{Cc}\p{Cf}]/u.test(result)) throw fail(label+' is required or too long.');
  return result;
}
function int(value,min,max,label) {
  const result=Number(value);
  if (value==='' || value===null || value===undefined || typeof value==='boolean' ||
      !Number.isInteger(result) || result<min || result>max) throw fail('Invalid '+label+'.');
  return result;
}
function checkId(value,pattern,label) {
  if (typeof value!=='string' || !pattern.test(value)) throw fail('Invalid '+label+'.');
  return value;
}
const sum=(rows,key)=>rows.reduce((total,row)=>total+(row[key] || 0),0);
const datePlus=(date,days)=>new Date(Date.parse(date+'T00:00:00Z')+days*dayMs).toISOString().slice(0,10);

function makeErp({db,secret,gmail,myinvois,supplierProfile,allowSandbox=false,importOriginal,aiReview}) {
  if (!db) throw fail('ERP database is unavailable.',503);
  const store=codec(secret);
  const collection=db.collection(name);
  const ref=id=>collection.doc(assertId(id));
  const unpack=snapshot=>snapshot.exists?{id:snapshot.id,...store.unpack(snapshot.data().data,snapshot.id)}:null;
  const payload=(recordRef,value)=>{
    const {id,...data}=value;
    return {kind:data.kind,date:data.date,keyCheck:store.id('business-erp-key-v1'),data:store.pack(data,recordRef.id)};
  };
  const put=(tx,recordRef,value)=>tx.set(recordRef,payload(recordRef,value));
  const actorId=actor=>text(actor.uid || actor.email,180);
  function audit(tx,actor,type,target,details={}) {
    const event=db.collection(COLLECTIONS.audit).doc();
    tx.create(event,{ms:Date.now(),data:store.pack({actor:actorId(actor),type,target,...details},event.id)});
  }
  async function evidence(tx,id) {
    if (!id) return null;
    checkId(id,uuid,'Document Manager ID');
    const row=(await tx.get(db.collection(docs).doc(id))).data();
    if (row?.state!=='ready') throw fail('Choose a ready Document Manager file.',404);
    return {id,title:row.title};
  }
  async function list(kind,after) {
    if (!views.includes(kind)) throw fail('Choose an ERP record type.');
    let query=collection.where('kind','==',kind).orderBy('__name__').limit(101);
    if (after) query=query.startAfter(ref(after));
    const snapshot=await query.get();
    const rows=snapshot.docs.slice(0,100).map(unpack).map(row=>{
      if (kind==='invoice') {
        const {serialized,buyer,supplier,lines,...summary}=row;
        return summary;
      }
      return row;
    });
    return {records:rows,next:snapshot.size>100?rows.at(-1).id:null};
  }
  async function get(id,kind) {
    const row=unpack(await ref(id).get());
    if (!row || row.kind!==kind) throw fail('ERP record not found.',404);
    return row;
  }

  async function importAttachment(input,actor) {
    if (!gmail || !importOriginal) throw fail('Gmail import is not configured.',503);
    const attachment=await gmail.getAttachment(input.messageId,input.partId);
    const recordRef=collection.doc(store.id('gmail-import',attachment.source.key));
    const saved=unpack(await recordRef.get());
    if (saved) return saved;
    let imported,duplicate=false;
    try {
      imported=await importOriginal({...attachment,actor,query:{name:attachment.name,folder:input.folder || 'supplier'}});
    } catch (error) {
      if (!error.duplicateDocuments?.length) throw fail(error.message,error.httpStatus || error.statusCode || 503);
      imported=[...error.duplicateDocuments].sort((a,b)=>a.id.localeCompare(b.id))[0];
      duplicate=true;
    }
    return db.runTransaction(async tx=>{
      const prior=unpack(await tx.get(recordRef));
      if (prior) return prior;
      const record={kind:'gmail',date:today(),status:duplicate?'duplicate':'imported',document:{id:imported.id,title:imported.title},
        name:attachment.name,messageId:attachment.source.messageId,partId:attachment.source.partId,
        sender:attachment.source.sender,receivedAt:attachment.source.receivedAt,createdBy:actorId(actor)};
      tx.create(recordRef,payload(recordRef,record));
      audit(tx,actor,'gmail-attachment-import',recordRef.id,{documentId:imported.id,duplicate});
      return {id:recordRef.id,...record};
    });
  }

  async function supplier(input,actor) {
    const company=required(input.name,'Supplier name');
    const recordRef=collection.doc(store.id('supplier-master',fingerprintText(company)));
    const email=text(input.email,180);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail('Invalid supplier email.');
    const record={kind:'supplier',date:today(),name:company,contact:text(input.contact,180),
      email,phone:text(input.phone,40),termsDays:int(input.termsDays,0,365,'payment term days'),notes:text(input.notes,600),status:'active'};
    return db.runTransaction(async tx=>{
      const current=unpack(await tx.get(recordRef));
      if (current && input.revision!==current.revision) throw fail('Supplier already exists or has changed. Reload to edit.',409);
      const next={...record,revision:(current?.revision || 0)+1};
      put(tx,recordRef,next);
      audit(tx,actor,'supplier-save',recordRef.id);
      return {id:recordRef.id,...next};
    });
  }

  async function asset(input,actor) {
    const reference=required(input.reference,'Asset ID',80);
    const recordRef=collection.doc(store.id('business-asset',fingerprintText(reference)));
    const status=required(input.status,'Asset status',32);
    if(!['active','under-repair','disposed','archived'].includes(status)) throw fail('Choose an asset status.');
    const date=dateOnly(input.date),warrantyExpiry=input.warrantyExpiry?dateOnly(input.warrantyExpiry):'';
    if(warrantyExpiry && warrantyExpiry<date) throw fail('Warranty expiry must be on or after the purchase date.');
    const purchaseCostSen=cents(input.purchaseCost);
    if(purchaseCostSen<0)throw fail('Asset purchase cost cannot be negative.');
    const record={kind:'asset',reference,name:required(input.name,'Asset name'),category:required(input.category,'Asset category',80),
      brand:text(input.brand,80),model:text(input.model,120),serial:text(input.serial,120),date,purchaseCostSen,
      supplier:text(input.supplier,180),warrantyExpiry,location:text(input.location,120),condition:text(input.condition,120),
      status,notes:text(input.notes,500)};
    return db.runTransaction(async tx=>{
      const current=unpack(await tx.get(recordRef));
      if(current ? input.revision!==current.revision : input.revision!==undefined)throw fail('Asset has changed. Reload the record.',409);
      const depreciationRef=db.collection(COLLECTIONS.operations).doc(store.id('depreciation-balance',recordRef.id));
      const depreciation=(await tx.get(depreciationRef)).data();
      if(depreciation&&store.unpack(depreciation.data,depreciationRef.id).totalSen>purchaseCostSen)
        throw fail('Asset cost cannot be lower than previously recorded depreciation.',409);
      const document=await evidence(tx,input.documentId);
      const expenseId=input.expenseId?checkId(input.expenseId,/^[a-f0-9]{64}$/,'Asset expense ID'):'';
      if(expenseId){
        const row=(await tx.get(db.collection(COLLECTIONS.operations).doc(expenseId))).data();
        if(!row || row.kind!=='expense')throw fail('Choose an approved asset expense.',404);
        const expense=store.unpack(row.data,expenseId);
        if(expense.status!=='approved'||expense.classification!=='asset')throw fail('Choose an approved asset expense.',409);
      }
      const next={...record,document,expenseId,revision:(current?.revision || 0)+1};
      put(tx,recordRef,next);audit(tx,actor,'asset-save',recordRef.id);
      return {id:recordRef.id,...next};
    });
  }
  async function purchaseOrder(input,actor) {
    const requestId=checkId(input.requestId,uuid,'request ID');
    const supplierRef=ref(input.supplierId);
    const number=required(input.reference,'Purchase order number');
    const orderRef=collection.doc(store.id('purchase-order',fingerprintText(number)));
    if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length>40) throw fail('Provide 1 to 40 purchase-order lines.');
    const items=input.lines.map(line=>{
      const quantity=int(line.quantity,1,10000,'quantity');
      const unitCostSen=cents(line.unitCost);
      if (unitCostSen<0 || !Number.isSafeInteger(quantity*unitCostSen)) throw fail('Invalid unit cost.');
      return {sku:required(line.sku,'Item or SKU'),quantity,unitCostSen,totalSen:quantity*unitCostSen};
    });
    if (!Number.isSafeInteger(sum(items,'totalSen'))) throw fail('Purchase order total exceeds the supported range.');
    return db.runTransaction(async tx=>{
      const [supplierDoc,old]=await tx.getAll(supplierRef,orderRef);
      const vendor=unpack(supplierDoc);
      const previous=unpack(old);
      if (previous) {
        if (previous.requestId===requestId) return previous;
        throw fail('This purchase order number already exists.',409);
      }
      if (vendor?.kind!=='supplier' || vendor.status!=='active') throw fail('Select an active supplier.',404);
      const date=dateOnly(input.date);
      const due=input.expectedDate?dateOnly(input.expectedDate):'';
      if (due && due<date) throw fail('Expected delivery must be on or after the order date.');
      const document=await evidence(tx,input.documentId);
      const row={kind:'po',date,expectedDate:due,requestId,supplierId:vendor.id,supplier:vendor.name,reference:number,
        items,totalSen:sum(items,'totalSen'),status:'pending',document,notes:text(input.notes,600)};
      tx.create(orderRef,payload(orderRef,row));audit(tx,actor,'purchase-order-create',orderRef.id);
      return {id:orderRef.id,...row};
    });
  }
  function itemMap(items) {
    const result=new Map();
    for (const row of items) {
      const key=JSON.stringify([fingerprintText(row.sku),row.unitCostSen]);
      result.set(key,(result.get(key) || 0)+row.quantity);
    }
    return JSON.stringify([...result].sort(([a],[b])=>a.localeCompare(b)));
  }
  async function reviewOrder(input,actor) {
    const orderRef=ref(input.id);
    return db.runTransaction(async tx=>{
      const row=unpack(await tx.get(orderRef));
      if (row?.kind!=='po') throw fail('Purchase order not found.',404);
      if (row.status===input.status) {
        if (row.status==='received' && input.purchaseId!==row.purchaseId) throw fail('This order already has a different linked purchase.',409);
        return row;
      }
      const permitted={pending:['approved','cancelled'],approved:['received','cancelled']};
      if (!permitted[row.status]?.includes(input.status)) throw fail('Invalid purchase order transition.',409);
      let purchaseId='';
      let claim;
      if (input.status==='received') {
        purchaseId=assertId(input.purchaseId);
        claim=collection.doc(store.id('po-purchase-claim',purchaseId));
        const [purchase,used]=await tx.getAll(db.collection(COLLECTIONS.operations).doc(purchaseId),claim);
        const p=purchase.exists?store.unpack(purchase.data().data,purchase.id):null;
        if (used.exists || p?.kind!=='purchase' || p.status!=='approved' ||
            fingerprintText(p.party)!==fingerprintText(row.supplier) ||
            p.date<row.date || itemMap(p.items)!==itemMap(row.items)) throw fail('Approved purchase must match the order supplier, date, quantities and unit costs.',409);
      }
      if (claim) tx.create(claim,payload(claim,{kind:'claim',date:today(),orderId:row.id}));
      const next={...row,status:input.status,...(purchaseId?{purchaseId}:{})};
      put(tx,orderRef,next);audit(tx,actor,'purchase-order-'+input.status,row.id,{purchaseId});
      return next;
    });
  }

  async function reminder(input,actor) {
    const id=checkId(input.requestId,uuid,'request ID');
    if (!reminderTypes.includes(input.type)) throw fail('Choose a reminder type.');
    const recordRef=collection.doc(store.id('reminder',id));
    return db.runTransaction(async tx=>{
      const current=unpack(await tx.get(recordRef));
      if (current) return current;
      const document=await evidence(tx,input.documentId);
      const row={kind:'reminder',date:dateOnly(input.date),type:input.type,title:required(input.title,'Reminder title'),
        notes:text(input.notes,600),document,status:'open'};
      tx.create(recordRef,payload(recordRef,row));audit(tx,actor,'reminder-create',recordRef.id);
      return {id:recordRef.id,...row};
    });
  }
  async function completeReminder(input,actor) {
    return db.runTransaction(async tx=>{
      const recordRef=ref(input.id);
      const row=unpack(await tx.get(recordRef));
      if (row?.kind!=='reminder') throw fail('Reminder not found.',404);
      if (row.status==='done') return row;
      const next={...row,status:'done',completedAt:today()};
      put(tx,recordRef,next);audit(tx,actor,'reminder-complete',row.id);
      return next;
    });
  }

  async function canonical(tx,id) {
    checkId(id,firestoreId,'Sales & Receipts ID');
    const snapshot=await tx.get(db.collection('receipts').doc(id));
    const sale=snapshot.exists?saleProjection(snapshot,'receipts'):null;
    if (!sale) throw fail('Choose a confirmed paid Sales & Receipts entry.',404);
    const raw=snapshot.data();
    const currency=String(raw.currency || raw.currencyCode || 'MYR').toUpperCase();
    if (currency!=='MYR') throw fail('This draft workflow supports MYR invoices only.');
    let transactionDate='';
    try{
      const stamp=raw.saleDateMs??raw.saleAtMs??raw.paidAtMs??raw.createdAtMs;
      transactionDate=raw.saleDate?dateOnly(raw.saleDate):Number.isFinite(stamp)?dateOnly(new Date(stamp+8*3600000)):'';
    }catch{}
    return {...sale,invoiceNo:required(raw.invoiceNo || sale.document,'Invoice number',50),transactionDate};
  }
  function checkSeller() {
    if (!supplierProfile) throw fail('Configure the registered supplier profile before preparing a MyInvois draft.',503);
    return party(supplierProfile,true);
  }
  async function invoiceDraft(input,actor) {
    const supplier=checkSeller();
    const buyer=party(input.buyer);
    return db.runTransaction(async tx=>{
      const sale=await canonical(tx,input.receiptId);
      const invoiceRef=collection.doc(store.id('myinvois-invoice',supplier.tin,fingerprintText(sale.invoiceNo)));
      const saleClaim=collection.doc(store.id('myinvois-sale-claim',supplier.tin,sale.key));
      const receiptClaim=collection.doc(store.id('myinvois-receipt-claim',supplier.tin,input.receiptId));
      const [existing,...claims]=await tx.getAll(invoiceRef,saleClaim,receiptClaim);
      const prior=unpack(existing);
      if (claims.some(claim=>claim.exists && unpack(claim).invoiceId!==invoiceRef.id)) {
        throw fail('This sale already has a MyInvois draft with a different invoice reference.',409);
      }
      if (prior && (prior.receiptId!==input.receiptId || prior.status!=='draft' || input.revision!==prior.revision)) {
        throw fail('An e-Invoice record already exists or its revision has changed.',409);
      }
      const lines=invoiceLines(input.lines,sale.amountSen);
      const issuedAt=Date.now();
      const ubl=buildUbl({invoiceNo:sale.invoiceNo,supplier,buyer,lines,issuedAt});
      if (Buffer.byteLength(ubl.serialized)>300*1024) throw fail('Invoice exceeds the MyInvois size limit.');
      const document=await evidence(tx,input.documentId);
      const row={kind:'invoice',date:today(),status:'draft',environment:'sandbox',receiptId:input.receiptId,
        saleKey:sale.key,invoiceNo:sale.invoiceNo,totalSen:sale.amountSen,supplier,buyer,lines,issuedAt,
        serialized:ubl.serialized,sha256:ubl.sha256,document,revision:(prior?.revision || 0)+1};
      put(tx,invoiceRef,row);audit(tx,actor,'myinvois-draft-save',invoiceRef.id,{sha256:row.sha256});
      for (const [index,claim] of [saleClaim,receiptClaim].entries()) if (!claims[index].exists) {
        tx.create(claim,payload(claim,{kind:'claim',date:today(),invoiceId:invoiceRef.id}));
      }
      return {id:invoiceRef.id,...row};
    });
  }
  async function noteRefund(tx,original,refundId){
    const ref=db.collection(COLLECTIONS.operations).doc(checkId(refundId,/^[a-f0-9]{64}$/,'Refund record ID'));
    const saved=(await tx.get(ref)).data();
    if(saved?.kind!=='refund')throw fail('Choose a confirmed customer refund record from Finance.',404);
    const refund=store.unpack(saved.data,ref.id);
    const saleRef=db.collection(COLLECTIONS.operations).doc(checkId(refund.saleId,/^[a-f0-9]{64}$/,'Related sale ID'));
    const saleDoc=(await tx.get(saleRef)).data(),sale=saleDoc?.kind==='sale'?store.unpack(saleDoc.data,saleRef.id):null;
    if(refund.status!=='confirmed'||sale?.receiptId!==original.receiptId)throw fail('Refund does not belong to the original invoice.',409);
    return refund;
  }
  async function noteDraft(input,actor){
    const supplier=checkSeller(),documentType=input.documentType;
    if(!['02','03','04'].includes(documentType))throw fail('Choose credit, debit or refund note.');
    const originalRef=ref(input.originalInvoiceId),invoiceNo=required(input.invoiceNo,'Note reference',50),reason=required(input.reason,'Note reason',600);
    const totalSen=cents(input.amount);
    if(!Number.isSafeInteger(totalSen)||totalSen<=0)throw fail('Enter a positive reviewed adjustment amount.');
    const lines=invoiceLines(input.lines,totalSen),invoiceRef=collection.doc(store.id('myinvois-invoice',supplier.tin,fingerprintText(invoiceNo)));
    return db.runTransaction(async tx=>{
      const [originalDoc,existing]=await tx.getAll(originalRef,invoiceRef);
      const original=unpack(originalDoc),prior=unpack(existing);
      if(original?.kind!=='invoice'||original.status!=='valid'||original.environment!=='sandbox'||original.consolidated||
        (original.documentType||'01')!=='01'||original.supplier.tin!==supplier.tin||!original.uuid)
        throw fail('Select a validated ordinary Sandbox invoice from this supplier.',409);
      if(prior&&(prior.status!=='draft'||prior.documentType!==documentType||prior.originalInvoiceId!==original.id||prior.revision!==input.revision))
        throw fail('A record already uses this note reference or has changed.',409);
      const balanceRef=collection.doc(store.id('myinvois-note-balance',original.id)),balance=unpack(await tx.get(balanceRef));
      const reduction=documentType==='02'||documentType==='04';
      const reserved=(balance?.reservedSen||0)-(prior&&reduction?prior.totalSen:0)+(reduction?totalSen:0);
      if(reserved<0||reserved>original.totalSen)throw fail('Credit and refund notes exceed the original invoice amount.',409);
      let claimRef=null,claim=null,refundId='';
      if(documentType==='04'){
        refundId=checkId(input.refundId,/^[a-f0-9]{64}$/,'Refund record ID');
        if(prior&&prior.refundId!==refundId)throw fail('Keep the same confirmed refund record when editing this note.',409);
        const refund=await noteRefund(tx,original,refundId);
        if(refund.totalSen!==totalSen)throw fail('Refund note must match the confirmed Finance refund amount.',409);
        claimRef=collection.doc(store.id('myinvois-refund-claim',supplier.tin,refundId));
        claim=unpack(await tx.get(claimRef));
        if(claim&&claim.invoiceId!==invoiceRef.id)throw fail('This Finance refund already has a Sandbox note.',409);
      }
      const document=await evidence(tx,input.documentId);
      const issuedAt=Date.now(),ubl=buildUbl({invoiceNo,supplier,buyer:original.buyer,lines,issuedAt,documentType,original:{uuid:original.uuid,invoiceNo:original.invoiceNo}});
      if(Buffer.byteLength(ubl.serialized)>300*1024)throw fail('Document exceeds the MyInvois size limit.');
      const row={kind:'invoice',environment:'sandbox',status:'draft',date:today(),documentType,originalInvoiceId:original.id,
        originalUuid:original.uuid,originalInvoiceNo:original.invoiceNo,invoiceNo,refundId,reason,totalSen,lines,supplier,buyer:original.buyer,
        issuedAt,serialized:ubl.serialized,sha256:ubl.sha256,document,revision:(prior?.revision||0)+1};
      if(reduction)put(tx,balanceRef,{kind:'note-balance',date:today(),originalInvoiceId:original.id,reservedSen:reserved});
      if(claimRef&&!claim)tx.create(claimRef,payload(claimRef,{kind:'claim',date:today(),invoiceId:invoiceRef.id}));
      put(tx,invoiceRef,row);audit(tx,actor,'myinvois-note-draft',invoiceRef.id,{sha256:row.sha256});
      return {id:invoiceRef.id,...row};
    });
  }
  async function consolidatedDraft(input,actor){
    const supplier=checkSeller(),invoiceNo=required(input.invoiceNo,'Consolidated invoice number',50);
    const month=required(input.period,'Receipt month',7);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||input.confirmEligibility!==true)throw fail('Confirm eligibility and enter the receipt month.');
    if(!Array.isArray(input.receipts)||!input.receipts.length||input.receipts.length>50)throw fail('Select 1 to 50 eligible paid receipts.');
    const ids=input.receipts.map(row=>checkId(row.receiptId,firestoreId,'Receipt ID'));
    if(new Set(ids).size!==ids.length)throw fail('Select unique receipts.');
    const invoiceRef=collection.doc(store.id('myinvois-invoice',supplier.tin,fingerprintText(invoiceNo)));
    return db.runTransaction(async tx=>{
      const existing=unpack(await tx.get(invoiceRef));
      if(existing&&(existing.status!=='draft'||!existing.consolidated||existing.revision!==input.revision||JSON.stringify(existing.receipts.map(row=>row.receiptId))!==JSON.stringify(ids)))
        throw fail('This consolidated record already exists or its receipt selection has changed.',409);
      const sales=[];
      for(const id of ids)sales.push(await canonical(tx,id));
      if(new Set(sales.map(row=>row.key)).size!==sales.length||sales.some(row=>!row.transactionDate||row.transactionDate.slice(0,7)!==month||row.amountSen>1000000))
        throw fail('Every receipt must be unique, within the selected month and no more than RM10,000.',409);
      const claimRefs=sales.flatMap((sale,index)=>[
        collection.doc(store.id('myinvois-sale-claim',supplier.tin,sale.key)),collection.doc(store.id('myinvois-receipt-claim',supplier.tin,ids[index]))
      ]);
      const claims=await tx.getAll(...claimRefs);
      if(claims.some(claim=>claim.exists&&unpack(claim).invoiceId!==invoiceRef.id))throw fail('A selected receipt already belongs to a Sandbox invoice.',409);
      const prepared=input.receipts.map((row,index)=>{
        const sale=sales[index],expected=invoiceLines([{description:'Receipt '+sale.document,classification:'004',quantity:1,unitPrice:row.baseAmount,taxType:row.taxType,taxRate:row.taxRate,taxAmount:row.taxAmount,exemption:row.exemption}],sale.amountSen,{consolidated:true});
        return expected.rows[0];
      });
      const totalSen=sales.reduce((sum,row)=>sum+row.amountSen,0),baseSen=prepared.reduce((sum,row)=>sum+row.baseSen,0),taxSen=prepared.reduce((sum,row)=>sum+row.taxSen,0);
      const lines={rows:prepared,baseSen,taxSen,totalSen},buyer=generalBuyer(),issuedAt=Date.now();
      const ubl=buildUbl({invoiceNo,supplier,buyer,lines,issuedAt,consolidated:true});
      const document=await evidence(tx,input.documentId);
      const row={kind:'invoice',environment:'sandbox',status:'draft',date:today(),documentType:'01',consolidated:true,period:month,invoiceNo,
        receipts:sales.map((sale,index)=>({receiptId:ids[index],saleKey:sale.key,invoiceNo:sale.invoiceNo,document:sale.document,totalSen:sale.amountSen,transactionDate:sale.transactionDate})),
        totalSen,lines,supplier,buyer,issuedAt,serialized:ubl.serialized,sha256:ubl.sha256,document,revision:(existing?.revision||0)+1};
      if(Buffer.byteLength(ubl.serialized)>300*1024)throw fail('Consolidated document exceeds the MyInvois size limit.');
      put(tx,invoiceRef,row);audit(tx,actor,'myinvois-consolidated-draft',invoiceRef.id,{sha256:row.sha256});
      claims.forEach((claim,index)=>{if(!claim.exists)tx.create(claimRefs[index],payload(claimRefs[index],{kind:'claim',date:today(),invoiceId:invoiceRef.id}));});
      return {id:invoiceRef.id,...row};
    });
  }
  function assertCurrent(row,sale) {
    if (sale.key!==row.saleKey || sale.invoiceNo!==row.invoiceNo || sale.amountSen!==row.totalSen) throw fail('Sales invoice changed. Review and prepare a new draft.',409);
  }
  async function assertInvoiceCurrent(tx,row){
    if(row.consolidated){
      for(const item of row.receipts){const sale=await canonical(tx,item.receiptId);assertCurrent(item,sale);if(sale.transactionDate!==item.transactionDate)throw fail('Receipt date changed. Recheck the consolidated draft.',409);}
      return;
    }
    if(['02','03','04'].includes(row.documentType)){
      const original=unpack(await tx.get(ref(row.originalInvoiceId)));
      if(original?.status!=='valid'||original.uuid!==row.originalUuid||original.invoiceNo!==row.originalInvoiceNo)throw fail('The original Sandbox invoice has changed or is no longer valid.',409);
      if(row.documentType==='04'&&(await noteRefund(tx,original,row.refundId)).totalSen!==row.totalSen)throw fail('The recorded refund amount has changed.',409);
      return;
    }
    assertCurrent(row,await canonical(tx,row.receiptId));
  }
  async function approveInvoice(input,actor) {
    const invoiceRef=ref(input.id);
    return db.runTransaction(async tx=>{
      const row=unpack(await tx.get(invoiceRef));
      if (row?.kind!=='invoice' || input.sha256!==row.sha256) throw fail('Review the current invoice draft.',409);
      if (row.status==='approved') return row;
      if (row.status!=='draft' || input.confirm!==true) throw fail('Explicit draft approval is required.',409);
      await assertInvoiceCurrent(tx,row);
      const next={...row,status:'approved',approvedBy:actorId(actor),approvedAt:Date.now()};
      put(tx,invoiceRef,next);audit(tx,actor,'myinvois-draft-approve',row.id,{sha256:row.sha256});
      return next;
    });
  }
  async function reopenInvoice(input,actor) {
    return db.runTransaction(async tx=>{
      const invoiceRef=ref(input.id);
      const row=unpack(await tx.get(invoiceRef));
      if (row?.kind!=='invoice' || row.status!=='approved') throw fail('Only an unsubmitted approved invoice can be reopened.',409);
      const next={...row,status:'draft',approvedBy:'',approvedAt:0};
      put(tx,invoiceRef,next);audit(tx,actor,'myinvois-draft-reopen',row.id);
      return next;
    });
  }
  async function discardAdvancedInvoice(input,actor){
    if(input.confirm!==true)throw fail('Confirm discarding this Sandbox draft or rejected record.');
    const invoiceRef=ref(input.id);
    return db.runTransaction(async tx=>{
      const row=unpack(await tx.get(invoiceRef));
      if(row?.kind!=='invoice'||!row.consolidated&&!['02','03','04'].includes(row.documentType))throw fail('Select an advanced Sandbox document.');
      if(row.status==='discarded')return row;
      if(!['draft','approved','rejected','invalid','cancelled'].includes(row.status))throw fail('A submitted or uncertain document cannot be discarded.',409);
      const claims=[];
      if(row.consolidated){
        for(const item of row.receipts)claims.push(collection.doc(store.id('myinvois-sale-claim',row.supplier.tin,item.saleKey)),
          collection.doc(store.id('myinvois-receipt-claim',row.supplier.tin,item.receiptId)));
      }
      if(row.refundId)claims.push(collection.doc(store.id('myinvois-refund-claim',row.supplier.tin,row.refundId)));
      const snapshots=claims.length?await tx.getAll(...claims):[];
      if(snapshots.some(claim=>claim.exists&&unpack(claim).invoiceId!==row.id))throw fail('A document claim has changed. Review before discarding.',409);
      let balanceRef,balance;
      if(['02','04'].includes(row.documentType)){
        balanceRef=collection.doc(store.id('myinvois-note-balance',row.originalInvoiceId));
        balance=unpack(await tx.get(balanceRef));
        if(!balance||balance.reservedSen<row.totalSen)throw fail('The note balance could not be verified.',409);
      }
      if(balanceRef)put(tx,balanceRef,{...balance,reservedSen:balance.reservedSen-row.totalSen});
      snapshots.forEach((claim,index)=>{if(claim.exists)tx.delete(claims[index]);});
      const next={...row,status:'discarded',discardedAt:Date.now(),discardedBy:actorId(actor)};
      put(tx,invoiceRef,next);audit(tx,actor,'myinvois-advanced-discard',row.id);return next;
    });
  }
  async function validateTin(input) {
    if (!myinvois) throw fail('MyInvois sandbox is not configured.',503);
    const identity={tin:required(input.tin,'TIN',14),idType:required(input.idType,'ID type',10),idValue:required(input.idValue,'ID number',20)};
    if (!/^[A-Z]{1,2}\d{3,12}$/.test(identity.tin) || !['BRN','NRIC','PASSPORT','ARMY'].includes(identity.idType) ||
        !/^[A-Za-z0-9-]+$/.test(identity.idValue)) throw fail('Enter a valid taxpayer identification format.');
    const cache=collection.doc(store.id('sandbox-tin',identity));
    const prior=unpack(await cache.get());
    if (prior && prior.checkedAt>Date.now()-(prior.valid?30:1)*dayMs) return {valid:prior.valid,cached:true,environment:'sandbox'};
    const valid=await myinvois.validate(identity);
    await cache.set(payload(cache,{kind:'tin-cache',date:today(),checkedAt:Date.now(),valid}));
    return {valid,cached:false,environment:'sandbox'};
  }
  async function submitInvoice(input,actor) {
    if (!myinvois || !allowSandbox) throw fail('Sandbox submission is not enabled.',503);
    if (input.confirm!==true) throw fail('Explicit sandbox submission confirmation is required.');
    const invoiceRef=ref(input.id);
    const current=await get(input.id,'invoice');
    if (current.status!=='approved' || input.sha256!==current.sha256) throw fail('Approve the current draft before submission.',409);
    if (Date.now()-current.issuedAt>71*3600000) throw fail('Draft timestamp expired. Reopen and prepare a fresh draft.',409);
    if (JSON.stringify(checkSeller())!==JSON.stringify(current.supplier)) throw fail('Registered supplier profile changed. Reopen the draft.',409);
    for (const identity of current.consolidated?[current.supplier]:[current.supplier,current.buyer]) if (!(await validateTin(identity)).valid) throw fail('Supplier or buyer TIN was not validated in the sandbox.',409);
    const record=await db.runTransaction(async tx=>{
      const row=unpack(await tx.get(invoiceRef));
      if (row?.status!=='approved' || row.sha256!==current.sha256) throw fail('Invoice submission already requested or changed.',409);
      await assertInvoiceCurrent(tx,row);
      const next={...row,status:'submitting',requestedAt:Date.now(),requestedBy:actorId(actor)};
      put(tx,invoiceRef,next);audit(tx,actor,'myinvois-sandbox-request',row.id);
      return next;
    });
    let result;
    try { result=await myinvois.submit(record); }
    catch (error) { result={status:'unknown',reason:'Sandbox submission outcome uncertain. Check the sandbox portal before any further action.'}; }
    return db.runTransaction(async tx=>{
      const row=unpack(await tx.get(invoiceRef));
      if (row?.status!=='submitting' || row.sha256!==record.sha256) return row;
      const next={...row,...result};
      put(tx,invoiceRef,next);audit(tx,actor,'myinvois-sandbox-'+result.status,row.id);
      return next;
    });
  }
  async function refreshInvoice(input,actor) {
    if (!myinvois) throw fail('MyInvois sandbox is not configured.',503);
    const row=await get(input.id,'invoice');
    if (!['submitted','unknown','submitting','valid','invalid','cancelled'].includes(row.status)) throw fail('This draft has not been submitted.',409);
    if (row.status==='submitting' && Date.now()-row.requestedAt<120000) throw fail('Submission is still in progress.',409);
    const submissionUid=row.submissionUid || checkId(input.submissionUid,firestoreId,'sandbox submission UID');
    const result=await myinvois.submission(submissionUid);
    const match=result.documentSummary?.find(item=>item.internalId===row.invoiceNo && (!row.uuid || item.uuid===row.uuid));
    if (!match || !firestoreId.test(match.uuid || '')) throw fail('The sandbox submission does not contain this invoice.',409);
    const mapped={1:'submitted',2:'valid',3:'invalid',4:'cancelled',submitted:'submitted',valid:'valid',invalid:'invalid',cancelled:'cancelled'};
    const status=mapped[String(match.status).toLowerCase()] || 'submitted';
    return db.runTransaction(async tx=>{
      const recordRef=ref(input.id);
      const current=unpack(await tx.get(recordRef));
      if (current.sha256!==row.sha256 || current.status==='submitting' && row.status!=='submitting') throw fail('Invoice changed.',409);
      const next={...current,status:status==='submitted' && ['valid','invalid','cancelled'].includes(current.status)?current.status:status,
        uuid:match.uuid,submissionUid,checkedAt:Date.now(),reason:''};
      put(tx,recordRef,next);audit(tx,actor,'myinvois-sandbox-status',row.id,{status});
      return next;
    });
  }

  async function analytics(input) {
    const range=period(input);
    const query=await db.collection(COLLECTIONS.operations).where('date','>=',range.from).where('date','<=',range.to).limit(5001).get();
    if (query.size>5000) throw fail('Select a shorter period for analytics.',413);
    const {rows:records,summary:audit}=require('./azobss-accounting-audit.cjs').auditOperations(query.docs.filter(item=>['purchase','sale','expense','allocation','refund','supplier-return','adjustment'].includes(item.data().kind))
      .map(item=>({...store.unpack(item.data().data,item.id),id:item.id})));
    const suppliers=new Map(),products=new Map(),months=new Map();
    const vendorSnapshot=await collection.where('kind','==','supplier').limit(501).get();
    if (vendorSnapshot.size>500) throw fail('Supplier analytics limit reached.',413);
    const vendors=new Map(vendorSnapshot.docs.map(item=>{const row=unpack(item);return [fingerprintText(row.name),row];}));
    const current=today();
    for (const row of records) {
      const month=row.date.slice(0,7);
      const summary=months.get(month) || {month,salesSen:0,cogsSen:0,directSen:0,expenseSen:0,refundSen:0,restockCostSen:0,supplierReturnLossSen:0,depreciationSen:0,taxSen:0};
      if (row.kind==='sale' && row.status==='confirmed') {
        summary.salesSen+=row.totalSen;summary.cogsSen+=row.costSen;summary.directSen+=row.directSen;
      }
      if (row.kind==='expense' && row.status==='approved' && row.classification==='operating') summary.expenseSen+=row.totalSen;
      if(row.kind==='refund'&&row.status==='confirmed'){summary.salesSen-=row.totalSen;summary.cogsSen-=row.restockCostSen;summary.refundSen+=row.totalSen;summary.restockCostSen+=row.restockCostSen;}
      if(row.kind==='supplier-return'&&row.status==='confirmed')summary.supplierReturnLossSen+=row.originalCostSen-row.totalSen;
      if(row.kind==='adjustment'&&row.status==='confirmed'){if(row.type==='depreciation')summary.depreciationSen+=row.totalSen;else if(row.type==='tax')summary.taxSen+=row.totalSen;}
      months.set(month,summary);
      if (row.kind!=='purchase' || row.status!=='approved') continue;
      const key=fingerprintText(row.party);
      const vendor=vendors.get(key);
      const item=suppliers.get(key) || {supplier:row.party,purchases:0,totalSen:0,paidSen:0,outstandingSen:0,overdueSen:0};
      const outstanding=Math.max(0,row.totalSen-(row.supplierCreditSen||0)-row.bankPaidSen);
      item.purchases++;item.totalSen+=row.totalSen;item.paidSen+=row.bankPaidSen;item.outstandingSen+=outstanding;
      if (vendor && datePlus(row.date,vendor.termsDays)<current) item.overdueSen+=outstanding;
      suppliers.set(key,item);
      for (const line of row.items) {
        const sku=fingerprintText(line.sku);
        const result=products.get(sku) || {sku:line.sku,quantity:0,costSen:0,minUnitSen:line.unitCostSen,maxUnitSen:line.unitCostSen,lastDate:'',lastUnitSen:0};
        result.quantity+=line.quantity;result.costSen+=line.quantity*line.unitCostSen;
        result.minUnitSen=Math.min(result.minUnitSen,line.unitCostSen);result.maxUnitSen=Math.max(result.maxUnitSen,line.unitCostSen);
        if (row.date>=result.lastDate) {result.lastDate=row.date;result.lastUnitSen=line.unitCostSen;}
        products.set(sku,result);
      }
    }
    return {range,audit,suppliers:[...suppliers.values()].sort((a,b)=>b.totalSen-a.totalSen),
      products:[...products.values()].map(row=>({...row,averageUnitSen:Math.round(row.costSen/row.quantity)})).sort((a,b)=>b.costSen-a.costSen),
      months:[...months.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(row=>{
        const netSen=row.salesSen-row.cogsSen-row.directSen-row.expenseSen-row.supplierReturnLossSen-row.depreciationSen;
        return {...row,grossSen:row.salesSen-row.cogsSen,netSen,afterTaxSen:netSen-row.taxSen};
      })};
  }

  async function dashboard() {
    const current=today(),within=datePlus(current,30);
    const [manual,warranty,orders,supplierPurchases,masters,backup]=await Promise.all([
      collection.where('kind','==','reminder').limit(501).get(),
      db.collection(COLLECTIONS.operations).where('kind','==','warranty').limit(5001).get(),
      collection.where('kind','==','po').limit(501).get(),
      db.collection(COLLECTIONS.operations).where('kind','==','purchase').limit(5001).get(),
      collection.where('kind','==','supplier').limit(501).get(),
      db.collection('azBusinessBackupRuns').orderBy('createdAt','desc').limit(1).get()
    ]);
    if (manual.size>500 || warranty.size>5000 || orders.size>500 || supplierPurchases.size>5000 || masters.size>500) {
      throw fail('Reminder dashboard exceeds its record limit. Review records by period.',413);
    }
    const warnings=manual.docs.map(unpack).filter(row=>row.status==='open' && row.date<=within);
    for (const item of warranty.docs) {
      const row=store.unpack(item.data().data,item.id);
      if (row.status==='active' && row.expires>=current && row.expires<=within) warnings.push({type:'warranty',title:row.sku,date:row.expires,targetId:item.id});
      if (['reported','in-service'].includes(row.status)) warnings.push({type:'rma',title:row.sku,date:current,targetId:item.id});
    }
    for (const item of orders.docs.map(unpack)) {
      if (item.status==='approved' && item.expectedDate && item.expectedDate<=within) warnings.push({type:'purchase-order',title:item.reference,date:item.expectedDate,targetId:item.id});
    }
    const vendors=new Map(masters.docs.map(item=>{const vendor=unpack(item);return [fingerprintText(vendor.name),vendor];}));
    for (const item of supplierPurchases.docs) {
      const row=store.unpack(item.data().data,item.id);
      const vendor=vendors.get(fingerprintText(row.party));
      const outstanding=Math.max(0,row.totalSen-(row.supplierCreditSen||0)-row.bankPaidSen);
      if (!vendor || row.status!=='approved' || !outstanding) continue;
      const due=datePlus(row.date,vendor.termsDays);
      if (due<=within) warnings.push({type:'invoice-due',title:row.reference+' · '+row.party,date:due,targetId:item.id,outstandingSen:outstanding});
    }
    const last=backup.docs[0]?.data();
    if (last?.status==='failed') warnings.push({type:'backup',title:'Last backup failed',date:current});
    return {asOf:current,warnings:warnings.sort((a,b)=>a.date.localeCompare(b.date))};
  }
  async function ocr(input) {
    const id=checkId(input.id,uuid,'document ID');
    const row=(await db.collection(docs).doc(id).get()).data();
    if (row?.state!=='ready' || !row.receipt?.text) throw fail('Run receipt OCR and save the extracted text first.',409);
    const extracted=receiptFields.extract(row.receipt.text);
    const warnings=[];
    for (const field of ['supplier','reference','date','amount','currency']) {
      if (!extracted[field]) warnings.push('Review missing '+field+'.');
      else if (row.receipt[field] && extracted[field]!==row.receipt[field]) warnings.push('Saved '+field+' differs from extracted text.');
    }
    if (Number.isFinite(row.receipt.confidence) && row.receipt.confidence<85) warnings.push('OCR confidence below 85%. Compare with the original.');
    const matches=row.receipt.text.split(/\r?\n/).filter(line=>/^\s*(?:sub\s*total|tax|sst|discount|jumlah kecil|cukai|diskaun)\b/i.test(line));
    const evidence=matches.slice(0,20).map(line=>text(line,300));
    let ai=null;
    if (input.ai===true) {
      if (!aiReview) throw fail('AI OCR review is not configured.',503);
      ai=await aiReview(row.receipt.text);
    }
    return {documentId:id,saved:{supplier:row.receipt.supplier,reference:row.receipt.reference,date:row.receipt.date,
      amount:row.receipt.amount,currency:row.receipt.currency},extracted,evidence,warnings,ai};
  }
  return {list,get,importAttachment,supplier,asset,purchaseOrder,reviewOrder,reminder,completeReminder,invoiceDraft,noteDraft,consolidatedDraft,
    approveInvoice,reopenInvoice,discardAdvancedInvoice,validateTin,submitInvoice,refreshInvoice,analytics,dashboard,ocr,
    lookupReceipt:reference=>makeOperations(db,secret).receipt(reference)};
}
module.exports={makeErp,collectionName:name};
