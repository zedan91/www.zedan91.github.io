const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'deploy-server.js'), 'utf8');
const front = fs.readFileSync(path.join(root, 'assets/js/azobss-lot-selection-map.js'), 'utf8');
const get = (s,a,b) => s.slice(s.indexOf(a), s.indexOf(b,s.indexOf(a)+a.length));
const config = get(server,'const AZOBSS_JUPEM_LOT_CONFIG =','// 574:');
const helpers = get(server,'function azobssGetAllLotMapLayerIds(productCode)','function azobssNormalizeLotPolygon(value)');
const ctx = vm.createContext({Buffer, cleanLotProduct: String, cleanLotStateCode: String});
vm.runInContext(config + helpers,ctx);
const plain = v => JSON.parse(JSON.stringify(v));
const getConfig = (p,s) => ctx.azobssGetLotMapConfig(p,s);
const tile = (lat, lon, z) => [z, Math.floor((lon+180)/360*2**z), Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*2**z)];
const jinjang = tile(3.211,101.660,16);
const klang = tile(3.044,101.445,16);
test('Selangor C3, Jinjang border: one composite export includes Selangor and WP KL', () => {
  assert.deepEqual(plain(ctx.azobssLotTileLayerIds(getConfig('2','10'),'',false,true,...jinjang)),[42,43,50,51]);
});
test('normal NDCDB and layers-only keep appropriate product and layer mode',()=>{
  assert.deepEqual(plain(ctx.azobssLotTileLayerIds(getConfig('1','10'),'lots',false,true,...jinjang)),[41,49]);
  assert.deepEqual(plain(ctx.azobssLotTileLayerIds(getConfig('2','14'),'sheets',false,true,...jinjang)),[51,43]);
});
test('outside border and other states preserve existing layer selection',()=>{
  assert.deepEqual(plain(ctx.azobssLotTileLayerIds(getConfig('2','10'),'',false,true,...klang)),[42,43]);
  assert.deepEqual(plain(ctx.azobssLotTileLayerIds(getConfig('2','01'),'',false,true,...jinjang)),[2,3]);
  assert.deepEqual(plain(ctx.azobssLotTileLayerIds(getConfig('2','10'),'',false,false,...jinjang)),[42,43]);
});
test('explicit all states remains unchanged and Putrajaya alias deduplicates',()=>{
  const all=plain(ctx.azobssLotTileLayerIds(getConfig('2','10'),'lots',true,true,...jinjang));
  assert.deepEqual(all,plain(ctx.azobssGetAllLotMapLayerIdsByType('2','lots')));
  assert.equal(all.length,new Set(all).size);
  assert.deepEqual(plain(ctx.azobssLotTileLayerIds(getConfig('2','16'),'',false,true,...jinjang)),[50,51,42,43]);
});
test('ArcGIS JSON token expiry recognized; unrelated outage and valid PNG are not auth errors',()=>{
  const reject=ctx.azobssLotTileAuthRejected;
  assert.equal(reject(200,'application/json',Buffer.from('{"error":{"code":498}}')),true);
  assert.equal(reject(499,'text/plain',Buffer.from('')),true);
  assert.equal(reject(502,'application/json',Buffer.from('{"error":{"code":502}}')),false);
  assert.equal(reject(200,'image/png',Buffer.from('')),false);
});
const route = get(server,'    const lotTileMatch = pathname.match(', '    if (pathname === "/api/jupem-lot-selection/capabilities"');
const runRoute = async (replies) => {
  const c=vm.createContext({Buffer,URL,URLSearchParams,AbortSignal,sharp:null,console:{warn(){}},
    cleanLotProduct:String,cleanLotStateCode:String,
    tileOptions1917:x=>x,azRateLimitOrSend:()=>false,azJupemFetchOptions:x=>x,azobssJupemBaseHeaders:x=>x,
    azobssJupemMapAuthCache:{token:'old',cookie:'old',expiresAt:1},
    calls:[], authCalls:0, replies:[...replies],
    send:(_res,status,body,type,headers)=>({status,body,type,headers})});
  vm.runInContext(config+helpers+`
    async function azobssGetJupemMapAuth(){
      authCalls++;
      if(!azobssJupemMapAuthCache.token) azobssJupemMapAuthCache={token:'fresh',cookie:'fresh',expiresAt:1};
      return azobssJupemMapAuthCache;
    }
    async function azobssRefreshMapAuth1747(){azobssJupemMapAuthCache={token:'fresh',cookie:'fresh',expiresAt:1};return azobssGetJupemMapAuth();}
    function tileSession1917(old){return old ? azobssRefreshMapAuth1747() : azobssGetJupemMapAuth()}
    async function fetch(url){ calls.push(new URL(url).searchParams.get('token')); const x=replies.shift(); return {ok:x.status===200,status:x.status,headers:{get:()=>x.type},arrayBuffer:async()=>x.body}; }
    async function handle(pathname, parsed, req, res){`+route+`}`,c);
  const [zoom,x,y]=jinjang;
  const result=await c.handle('/api/jupem-lot-map/tile/'+zoom+'/'+x+'/'+y+'.png',{query:{produk:'2',negeri:'10',scope:'adjacent'}},{method:'GET'},{});
  return {result,calls:plain(c.calls),authCalls:c.authCalls};
};
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(32)]);
test('tile route refreshes expired token once then returns PNG',async()=>{
  const r=await runRoute([{status:200,type:'application/json',body:Buffer.from('{"error":{"code":498}}')},{status:200,type:'image/png',body:png}]);
  assert.equal(r.result.status,200);assert.deepEqual(r.calls,['old','fresh']);
});
test('tile route rejects fake PNG, unrelated upstream error and repeated expiry',async()=>{
  const a=await runRoute([{status:200,type:'image/png',body:Buffer.alloc(40)}]);
  assert.equal(a.result.status,502);assert.equal(a.result.headers['Cache-Control'],'no-store');
  const b=await runRoute([{status:502,type:'text/html',body:Buffer.from('error')}]);
  assert.equal(b.result.status,502);assert.equal(b.calls.length,1);
  const bad={status:200,type:'application/json',body:Buffer.from('{"error":{"code":499}}')};
  const c=await runRoute([bad,bad]);assert.equal(c.result.status,502);assert.equal(c.calls.length,2);
});
test('front-end uses adjacent scope only on selected states and keeps selection state',()=>{
  assert.match(front,/const adjacent = \['10', '14', '16'\]\.includes\(String\(state\)\)/);
  assert.match(front,/stateCode: activeStateCode, geometry/);
  assert.match(front,/data-cadastral-reload/);
  assert.match(front,/previous >= 2/);
  assert.match(front,/layer\.setUrl\(url, true\)/);
  assert.match(front,/cadastralTileStates\.delete\(event\.tile\)/);
  assert.match(front,/azobss-lot-map|jupem-lot-map/);
  assert.match(fs.readFileSync(path.join(root,'PA-BM/index.html'),'utf8'),/azobss-lot-selection-map\.js\?v=1917/);
});

test('tile failures expose safe stage and upstream HTTP/ArcGIS status, never raw body',async()=>{
 const x=await runRoute([{status:502,type:'text/html',body:Buffer.from('private-body')}]);
 assert.equal(x.result.headers['X-AZOBSS-Tile-Failure'],'tile-export; http=502; arcgis=-; code=Error');
 const y=await runRoute([{status:200,type:'application/json',body:Buffer.from('{"error":{"code":500,"message":"private-body"}}')}]);
 assert.equal(y.result.headers['X-AZOBSS-Tile-Failure'],'tile-export; http=200; arcgis=500; code=Error');
 assert.equal(JSON.stringify(y.result).includes('private-body'),false);
});
