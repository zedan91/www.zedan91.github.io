'use strict';

const {createHash}=require('node:crypto');
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const tokenUrl='https://oauth2.googleapis.com/token';
const api='https://gmail.googleapis.com/gmail/v1/users/me';
const gmailId=/^[A-Za-z0-9_-]{1,220}$/;
const attachmentIdPattern=/^[A-Za-z0-9_-]{1,2048}$/;
const partPattern=/^[0-9.]{0,80}$/;
const supported={
  pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',
  txt:'text/plain',csv:'text/csv'
};

function makeToken({clientId,clientSecret,refreshToken,request=fetch}) {
  if (!clientId || !clientSecret || !refreshToken) return null;
  let cached,expiry=0,pending;
  return async ()=>{
    if (cached && expiry>Date.now()+60000) return cached;
    if (!pending) pending=(async ()=>{
      const result=await request(tokenUrl,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
        body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:refreshToken,grant_type:'refresh_token'})});
      const data=await result.json();
      if (!result.ok || typeof data.access_token!=='string') throw fail(503,'Gmail OAuth authorization failed.');
      if (data.scope && !data.scope.split(/\s+/).includes('https://www.googleapis.com/auth/gmail.readonly')) {
        throw fail(503,'Configure the dedicated Gmail read-only scope.');
      }
      cached=data.access_token;
      expiry=Date.now()+Number(data.expires_in || 3600)*1000;
      return cached;
    })().finally(()=>{pending=null;});
    return pending;
  };
}

function attachments(payload,maxBytes,includeData) {
  const result=[];
  function visit(part) {
    if (!part || result.length>=25) return;
    const name=typeof part.filename==='string'?part.filename.trim():'';
    const extension=/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
    const mime=supported[extension];
    const size=Number(part.body?.size);
    const partId=String(part.partId || '');
    const attachmentId=part.body?.attachmentId || '';
    const retrievable=attachmentId ? attachmentIdPattern.test(attachmentId) : !includeData || typeof part.body?.data==='string';
    if (name && name.length<=180 && !/[\\/\p{Cc}\p{Cf}]/u.test(name) && !name.includes('..') && mime &&
        (part.mimeType===mime || part.mimeType==='application/octet-stream') &&
        Number.isSafeInteger(size) && size>0 && size<=maxBytes && partPattern.test(partId) &&
        retrievable) {
      result.push({partId,name,mime,size,attachmentId,data:part.body.data || ''});
    }
    for (const child of Array.isArray(part.parts)?part.parts:[]) visit(child);
  }
  visit(payload);
  return result;
}

function deterministicUuid(key) {
  const bytes=createHash('sha256').update(key).digest().subarray(0,16);
  bytes[6]=(bytes[6]&15)|64;
  bytes[8]=(bytes[8]&63)|128;
  const h=bytes.toString('hex');
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}

