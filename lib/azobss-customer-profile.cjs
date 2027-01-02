'use strict';
// Private, keyed by the verified Firebase UID. Retain the original checkout
// street/city/state/postcode projection for earlier clients.
const fields={fullName:100,phone:40,email:180,company:100,companyEmail:180,brn:40,tin:32,billingAddress:400};
const addressFields={label:30,recipient:100,phone:40,street:300,city:80,state:60,postcode:5};
const states=['Johor','Kedah','Kelantan','Melaka','Negeri Sembilan','Pahang','Perak','Perlis','Pulau Pinang','Selangor','Terengganu','Kuala Lumpur','Putrajaya','Sabah','Sarawak','Labuan'];
function fail(message,status=400){throw Object.assign(new Error(message),{profileStatus:status})}
function text(obj,keys){
  const out={};
  for(const [key,max] of Object.entries(keys)){
    const v=obj?.[key]??'';
    if(typeof v!=='string'||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v))fail('Semak maklumat profil.');
    out[key]=v.trim();
    if(/email/i.test(key)&&out[key]&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out[key])||/@azobss\.local$/i.test(out[key])))fail('Masukkan e-mel sebenar.');
    if(key==='phone'&&out[key]&&!/^\+?[\d() .-]+$/.test(out[key]))fail('Semak nombor telefon.');
  }
  return out;
}
function validate(body){
  if(!Array.isArray(body?.addresses)||body.addresses.length>20)fail('Maksimum 20 alamat.');
  const addresses=body.addresses.map(raw=>{
    const a=text(raw,addressFields);
    if(!a.label||a.street.length<5||!a.city||!states.includes(a.state)||!/^\d{5}$/.test(a.postcode))fail('Lengkapkan label, alamat, bandar, negeri dan poskod lima digit.');
    return {...a,country:'Malaysia'};
  });
  const main=body.main;
  if(!Number.isInteger(main)||main<0||main>=Math.max(addresses.length,1))fail('Pilih alamat utama.');
  return {...text(body,fields),addresses,main};
}
function read(data={}){
  if(data.book)return data.book;
  const addresses=data.street?[{...text(data,addressFields),country:'Malaysia',label:'Rumah'}]:[];
  return {...text({},fields),addresses,main:0,revision:0};
}
function address(book){
  const a=book.addresses[book.main];
  if(!a)return null;
  const {street,city,state,postcode}=a;
  return {street,city,state,postcode};
}
function projection(book){
  const {brn,tin,...contact}=book;
  return contact;
}
function checkout(data,location,receiving){
  const book=read(data),addresses=[...book.addresses];
  const same=(a,b)=>Object.keys(location).every(k=>a[k]===b[k]);
  const recipient=receiving.customerName||book.fullName||'',phone=receiving.customerPhone||book.phone||'';
  let main=addresses.findIndex(a=>same(a,location)&&(!a.recipient||a.recipient===recipient)&&(!a.phone||a.phone===phone));
  if(main<0){
    if(addresses.length>=20)return null;
    main=addresses.length;
    addresses.push({...location,recipient,phone,country:'Malaysia',label:'Penghantaran '+(main+1)});
  }else addresses[main]={...addresses[main],recipient,phone};
  return {...location,book:{...book,addresses,main,revision:book.revision+1}};
}
async function handle({req,res,parsed,pathname,method,getDb,getUserIdentity,getAdminIdentity,parseBody,json}){
  try{
    if(pathname==='/api/admin/pc-shop/customer-profiles'){
      if(method!=='GET')return json(res,405,{ok:false});
      if(!(await getAdminIdentity(req,parsed))?.isAdmin)return json(res,403,{ok:false,error:'admin_required'});
      const ref=getDb().collection('pcShopSavedAddresses');
      const {cursor,billing}=parsed.query||{};
      if([cursor,billing].some(v=>v!==undefined&&(typeof v!=='string'||!v||v.includes('/')||v.length>128)))fail('Rujukan tidak sah.');
      if(billing){
        const snap=await ref.doc(billing).get();
        if(!snap.exists)return json(res,404,{ok:false});
        const {brn,tin,revision}=read(snap.data());
        return json(res,200,{ok:true,brn,tin,revision});
      }
      let page=ref.orderBy('__name__');
      if(cursor)page=page.startAfter(cursor);
      const snap=await page.limit(100).get();
      return json(res,200,{ok:true,profiles:snap.docs.map(d=>({...projection(read(d.data())),uid:d.id})),next:snap.size===100?snap.docs.at(-1).id:''});
    }
    const identity=await getUserIdentity(req);
    if(!identity?.uid)return json(res,401,{ok:false,error:'login_required'});
    const db=getDb(),ref=db.collection('pcShopSavedAddresses').doc(identity.uid);
    if(method==='GET'){
      const snap=await ref.get();
      return json(res,200,{ok:true,profile:read(snap.data())});
    }
    if(method!=='POST')return json(res,405,{ok:false});
    const body=await parseBody(req),next=validate(body);
    const profile=await db.runTransaction(async tx=>{
      const old=read((await tx.get(ref)).data());
      if(body.revision!==old.revision)fail('Profil telah berubah. Buka semula Settings sebelum menyimpan.',409);
      const book={...next,revision:old.revision+1};
      tx.set(ref,{...address(book),book});
      return book;
    });
    return json(res,200,{ok:true,profile});
  }catch(e){
    return json(res,e.profileStatus||503,{ok:false,error:e.profileStatus?e.message:'Profil tidak dapat dimuatkan. Cuba semula.'});
  }
}
module.exports={handle,read,address,checkout,projection,validate};
