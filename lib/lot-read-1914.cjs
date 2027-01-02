'use strict';
const crypto = require('node:crypto');
// Only this process holds the signing key. The relay pins the HTTPS origin
// for the verification key and accepts cadastral reads only.
const keys = crypto.generateKeyPairSync('ec',{ namedCurve: 'prime256v1' });
const publicKey = keys.publicKey.export({ format: 'jwk' });
const url = 'https://azobss-lot-reads.zedan9107.workers.dev/query';
async function query(layerUrl, params, ms) {
  const match = /^https:\/\/ebiz\.jupem\.gov\.my\/arcgis\/rest\/services\/Kadaster\/Produk_Kadaster\/MapServer\/(\d{1,2})$/.exec(layerUrl);
  if (!match || !params || (!params.geometry && !params.objectIds)) throw Error('Invalid cadastral read');
  const body = JSON.stringify({layer:Number(match[1]),params});
  const at = String(Date.now());
  const signature = crypto.sign('sha256',Buffer.from('lot-read-v1\n'+at+'\n'+body),{
    key:keys.privateKey, dsaEncoding:'ieee-p1363'
  }).toString('base64');
  const response = await fetch(url, {
    method:'POST',body,redirect:'error',signal:AbortSignal.timeout(ms),
    headers:{'Content-Type':'application/json','X-Read-Time':at,'X-Read-Signature':signature}
  });
  if (!response.ok) throw Object.assign(Error('Cadastral read unavailable'),{httpStatus:response.status});
  const data = await response.json();
  if (data?.error) throw Object.assign(Error('JUPEM map query failed'),{arcgisCode:Number(data.error.code)});
  if (!data || !(params.returnIdsOnly ? ('objectIds' in data) : Array.isArray(data.features)))
    throw Object.assign(Error('Missing map data'),{httpStatus:502});
  return data;
}
module.exports={publicKey,query};

// GP requests are separate from read-only queries. Sign only server-built export inputs.
// No AZOBSS credentials, eBiz account cookies, or user tokens cross this boundary.
async function gp(config, action, input = {}) {
  if (!['info','submit','status'].includes(action)) throw Error('Invalid GP action');
  const layer = Number(config.lotLayer);
  const job = action === 'status' ? String(input.jobId || '') : '';
  if (!Number.isInteger(layer) || layer < 1 || layer > 50 || ![1,2].includes(layer%4)
      || (action === 'status' && !/^[A-Za-z0-9_-]{1,100}$/.test(job))) throw Error('Invalid GP target');
  const path = '/gp/'+layer+'/'+action+(job ? '/'+job : '');
  const body = action === 'submit' ? new URLSearchParams({
    Layers_to_Clip: JSON.stringify(input.layers), Area_of_Interest: JSON.stringify(input.aoi),
    Feature_Format: 'Shapefile - SHP - .shp'
  }).toString() : '';
  if (body.length > 24000000) throw Error('Kawasan terlalu besar untuk eksport. Sila kecilkan kawasan.');
  const at = String(Date.now());
  const signed = 'lot-gp-v1\n'+at+'\n'+path+'\n'+body;
  const signature = crypto.sign('sha256',Buffer.from(signed),{
    key:keys.privateKey, dsaEncoding:'ieee-p1363'
  }).toString('base64');
  let response, data;
  try {
    response = await fetch('https://azobss-lot-gp.zedan9107.workers.dev'+path,{
      method:'POST',body,redirect:'error',signal:AbortSignal.timeout(action==='submit'?90000:action==='info'?55000:30000),
      headers:{'Content-Type':'application/x-www-form-urlencoded','X-GP-Time':at,'X-GP-Signature':signature}
    });
    data = await response.json();
  } catch (cause) {
    throw Object.assign(Error('GP network unavailable'),{cause,lotSubmitUncertain:action==='submit'});
  }
  if (!response.ok || !data?.ok) {
    const refusal = data?.rejected === true && [400,422].includes(data?.code);
    throw Object.assign(Error('Sambungan fail peta tidak tersedia. Sila cuba lagi.'),{
      lotExplicitRejection:refusal, httpStatus:response.status, arcgisCode:data?.code,
      lotSubmitUncertain:action==='submit' && !refusal && data?.notSent!==true,
      code:action==='status'?'AZOBSS_JUPEM_LOT_STATUS_PENDING':'GP_RELAY'
    });
  }
  if (action==='submit' && !/^[A-Za-z0-9_-]{1,100}$/.test(data.jobId||'')) {
    throw Object.assign(Error('GP job ID unavailable'),{lotSubmitUncertain:true});
  }
  return data;
}
module.exports.gp = gp;


