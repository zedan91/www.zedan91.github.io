'use strict';

const {cents,dateOnly,fail,fingerprintText,period,text}=require('./azobss-finance-model.cjs');
const {codec,COLLECTIONS,saleProjection}=require('./azobss-finance-service.cjs');

const collectionName=COLLECTIONS.operations;
const documentCollection='azBusinessDocuments';
const expenseClasses=['operating','asset','transfer','personal'];
const views=['purchase','expense','stock','sale','warranty','allocation'];
const requestIdPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const financeIdPattern=/^[a-f0-9]{64}$/;
const saleIdPattern=/^[A-Za-z0-9_-]{1,180}$/;
const maxRows=40;
const maxReportRows=5000;
const warrantyTransitions={
  active:['reported'], reported:['in-service','resolved','rejected'],
  'in-service':['resolved','rejected'], resolved:['reported'], rejected:['reported']
};

function required(value,label,max=180) {
  const result=text(value,max);
  if (!result) throw fail(label+' is required.');
  return result;
}

function checkId(value,pattern,label) {
  if (typeof value!=='string' || !pattern.test(value)) throw fail('Invalid '+label+'.');
  return value;
}

function integer(value,min,max,label) {
  const result=typeof value==='number' || /^\d+$/.test(value || '') ? Number(value) : NaN;
  if (!Number.isSafeInteger(result) || result<min || result>max) throw fail('Invalid '+label+'.');
  return result;
}

function money(value,label,min=1) {
  const result=cents(value,min===0) ?? 0;
  if (result<min) throw fail(label+(min ? ' must be greater than zero.' : ' cannot be negative.'));
  return result;
}

function sum(values) {
  const total=values.reduce((result,value)=>result+value,0);
  if (!Number.isSafeInteger(total)) throw fail('Total exceeds the supported range.');
  return total;
}

function rows(value,label,allowEmpty=false) {
  if (!Array.isArray(value) || (!allowEmpty && !value.length) || value.length>maxRows ||
      value.some(row=>!row || typeof row!=='object' || Array.isArray(row))) {
    throw fail('Provide '+(allowEmpty?'up to ':'1 to ')+maxRows+' '+label+'.');
  }
  return value;
}

function distinct(keys,label) {
  if (new Set(keys).size!==keys.length) throw fail('Duplicate '+label+'.');
}

function warrantyEnd(date,months) {
  const [year,month,day]=date.split('-').map(Number);
  const last=new Date(Date.UTC(year,month+months,0)).getUTCDate();
  return dateOnly(new Date(Date.UTC(year,month-1+months,Math.min(day,last))));
}

function saleDate(raw) {
  const ms=raw.saleDateMs ?? raw.saleAtMs ?? raw.paidAtMs ?? raw.createdAtMs;
  if (raw.saleDate) return dateOnly(raw.saleDate);
  if (Number.isFinite(ms) && ms>0) return dateOnly(new Date(ms+8*3600*1000));
  const timestamp=raw.saleAt ?? raw.paidAt ?? raw.createdAt;
  if (typeof timestamp?.toMillis==='function') return dateOnly(new Date(timestamp.toMillis()+8*3600*1000));
  if (typeof timestamp==='string') return dateOnly(timestamp);
  throw fail('The sales receipt needs a valid sale date.',409);
}

