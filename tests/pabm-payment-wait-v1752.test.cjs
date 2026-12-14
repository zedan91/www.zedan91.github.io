const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-pabm-payment-wait-v1752.js'),'utf8');
function setup({label='Teruskan Pembayaran',message='Pergi ke halaman pembayaran',disabled=false}={}){
  let now=1000, tick, reloads=0;
  const el=(textContent='',hidden=false,disabled=false)=>({textContent,hidden,disabled,attrs:new Map(),handlers:{},
    getAttribute(k){return this.attrs.get(k)||null},setAttribute(k,v){this.attrs.set(k,v)},removeAttribute(k){this.attrs.delete(k)},
    addEventListener(k,fn){this.handlers[k]=fn}});
  const pay=el(label,false,disabled),status=el(message),retry=el('',true),help=el('',true),reload=el('',true);
  const els={payPaBmToyyibButton:pay,paBmToyyibStatus:status,paBmVerifyAgainButton:retry,azPaBmWaitHelp1752:help,azPaBmReload1752:reload};
  const window={setInterval(fn){tick=fn},addEventListener(){},getComputedStyle(e){return {display:e.hidden?'none':'block'}},location:{reload(){reloads++}}};
  vm.runInNewContext(code,{window,document:{getElementById:k=>els[k]},Date:{now:()=>now},MutationObserver:class{observe(){}}});
  return {pay,status,retry,help,reload,step(ms=0){now+=ms;tick()},reloads:()=>reloads};
}
{
  const x=setup();assert.equal(x.pay.getAttribute('data-az-pay-wait1752'),null);
  x.pay.handlers.click(); assert.equal(x.pay.getAttribute('data-az-pay-count1752'),'(10s)');
  x.pay.textContent='Memproses...';x.pay.disabled=true;
  x.step(3000);assert.equal(x.pay.getAttribute('data-az-pay-count1752'),'(7s)');
  x.step(7000);assert.equal(x.pay.getAttribute('data-az-pay-wait1752'),'1');assert.equal(x.help.hidden,false);
  assert.equal(x.reload.hidden,false);assert.equal(x.pay.disabled,true);
  x.reload.handlers.click();assert.equal(x.reloads(),1);
  x.pay.textContent='Teruskan Pembayaran';x.status.textContent='Bayaran dibatalkan';x.pay.disabled=false;
  x.step();assert.equal(x.pay.getAttribute('data-az-pay-wait1752'),null);assert.equal(x.help.hidden,true);
}
{
  const x=setup({label:'Menyemak Bayaran...',message:'Sambungan semakan terganggu',disabled:true});
  assert.equal(x.pay.getAttribute('data-az-pay-count1752'),'(10s)');
  x.step(10000);assert.equal(x.reload.hidden,false);
  x.retry.hidden=false;x.step();assert.equal(x.reload.hidden,true);assert.equal(x.help.hidden,false);
  x.pay.textContent='Teruskan Pembayaran';x.status.textContent='Pembayaran berjaya';x.pay.disabled=false;
  x.step();assert.equal(x.pay.getAttribute('data-az-pay-wait1752'),null);
}
{
  const x=setup(); x.pay.handlers.click();x.status.textContent='Pembayaran gagal';x.step(100);
  assert.equal(x.pay.getAttribute('data-az-pay-wait1752'),null);assert.equal(x.help.hidden,true);
}
{
  const x=setup();x.pay.handlers.click();x.step(10000);
  assert.equal(x.pay.getAttribute('data-az-pay-wait1752'),null);
  assert.equal(x.help.hidden,true);
}
console.log('PASS: 4 simulated payment UI scenarios');
