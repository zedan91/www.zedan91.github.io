'use strict';

const {randomUUID,timingSafeEqual}=require('node:crypto');
const {once}=require('node:events');
const {pipeline}=require('node:stream/promises');
const {hash,fail,createDrive,makeDriveToken}=require('./azobss-document-drive.cjs');
const {COLLECTIONS,codec}=require('./azobss-finance-service.cjs');

const docs='azBusinessDocuments';
const folders='azBusinessDocumentFolders';
const jobs='azBusinessBackupRuns';
const erpRecords='azBusinessErpRecords';
const sources=[docs,folders,...Object.values(COLLECTIONS),'receipts',erpRecords,'azBusinessDocumentHistory','azBusinessDocumentPermissions'];
const idPattern=/^[A-Za-z0-9_-]{1,180}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const shaPattern=/^[a-f0-9]{64}$/;
const maxOriginal=25*1024*1024;
const maxParts=1500;
const builtIn={
  supplier:'Supplier Invoices & Receipts',expenses:'Business Expenses & Receipts',
  sales:'Sales Invoices & Receipts',bank:'Bank Statements & Transactions',
  company:'Company Registration & Documents',tax:'Tax & Accounting',warranty:'Warranty & RMA',
  service:'Customer Service & Repair Records',inventory:'Stock & Inventory',assets:'Business Assets',
  gateways:'Payment Gateways & Merchants',staff:'Staff & Payroll',contracts:'Agreements & Contracts',
  quotations:'Quotations & Purchase Orders',other:'Other Documents'
};

function check(value,pattern,label) {
  if (typeof value!=='string' || !pattern.test(value)) throw fail(400,'Invalid '+label+'.');
  return value;
}
function recordId(value) {
  if (typeof value!=='string' || !value || Buffer.byteLength(value)>1500 ||
      value.includes('/') || value==='.' || value==='..' || /^__.*__$/.test(value)) throw fail(400,'Invalid backup record ID.');
  return value;
}

function pack(value) {
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return {t:'bytes',v:Buffer.from(value).toString('base64')};
  if (value instanceof Date) return {t:'date',v:value.toISOString()};
  if (typeof value?.toMillis==='function' && Number.isInteger(value.seconds)) return {t:'timestamp',v:[value.seconds,value.nanoseconds]};
  if (typeof value?.path==='string' && typeof value?.get==='function') return {t:'reference',v:value.path};
  if (typeof value?.latitude==='number' && typeof value?.longitude==='number' && typeof value.isEqual==='function') {
    return {t:'geo',v:[value.latitude,value.longitude]};
  }
  if (Array.isArray(value)) return {t:'array',v:value.map(pack)};
  if (value && typeof value==='object') return {t:'map',v:Object.keys(value).sort().map(key=>[key,pack(value[key])])};
  if (typeof value==='number' && !Number.isFinite(value)) return {t:'number',v:String(value)};
  return {t:'value',v:value};
}

function unpack(value,db,types) {
  switch (value?.t) {
    case 'bytes': return Buffer.from(value.v,'base64');
    case 'date': return new Date(value.v);
    case 'timestamp': return new types.Timestamp(...value.v);
    case 'reference': return db.doc(value.v);
    case 'geo': return new types.GeoPoint(...value.v);
    case 'array': return value.v.map(item=>unpack(item,db,types));
    case 'map': return Object.fromEntries(value.v.map(([key,item])=>[key,unpack(item,db,types)]));
    case 'number': return Number(value.v);
    case 'value': return value.v;
    default: throw fail(409,'Unknown backup data format.');
  }
}

function originalValid(row) {
  if (!['ready','archived','trashed'].includes(row?.state) || !shaPattern.test(row.sha256 || '') || !Number.isSafeInteger(row.size) ||
      row.size<1 || row.size>maxOriginal || typeof row.contentType!=='string') {
    throw fail(409,'Document metadata is invalid.');
  }
}

