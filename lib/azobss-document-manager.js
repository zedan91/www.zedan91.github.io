'use strict';

const {createHash, randomUUID} = require('node:crypto');
const {pipeline} = require('node:stream/promises');
const receiptFields = require('../assets/js/azobss-receipt-fields');
const receiptDetails = require('../assets/js/azobss-receipt-details');
const receiptImage = require('../assets/js/azobss-receipt-image');
const intelligence = require('./azobss-document-intelligence');
const {convertHeic} = require('./azobss-heic-preview.cjs');
const {createAdvancedSearch,sortFields,sortIndexId} = require('./azobss-document-advanced.cjs');
const {readZip,idFor,sha,allowed:importAllowed}=require('./azobss-document-import.cjs');

const collection = 'azBusinessDocuments';
const folderCollection = 'azBusinessDocumentFolders';
const historyCollection = 'azBusinessDocumentHistory';
const permissionCollection = 'azBusinessDocumentPermissions';
const retainedStates = ['ready','archived','trashed'];
const recycleRetentionMs = 90 * 86400_000;
const categories = [
  ['supplier', 'Supplier Invoices & Receipts'],
  ['expenses', 'Business Expenses & Receipts'],
  ['sales', 'Sales Invoices & Receipts'],
  ['bank', 'Bank Statements & Transactions'],
  ['company', 'Company Registration & Documents'],
  ['tax', 'Tax & Accounting'],
  ['warranty', 'Warranty & RMA'],
  ['service', 'Customer Service & Repair Records'],
  ['inventory', 'Stock & Inventory'],
  ['assets', 'Business Assets'],
  ['gateways', 'Payment Gateways & Merchants'],
  ['staff', 'Staff & Payroll'],
  ['contracts', 'Agreements & Contracts'],
  ['quotations', 'Quotations & Purchase Orders'],
  ['other', 'Other Documents']
].map(([id, name]) => ({id, name, parentId: ''}));
const formats = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  webp: 'image/webp', heic:'image/heic', heif:'image/heif', txt: 'text/plain', csv: 'text/csv',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const pageSize = 24;

function fail(status, message) {
  return Object.assign(new Error(message), {httpStatus: status});
}
function label(value, max = 120) {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cf}]/u.test(value)) throw fail(400, 'Invalid name.');
  const text = value.normalize('NFC').trim();
  if (!text || text.length > max) throw fail(400, 'Invalid name length.');
  return text;
}
function normalize(value) {
  return value.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ').trim();
}
function prefixes(...values) {
  const result = new Set();
  for (const value of values) {
    const words = normalize(value).split(' ');
    for (let i = 0; i < words.length; i++) {
      const phrase = Array.from(words.slice(i).join(' ')).slice(0, 32);
      for (let length = 2; length <= phrase.length; length++) result.add(phrase.slice(0, length).join('').trimEnd());
    }
  }
  return [...result];
}
function receiptPrefixes(title, originalName, receipt) {
  if (!receipt) return prefixes(title,originalName);
  const core = prefixes(title,originalName,receipt.supplier,receipt.reference,receipt.date,
    receipt.date.split('-').reverse().join('/'),receipt.amount,receipt.currency + receipt.amount);
  return [...new Set([...core,...prefixes(receipt.text.slice(0,1800)).slice(0,1400)])];
}

function metadataFields(data) {
  return {tags:data.tags || [],favorite:data.favorite===true,physical:data.physical || {},state:data.state,
    ...(data.legalHold !== undefined && {legalHold:data.legalHold}),...(data.retainUntilMs && {retainUntilMs:data.retainUntilMs}),
    ...(data.deletedAtMs && {deletedAtMs:data.deletedAtMs,deletedBy:data.deletedBy,deleteReason:data.deleteReason})};
}
function searchable(data) {
  const terms = [...new Set([...receiptPrefixes(data.title,data.originalName,data.receipt),
    ...prefixes(...(data.tags || []),...Object.values(data.physical || {}).filter(value=>typeof value==='string'))])];
  return data.favorite ? [...terms,'!favorite',...terms.map(term=>'!favorite '+term)] : terms;
}
function historyVersion(data) {
  const receipt=data.receipt;
  return {title:data.title,folderId:data.folderId,receiptName:data.receiptName || '',...metadataFields(data),
    ...(data.purgeRequestedAtMs && {purgeRequestedAtMs:data.purgeRequestedAtMs,purgeReason:data.purgeReason}),
    ...(data.purgedAtMs && {purgedAtMs:data.purgedAtMs,purgeReason:data.purgeReason}),
    ...(receipt && {receipt:{supplier:receipt.supplier,reference:receipt.reference,date:receipt.date,amount:receipt.amount,currency:receipt.currency}}),
    ...(data.relatedRecords&&{relatedRecords:data.relatedRecords.map(({type,id})=>({type,id}))})};
}
function publicRecord(id, data) {
  const {title, originalName, contentType, folderId, size, createdAtMs, receiptName} = data;
  return {id, title, originalName, contentType, folderId, size, createdAtMs,...(receiptName && {receiptName}),
    ...(data.importSource?.type==='processed'&&{processedFrom:data.importSource.sourceId}),
    ...(Array.isArray(data.tags) && data.tags.length && {tags:data.tags}),...(data.favorite===true && {favorite:true}),
    ...(data.legalHold !== undefined && {legalHold:data.legalHold}),...(data.retainUntilMs && {retainUntilMs:data.retainUntilMs}),
    ...(data.physical && {physical:data.physical}),...(['archived','trashed'].includes(data.state) && {state:data.state,deletedAtMs:data.deletedAtMs || null,deletedBy:data.deletedBy || '',deleteReason:data.deleteReason || '',
      ...(data.purgeRequestedAtMs && {purgePending:true})})};
}

