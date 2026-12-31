'use strict';
// Read-only projection over the records already fetched for a report.
// Match the business keys used by the original posting functions.
const {fingerprintText}=require('./azobss-finance-model.cjs');
const confirmed=new Set(['sale','refund','supplier-return','adjustment','allocation']);
const approved=new Set(['purchase','expense']);
function identities(row){
  const keys=[];
  function add(type,...values){
    if(values.every(v=>typeof v==='string' && !/^(?:-|0|na|n\/a|null|undefined|none)?$/i.test(v.trim())))
      keys.push(JSON.stringify([row.kind,type,...values.map(v=>v.trim())]));
  }
  add('document',row.id);
  if(row.kind==='allocation') add('allocation',row.bankId,row.requestId);
  else add('request',row.requestId);
  switch(row.kind){
    case 'sale': add('sale',row.saleKey); add('receipt',row.receiptId); break;
    case 'purchase': add('supplier invoice',fingerprintText(row.party),fingerprintText(row.reference)); break;
    case 'refund': add('refund',row.saleId,fingerprintText(row.reference)); break;
    case 'supplier-return': add('return',row.purchaseId,fingerprintText(row.reference)); break;
    case 'adjustment':
      if(row.type==='depreciation') add('asset month',row.assetId,row.date?.slice(0,7));
      if(row.type==='tax') add('tax',row.date,fingerprintText(row.reference));
      break;
  }
  return keys;
}
function auditOperations(input){
  const rows=[],seen=new Map(),summary={excluded:0,duplicates:0,conflicts:0};
  // Stable order even if the database returns same-day documents in a different order.
  const sorted=input.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.id).localeCompare(String(b.id)));
  for(const row of sorted){
    if(!confirmed.has(row.kind)&&!approved.has(row.kind)){rows.push(row);continue;}
    if(row.status!==(approved.has(row.kind)?'approved':'confirmed')){
      summary.excluded++;
      // Pending documents are still needed for review counts and the document register.
      if(approved.has(row.kind)) rows.push(row);
      continue;
    }
    const keys=identities(row);
    const matches=new Set(keys.map(k=>seen.get(k)).filter(Boolean));
    if(matches.size){
      const [original]=matches;
      const conflict=matches.size>1 || ['date','type','classification','totalSen','costSen','directSen',
        'restockCostSen','originalCostSen','bankPaidSen','supplierCreditSen','saleId','purchaseId','assetId','saleKey','receiptId','party','reference']
        .some(k=>original[k]!==row[k]);
      if(conflict)summary.conflicts++;
      else summary.duplicates++;
      // Never let a conflicting row bridge two independent documents.
      continue;
    }
    keys.forEach(k=>seen.set(k,row));
    rows.push(row);
  }
  return {rows,summary};
}
module.exports={auditOperations};
