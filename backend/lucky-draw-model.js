// Shared configuration and calendar rules. No credentials or participant data.
export const DEFAULTS=Object.freeze({
 titleMs:'Rezeki anda, giliran seterusnya.',titleEn:'Your next lucky moment.',
 subtitleMs:'Hadiah istimewa. Komuniti hebat. Sertai cabutan bulanan AZOBSS dan nantikan detik nama anda diumumkan.',
 subtitleEn:'Great prizes. An incredible community. Join the AZOBSS monthly draw and look forward to your winning moment.',
 badgeMs:'CABUTAN EKSKLUSIF AZOBSS',badgeEn:'THE AZOBSS GIVEAWAY',
 announcementMs:'',announcementEn:'',termsMs:"Tiada pembelian atau bayaran diperlukan. Akaun AZOBSS dengan e-mel disahkan (+100), referral akaun baharu yang sah (+200), dan perkongsian website disahkan oleh seorang lagi pelawat (+50) wajib lengkap dalam kempen aktif. Jika minimum belum dicapai pada 10 malam MYT hari terakhir bulan, hadiah dan penyertaan diteruskan ke bulan berikutnya. 350 mata membuka kuiz lima soalan objektif. Semua lima jawapan mesti betul untuk satu penyertaan. Satu akaun, peranti dan IP setiap kempen. Pemenang dipilih secara rawak daripada penyertaan sah. Mata bukan wang dan tidak boleh dibeli. Perkongsian rangkaian boleh menyebabkan sekatan.",
 termsEn:"No purchase or payment required. Verified AZOBSS account (+100), qualifying new-account referral (+200), and website share verified by a separate visitor (+50) must be completed in the active campaign. If the minimum is not met at 10 PM MYT on the last day of the month, the prize and entries carry forward. 350 points unlock a five-question objective quiz. All five answers must be correct for one entry. One account, device and IP per campaign. Winners are selected randomly from eligible entries. Points are not cash and cannot be bought. Shared networks may be blocked.",
 theme:'emerald',accent:'#e8c878',registrationOpen:true,minParticipants:50,shareRequired:true,minShares:1,
 scheduleMode:'monthly',drawDay:0,drawHour:22,drawMinute:0,spinSeconds:6,
 soundEnabled:false,confettiEnabled:true,showParticipants:true,showHistory:true
});
export function validateSettings(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Tetapan tidak sah.');
 const result={...DEFAULTS};
 for(const [key,raw] of Object.entries(value)){
  if(!Object.hasOwn(DEFAULTS,key))throw Error('Tetapan tidak dikenali: '+key);
  if(typeof DEFAULTS[key]==='boolean'){if(typeof raw!=='boolean')throw Error(key+' mesti boolean.');result[key]=raw;}
  else if(typeof DEFAULTS[key]==='number'){
   const bounds={minParticipants:[1,20000],minShares:[1,10],drawDay:[0,28],drawHour:[0,23],drawMinute:[0,59],spinSeconds:[3,20]}[key];
   if(!Number.isInteger(raw)||!bounds||raw<bounds[0]||raw>bounds[1])throw Error('Nilai '+key+' di luar julat.');result[key]=raw;
  }else{
   if(typeof raw!=='string')throw Error(key+' mesti teks.');const text=raw.trim();
   const maximum=key.startsWith('terms')?2000:key.startsWith('subtitle')?420:key.startsWith('announcement')?240:100;
   if(text.length>maximum||(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)))throw Error('Teks '+key+' terlalu panjang/tidak sah.');
   if(key==='theme'&&!['emerald','royal','midnight'].includes(text))throw Error('Tema tidak sah.');
   if(key==='scheduleMode'&&!['monthly','manual'].includes(text))throw Error('Jadual tidak sah.');
   if(key==='accent'&&!/^#[\da-f]{6}$/i.test(text))throw Error('Warna mestilah #RRGGBB.');
   if((key.startsWith('title')||key.startsWith('badge'))&&!text)throw Error('Tajuk/lencana diperlukan.');result[key]=text;
  }
 }
 // Rewards has a mandatory verified share task; admin settings cannot waive it.
 result.shareRequired=true;result.minShares=1;result.scheduleMode="monthly";result.drawDay=0;result.drawHour=22;result.drawMinute=0;
 const oldMs='Satu penyertaan bagi setiap akaun. Pemenang akan dihubungi oleh AZOBSS. Tiada bayaran diperlukan untuk menyertai.';
 const oldEn='One entry per account. Winners will be contacted by AZOBSS. No purchase is required to enter.';
 if(result.termsMs===oldMs||/liyabudun|pembelian/i.test(result.termsMs))result.termsMs=DEFAULTS.termsMs;
 if(result.termsEn===oldEn||/liyabudun|purchase/i.test(result.termsEn))result.termsEn=DEFAULTS.termsEn;
 return result;
}
export function malaysiaMonth(now=Date.now()){
 const date=new Date(Number(now)+8*3600000);return date.getUTCFullYear()+'-'+String(date.getUTCMonth()+1).padStart(2,'0');
}
export function scheduledAt(config,key=malaysiaMonth()){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(key))throw Error('Bulan tidak sah.');
 if(config.scheduleMode!=='monthly')return null;
 const [year,month]=key.split('-').map(Number),day=config.drawDay||new Date(Date.UTC(year,month,0)).getUTCDate();
 return Date.UTC(year,month-1,day,config.drawHour-8,config.drawMinute,0);
}
export function nextScheduledAt(config,now=Date.now()){
 const key=malaysiaMonth(now),current=scheduledAt(config,key);if(current===null||current>=now)return current;
 const date=new Date(Number(now)+8*3600000);date.setUTCMonth(date.getUTCMonth()+1,1);
 return scheduledAt(config,malaysiaMonth(date.getTime()-8*3600000));
}
export function eligibleEntries(entries,key){
 const seen=new Set();return entries.filter(row=>{
  if(!row||row.deleted||row.monthKey!==key||!row.usernameKey)return false;
  const identity=row.uid?'uid:'+row.uid:'username:'+row.usernameKey;if(seen.has(identity))return false;seen.add(identity);return true;
 });
}
export function publicEntry(row){
 if(!row)return null;return {id:row.id,usernameKey:row.usernameKey,name:row.name||row.usernameKey,monthKey:row.monthKey,joinedAt:row.joinedAt,joinedAtMs:row.joinedAtMs,deleted:!!row.deleted};
}
export function publicWinner(row){
 if(!row)return null;return Object.fromEntries(['monthKey','monthName','usernameKey','name','participantTotal','selectedAtMs','selectedAt','scheduledAt','selectedBy','method','drawId'].filter(key=>row[key]!==undefined).map(key=>[key,row[key]]));
}

