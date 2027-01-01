const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../deploy-server.js'),'utf8');
const slice=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+a.length));
function setup(gp) {
  const c=vm.createContext({lotReads1914:{gp},console,lotEstimateSession1914:async()=>({readRelay:true}),azobssGetLotMapConfig:()=>({gp:'test',lotLayer:41})});
  vm.runInContext(slice('const AZOBSS_LOT_GP_EXPORT_MODE =','async function azobssWaitForLotGpJobReady('),c);
  return c;
}
const estimate={config:{gp:'test',lotLayer:41},auth:{readRelay:true},
  selectedObjectIds:Array.from({length:3001},(_,i)=>i+1),
  featureSet:{features:Array.from({length:3001},(_,i)=>({geometry:{rings:[[[i,0],[i,1],[i+1,1],[i,0]]]}}))}};
test('3001 lots preserve exact natural AOI, IDs and status without another direct handshake',async()=>{
  const calls=[],c=setup(async(config,act,data)=>{
    calls.push(act);
    if(act==='info')return {multi:true};
    if(act==='status'){assert.equal(data.jobId,'job');return {jobStatus:'esriJobSucceeded'}}
    assert.equal(data.layers[0].filter,'OBJECTID IN ('+estimate.selectedObjectIds.join(',')+')');
    assert.equal(data.aoi.features[0].geometry.rings.length,3001);
    return {jobId:'job',jobStatus:'esriJobSubmitted'};
  });
  const j=await c.azobssSubmitLotGpJob(estimate,true);
  assert.equal(j.selectedObjectIdCount,3001);
  assert.equal(await c.azobssGetLotGpJobStatus('1','10',j.jobId),'esriJobSucceeded');
  assert.deepEqual(calls,['info','submit','status']);
});
test('uncertain relay delivery does not trigger an alternate GP request',async()=>{
  let n=0;const c=setup(async(_,act)=>{if(act==='info')return {};n++;throw Object.assign(Error('lost'),{lotSubmitUncertain:true})});
  await assert.rejects(c.azobssSubmitLotGpJob(estimate,true),e=>e.lotSubmitUncertain);
  assert.equal(n,1);
});
test('only exact GP paths are accepted by transport, login and arbitrary jobs are refused',async()=>{
 const lib=require('../lib/lot-read-1914.cjs');
 await assert.rejects(lib.gp({lotLayer:41},'login'),/Invalid/);
 await assert.rejects(lib.gp({lotLayer:43},'submit'),/Invalid/);
 await assert.rejects(lib.gp({lotLayer:41},'status',{jobId:'../other'}),/Invalid/);
});
test('progress cancels on replacement and only reaches 100 when confirmed',()=>{
 const src=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-lot-selection-map.js'),'utf8');
 const meter={firstElementChild:{},lastElementChild:{}},clock={now:()=>0},timers=new Map();
 const c=vm.createContext({meter,Date:clock,window:{setInterval(fn){timers.set(fn,true);return fn},clearInterval(fn){timers.delete(fn)}}});
 vm.runInContext(src.slice(src.indexOf('let meterOwner ='),src.indexOf('const retryEstimateButton =')),c);
 const ctl=new AbortController(),old=c.beginMeter(ctl.signal,'test',10000);
 clock.now=()=>65000;
 for(const fn of timers.keys())fn();
 assert.ok(meter.lastElementChild.value<100);assert.match(meter.firstElementChild.textContent,/% .*1:05/);
 ctl.abort();assert.equal(timers.size,0);assert.equal(meter.hidden,true);
 const next=c.beginMeter(new AbortController().signal,'test',10000);
 old.stop(true);assert.equal(meter.lastElementChild.value,1);
 next.stop(true);assert.equal(meter.lastElementChild.value,100);assert.equal(timers.size,0);
});
