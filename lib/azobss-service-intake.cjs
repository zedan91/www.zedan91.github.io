'use strict';

const crypto=require('node:crypto');
const {codec}=require('./azobss-finance-service.cjs');
const {serviceNotePdf}=require('./azobss-service-intake-pdf.cjs');
const {accessoryKeys,accessoryText}=require('../assets/js/azobss-service-intake-accessories.js');
const COLLECTION='azServiceIntakeNotes';
const MAX_PHOTOS=8;
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const ID=/^[a-f0-9]{64}$/;
const PHOTO_ID=/^[a-f0-9-]{36}$/;
const issue=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const text=(value,max)=>String(value??'').replace(/\r\n/g,'\n').trim().slice(0,max);
const malaysiaDate=ms=>new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Kuala_Lumpur'}).format(ms).replace(/\D/g,'');

function phoneNumber(value){
  const input=text(value,35);
  if(!/^\+?[\d ()-]+$/.test(input))throw issue(400,'Masukkan nombor telefon yang sah.');
  const digits=input.replace(/\D/g,'');
  const normalized=digits.startsWith('0')?'60'+digits.slice(1):digits;
  if(!/^[1-9]\d{7,14}$/.test(normalized))throw issue(400,'Masukkan nombor telefon yang sah.');
  return normalized;
}

function contactDetails(data){
  const name=text(data.name,120);
  if(!name)throw issue(400,'Masukkan nama pelanggan.');
  const phone=phoneNumber(data.phone);
  const email=String(data.email??'').trim();
  if(email&&(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))){
    throw issue(400,'Masukkan alamat e-mel yang sah.');
  }
  return {name,phone,email};
}

function filterDay(value){
  if(!value)return null;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw issue(400,'Tarikh carian tidak sah.');
  const date=Date.parse(value+'T00:00:00+08:00');
  if(!Number.isFinite(date)||malaysiaDate(date)!==value.replaceAll('-','')){
    throw issue(400,'Tarikh carian tidak sah.');
  }
  return date;
}

function estimateSen(value){
  if(value==null||value==='')return null;
  if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(String(value)))throw issue(400,'Masukkan anggaran RM yang sah.');
  return Math.round(Number(value)*100);
}

function normalizeDetails(data){
  const fields={deviceType:65,brand:90,model:130,serial:130,specs:1500,accessories:600,condition:750,problem:1500,assessment:1500};
  const result=Object.fromEntries(Object.entries(fields).map(([key,max])=>[key,text(data[key],max)]));
  if(Object.hasOwn(data,'accessorySelections')||Object.hasOwn(data,'accessoryNotes')){
    result.accessorySelections=accessoryKeys(data.accessorySelections);
    result.accessoryNotes=text(data.accessoryNotes,600);
    result.accessories=accessoryText(result.accessorySelections,result.accessoryNotes);
  }
  if(!result.deviceType||!result.problem)throw issue(400,'Isi jenis barang dan masalah yang dilaporkan.');
  result.estimateMinSen=estimateSen(data.estimateMin);
  result.estimateMaxSen=estimateSen(data.estimateMax);
  if(result.estimateMinSen===null&&result.estimateMaxSen!==null)result.estimateMinSen=result.estimateMaxSen;
  if(result.estimateMaxSen===null)result.estimateMaxSen=result.estimateMinSen;
  if(result.estimateMinSen>result.estimateMaxSen)throw issue(400,'Anggaran maksimum mesti sama atau lebih tinggi daripada minimum.');
  result.status=['received','checking','assessed','collected'].includes(data.status)?data.status:'received';
  return result;
}

async function signatureBytes(value,sharp){
  if(typeof value!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value))throw issue(400,'Tandatangan diperlukan.');
  try{
    const image=sharp(Buffer.from(value.split(',')[1],'base64'),{limitInputPixels:1500000,failOn:'error'});
    if((await image.metadata()).format!=='png')throw Error('format');
    const normalized=await image.resize({width:760,height:300,fit:'inside',withoutEnlargement:true})
      .flatten({background:'#ffffff'}).greyscale().png().toBuffer();
    if(normalized.length>140000)throw Error('size');
    const pixels=await sharp(normalized).greyscale().raw().toBuffer();
    if(pixels.reduce((sum,px)=>sum+(px<160?1:0),0)<20)throw Error('ink');
    return normalized;
  }catch{throw issue(400,'Sila lukis tandatangan yang jelas.');}
}