export function nextMonth(key){
 const [y,m]=key.split('-').map(Number);
 return malaysiaMonth(Date.UTC(y,m,1));
}
export function newCampaign(key,minimum=50){
 return {key,dueMonth:key,minParticipants:minimum,status:'open',postponements:0};
}
export function campaignDeadline(config,campaign){return scheduledAt(config,campaign.dueMonth);}
export function campaignFrom(record,now=Date.now()){
 const c=record?.campaign;
 if(c&&/^\d{4}-(0[1-9]|1[0-2])$/.test(c.key)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(c.dueMonth)&&c.dueMonth>=c.key&&Number.isInteger(c.minParticipants)&&c.minParticipants>=1&&c.minParticipants<=20000&&['open','closed'].includes(c.status))return c;
 return newCampaign(malaysiaMonth(now),record?.campaignPolicy===1?validateSettings(record.config||{}).minParticipants:50);
}

// Distinguish compliance lock from a completed entry period.
export function publicCampaignState({ready,approved,winner,registrationOpen,deadline,now=Date.now()}){
 if(!ready)return 'checking';
 if(winner)return 'completed';
 if(!approved)return 'not-open';
 if(!registrationOpen)return 'paused';
 if(Number.isFinite(deadline)&&now>=deadline)return 'deadline';
 return 'open';
}
