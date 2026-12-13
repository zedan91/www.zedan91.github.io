const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {EventEmitter}=require('node:events');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../deploy-server.js'),'utf8');
const chunk=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+a.length));
test('handshake dispatcher uses IPv4 with full connect budget, no family race',()=>{
 let config;
 const c=vm.createContext({process:{env:{AZOBSS_STRICT_JUPEM_TLS:'1'}},require:()=>({Agent:class{constructor(o){config=o}}})});
 vm.runInContext(chunk('let azJupemMapHandshakeDispatcher =','// v1749: one bounded'),c);
 c.azGetJupemMapHandshakeDispatcher();
 assert.equal(config.connect.family,4);
 assert.equal(config.connect.autoSelectFamily,false);
 assert.equal(config.connect.timeout,15000);
 assert.equal(config.connect.rejectUnauthorized,true);
});
function fixture(mode){
 const c=vm.createContext({Date,setTimeout,clearTimeout,Promise});
 vm.runInContext(chunk('function azJupemNetworkProbe1749(','function azJupemFetchOptions('),c);
 const fake={get(url,opts,cb){
   assert.equal(new URL(url).hostname,'ebiz.jupem.gov.my');
   assert.equal(opts.family,4);assert.equal(opts.rejectUnauthorized,true);
   assert.equal(opts.headers.Cookie,undefined);
   const req=new EventEmitter();req.destroy=()=>{};
   queueMicrotask(()=>{
    const sock=new EventEmitter();req.emit('socket',sock);
    if(mode==='dns'){sock.emit('lookup',Error('dns'));req.emit('error',{code:'ENOTFOUND'});return;}
    sock.emit('lookup',null,'192.0.2.1',4);
    if(mode==='tcp'){req.emit('error',{code:'ETIMEDOUT'});return;}
    if(mode==='hang')return;
    sock.emit('connect');
    if(mode==='tls'){req.emit('error',{code:'CERT_HAS_EXPIRED'});return;}
    sock.emit('secureConnect');
    cb({statusCode:200,destroy(){}});
   });
   return req;
 }};
 return c.azJupemNetworkProbe1749(fake,30);
}
for(const [mode,phase,code] of [['dns','dns','ENOTFOUND'],['tcp','tcp','ETIMEDOUT'],['tls','tls','CERT_HAS_EXPIRED'],['hang','tcp','ETIMEDOUT'],['success','http',null]]){
 test('native probe: '+mode,async()=>{
  const r=await fixture(mode);
  assert.equal(r.phase,phase);assert.equal(r.code,code);
  assert.equal(r.http,mode==='success'?200:null);
 });
}
