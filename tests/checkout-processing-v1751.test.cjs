const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'assets/js/azobss-checkout.js'),'utf8');
const pc=fs.readFileSync(path.join(root,'assets/js/azobss-pc-shop-v1487.js'),'utf8');
const css=fs.readFileSync(path.join(root,'assets/css/azobss-checkout.css'),'utf8');
const page=fs.readFileSync(path.join(root,'checkout/index.html'),'utf8');
function fixture(){
 let now=100000,interval=null,cleared=0;
 const clock={textContent:'',hidden:false},label={textContent:''};
 const panel={isConnected:true,attrs:{},querySelector(s){return s.includes('-label')?label:clock},setAttribute(k,v){this.attrs[k]=v}};
 const stage={firstElementChild:panel,innerHTML:''};
 const ctx=vm.createContext({Date:{now:()=>now},setInterval(fn){interval=fn;return 1},clearInterval(){interval=null;cleared++}});
 vm.runInContext(source.slice(source.indexOf('function startCheckoutProcessing('),source.indexOf('async function openTechCheckout(')),ctx);
 const stop=ctx.startCheckoutProcessing(stage);
 return {clock,label,panel,stage,stop,advance(ms){now+=ms;interval?.()},active:()=>!!interval,cleared:()=>cleared};
}
test('spinner, processing text and deadline-based countdown appear immediately',()=>{
 const f=fixture();
 assert.match(f.stage.innerHTML,/az-checkout-spinner/);
 assert.match(f.stage.innerHTML,/Processing checkout/);
 assert.match(f.stage.innerHTML,/>00:15<\/time>/);
 assert.match(f.stage.innerHTML,/Next status update in/);
 assert.equal(f.clock.textContent,'00:15');
 f.advance(1000);assert.equal(f.clock.textContent,'00:14');
 f.advance(13999);assert.equal(f.clock.textContent,'00:01');assert.equal(f.clock.hidden,false);
 assert.match(css,/animation:azCheckoutSpin/);
 assert.match(css,/prefers-reduced-motion/);
});
test('countdown never goes negative and explicitly identifies delayed processing',()=>{
 const f=fixture();f.advance(15000);
 assert.equal(f.clock.textContent,'00:00');assert.equal(f.clock.hidden,true);
 assert.match(f.label.textContent,/Still processing/);assert.notEqual(f.panel.attrs['aria-busy'],'false');assert.equal(f.active(),false);
});
test('a delayed timer tick skips straight to the status message',()=>{
 const f=fixture();f.advance(180000);assert.equal(f.clock.hidden,true);assert.equal(f.active(),false);
 assert.match(f.label.textContent,/automatically/);assert.doesNotMatch(f.stage.innerHTML,/03:00|maximum remaining/);
});
test('timer stops on settlement and on panel removal',()=>{
 const a=fixture();a.stop();assert.equal(a.active(),false);assert.equal(a.panel.attrs['aria-busy'],'false');
 const b=fixture();b.panel.isConnected=false;b.advance(1000);assert.equal(b.active(),false);
});
test('existing wake status is separate from main status and phase updates preserve timer',()=>{
 assert.match(pc,/querySelector\('\[data-checkout-wake-status\]'\)/);
 assert.match(pc,/pendingPhase\.textContent=/);
 assert.match(pc,/backendPhase\.textContent=/);
 assert.match(source,/finally\s*\{\s*stopProcessing\(\)/);
 assert.match(source,/data-checkout-reopen/);
 assert.match(source,/Barang anda masih dalam troli/);
 for(const name of ['azobss-checkout.js','azobss-checkout.css','azobss-pc-shop-v1487.js']){
  const version=page.split(name+'?v=')[1]?.match(/^\d+/)?.[0];
  assert.ok(Number(version)>=1751,name);
 }
});