function createGmail({getToken,labelId,mailboxKey,maxBytes=12*1024*1024,request=fetch}) {
  if (!getToken || !/^Label_[A-Za-z0-9_-]{1,210}$/.test(labelId || '') || !/^[A-Za-z0-9_-]{1,80}$/.test(mailboxKey || '')) return null;
  async function get(path,query={}) {
    const token=await getToken();
    const url=api+path+'?'+new URLSearchParams(query);
    const response=await request(url,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(45000)});
    if (!response.ok) throw fail(response.status===404?404:503,'Gmail API request failed (HTTP '+response.status+').');
    if (response.status===204 && path==='/messages') return {messages:[]};
    return response.json();
  }
  async function message(id,includeData=false) {
    if (!gmailId.test(id || '')) throw fail(400,'Invalid Gmail message ID.');
    const detail='partId,mimeType,filename,body(size,attachmentId'+(includeData?',data':'')+')';
    let partFields=detail;
    for (let depth=0;depth<6;depth++) partFields=detail+',parts('+partFields+')';
    const data=await get('/messages/'+id,{format:'full',fields:'id,labelIds,internalDate,payload(headers(name,value),'+partFields+')'});
    if (data.id!==id || !data.labelIds?.includes(labelId) ||
        data.labelIds.some(label=>['SPAM','TRASH','DRAFT','SENT'].includes(label))) {
      throw fail(403,'This message is outside the configured supplier import label.');
    }
    const header=name=>String(data.payload?.headers?.find(item=>item.name.toLowerCase()===name)?.value || '').slice(0,250);
    const date=Number(data.internalDate);
    const parts=attachments(data.payload,maxBytes,includeData);
    return {id,subject:header('subject'),sender:header('from'),receivedAt:Number.isFinite(date)?date:0,parts};
  }
  async function list(input={}) {
    const days=Number(input.days || 30);
    if (!Number.isInteger(days) || days<1 || days>90) throw fail(400,'Choose 1 to 90 days.');
    const sender=String(input.sender || '').trim();
    if (sender && !/^[A-Za-z0-9.+_-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(sender)) throw fail(400,'Enter a valid supplier email address.');
    const pageToken=String(input.pageToken || '');
    if (pageToken.length>500 || /[\p{Cc}]/u.test(pageToken)) throw fail(400,'Invalid page token.');
    const result=await get('/messages',{labelIds:labelId,maxResults:'10',
      q:'has:attachment newer_than:'+days+'d -in:sent -in:drafts'+(sender?' from:'+sender:''),
      ...(pageToken?{pageToken}:{}),fields:'messages(id),nextPageToken'});
    const rows=[];
    for (const item of result.messages || []) {
      let row;
      try { row=await message(item.id); }
      catch (error) { if (error.statusCode===403 || error.statusCode===404) continue; throw error; }
      if (row.parts.length) rows.push({...row,parts:row.parts.map(({partId,name,mime,size})=>({partId,name,mime,size}))});
    }
    return {messages:rows,nextPageToken:result.nextPageToken || ''};
  }
  async function getAttachment(messageId,partId) {
    if (typeof partId!=='string' || !partPattern.test(partId)) throw fail(400,'Invalid attachment part.');
    const row=await message(messageId,true);
    const part=row.parts.find(item=>item.partId===partId);
    if (!part) throw fail(404,'Supported attachment not found.');
    const raw=part.attachmentId?await get('/messages/'+messageId+'/attachments/'+part.attachmentId):{data:part.data,size:part.size};
    if (typeof raw.data!=='string' || raw.data.length>Math.ceil(maxBytes*4/3)+8 || !/^[A-Za-z0-9_-]+={0,2}$/.test(raw.data)) {
      throw fail(413,'Invalid or oversized Gmail attachment.');
    }
    const bytes=Buffer.from(raw.data,'base64url');
    if (bytes.length!==part.size || Number(raw.size)!==part.size) throw fail(409,'Gmail attachment size mismatch.');
    const key=mailboxKey+'|'+labelId+'|'+messageId+'|'+partId;
    return {id:deterministicUuid(key),bytes,name:part.name,contentType:part.mime,
      source:{type:'gmail',key:createHash('sha256').update(key).digest('hex'),messageId,partId,mailboxKey,
        sender:row.sender,receivedAt:row.receivedAt}};
  }
  return {list,getAttachment};
}

function fromEnv(env,maxBytes) {
  return createGmail({getToken:makeToken({clientId:env.AZOBSS_GMAIL_CLIENT_ID,clientSecret:env.AZOBSS_GMAIL_CLIENT_SECRET,
    refreshToken:env.AZOBSS_GMAIL_REFRESH_TOKEN}),labelId:env.AZOBSS_GMAIL_LABEL_ID,mailboxKey:env.AZOBSS_GMAIL_MAILBOX_KEY,maxBytes});
}

module.exports={createGmail,fromEnv,makeToken,deterministicUuid};
