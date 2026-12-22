'use strict';

const {createHash} = require('node:crypto');
const docs = 'azBusinessDocuments';
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const categoryRules = [
  ['company',/\b(?:suruhanjaya syarikat malaysia|companies commission of malaysia|ssm|business registration|pendaftaran perniagaan)\b/,'Company registration'],
  ['bank',/\b(?:bank statement|penyata bank|statement of account|penyata akaun|proof of transfer|bukti pindahan|transaction advice)\b/,'Bank statement or transfer evidence'],
  ['warranty',/\b(?:rma|return merchandise authori[sz]ation|tuntutan waranti|warranty claim|warranty certificate)\b/,'Warranty or RMA reference'],
  ['tax',/\b(?:lhdn|hasil dalam negeri|tax return|borang cukai|tax assessment|notis taksiran)\b/,'Tax document reference'],
  ['service',/\b(?:service note|repair report|service booking|laporan pembaikan|nota servis|tempahan servis)\b/,'Service or repair reference'],
  ['contracts',/\b(?:rental agreement|lease agreement|service agreement|perjanjian sewa|perjanjian perkhidmatan)\b/,'Agreement heading'],
  ['quotations',/\b(?:purchase order|quotation|sebut harga|pesanan belian)\b/,'Quotation or purchase order heading'],
  ['expenses',/\b(?:office supplies|stationery|peralatan pejabat|alat tulis|utility bill|bil utiliti|parking receipt|resit parkir|fuel receipt|resit minyak)\b/,'Business expense description']
];
const relatedSources = {
  document:{collection:docs,fields:[]},
  sales:{collection:'receipts',fields:['documentNo','invoiceNo','receiptNo','quotationNo','paymentReference']},
  order:{collection:'purchaseLogs',fields:['orderId','paymentOrderId','invoiceNo','receiptNo','billCode','paymentReference']},
  service:{collection:'serviceBookings',fields:['bookingId','bookingNo','bookingReference','reference','invoiceNo','receiptNo']}
};

function normal(value) {
  return String(value || '').normalize('NFKD').replace(/\p{Mark}/gu,'').toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu,' ').trim();
}

function categoryFor(row,receipt = row.receipt) {
  const supplier = normal(receipt?.supplier);
  const heading = normal([row.originalName,row.title,(receipt?.text || '').split('\n').slice(0,6).join(' ')].join(' '));
  const full = normal([heading,receipt?.text || ''].join(' '));
  const invoice = /\b(?:invoice|invois|receipt|resit|nota kredit|credit note)\b/;
  // Supplier, company and document headings take precedence over item descriptions.
  if (/^(?:azobss|azobss enterprise)$/.test(supplier) && invoice.test(heading)) {
    return {id:'sales',reason:'AZOBSS is the issuer of this invoice or receipt.'};
  }
  if (/\b(?:viewnet|view net|ingram micro|sns network|vstecs)\b/.test(supplier) && invoice.test(heading)) {
    return {id:'supplier',reason:'A known supplier is the issuer of this invoice or receipt.'};
  }
  for (const [id,pattern,reason] of categoryRules) {
    if (pattern.test(id === 'expenses' ? full : heading)) return {id,reason:reason+'.'};
  }
  if (invoice.test(heading) && /\b(?:distributor|wholesale|stock purchase|pembekal komputer|pembelian stok)\b/.test(full)) {
    return {id:'supplier',reason:'The document describes a stock purchase.'};
  }
  return null;
}

const fingerprint = values => createHash('sha256').update(JSON.stringify(values)).digest('hex');
const refKey = value => normal(value).replace(/\s/g,'');
function receiptKeys(receipt) {
  const supplier = normal(receipt?.supplier);
  const reference = refKey(receipt?.reference);
  if (!supplier) return [];
  const keys = [];
  if (reference.length >= 3) keys.push(fingerprint(['reference',supplier,reference]));
  if (receipt.date && receipt.amount && receipt.currency) {
    keys.push(fingerprint(['details',supplier,receipt.date,receipt.currency,receipt.amount]));
  }
  return keys;
}

function similarity(left,right) {
  const words = text => new Set(normal(text).split(' ').filter(word => word.length >= 3).slice(0,2000));
  const a=words(left), b=words(right);
  if (a.size < 8 || b.size < 8) return 0;
  let common=0;
  for (const word of a) if (b.has(word)) common++;
  return common/(a.size+b.size-common);
}

