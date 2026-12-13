const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname,'../deploy-server.js'),'utf8');
function fixture(strict) {
  const configs=[];
  const c=vm.createContext({
    process:{env:{AZOBSS_STRICT_JUPEM_TLS:strict?'1':''}},
    console:{warn(){}},
    require:()=>({Agent:class{constructor(o){this.options=o;configs.push(o);}}})
  });
  vm.runInContext(src.slice(src.indexOf('let azJupemInsecureDispatcher ='),src.indexOf('let nodemailer = null;')),c);
  return {c,configs};
}
for(const strict of [true,false]){
  test('same IPv4 family and existing TLS policy for normal and handshake dispatchers, strict='+strict,()=>{
    const {c,configs}=fixture(strict);
    const first=c.azJupemFetchOptions({method:'POST',body:'original'});
    const second=c.azJupemFetchOptions({method:'GET'},'map-handshake');
    assert.notEqual(first.dispatcher,second.dispatcher);
    assert.equal(c.azJupemFetchOptions({}).dispatcher,first.dispatcher);
    assert.equal(c.azJupemFetchOptions({},'map-handshake').dispatcher,second.dispatcher);
    assert.equal(configs.length,2);
    for(const cfg of configs){
      assert.equal(cfg.connect.family,4);
      assert.equal(cfg.connect.autoSelectFamily,false);
      assert.equal(cfg.connect.timeout,15000);
      assert.equal(cfg.connect.rejectUnauthorized,strict);
    }
    assert.equal(first.body,'original');
    assert.equal(first.method,'POST');
    assert.equal(c.process.env.NODE_TLS_REJECT_UNAUTHORIZED,undefined);
  });
}
test('single-line transport diagnostic captures cause and ArcGIS error without raw secrets',()=>{
  const {c}=fixture(true);
  const x=c.azJupemTransportFailure1750({cause:{code:'ETIMEDOUT'},httpStatus:502,arcgisCode:400,message:'Invalid or missing input parameters. secret=abc',mapSessionStep:'page'});
  assert.equal(x.failureCode,'ETIMEDOUT');
  assert.equal(x.upstreamHttp,502);
  assert.equal(x.arcgisCode,400);
  assert.equal(x.invalidParameters,true);
  assert.equal(x.sessionStep,'page');
  assert.equal(JSON.stringify(x).includes('secret'),false);
  assert.equal(c.azJupemTransportFailure1750({code:'secret=abc',mapSessionStep:'secret'}).failureCode,'Error');
  assert.equal(c.azJupemTransportFailure1750({code:'secret=abc',mapSessionStep:'secret'}).sessionStep,null);
});
test('tile and handshake log complete objects as a single line; existing endpoints preserved',()=>{
  assert.match(src,/console\.warn\("JUPEM lot map tile failed:", JSON\.stringify\(/);
  assert.match(src,/console\.warn\("JUPEM map handshake failed:", JSON\.stringify\(/);
  assert.match(src,/console\.warn\("NDCDB readiness check failed:", JSON\.stringify\(/);
  assert.match(src,/bboxSR: "3857", imageSR: "3857"/);
});
