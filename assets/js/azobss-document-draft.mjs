const databaseName='azobss-private-document-drafts-v1';
const encoder=new TextEncoder(),decoder=new TextDecoder();
const maxDraftBytes=25*1024*1024;
function open(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(databaseName,1);
    request.onupgradeneeded=()=>request.result.createObjectStore('drafts',{keyPath:'uid'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(Error('Device draft storage could not be opened.'));
  });
}
async function transaction(mode,action){
  const db=await open();
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('drafts',mode),request=action(tx.objectStore('drafts'));
    tx.oncomplete=()=>resolve(request.result);tx.onerror=()=>reject(tx.error||Error('Device draft operation failed.'));tx.onabort=()=>reject(tx.error||Error('Device draft operation cancelled.'));
  });}finally{db.close();}
}
function uidKey(uid){if(typeof uid!=='string'||!uid.length||uid.length>128)throw Error('Authenticated user required.');return uid;}
function algorithm(uid,iv){return {name:'AES-GCM',iv,additionalData:encoder.encode('azobss-document-draft:'+uid)};}
async function encrypt(key,uid,data){const iv=crypto.getRandomValues(new Uint8Array(12));return {iv,cipher:await crypto.subtle.encrypt(algorithm(uid,iv),key,data)};}
async function decrypt(key,uid,record){return crypto.subtle.decrypt(algorithm(uid,record.iv),key,record.cipher);}
export async function saveDraft(uid,queue,destination){
  uidKey(uid);
  if(!queue.length||queue.length>20||queue.reduce((total,row)=>total+row.file.size,0)>maxDraftBytes)throw Error('A device draft can contain up to 20 files and 25 MB.');
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const metadata={destination,items:queue.map(row=>({id:row.id,name:row.file.name,type:row.file.type,lastModified:row.file.lastModified,metadata:row.metadata||null}))};
  const encryptedMeta=await encrypt(key,uid,encoder.encode(JSON.stringify(metadata)));
  const files=[];
  for(const row of queue)files.push(await encrypt(key,uid,await row.file.arrayBuffer()));
  await transaction('readwrite',store=>store.put({uid,key,encryptedMeta,files,savedAt:Date.now()}));
}
export async function hasDraft(uid){return Boolean(await transaction('readonly',store=>store.get(uidKey(uid))));}
export async function restoreDraft(uid){
  const record=await transaction('readonly',store=>store.get(uidKey(uid)));
  if(!record)return null;
  const data=JSON.parse(decoder.decode(await decrypt(record.key,uid,record.encryptedMeta)));
  if(!Array.isArray(data.items)||data.items.length!==record.files.length||data.items.length>20)throw Error('Device draft could not be verified.');
  const queue=[];
  for(let i=0;i<data.items.length;i++){
    const item=data.items[i],raw=await decrypt(record.key,uid,record.files[i]);
    queue.push({id:item.id,file:new File([raw],item.name,{type:item.type,lastModified:item.lastModified}),...(item.metadata&&{metadata:item.metadata})});
  }
  return {destination:data.destination,queue};
}
export async function clearDraft(uid){await transaction('readwrite',store=>store.delete(uidKey(uid)));}