function textKeys(text){
  const words=normal(text).split(' ').filter(Boolean).slice(0,2000);
  if(words.length<12)return [];
  const hashes=new Set();
  for(let i=0;i+2<words.length;i++)hashes.add(fingerprint(words.slice(i,i+3)).slice(0,16));
  return [...hashes].sort().slice(0,12);
}
async function imageFingerprint(bytes,contentType){
  if(!['image/jpeg','image/png','image/webp'].includes(contentType))return null;
  try{
    const pixels=await require('sharp')(bytes,{limitInputPixels:24_000_000}).rotate().resize(9,8,{fit:'fill'}).greyscale().raw().toBuffer();
    if(pixels.length!==72)return null;
    const mean=Math.round(pixels.reduce((sum,value)=>sum+value,0)/72);
    const variance=pixels.reduce((sum,value)=>sum+(value-mean)**2,0)/72;
    if(variance<100)return null;
    let bits=0n;for(let y=0;y<8;y++)for(let x=0;x<8;x++)bits=(bits<<1n)|BigInt(pixels[y*9+x]>pixels[y*9+x+1]);
    const hash=bits.toString(16).padStart(16,'0');
    return {imageHash:hash,imageMean:mean,imageMatchKeys:Array.from({length:8},(_,i)=>i+':'+hash.slice(i*2,i*2+2))};
  }catch{return null;}
}
function imageDistance(left,right){
  if(!/^[a-f0-9]{16}$/.test(left.imageHash||'')||!/^[a-f0-9]{16}$/.test(right.imageHash||'')||Math.abs(left.imageMean-right.imageMean)>45)return Infinity;
  let value=BigInt('0x'+left.imageHash)^BigInt('0x'+right.imageHash),distance=0;
  while(value){distance++;value&=value-1n;}
  return distance;
}

function matchDuplicate(left,right) {
  if (left.sha256 && left.sha256 === right.sha256) return {level:'same-file',reason:'The original file bytes match exactly.'};
  const a=left.receipt, b=right.receipt;
  // Conflicting reviewed identifiers override visual/template similarity.
  const conflicting=a&&b&&((a.reference&&b.reference&&refKey(a.reference)!==refKey(b.reference))||
    (a.supplier&&b.supplier&&normal(a.supplier)!==normal(b.supplier))||
    (a.date&&b.date&&a.date!==b.date)||(a.amount&&b.amount&&a.amount!==b.amount));
  if(!conflicting&&imageDistance(left,right)<=7)return {level:'possible',reason:'The original images have a similar visual fingerprint. Compare before treating them as duplicates.'};
  if(!conflicting&&a?.text&&b?.text&&similarity(a.text,b.text)>=.92&&textKeys(a.text).length>=8)
    return {level:'possible',reason:'The reviewed OCR texts are highly similar. Confirm the document references.'};
  if (!a || !b || !normal(a.supplier) || normal(a.supplier) !== normal(b.supplier)) return null;
  const ar=refKey(a.reference), br=refKey(b.reference);
  if (ar && br && ar !== br) return null;
  if (ar.length >= 3 && ar === br) {
    if (a.date && b.date && a.date !== b.date) return null;
    if (a.amount && b.amount && (a.amount !== b.amount || (a.currency && b.currency && a.currency !== b.currency))) return null;
    return {level:'possible',reason:'The supplier and receipt number match.'};
  }
  if (a.date && a.date === b.date && a.amount && a.amount === b.amount && a.currency && a.currency === b.currency &&
      similarity(a.text,b.text) >= .72) {
    return {level:'possible',reason:'Supplier, date and total match, with similar OCR text.'};
  }
  return null;
}

function validTarget(type,id) {
  return Object.hasOwn(relatedSources,type) && typeof id === 'string' && idPattern.test(id) && id !== '.' && id !== '..';
}

function hiddenOrder(id,row) {
  if (row.adminTest || row.isAdminTest || row.isAdminTestPayment || row.testPayment || row.isTestPayment ||
      row.hiddenFromSalesReceipts || row.autoDuplicateSuperseded || row.checkoutCreateFailed ||
      row.cancelReason === 'duplicate-auto-checkout-paid') return true;
  const searchable = [id,row.orderId,row.billCode,row.paymentReference,row.source,row.productId,row.productName].join(' ');
  if (/(?:^|[^a-z0-9])(?:admin[-_ ]?test|pabmtest)[^a-z0-9]|jupem document test purchase/i.test(searchable)) return true;
  const publicCheckout = row.publicPaPurchase === true || /^public-pa(?:-|$)/i.test(String(row.source || row.paymentSource || '')) ||
    /^public-pa-rm\d+$/i.test(String(row.productId || ''));
  return publicCheckout && row.paid !== true &&
    !/^(?:paid|success|completed|settled|refunded)$/i.test(String(row.status || row.paymentStatus || ''));
}