function makeOperations(db,secret) {
  if (!db) throw fail('Finance database is unavailable.',503);
  const store=codec(secret);
  const operations=db.collection(collectionName);
  const documents=db.collection(documentCollection);
  const finance=key=>db.collection(COLLECTIONS[key]);
  const operation=(id)=>operations.doc(checkId(id,financeIdPattern,'record ID'));
  const read=snapshot=>snapshot.exists ? {id:snapshot.id,...store.unpack(snapshot.data().data,snapshot.id)} : null;
  const payload=(ref,value)=>{
    const {id,...record}=value;
    return {kind:record.kind,date:record.date,data:store.pack(record,ref.id)};
  };
  const create=(tx,ref,value)=>tx.create(ref,payload(ref,value));
  const save=(tx,ref,value)=>tx.set(ref,payload(ref,value));

  function audit(tx,identity,type,target,details={}) {
    const ref=finance('audit').doc();
    const actor=text(identity.uid || identity.email || identity.username,180);
    tx.create(ref,{ms:Date.now(),data:store.pack({actor,type,target,...details},ref.id)});
  }

  async function evidence(tx,id,exclusive=false) {
    if (!id) return {document:null,claim:null};
    checkId(id,requestIdPattern,'Document Manager ID');
    const claim=exclusive ? operations.doc(store.id('document-claim',id)) : null;
    const [file,taken]=await tx.getAll(documents.doc(id),...(claim?[claim]:[]));
    const record=file.data();
    if (record?.state!=='ready') throw fail('Choose an available file from Document Manager.',404);
    if (taken?.exists) throw fail('This document already backs a purchase or expense.',409);
    return {document:{id,title:text(record.title,180)},claim};
  }

  function checkReplay(snapshot,key) {
    const existing=read(snapshot);
    if (!existing) return null;
    if (existing.requestId!==key) throw fail('This business record already exists.',409);
    return existing;
  }

  async function purchaseOrExpense(kind,input,identity) {
    const requestId=checkId(input.requestId,requestIdPattern,'request ID');
    const date=dateOnly(input.date);
    const party=required(input.party,kind==='purchase'?'Supplier':'Payee');
    const reference=kind==='purchase' ? required(input.reference,'Supplier invoice number') : text(input.reference,180);
    const ref=operations.doc(kind==='purchase'
      ? store.id('purchase',fingerprintText(party),fingerprintText(reference))
      : store.id('expense',requestId));
    let record={kind,date,party,reference,requestId,status:'pending',bankPaidSen:0,notes:text(input.notes,600)};
    if (kind==='purchase') {
      const items=rows(input.lines,'purchase lines').map(line=>{
        const quantity=integer(line.quantity,1,10000,'quantity');
        const serial=text(line.serial,120);
        if (serial && quantity!==1) throw fail('Use one line per serial number.');
        return {sku:required(line.sku,'Item or SKU'),quantity,unitCostSen:money(required(line.unitCost,'Unit cost'),'Unit cost',0),serial,
          warrantyMonths:integer(line.warrantyMonths || 0,0,120,'supplier warranty months')};
      });
      distinct(items.filter(item=>item.serial).map(item=>fingerprintText(item.serial)),'serial numbers');
      record={...record,items,totalSen:sum(items.map(item=>item.quantity*item.unitCostSen))};
    } else {
      if (!expenseClasses.includes(input.classification)) throw fail('Choose an expense classification.');
      record={...record,classification:input.classification,totalSen:money(input.amount,'Expense amount')};
    }
    return db.runTransaction(async tx=>{
      const previous=checkReplay(await tx.get(ref),requestId);
      if (previous) return previous;
      const attachment=await evidence(tx,input.documentId,true);
      const value={...record,document:attachment.document};
      create(tx,ref,value);
      if (attachment.claim) create(tx,attachment.claim,{kind:'evidence',date,target:ref.id});
      audit(tx,identity,kind+'-create',ref.id);
      return {id:ref.id,...value};
    });
  }

  async function review(input,identity) {
    const ref=operation(input.id);
    const status=input.status;
    if (!['approved','rejected'].includes(status)) throw fail('Choose approve or reject.');
    return db.runTransaction(async tx=>{
      const current=read(await tx.get(ref));
      if (!current || !['purchase','expense'].includes(current.kind)) throw fail('Record not found.',404);
      if (current.status===status) return current;
      if (current.status!=='pending') throw fail('This record has already been reviewed.',409);
      const newStock=status==='approved' && current.kind==='purchase' ? current.items : [];
      const serials=newStock.filter(item=>item.serial).map(item=>operations.doc(store.id('serial',fingerprintText(item.serial))));
      if (serials.length && (await tx.getAll(...serials)).some(item=>item.exists)) {
        throw fail('A serial number is already registered in stock.',409);
      }
      if (status==='approved' && current.document) await evidence(tx,current.document.id);
      newStock.forEach((item,index)=>{
        const lot=operations.doc(store.id('stock',ref.id,index));
        create(tx,lot,{...item,kind:'stock',date:current.date,available:item.quantity,purchaseId:ref.id,
          party:current.party,reference:current.reference,document:current.document,
          supplierWarrantyUntil:item.warrantyMonths?warrantyEnd(current.date,item.warrantyMonths):null});
        if (item.serial) create(tx,operations.doc(store.id('serial',fingerprintText(item.serial))),
          {kind:'serial',date:current.date,lotId:lot.id});
      });
      const record={...current,status};
      save(tx,ref,record);
      if (status==='rejected' && current.document) tx.delete(operations.doc(store.id('document-claim',current.document.id)));
      audit(tx,identity,current.kind+'-'+status,ref.id);
      return record;
    });
  }

  async function receipt(input) {
    const value=required(input,'Sales receipt number or ID');
    const sales=db.collection('receipts');
    const results=await Promise.all([
      saleIdPattern.test(value) ? sales.doc(value).get() : null,
      ...['receiptNo','invoiceNo','documentNo'].map(field=>sales.where(field,'==',value).limit(5).get())
    ]);
    const [direct,...matches]=results;
    const candidates=new Map();
    for (const doc of [...(direct?.exists?[direct]:[]),...matches.flatMap(match=>match.docs)]) {
      const projection=saleProjection(doc,'receipts');
      if (projection) candidates.set(projection.key,{id:doc.id,...projection,date:saleDate(doc.data())});
    }
    if (!candidates.size) throw fail('No paid Sales & Receipts record matches this number.',404);
    if (candidates.size!==1) throw fail('More than one receipt matches. Use its exact record ID.',409);
    if (direct?.exists) {
      const projection=saleProjection(direct,'receipts');
      if (projection) return {...projection,id:direct.id,date:saleDate(direct.data())};
    }
    return [...candidates.values()][0];
  }

  async function registerSale(input,identity) {
    const requestId=checkId(input.requestId,requestIdPattern,'request ID');
    const receiptId=checkId(input.receiptId,saleIdPattern,'sales receipt ID');
    const requestLines=rows(input.lines,'stock lines',true);
    if (!requestLines.length && input.useReceiptCost!==true) {
      throw fail('Select stock lots or confirm that recorded receipt costs should be used.');
    }
    const lines=requestLines.map(line=>({id:checkId(line.id,financeIdPattern,'stock lot ID'),
      quantity:integer(line.quantity,1,10000,'quantity')}));
    distinct(lines.map(line=>line.id),'stock lots');
    return db.runTransaction(async tx=>{
      const canonical=await tx.get(db.collection('receipts').doc(receiptId));
      const sale=canonical.exists ? saleProjection(canonical,'receipts') : null;
      if (!sale) throw fail('Select a paid Sales & Receipts record.',404);
      const ref=operations.doc(store.id('sale-review',sale.key));
      const referenceLock=operations.doc(store.id('sale-receipt',fingerprintText(sale.document)));
      const lotRefs=lines.map(line=>operation(line.id));
      const [saved,claim,...stock]=await tx.getAll(ref,referenceLock,...lotRefs);
      const previous=checkReplay(saved,requestId);
      if (previous) return previous;
      if (claim.exists) throw fail('This sales receipt is already registered.',409);
      const raw=canonical.data();
      const date=saleDate(raw);
      const items=stock.map((snapshot,index)=>{
        const item=read(snapshot);
        const quantity=lines[index].quantity;
        if (item?.kind!=='stock' || item.available<quantity || item.date>date) {
          throw fail('The lot has insufficient stock or its purchase date is after the sale.',409);
        }
        return {...item,quantity};
      });
      if (!items.length && (raw.productCost===undefined || raw.productCost===null || raw.productCost==='')) {
        throw fail('The receipt needs a recorded product cost, including an explicit zero for services.',409);
      }
      const costSen=items.length ? sum(items.map(item=>item.quantity*item.unitCostSen))
        : money(raw.productCost,'Recorded product cost',0);
      const directSen=sum(['paymentFee','commission','shippingCost','otherCost'].map(key=>money(raw[key],'Direct sale cost',0)));
      const record={kind:'sale',date,requestId,status:'confirmed',reference:sale.document,
        saleKey:sale.key,receiptId,totalSen:sale.amountSen,costSen,directSen,bankPaidSen:0,
        items:items.map(({id,sku,quantity,serial,unitCostSen,purchaseId})=>({lotId:id,sku,quantity,serial,unitCostSen,purchaseId}))};
      items.forEach((item,index)=>save(tx,lotRefs[index],{...read(stock[index]),available:item.available-item.quantity}));
      create(tx,ref,record);
      create(tx,referenceLock,{kind:'sale-claim',date,target:ref.id});
      audit(tx,identity,'sale-register',ref.id);
      return {id:ref.id,...record};
    });
  }

  async function warranty(input,identity) {
    const id=operation(input.saleId);
    const lotId=checkId(input.lotId,financeIdPattern,'stock lot ID');
    const slot=integer(input.unit || 1,1,10000,'sold unit number');
    const months=integer(input.months,1,120,'warranty months');
    return db.runTransaction(async tx=>{
      const ref=operations.doc(store.id('warranty',id.id,lotId,slot));
      const [saleDoc,lotDoc,saved]=await tx.getAll(id,operation(lotId),ref);
      const sale=read(saleDoc);
      const lot=read(lotDoc);
      const item=sale?.items?.find(line=>line.lotId===lotId);
      if (sale?.kind!=='sale' || lot?.kind!=='stock' || !item || slot>item.quantity) {
        throw fail('Select a unit issued to the sales receipt.',404);
      }
      if (saved.exists) throw fail('This sold unit already has a warranty record.',409);
      const {document}=await evidence(tx,input.documentId);
      const value={kind:'warranty',date:sale.date,expires:warrantyEnd(sale.date,months),status:'active',
        saleId:id.id,lotId,unit:slot,sku:item.sku,serial:item.serial,reference:sale.reference,
        purchaseId:lot.purchaseId,supplier:lot.party,supplierReference:lot.reference,
        supplierWarrantyUntil:lot.supplierWarrantyUntil,document};
      create(tx,ref,value);
      audit(tx,identity,'warranty-create',ref.id);
      return {id:ref.id,...value};
    });
  }

  async function updateWarranty(input,identity) {
    const ref=operation(input.id);
    return db.runTransaction(async tx=>{
      const previous=read(await tx.get(ref));
      if (previous?.kind!=='warranty') throw fail('Warranty not found.',404);
      if (!warrantyTransitions[previous.status].includes(input.status)) throw fail('Invalid warranty status transition.',409);
      const claimNote=required(input.notes,'Warranty claim note',600);
      const record={...previous,status:input.status,claimNote,rmaReference:text(input.reference,180) || previous.rmaReference || ''};
      save(tx,ref,record);
      audit(tx,identity,'warranty-update',ref.id,{from:previous.status,to:record.status,claimNote,rmaReference:record.rmaReference});
      return record;
    });
  }

  function bankOriginal(snapshot) {
    if (!snapshot.exists) throw fail('Bank transaction not found. Import its statement first.',404);
    return store.unpack(snapshot.data().original,snapshot.id+':original');
  }

  async function bankEntry(value) {
    const id=checkId(value,financeIdPattern,'bank transaction ID');
    const balance=operations.doc(store.id('bank-balance',id));
    const [snapshot,saved]=await db.getAll(finance('entries').doc(id),balance);
    const entry=bankOriginal(snapshot);
    const allocatedSen=read(saved)?.allocatedSen || 0;
    return {id,date:entry.date,reference:entry.reference,description:entry.description,amountSen:entry.amountSen,
      availableSen:Math.abs(entry.amountSen)-allocatedSen,allocatedSen,legacyMatch:!!snapshot.data().sale};
  }

  async function suggestions(value) {
    const entry=await bankEntry(value);
    const center=Date.parse(entry.date+'T00:00:00Z');
    const from=dateOnly(new Date(center-14*86400000));
    const to=dateOnly(new Date(center+14*86400000));
    const result=await operations.where('date','>=',from).where('date','<=',to).limit(maxReportRows+1).get();
    if (result.size>maxReportRows) return {entry,matches:[]};
    const credit=entry.amountSen>0;
    const matches=[];
    for (const doc of result.docs) {
      const {kind}=doc.data();
      if (credit ? kind!=='sale' : !['purchase','expense'].includes(kind)) continue;
      const row=read(doc);
      if (!credit && row.status!=='approved') continue;
      const remaining=row.totalSen-row.bankPaidSen;
      if (remaining<=0 || entry.availableSen<=0) continue;
      const reference=fingerprintText(row.reference);
      const referenceMatch=Boolean(reference && reference===fingerprintText(entry.reference));
      const amountMatch=remaining===entry.availableSen;
      if (amountMatch || referenceMatch) matches.push({id:row.id,reference:row.reference,date:row.date,
        party:row.party || '',remainingSen:remaining,referenceMatch,amountMatch});
    }
    matches.sort((left,right)=>Number(right.referenceMatch)-Number(left.referenceMatch) ||
      Number(right.amountMatch)-Number(left.amountMatch) ||
      Math.abs(Date.parse(left.date)-center)-Math.abs(Date.parse(right.date)-center));
    return {entry,matches:matches.slice(0,20)};
  }

  async function allocate(input,identity) {
    const bankId=checkId(input.bankId,financeIdPattern,'bank transaction ID');
    const requestId=checkId(input.requestId,requestIdPattern,'request ID');
    const bankRef=finance('entries').doc(bankId);
    const balance=operations.doc(store.id('bank-balance',bankId));
    const ref=operations.doc(store.id('bank-allocation',bankId,requestId));
    const lines=rows(input.lines,'allocations').map(line=>({
      id:checkId(line.id,financeIdPattern,'target record ID'),amountSen:money(line.amount,'Allocation')
    }));
    distinct(lines.map(line=>line.id),'allocation target records');
    const totalSen=sum(lines.map(line=>line.amountSen));
    const targetRefs=lines.map(line=>operation(line.id));
    return db.runTransaction(async tx=>{
      const [bank,balanceDoc,existing,...targets]=await tx.getAll(bankRef,balance,ref,...targetRefs);
      const previous=checkReplay(existing,requestId);
      if (previous) return previous;
      const original=bankOriginal(bank);
      const legacy=bank.data().sale ? store.unpack(bank.data().sale,bankId+':sale') : null;
      const allocatedSen=(read(balanceDoc)?.allocatedSen || 0)+totalSen;
      if (allocatedSen>Math.abs(original.amountSen)) throw fail('Allocation exceeds the remaining bank amount.',409);
      const credit=original.amountSen>0;
      const records=targets.map((snapshot,index)=>{
        const target=read(snapshot);
        const valid=credit ? target?.kind==='sale' : ['purchase','expense'].includes(target?.kind) && target.status==='approved';
        if (!valid) throw fail(credit?'Select a registered sale for a bank credit.':'Select an approved purchase or expense for a bank debit.',409);
        const bankPaidSen=target.bankPaidSen+lines[index].amountSen;
        if (bankPaidSen>target.totalSen) throw fail('Allocation exceeds the outstanding document balance.',409);
        return {...target,bankPaidSen};
      });
      if (legacy && (records.length!==1 || records[0].saleKey!==legacy.key || totalSen!==original.amountSen ||
          records[0].bankPaidSen!==totalSen)) throw fail('This credit is already linked to a sales receipt in the bank ledger.',409);
      const saleLocks=credit ? records.map(record=>finance('links').doc(store.id('sale',record.saleKey))) : [];
      const locks=saleLocks.length ? await tx.getAll(...saleLocks) : [];
      locks.forEach(lock=>{
        if (!lock.exists) return;
        const link=store.unpack(lock.data().data,lock.id);
        if (!link.operations && (!legacy || link.entry!==bankId)) {
          throw fail('This receipt is already matched to another bank transaction.',409);
        }
      });
      locks.forEach((lock,index)=>{
        if (!lock.exists) tx.create(saleLocks[index],{data:store.pack({operations:true},lock.id)});
      });
      tx.update(bankRef,{operationAllocation:credit,operationsAllocatedSen:allocatedSen});
      records.forEach((record,index)=>save(tx,targetRefs[index],record));
      save(tx,balance,{kind:'bank-balance',date:original.date,allocatedSen});
      const value={kind:'allocation',date:original.date,requestId,bankId,totalSen,status:'confirmed',
        reference:original.reference,direction:credit?'credit':'debit',
        lines:lines.map((line,index)=>({...line,reference:records[index].reference,kind:records[index].kind}))};
      create(tx,ref,value);
      audit(tx,identity,'bank-allocation',ref.id);
      return {id:ref.id,...value};
    });
  }

  async function voidAllocation(input,identity) {
    const ref=operation(input.id);
    const reason=required(input.reason,'Reason for reversing the allocation',600);
    return db.runTransaction(async tx=>{
      const record=read(await tx.get(ref));
      if (record?.kind!=='allocation') throw fail('Allocation not found.',404);
      if (record.status==='voided') return record;
      const bankRef=finance('entries').doc(record.bankId);
      const balanceRef=operations.doc(store.id('bank-balance',record.bankId));
      const targetRefs=record.lines.map(line=>operation(line.id));
      const [bank,balance,...targets]=await tx.getAll(bankRef,balanceRef,...targetRefs);
      const available=read(balance)?.allocatedSen;
      if (!bank.exists || !Number.isSafeInteger(available) || available<record.totalSen) {
        throw fail('The bank balance could not be verified.',409);
      }
      const updated=targets.map((snapshot,index)=>{
        const row=read(snapshot);
        const amount=record.lines[index].amountSen;
        if (!row || row.bankPaidSen<amount) throw fail('The document balance could not be verified.',409);
        return {...row,bankPaidSen:row.bankPaidSen-amount};
      });
      const released=updated.filter(row=>row.kind==='sale' && row.bankPaidSen===0)
        .map(row=>finance('links').doc(store.id('sale',row.saleKey)));
      const claims=released.length ? await tx.getAll(...released) : [];
      for (const claim of claims) {
        if (claim.exists && store.unpack(claim.data().data,claim.id).operations) tx.delete(claim.ref);
      }
      const allocatedSen=available-record.totalSen;
      tx.update(bankRef,{operationAllocation:record.direction==='credit' && allocatedSen>0,operationsAllocatedSen:allocatedSen});
      save(tx,balanceRef,{kind:'bank-balance',date:record.date,allocatedSen});
      updated.forEach((row,index)=>save(tx,targetRefs[index],row));
      const voided={...record,status:'voided',reason};
      save(tx,ref,voided);
      audit(tx,identity,'bank-allocation-void',ref.id,{reason});
      return voided;
    });
  }

  async function list(kind,after) {
    if (!views.includes(kind)) throw fail('Choose a record type.');
    let query=operations.where('kind','==',kind).orderBy('__name__');
    if (after) query=query.startAfter(operation(after));
    const snapshot=await query.limit(101).get();
    const records=snapshot.docs.slice(0,100).map(read);
    return {records,next:snapshot.size>100?records.at(-1).id:null};
  }

  async function report(input) {
    const range=period(input);
    const result=await operations.where('date','>=',range.from).where('date','<=',range.to).limit(maxReportRows+1).get();
    if (result.size>maxReportRows) throw fail('Choose a shorter period for the profit review.',409);
    const sales=[];
    const expenses=[];
    const allocations=[];
    for (const doc of result.docs) {
      const {kind}=doc.data();
      if (kind==='sale') sales.push(read(doc));
      if (kind==='expense') expenses.push(read(doc));
      if (kind==='allocation') {
        const allocation=read(doc);
        if (allocation.status!=='voided') allocations.push(allocation);
      }
    }
    const operating=expenses.filter(row=>row.status==='approved' && row.classification==='operating');
    const revenueSen=sum(sales.map(row=>row.totalSen));
    const cogsSen=sum(sales.map(row=>row.costSen));
    const directSen=sum(sales.map(row=>row.directSen));
    const operatingSen=sum(operating.map(row=>row.totalSen));
    const grossSen=revenueSen-cogsSen;
    return {range,salesCount:sales.length,expenseCount:operating.length,
      pendingExpenseCount:expenses.filter(row=>row.status==='pending').length,
      allocationCount:allocations.length,allocatedSen:sum(allocations.map(row=>row.totalSen)),
      revenueSen,cogsSen,directSen,operatingSen,grossSen,netSen:grossSen-directSen-operatingSen};
  }

  return {list,report,receipt,bankEntry,suggestions,review,registerSale,warranty,updateWarranty,allocate,voidAllocation,
    purchase:(input,identity)=>purchaseOrExpense('purchase',input,identity),
    expense:(input,identity)=>purchaseOrExpense('expense',input,identity)};
}

module.exports={collectionName,makeOperations,warrantyEnd};