async function originalBytes(bucket,id,row) {
  check(id,uuid,'document ID');
  originalValid(row);
  const file=bucket.file('document-manager/original/'+id);
  const [meta]=await file.getMetadata();
  if (Number(meta.size)!==row.size || meta.metadata?.sha256!==row.sha256) throw fail(409,'Original metadata checksum mismatch.');
  const [bytes]=await bucket.file(file.name,{generation:meta.generation}).download();
  if (bytes.length!==row.size || hash(bytes)!==row.sha256) throw fail(409,'Original SHA-256 mismatch.');
  return bytes;
}

const malaysiaDate=ms=>new Date(ms+8*3600000).toISOString().slice(0,10);
const safeName=value=>String(value || 'Unknown').normalize('NFKC').replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu,'_')
  .replace(/^\.+|[. ]+$/g,'').slice(0,120) || 'Unknown';
const dateOf=row=>/^\d{4}-\d{2}-\d{2}$/.test(row.receipt?.date || '')?row.receipt.date:malaysiaDate(row.createdAtMs);

function safeFilter(input={}) {
  const selected=input.selected || [];
  if (!Array.isArray(selected) || selected.length>250) throw fail(400,'Select up to 250 documents.');
  selected.forEach(id=>check(id,uuid,'document ID'));
  const date=/^\d{4}-\d{2}-\d{2}$/;
  for (const value of [input.from,input.to]) if (value && (!date.test(value) || !Number.isFinite(Date.parse(value+'T00:00:00Z')) ||
      new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)) {
    throw fail(400,'Use valid dates in YYYY-MM-DD format.');
  }
  if (input.from && input.to && input.from>input.to) throw fail(400,'Start date must be before end date.');
  return {selected:new Set(selected),folder:input.folder?check(input.folder,idPattern,'folder ID'):'',
    supplier:String(input.supplier || '').trim().toLowerCase().slice(0,96),from:input.from || '',to:input.to || '',
    receiptState:['processed','unprocessed'].includes(input.receiptState)?input.receiptState:''};
}

function belongs(folderId,ancestor,tree) {
  const visited=new Set();
  for (let id=folderId;id && !visited.has(id);id=tree[id]?.parentId) {
    if (id===ancestor) return true;
    visited.add(id);
  }
  return false;
}

function pathFor(row,id,tree) {
  const names=[];
  const visited=new Set();
  for (let folder=row.folderId;folder && !visited.has(folder);folder=tree[folder]?.parentId) {
    visited.add(folder);
    names.unshift(safeName(tree[folder]?.name || builtIn[folder] || folder));
  }
  return [dateOf(row).slice(0,4),...names,id+'-'+safeName(row.receiptName || row.originalName)].join('/');
}

async function folderTree(db) {
  const snapshot=await db.collection(folders).limit(518).get();
  if (snapshot.size>517) throw fail(409,'Folder limit exceeded.');
  return Object.fromEntries(snapshot.docs.map(doc=>[doc.id,doc.data()]));
}

async function* selectedDocuments(db,input={}) {
  const filter=safeFilter(input);
  const tree=await folderTree(db);
  const matches=(id,row)=>{
    if (row?.state!=='ready') return false;
    if (filter.selected.size && !filter.selected.has(id)) return false;
    if (filter.folder && !belongs(row.folderId,filter.folder,tree)) return false;
    if (filter.supplier && !String(row.receipt?.supplier || '').toLowerCase().includes(filter.supplier)) return false;
    const date=dateOf(row);
    if (filter.from && date<filter.from || filter.to && date>filter.to) return false;
    if (filter.receiptState && Boolean(row.receipt)!==(filter.receiptState==='processed')) return false;
    return true;
  };
  if (filter.selected.size) {
    for (const id of filter.selected) {
      const snapshot=await db.collection(docs).doc(id).get();
      const row=snapshot.data();
      if (matches(id,row)) yield {id,row,path:pathFor(row,id,tree)};
    }
    return;
  }
  let cursor='';
  for (;;) {
    let query=db.collection(docs).where('state','==','ready').orderBy('__name__').limit(100);
    if (cursor) query=query.startAfter(cursor);
    const result=await query.get();
    for (const snapshot of result.docs) {
      const row=snapshot.data();
      if (matches(snapshot.id,row)) yield {id:snapshot.id,row,path:pathFor(row,snapshot.id,tree)};
    }
    if (result.size<100) break;
    cursor=result.docs.at(-1).id;
  }
}

