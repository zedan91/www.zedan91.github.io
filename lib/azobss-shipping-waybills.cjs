'use strict';

const {createHash,randomUUID}=require('node:crypto');

const MAX_PDF_BYTES=2*1024*1024;
const MAX_BATCH_BYTES=16*1024*1024;
const MAX_BATCH=50;
const MAX_JOB_AGE_MS=60*60*1000;
const KEY=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const str=value=>String(value??'').trim();

function fail(message,status=400){
  throw Object.assign(new Error(message),{status});
}

function fingerprint(row){
  const party=person=>['name','phone','address','postcode','city','state','country','addressType'].map(key=>str(person?.[key]));
  return sha(JSON.stringify([
    party(row.sender),party(row.recipient),
    (row.parcels||[]).map(parcel=>['courier','trackingNumber','consignmentType','courierPaymentType'].map(key=>str(parcel[key]))),
  ]));
}

function completeTracking(row){
  return Boolean(row.parcels?.length&&row.parcels.every(parcel=>str(parcel.courier)&&str(parcel.trackingNumber)));
}

function currentWaybill(row){
  const document=row.waybill;
  return document?.fingerprint===fingerprint(row)&&completeTracking(row)?document:null;
}

function queueState(row){
  if(row.dispatchedAtMs)return 'shipped';
  if(!row.packedAtMs)return 'packing';
  if(!currentWaybill(row))return 'awaiting-waybill';
  return row.printed?.fileId===row.waybill.fileId?'printed':'ready';
}

function publicWaybill(row){
  const bill=currentWaybill(row);
  const printed=bill&&row.printed?.fileId===bill.fileId?row.printed:null;
  return {
    packedAtMs:Number(row.packedAtMs)||0,
    waybillQueue:queueState(row),
    waybill:bill?{pages:bill.pages,attachedAtMs:bill.attachedAtMs}:null,
    printed:printed?{count:printed.count,atMs:printed.atMs}:null,
  };
}

function validEntries(entries){
  if(!Array.isArray(entries)||entries.length<1||entries.length>MAX_BATCH||
    entries.some(entry=>!KEY.test(entry?.key||'')||!Number.isSafeInteger(entry.revision))||
    new Set(entries.map(entry=>entry.key)).size!==entries.length){
    fail('Pilih sehingga 50 label penghantaran yang telah disimpan.');
  }
  return entries.map(({key,revision})=>({key,revision}));
}

async function openPdf(bytes){
  const {PDFDocument}=require('pdf-lib');
  let pdf;
  try{pdf=await PDFDocument.load(bytes,{updateMetadata:false});}
  catch{fail('PDF waybill tidak dapat dibuka. Pilih PDF kurier yang sah dan tanpa kata laluan.');}
  const pages=pdf.getPages();
  if(!pages.length||pages.length>20||pages.some(page=>{
    const {width,height}=page.getSize();
    return !Number.isFinite(width)||!Number.isFinite(height)||width<20||height<20||width>2500||height>2500;
  }))fail('Gunakan PDF waybill dengan 1 hingga 20 halaman bersaiz biasa.');
  return pdf;
}