// v1916. Only AZOBSS and the named eBiz origin terminate the inner TLS session.
// Some eBiz nodes omit the GlobalSign intermediate. Include it alongside the public roots.
const issuer1916="-----BEGIN CERTIFICATE-----\nMIIDAjCCAomgAwIBAgINAe5fIpVCSQX5AZGo3DAKBggqhkjOPQQDAzBQMSQwIgYD\nVQQLExtHbG9iYWxTaWduIEVDQyBSb290IENBIC0gUjUxEzARBgNVBAoTCkdsb2Jh\nbFNpZ24xEzARBgNVBAMTCkdsb2JhbFNpZ24wHhcNMTgxMTIxMDAwMDAwWhcNMjgx\nMTIxMDAwMDAwWjBQMQswCQYDVQQGEwJCRTEZMBcGA1UEChMQR2xvYmFsU2lnbiBu\ndi1zYTEmMCQGA1UEAxMdR2xvYmFsU2lnbiBFQ0MgT1YgU1NMIENBIDIwMTgwdjAQ\nBgcqhkjOPQIBBgUrgQQAIgNiAATDoRGNZSPhluG7q6bQA11PTe0ZD/xx44QlFam1\nBM4eLeN+wfgwalsbkjzARCM9si/fnQeKNtKAlgNmNOHTmV3VfwGbocj6+22HVWZu\nVeX/VeIGoWh1u7Lja/NDE7RsXaCjggEpMIIBJTAOBgNVHQ8BAf8EBAMCAYYwEgYD\nVR0TAQH/BAgwBgEB/wIBADAdBgNVHQ4EFgQUWHuOdSr+YYCqkEABrtboB0ZuP0gw\nHwYDVR0jBBgwFoAUPeYpSJvqB8ohREom3m7e0oPQn1kwPgYIKwYBBQUHAQEEMjAw\nMC4GCCsGAQUFBzABhiJodHRwOi8vb2NzcDIuZ2xvYmFsc2lnbi5jb20vcm9vdHI1\nMDYGA1UdHwQvMC0wK6ApoCeGJWh0dHA6Ly9jcmwuZ2xvYmFsc2lnbi5jb20vcm9v\ndC1yNS5jcmwwRwYDVR0gBEAwPjA8BgRVHSAAMDQwMgYIKwYBBQUHAgEWJmh0dHBz\nOi8vd3d3Lmdsb2JhbHNpZ24uY29tL3JlcG9zaXRvcnkvMAoGCCqGSM49BAMDA2cA\nMGQCMC4lzZGQw5mpNZBmztq8huxKf9/tRUJ5yLI4q6YU+i2fjF2FRBNA64EBmljA\n7dkSOwIwL9qYB0APhsLmV0LhknrzHZVvtqzg7NQaIV18BEIDZQgK3gjxYzADjHSH\n5uk4mCdW\n-----END CERTIFICATE-----\n";
const host1916='ebiz.jupem.gov.my';
let zipPool;
function zipConnection(opts,cb){
  if(opts.hostname!==host1916||opts.protocol!=='https:'||Number(opts.port||443)!==443)
    return cb(Error('Unexpected eBiz destination'));
  const tls=require('node:tls'), WS=require('ws');
  const at=String(Date.now()),nonce=crypto.randomBytes(16).toString('hex');
  const signature=crypto.sign('sha256',Buffer.from('azobss-ebiz-tls-v1\n'+at+'\n'+nonce),
    {key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64');
  const ws=new WS('wss://azobss-lot-zip.zedan9107.workers.dev/lot-zip',{
    headers:{'X-Lot-Time':at,'X-Lot-Nonce':nonce,'X-Lot-Proof':signature},
    followRedirects:false,perMessageDeflate:false,handshakeTimeout:12000,maxPayload:2097152
  });
  let settled=false,socket;
  const fail=error=>{
    if(settled)return;
    settled=true;clearTimeout(timer);ws.terminate();socket?.destroy();
    cb(Object.assign(Error('eBiz connection unavailable'),{code:'UND_ERR_CONNECT_TIMEOUT',cause:error}));
  };
  const timer=setTimeout(()=>fail(Error('Handshake timeout')),20000);
  ws.on('error',fail);
  ws.on('close',()=>fail(Error('Closed before TLS')));
  ws.once('open',()=>{
    const stream=WS.createWebSocketStream(ws);
    stream.on('error',fail);
    socket=tls.connect({socket:stream,servername:host1916,rejectUnauthorized:true,
      ca:[...tls.rootCertificates,issuer1916],ALPNProtocols:['http/1.1'],minVersion:'TLSv1.2'});
    socket.once('error',fail);
    socket.once('secureConnect',()=>{
      if(settled)return;
      if(!socket.authorized)return fail(Error('Certificate verification failed'));
      settled=true;clearTimeout(timer);
      cb(null,socket);
    });
  });
}
function zipDispatcher(){
  if(!zipPool){
    const {Pool}=require('undici');
    zipPool=new Pool('https://'+host1916,{connect:zipConnection,connections:2,pipelining:1,keepAliveTimeout:12000,keepAliveMaxTimeout:25000});
  }
  return zipPool;
}
module.exports.zipDispatcher=zipDispatcher;

// Separate connection budgets for public tiles and paid archives.
let tilePool, archivePool;
function ebizPool1917(connections){
  return new (require('undici').Pool)('https://'+host1916,{connect:zipConnection,connections,pipelining:1,keepAliveTimeout:12000,keepAliveMaxTimeout:25000});
}
module.exports.tileDispatcher=()=>tilePool ||= ebizPool1917(5);
module.exports.archiveDispatcher=()=>archivePool ||= ebizPool1917(2);

let paRelay, paDirect;
module.exports.paDispatcher = function(direct) {
  if (!direct) return paRelay ||= ebizPool1917(3);
  return paDirect ||= new (require('undici').Pool)('https://'+host1916, {
    connections:2, pipelining:1, connect:{ timeout:9000, family:4, rejectUnauthorized:true,
      ca:[...require('node:tls').rootCertificates,issuer1916] }
  });
};
