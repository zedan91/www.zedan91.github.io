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