function summarizeTarget(type,id,row) {
  if (!row) return null;
  if (type === 'document') {
    if (row.state !== 'ready') return null;
    return {type,id,label:row.title,document:{
      id,title:row.title,originalName:row.originalName,folderId:row.folderId,size:row.size,
      contentType:row.contentType,createdAtMs:row.createdAtMs,...(row.receiptName && {receiptName:row.receiptName})
    }};
  }
  if (type === 'sales' && row.source !== 'admin-manual-sale') return null;
  if (type === 'order' && hiddenOrder(id,row)) return null;
  const kind = type === 'sales' ? 'Sales & Receipts' : type === 'order' ? 'Website order' : 'Service booking';
  const reference = String(row.documentNo || row.receiptNo || row.invoiceNo || row.quotationNo ||
    row.bookingNo || row.bookingReference || row.reference || row.orderId || row.billCode || id).slice(0,120);
  const numericTotal = row.gross ?? row.totalAmount ?? row.amount ?? row.finalPrice;
  const amount = numericTotal !== '' && numericTotal != null && Number.isFinite(Number(numericTotal)) ? Number(numericTotal) : null;
  return {type,id,label:reference,kind,status:String(row.status || row.paymentStatus || '').slice(0,45),amount};
}

async function hashes(db,hash,skip) {
  const results = await db.collection(docs).where('sha256','==',hash).limit(24).get();
  return results.docs.filter(doc=>doc.id!==skip && doc.data().state==='ready');
}

async function duplicates(db,id,row) {
  const exact = hashPattern.test(row.sha256 || '') ? hashes(db,row.sha256,id) : Promise.resolve([]);
  const queries = [exact];
  const keys = receiptKeys(row.receipt);
  if(row.imageMatchKeys?.length)queries.push(db.collection(docs).where('imageMatchKeys','array-contains-any',row.imageMatchKeys).limit(45).get().then(result=>result.docs));
  const tokens=row.textMatchKeys||textKeys(row.receipt?.text);
  if(tokens.length)queries.push(db.collection(docs).where('textMatchKeys','array-contains-any',tokens).limit(45).get().then(result=>result.docs));
  if (keys.length) {
    const base = db.collection(docs);
    queries.push(base.where('receiptMatchKeys','array-contains-any',keys).limit(24).get().then(result=>result.docs));
    if (row.receipt.reference) {
      queries.push(base.where('receipt.reference','==',row.receipt.reference).limit(16).get().then(result=>result.docs));
    } else if (row.receipt.date) {
      queries.push(base.where('receipt.date','==',row.receipt.date).limit(16).get().then(result=>result.docs));
    }
  }
  const output = new Map();
  for (const batch of await Promise.all(queries)) {
    for (const doc of batch) {
      if (doc.id===id || output.has(doc.id)) continue;
      const data=doc.data();
      if (data.state!=='ready') continue;
      const match=matchDuplicate(row,data);
      if (match) output.set(doc.id,{...match,...summarizeTarget('document',doc.id,data)});
    }
  }
  return [...output.values()].slice(0,12);
}

async function searchTargets(db,type,lookup,listDocuments) {
  if (type === 'document') {
    const {rows} = await listDocuments({q:lookup});
    return rows.slice(0,12).map(document=>({type,id:document.id,label:document.title,document}));
  }
  const {collection,fields} = relatedSources[type];
  const source = db.collection(collection);
  const values = [...new Set([lookup,lookup.toUpperCase()])];
  const jobs = fields.map(async field => (await source.where(field,'in',values).limit(8).get()).docs);
  if (idPattern.test(lookup)) jobs.push(source.doc(lookup).get().then(doc=>doc.exists ? [doc] : []));
  const matches = new Map();
  for (const batch of await Promise.all(jobs)) {
    for (const doc of batch) {
      const result = summarizeTarget(type,doc.id,doc.data());
      if (result) matches.set(doc.id,result);
    }
  }
  return [...matches.values()].slice(0,12);
}

module.exports={relatedSources,hashPattern,categoryFor,receiptKeys,textKeys,imageFingerprint,matchDuplicate,validTarget,summarizeTarget,hashes,duplicates,searchTargets};

