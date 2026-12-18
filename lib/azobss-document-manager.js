'use strict';

const {createHash, randomUUID} = require('node:crypto');
const {pipeline} = require('node:stream/promises');
const receiptFields = require('../assets/js/azobss-receipt-fields');
const intelligence = require('./azobss-document-intelligence');

const collection = 'azBusinessDocuments';
const folderCollection = 'azBusinessDocumentFolders';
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
  webp: 'image/webp', txt: 'text/plain', csv: 'text/csv'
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

function publicRecord(id, data) {
  const {title, originalName, contentType, folderId, size, createdAtMs, receiptName} = data;
  return {id, title, originalName, contentType, folderId, size, createdAtMs,...(receiptName && {receiptName})};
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
  if (text.length > 12000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text) ||
      supplier.length > 96 || reference.length > 48 || /[\p{Cc}\p{Cf}]/u.test(supplier+reference) ||
      (date && !receiptFields.isDate(date)) || (amount && !/^\d{1,12}\.\d{2}$/.test(amount)) ||
      (currency && !/^[A-Z]{3}$/.test(currency)) || !Number.isInteger(page) || page < 1 || page > 10000 ||
      !receiptFields.validCrop(crop) || !['ocr','pdf-text','manual'].includes(source) ||
      (confidence !== null && (!Number.isFinite(confidence) || confidence < 0 || confidence > 100))) {
    throw fail(400,'Check the receipt fields and crop bounds.');
  }
  if (!text && !supplier && !reference && !date && !amount) throw fail(400,'Enter receipt details or run OCR first.');
  const {left,top,width,height} = crop;
  return {supplier,reference,date,amount,currency,text,page,crop:{left,top,width,height},source,
    confidence:confidence === null ? null : Math.round(confidence)};
}
function storageKey(id) {
  return 'document-manager/original/' + id;
}
function equalHeader(bytes, offset, signature) {
  return bytes.subarray(offset, offset + signature.length).equals(signature);
}
async function fileType(name, header, bytes, inspectImage) {
  if (/[\\/]/u.test(name) || name.includes('..')) throw fail(400, 'Invalid file name.');
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const type = Object.hasOwn(formats, ext) && formats[ext];
  const declared = String(header || '').split(';')[0].trim().toLowerCase();
  if (!type || (declared && declared !== 'application/octet-stream' && declared !== type &&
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
  if (valid[type]) {
    if (!valid[type]()) throw fail(415, 'File content does not match its extension.');
  } else {
    let text;
    try { text = new TextDecoder('utf-8', {fatal:true}).decode(bytes); }
    catch { throw fail(415, 'Only UTF-8 text files are supported.'); }
    if (!text.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw fail(415, 'Invalid text file.');
  }
  if (type.startsWith('image/')) {
    try {
      const actual = await inspectImage(bytes);
      if (actual !== type.slice(6)) throw new Error('Image format mismatch');
    } catch {
      throw fail(415, 'Image could not be decoded within the supported limits.');
    }
  }
  return type;
}

function createDocumentManager({authenticate, getDb, getBucket, rateLimit, json, securityHeaders,
  inspectImage, documentId, aggregate, maxBytes = 12 * 1024 * 1024,
  maxUploads = 2, now = Date.now}) {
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

  async function folder(db, id) {
    const root = categories.find(item => item.id === id);
    if (root) return root;
    if (!uuid.test(id)) throw fail(400, 'Choose a valid folder.');
    const snap = await db.collection(folderCollection).doc(id).get();
    if (!snap.exists) throw fail(404, 'Folder not found.');
    const {name, parentId} = snap.data();
    return {id, name, parentId};
  }

  async function addFolder(db, body, actor) {
    const parent = body.parentId ? await folder(db, body.parentId) : null;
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
      const count = record.data()?.count || 0;
      if (count >= 500) throw fail(409, 'Folder limit reached.');
      tx.create(folders.doc(id),{name,parentId,depth,createdAtMs:now(),createdBy:actor.uid});
      tx.set(counter,{count:count + 1});
    });
    return {id, name, parentId};
  }

  async function list(db, q) {
    const search = normalize(String(q.q || ''));
    const folderId = String(q.folder || '');
    if (search && (Array.from(search).length < 2 || Array.from(search).length > 32)) {
      throw fail(400, 'Enter 2 to 32 searchable characters.');
    }
    if (folderId) await folder(db, folderId);
    let query = db.collection(collection).where('state', '==', 'ready');
    if (folderId) query = query.where('folderId', '==', folderId);
    if (search) query = query.where('searchPrefixes', 'array-contains', search);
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

  async function ingest(db,bucket,query,header,bytes,id,actor,source=null) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length>maxBytes) throw fail(413,'File is empty or exceeds the upload limit.');
    const originalName = label(query.name, 180);
    const parent = await folder(db, String(query.folder || 'other'));
    const title = label(query.title || originalName, 180);
    const contentType = await fileType(originalName, header, bytes, inspectImage);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const lookup = db.collection(collection).doc(id);
    const data = {title, originalName, contentType, folderId:parent.id, size:bytes.length, sha256,
      createdBy:actor.uid, createdAtMs:now(), uploadTitle:title, uploadFolderId:parent.id,
      searchPrefixes:prefixes(title, originalName), state:'pending',...(source?{importSource:source}:{})};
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
      if (query.keepBoth !== true) {
        const matches = (await tx.get(db.collection(collection).where('sha256','==',sha256).limit(25))).docs;
        const ready = matches.filter(doc => doc.data().state === 'ready');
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
    await lookup.update({state:'ready'});
    return publicRecord(id, data);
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
      const update = {title,folderId:destination.id,searchPrefixes:receiptPrefixes(title,row.originalName,row.receipt),
        updatedAtMs:now(),updatedBy:actor.uid};
      tx.update(lookup,update);
      return publicRecord(id,{...row,...update});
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

  async function saveReceipt(db,req,id,actor) {
    const body = JSON.parse((await read(req,65536)).toString('utf8'));
    const receipt = {...parseReceipt(body),reviewedAtMs:now(),reviewedBy:actor.uid};
    const lookup = db.collection(collection).doc(id);
    return db.runTransaction(async tx => {
      const row = receiptRecord((await tx.get(lookup)).data());
      if (row.contentType !== 'application/pdf' && receipt.page !== 1) throw fail(400,'A receipt photo has one page.');
      const suggested = receiptFields.suggestedName(receipt,row.originalName);
      const receiptName = body.rename === true && suggested ? suggested : row.receiptName || '';
      const title = body.rename === true && suggested ? suggested : row.title;
      const suggestion = intelligence.categoryFor(row,receipt);
      const categoryApplied = row.folderId === 'other' && body.autoCategory === true && !!suggestion;
      const folderId = categoryApplied ? suggestion.id : row.folderId;
      const update = {receipt,receiptName,title,folderId,receiptMatchKeys:intelligence.receiptKeys(receipt),
        searchPrefixes:receiptPrefixes(title,row.originalName,receipt),updatedAtMs:now(),updatedBy:actor.uid};
      tx.update(lookup,update);
      return {document:publicRecord(id,{...row,...update}),receipt,categoryApplied};
    });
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
      const update = {folderId:suggestion.id,updatedAtMs:now(),updatedBy:actor.uid};
      tx.update(ref,update);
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
      }
      // Only Document Manager records receive a reciprocal link.
      setLink(sourceRef,row,type,targetId,publicTarget?.label || '');
      if (type === 'document' && target?.state === 'ready') setLink(targetRef,target,'document',id,row.title);
    });
  }

  async function serveOriginal(db, bucket, res, id, preview) {
    const snap = await db.collection(collection).doc(id).get();
    const row = snap.data();
    if (!row || row.state !== 'ready') throw fail(404, 'Document not found.');
    if (preview && row.contentType !== 'application/pdf' && !row.contentType.startsWith('image/')) {
      throw fail(415, 'Preview is available for PDF and image files.');
    }
    const file = bucket.file(storageKey(id));
    const [meta] = await file.getMetadata();
    if (Number(meta.size) !== row.size || meta.metadata?.sha256 !== row.sha256) throw fail(503, 'Original is temporarily unavailable.');
    const filename = encodeURIComponent(row.originalName).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16));
    res.writeHead(200, securityHeaders({
      'Content-Type':row.contentType, 'Content-Length':row.size,
      ...(!preview && {'Content-Disposition':"attachment; filename*=UTF-8''" + filename}),
      'Content-Security-Policy':"default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy':'same-site',
      'Referrer-Policy':'no-referrer', 'Cache-Control':'private, no-store'
    }));
    await pipeline(bucket.file(storageKey(id), {generation:meta.generation}).createReadStream(), res);
  }

  const handler=async function documentManager(req, res, parsed) {
    const {pathname} = parsed;
    const route = pathname.slice(base.length);
    const send = (code, data) => json(res, code, data);
    try {
      if (!/^Bearer [^\s]+$/i.test(String(req.headers.authorization || ''))) return send(401,{ok:false,error:'Administrator sign-in required.'});
      if (rateLimit(req,res,'document-manager-auth',160,60_000)) return;
      const actor = await authenticate(req.headers.authorization.slice(7));
      if (!actor?.uid) return send(403,{ok:false,error:'Administrator access required.'});
      const db = getDb();
      if (!db) throw fail(503, 'Document Manager database is not configured.');
      const bucket = await privateBucket();

      if (req.method === 'GET' && route === '/status') return send(200,{ok:true,maxBytes});
      if (req.method === 'GET' && route === '/folders') {
        const snap = await db.collection(folderCollection).orderBy('name').limit(500).get();
        const folders = snap.docs.map(item => { const {name,parentId} = item.data(); return {id:item.id,name,parentId}; });
        return send(200,{ok:true,folders:categories.concat(folders)});
      }
      if (req.method === 'POST' && route === '/folders') {
        if (rateLimit(req,res,'document-manager-folders',10,60_000)) return;
        const body = JSON.parse((await read(req,4096)).toString('utf8'));
        if (!body || Array.isArray(body) || typeof body !== 'object') throw fail(400, 'Invalid folder details.');
        return send(201,{ok:true,folder:await addFolder(db,body,actor)});
      }
      if (req.method === 'GET' && route === '/summary') {
        const all = db.collection(collection).where('state','==','ready');
        const localMonth = new Date(now() + 8 * 3600_000);
        const start = Date.UTC(localMonth.getUTCFullYear(),localMonth.getUTCMonth(),1) - 8 * 3600_000;
        const [totals, monthly] = await Promise.all([
          all.aggregate({total:aggregate.count(), bytes:aggregate.sum('size')}).get(),
          all.where('createdAtMs','>=',start).orderBy('createdAtMs','desc').count().get()
        ]);
        return send(200,{ok:true,...totals.data(),thisMonth:monthly.data().count});
      }
      if (req.method === 'POST' && route === '/search') {
        const filters = JSON.parse((await read(req,4096)).toString('utf8'));
        if (!filters || Array.isArray(filters) || typeof filters !== 'object') throw fail(400, 'Invalid search filters.');
        return send(200,{ok:true,...await list(db,filters)});
      }
      const id = route.split('/')[1] || '';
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
      if (uuid.test(id) && req.method === 'GET') {
        if (route === '/' + id) return send(200,{ok:true,document:publicRecord(id,
          readyDocument((await db.collection(collection).doc(id).get()).data()))});
        if (route === '/' + id + '/original') return await serveOriginal(db,bucket,res,id,false);
        if (route === '/' + id + '/preview') return await serveOriginal(db,bucket,res,id,true);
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

