const test=require('node:test'),a=require('node:assert/strict');
const api=import('../assets/js/azobss-admin-directory-v1908.mjs');
const groups=['Personal','PERSONAL - Family','AZOBSS - Customer','AZOBSS - Courier','AZOBSS - Dealer IT'].map((name,i)=>({name,resourceName:'g/'+i}));
function person(name,nums,...ids){
 return {names:[{displayName:name}],phoneNumbers:nums.map(value=>({value})),memberships:ids.map(i=>({contactGroupMembership:{contactGroupResourceName:'g/'+i}}))};
}
const people=[person('A',['+60 12-000 0888'],0),person('B',['0190000111','01100002222'],1),person('Counter',['60120000888'],3),
 person('Company',['0120000555'],2),person('Person',['0120000666'],0,4)];
test('phone matching uses complete normalized numbers, not partial matches',async()=>{
 const {phoneKey}=await api;
 for(const s of ['0120000888','+6012-000 0888','0060120000888','60120000888','120000888','+60(0)120000888','+0120000888','https://wa.me/60120000888?text=3','https://api.whatsapp.com/send?phone=60120000888'])a.equal(phoneKey(s),'0120000888',s);
 for(const s of ['+65120000888','0120000889','0888',''])a.notEqual(phoneKey(s),'0120000888');
});
test('Personal and its subgroups override duplicate Google contacts and secondary phones',async()=>{
 const {directorySnapshot}=await api;
 const original=JSON.stringify(people);
 const snap=directorySnapshot(people,groups);
 a.deepEqual(snap.rows.map(x=>x.name),['Company']);
 for(const phone of ['01100002222','0190000111','0120000888','0120000666'])a.equal(snap.allowed({phone}),false);
 a.equal(snap.allowed({phone:'0121111222',whatsappNumber:'60120000888'}),false);
 a.equal(snap.allowed({phone:'',name:'0120000888'}),false);
 a.equal(original,JSON.stringify(people));
});
test('filter before name, postcode, email, address and source matching for every role',async()=>{
 const {directorySnapshot,searchDirectory}=await api;
 const {allowed}=directorySnapshot(people,groups);
 for(const role of ['customer','supplier','courier']){
 const rows=['registered','customer','supplier','courier'].map(role=>({role,name:'Alias',email:'private@example.com',phone:'+6012-0000888',address:'Street One',postcode:'50000',source:'vCard'}));
 for(const q of ['','Alias','private@','Street','50000','0120000888','vCard'])a.equal(searchDirectory(rows,q,role,allowed).length,0);
 a.equal(searchDirectory([{role,name:'Business',phone:'0120000889'}],'business',role,allowed).length,1);
 }
});
test('unavailable or empty Personal labels do not authorize an unfiltered directory',async()=>{
 const {directorySnapshot}=await api;
 a.throws(()=>directorySnapshot(people,[]),/personal-label/);
 a.throws(()=>directorySnapshot([],groups),/personal-label/);
 const s=directorySnapshot([person('P',['0120000555'],0)],groups);
 a.ok(!s.allowed({phone:'60120000555'}));a.ok(s.allowed({phone:'0120000888'}));
});