function createWaybillQueue({db,records,loadOrder,statusFor,publicRecord,getBucket}){
  const jobs=db.collection('azobssShippingPrintJobs');
  const bucket=()=>{
    const instance=getBucket?.();
    if(!instance)fail('Storan waybill belum tersedia.',503);
    return instance;
  };
  function eligible(row,order){
    if(!order)fail('Pesanan ini bukan lagi penghantaran berbayar yang layak.',409);
    return statusFor(row,order.fulfillmentStatus).state!=='not-shipped';
  }
  function readRecord(snapshot,entry){
    if(!snapshot.exists||snapshot.data().revision!==entry.revision)fail('Label penghantaran sudah berubah. Muat semula senarai dahulu.',409);
    return snapshot.data();
  }
  function audit(row,patch,identity,action,now){
    const revised={...row,...patch,revision:row.revision+1,updatedAtMs:now,
      history:[...(row.history||[]).slice(-24),{atMs:now,by:identity.uid,action}]};
    return {...revised,waybillQueue:queueState(revised)};
  }
  async function notice(){
    const candidates=await records.where('waybillQueue','==','ready').limit(MAX_BATCH+1).get();
    const ready=await Promise.all(candidates.docs.map(async doc=>{
      const row=doc.data();
      const order=await loadOrder(row);
      return order&&statusFor(row,order.fulfillmentStatus).state==='not-shipped'&&queueState(row)==='ready';
    }));
    return {ready:ready.filter(Boolean).length};
  }
  async function pack(entries,identity){
    entries=validEntries(entries);
    return db.runTransaction(async tx=>{
      const snapshots=await tx.getAll(...entries.map(entry=>records.doc(entry.key)));
      const stored=snapshots.map((snapshot,i)=>readRecord(snapshot,entries[i]));
      const orders=await Promise.all(stored.map(row=>loadOrder(row,tx)));
      const now=Date.now();
      return stored.map((row,i)=>{
        if(eligible(row,orders[i]))fail('Pesanan yang sudah dihantar tidak boleh ditanda dibungkus.',409);
        if(row.packedAtMs)return publicRecord(row);
        const next=audit(row,{packedAtMs:now},identity,'packed',now);
        tx.set(snapshots[i].ref,next);
        return publicRecord(next);
      });
    });
  }
  async function attach({key,revision,pdf},identity){
    const [entry]=validEntries([{key,revision}]);
    if(typeof pdf!=='string'||pdf.length>Math.ceil(MAX_PDF_BYTES/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(pdf))fail('Pilih satu PDF waybill berukuran maksimum 2 MB.');
    const bytes=Buffer.from(pdf,'base64');
    if(bytes.length>MAX_PDF_BYTES||bytes.toString('base64')!==pdf||bytes.subarray(0,5).toString()!=='%PDF-')fail('Pilih fail PDF waybill yang sah.');
    const parsed=await openPdf(bytes);
    const ref=records.doc(entry.key),initial=readRecord(await ref.get(),entry);
    if(eligible(initial,await loadOrder(initial)))fail('Waybill asal bagi pesanan yang telah dihantar hanya boleh dicetak semula.',409);
    if(!completeTracking(initial))fail('Simpan kurier dan nombor tracking untuk semua bungkusan dahulu.',409);
    const fileId=randomUUID(),digest=sha(bytes),storage=bucket();
    const object=storage.file('shipping-waybills/'+key+'/'+fileId+'.pdf');
    await object.save(bytes,{resumable:false,preconditionOpts:{ifGenerationMatch:0},
      metadata:{contentType:'application/pdf',cacheControl:'private, no-store'}});
    let previousFile='',committed=false;
    try{
      const next=await db.runTransaction(async tx=>{
        const row=readRecord(await tx.get(ref),entry);
        if(eligible(row,await loadOrder(row,tx)))fail('Pesanan ini sudah dihantar. Muat semula senarai dahulu.',409);
        if(!completeTracking(row))fail('Simpan tracking semua bungkusan dahulu.',409);
        const now=Date.now();
        if(currentWaybill(row)?.sha256===digest)return {row,reused:true};
        previousFile=row.waybill?.fileId||'';
        const updated=audit(row,{
          waybill:{fileId,sha256:digest,bytes:bytes.length,pages:parsed.getPageCount(),fingerprint:fingerprint(row),attachedAtMs:now},
          printed:null,
        },identity,'courier waybill attached',now);
        tx.set(ref,updated);
        return {row:updated,reused:false};
      });
      committed=!next.reused;
      return publicRecord(next.row);
    }finally{
      const obsolete=committed?(UUID.test(previousFile)?storage.file('shipping-waybills/'+key+'/'+previousFile+'.pdf'):null):object;
      if(obsolete)await obsolete.delete({ignoreNotFound:true}).catch(error=>console.warn('Waybill cleanup:',error.code||'failed'));
    }
  }
  function checkPrintable(row,order,reprint){
    const closed=eligible(row,order),bill=currentWaybill(row);
    if(!bill||!row.packedAtMs)fail('Pesanan perlu dibungkus dan mempunyai PDF waybill semasa untuk dicetak.',409);
    const printed=row.printed?.fileId===bill.fileId;
    if(reprint!==printed||(!reprint&&closed)){
      fail(reprint?'Pilih waybill yang sudah dicetak.':'Pilih waybill sedia dicetak yang belum dihantar.',409);
    }
    return bill;
  }
  async function prepare({entries,jobId,reprint},identity){
    entries=validEntries(entries);
    if(!UUID.test(jobId||'')||typeof reprint!=='boolean')fail('Permintaan cetak tidak sah.');
    const snapshots=await db.getAll(...entries.map(entry=>records.doc(entry.key)));
    const rows=snapshots.map((snapshot,i)=>readRecord(snapshot,entries[i]));
    const orders=await Promise.all(rows.map(row=>loadOrder(row)));
    const bills=rows.map((row,i)=>checkPrintable(row,orders[i],reprint));
    if(bills.reduce((total,bill)=>total+bill.bytes,0)>MAX_BATCH_BYTES||
      bills.reduce((total,bill)=>total+bill.pages,0)>100)fail('Paparan pukal terhad kepada 16 MB dan 100 halaman. Kurangkan pilihan waybill.');
    const {PDFDocument,PDFName}=require('pdf-lib');
    const merged=await PDFDocument.create(),storage=bucket();
    for(let i=0;i<rows.length;i++){
      const bill=bills[i];
      if(!UUID.test(bill.fileId))fail('Rekod fail waybill tidak sah.',409);
      let bytes;
      try{[bytes]=await storage.file('shipping-waybills/'+entries[i].key+'/'+bill.fileId+'.pdf').download();}
      catch{fail('Fail waybill tidak tersedia. Semak rekod kurier sebelum mencetak.',409);}
      if(sha(bytes)!==bill.sha256)fail('Fail waybill tidak sepadan dengan rekod simpanan.',409);
      const source=await openPdf(bytes);
      for(const page of await merged.copyPages(source,source.getPageIndices())){
        for(const key of ['Annots','AA','A'])page.node.delete(PDFName.of(key));
        merged.addPage(page);
      }
    }
    const pdf=Buffer.from(await merged.save());
    await jobs.doc(jobId).create({uid:identity.uid,entries,reprint,createdAtMs:Date.now()});
    return pdf;
  }
  async function confirm(jobId,identity){
    if(!UUID.test(jobId||''))fail('Rujukan kerja cetak tidak sah.');
    return db.runTransaction(async tx=>{
      const jobRef=jobs.doc(jobId),snapshot=await tx.get(jobRef),job=snapshot.data();
      if(!job||job.uid!==identity.uid)fail('Kerja cetak tidak ditemui.',404);
      if(job.confirmedAtMs)return {confirmedAtMs:job.confirmedAtMs,records:[]};
      const now=Date.now();
      if(now-job.createdAtMs>MAX_JOB_AGE_MS)fail('Kerja cetak telah tamat tempoh. Sediakan PDF sekali lagi.',409);
      const labels=await tx.getAll(...job.entries.map(entry=>records.doc(entry.key)));
      const rows=labels.map((label,i)=>readRecord(label,job.entries[i]));
      const orders=await Promise.all(rows.map(row=>loadOrder(row,tx)));
      const updated=rows.map((row,i)=>{
        const bill=checkPrintable(row,orders[i],job.reprint);
        const count=job.reprint?row.printed.count+1:1;
        const next=audit(row,{printed:{fileId:bill.fileId,count,atMs:now}},identity,job.reprint?'waybill reprinted':'waybill printed',now);
        tx.set(labels[i].ref,next);
        return publicRecord(next);
      });
      tx.update(jobRef,{confirmedAtMs:now});
      return {confirmedAtMs:now,records:updated};
    });
  }

  return {notice,pack,attach,prepare,confirm};
}

module.exports={createWaybillQueue,queueState,publicWaybill,MAX_PDF_BYTES};

