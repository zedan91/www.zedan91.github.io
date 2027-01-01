const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../deploy-server.js'),'utf8');
const slice=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)+a.length));
function ctx(opts){
 const c=vm.createContext({require:()=>({query:async()=>({objectIds:[12]})}),Date,console,...opts});
 vm.runInContext(slice('function azMapHandshakeTransport1748(', 'async function azobssGetJupemMapAuth(')+slice('const lotReads1914 =','const AZOBSS_JUPEM_LOT_READ_RETRY_MS')+slice('async function azobssQueryLotFeatureSet(', 'async function azobssDetectLotMapConfig(')+slice('function azobssSelectedObjectIdsFromFeatureSet(', 'function azobssLotReferenceSelectionMode('),c);
 return c;
}
test('session transport timeout uses bounded read-only relay, not a second handshake',async()=>{
 let calls=0;const c=ctx({azobssGetJupemMapAuth:async()=>{calls++;throw Object.assign(Error(),{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}})}});
 assert.equal((await c.lotEstimateSession1914(500)).readRelay,true);
 assert.equal((await c.lotEstimateSession1914(500)).readRelay,true);assert.equal(calls,1);
});
test('keep direct session on success and propagate explicit denials',async()=>{
 const c=ctx({azobssGetJupemMapAuth:async()=>({token:'ok'})});
 assert.equal((await c.lotEstimateSession1914(500)).token,'ok');
 c.azobssGetJupemMapAuth=async()=>{throw Object.assign(Error(),{httpStatus:403})};
 await assert.rejects(c.lotEstimateSession1914(500),e=>e.httpStatus===403);
});
test('incomplete or duplicate IDs cannot enter price calculation',async()=>{
 const c=ctx({azobssArcGisOutSpatialReference:String,azobssQueryLotData:async()=>({features:[1,1].map(OBJECTID=>({attributes:{OBJECTID}}))})});
 await assert.rejects(c.azobssQueryLotFeatureSet({lotLayer:41},{},{readRelay:true},{objectIds:[1,2]}),e=>e.lotReadStep==='lot geometry');
});
test('no GP jobs, other hosts or empty queries through read transport',async()=>{
 const lib=require('../lib/lot-read-1914.cjs');
 assert.equal(lib.publicKey.d,undefined);
 for(const u of ['https://ebiz.jupem.gov.my/arcgis/rest/services/Kadaster/foo/submitJob','https://example.org/MapServer/41'])
   await assert.rejects(lib.query(u,{geometry:'{}'},100),/Invalid cadastral/);
});