async function photoBytes(raw,sharp){
  try{
    const photo=sharp(raw,{limitInputPixels:42000000,failOn:'error'});
    if(!['jpeg','png','webp'].includes((await photo.metadata()).format))throw Error('format');
    const jpeg=await photo.rotate().resize({width:1280,height:1280,fit:'inside',withoutEnlargement:true})
      .flatten({background:'#ffffff'}).jpeg({quality:71,mozjpeg:true}).toBuffer();
    if(jpeg.length>365000)throw Error('size');
    return jpeg;
  }catch{throw issue(400,'Gambar tidak dapat dibaca. Gunakan JPEG, PNG atau WebP yang jelas.');}
}

async function serviceIntakeRoute(req,res,{admin,parsed,getDb,identity,readBinary,send,secret,getSharp,getQr,PDFDocument}){
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  const json=(status,data)=>send(res,status,JSON.stringify(data),'application/json; charset=utf-8',headers);
  const query=parsed.query;
  const action=String(query.action||'');
  async function body(max=16000){
    const raw=await readBinary(req,max);
    try{
      const data=JSON.parse(raw.toString('utf8'));
      if(data&&!Array.isArray(data)&&typeof data==='object')return data;
    }catch{}
    throw issue(400,'Maklumat yang dihantar tidak sah.');
  }
  try{
    let actor;
    if(admin){
      const bearer=/^Bearer\s+\S+/i.test(String(req.headers.authorization||''));
      actor=bearer?await identity(req,parsed):null;
      if(!actor?.isAdmin||actor.authMethod==='api-secret')throw issue(403,'Log masuk sebagai admin dahulu.');
    }else if(req.method!=='POST')throw issue(405,'Gunakan borang serahan untuk menghantar maklumat.');
    const db=getDb();
    if(!db||typeof secret!=='string'||Buffer.byteLength(secret)<24)throw issue(503,'Sistem serahan sedang tidak tersedia.');
    const secure=codec('service-intake:'+secret);
    const notes=db.collection(COLLECTION);
    const now=Date.now();
    const getRef=id=>{
      if(!ID.test(String(id||'')))throw issue(400,'Rujukan serahan tidak sah.');
      return notes.doc(String(id));
    };
    const readNote=(snap)=>{
      if(!snap.exists)throw issue(404,'Rekod serahan tidak ditemui.');
      const row=snap.data();
      if(row.deletedAtMs)throw issue(404,'Rekod serahan tidak ditemui.');
      return row;
    };
    const output=(id,row)=>{
      const customer=row.customerContact?secure.unpack(row.customerContact,id+':contact'):
        row.customer?secure.unpack(row.customer,id+':customer'):{};
      return {id,reference:row.reference,receivedAtMs:row.receivedAtMs||0,expiresAtMs:row.expiresAtMs,
        status:row.status||'awaiting',hasDetails:!!row.details,name:customer.name||'',phone:customer.phone||'',email:customer.email||''};
    };
    if(!admin){
      const input=await body(260000);
      if(typeof input.token!=='string'||!TOKEN.test(input.token))throw issue(400,'QR tidak sah. Minta kod baharu di kaunter.');
      if(input.consent!==true)throw issue(400,'Sahkan serahan barang sebelum menghantar.');
      const name=text(input.name,120);
      if(!name)throw issue(400,'Masukkan nama pelanggan.');
      const phone=phoneNumber(input.phone);
      const ref=getRef(hash(input.token));
      const initial=readNote(await ref.get());
      if(initial.expiresAtMs<=now)throw issue(410,'QR sudah tamat tempoh. Minta QR baharu di kaunter.');
      const signature=await signatureBytes(input.signature,getSharp());
      const fingerprint=secure.id(name,phone,hash(signature));
      const result=await db.runTransaction(async tx=>{
        const row=readNote(await tx.get(ref));
        if(row.expiresAtMs<=Date.now())throw issue(410,'QR sudah tamat tempoh. Minta QR baharu di kaunter.');
        if(row.receivedAtMs){
          if(row.fingerprint!==fingerprint)throw issue(409,'QR ini sudah digunakan.');
          return {reference:row.reference,receivedAtMs:row.receivedAtMs};
        }
        const data={name,phone};
        tx.update(ref,{receivedAtMs:now,status:'received',customer:secure.pack(data,ref.id+':customer'),
          signature:secure.seal(signature,ref.id+':signature'),consentVersion:1,fingerprint});
        return {reference:row.reference,receivedAtMs:now};
      });
      return json(200,{ok:true,...result});
    }
    if(req.method==='POST'&&action==='create'){
      const token=crypto.randomBytes(32).toString('base64url');
      const id=hash(token);
      const ref=notes.doc(id);
      const url='https://www.azobss.com/serahan-servis/#'+token;
      const qr=await getQr().toDataURL(url,{width:340,margin:4,errorCorrectionLevel:'M'});
      const row={reference:'AZS-'+malaysiaDate(now)+'-'+id.slice(0,8).toUpperCase(),
        createdAtMs:now,expiresAtMs:now+2*60*60*1000,receivedAtMs:0,status:'awaiting',revision:0,
        createdByUid:actor.uid,photoIds:[]};
      await ref.create(row);
      return json(201,{ok:true,...output(id,row),url,qr});
    }
    if(req.method==='POST'&&action==='manual'){
      const input=await body(260000);
      const requestId=String(input.requestId||'');
      if(!PHOTO_ID.test(requestId))throw issue(400,'Rujukan borang tidak sah.');
      const contact=contactDetails(input);
      const {name,phone,email}=contact;
      const signature=input.signature?await signatureBytes(input.signature,getSharp()):null;
      const ref=getRef(query.id||hash('manual:'+actor.uid+':'+requestId));
      const fingerprint=secure.id('manual',actor.uid,requestId,name,phone,signature?hash(signature):'',...(email?[email]:[]));
      const result=await db.runTransaction(async tx=>{
        const snap=await tx.get(ref);
        if(!snap.exists&&query.id)throw issue(404,'Rekod QR tidak ditemui. Cuba semula.');
        const row=snap.exists?readNote(snap):{
          reference:'AZS-'+malaysiaDate(now)+'-'+ref.id.slice(0,8).toUpperCase(),
          createdAtMs:now,expiresAtMs:now,createdByUid:actor.uid,revision:0,photoIds:[]
        };
        if(row.receivedAtMs){
          if(row.fingerprint!==fingerprint)throw issue(409,'Serahan ini sudah diterima. Buka rekodnya dalam Serahan Terkini.');
          return row;
        }
        const intake={receivedAtMs:now,status:'received',customer:secure.pack(contact,ref.id+':customer'),
          signature:signature?secure.seal(signature,ref.id+':signature'):null,intakeSource:'admin',
          consentVersion:signature?1:0,fingerprint,receivedByUid:actor.uid};
        if(snap.exists)tx.update(ref,intake);
        else tx.set(ref,{...row,...intake});
        return {...row,...intake};
      });
      return json(201,{ok:true,...output(ref.id,result)});
    }
    if(req.method==='POST'&&action==='delete'){
      const {ids}=await body(8000);
      if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string'))throw issue(400,'Pilih antara 1 hingga 100 Service Note.');
      const refs=[...new Set(ids)].map(getRef);
      await db.runTransaction(async tx=>{
        const records=await Promise.all(refs.map(ref=>tx.get(ref)));
        for(let i=0;i<refs.length;i++){
          const row=records[i].exists?records[i].data():null;
          if(row?.deletedAtMs)continue;
          if(!row?.receivedAtMs)throw issue(404,'Service Note yang dipilih tidak ditemui. Muat semula senarai.');
          // Keep the original proof of handover and record who removed the note.
          tx.update(refs[i],{deletedAtMs:now,deletedByUid:actor.uid,
            deletedReceivedAtMs:row.receivedAtMs,receivedAtMs:0,revision:row.revision+1});
        }
      });
      return json(200,{ok:true,deleted:refs.map(ref=>ref.id)});
    }
    if(req.method==='POST'&&action==='search'){
      const input=await body(2500);
      const term=text(input.term,120).toLowerCase();
      const reference=term.replace(/[^a-z0-9]/g,'');
      const nameKey=value=>value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/\s+/g,' ');
      const needle=nameKey(term);
      const name=nameKey(text(input.name,120));
      const status=text(input.status,20);
      const from=filterDay(input.from);
      const to=filterDay(input.to);
      if(from!==null&&to!==null&&from>to)throw issue(400,'Tarikh mula mesti sebelum atau sama dengan tarikh akhir.');
      const end=to===null?null:to+24*60*60*1000;
      const exact=/^azs\d{8}[a-f0-9]{8}$/.test(reference);
      const digits=/^[+()\d.\s-]+$/.test(term)?term.replace(/\D/g,''):'';
      const pageSize=100;
      let page;
      if(exact){
        const key='AZS-'+reference.slice(3,11)+'-'+reference.slice(11).toUpperCase();
        page=notes.where('reference','==',key);
      }else{
        page=from===null?notes.where('receivedAtMs','>',0):notes.where('receivedAtMs','>=',from);
        if(end!==null)page=page.where('receivedAtMs','<',end);
        page=page.orderBy('receivedAtMs',input.sort==='oldest'?'asc':'desc').limit(pageSize);
        if(input.after){
          const cursor=await getRef(input.after).get();
          if(!readNote(cursor).receivedAtMs)throw issue(400,'Rujukan carian tidak sah.');
          page=page.startAfter(cursor);
        }
      }
      const snap=await page.get();
      const records=[];
      for(const doc of snap.docs){
        const stored=doc.data();
        if(!stored.receivedAtMs||(from!==null&&stored.receivedAtMs<from)||
          (end!==null&&stored.receivedAtMs>=end)||(status&&stored.status!==status))continue;
        const row=output(doc.id,stored);
        const customerName=nameKey(row.name);
        if(name&&!customerName.includes(name))continue;
        const phone=row.phone.replace(/\D/g,'');
        const local=phone.startsWith('60')?'0'+phone.slice(2):phone;
        if(!term||exact||(reference&&row.reference.toLowerCase().replace(/-/g,'').includes(reference))||
          customerName.includes(needle)||(digits&&(phone.includes(digits)||local.includes(digits))))records.push(row);
      }
      return json(200,{ok:true,records,nextCursor:!exact&&snap.docs.length===pageSize?snap.docs.at(-1).id:null});
    }
    if(req.method==='GET'&&!query.id){
      const snap=await notes.where('receivedAtMs','>',0).orderBy('receivedAtMs','desc').limit(100).get();
      return json(200,{ok:true,records:snap.docs.map(doc=>output(doc.id,doc.data()))});
    }
    const ref=getRef(query.id);
    const prepareDocument=req.method==='POST'&&action==='prepare-document';
    if(prepareDocument||(req.method==='GET'&&action==='pdf')){
      const revision=prepareDocument?(await body(1000)).revision:query.revision;
      const row=readNote(await ref.get());
      if(!row.receivedAtMs||!row.details)throw issue(409,'Simpan Service Note dahulu untuk menyediakan PDF.');
      if(String(revision)!==String(row.revision))throw issue(409,'Nota telah berubah. Buka semula rekod untuk mendapatkan PDF terkini.');
      if(!PDFDocument)throw issue(503,'PDF belum dapat disediakan.');
      const details=secure.unpack(row.details,ref.id+':details');
      const signature=row.signature?secure.open(row.signature,ref.id+':signature'):null;
      const originalSigner=signature&&row.customerContact?secure.unpack(row.customer,ref.id+':customer').name:'';
      const pdf=await serviceNotePdf({...output(ref.id,row),originalSigner},details,signature,PDFDocument,await require('./azobss-store-location').read(db));
      // Use a JSON response for in-browser sharing so download managers leave the request alone.
      if(prepareDocument)return json(200,{ok:true,pdfBase64:pdf.toString('base64')});
      return send(res,200,pdf,'application/pdf',{
        ...headers,'Content-Disposition':'attachment; filename="AZOBSS-Service-Note-'+row.reference+'.pdf"'
      });
    }
    if(req.method==='GET'){
      const row=readNote(await ref.get());
      if(query.photo){
        const photoId=String(query.photo);
        if(!PHOTO_ID.test(photoId)||!row.photoIds.includes(photoId))throw issue(404,'Gambar tidak ditemui.');
        const photo=readNote(await ref.collection('photos').doc(photoId).get());
        return send(res,200,secure.open(photo.data,ref.id+':photo:'+photoId),'image/jpeg',headers);
      }
      if(query.status==='1'||!row.receivedAtMs)return json(200,{ok:true,...output(ref.id,row)});
      const details=row.details?secure.unpack(row.details,ref.id+':details'):null;
      const signature=row.signature?secure.open(row.signature,ref.id+':signature'):null;
      return json(200,{ok:true,...output(ref.id,row),revision:row.revision,details,photoIds:row.photoIds,
        signature:signature?'data:image/png;base64,'+signature.toString('base64'):''});
    }
    if(req.method==='POST'&&action==='contact'){
      const data=await body(2000);
      const customer=contactDetails(data);
      const saved=await db.runTransaction(async tx=>{
        const row=readNote(await tx.get(ref));
        if(!row.receivedAtMs)throw issue(409,'Pelanggan belum menghantar bukti serahan.');
        if(row.revision!==data.revision)throw issue(409,'Rekod baru dikemas kini. Buka semula sebelum menyimpan.');
        // Keep the original submitted identity with the signature proof.
        const changes={customerContact:secure.pack(customer,ref.id+':contact'),revision:row.revision+1,
          updatedAtMs:now,updatedByUid:actor.uid};
        tx.update(ref,changes);
        return {...row,...changes};
      });
      return json(200,{ok:true,...output(ref.id,saved),revision:saved.revision});
    }
    if(req.method==='POST'&&action==='save'){
      const data=await body();
      const details=normalizeDetails(data);
      const revision=await db.runTransaction(async tx=>{
        const row=readNote(await tx.get(ref));
        if(!row.receivedAtMs)throw issue(409,'Pelanggan belum menghantar bukti serahan.');
        if(row.revision!==data.revision)throw issue(409,'Rekod baru dikemas kini. Buka semula sebelum menyimpan.');
        tx.update(ref,{details:secure.pack(details,ref.id+':details'),status:details.status,revision:row.revision+1,
          updatedAtMs:now,updatedByUid:actor.uid});
        return row.revision+1;
      });
      return json(200,{ok:true,details,revision});
    }
    if(req.method==='POST'&&action==='photo'){
      const photoId=String(query.photo||'');
      if(!PHOTO_ID.test(photoId))throw issue(400,'Rujukan gambar tidak sah.');
      const raw=await readBinary(req,5*1024*1024);
      const bytes=await photoBytes(raw,getSharp());
      const result=await db.runTransaction(async tx=>{
        const row=readNote(await tx.get(ref));
        if(!row.receivedAtMs)throw issue(409,'Pelanggan belum menghantar bukti serahan.');
        if(row.photoIds.includes(photoId))return row.photoIds;
        if(row.photoIds.length>=MAX_PHOTOS)throw issue(409,'Maksimum 8 gambar bagi satu serahan.');
        const photos=[...row.photoIds,photoId];
        tx.set(ref.collection('photos').doc(photoId),{data:secure.seal(bytes,ref.id+':photo:'+photoId),takenAtMs:now,createdByUid:actor.uid});
        tx.update(ref,{photoIds:photos});
        return photos;
      });
      return json(200,{ok:true,photoIds:result});
    }
    return json(405,{ok:false,error:'Tindakan tidak disokong.'});
  }catch(error){
    const status=Number(error.statusCode)||500;
    if(status>=500)console.error('Service intake request failed',error.code||error.name);
    return json(status,{ok:false,error:status===500?'Rekod serahan belum dapat diproses. Cuba lagi.':error.message});
  }
}

module.exports={serviceIntakeRoute};

