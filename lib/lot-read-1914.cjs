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