async function appendZip(archive,bytes,name) {
  const completed=once(archive,'entry');
  archive.append(bytes,{name});
  await completed;
}

async function streamZip(db,bucket,res,input,headers) {
  // Validate the filters before sending a status and then stream one file at a time.
  safeFilter(input);
  const archive=require('archiver')('zip',{zlib:{level:3},forceZip64:true});
  res.writeHead(200,headers);
  const output=pipeline(archive,res);
  output.catch(()=>{});
  try {
    let count=0;
    for await (const {id,row,path} of selectedDocuments(db,input)) {
      if (res.destroyed) throw fail(499,'Export cancelled.');
      await appendZip(archive,await originalBytes(bucket,id,row),path);
      await appendZip(archive,Buffer.from(JSON.stringify({id,path,data:pack(row)},null,2)),'metadata/'+id+'.json');
      count++;
    }
    await appendZip(archive,Buffer.from(JSON.stringify({format:'azobss-document-export',version:1,documents:count},null,2)),'manifest.json');
    const finalizing=archive.finalize();
    await Promise.all([finalizing,output]);
  } catch (error) {
    archive.destroy(error);
    if (!res.destroyed) res.destroy();
    await output.catch(()=>{});
    throw error;
  }
}

function makeBackup({db,bucket,drive,types,scope=bucket.name,financeSecret,signingSecret=financeSecret,now=Date.now}) {
  const collection=db.collection(jobs);
  const lock=collection.doc('active');
  const publicRun=({id,status,mode,createdAt,finishedAt,processed,reused,uploaded,bytes,sourceIndex,parts,error,manifest,leaseUntil,failedRecord,retryAt,retryAttempts})=>
    ({id,status,mode,createdAt,finishedAt:finishedAt || null,processed,reused,uploaded,bytes,
      sourceIndex,partCount:parts.length,error:error || '',manifest:manifest || null,leaseUntil:leaseUntil || 0,
      failedRecord:failedRecord || null,retryAt:retryAt || 0,retryAttempts:retryAttempts || 0});
  function configured() {
    if (!drive || typeof signingSecret!=='string' || Buffer.byteLength(signingSecret)<24) {
      throw fail(503,'Google Drive backup or backup signing key is not configured.');
    }
    return drive;
  }

  async function status() {
    const [active,recent]=await Promise.all([lock.get(),collection.orderBy('createdAt','desc').limit(100).get()]);
    const runs=recent.docs.map(doc=>publicRun(doc.data())).sort((a,b)=>b.createdAt-a.createdAt);
    const activeId=active.data()?.runId;
    if (activeId && !runs.some(row=>row.id===activeId)) {
      const row=(await collection.doc(activeId).get()).data();
      if (row) runs.unshift(publicRun(row));
    }
    const last=await collection.doc('last-success').get();
    return {configured:!!drive && typeof signingSecret==='string' && Buffer.byteLength(signingSecret)>=24,
      runs,activeId:activeId || null,lastSuccessful:last.data()?.finishedAt || null};
  }

  async function start(mode,requestedId) {
    configured();
    if (!['full','incremental'].includes(mode)) throw fail(400,'Choose a backup mode.');
    const id=requestedId?check(requestedId,idPattern,'backup run ID'):randomUUID();
    const ref=collection.doc(id);
    const anchor=(await db.collection(docs).limit(1).get()).readTime;
    return db.runTransaction(async tx=>{
      const [active,old]=await tx.getAll(lock,ref);
      if (old.exists) return publicRun(old.data());
      const previous=active.data()?.runId;
      if (previous) {
        const row=(await tx.get(collection.doc(previous))).data();
        if (row?.status==='running') return publicRun(row);
      }
      const row={kind:'run',id,mode,status:'running',createdAt:now(),snapshotAt:anchor,
        sourceIndex:0,cursor:'',parts:[],processed:0,reused:0,uploaded:0,bytes:0,lease:'',leaseUntil:0,retryAt:0,retryAttempts:0};
      tx.create(ref,row);
      tx.set(lock,{runId:id});
      return publicRun(row);
    });
  }

  async function step(id) {
    const remote=configured();
    const ref=collection.doc(check(id,idPattern,'backup run ID'));
    const lease=randomUUID();
    const row=await db.runTransaction(async tx=>{
      const snapshot=await tx.get(ref);
      const value=snapshot.data();
      if (value?.kind!=='run') throw fail(404,'Backup run not found.');
      if (value.status!=='running' || value.leaseUntil>now() || value.retryAt>now()) return {...value,busy:true};
      const pending={...value,lease,leaseUntil:now()+10*60*1000};
      tx.update(ref,{lease,leaseUntil:pending.leaseUntil});
      return pending;
    });
    if (row.busy) return publicRun(row);
    async function finish(update) {
      return db.runTransaction(async tx=>{
        const value=(await tx.get(ref)).data();
        if (value.lease!==lease || value.status!=='running') return publicRun(value);
        const next={...value,retryAt:0,retryAttempts:0,error:'',failedRecord:null,...update,lease:'',leaseUntil:0};
        tx.set(ref,next);
        if (next.status==='complete') tx.set(collection.doc('last-success'),{id,finishedAt:next.finishedAt});
        return publicRun(next);
      });
    }
    let failedRecord=null;
    try {
      await remote.folder();
      if (now()-row.snapshotAt.toMillis()>55*60*1000) throw fail(409,'Backup snapshot expired. Start a new run.');
      if (row.parts.length>=maxParts) throw fail(409,'Backup is too large for a single snapshot.');
      if (row.sourceIndex>=sources.length) {
        const content={format:'azobss-business-backup',version:1,scope,id,mode:row.mode,
          snapshotAt:row.snapshotAt.toMillis(),parts:row.parts,processed:row.processed,
          financeKeyCheck:row.financeKeyCheck || '',erpKeyCheck:row.erpKeyCheck || ''};
        const signature=codec(signingSecret).id('document-backup-manifest-v1',content);
        const manifest={...content,signature};
        const file=await remote.put('manifest-'+id,'AZOBSS-backup-manifest-'+id+'.json',Buffer.from(JSON.stringify(manifest)));
        return finish({status:'complete',finishedAt:now(),manifest:{id:file.id,sha256:file.sha256,size:file.size}});
      }
      const source=sources[row.sourceIndex];
      const limit=source===docs?3:15;
      let query=db.collection(source).orderBy('__name__').limit(limit);
      if (source===docs) query=query.where('state','in',['ready','archived','trashed','purged']);
      if (row.cursor) query=query.startAfter(row.cursor);
      const page=await db.runTransaction(tx=>tx.get(query),{readOnly:true,readTime:row.snapshotAt});
      const entries=[];
      let reused=0,uploaded=0,bytes=0;
      for (const snapshot of page.docs) {
        failedRecord={source,id:snapshot.id};
        const value=snapshot.data();
        let original=null;
        if (source===docs && value.state!=='purged') {
          const data=await originalBytes(bucket,snapshot.id,value);
          const blob=await remote.put('blob-'+value.sha256,'AZOBSS-original-'+value.sha256, data,
            row.mode==='full'?{runKey:hash(Buffer.from(id+'|'+snapshot.id))}:{});
          original={id:blob.id,sha256:blob.sha256,size:blob.size};
          if (blob.reused && row.mode==='incremental') reused++;
          else uploaded++;
          bytes+=blob.size;
        }
        entries.push({id:snapshot.id,data:pack(value),...(original?{original}:{})});
      }
      const parts=[...row.parts];
      failedRecord=null;
      if (entries.length) {
        const partIndex=parts.length;
        const encoded=Buffer.from(JSON.stringify({format:'azobss-backup-part',version:1,scope,runId:id,partIndex,source,entries}));
        const part=await remote.put('part-'+id+'-'+partIndex,'AZOBSS-backup-part-'+id+'-'+partIndex+'.json',encoded);
        parts.push({id:part.id,sha256:part.sha256,size:part.size,source,count:entries.length});
      }
      const done=page.size<limit;
      const financeKeyCheck=source===COLLECTIONS.settings?page.docs.find(doc=>doc.id==='current')?.data().keyCheck:'';
      const erpKeyCheck=source===erpRecords && page.size?page.docs[0].data().keyCheck:'';
      if (erpKeyCheck && (row.erpKeyCheck && row.erpKeyCheck!==erpKeyCheck ||
          page.docs.some(doc=>doc.data().keyCheck!==erpKeyCheck))) throw fail(409,'ERP backup encryption keys differ.');
      return finish({parts,sourceIndex:row.sourceIndex+Number(done),cursor:done?'':page.docs.at(-1).id,
        ...(financeKeyCheck?{financeKeyCheck}:{}),
        ...(erpKeyCheck?{erpKeyCheck}:{}),
        processed:row.processed+page.size,reused:row.reused+reused,uploaded:row.uploaded+uploaded,bytes:row.bytes+bytes});
    } catch (error) {
      const retryAttempts=(row.retryAttempts || 0)+1;
      const retryDelay=Math.max(30000*retryAttempts,Math.min(300000,error.retryAfterMs || 0));
      if (error.retryable && retryAttempts<=8 && now()+retryDelay<row.snapshotAt.toMillis()+55*60*1000) {
        return finish({status:'running',retryAt:now()+retryDelay,retryAttempts,failedRecord,
          error:'Google Drive is temporarily unavailable. Backup will resume automatically.'});
      }
      return finish({status:'failed',finishedAt:now(),failedRecord,error:error.statusCode?error.message:'Backup could not finish. Start a new run to retry.'});
    }
  }

  async function loadManifest(id,expected) {
    const remote=configured();
    await remote.folder();
    const row=await remote.metadata(check(id,idPattern,'manifest file ID'));
    if (!/^AZOBSS-backup-manifest-[A-Za-z0-9_-]+\.json$/.test(row.name || '')) throw fail(409,'Choose a backup manifest.');
    const checksum=check(expected || row.sha256Checksum,shaPattern,'manifest checksum');
    const raw=await remote.download(id,checksum,5*1024*1024,row);
    const manifest=JSON.parse(raw.toString());
    const {signature,...content}=manifest;
    const calculated=codec(signingSecret).id('document-backup-manifest-v1',content);
    if (signature!==calculated) throw fail(409,'Backup manifest signature could not be verified.');
    if (manifest.format!=='azobss-business-backup' || manifest.version!==1 || manifest.scope!==scope ||
        !Array.isArray(manifest.parts) || manifest.parts.length>maxParts ||
        manifest.parts.some(part=>!sources.includes(part.source) || !shaPattern.test(part.sha256 || ''))) {
      throw fail(409,'Backup manifest is incompatible with this installation.');
    }
    return {manifest,checksum};
  }

  async function discover() {
    const remote=configured();
    await remote.folder();
    const result=[];
    for (const row of await remote.manifests()) {
      try {
        const {manifest,checksum}=await loadManifest(row.id,row.sha256Checksum);
        result.push({id:row.id,sha256:checksum,runId:manifest.id,snapshotAt:manifest.snapshotAt,
          partCount:manifest.parts.length,processed:manifest.processed});
      } catch (error) {
        // An incompatible or damaged manifest cannot be advertised as a backup.
        if (error.statusCode>=500) throw error;
      }
    }
    return result;
  }

  async function part(input,restore=false) {
    const {manifest}=await loadManifest(input.manifestId,input.sha256);
    if (restore && manifest.financeKeyCheck && manifest.financeKeyCheck!==codec(financeSecret).id('finance-key-version',1)) {
      throw fail(409,'Restore requires the original finance encryption key.');
    }
    if (restore && manifest.erpKeyCheck && manifest.erpKeyCheck!==codec(financeSecret).id('business-erp-key-v1')) {
      throw fail(409,'Restore requires the original ERP encryption key.');
    }
    const index=Number(input.index);
    if (!Number.isInteger(index) || index<0 || index>=manifest.parts.length) throw fail(400,'Invalid backup part.');
    const info=manifest.parts[index];
    const bytes=await configured().download(info.id,info.sha256);
    const value=JSON.parse(bytes.toString());
    if (value.format!=='azobss-backup-part' || value.version!==1 || value.scope!==scope || value.runId!==manifest.id ||
        value.source!==info.source || value.partIndex!==index || !Array.isArray(value.entries) ||
        value.entries.length!==info.count || value.entries.length>15) throw fail(409,'Backup part does not match its manifest.');
    let restored=0,existing=0,conflicts=0;
    const records=[];
    for (const entry of value.entries) {
      recordId(entry.id);
      const row=unpack(entry.data,db,types);
      let original=null;
      if (value.source===docs && row.state!=='purged') {
        check(entry.id,uuid,'document ID');
        originalValid(row);
        if (entry.original?.sha256!==row.sha256 || entry.original.size!==row.size) throw fail(409,'Original reference mismatch.');
        original=await configured().download(entry.original.id,row.sha256,maxOriginal);
        if (original.length!==row.size) throw fail(409,'Original size mismatch.');
      }
      // Finance ciphertext uses the existing, independent finance encryption key.
      if (restore && value.source===COLLECTIONS.settings && entry.id==='current' &&
          row.keyCheck!==codec(financeSecret).id('finance-key-version',1)) {
        throw fail(409,'Restore requires the original finance encryption key.');
      }
      records.push({entry,row,original});
    }
    if (restore) {
      // The caller verifies all parts first. Restore is additive and can be retried.
      for (const {entry,row,original} of records) {
        const ref=db.collection(value.source).doc(entry.id);
        const current=(await ref.get()).data();
        if (current) {
          const equal=JSON.stringify(pack(current))===JSON.stringify(pack(row));
          if (!equal) conflicts++;
          else existing++;
          // Repair an absent original for an unchanged ready document.
          if (!equal || !original) continue;
        }
        if (original) {
          const file=bucket.file('document-manager/original/'+entry.id);
          try {
            await file.save(original,{resumable:false,validation:'crc32c',preconditionOpts:{ifGenerationMatch:0},
              metadata:{contentType:row.contentType,cacheControl:'private, no-store',metadata:{sha256:row.sha256}}});
          } catch (error) {
            if (Number(error.code)!==412) throw error;
            await originalBytes(bucket,entry.id,row);
          }
        }
        if (!current) {
          try {
            if(value.source===docs&&(!Object.hasOwn(row,'searchTitleKey')||!Object.hasOwn(row,'searchAmountSen'))){
              await db.runTransaction(async tx=>{
                tx.create(ref,row);
                tx.set(db.collection(folders).doc('_search-sort'),{version:1,status:'running',cursor:'',processed:0,updatedAtMs:Date.now(),updatedBy:'backup-restore'});
              });
            }else await ref.create(value.source==='azBusinessDocumentPermissions'?{...row,enabled:false}:row);
            restored++;
          }
          catch (error) {
            if (Number(error.code)!==6) throw error;
            conflicts++;
          }
        }
      }
    }
    return {index,parts:manifest.parts.length,verified:records.length,restored,existing,conflicts};
  }

  async function downloadBackup(input,res,headers) {
    const {manifest}=await loadManifest(input.manifestId,input.sha256);
    const archive=require('archiver')('zip',{zlib:{level:3},forceZip64:true});
    res.writeHead(200,headers);
    const output=pipeline(archive,res);
    output.catch(()=>{});
    try {
      await appendZip(archive,Buffer.from(JSON.stringify(manifest,null,2)),'manifest.json');
      for (const [index,info] of manifest.parts.entries()) {
        if (res.destroyed) throw fail(499,'Download cancelled.');
        const bytes=await configured().download(info.id,info.sha256);
        const value=JSON.parse(bytes.toString());
        if (value.source!==info.source || value.partIndex!==index || value.runId!==manifest.id ||
            value.scope!==scope || !Array.isArray(value.entries) || value.entries.length!==info.count) throw fail(409,'Backup part mismatch.');
        await appendZip(archive,bytes,'parts/'+String(index).padStart(6,'0')+'.json');
        if (value.source===docs) {
          for (const entry of value.entries) {
            check(entry.id,uuid,'document ID');
            const row=unpack(entry.data,db,types);
            if(row.state==='purged')continue;
            originalValid(row);
            if (entry.original?.sha256!==row.sha256 || entry.original.size!==row.size) throw fail(409,'Original reference mismatch.');
            const original=await configured().download(entry.original.id,row.sha256,maxOriginal);
            if (original.length!==row.size) throw fail(409,'Original size mismatch.');
            await appendZip(archive,original,'originals/'+entry.id+'-'+safeName(row.originalName));
          }
        }
      }
      await Promise.all([archive.finalize(),output]);
    } catch (error) {
      archive.destroy(error);
      if (!res.destroyed) res.destroy();
      await output.catch(()=>{});
      throw error;
    }
  }

  return {status,start,step,loadManifest,discover,part,downloadBackup};
}