function parseReceipt(body) {
  if (!body || Array.isArray(body) || typeof body !== 'object') throw fail(400,'Invalid receipt details.');
  const value = key => typeof body[key] === 'string' ? body[key].trim() : '';
  const text = value('text');
  const supplier = value('supplier');
  const reference = value('reference');
  const date = value('date');
  const amount = value('amount');
  const currency = value('currency').toUpperCase();
  const {page,crop,source,confidence} = body;
  if (text.length > 40000 || Buffer.byteLength(text)>64000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text) ||
      supplier.length > 96 || reference.length > 48 || /[\p{Cc}\p{Cf}]/u.test(supplier+reference) ||
      (date && !receiptFields.isDate(date)) || (amount && !/^\d{1,12}\.\d{2}$/.test(amount)) ||
      (currency && !/^[A-Z]{3}$/.test(currency)) || !Number.isInteger(page) || page < 1 || page > 10000 ||
      !receiptFields.validCrop(crop) || !['ocr','pdf-text','manual'].includes(source) ||
      (confidence !== null && (!Number.isFinite(confidence) || confidence < 0 || confidence > 100))) {
    throw fail(400,'Check the receipt fields and crop bounds.');
  }
  if (!text && !supplier && !reference && !date && !amount) throw fail(400,'Enter receipt details or run OCR first.');
  const {left,top,width,height} = crop;
  let details,imageSettings;
  const ocrPages=body.ocrPages;
  if(ocrPages!==undefined&&(!Array.isArray(ocrPages)||ocrPages.length<1||ocrPages.length>20||new Set(ocrPages).size!==ocrPages.length||ocrPages.some(value=>!Number.isInteger(value)||value<1||value>10000)))
    throw fail(400,'Invalid OCR page list.');
  try{
    if(Object.hasOwn(body,'details'))details=receiptDetails.validate(body.details);
    if(details&&Buffer.byteLength(JSON.stringify(details))>24000)throw Error('Extended receipt details exceed the maximum size.');
    if(Object.hasOwn(body,'imageSettings'))imageSettings=receiptImage.settings(body.imageSettings);
  }catch(error){throw fail(400,error.message);}
  return {supplier,reference,date,amount,currency,text,page,crop:{left,top,width,height},source,
    confidence:confidence === null ? null : Math.round(confidence),...(details!==undefined&&{details}),...(imageSettings!==undefined&&{imageSettings}),
    ...(ocrPages!==undefined&&{ocrPages})};
}
function storageKey(id) {
  return 'document-manager/original/' + id;
}
function equalHeader(bytes, offset, signature) {
  return bytes.subarray(offset, offset + signature.length).equals(signature);
}
async function validateOffice(bytes,extension) {
  const required=new Set(['[Content_Types].xml','_rels/.rels',extension==='docx'?'word/document.xml':'xl/workbook.xml']);
  const seen=new Set();let total=0,count=0;
  await new Promise((resolve,reject)=>{
    require('yauzl').fromBuffer(bytes,{lazyEntries:true,validateEntrySizes:true,strictFileNames:true},(error,zip)=>{
      if(error) return reject(error);
      function abort(reason) {zip.close();reject(Error(reason));}
      zip.on('error',reject);
      zip.on('end',()=>required.size?reject(Error('Missing Office document structure.')):resolve());
      zip.on('entry',entry=>{
        const name=entry.fileName;
        total+=entry.uncompressedSize;count++;
        if(count>2000 || total>64*1024*1024 || entry.uncompressedSize>24*1024*1024 ||
           seen.has(name) || name.split('/').includes('..') || name.startsWith('/') || /[\\:\x00]/.test(name) ||
           entry.generalPurposeBitFlag&1 || /(?:vbaProject|activeX|embeddings|oleObject|externalLinks|macrosheets)/i.test(name) ||
           /\.(?:exe|dll|bat|cmd|ps1|vbs|js|msi|scr|com|jar)$/i.test(name)) return abort('Unsafe Office document archive.');
        seen.add(name);required.delete(name);
        if(name.endsWith('/')) {zip.readEntry();return;}
        zip.openReadStream(entry,(error,stream)=>{
          if(error) return abort('Invalid Office document entry.');
          let length=0;const chunks=[];
          stream.on('data',chunk=>{length+=chunk.length;if(name==='[Content_Types].xml')chunks.push(chunk);});
          stream.on('error',error=>abort(error.message));
          stream.on('end',()=>{
            if(length!==entry.uncompressedSize) return abort('Invalid archived entry size.');
            if(name==='[Content_Types].xml') {
              const text=Buffer.concat(chunks).toString('utf8');
              const expected=extension==='docx'?'wordprocessingml.document.main+xml':'spreadsheetml.sheet.main+xml';
              if(!text.includes(expected)||/macroEnabled/i.test(text)) return abort('Office document type mismatch.');
            }
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}
async function fileType(name, header, bytes, inspectImage) {
  if (/[\\/]/u.test(name) || name.includes('..')) throw fail(400, 'Invalid file name.');
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const type = Object.hasOwn(formats, ext) && formats[ext];
  const declared = String(header || '').split(';')[0].trim().toLowerCase();
  const heic = ['heic','heif'].includes(ext);
  if (!type || (declared && declared !== 'application/octet-stream' && declared !== type &&
    !(heic && ['image/heic','image/heif'].includes(declared)) &&
    !(ext === 'csv' && ['text/plain', 'application/vnd.ms-excel'].includes(declared)))) {
    throw fail(415, 'Unsupported file extension or content type.');
  }
  const tail = bytes.subarray(-4096).toString('latin1');
  const valid = {
    'application/pdf': () => /^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(bytes.subarray(0, 12).toString('latin1')) &&
      /startxref\s+\d+\s+%%EOF\s*$/.test(tail),
    'image/jpeg': () => equalHeader(bytes, 0, Buffer.from([0xff, 0xd8, 0xff])),
    'image/png': () => equalHeader(bytes, 0, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    'image/webp': () => equalHeader(bytes, 0, Buffer.from('RIFF')) && equalHeader(bytes, 8, Buffer.from('WEBP'))
  };
  if (heic) {
    try {await convertHeic(bytes);} catch(error) {if(error.code==='HEIC_BUSY')throw fail(429,error.message);throw fail(415,'HEIC image could not be decoded within the supported limits.');}
  } else if (['docx','xlsx'].includes(ext)) {
    try {await validateOffice(bytes,ext);} catch {throw fail(415,'Invalid, unsafe or oversized Office document.');}
  } else if (valid[type]) {
    if (!valid[type]()) throw fail(415, 'File content does not match its extension.');
  } else {
    let text;
    try { text = new TextDecoder('utf-8', {fatal:true}).decode(bytes); }
    catch { throw fail(415, 'Only UTF-8 text files are supported.'); }
    if (!text.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw fail(415, 'Invalid text file.');
  }
  if (type.startsWith('image/') && !heic) {
    try {
      const actual = await inspectImage(bytes);
      if (actual !== type.slice(6)) throw new Error('Image format mismatch');
    } catch {
      throw fail(415, 'Image could not be decoded within the supported limits.');
    }
  }
  return type;
}

function createDocumentManager({authenticate, authenticateDelegate, getDb, getBucket, rateLimit, json, securityHeaders,
  inspectImage, documentId, aggregate, maxBytes = 12 * 1024 * 1024,
  maxUploads = 2, storageLimitBytes=0, storageCostMyrPerGb=null, cameraJpegQuality=0.95, importDrive=null, malwareScanner=null,mfaRequired=false, now = Date.now}) {
  let uploads = 0;
  let storageCheck;
  async function privateBucket() {
    const bucket = getBucket();
    if (!bucket) throw fail(503, 'Document Manager storage is not configured.');
    if (!storageCheck || storageCheck.until <= now() || storageCheck.name !== bucket.name) {
      const check = {name:bucket.name, until:now() + 60_000};
      check.promise = (async () => {
        const [metadata] = await bucket.getMetadata();
        const iam = metadata.iamConfiguration;
        if (iam?.publicAccessPrevention !== 'enforced' || iam.uniformBucketLevelAccess?.enabled !== true) {
          throw fail(503, 'Document Manager requires a private storage configuration.');
        }
      })().catch(error => {
        if (storageCheck === check) storageCheck = undefined;
        throw error;
      });
      storageCheck = check;
    }
    await storageCheck.promise;
    return bucket;
  }
  const base = '/api/admin/document-manager';

  async function folder(db, id, tx=null, active=false) {
    const root = categories.find(item => item.id === id);
    if (!root && !uuid.test(id)) throw fail(400, 'Choose a valid folder.');
    const ref=db.collection(folderCollection).doc(id);
    const snap=tx?await tx.get(ref):await ref.get();
    if (!snap.exists && !root) throw fail(404, 'Folder not found.');
    const data={...root,...snap.data(),id};
    if(active&&(data.archived||data.mergedInto))throw fail(409,'This folder is archived or merged. Choose an active folder.');
    return {id,name:data.name,parentId:data.parentId||'',color:data.color||'',icon:data.icon||'',order:data.order??1000,
      archived:data.archived===true,mergedInto:data.mergedInto||''};
  }

  async function addFolder(db, body, actor) {
    const parent = body.parentId ? await folder(db, body.parentId,null,true) : null;
    const name = label(body.name, 72);
    const customParent = parent && uuid.test(parent.id);
    const depth = customParent ? Number((await db.collection(folderCollection).doc(parent.id).get()).data().depth) + 1 : parent ? 1 : 0;
    if (depth > 6) throw fail(400, 'Up to six subfolder levels are supported.');
    const id = randomUUID();
    const parentId = parent?.id || '';
    const folders = db.collection(folderCollection);
    await db.runTransaction(async tx => {
      // Every creation reads and updates the same counter in this transaction.
      const counter = folders.doc('_limits');
      const record = await tx.get(counter);
      if(parent)await folder(db,parent.id,tx,true);
      const count = record.data()?.count || 0;
      if (count >= 500) throw fail(409, 'Folder limit reached.');
      tx.create(folders.doc(id),{name,parentId,depth,createdAtMs:now(),createdBy:actor.uid});
      tx.set(counter,{count:count + 1});
    });
    return {id, name, parentId};
  }

  async function folderList(db) {
    const snap=await db.collection(folderCollection).orderBy('name').limit(515).get();
    const records=new Map(categories.map((root,index)=>[root.id,{...root,order:index}]));
    for (const item of snap.docs) {
      const data=item.data();
      records.set(item.id,{...records.get(item.id),id:item.id,name:data.name,parentId:data.parentId||'',
        color:data.color||'',icon:data.icon||'',order:data.order??records.get(item.id)?.order??1000,
        archived:data.archived===true,mergedInto:data.mergedInto||''});
    }
    return [...records.values()].sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name));
  }
  async function manageFolder(db,body,actor) {
    const id=String(body?.id||''),action=body?.action;
    if(!['edit','archive','restore','merge'].includes(action))throw fail(400,'Choose a folder action.');
    return db.runTransaction(async tx=>{
      const current=await folder(db,id,tx);
      if(current.mergedInto)throw fail(409,'This folder was merged.');
      const ref=db.collection(folderCollection).doc(id);
      const stamp={updatedAtMs:now(),updatedBy:actor.uid};
      const save=next=>{
        const eventId='folder-'+id+'_'+String(stamp.updatedAtMs).padStart(14,'0')+'_'+randomUUID();
        const snapshot=value=>({title:value.name,state:value.archived?'archived':'active',color:value.color||'',icon:value.icon||'',order:value.order,mergedInto:value.mergedInto||''});
        tx.set(ref,next,{merge:true});
        tx.create(db.collection(historyCollection).doc(eventId),{documentId:'folder-'+id,action:'folder-'+action,actor:actor.uid,actorName:actor.name||'',createdAtMs:stamp.updatedAtMs,before:snapshot(current),after:snapshot(next)});
        return next;
      };
      if(action==='edit'){
        const name=label(body.name,72),color=String(body.color||''),icon=String(body.icon||''),order=Number(body.order);
        if(color&&!/^#[0-9a-f]{6}$/i.test(color)||!['','folder','invoice','bank','asset','warranty','tax','archive'].includes(icon)||
          !Number.isInteger(order)||order<0||order>9999)throw fail(400,'Choose a valid folder appearance and order.');
        const next={...current,name,color,icon,order,...stamp};
        return save(next);
      }
      if(action==='archive'||action==='restore'){
        const next={...current,archived:action==='archive',...stamp};
        return save(next);
      }
      if(body.confirmId!==id)throw fail(400,'Confirm the selected source folder.');
      const target=await folder(db,String(body.target||''),tx,true);
      if(target.id===id)throw fail(400,'Choose a different destination folder.');
      const children=await tx.get(db.collection(folderCollection).where('parentId','==',id).limit(1));
      if(!children.empty)throw fail(409,'Move or merge child folders first.');
      const grants=await tx.get(db.collection(permissionCollection).where('enabled','==',true).limit(1001));
      if(grants.size>1000||grants.docs.some(grant=>grant.data().folders?.some(value=>[id,target.id].includes(value))))
        throw fail(409,'Revoke or review delegated access to both folders before merging.');
      const records=await tx.get(db.collection(collection).where('folderId','==',id).limit(101));
      if(records.size>100||records.docs.some(item=>item.data().state==='pending'||item.data().purgeRequestedAtMs))
        throw fail(409,'Merge up to 100 documents without pending uploads or purges. Move documents in batches first.');
      for(const item of records.docs){
        const before=item.data(),update={folderId:target.id,...stamp},after={...before,...update};
        tx.update(item.ref,update);writeHistory(db,tx,item.id,actor,before,after,'folder-merge');
      }
      const next={...current,archived:true,mergedInto:target.id,...stamp};
      return save(next);
    });
  }
  const advancedSearch=createAdvancedSearch({documentId,publicRecord,fail,now});
  async function prepareSortIndex(db,actor){
    const stateRef=db.collection(folderCollection).doc(sortIndexId);
    return db.runTransaction(async tx=>{
      const saved=(await tx.get(stateRef)).data();
      if(saved?.version===1&&saved.status==='ready')return saved;
      let query=db.collection(collection).orderBy(documentId()).limit(101);
      if(saved?.cursor)query=query.startAfter(saved.cursor);
      const snapshot=await tx.get(query),batch=snapshot.docs.slice(0,100);
      for(const item of batch)tx.update(item.ref,sortFields(item.data()));
      const next={version:1,status:snapshot.size>100?'running':'ready',cursor:snapshot.size>100?batch.at(-1).id:'',
        processed:(saved?.processed||0)+batch.length,updatedBy:actor.uid,updatedAtMs:now()};
      tx.set(stateRef,next);return next;
    });
  }

  async function list(db, q) {
    const search = normalize(String(q.q || ''));
    const folderId = String(q.folder || '');
    if (search && (Array.from(search).length < 2 || Array.from(search).length > 32)) {
      throw fail(400, 'Enter 2 to 32 searchable characters.');
    }
    if (folderId) await folder(db, folderId);
    const view = q.view || 'all';
    if (!['all','favorite','archived','trashed'].includes(view)) throw fail(400,'Choose a valid document view.');
    const state = ['archived','trashed'].includes(view) ? view : 'ready';
    let query = db.collection(collection).where('state', '==', state);
    if (folderId) query = query.where('folderId', '==', folderId);
    if (view==='favorite') query=query.where('searchPrefixes','array-contains',search ? '!favorite '+search : '!favorite');
    else if (search) query = query.where('searchPrefixes', 'array-contains', search);
    query = query.orderBy('createdAtMs', 'desc').orderBy(documentId(), 'desc');
    if (q.cursor) {
      const [ms, id, extra] = String(q.cursor).split(':');
      if (extra !== undefined || !/^\d{1,14}$/.test(ms) || !uuid.test(id || '')) throw fail(400, 'Invalid page cursor.');
      query = query.startAfter(Number(ms), id);
    }
    const docs = (await query.limit(pageSize + 1).get()).docs;
    const rows = docs.slice(0, pageSize).map(item => publicRecord(item.id, item.data()));
    const last = rows.at(-1);
    return {rows, nextCursor:docs.length > pageSize ? last.createdAtMs + ':' + last.id : ''};
  }

  async function upload(db, bucket, req, id, actor) {
    let query;
    try {
      query = JSON.parse(decodeURIComponent(String(req.headers['x-azobss-document-metadata'] || '')));
    } catch {
      throw fail(400, 'Invalid upload details.');
    }
    if (!query || Array.isArray(query) || typeof query !== 'object') throw fail(400, 'Invalid upload details.');
    return ingest(db,bucket,query,req.headers['content-type'],await read(req,maxBytes),id,actor);
  }

  async function ingest(db,bucket,query,header,bytes,id,actor,source=null,scanConfirmed=null) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length>maxBytes) throw fail(413,'File is empty or exceeds the upload limit.');
    const originalName = label(query.name, 180);
    const parent = await folder(db, String(query.folder || 'other'));
    const title = label(query.title || originalName, 180);
    const contentType = await fileType(originalName, header, bytes, inspectImage);
    const scan=scanConfirmed||(malwareScanner?await malwareScanner(bytes):null);
    if(malwareScanner&&scan?.status!=='clean')throw fail(503,'Malware scan could not verify the file.');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const visual=await intelligence.imageFingerprint(bytes,contentType);
    const lookup = db.collection(collection).doc(id);
    const data = {title, originalName, contentType, folderId:parent.id, size:bytes.length, sha256,
      createdBy:actor.uid, createdAtMs:now(), uploadTitle:title, uploadFolderId:parent.id,
      searchPrefixes:prefixes(title, originalName),...sortFields({title,originalName}), state:'pending',...(visual||{}),...(source?{importSource:source}:{}),
      ...(scan&&{malwareScan:{status:'clean',engine:scan.engine,checkedAtMs:now()}})};
    const previous = await db.runTransaction(async tx => {
      const existing = (await tx.get(lookup)).data();
      if (existing) {
        const ownerMatch=source?existing.importSource?.key===source.key:
          !existing.importSource && existing.createdBy===data.createdBy;
        if (!ownerMatch || ['sha256','uploadTitle','contentType','originalName','uploadFolderId'].some(key => existing[key] !== data[key])) {
          throw fail(409,'Upload ID belongs to a different submission.');
        }
        return existing;
      }
      await folder(db,parent.id,tx,true);
      if(['staff','manager'].includes(actor.role)){
        const permission=(await tx.get(db.collection(permissionCollection).doc(actor.uid))).data();
        if(!permission?.enabled||!permission.rights?.includes('upload')||!permission.folders?.includes(parent.id))throw fail(403,'Upload access has not been granted.');
      }
      if (query.keepBoth !== true) {
        const matches = (await tx.get(db.collection(collection).where('sha256','==',sha256).limit(25))).docs;
        const ready = matches.filter(doc => retainedStates.includes(doc.data().state));
        if (ready.length) {
          const duplicates = ready.slice(0,8).map(doc => publicRecord(doc.id,doc.data()));
          throw Object.assign(fail(409,'An identical original already exists.'),{duplicateDocuments:duplicates});
        }
        if (matches.some(doc => doc.data().state === 'pending' && now()-doc.data().createdAtMs < 120_000)) {
          throw fail(409,'An identical file is being uploaded. Retry shortly.');
        }
      }
      tx.create(lookup,data);
      return null;
    });
    if (previous?.state === 'ready') return publicRecord(id,previous);
    if (previous && previous.state!=='pending') throw fail(409,'The original is archived, recycled or permanently deleted.');
    if (previous) data.createdAtMs = previous.createdAtMs;

    const file = bucket.file(storageKey(id));
    try {
      await file.save(bytes, {resumable:false, validation:'crc32c', preconditionOpts:{ifGenerationMatch:0},
        metadata:{contentType, cacheControl:'private, no-store', metadata:{sha256}}});
    } catch (error) {
      if (Number(error.code) !== 412) throw error;
      const [meta] = await file.getMetadata();
      if (Number(meta.size) !== bytes.length || meta.metadata?.sha256 !== sha256) throw fail(409, 'Original storage object could not be reconciled.');
    }
    return db.runTransaction(async tx => {
      const latest=(await tx.get(lookup)).data();
      if (latest?.state==='ready') return publicRecord(id,latest);
      if (latest?.state!=='pending') throw fail(409,'The upload state has changed.');
      await tx.update(lookup,{state:'ready'});
      writeHistory(db,tx,id,actor,latest,{...latest,state:'ready'},source?.type==='processed'?'processed-copy':'uploaded');
      return publicRecord(id,{...latest,state:'ready'});
    });
  }

  function writeHistory(db,tx,id,actor,before,after,action) {
    const timestamp=now();
    const historyId=id+'_'+String(timestamp).padStart(14,'0')+'_'+randomUUID();
    tx.create(db.collection(historyCollection).doc(historyId),{documentId:id,action,actor:actor.uid,
      actorName:typeof actor.name==='string'?actor.name.slice(0,180):'',createdAtMs:timestamp,before:historyVersion(before),after:historyVersion(after)});
  }
  async function logRead(db,id,actor,action,row) {
    if(!actor?.uid)return;
    const at=now(),eventId=id+'_'+String(at).padStart(14,'0')+'_'+randomUUID();
    const summary={title:row.title,state:row.state,folderId:row.folderId};
    await db.collection(historyCollection).doc(eventId).create({documentId:id,actor:actor.uid,actorName:typeof actor.name==='string'?actor.name.slice(0,180):'',
      action,createdAtMs:at,before:summary,after:summary});
  }
  async function auditTrail(db,cursor){
    let query=db.collection(historyCollection).orderBy('createdAtMs','desc').orderBy(documentId(),'desc');
    if(cursor){
      const [ms,id,extra]=String(cursor).split(':');
      if(extra!==undefined||!/^\d{1,14}$/.test(ms)||!id||id.length>200||id.includes('/'))throw fail(400,'Invalid audit cursor.');
      query=query.startAfter(Number(ms),id);
    }
    const snapshot=await query.limit(51).get();
    const rows=snapshot.docs.slice(0,50).map(item=>({id:item.id,...item.data()}));
    const last=rows.at(-1);return {rows,nextCursor:snapshot.size>50?last.createdAtMs+':'+last.id:''};
  }
  function tags(value) {
    if (!Array.isArray(value) || value.length>20) throw fail(400,'Choose up to 20 tags.');
    return [...new Set(value.map(item=>label(item,32)))];
  }
  function physical(value) {
    if (!value || typeof value!=='object' || Array.isArray(value)) throw fail(400,'Invalid archive location.');
    return Object.fromEntries(['fileNumber','folderName','archiveBox','shelfLocation'].map(key=>[key,
      value[key] ? label(value[key],80) : '']).concat([['originalAvailable',value.originalAvailable===true]]));
  }
  async function history(db,id,cursor) {
    const row=(await db.collection(collection).doc(id).get()).data();
    if (!row || ![...retainedStates,'purged'].includes(row.state)) throw fail(404,'Document not found.');
    let query=db.collection(historyCollection).where('documentId','==',id).orderBy(documentId(),'desc');
    if (cursor) {
      if (!cursor.startsWith(id+'_') || !/^[a-z0-9_-]+$/i.test(cursor)) throw fail(400,'Invalid history cursor.');
      query=query.startAfter(cursor);
    }
    const page=(await query.limit(51).get()).docs;
    return {rows:page.slice(0,50).map(entry=>({id:entry.id,...entry.data()})),nextCursor:page.length>50?page[49].id:''};
  }
  async function changeDocuments(db,body,actor,delegateRight='') {
    const ids=body?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length>50 || new Set(ids).size!==ids.length || !ids.every(id=>uuid.test(id))) throw fail(400,'Choose up to 50 unique documents.');
    const action=body.action;
    if (!['archive','trash','restore','favorite','tags','move','rename'].includes(action)) throw fail(400,'Choose a document action.');
    const destination=action==='move'?await folder(db,String(body.folder || '')):null;
    const newTags=action==='tags'?tags(body.tags):null;
    const titlePrefix=action==='rename'?label(body.title,140):'';
    const reason=action==='trash'?label(body.reason,160):'';
    if (action==='favorite' && typeof body.favorite!=='boolean') throw fail(400,'Invalid favourite value.');
    const refs=ids.map(id=>db.collection(collection).doc(id));
    return db.runTransaction(async tx=>{
      const snapshots=await Promise.all(refs.map(ref=>tx.get(ref)));
      const delegated=delegateRight?(await tx.get(db.collection(permissionCollection).doc(actor.uid))).data():null;
      if(delegateRight&&(!delegated?.enabled||!delegated.rights?.includes(delegateRight)))throw fail(403,'Document action has not been granted.');
      if(destination)await folder(db,destination.id,tx,true);
      const rows=snapshots.map((snap,i)=>{
        const row=snap.data();
        if (!row || !retainedStates.includes(row.state)) throw fail(404,'Document not found.');
        if(delegated&&!delegated.folders.includes(row.folderId))throw fail(403,'Folder access has not been granted.');
        if(row.purgeRequestedAtMs)throw fail(409,'Permanent deletion is pending. Complete the reviewed purge.');
        if (action==='restore' ? row.state==='ready' : row.state!=='ready') throw fail(409,'Document state changed. Refresh and try again.');
        const update={updatedAtMs:now(),updatedBy:actor.uid};
        if (action==='archive') update.state='archived';
        if (action==='trash') Object.assign(update,{state:'trashed',deletedAtMs:now(),deletedBy:actor.uid,deleteReason:reason,previousState:row.state});
        if (action==='restore') Object.assign(update,{state:'ready',deletedAtMs:null,deletedBy:'',deleteReason:'',previousState:''});
        if (action==='favorite') update.favorite=body.favorite;
        if (action==='tags') update.tags=body.replace===true?newTags:tags([...new Set([...(row.tags || []),...newTags])]);
        if (action==='move') update.folderId=destination.id;
        if (action==='rename') update.title=ids.length===1?titlePrefix:label(titlePrefix+' '+String(i+1).padStart(2,'0'),180);
        const next={...row,...update}; Object.assign(update,{searchPrefixes:searchable(next),...sortFields(next)});
        return {row,next,update};
      });
      return rows.map(({row,next,update},i)=>{
        tx.update(refs[i],update); writeHistory(db,tx,ids[i],actor,row,next,action);
        return publicRecord(ids[i],next);
      });
    });
  }
  async function updateMetadata(db, req, id, actor) {
    const body = JSON.parse((await read(req,4096)).toString('utf8'));
    if (!body || Array.isArray(body) || typeof body !== 'object') throw fail(400, 'Invalid document details.');
    const title = label(body.title,180);
    const destination = await folder(db,String(body.folder || ''));
    const lookup = db.collection(collection).doc(id);
    return db.runTransaction(async tx => {
      const row = (await tx.get(lookup)).data();
      if (!row || row.state !== 'ready') throw fail(404, 'Document not found.');
      if(destination.id!==row.folderId)await folder(db,destination.id,tx,true);
      const update = {title,folderId:destination.id,updatedAtMs:now(),updatedBy:actor.uid};
      if (Object.hasOwn(body,'tags')) update.tags=tags(body.tags);
      if (Object.hasOwn(body,'physical')) update.physical=physical(body.physical);
      if (Object.hasOwn(body,'favorite')) {
        if (typeof body.favorite!=='boolean') throw fail(400,'Invalid favourite value.');
        update.favorite=body.favorite;
      }
      if (Object.hasOwn(body,'legalHold')) {
        if(typeof body.legalHold!=='boolean')throw fail(400,'Invalid legal hold.');
        update.legalHold=body.legalHold;
      }
      if(Object.hasOwn(body,'retainUntilMs')) {
        if(body.retainUntilMs!==null&&(!Number.isSafeInteger(body.retainUntilMs)||body.retainUntilMs<0||body.retainUntilMs>Date.UTC(9999,11,31,23,59,59)))throw fail(400,'Invalid retention date.');
        update.retainUntilMs=body.retainUntilMs;
      }
      const next={...row,...update}; Object.assign(update,{searchPrefixes:searchable(next),...sortFields(next)});
      tx.update(lookup,update); writeHistory(db,tx,id,actor,row,next,'metadata');
      return publicRecord(id,{...row,...update});
    });
  }

  async function purgeOriginal(db,bucket,id,body,actor) {
    if(body?.confirmId!==id || body.reviewed!==true)throw fail(400,'Confirm the document ID and retention review.');
    const reason=label(body.reason,160);
    const ref=db.collection(collection).doc(id);
    const row=await db.runTransaction(async tx=>{
      const original=(await tx.get(ref)).data();
      if(original?.state==='purged')return original;
      if(!original||original.state!=='trashed')throw fail(409,'Only recycled documents can be permanently deleted.');
      if(original.legalHold || original.relatedRecords?.length || !original.deletedAtMs ||
        now()<Math.max(original.deletedAtMs+recycleRetentionMs,original.retainUntilMs||0))throw fail(409,'Retention, legal hold or linked-record requirements prevent deletion.');
      const update={purgeRequestedAtMs:now(),purgeRequestedBy:actor.uid,purgeReason:reason};
      if(!original.purgeRequestedAtMs){await tx.update(ref,update);writeHistory(db,tx,id,actor,original,{...original,...update},'purge-request');}
      return {...original,...update};
    });
    if(row.state==='purged')return;
    // A pending purge blocks normal restore; retrying the same request safely reconciles an absent object.
    const object=bucket.file(storageKey(id));
    try {
      const [meta]=await object.getMetadata();
      if(Number(meta.size)!==row.size||meta.metadata?.sha256!==row.sha256)throw fail(409,'Original checksum does not match the record.');
      await bucket.file(storageKey(id),{generation:meta.generation}).delete({ifGenerationMatch:meta.generation});
    } catch(error) {if(Number(error.code)!==404)throw error;}
    await db.runTransaction(async tx=>{
      const latest=(await tx.get(ref)).data();
      if(latest?.state==='purged')return;
      if(latest?.state!=='trashed'||!latest.purgeRequestedAtMs)throw fail(409,'Purge record has changed.');
      const tombstone={state:'purged',purgedAtMs:now(),purgedBy:actor.uid,purgeReason:reason,
        title:latest.title,folderId:latest.folderId,originalName:latest.originalName,contentType:latest.contentType,
        size:latest.size,sha256:latest.sha256,createdAtMs:latest.createdAtMs,createdBy:latest.createdBy};
      await tx.set(ref,tombstone);writeHistory(db,tx,id,actor,latest,tombstone,'purged');
    });
  }

  function receiptRecord(row) {
    if (!row || row.state !== 'ready') throw fail(404,'Document not found.');
    if (row.contentType !== 'application/pdf' && !row.contentType.startsWith('image/')) {
      throw fail(415,'Receipt processing supports photos and PDF files.');
    }
    return row;
  }

  async function readReceipt(db,id) {
    const row = receiptRecord((await db.collection(collection).doc(id).get()).data());
    return {receipt:row.receipt || null,receiptName:row.receiptName || ''};
  }

  async function saveReceipt(db,req,id,actor,delegated=false) {
    const body = JSON.parse((await read(req,100000)).toString('utf8'));
    const parsed = {...parseReceipt(body),reviewedAtMs:now(),reviewedBy:actor.uid};
    const lookup = db.collection(collection).doc(id);
    return db.runTransaction(async tx => {
      const row = receiptRecord((await tx.get(lookup)).data());
      if(delegated){
        const permission=(await tx.get(db.collection(permissionCollection).doc(actor.uid))).data();
        if(!permission?.enabled||!permission.rights?.includes('review')||!permission.folders?.includes(row.folderId))throw fail(403,'Receipt review access has not been granted.');
      }
      const receipt={...parsed};
      if(receipt.details===undefined&&row.receipt?.details)receipt.details=row.receipt.details;
      if(receipt.imageSettings===undefined&&row.receipt?.imageSettings)receipt.imageSettings=row.receipt.imageSettings;
      if (row.contentType !== 'application/pdf' && receipt.page !== 1) throw fail(400,'A receipt photo has one page.');
      const suggested = receiptFields.suggestedName(receipt,row.originalName);
      const receiptName = body.rename === true && suggested ? suggested : row.receiptName || '';
      const title = body.rename === true && suggested ? suggested : row.title;
      const suggestion = intelligence.categoryFor(row,receipt);
      const suggestedFolder=!delegated&&suggestion&&row.folderId==='other'&&body.autoCategory===true?await folder(db,suggestion.id,tx):null;
      const categoryApplied=!!suggestedFolder&&!suggestedFolder.archived&&!suggestedFolder.mergedInto;
      const folderId = categoryApplied ? suggestion.id : row.folderId;
      const update = {receipt,receiptName,title,folderId,receiptMatchKeys:intelligence.receiptKeys(receipt),textMatchKeys:intelligence.textKeys(receipt.text),
        updatedAtMs:now(),updatedBy:actor.uid};
      const next={...row,...update}; Object.assign(update,{searchPrefixes:searchable(next),...sortFields(next)});
      tx.update(lookup,update); writeHistory(db,tx,id,actor,row,next,'receipt');
      return {document:publicRecord(id,{...row,...update}),receipt,categoryApplied};
    });
  }

  async function saveProcessed(db,bucket,req,id,actor){
    const source=readyDocument((await db.collection(collection).doc(id).get()).data());
    if(source.contentType!=='application/pdf'&&!source.contentType.startsWith('image/'))throw fail(415,'Processed copies require a photo or PDF.');
    let metadata;
    try{metadata=JSON.parse(decodeURIComponent(String(req.headers['x-azobss-document-metadata']||'')));}catch{throw fail(400,'Invalid processed copy details.');}
    const target=metadata?.id;
    if(!uuid.test(target||'')||target===id)throw fail(400,'Invalid processed copy ID.');
    const name=source.title.replace(/\.[a-z0-9]{2,8}$/i,'').slice(0,150)+'-processed.png';
    const bytes=await read(req,maxBytes);
    const document=await ingest(db,bucket,{name,folder:source.folderId,keepBoth:true},'image/png',bytes,target,actor,
      {type:'processed',key:id+':'+target,sourceId:id});
    await changeRelation(db,id,{action:'link',type:'document',targetId:target},actor);
    return document;
  }
  async function importZip(db,bucket,req,actor){
    let metadata;
    try{metadata=JSON.parse(decodeURIComponent(String(req.headers['x-azobss-document-metadata']||'')));}catch{throw fail(400,'Invalid ZIP import details.');}
    const destination=await folder(db,String(metadata?.folder||'other'),null,true);
    const archive=await read(req,maxBytes),archiveHash=sha(archive);
    const files=await readZip(archive,maxBytes);
    for(const file of files){await fileType(file.name,'application/octet-stream',file.bytes,inspectImage);if(malwareScanner)file.scan=await malwareScanner(file.bytes);}
    const results=[];
    for(const file of files){
      const key=JSON.stringify([archiveHash,file.path,destination.id]);
      try{
        const document=await ingest(db,bucket,{name:file.name,folder:destination.id},'application/octet-stream',file.bytes,idFor(key),actor,{type:'zip',key:sha(key)},file.scan);
        results.push({name:file.name,status:'imported',id:document.id});
      }catch(error){
        if(!error.duplicateDocuments)throw error;
        results.push({name:file.name,status:'duplicate',id:error.duplicateDocuments[0].id});
      }
    }
    return results;
  }
  async function importFromDrive(db,bucket,input,actor){
    if(!importDrive)throw fail(503,'Google Drive import folder is not configured.');
    const destination=await folder(db,String(input.folder||'other'),null,true);
    let file;
    try{file=await importDrive.importFile(input.id,maxBytes);}catch(error){throw fail(error.statusCode||503,'Could not retrieve the permitted Drive file. Check the folder and authorization.');}
    if(!importAllowed.test(file.name))throw fail(415,'This Drive file format is unsupported.');
    const key=JSON.stringify([file.id,file.sha256,destination.id]);
    try{
      const document=await ingest(db,bucket,{name:file.name,folder:destination.id},'application/octet-stream',file.bytes,idFor(key),actor,{type:'drive',key:sha(key)});
      return {status:'imported',document};
    }catch(error){
      if(!error.duplicateDocuments)throw error;
      return {status:'duplicate',document:error.duplicateDocuments[0]};
    }
  }

  function readyDocument(row) {
    if (!row || row.state !== 'ready') throw fail(404,'Document not found.');
    return row;
  }

  async function insights(db,id) {
    const row = readyDocument((await db.collection(collection).doc(id).get()).data());
    const targets = (row.relatedRecords || []).filter(record => intelligence.validTarget(record.type,record.id));
    const linked = await Promise.all(targets.map(async target => {
      const source = intelligence.relatedSources[target.type];
      const found = await db.collection(source.collection).doc(target.id).get();
      return intelligence.summarizeTarget(target.type,target.id,found.data()) ||
        {type:target.type,id:target.id,label:target.label || target.id,unavailable:true};
    }));
    return {category:intelligence.categoryFor(row),duplicates:await intelligence.duplicates(db,id,row),linked,
      reference:row.receipt?.reference || ''};
  }

  async function applyCategory(db,id,actor) {
    const ref = db.collection(collection).doc(id);
    return db.runTransaction(async tx => {
      const row = readyDocument((await tx.get(ref)).data());
      const suggestion = intelligence.categoryFor(row);
      if (!suggestion) throw fail(409,'No clear category suggestion is available.');
      await folder(db,suggestion.id,tx,true);
      const update = {folderId:suggestion.id,updatedAtMs:now(),updatedBy:actor.uid};
      tx.update(ref,update); writeHistory(db,tx,id,actor,row,{...row,...update},'category');
      return publicRecord(id,{...row,...update});
    });
  }

  async function changeRelation(db,id,body,actor) {
    const {action,type,targetId} = body || {};
    if (!['link','unlink'].includes(action) || !intelligence.validTarget(type,targetId) ||
        (type === 'document' && (!uuid.test(targetId) || targetId === id))) {
      throw fail(400,'Choose a valid related record.');
    }
    const sourceRef = db.collection(collection).doc(id);
    const source = intelligence.relatedSources[type];
    const targetRef = db.collection(source.collection).doc(targetId);
    await db.runTransaction(async tx => {
      const row = readyDocument((await tx.get(sourceRef)).data());
      const target = (type === 'document' || action === 'link') ? (await tx.get(targetRef)).data() : null;
      const publicTarget = intelligence.summarizeTarget(type,targetId,target);
      if (action === 'link' && !publicTarget) throw fail(404,'Related record not found.');
      const changedAtMs = now();
      function setLink(ref,record,linkType,linkId,linkLabel) {
        const links = record.relatedRecords || [];
        const exists = links.some(link => link.type === linkType && link.id === linkId);
        if (action === 'link' && exists || action === 'unlink' && !exists) return;
        if (action === 'link' && links.length >= 20) throw fail(409,'A document can link to up to 20 records.');
        const relatedRecords = action === 'link' ?
          [...links,{type:linkType,id:linkId,label:linkLabel,linkedAtMs:changedAtMs,linkedBy:actor.uid}] :
          links.filter(link => link.type !== linkType || link.id !== linkId);
        tx.update(ref,{relatedRecords,updatedAtMs:changedAtMs,updatedBy:actor.uid});
        writeHistory(db,tx,ref.id,actor,record,{...record,relatedRecords},action==='link'?'linked':'unlinked');
      }
      // Only Document Manager records receive a reciprocal link.
      setLink(sourceRef,row,type,targetId,publicTarget?.label || '');
      if (type === 'document' && target?.state === 'ready') setLink(targetRef,target,'document',id,row.title);
    });
  }

  async function serveOriginal(db, bucket, res, id, preview, allowedFolders,actor) {
    const snap = await db.collection(collection).doc(id).get();
    const row = snap.data();
    if (!row || !retainedStates.includes(row.state)) throw fail(404, 'Document not found.');
    if (allowedFolders && (row.state!=='ready'||!allowedFolders.includes(row.folderId))) throw fail(403,'Folder access has not been granted.');
    if (preview && row.contentType !== 'application/pdf' && !row.contentType.startsWith('image/')) {
      throw fail(415, 'Preview is available for PDF and image files.');
    }
    const file = bucket.file(storageKey(id));
    const [meta] = await file.getMetadata();
    if (Number(meta.size) !== row.size || meta.metadata?.sha256 !== row.sha256) throw fail(503, 'Original is temporarily unavailable.');
    await logRead(db,id,actor,preview?'viewed':'download-requested',row);
    if (preview && ['image/heic','image/heif'].includes(row.contentType)) {
      const [raw]=await bucket.file(storageKey(id),{generation:meta.generation}).download();
      if (raw.length!==row.size || createHash('sha256').update(raw).digest('hex')!==row.sha256) throw fail(503,'Original checksum mismatch.');
      let image;
      try {image=await convertHeic(raw);} catch {throw fail(503,'HEIC preview is temporarily unavailable.');}
      res.writeHead(200,securityHeaders({'Content-Type':'image/jpeg','Content-Length':image.length,'Cache-Control':'private, no-store',
        'Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-site','Referrer-Policy':'no-referrer'}));
      return res.end(image);
    }
    const filename = encodeURIComponent(row.originalName).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16));
    res.writeHead(200, securityHeaders({
      'Content-Type':row.contentType, 'Content-Length':row.size,
      ...(!preview && {'Content-Disposition':"attachment; filename*=UTF-8''" + filename}),
      'Content-Security-Policy':"default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy':'same-site',
      'Referrer-Policy':'no-referrer', 'Cache-Control':'private, no-store'
    }));
    await pipeline(bucket.file(storageKey(id), {generation:meta.generation}).createReadStream(), res);
  }

  async function savePermission(db,body,actor) {
    const uid=body?.uid;
    if(typeof uid!=='string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || uid===actor.uid) throw fail(400,'Enter the Firebase UID of a staff or manager account.');
    if(typeof body.enabled!=='boolean') throw fail(400,'Invalid permission status.');
    const folders=body.enabled?body.folders:[];
    if(!Array.isArray(folders)||folders.length>20||new Set(folders).size!==folders.length||body.enabled&&!folders.length)throw fail(400,'Select up to 20 exact folders.');
    const rights=body.enabled?body.rights:[];
    const policyVersion=body.policyVersion===2?2:1;
    const available=policyVersion===2?['view','download','upload','edit','review','trash','export','financial']:['view','upload','edit'];
    if(!Array.isArray(rights)||rights.some(right=>!available.includes(right))||new Set(rights).size!==rights.length||body.enabled&&!rights.includes('view'))throw fail(400,'Choose valid rights, including view permission.');
    await Promise.all(folders.map(id=>folder(db,id)));
    const ref=db.collection(permissionCollection).doc(uid);
    return db.runTransaction(async tx=>{
      const previous=(await tx.get(ref)).data();
      for(const id of folders){
        let branch=await folder(db,id,tx,true);
        while(branch.parentId)branch=await folder(db,branch.parentId,tx,true);
        if(policyVersion===2&&!rights.includes('financial')&&['supplier','expenses','sales','bank','tax','company','staff','gateways'].includes(branch.id))
          throw fail(403,'Grant explicit financial-folder access before assigning these sensitive categories.');
      }
      const next={uid,enabled:body.enabled,folders,rights,policyVersion:body.enabled?policyVersion:previous?.policyVersion||policyVersion,updatedAtMs:now(),updatedBy:actor.uid,revision:(previous?.revision || 0)+1};
      tx.set(ref,next);
      const at=now(),eventId='permission-'+uid+'_'+String(at).padStart(14,'0')+'_'+randomUUID();
      const snapshot=value=>({title:'Permission '+uid,state:value?.enabled?'enabled':'disabled',folders:value?.folders||[],rights:value?.rights||[]});
      tx.create(db.collection(historyCollection).doc(eventId),{documentId:'permission-'+uid,actor:actor.uid,actorName:actor.name||'',action:'permission-changed',createdAtMs:at,before:snapshot(previous),after:snapshot(next)});
      return next;
    });
  }
  async function delegate(req,res,route,token,send) {
    if(!authenticateDelegate)throw fail(403,'Document access has not been granted.');
    const actor=await authenticateDelegate(token,req);
    if(!actor?.uid||!['staff','manager'].includes(actor.role))throw fail(403,'Document access has not been granted.');
    const db=getDb();if(!db)throw fail(503,'Document Manager database is not configured.');
    const access=(await db.collection(permissionCollection).doc(actor.uid).get()).data();
    if(!access?.enabled||!access.rights?.includes('view')||!access.folders?.length)throw fail(403,'Document access has not been granted.');
    const allowFolder=id=>{if(!access.folders.includes(id))throw fail(403,'Folder access has not been granted.');};
    const right=name=>{if(!access.rights.includes(name))throw fail(403,'This document action has not been granted.');};
    const getRow=async id=>{const row=readyDocument((await db.collection(collection).doc(id).get()).data());allowFolder(row.folderId);return row;};
    if(route==='/delegated/status'&&req.method==='GET')return send(200,{ok:true,rights:access.policyVersion===2?access.rights:[...access.rights,'download'],folders:await Promise.all(access.folders.map(id=>folder(db,id))),maxBytes});
    if(route==='/delegated/search'&&req.method==='POST'){
      const input=JSON.parse((await read(req,4096)).toString('utf8'));allowFolder(input?.folder);
      return send(200,{ok:true,...await list(db,{q:input.q,folder:input.folder,cursor:input.cursor,view:'all'})});
    }
    if(route==='/delegated/export'&&req.method==='POST'){
      right('export');if(rateLimit(req,res,'document-manager-delegated-export',10,60000))return;
      const input=JSON.parse((await read(req,4096)).toString('utf8')),ids=input?.ids;
      if(!Array.isArray(ids)||ids.length<1||ids.length>20||new Set(ids).size!==ids.length||!ids.every(id=>uuid.test(id)))throw fail(400,'Select up to 20 assigned documents.');
      const bucket=await privateBucket(),files=[];
      for(const id of ids){
        const row=await getRow(id),file=bucket.file(storageKey(id)),[meta]=await file.getMetadata();
        if(Number(meta.size)!==row.size||meta.metadata?.sha256!==row.sha256)throw fail(503,'Original is temporarily unavailable.');
        files.push({id,row,meta});
      }
      const archive=require('archiver')('zip',{zlib:{level:1}});
      for(const {id,row} of files)await logRead(db,id,actor,'export-requested',row);
      res.writeHead(200,securityHeaders({'Content-Type':'application/zip','Content-Disposition':'attachment; filename="AZOBSS-assigned-documents.zip"','Cache-Control':'private, no-store'}));
      const output=pipeline(archive,res);
      for(const {id,row,meta} of files)archive.append(bucket.file(storageKey(id),{generation:meta.generation}).createReadStream(),{name:id+'/'+row.originalName});
      await archive.finalize();await output;return;
    }
    const id=route.split('/')[2] || '';
    if(!uuid.test(id))return send(404,{ok:false,error:'Document endpoint not found.'});
    if(route==='/delegated/'+id && req.method==='PUT'){
      right('upload');const query=JSON.parse(decodeURIComponent(String(req.headers['x-azobss-document-metadata'] || '')));allowFolder(query?.folder);
      if(rateLimit(req,res,'document-manager-delegated-upload',20,60_000))return;
      if(uploads>=maxUploads)throw fail(429,'Uploads are busy. Please retry.');uploads++;
      try {
        const doc=await ingest(db,await privateBucket(),{name:query.name,folder:query.folder},req.headers['content-type'],await read(req,maxBytes),id,actor);
        return send(201,{ok:true,document:doc});
      } catch(error){if(error.duplicateDocuments)throw fail(409,'An identical document already exists. Contact the administrator.');throw error;}
      finally {uploads--;}
    }
    await getRow(id);
    if(route==='/delegated/'+id+'/original'&&req.method==='GET'){
      if(access.policyVersion===2)right('download');
      return serveOriginal(db,await privateBucket(),res,id,false,access.folders,actor);
    }
    if(route==='/delegated/'+id+'/preview'&&req.method==='GET')return serveOriginal(db,await privateBucket(),res,id,true,access.folders,actor);
    if(route==='/delegated/'+id+'/receipt'){
      right('review');
      if(req.method==='GET')return send(200,{ok:true,...await readReceipt(db,id)});
      if(req.method==='PATCH')return send(200,{ok:true,...await saveReceipt(db,req,id,actor,true)});
    }
    if(route==='/delegated/'+id+'/trash'&&req.method==='POST'){
      right('trash');const body=JSON.parse((await read(req,4096)).toString('utf8'));
      return send(200,{ok:true,rows:await changeDocuments(db,{ids:[id],action:'trash',reason:body.reason},actor,'trash')});
    }
    if(route==='/delegated/'+id&&req.method==='PATCH'){
      right('edit');const body=JSON.parse((await read(req,4096)).toString('utf8'));
      const ref=db.collection(collection).doc(id),title=label(body.title,180);
      return send(200,{ok:true,document:await db.runTransaction(async tx=>{
        const row=readyDocument((await tx.get(ref)).data());allowFolder(row.folderId);
        const permission=(await tx.get(db.collection(permissionCollection).doc(actor.uid))).data();
        if(!permission?.enabled||!permission.rights?.includes('edit')||!permission.folders?.includes(row.folderId))throw fail(403,'Document editing access has not been granted.');
        const update={title,updatedAtMs:now(),updatedBy:actor.uid};const next={...row,...update};Object.assign(update,{searchPrefixes:searchable(next),...sortFields(next)});
        tx.update(ref,update);writeHistory(db,tx,id,actor,row,next,'metadata');return publicRecord(id,next);
      })});
    }
    return send(404,{ok:false,error:'Document endpoint not found.'});
  }
  async function scanPdf(db,bucket,body,actor) {
    const ids=body?.ids,id=body?.requestId;
    if (!uuid.test(id || '') || !Array.isArray(ids) || ids.length<2 || ids.length>12 || new Set(ids).size!==ids.length || !ids.every(value=>uuid.test(value))) {
      throw fail(400,'Select 2 to 12 saved photos for a multipage PDF.');
    }
    if (ids.includes(id)) throw fail(400,'Invalid scan ID.');
    const destination=await folder(db,String(body.folder || 'other'));
    const key=createHash('sha256').update(JSON.stringify([ids,destination.id,actor.uid])).digest('hex');
    const existing=(await db.collection(collection).doc(id).get()).data();
    if (existing?.state==='ready' && existing.importSource?.key===key) return publicRecord(id,existing);
    const rows=await Promise.all(ids.map(async sourceId=>readyDocument((await db.collection(collection).doc(sourceId).get()).data())));
    if (rows.some(row=>!['image/jpeg','image/png','image/webp','image/heic','image/heif'].includes(row.contentType)) || rows.reduce((sum,row)=>sum+row.size,0)>24*1024*1024) throw fail(400,'Use saved photos with a combined size of 24 MB or less.');
    const PDFDocument=require('pdfkit');const sharp=require('sharp');
    const creation=new Date(rows[0].createdAtMs);
    const document=new PDFDocument({autoFirstPage:false,info:{Title:'AZOBSS Multi-page Scan',CreationDate:creation,ModDate:creation}});
    const chunks=[];let size=0;
    const output=new Promise((resolve,reject)=>{
      document.on('data',chunk=>{size+=chunk.length;if(size<=maxBytes)chunks.push(chunk);});
      document.on('error',reject);document.on('end',()=>size>maxBytes?reject(fail(413,'Combined PDF exceeds the upload limit.')):resolve(Buffer.concat(chunks)));
    });
    try {
      for(let index=0;index<ids.length;index++) {
        const row=rows[index];const file=bucket.file(storageKey(ids[index]));const [meta]=await file.getMetadata();
        if(Number(meta.size)!==row.size||meta.metadata?.sha256!==row.sha256)throw fail(503,'Scan original is unavailable.');
        const [raw]=await bucket.file(file.name,{generation:meta.generation}).download();
        if(raw.length!==row.size||createHash('sha256').update(raw).digest('hex')!==row.sha256)throw fail(503,'Scan checksum mismatch.');
        const input=['image/heic','image/heif'].includes(row.contentType) ? await convertHeic(raw) : raw;
        const photo=await sharp(input,{limitInputPixels:24_000_000,failOn:'warning'}).autoOrient().resize({width:2400,height:2400,fit:'inside',withoutEnlargement:true}).flatten({background:'#fff'}).jpeg({quality:90}).toBuffer();
        document.addPage({size:'A4',margin:18});document.image(photo,18,18,{fit:[559.28,805.89],align:'center',valign:'center'});
      }
      document.end();const bytes=await output;
      return ingest(db,bucket,{name:'Scan-'+id+'.pdf',folder:destination.id},'application/pdf',bytes,id,actor,{type:'scan',key,documentIds:ids});
    } catch(error) {document.destroy();output.catch(()=>{});throw error;}
  }
  const handler=async function documentManager(req, res, parsed) {
    const {pathname} = parsed;
    const route = pathname.slice(base.length);
    const send = (code, data) => json(res, code, data);
    try {
      if (!/^Bearer [^\s]+$/i.test(String(req.headers.authorization || ''))) return send(401,{ok:false,error:'Administrator sign-in required.'});
      if (rateLimit(req,res,'document-manager-auth',160,60_000)) return;
      if(route.startsWith('/delegated/'))return await delegate(req,res,route,req.headers.authorization.slice(7),send);
      const actor = await authenticate(req.headers.authorization.slice(7));
      if (!actor?.uid) return send(403,{ok:false,error:'Administrator access required.'});
      const db = getDb();
      if (!db) throw fail(503, 'Document Manager database is not configured.');
      const bucket = await privateBucket();

      if(route==='/permissions' && req.method==='GET') {
        const data=await db.collection(permissionCollection).orderBy('__name__').limit(1001).get();
        if(data.docs.length>1000)throw fail(409,'Permission limit reached.');
        return send(200,{ok:true,grants:data.docs.map(doc=>doc.data())});
      }
      if(route==='/permissions' && req.method==='PATCH') {
        if(rateLimit(req,res,'document-manager-permissions',10,60_000))return;
        const body=JSON.parse((await read(req,4096)).toString('utf8'));
        return send(200,{ok:true,grant:await savePermission(db,body,actor)});
      }
      if (req.method === 'GET' && route === '/status') return send(200,{ok:true,maxBytes,cameraJpegQuality,malwareScannerConfigured:!!malwareScanner,mfaRequired});
      if(route==='/import/status'&&req.method==='GET')return send(200,{ok:true,driveConfigured:!!importDrive,maxBytes});
      if(route==='/import/drive-list'&&req.method==='POST'){
        if(!importDrive)throw fail(503,'Google Drive import folder is not configured.');
        if(rateLimit(req,res,'document-import-drive-list',20,60000))return;
        const body=JSON.parse((await read(req,8192)).toString('utf8'));
        let result;
        try{result=await importDrive.importFiles(body.pageToken||'');}catch(error){throw fail(error.statusCode||503,'Could not list the private Drive import folder.');}
        return send(200,{ok:true,rows:result.files.filter(file=>importAllowed.test(file.name||'')&&file.capabilities?.canDownload&&Number(file.size)>0&&Number(file.size)<=maxBytes&&/^[a-f0-9]{64}$/i.test(file.sha256Checksum||'')).map(file=>({id:file.id,name:file.name,size:Number(file.size)})),nextPageToken:result.nextPageToken});
      }
      if(req.method==='POST'&&['/import/zip','/import/drive'].includes(route)){
        if(rateLimit(req,res,'document-import',10,60000))return;
        if(uploads>=maxUploads)throw fail(429,'Uploads are busy. Please retry.');
        uploads++;
        try{
          if(route==='/import/zip')return send(200,{ok:true,results:await importZip(db,bucket,req,actor)});
          const input=JSON.parse((await read(req,4096)).toString('utf8'));
          return send(200,{ok:true,...await importFromDrive(db,bucket,input,actor)});
        }finally{uploads--;}
      }
      if (req.method === 'GET' && route === '/folders') {
        return send(200,{ok:true,folders:await folderList(db)});
      }
      if (req.method === 'POST' && route === '/folders') {
        if (rateLimit(req,res,'document-manager-folders',10,60_000)) return;
        const body = JSON.parse((await read(req,4096)).toString('utf8'));
        if (!body || Array.isArray(body) || typeof body !== 'object') throw fail(400, 'Invalid folder details.');
        return send(201,{ok:true,folder:await addFolder(db,body,actor)});
      }
      if (req.method === 'PATCH' && route === '/folders') {
        if(rateLimit(req,res,'document-manager-folder-edit',10,60_000))return;
        const body=JSON.parse((await read(req,4096)).toString('utf8'));
        return send(200,{ok:true,folder:await manageFolder(db,body,actor)});
      }
      if (req.method === 'GET' && route === '/summary') {
        const all = db.collection(collection).where('state','==','ready');
        const localMonth = new Date(now() + 8 * 3600_000);
        const start = Date.UTC(localMonth.getUTCFullYear(),localMonth.getUTCMonth(),1) - 8 * 3600_000;
        const [totals, monthly, storage] = await Promise.all([
          all.count().get(),
          all.where('createdAtMs','>=',start).orderBy('createdAtMs','desc').count().get(),
          db.collection(collection).where('state','in',retainedStates).aggregate({bytes:aggregate.sum('size')}).get()
        ]);
        return send(200,{ok:true,total:totals.data().count,bytes:storage.data().bytes,thisMonth:monthly.data().count});
      }
      if(req.method==='GET'&&route==='/audit'){
        if(rateLimit(req,res,'document-manager-audit',30,60000))return;
        const cursor=new URL(req.url,'http://localhost').searchParams.get('cursor')||'';
        return send(200,{ok:true,...await auditTrail(db,cursor)});
      }
      if(req.method==='GET'&&route==='/dashboard'){
        if(rateLimit(req,res,'document-manager-dashboard',20,60000))return;
        const ready=db.collection(collection).where('state','==','ready');
        const retained=db.collection(collection).where('state','in',retainedStates);
        const [active,reviewed,storage,processed]=await Promise.all([
          ready.count().get(),ready.where('receipt.reviewedAtMs','>',0).count().get(),
          retained.aggregate({bytes:aggregate.sum('size')}).get(),
          retained.where('importSource.type','==','processed').aggregate({bytes:aggregate.sum('size'),count:aggregate.count()}).get()
        ]);
        const totalBytes=storage.data().bytes||0,processedBytes=processed.data().bytes||0;
        const rate=typeof storageCostMyrPerGb==='number'&&Number.isFinite(storageCostMyrPerGb)&&storageCostMyrPerGb>=0?storageCostMyrPerGb:null;
        const limit=Number.isSafeInteger(storageLimitBytes)&&storageLimitBytes>0?storageLimitBytes:null;
        return send(200,{ok:true,pendingReview:Math.max(0,active.data().count-reviewed.data().count),reviewed:reviewed.data().count,
          storage:{totalBytes,originalBytes:totalBytes-processedBytes,processedBytes,processedCount:processed.data().count,
            limitBytes:limit,warning:limit!==null&&totalBytes>=.8*limit,estimatedMonthlyMyr:rate===null?null:Math.round(totalBytes/1e9*rate*100)/100,rateMyrPerGb:rate}});
      }
      if (req.method === 'POST' && route === '/search') {
        const filters = JSON.parse((await read(req,4096)).toString('utf8'));
        if (!filters || Array.isArray(filters) || typeof filters !== 'object') throw fail(400, 'Invalid search filters.');
        return send(200,{ok:true,...await list(db,filters)});
      }
      if (req.method === 'POST' && route === '/advanced-search') {
        if(rateLimit(req,res,'document-manager-advanced-search',20,60_000))return;
        const body=JSON.parse((await read(req,8192)).toString('utf8'));
        return send(200,{ok:true,...await advancedSearch(db,body,id=>folder(db,id))});
      }
      if(req.method==='POST'&&route==='/search/prepare-sort'){
        if(rateLimit(req,res,'document-manager-search-sort',15,60000))return;
        return send(200,{ok:true,index:await prepareSortIndex(db,actor)});
      }
      if (route==='/scan-pdf' && req.method==='POST') {
        if (rateLimit(req,res,'document-manager-scan-pdf',5,60_000)) return;
        if(uploads>=maxUploads) throw fail(429,'Uploads are busy. Please retry.');
        uploads++;
        try {const body=JSON.parse((await read(req,4096)).toString('utf8'));return send(201,{ok:true,document:await scanPdf(db,bucket,body,actor)});}
        finally {uploads--;}
      }
      if (route==='/bulk' && req.method==='PATCH') {
        if (rateLimit(req,res,'document-manager-bulk',10,60_000)) return;
        const body=JSON.parse((await read(req,16384)).toString('utf8'));
        return send(200,{ok:true,rows:await changeDocuments(db,body,actor)});
      }
      const id = route.split('/')[1] || '';
      if(uuid.test(id) && route==='/' + id + '/purge' && req.method==='POST') {
        if(rateLimit(req,res,'document-manager-permanent-delete',3,60_000))return;
        const body=JSON.parse((await read(req,4096)).toString('utf8'));
        await purgeOriginal(db,bucket,id,body,actor);
        return send(200,{ok:true});
      }
      if (uuid.test(id) && route==='/' + id + '/history' && req.method==='GET') {
        return send(200,{ok:true,...await history(db,id,new URL(req.url,'http://localhost').searchParams.get('cursor') || '')});
      }
      if (uuid.test(id) && route === '/' + id + '/insights') {
        if (req.method === 'GET') return send(200,{ok:true,...await insights(db,id)});
        if (req.method === 'PATCH') {
          if (rateLimit(req,res,'document-manager-categorize',20,60_000)) return;
          return send(200,{ok:true,document:await applyCategory(db,id,actor)});
        }
      }
      if (uuid.test(id) && route === '/' + id + '/related-records') {
        if (req.method === 'POST') {
          if (rateLimit(req,res,'document-manager-related-read',24,60_000)) return;
          readyDocument((await db.collection(collection).doc(id).get()).data());
          const body = JSON.parse((await read(req,4096)).toString('utf8'));
          const type = body?.type;
          if (typeof type !== 'string' || !Object.hasOwn(intelligence.relatedSources,type)) throw fail(400,'Choose a record type.');
          const query = label(body.q,type === 'document' ? 32 : 120);
          if (query.length < 2) throw fail(400,'Enter at least two characters.');
          const records = await intelligence.searchTargets(db,type,query,filters=>list(db,filters));
          return send(200,{ok:true,records:records.filter(record=>record.type !== 'document' || record.id !== id)});
        }
        if (req.method === 'PATCH') {
          if (rateLimit(req,res,'document-manager-related-write',24,60_000)) return;
          const body = JSON.parse((await read(req,4096)).toString('utf8'));
          await changeRelation(db,id,body,actor);
          return send(200,{ok:true,...await insights(db,id)});
        }
      }
      if (uuid.test(id) && req.method === 'PUT' && route === '/' + id) {
        if (rateLimit(req,res,'document-manager-upload',20,60_000)) return;
        if (uploads >= maxUploads) throw fail(429,'Uploads are busy. Please retry.');
        uploads++;
        try { return send(201,{ok:true,document:await upload(db,bucket,req,id,actor)}); }
        finally { uploads--; }
      }
      if (uuid.test(id) && req.method === 'PATCH' && route === '/' + id) {
        if (rateLimit(req,res,'document-manager-metadata',20,60_000)) return;
        return send(200,{ok:true,document:await updateMetadata(db,req,id,actor)});
      }
      if (uuid.test(id) && route === '/' + id + '/receipt') {
        if (req.method === 'GET') return send(200,{ok:true,...await readReceipt(db,id)});
        if (req.method === 'PATCH') {
          if (rateLimit(req,res,'document-manager-receipts',20,60_000)) return;
          return send(200,{ok:true,...await saveReceipt(db,req,id,actor)});
        }
      }
      if(uuid.test(id)&&route==='/'+id+'/processed'&&req.method==='POST'){
        if(rateLimit(req,res,'document-manager-processed-copy',10,60_000))return;
        if(uploads>=maxUploads)throw fail(429,'Uploads are busy. Please retry.');
        uploads++;
        try{return send(201,{ok:true,document:await saveProcessed(db,bucket,req,id,actor)});}
        finally{uploads--;}
      }
      if (uuid.test(id) && req.method === 'GET') {
        if (route === '/' + id) {
          const row=(await db.collection(collection).doc(id).get()).data();
          if (!row || !retainedStates.includes(row.state)) throw fail(404,'Document not found.');
          return send(200,{ok:true,document:publicRecord(id,row)});
        }
        if (route === '/' + id + '/original') return await serveOriginal(db,bucket,res,id,false,undefined,actor);
        if (route === '/' + id + '/preview') return await serveOriginal(db,bucket,res,id,true,undefined,actor);
      }
      return send(404,{ok:false,error:'Document Manager endpoint not found.'});
    } catch (error) {
      if (res.headersSent || res.destroyed) { if (!res.destroyed) res.destroy(); return; }
      const code = error.httpStatus || (error instanceof SyntaxError ? 400 : 503);
      return send(code,{ok:false,error:error.httpStatus ? error.message :
        code === 400 ? 'Invalid request.' : 'Document Manager is temporarily unavailable. Please retry.',
        ...(error.duplicateDocuments && {duplicateDocuments:error.duplicateDocuments})});
    }
  };
  handler.importOriginal=async ({id,actor,query,contentType,bytes,source})=>{
    if (!uuid.test(id) || !actor?.uid || source?.type!=='gmail' || typeof source.key!=='string') throw fail(400,'Invalid import request.');
    const db=getDb();
    if (!db) throw fail(503,'Document Manager database is not configured.');
    const bucket=await privateBucket();
    if (uploads>=maxUploads) throw fail(429,'Uploads are busy. Please retry.');
    uploads++;
    try { return await ingest(db,bucket,query,contentType,bytes,id,actor,source); }
    finally { uploads--; }
  };
  return handler;
}

async function read(req, max) {
  const declared = req.headers['content-length'];
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > max)) {
    req.resume();
    throw fail(413, 'File exceeds the upload limit.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size += chunk.length;
    if (size > max) {
      req.resume();
      throw fail(413, 'File exceeds the upload limit.');
    }
    chunks.push(chunk);
  }
  if (!size) throw fail(400, 'The file is empty.');
  return Buffer.concat(chunks,size);
}

module.exports = {createDocumentManager};

