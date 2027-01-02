const test=require('node:test'),a=require('node:assert/strict');
const api=import('../assets/js/azobss-admin-directory-v1908.mjs');
const groups=['Personal','AZOBSS - Customer','AZOBSS - Dealer IT','AZOBSS - Dealer Printer','AZOBSS - Courier','Perlu Semakan','AZOBSS - Supplier'].map((name,i)=>({name,resourceName:'g/'+i}));
const person=(id,...ids)=>({phoneNumbers:[{value:'+601200000'+id}],emailAddresses:[{value:id+'@example.org'},{value:'other'+id+'@example.org'}],memberships:ids.map(i=>({contactGroupMembership:{contactGroupResourceName:'g/'+i}}))});
const data=[person(11,0),person(12,1),person(13,2),person(14,3),person(15,4),person(16,5),person(17,2,1),person(18,6),person(19,1),person(19,3)];
test('registered and sale aliases respect Google roles, email, phone, review and conflicting labels',async()=>{
 const {directorySnapshot,searchDirectory}=await api;
 const {allowed,rows}=directorySnapshot(data,groups);
 a.equal(rows.length,5);
 for(const field of ['phone','whatsappNumber','email']){
  const accounts=[11,12,13,14,15,16,17,18,19,20].map(id=>({name:'Alias '+id,role:'registered',[field]:field==='email'?'OTHER'+id+'@EXAMPLE.ORG':'01200000'+id}));
  const find=(role,r=accounts)=>searchDirectory(r,'Alias',role,allowed).map(x=>x.name);
  a.deepEqual(find('customer'),['Alias 12','Alias 20']);
  a.deepEqual(find('customer',accounts.map(r=>({...r,role:'customer'}))),['Alias 12','Alias 20']);
  a.deepEqual(find('supplier'),['Alias 13','Alias 14','Alias 18']);
  a.deepEqual(find('courier'),[]);
 }
});
test('cross-source conflicts and mismatched G7 names cannot enter another role',async()=>{
 const {directorySnapshot,searchDirectory}=await api;
 const {allowed}=directorySnapshot(data,groups);
 for(const role of ['customer','supplier','courier']){
  for(const row of [{phone:'0120000012',email:'13@example.org'},{phone:'0120000011'},{name:'Person - Friends'},{name:'A - Dealer Printer',email:'12@example.org'}]){
   a.deepEqual(searchDirectory([{name:'A',role,...row}],'',role,allowed),[]);
  }
 }
});

test('session vCards also isolate site aliases and suppress contradictory identifiers',async()=>{
 const {directorySnapshot}=await api;
 const {withCards}=directorySnapshot(data,groups);
 const rule=withCards([{role:'supplier',phone:'0120000020'},{role:'customer',phone:'0120000013'}]);
 a.ok(!rule({role:'registered',phone:'+60120000020'},'customer'));
 a.ok(rule({role:'registered',phone:'0120000020'},'supplier'));
 for(const role of ['supplier','customer'])a.ok(!rule({role,phone:'0120000013'},role));
});