async function privateBucket(getBucket) {
  const bucket=getBucket();
  if (!bucket) throw fail(503,'Document Manager storage is not configured.');
  const [metadata]=await bucket.getMetadata();
  if (metadata.iamConfiguration?.publicAccessPrevention!=='enforced' ||
      metadata.iamConfiguration?.uniformBucketLevelAccess?.enabled!==true) throw fail(503,'A private backup source bucket is required.');
  return bucket;
}

function schedulerAuthorized(req,secret) {
  const supplied=String(req.headers['x-azobss-backup-key'] || '');
  if (typeof secret!=='string' || secret.length<32 || supplied.length!==secret.length) return false;
  return timingSafeEqual(Buffer.from(hash(Buffer.from(supplied)),'hex'),Buffer.from(hash(Buffer.from(secret)),'hex'));
}

async function readJson(req) {
  const chunks=[];
  let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>64*1024) throw fail(413,'Backup request is too large.');
    chunks.push(chunk);
  }
  let data;
  try { data=JSON.parse(Buffer.concat(chunks).toString() || '{}'); }
  catch (_) { throw fail(400,'Invalid backup request.'); }
  if (!data || typeof data!=='object' || Array.isArray(data)) throw fail(400,'Invalid backup request.');
  return data;
}

function createBackupRoute({authenticate,getDb,getBucket,types,json,securityHeaders,rateLimit=()=>false,
  env=process.env,drive:driveOverride,financeSecret=env.AZOBSS_FINANCE_DATA_KEY || env.SOLATTIME_ORDER_CIPHER_KEY}) {
  const drive=driveOverride===undefined?createDrive({folderId:env.AZOBSS_DRIVE_BACKUP_FOLDER_ID,getToken:makeDriveToken(env)}):driveOverride;
  const prefix='/api/admin/document-manager/backup';
  return async (req,res,parsed)=>{
    const route=parsed.pathname.slice(prefix.length);
    const scheduled=route==='/scheduled' && req.method==='POST';
    try {
      let actor={uid:'scheduler',name:'Daily backup scheduler'};
      if (scheduled) {
        if (!schedulerAuthorized(req,env.AZOBSS_BACKUP_SCHEDULER_KEY)) return json(res,403,{ok:false,error:'Scheduler authorization required.'});
      } else {
        const token=/^Bearer (\S+)$/i.exec(String(req.headers.authorization || ''))?.[1];
        if (!token) return json(res,401,{ok:false,error:'Administrator sign-in required.'});
        actor=await authenticate(token);
        if (!actor?.uid) return json(res,403,{ok:false,error:'Administrator access required.'});
        if (rateLimit(req,res,'document-backup-admin',240,60_000)) return;
      }
      const db=getDb();
      if (!db) throw fail(503,'Document Manager database is not available.');
      const bucket=await privateBucket(getBucket);
      const service=makeBackup({db,bucket,drive,types,scope:env.AZOBSS_DRIVE_BACKUP_SCOPE || bucket.name,financeSecret,
        signingSecret:env.AZOBSS_BACKUP_SIGNING_KEY || financeSecret});
      async function event(action,key,before,after,at=Date.now()){
        const id='backup-'+hash(Buffer.from(action+':'+key)).slice(0,48);
        try{await db.collection('azBusinessDocumentHistory').doc(id).create({documentId:'backup-'+key,action,actor:actor.uid,actorName:actor.name||'',
          createdAtMs:at,before,after});}catch(error){if(Number(error.code)!==6&&!/ALREADY_EXISTS/i.test(String(error.code)))throw error;}
      }
      async function track(run){
        if(['complete','failed'].includes(run.status))await event('backup-'+run.status,run.id,{title:'Google Drive backup',state:'running'},
          {title:'Google Drive backup',state:run.status,mode:run.mode},run.finishedAt||Date.now());
        return run;
      }
      const post=req.method==='POST';
      if (scheduled) {
        await readJson(req);
        const run=await service.start('incremental','daily-'+malaysiaDate(Date.now()).replaceAll('-',''));
        return json(res,200,{ok:true,run:await track(run.status==='running'?await service.step(run.id):run)});
      }
      if (route==='/status' && req.method==='GET') {
        const summary=await service.status();
        const all=db.collection(docs).where('state','==','ready');
        const stats=await all.aggregate({count:types.AggregateField.count(),bytes:types.AggregateField.sum('size')}).get();
        return json(res,200,{ok:true,...summary,storage:stats.data()});
      }
      if (route==='/discover' && req.method==='GET') return json(res,200,{ok:true,manifests:await service.discover()});
      if (post && route==='/start') {
        const input=await readJson(req);
        const run=await service.start(input.mode,input.requestId?check(input.requestId,uuid,'request ID'):undefined);
        await event('backup-started',run.id,{title:'Google Drive backup',state:'requested'},{title:'Google Drive backup',state:run.status,mode:run.mode},run.createdAt);
        return json(res,200,{ok:true,run:await track(run)});
      }
      if (post && route==='/step') return json(res,200,{ok:true,run:await track(await service.step((await readJson(req)).id))});
      if (post && (route==='/verify' || route==='/restore')) {
        const input=await readJson(req);
        const result=await service.part(input,route==='/restore');
        if(route==='/restore')await event('backup-restore',String(input.manifestId)+'-'+result.index,
          {title:'Google Drive restore',state:'requested'},{title:'Google Drive restore',state:'processed',restored:result.restored,conflicts:result.conflicts});
        return json(res,200,{ok:true,...result});
      }
      if (post && route==='/export') {
        const input=await readJson(req);
        return await streamZip(db,bucket,res,input,securityHeaders({'Content-Type':'application/zip',
          'Content-Disposition':'attachment; filename="AZOBSS-business-documents.zip"','Cache-Control':'private, no-store'}));
      }
      if (post && route==='/manifest') {
        const input=await readJson(req);
        const result=await service.loadManifest(input.manifestId,input.sha256);
        return json(res,200,{ok:true,...result});
      }
      if (post && route==='/download') return await service.downloadBackup(await readJson(req),res,
        securityHeaders({'Content-Type':'application/zip','Content-Disposition':'attachment; filename="AZOBSS-business-backup.zip"',
          'Cache-Control':'private, no-store'}));
      if (post && route==='/report') {
        const input=await readJson(req);
        const {buildReport,formatReport}=require('./azobss-document-business-reports.cjs');
        const report=await buildReport(db,financeSecret,input.kind,input.period);
        if (input.format==='json') return json(res,200,{ok:true,report});
        const file=await formatReport(report,input.format);
        res.writeHead(200,securityHeaders({'Content-Type':file.type,'Content-Disposition':'attachment; filename="'+file.filename+'"',
          'Cache-Control':'private, no-store','Content-Length':String(file.body.length)}));
        return res.end(file.body);
      }
      return json(res,404,{ok:false,error:'Backup action not found.'});
    } catch (error) {
      if (res.destroyed || res.headersSent) { if (!res.destroyed) res.destroy(); return; }
      return json(res,error.statusCode || 503,{ok:false,error:error.statusCode?error.message:'Backup service is temporarily unavailable.'});
    }
  };
}

module.exports={createBackupRoute,makeBackup,selectedDocuments,folderTree,pack,unpack,streamZip,jobs,sources,dateOf};
