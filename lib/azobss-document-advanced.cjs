'use strict';

const {createHash}=require('node:crypto');
const collection='azBusinessDocuments';
const folderCollection='azBusinessDocumentFolders';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const normalize=value=>String(value??'').normalize('NFKD').replace(/\p{Mark}/gu,'').toLowerCase().replace(/[^\p{Letter}\p{Number}]+/gu,' ').trim();
const sortIndexId='_search-sort';
function sortFields(row){
  const number=row.receipt?.amount?Math.round(Number(row.receipt.amount)*100):null;
  return {searchTitleKey:normalize(row.title||row.originalName).slice(0,180),
    searchAmountSen:Number.isSafeInteger(number)&&number>=0?number:null};
}

// Scan bounded, stable Firestore cursor pages. Existing records need no backfill.
// Search compares the complete reviewed OCR text, not just prefix-indexed text.
function createAdvancedSearch({documentId,publicRecord,fail,now=Date.now}) {
  function inputText(value,max=100) {
    if (value===undefined || value==='') return '';
    if (typeof value!=='string' || value.length>max || /[\p{Cc}\p{Cf}]/u.test(value)) throw fail(400,'Invalid search filter.');
    return value.trim();
  }
  function date(value) {
    const text=inputText(value,10);
    if(text && (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text)) || new Date(text+'T00:00:00Z').toISOString().slice(0,10)!==text)) throw fail(400,'Invalid search date.');
    return text;
  }
  function amount(value) {
    const text=inputText(value,15);
    if(text && !/^\d{1,12}(?:\.\d{1,2})?$/.test(text)) throw fail(400,'Invalid amount filter.');
    return text ? Math.round(Number(text)*100) : null;
  }
  return async function advanced(db,input,findFolder) {
    if (!input || typeof input!=='object' || Array.isArray(input)) throw fail(400,'Invalid search filters.');
    const q=inputText(input.q,120), folder=inputText(input.folder,72);
    if(folder) await findFolder(folder);
    const view=input.view||'all';
    const order=input.order||'newest';
    if(!['all','favorite','archived','trashed','recent'].includes(view) || !['newest','oldest','name-asc','name-desc','amount-asc','amount-desc'].includes(order)) throw fail(400,'Invalid search view.');
    const from=date(input.from),to=date(input.to), min=amount(input.min),max=amount(input.max);
    if(from&&to&&from>to || min!==null&&max!==null&&min>max) throw fail(400,'Check the search range.');
    const fields=['supplier','customer','sku','serial','payment','paymentStatus','documentType','warrantyStatus','uploadedBy','type','ocrStatus'];
    const filters=Object.fromEntries(fields.map(key=>[key,inputText(input[key])]));
    if(filters.ocrStatus&&!['reviewed','pending'].includes(filters.ocrStatus)) throw fail(400,'Invalid OCR filter.');
    if(filters.warrantyStatus&&!['active','expiring','expired','unknown'].includes(filters.warrantyStatus))throw fail(400,'Invalid warranty status.');
    const terms=normalize(q).split(' ').filter(Boolean);
    const state=['archived','trashed'].includes(view)?view:'ready';
    const filterKey=createHash('sha256').update(JSON.stringify([q,folder,view,order,from,to,min,max,filters])).digest('hex').slice(0,24);
    const direction=order==='oldest'||order.endsWith('-asc')?'asc':'desc';
    const sortField=order.startsWith('name')?'searchTitleKey':order.startsWith('amount')?'searchAmountSen':'createdAtMs';
    if(sortField!=='createdAtMs'){
      const index=(await db.collection(folderCollection).doc(sortIndexId).get()).data();
      if(index?.version!==1||index.status!=='ready')throw fail(409,'Prepare the search sorting index before sorting by name or amount.');
    }
    let query=db.collection(collection).where('state','==',state);
    if(folder)query=query.where('folderId','==',folder);
    if(sortField==='searchAmountSen')query=query.where('searchAmountSen','>=',0);
    query=query.orderBy(sortField,direction).orderBy(documentId(),direction);
    if(input.cursor) {
      let parts;
      try{parts=JSON.parse(Buffer.from(String(input.cursor),'base64url').toString('utf8'));}catch{}
      if(!Array.isArray(parts)||parts.length!==3||parts[0]!==filterKey||!uuid.test(parts[2])||
        (sortField==='searchTitleKey'?typeof parts[1]!=='string'||parts[1].length>180:!Number.isSafeInteger(parts[1])||parts[1]<0))
        throw fail(400,'Search cursor no longer matches these filters.');
      query=query.startAfter(parts[1],parts[2]);
    }
    const rows=[];
    const suggestions=new Set();
    const maxRead=120;
    const docs=(await query.limit(maxRead+1).get()).docs;
    let consumed=0,last;
    for (const item of docs.slice(0,maxRead)) {
      last=item;consumed++;
      const row=item.data(), receipt=row.receipt||{}, details=receipt.details||{};
      const items=Array.isArray(details.items)?details.items:[];
      const text=String(receipt.text||'');
      const searchable=normalize([row.title,row.originalName,receipt.supplier,receipt.reference,receipt.date,receipt.amount,receipt.currency,
        ...(row.tags||[]),...Object.values(row.physical||{}),...Object.values(details).filter(value=>typeof value==='string'),
        ...items.flatMap(value=>Object.values(value)),text].join(' '));
      if(view==='favorite'&&!row.favorite || view==='recent'&&row.createdAtMs<now()-30*86400000)continue;
      if(terms.some(term=>!searchable.includes(term)))continue;
      const documentDate=receipt.date||new Date(row.createdAtMs+8*3600000).toISOString().slice(0,10);
      if(from&&documentDate<from || to&&documentDate>to)continue;
      const cents=receipt.amount?Math.round(Number(receipt.amount)*100):null;
      if(min!==null&&(cents===null||cents<min) || max!==null&&(cents===null||cents>max))continue;
      if(filters.ocrStatus==='reviewed'&&!row.receipt || filters.ocrStatus==='pending'&&row.receipt)continue;
      if(filters.type&&!normalize(row.contentType).includes(normalize(filters.type)))continue;
      if(filters.uploadedBy&&row.createdBy!==filters.uploadedBy)continue;
      const candidates={supplier:receipt.supplier,customer:details.customer,sku:items.map(value=>value.sku).join(' '),
        serial:items.map(value=>value.serial).join(' '),payment:details.paymentMethod,paymentStatus:details.paymentStatus,documentType:details.documentType};
      if(Object.entries(candidates).some(([key,value])=>filters[key]&&!normalize(value||text).includes(normalize(filters[key]))))continue;
      if(filters.warrantyStatus){
        const expiry=items.map(item=>item.warrantyExpiry).filter(Boolean);
        const current=new Date(now()+8*3600000).toISOString().slice(0,10);
        const soon=new Date(now()+8*3600000+30*86400000).toISOString().slice(0,10);
        const valid=filters.warrantyStatus==='unknown'?!expiry.length:expiry.some(value=>filters.warrantyStatus==='expired'?value<current:filters.warrantyStatus==='expiring'?value>=current&&value<=soon:value>=current);
        if(!valid)continue;
      }
      const phrase=q.split(/\s+/).find(word=>word.length>1&&text.toLowerCase().includes(word.toLowerCase()));
      const start=phrase?Math.max(0,text.toLowerCase().indexOf(phrase.toLowerCase())-45):0;
      const snippet=q?text.slice(start,start+180):'';
      if(receipt.supplier)suggestions.add(receipt.supplier);
      const strong=normalize([row.title,row.originalName,receipt.reference,receipt.supplier,...(row.tags||[])].join(' '));
      const relevance=terms.reduce((score,term)=>score+(strong.includes(term)?3:1),0);
      rows.push({...publicRecord(item.id,row),searchDetail:{date:documentDate,amountSen:cents,supplier:receipt.supplier||'',snippet,relevance}});
      if(rows.length===24)break;
    }
    const nextCursor=last&&docs.length>consumed?Buffer.from(JSON.stringify([filterKey,last.data()[sortField],last.id])).toString('base64url'):'';
    return {rows,nextCursor,suggestions:[...suggestions].slice(0,12),scanned:consumed,hasMore:Boolean(nextCursor)};
  };
}

module.exports={createAdvancedSearch,folderCollection,sortFields,sortIndexId};
