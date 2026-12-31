const test=require('node:test'),a=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
function load(){
 const writes=[],feedback={classList:{toggle(){}}};
 const ctx=vm.createContext({document:{addEventListener(){},getElementById:id=>id==='azShippingDialog1799'?null:feedback,querySelectorAll:()=>[]},navigator:{clipboard:{writeText:async t=>writes.push(t)}}});
 ctx.window=ctx;
 for(const name of ['azobss-phone','azobss-admin-shipping-labels-v1799']){
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../assets/js',name+'.js'),'utf8').replace(/^export /gm,''),ctx);
 }
 return {ctx,writes,feedback};
}
const r={name:'Amir Test',company:'Test Co',phone:'+6011-2345 6789',email:'test@example.org',address:'7, Jalan Test\n68100 Batu Caves, Selangor',postcode:'68100',state:'Selangor',city:'Batu Caves',country:'Malaysia'};
test('EasyParcel domestic receiver uses separate lines and a single postcode',()=>{
 const {ctx}=load();
 a.equal(ctx.courierText(r,'easy'),'Amir Test\n01123456789\n7, Jalan Test, 68100 Batu Caves, Selangor, Malaysia\ntest@example.org');
 a.equal(ctx.courierText({...r,phone:'+011-2345 6789',address:'7, Jalan Test'},'easy'),ctx.courierText(r,'easy'));
 for(const bad of [{name:''},{phone:'+6581111111'},{postcode:'12345'},{country:'SG'},{address:''},{address:'Unit 1',postcode:''}])a.throws(()=>ctx.courierText({...r,...bad},'easy'));
});
test('Recipient and drop-off fields stay separate. No stale email fallback',()=>{
 const {ctx}=load();
 a.ok(ctx.courierText(r,'block').endsWith(r.email));
 a.equal(ctx.courierText(r,'stop'),'Amir Test\n01123456789\n7, Jalan Test, 68100 Batu Caves, Selangor, Malaysia');
 a.ok(!ctx.courierText({...r,email:''},'block').includes('@'));
 a.throws(()=>ctx.courierText({...r,email:''},'email'));
 a.equal(ctx.courierText({phone:r.phone},'phone'),'01123456789');
 for(const k of ['email','name','city','state','postcode','country','company'])a.equal(ctx.courierText(r,k),r[k]);
 a.equal(ctx.courierText({address:'A B',country:'Singapore',postcode:'123456'},'full'),'A B, 123456, Singapore');
});
test('All courier panels use escaped keys and show supported copy fields only',()=>{
 const {ctx}=load();
 for(const carrier of ['EasyParcel','Ninja Van','GDEX','DHL eCommerce','Lalamove','GrabExpress','Other']){
  const html=ctx.courierPanel({key:'a"><img>',parcels:[{courier:carrier}]});
  a.ok(!html.includes('<img>'));a.ok(html.includes('data-copy-profile="'+carrier+'"'));
  a.ok(html.includes('Copy Name')&&html.includes('Copy Phone'));
  a.ok(html.includes('Copy Drop-off details')===['GrabExpress','Lalamove'].includes(carrier));
 }
});
test('Quick copy across history and draft keeps last recipient only and does not change records',async()=>{
 const {ctx,writes,feedback}=load();
 const draft={...r,name:'Siti Test',email:'',phone:'0123456789',company:'',address:'1, Jalan Ujian'};
 ctx.saved={key:'a',reference:'A',recipient:r};ctx.draft={key:'b',reference:'B',recipient:draft};
 const before=JSON.stringify([ctx.saved,ctx.draft]);
 vm.runInContext("history=[saved];selected.set('b',draft);mode='history'",ctx);
 const click=(key,field)=>ctx.perform('courierCopy',key,{dataset:{copyProfile:'Ninja Van',copyField:field}});
 const first=click('a','block');vm.runInContext("mode='prepare'",ctx);const last=click('b','block');
 await Promise.all([first,last]);
 a.deepEqual(writes,[ctx.courierText(r,'block'),'Siti Test\n0123456789\n1, Jalan Ujian, 68100 Batu Caves, Selangor, Malaysia']);
 await click('b','email');a.match(feedback.textContent,/Do not paste/);a.equal(writes.length,2);
 a.equal(JSON.stringify([ctx.saved,ctx.draft]),before);
});
test('EasyParcel appends only a valid recipient email and preserves the original three lines without it',()=>{
 const {ctx}=load();
 const base='Amir Test\n7, Jalan Test, 68100 Batu Caves, Selangor, Malaysia\n01123456789';
 for(const email of [undefined,null,'','   ','\t\n'])a.equal(ctx.courierText({...r,email},'easy'),base);
 a.equal(ctx.courierText({...r,email:'  Test+label@example.org  '},'easy'),'Amir Test\n01123456789\n7, Jalan Test, 68100 Batu Caves, Selangor, Malaysia\nTest+label@example.org');
 for(const email of ['invalid','x@','test@example.org\nb@example.org'])a.throws(()=>ctx.courierText({...r,email},'easy'),/recipient email/);
});
test('EasyParcel History to Prepare keeps only the current recipient email and reports three or four lines',async()=>{
 const {ctx,writes,feedback}=load();
 ctx.saved={key:'same',reference:'QA',recipient:r};ctx.draft={key:'same',reference:'QA',recipient:{...r,email:''}};
 const click=()=>ctx.perform('courierCopy','same',{dataset:{copyProfile:'EasyParcel',copyField:'easy'}});
 vm.runInContext("history=[saved];selected.set('same',draft);mode='history'",ctx);
 const first=click();vm.runInContext("mode='prepare'",ctx);await Promise.all([first,click()]);
 a.deepEqual(writes.map(t=>t.split('\n').length),[4,3]);a.equal(writes[0],ctx.courierText(r,'easy'));
 a.match(feedback.textContent,/no email/);
 ctx.draft.recipient.email='new@example.org';await click();a.equal(writes[2],writes[0].replace(r.email,'new@example.org'));a.match(feedback.textContent,/with email/);
 ctx.draft.recipient.email='bad';await click();a.equal(writes.length,3);a.match(feedback.textContent,/Do not paste/);
});
test('Smart Address keeps the entire locality on the address line and does not copy a company as the name',()=>{
 const {ctx}=load();
 const address='12-3 Jalan Contoh 2/2 Pinggiran Batu Caves, 68100 Batu Caves, Selangor, Malaysia';
 const row={...r,address};
 a.deepEqual(ctx.courierText(row,'easy').split('\n'),[r.name,'01123456789',address,r.email]);
 a.deepEqual(ctx.courierText({...row,email:''},'easy').split('\n'),[r.name,address,'01123456789']);
});
test('Ninja Van Smart Paste follows EasyParcel and keeps local phone before full address',()=>{
 const {ctx}=load();
 const html=ctx.quickActions('a"><img>','Ninja Van');
 a.match(html,/data-copy-profile="Ninja Van" data-copy-field="ninja">Copy Ninja Van Smart Paste/);
 a.doesNotMatch(html,/EasyParcel/);
 a.match(ctx.quickActions('qa','EasyParcel'),/Copy EasyParcel Smart Address/);
 a.ok(!html.includes('<img>'));
 const base='Amir Test\n01123456789\n7, Jalan Test, 68100 Batu Caves, Selangor, Malaysia';
 a.equal(ctx.courierText(r,'ninja'),base+'\n'+r.email);
 for(const email of ['',undefined,'  '])a.equal(ctx.courierText({...r,email},'ninja'),base);
 for(const bad of [{name:''},{address:''},{postcode:'12345'},{postcode:'',address:'Unit 1'},{country:'SG'},{phone:'+6581111111'},{email:'bad'}])a.throws(()=>ctx.courierText({...r,...bad},'ninja'));
});
test('Ninja Van quick copy switches tabs without stale receiver details or changes to labels',async()=>{
 const {ctx,writes,feedback}=load();
 ctx.saved={key:'same',reference:'QA',recipient:r};
 ctx.draft={key:'same',reference:'QA',recipient:{...r,name:'Siti Test',phone:'0123456789',address:'Unit 10',email:''}};
 const before=JSON.stringify([ctx.saved,ctx.draft]);
 const click=()=>ctx.perform('courierCopy','same',{dataset:{copyProfile:'Ninja Van',copyField:'ninja'}});
 vm.runInContext("history=[saved];selected.set('same',draft);mode='history'",ctx);
 const first=click();vm.runInContext("mode='prepare'",ctx);await Promise.all([first,click()]);
 a.deepEqual(writes,[ctx.courierText(r,'ninja'),'Siti Test\n0123456789\nUnit 10, 68100 Batu Caves, Selangor, Malaysia']);
 a.match(feedback.textContent,/Ninja Van Smart Paste \(no email\)/);
 vm.runInContext("mode='history'",ctx);await click();a.equal(writes[2],writes[0]);a.match(feedback.textContent,/with email/);
 a.equal(JSON.stringify([ctx.saved,ctx.draft]),before);
});
test('GDEX copies a domestic subscriber number for the fixed +60 prefix only',()=>{
 const {ctx}=load();
 for(const phone of ['+6011-2345 6789','+011-2345 6789','01123456789','601123456789']){
  a.equal(ctx.courierText({...r,phone},'gdexPhone'),'1123456789');
 }
 a.equal(ctx.courierText({...r,phone:'0123456789'},'gdexPhone'),'123456789');
 a.equal(ctx.courierText(r,'phone'),'01123456789');
 for(const bad of [{country:'SG'},{phone:'+6581234567'},{phone:'01234'},{phone:''}])a.throws(()=>ctx.courierText({...r,...bad},'gdexPhone'));
});
test('GDEX removes only terminal locality data and keeps matching words within a street',()=>{
 const {ctx}=load();
 const street='1A Jalan Ujian 2/2 Pinggiran Batu Caves';
 for(const address of [street,street+', 68100 Batu Caves, Selangor, Malaysia',street+'\n68100 BATU CAVES SELANGOR',street+' 68100']){
  const item={...r,address};
  a.equal(ctx.courierText(item,'gdex1'),street);
  a.throws(()=>ctx.courierText(item,'gdex2'),/Leave it blank/);
  a.equal(ctx.courierText(item,'postcode'),'68100');
 }
 a.equal(ctx.courierText(r,'address'),'7, Jalan Test, 68100 Batu Caves, Selangor');
 for(const bad of [{postcode:'43210'},{country:'Singapore'},{address:''},{address:'68100'}])a.throws(()=>ctx.courierText({...r,...bad},'gdex1'));
});
test('GDEX splits the street at a word boundary with no lost data, or rejects overflow',()=>{
 const {ctx}=load();
 for(const street of ['A'.repeat(60)+' '+'B'.repeat(60),'Unit 4 Block 16, Pangsapuri Ujian Indah, Jalan Contoh Bandar Utama, Taman Indah Jaya']){
  const item={...r,address:street+', 68100 Batu Caves, Selangor, Malaysia'};
  const lines=['gdex1','gdex2'].map(k=>ctx.courierText(item,k));
  a.ok(lines.every(x=>x.length>0&&x.length<=60));a.equal(lines.join(' '),street);
 }
 a.equal(ctx.courierText({...r,address:'A'.repeat(60)},'gdex1').length,60);
 for(const k of ['gdex1','gdex2'])a.throws(()=>ctx.courierText({...r,address:'Jalan Ujian '.repeat(12)},k),/60 characters/);
});
test('GDEX copy buttons use current record in both tabs and leave original and bulk details untouched',async()=>{
 const {ctx,writes,feedback}=load();
 const panel=ctx.courierButtons('one','GDEX');
 for(const button of ['Phone','Address 1','Address 2','Postcode','Email'])a.ok(panel.includes('Copy '+button+'<'));
 ctx.saved={key:'one',reference:'QA1',recipient:r};ctx.draft={key:'one',reference:'QA2',recipient:{...r,address:'Unit 4 Block 16, Pangsapuri Ujian Indah, Jalan Contoh Bandar Utama, Taman Indah Jaya'}};
 const before=JSON.stringify([ctx.saved,ctx.draft]);
 const click=copyField=>ctx.perform('courierCopy','one',{dataset:{copyProfile:'GDEX',copyField}});
 vm.runInContext("selected.set('one',draft);history=[saved];mode='prepare'",ctx);
 await click('gdex1');await click('gdex2');a.equal(writes.join(' '),ctx.draft.recipient.address);
 vm.runInContext("mode='history'",ctx);
 await click('gdex2');a.equal(writes.length,2);a.match(feedback.textContent,/Do not paste/);
 await click('gdexPhone');await click('gdex1');a.deepEqual(writes.slice(2),['1123456789','7, Jalan Test']);
 a.equal(JSON.stringify([ctx.saved,ctx.draft]),before);
});
const place={latitude:3.2554988,longitude:101.6941377,address:'Tingkat 1, 30-1B, Jalan Pinggiran 2/2, Taman Pinggiran, 68100 Batu Caves, Selangor'};
const atShop={...r,address:'30-1B JALAN PINGGIRAN 2/2 PINGGIRAN BATU CAVES, 68100 BATU CAVES, Selangor, Malaysia'};
test('Lalamove store pin requires full recipient match and current Admin location',()=>{
 const {ctx}=load();
 a.equal(ctx.lalaStorePin(atShop),'');
 ctx.AZStore={current:place};
 a.equal(ctx.lalaCoordinates(atShop),'3.2554988, 101.6941377');
 a.equal(ctx.lalaCoordinates({...r,address:place.address}),'3.2554988, 101.6941377');
 for(const patch of [{address:r.address},{address:atShop.address.replace('30-1B','32')},{address:atShop.address.replace('2/2','2/1')},{country:'SG'},{city:'Kajang'},{postcode:'18300'},{state:'Johor'},{address:''}])a.throws(()=>ctx.lalaCoordinates({...atShop,...patch}));
 ctx.AZStore.current={...place,address:r.address};
 a.throws(()=>ctx.lalaCoordinates(atShop));
});
test('Lalamove manual pins reject empty, reversed, multiple or malformed pairs',()=>{
 const {ctx}=load();
 a.equal(ctx.lalaCoordinates(r,' 3.123456,101.765432 '),'3.123456, 101.765432');
 for(const bad of ['', '101.2, 3.2','0,0','3.2, 101.2, 3.3, 101.3','3.1, null','3.1, 181','NaN, 101.3','3.14,101.12 extra'])a.throws(()=>ctx.lalaCoordinates(r,bad));
});
test('Copy Lalamove opens four separate actions for each label',()=>{
 const {ctx}=load();
 a.match(ctx.quickActions('qa','Lalamove'),/Copy Lalamove/);
 const panel=ctx.courierButtons('qa','Lalamove').split('</section>')[0];
 a.deepEqual([...panel.matchAll(/data-copy-field="(\w+)"/g)].map(m=>m[1]),['name','phone','lalaAddress','coordinates']);
 a.match(panel,/data-lala-pin/);
 a.equal(ctx.courierText(r,'lalaAddress'),ctx.courierText(r,'destination'));
 a.ok(!ctx.courierText(r,'lalaAddress').includes(r.name));
});
test('Lalamove coordinates cannot carry over to a second record or another tab',async()=>{
 const {ctx,writes,feedback}=load();
 ctx.AZStore={current:place};ctx.rows=[{key:'a',reference:'A',recipient:atShop},{key:'b',reference:'B',recipient:r}];
 vm.runInContext("history=rows;selected.set('a',rows[0]);selected.set('b',rows[1])",ctx);
 const click=(key,pin)=>ctx.perform('courierCopy',key,{dataset:{copyProfile:'Lalamove',copyField:'coordinates'},closest:()=>({querySelector:()=>({value:pin})})});
 await click('a');vm.runInContext("mode='history'",ctx);await click('b');a.match(feedback.textContent,/Do not paste/);
 await click('b','3.1,101.1');a.deepEqual(writes,['3.2554988, 101.6941377','3.1, 101.1']);
 a.equal(ctx.rows[1].recipient,r);
});
test('Coordinates disabled until an automatic or valid manual pin is present',()=>{
 const {ctx}=load();ctx.AZStore={current:place};
 a.match(ctx.lalaTools('b',r,''),/data-copy-field="coordinates" disabled/);
 a.match(ctx.lalaTools('a',atShop,''),/data-copy-field="coordinates">/);
 const button={},option={},picker={querySelector:()=>option},input={closest:()=>({querySelector:q=>q==='[data-manual-field]'?picker:button}),setAttribute(){}};
 for(const [value,disabled] of [['',true],['101.2, 3',true],['3, 101.2',false],['',true]]){
  ctx.updatePinButton({...input,value});a.equal(button.disabled,disabled);a.equal(option.disabled,disabled);
 }
});
test('Clear only the previous pin on changing recipient, including deselection',async()=>{
 const {ctx,writes}=load();ctx.navigator.clipboard.readText=async()=>writes.at(-1);
 const pin=ctx.lalaCoordinates(atShop,'3, 101.2');
 await ctx.copy(pin,'a');await ctx.clearShippingCopy('a');a.deepEqual(writes,[pin]);
 ctx.notify('Copied old pin',false,{});await ctx.clearShippingCopy('b');a.deepEqual(writes,[pin,'']);a.equal(ctx.document.getElementById('azShippingFeedback1799').textContent,'');
 await ctx.copy(pin,'b');await ctx.clearShippingCopy();a.equal(writes.at(-1),'');
});
test('Preserve unrelated clipboard data and never request a read for an untracked copy',async()=>{
 const {ctx,writes}=load();let reads=0;
 ctx.navigator.clipboard.readText=async()=>{reads++;return 'unrelated';};
 await ctx.copy('3, 101','a');await ctx.clearShippingCopy('b');
 await ctx.copy('User B');await ctx.clearShippingCopy();
 a.equal(reads,1);a.deepEqual(writes,['3, 101','User B']);
});
test('Pending pin writes are cleared and late reads never erase a newer copy',async()=>{
 const {ctx,writes}=load();let release;
 const cb=ctx.navigator.clipboard,write=cb.writeText;
 cb.readText=async()=>writes.at(-1);
 cb.writeText=t=>t?new Promise(resolve=>{release=()=>{writes.push(t);resolve()}}):write(t);
 const copying=ctx.copy('3, 101','a'),clearing=ctx.clearShippingCopy('b');
 release();await Promise.all([copying,clearing]);a.equal(writes.at(-1),'');
 cb.writeText=write;
 await ctx.copy('3, 101','a');
 cb.readText=()=>new Promise(resolve=>{release=()=>resolve('3, 101')});
 const late=ctx.clearShippingCopy();await ctx.copy('4, 102','b');release();await late;
 a.equal(writes.at(-1),'4, 102');
});
test('Denied clipboard access warns the admin and avoids blind deletion',async()=>{
 const {ctx,writes,feedback}=load();
 ctx.navigator.clipboard.readText=async()=>{throw Error('Denied')};
 await ctx.copy('3, 101','a');await ctx.clearShippingCopy('b');
 a.match(feedback.textContent,/previous recipient details may remain/);a.deepEqual(writes,['3, 101']);
});
function blockedFixture(){
 const state=new Map(),env=load(),{ctx}=env;
 ctx.sessionStorage={setItem:(k,v)=>state.set(k,v),removeItem:k=>state.delete(k)};
 ctx.rows=[{key:'a',reference:'A',recipient:atShop},{key:'b',reference:'B',recipient:r}];
 ctx.AZStore={current:place};
 vm.runInContext("history=rows;selected.set('a',rows[0]);selected.set('b',rows[1])",ctx);
 const click=(key,field)=>ctx.perform('courierCopy',key,{dataset:{copyProfile:'Lalamove',copyField:field}});
 return {...env,state,click};
}
test('Clipboard denial survives record feedback and validation errors, until a successful copy',async()=>{
 const {ctx,state,click}=blockedFixture();
 await click('a','coordinates');await ctx.clearShippingCopy('b');a.equal(state.size,1);
 ctx.notify('');vm.runInContext("mode='history'",ctx);await click('b','coordinates');a.equal(state.size,1);
 await click('b','phone');a.equal(state.size,0);
});
test('Blocked Lalamove write exposes only the manual field options and no missing pin',async()=>{
 const {ctx,state,click}=blockedFixture();
 ctx.navigator.clipboard.writeText=async()=>{throw Error('denied')};
 await click('b','name');a.equal(state.size,1);
 const panel=ctx.courierButtons('b','Lalamove');
 a.match(panel,/data-manual-field/);a.match(panel,/value="coordinates" disabled/);
 a.match(panel,/readonly data-manual-text/);a.ok(!panel.includes(r.name));
});
function fakeManual(env,field='name'){
 const {ctx}=env;
 const preview={value:ctx.courierText(r,field)},result={},area={};
 const panel={dataset:{key:'b'},closest:()=>({querySelector:()=>null}),querySelector:s=>s==='[data-manual-text]'?preview:s==='[data-manual-result]'?result:area};
 ctx.panel=panel;ctx.field=field;ctx.clipboardWarning(true);vm.runInContext('manualCopy={panel,field}',ctx);
 const target={hasAttribute:()=>true,closest:()=>panel};
 return {preview,result,paste:(v,focused=true)=>{
  ctx.document.activeElement=focused?target:null;
  ctx.verifyManual({target,preventDefault(){},clipboardData:{getData:()=>v}});
 }};
}
test('Manual paste rejects stale or unfocused input and verifies exact matches only',()=>{
 const env=blockedFixture(),{preview,result,paste}=fakeManual(env);
 paste('3.2554988, 101.6941377');a.match(result.textContent,/Does not match/);a.equal(env.state.size,1);
 paste(r.name,false);a.equal(env.state.size,1);paste(r.name);a.equal(env.state.size,0);a.equal(preview.value,'');
});
test('Manual confirmation rechecks live recipient data and forgets selection on reset',()=>{
 const env=blockedFixture(),{preview,paste}=fakeManual(env);
 env.ctx.rows[1].recipient={...r,name:'Another recipient'};paste(r.name);a.equal(env.state.size,1);
 env.ctx.resetManual();a.equal(preview.value,'');a.equal(env.state.size,1);
});
test('Successful manual pin verification tracks the pin for the next switch',async()=>{
 const env=blockedFixture();env.ctx.rows[1].recipient=atShop;
 const pin=env.ctx.lalaStorePin(atShop),{preview,paste}=fakeManual(env,'phone');
 preview.value=pin;vm.runInContext("manualCopy.field='coordinates'",env.ctx);
 paste(pin);a.equal(env.state.size,0);
 env.ctx.navigator.clipboard.readText=async()=>pin;
 await env.ctx.clearShippingCopy('a');a.deepEqual(env.writes,['']);
});
test('DHL shortcut exposes separate recipient fields and no pin action',()=>{
 const {ctx}=load();
 const key='x"><img>';
 const quick=ctx.quickActions(key,'DHL eCommerce'),panel=ctx.courierButtons(key,'DHL eCommerce');
 a.match(quick,/Copy DHL eCommerce/);a.ok(!quick.includes('<img>'));
 for(const field of ['name','phone','dhlSubscriber','email','dhlStreet','postcode','city','state','country','company','full','block']){
  a.ok(panel.includes('data-copy-field="'+field+'"'));a.ok(panel.includes('<option value="'+field+'"'));
 }
 a.doesNotMatch(panel,/coordinates|data-lala-pin|<img>/);
});
test('DHL keeps local digits and offers a subscriber number when +60 is provided',()=>{
 const {ctx}=load();
 a.equal(ctx.courierText(r,'phone'),'01123456789');
 a.equal(ctx.courierText(r,'dhlSubscriber'),'1123456789');
 for(const patch of [{phone:'+6581111111'},{country:'SG'},{phone:''}])a.throws(()=>ctx.courierText({...r,...patch},'dhlSubscriber'));
});
test('DHL extracts the street without truncating or including the postcode twice',()=>{
 const {ctx}=load();
 a.equal(ctx.courierText(r,'dhlStreet'),'7, Jalan Test');
 const street='Unit 13-2, Block 16, Jalan Batu Caves 1/2, Pangsapuri Contoh, Taman Indah';
 a.equal(ctx.courierText({...r,address:street+', 68100 BATU CAVES, SELANGOR, MY'},'dhlStreet'),street);
 a.throws(()=>ctx.courierText({...r,postcode:'18300'},'dhlStreet'));
 a.throws(()=>ctx.courierText({...r,country:'SG'},'dhlStreet'));
});
test('DHL does not reuse an email when switching views or change parcel data',async()=>{
 const {ctx,writes,feedback}=load();
 ctx.data=[{key:'p',reference:'P',recipient:r,parcels:[{courier:'GDEX'}]},{key:'h',reference:'H',recipient:{...r,email:'',name:'Other'},parcels:[]}];
 const saved=JSON.stringify(ctx.data);
 vm.runInContext("selected.set('p',data[0]);history=[data[1]];mode='prepare'",ctx);
 const copy=(k,f)=>ctx.perform('courierCopy',k,{dataset:{copyProfile:'DHL eCommerce',copyField:f}});
 await copy('p','email');vm.runInContext("mode='history'",ctx);await copy('h','email');
 a.match(feedback.textContent,/Do not paste/);await copy('h','block');
 a.equal(writes.length,2);a.equal(writes[0],r.email);a.doesNotMatch(writes[1],/@/);a.match(writes[1],/^Other\n/);
 a.equal(JSON.stringify(ctx.data),saved);
});
test('DHL blocked copy warns until verified or a fresh copy succeeds',async()=>{
 const {ctx,state}=blockedFixture(),old=ctx.navigator.clipboard.writeText;
 const copy=()=>ctx.perform('courierCopy','b',{dataset:{copyProfile:'DHL eCommerce',copyField:'dhlStreet'}});
 ctx.navigator.clipboard.writeText=async()=>{throw Error('denied')};await copy();a.equal(state.size,1);
 ctx.navigator.clipboard.writeText=old;await copy();a.equal(state.size,0);
});
test('One courier copy action for each of the nine options',()=>{
 const {ctx}=load();
 for(const profile of ['J&T Express','Pos Laju','Ninja Van','GDEX','EasyParcel','DHL eCommerce','GrabExpress','Lalamove','Other']){
  const quick=ctx.quickActions('qa',profile);
  a.equal(quick.match(/>Copy /g)?.length,1,profile);
  const html=ctx.courierPanel({key:'qa',parcels:[{courier:profile}]});
  a.ok(html.includes(quick));
  for(const tag of html.matchAll(/data-copy-profile="([^"]+)"/g))a.equal(tag[1],profile.replace('&','&amp;'));
 }
});
test('Unknown, blank or mixed courier never inherits the first profile',()=>{
 const {ctx}=load();
 for(const list of [[],[''],['GDEX',''],['GDEX','Pos Laju'],['unknown']]){
  const row={key:'qa',parcels:list.map(courier=>({courier}))};
  a.equal(ctx.preferredCourier(row),'');
  a.doesNotMatch(ctx.courierPanel(row),/data-copy-profile|data-copy-field|<option[^>]+ selected/);
 }
});
test('Multiple parcels with one courier select it without mutating saved data',()=>{
 const {ctx}=load();
 const row={key:'qa',parcels:[1,2].map(number=>({number,courier:'Pos Laju',trackingNumber:'QA'+number}))};
 const before=JSON.stringify(row);
 a.match(ctx.courierPanel(row),/value="Pos Laju" selected/);
 ctx.quickActions(row.key,'Lalamove');
 a.equal(JSON.stringify(row),before);
});
test('Expanded smart address tools do not duplicate the primary action',()=>{
 const {ctx}=load();
 for(const profile of ['Ninja Van','EasyParcel']){
  const html=ctx.courierPanel({key:'qa',parcels:[{courier:profile}]});
  a.equal(html.match(/data-copy-field="(?:easy|ninja)"/g).length,1);
  a.match(html,/data-copy-tools hidden/);
 }
});
test('Empty, whitespace and invalid fields are unavailable, but an optional email does not block smart paste',()=>{
 const {ctx}=load();
 for(const field of ['company','email','name','phone','address','city','state','country'])a.ok(ctx.copyUnavailable({...r,[field]:'  '},field));
 a.ok(ctx.copyUnavailable({...r,email:'bad'},'email'));
 for(const field of ['easy','ninja','posSmartFill','smartInput'])a.equal(ctx.copyUnavailable({...r,email:''},field),'');
 a.equal(ctx.copyUnavailable(r,'email'),'');
});
test('Availability follows the generated second address and checked pin',()=>{
 const {ctx}=load();
 a.ok(ctx.copyUnavailable(r,'gdex2'));
 a.equal(ctx.copyUnavailable({...r,address:'Jalan Satu Taman Pusat Bandar Kedai Dua Tingkat Blok Indah Jalan Tiga Nombor Sembilan'},'gdex2'),'');
 a.ok(ctx.copyUnavailable(r,'coordinates',''));
 a.equal(ctx.copyUnavailable(r,'coordinates','3.21,101.32'),'');
});
test('Recipient copies are cleared only on a different recipient or tab, for both views',async()=>{
 const {ctx,writes}=blockedFixture();ctx.navigator.clipboard.readText=async()=>writes.at(-1);
 for(const row of ctx.rows)row.parcels=[{number:1}];for(const mode of ['prepare','history']){
  vm.runInContext("mode='"+mode+"'",ctx);
  for(const action of ['copyRecipient','copyAll','smartInput','posSmartFill','courierCopy']){
   await ctx.perform(action,'b',{dataset:{copyProfile:'DHL eCommerce',copyField:'email'}});
   const value=writes.at(-1);a.ok(value,mode+action+ctx.document.getElementById(0).textContent);
   await ctx.clearShippingCopy('b');a.equal(writes.at(-1),value);
   await ctx.clearShippingCopy('a');a.equal(writes.at(-1),'');
  }
 }
});
test('An external copy is preserved and clipboard CRLF from Windows is normalized',async()=>{
 const {ctx,writes,click}=blockedFixture();
 ctx.navigator.clipboard.readText=async()=>'unrelated';
 await click('b','name');await ctx.clearShippingCopy('a');a.deepEqual(writes,[r.name]);
 await ctx.perform('copyRecipient','b');ctx.navigator.clipboard.readText=async()=>writes.at(-1).replace(/\n/g,'\r\n');
 await ctx.clearShippingCopy();a.equal(writes.at(-1),'');
});
test('Slow cleanup after an email copy cannot erase a newer customer phone',async()=>{
 const {ctx,writes,click}=blockedFixture();let finish;
 await click('b','email');ctx.navigator.clipboard.readText=()=>new Promise(res=>{finish=res});
 const stale=ctx.clearShippingCopy('a');await click('a','phone');finish(r.email);await stale;
 a.equal(writes.at(-1),ctx.courierText(atShop,'phone'));
});
function manualEmailFixture(){
 const env=blockedFixture(),{ctx}=env;
 const picker={value:'',get selectedOptions(){return [{disabled:!this.value||this.value==='company'}]}};
 const text={value:'',select(){},focus(){}},control={},preview={hidden:true},misc={};
 const panel={dataset:{key:'b'},isConnected:true,closest:()=>({querySelector:()=>({textContent:'B'})}),scrollIntoView(){},
  querySelector:q=>({'[data-manual-field]':picker,'[data-manual-text]':text,'[data-manual-preview]':preview,'[data-sl-action="manualSelect"]':control}[q]||misc)};
 const click=field=>ctx.perform('courierCopy','b',{dataset:{copyProfile:'DHL eCommerce',copyField:field},closest:()=>({querySelector:()=>panel})});
 ctx.navigator.clipboard.writeText=async()=>{throw Error('Denied')};
 return {...env,panel,picker,text,control,preview,click};
}
test('DHL manual fallback requires explicit recipient details, never a default block',()=>{
 const {ctx,panel,control,text}=manualEmailFixture();
 a.match(ctx.courierButtons('b','DHL eCommerce'),/option value="" selected disabled/);
 a.throws(()=>ctx.selectManual(panel),/available field/);a.equal(control.disabled,true);a.equal(text.value,'');
 ctx.selectManual(panel,'block');a.ok(text.value.includes(r.name));
});
test('Copy Email selects only the email immediately and after denial in both views',async()=>{
 const {ctx,picker,text,click}=manualEmailFixture();
 for(const m of ['prepare','history']){
  vm.runInContext("mode='"+m+"'",ctx);
  const work=click('email');a.equal(picker.value,'email');await work;a.equal(text.value,r.email);
 }
});
test('Slow denial of recipient block cannot overwrite a newer email request',async()=>{
 const {ctx,picker,text,click}=manualEmailFixture();let fail;
 ctx.navigator.clipboard.writeText=()=>new Promise((_,reject)=>{fail=reject});
 const first=click('block'),last=click('email');a.equal(picker.value,'email');
 fail(Error('denied'));await first;a.equal(text.value,'');fail(Error('denied'));await last;a.equal(text.value,r.email);
});
test('Detached DHL panel and disabled field cannot reveal recipient details',async()=>{
 const {ctx,panel,text,click,preview}=manualEmailFixture();
 const pending=click('email');panel.isConnected=false;await pending;
 a.equal(preview.hidden,true);a.equal(text.value,'');
 a.throws(()=>ctx.selectManual(panel,'company'),/available field/);a.equal(text.value,'');
});
