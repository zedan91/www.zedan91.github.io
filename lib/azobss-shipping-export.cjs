'use strict';
const ExcelJS=require('exceljs');
const {Readable}=require('node:stream');
const yauzl=require('yauzl');
const official=require('./azobss-shipping-official.cjs');
const {trackingUrl}=require('./azobss-shipping-tracking.cjs');
const fail=message=>{throw Object.assign(new Error(message),{status:400});};
const states=['Kuala Lumpur','Putrajaya','Labuan','Negeri Sembilan','Pulau Pinang','Penang','Johor','Kedah','Kelantan','Melaka','Pahang','Perak','Perlis','Sabah','Sarawak','Selangor','Terengganu'];
function addressParts(address,existing={}){
 const text=String(address||'').trim(),match=text.match(/\b(\d{5})\s+([^,\n]+)(?:[,\n]|$)/),post=text.match(/\b\d{5}\b/);
 const state=states.find(name=>new RegExp('(?:^|[,\\s])'+name+'(?:[,\\s]|$)','i').test(text))||'';
 let city=match?.[2]?.trim()||'';
 if(state){
  const withoutCountry=city.replace(/\s+Malaysia$/i,'').trim();
  const federalTerritory=['Kuala Lumpur','Putrajaya','Labuan'].includes(state);
  city=federalTerritory&&withoutCountry.toLowerCase()===state.toLowerCase()?withoutCountry:city.replace(new RegExp('\\s*'+state+'\\s*(?:Malaysia)?$','i'),'').trim();
 }
 return {postcode:String(existing.postcode||match?.[1]||post?.[0]||''),city:String(existing.city||city),state:String(existing.state||state),country:String(existing.country||(/\bMalaysia\b/i.test(text)||state?'Malaysia':''))};
}
const fields={reference:'Order Reference',parcelReference:'Parcel Reference',parcelNumber:'Parcel Number',parcelCount:'Parcel Count',senderName:'Sender Name',senderPhone:'Sender Phone Number',senderAddress:'Sender Address',senderPostcode:'Sender Postcode',senderCity:'Sender City',senderState:'Sender State',senderCountry:'Sender Country',receiverName:'Receiver Name',receiverPhone:'Receiver Phone Number',receiverAddress:'Receiver Address',receiverPostcode:'Receiver Postcode',receiverCity:'Receiver City',receiverState:'Receiver State',receiverCountry:'Receiver Country',receiverEmail:'Receiver Email',receiverCompany:'Receiver Company',contents:'Item Name',quantity:'Quantity',value:'Item Value (RM)',weight:'Weight (kg)',length:'Length (cm)',width:'Width (cm)',height:'Height (cm)',courier:'Courier',tracking:'Tracking Number',fragile:'Fragile',payment:'Payment Type',currency:'Currency',hsCode:'HS Code',originCountry:'Country of Origin'};
const normalized=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'');
Object.assign(fields,{senderAddress1:'Sender Address 1',senderAddress2:'Sender Address 2',receiverAddress1:'Receiver Address 1',receiverAddress2:'Receiver Address 2',trackingUrl:'Tracking URL',receiverAddressType:'Receiver Address Type',consignmentType:'Consignment Type',courierPaymentType:'Courier Payment Type'});
const aliases={reference:['reference','orderid','orderno','reference number','merchant reference','customer reference'],parcelReference:['parcel id','shipment reference'],senderName:['pickup name','from name','sender contact name'],senderPhone:['sender contact','sender phone','sender mobile','pickup phone','from phone','sender contact number'],senderAddress:['sender address 1','sender address line 1','pickup address','from address'],senderPostcode:['pickup postcode','sender postal code','sender zip'],senderCity:['pickup city'],senderState:['pickup state'],senderCountry:['pickup country'],receiverName:['recipient name','recipient','receiver','consignee name','delivery name','to name'],receiverPhone:['recipient phone','phone number','receiver phone','receiver contact','receiver mobile','recipient contact number','delivery phone','consignee phone','receiver contact number'],receiverAddress:['address','address 1','recipient address','receiver address 1','recipient address 1','receiver address line 1','delivery address','consignee address','to address'],receiverPostcode:['postcode','postal code','recipient postcode','receiver postal code','zip code','delivery postcode'],receiverCity:['city','recipient city','delivery city'],receiverState:['state','recipient state','delivery state'],receiverCountry:['country','recipient country','delivery country'],receiverEmail:['email','recipient email','receiver email address'],receiverCompany:['recipient company','company'],contents:['item','parcel content','content description','description','item description','parcel description','goods description','product name'],quantity:['item quantity','qty','pieces'],value:['item value','declared value','value of goods (RM)','parcel value','insured value'],weight:['weight','parcel weight','actual weight','estimated weight (kg)'],length:['length','parcel length'],width:['width','parcel width'],height:['height','parcel height'],courier:['courier service','courier company','carrier'],tracking:['tracking no','awb number','waybill','waybill number','tracking id','ninja pack id'],fragile:['special handling'],payment:['payment method'],originCountry:['country of manufacture','item origin country'],hsCode:['harmonized code','item hs code']};
Object.assign(aliases,{receiverAddressType:['address type','recipient address type','delivery address type'],consignmentType:['parcel type','package type','shipment type'],courierPaymentType:['courier charge payer','shipping payment type','postage payment type']});
function guessField(header){const key=normalized(header);return Object.keys(fields).find(field=>normalized(fields[field])===key)||Object.keys(fields).find(field=>(aliases[field]||[]).some(v=>normalized(v)===key))||'';}
function splitAddress(address){
 const value=String(address||'').trim();
 if(value.length<=70)return [value,''];
 let at=value.lastIndexOf(',',69);if(at<12)at=value.lastIndexOf(' ',69);if(at<12)return [value,''];
 return [value.slice(0,at).trim(),value.slice(at+(value[at]===','?1:0)).trim()];
}
function domesticPhone(phone,country){
 const digits=String(phone||'').replace(/\D/g,'');
 return country==='Malaysia'&&digits.startsWith('60')?'0'+digits.slice(2):digits;
}
function rowsFor(records,{strict=false}={}){
 const rows=[],seen=new Set();
 for(const r of records){
  const receiver={...r.recipient,...addressParts(r.recipient.address,r.recipient)},sender={...r.sender,...addressParts(r.sender.address,r.sender)};
  for(const p of r.parcels){
   const row={reference:r.reference,parcelReference:r.reference+'-'+p.number,parcelNumber:p.number,parcelCount:r.originalParcelCount??r.parcels.length,senderName:sender.name,senderPhone:sender.phone,senderAddress:sender.address,senderPostcode:sender.postcode,senderCity:sender.city,senderState:sender.state,senderCountry:sender.country,receiverName:receiver.name,receiverPhone:receiver.phone,receiverAddress:receiver.address,receiverPostcode:receiver.postcode,receiverCity:receiver.city,receiverState:receiver.state,receiverCountry:receiver.country,receiverEmail:receiver.email||'',receiverCompany:receiver.company||'',contents:p.contents||'',quantity:p.quantity||'',value:p.value??'',weight:p.weight??'',length:p.length??'',width:p.width??'',height:p.height??'',courier:p.courier,tracking:p.trackingNumber,trackingUrl:p.trackingNumber?trackingUrl(p):'',fragile:p.fragile?'Yes':'No',payment:p.courierPaymentType==='Paid By Receiver'?'Paid By Receiver':'Prepaid',currency:'MYR',hsCode:p.hsCode||'',originCountry:p.originCountry||'',dangerousGoods:p.dangerousGoods||'',receiverAddressType:receiver.addressType||'Home',consignmentType:p.consignmentType||'Parcel',courierPaymentType:p.courierPaymentType||'Paid By Me'};
   [row.senderAddress1,row.senderAddress2]=splitAddress(sender.address);
   [row.receiverAddress1,row.receiverAddress2]=splitAddress(receiver.address);
   if(row.tracking){const key=row.tracking.toLowerCase();if(seen.has(key))fail('Duplicate tracking number in selected shipments. Check '+row.parcelReference+'.');seen.add(key);}
   if(strict){const missing=['receiverName','receiverPhone','receiverAddress','receiverPostcode','receiverCity','receiverState','receiverCountry','contents','quantity','value','weight'].filter(k=>row[k]===''||row[k]==null);if(missing.length)fail(row.parcelReference+': complete '+missing.map(k=>fields[k]).join(', ')+'.');if(row.receiverCountry==='Malaysia'&&!/^\d{5}$/.test(row.receiverPostcode))fail(row.parcelReference+': confirm the Malaysian postcode.');}
   rows.push(row);
  }
 }
 return rows;
}
function csvCell(value){let s=String(value??'');if(/^[\s]*[=+@-]/.test(s)&&!/^\+\d[\d ()-]*$/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
const csvBytes=rows=>Buffer.from('\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n','utf8');
async function guardZip(bytes){return new Promise((resolve,reject)=>{yauzl.fromBuffer(bytes,{lazyEntries:true},(error,zip)=>{if(error)return reject(error);let total=0,count=0;zip.on('error',reject);zip.on('entry',entry=>{total+=entry.uncompressedSize;count++;if(total>16*1024*1024||count>250||/vbaProject|externalLinks/i.test(entry.fileName)){zip.close();reject(new Error('Unsupported or oversized workbook.'));return;}zip.readEntry();});zip.on('end',resolve);zip.readEntry();});});}
async function readTemplate(template){
 if(!template||!['xlsx','csv'].includes(template.format)||typeof template.data!=='string'||template.data.length>1400000)fail('Upload a blank XLSX or CSV courier template (maximum 1 MB).');
 const bytes=Buffer.from(template.data,'base64');if(!bytes.length||bytes.length>1048576)fail('Invalid template file.');
 const workbook=new ExcelJS.Workbook();try{if(template.format==='xlsx'){await guardZip(bytes);await workbook.xlsx.load(bytes);}else await workbook.csv.read(Readable.from([bytes.toString('utf8').replace(/^\uFEFF/,'')]),{map:value=>String(value)});}catch(error){fail('Unable to read template. Use a blank XLSX or CSV file.');}
 if(!workbook.worksheets.length||workbook.worksheets.length>12)fail('Invalid template sheets.');
 const headerRow=Number(template.headerRow||1),sheet=workbook.worksheets[Number(template.sheet||0)];
 if(!sheet||!Number.isInteger(headerRow)||headerRow<1||headerRow>20||sheet.actualColumnCount>100||sheet.actualRowCount>2000)fail('Choose the correct worksheet and header row (1–20).');
 const header=Array.from({length:sheet.columnCount},(_,i)=>sheet.getRow(headerRow).getCell(i+1).text.trim());
 
 return {workbook,sheet,header,headerRow};
}
async function inspectTemplate(template){const {workbook,header}=await readTemplate(template);return {sheets:workbook.worksheets.map(s=>s.name),columns:header.map((label,index)=>({index,label,field:guessField(label)})),fields};}
function filterParcels(records,filter='all'){
 if(!filter||filter==='all')return records;
 if(filter!=='untracked'&&!/^untracked:.{1,80}$/u.test(filter))fail('Choose a valid parcel filter.');
 const courier=filter==='untracked'?'':filter.slice(10);
 const filtered=records.map(record=>({...record,originalParcelCount:record.parcels.length,parcels:record.parcels.filter(parcel=>!parcel.trackingNumber&&(!courier||parcel.courier===courier))})).filter(record=>record.parcels.length);
 if(!filtered.length)fail('No untracked parcels match this filter.');
 return filtered;
}
const counterColumns=['parcelReference','senderName','senderPhone','senderAddress','senderPostcode','senderCity','senderState','receiverName','receiverPhone','receiverAddress','receiverPostcode','receiverCity','receiverState','receiverAddressType','consignmentType','contents','quantity','value','weight','length','width','height','courierPaymentType','fragile','dangerousGoods'];
function counterPhone(value){
 const text=String(value??'').trim();
 if(!/^\+?[\d\s().-]+$/.test(text))return '';
 let digits=text.replace(/\D/g,'');
 if(digits.startsWith('0060'))digits='0'+digits.slice(4);
 else if(digits.startsWith('60'))digits='0'+digits.slice(2);
 return /^0[1-9]\d{7,9}$/.test(digits)?digits:'';
}
function manifestPhone(value,country){
 const raw=String(value??'').trim();
 const local=normalized(country)==='malaysia'?counterPhone(raw):'';
 if(local){
  const number=local.slice(1),prefix=/^(?:01|08[2-9])/.test(local)?2:1;
  return '+60 '+[number.slice(0,prefix),number.slice(prefix,-4),number.slice(-4)].filter(Boolean).join(' ');
 }
 const digits=raw.replace(/[ ().-]/g,'').replace(/^00/,'+');
 return /^\+?\d{8,15}$/.test(digits)?digits.slice(0,-4)+' '+digits.slice(-4):raw;
}
function counterRows(rows){
 const references=new Set(),required=['senderName','senderAddress','senderPostcode','senderCity','senderState','receiverName','receiverAddress','receiverPostcode','receiverCity','receiverState','contents','quantity','value'];
 return rows.map(row=>{
  const ref=row.parcelReference;
  if(!ref||references.has(ref))fail('Confirm unique parcel references before preparing the counter CSV.');
  references.add(ref);
  if(row.tracking)fail(ref+': tracking already exists. Use the full manifest for shipped parcels.');
  if(normalized(row.receiverCountry)!=='malaysia'||normalized(row.senderCountry)!=='malaysia')fail(ref+': the compact counter CSV is for domestic Malaysia shipments. Use the full or official template for international shipments.');
  const missing=required.filter(key=>row[key]==null||String(row[key]).trim()==='');
  if(missing.length)fail(ref+': complete '+missing.map(key=>fields[key]).join(', ')+'.');
  if(!/^\d{5}$/.test(row.senderPostcode)||!/^\d{5}$/.test(row.receiverPostcode))fail(ref+': confirm the five-digit Malaysian postcodes.');
  if(!Number.isSafeInteger(Number(row.quantity))||Number(row.quantity)<1||!Number.isFinite(Number(row.value))||Number(row.value)<0)fail(ref+': confirm quantity and declared item value.');
  const senderPhone=counterPhone(row.senderPhone),receiverPhone=counterPhone(row.receiverPhone);
  if(!senderPhone||!receiverPhone)fail(ref+': confirm the Malaysian sender and receiver phone numbers.');
  const senderAddress=official.streetAddress({receiverAddress:row.senderAddress,receiverPostcode:row.senderPostcode,receiverCity:row.senderCity,receiverState:row.senderState,receiverCountry:row.senderCountry});
  const receiverAddress=official.streetAddress(row);
  return {...row,senderPhone,receiverPhone,senderAddress:senderAddress||row.senderAddress,receiverAddress:receiverAddress||row.receiverAddress,dangerousGoods:row.dangerousGoods==='yes'?'Yes':row.dangerousGoods==='no'?'No':''};
 });
}
async function shipmentTable(rows,keys,format){
 const labels=keys.map(key=>key==='dangerousGoods'?'Dangerous Goods':fields[key]);
 const matrix=[labels,...rows.map(row=>keys.map(key=>row[key]??''))];
 if(format==='csv')return {bytes:csvBytes(matrix),format};
 const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Shipments');
 sheet.addRows(matrix);
 sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
 sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF17344A'}};
 sheet.views=[{state:'frozen',ySplit:1}];
 sheet.autoFilter={from:'A1',to:{row:1,column:keys.length}};
 keys.forEach((key,index)=>{
  const column=sheet.getColumn(index+1);
  column.width=/Address|contents/.test(key)?42:Math.min(34,Math.max(13,labels[index].length+2));
  if(/Phone|Postcode|^tracking$/.test(key)){
   column.numFmt='@';
   if(/Phone/.test(key)){
    const longest=rows.reduce((length,row)=>Math.max(length,String(row[key]??'').length),0);
    column.width=Math.min(40,Math.max(column.width,longest+2));
   }
  }
 });
 return {bytes:Buffer.from(await workbook.xlsx.writeBuffer()),format};
}
async function exportFile(records,body){
 const profile=body.profile||'manifest',format=body.format||'xlsx';
 if(!['manifest','counter-csv','easyparcel','template',...Object.keys(official.profiles)].includes(profile)||!['csv','xlsx'].includes(format))fail('Choose an export format.');
 const carrierFilter=String(body.parcelFilter||'');
 const requiredCourier={poslaju:'Pos Laju',gdex:'GDEX',ninjavan:'Ninja Van',lalamove:'Lalamove',grabexpress:'GrabExpress'}[profile];
 if(requiredCourier&&carrierFilter.startsWith('untracked:')&&carrierFilter.slice(10)!==requiredCourier)fail('Choose '+requiredCourier+' as the courier for this official format.');
 const rows=rowsFor(filterParcels(records,body.parcelFilter),{strict:!['manifest','counter-csv'].includes(profile)});
 if(profile==='counter-csv')return shipmentTable(counterRows(rows),counterColumns,format);
 if(Object.hasOwn(official.profiles,profile))return official.exportOfficial(rows,profile,format,csvBytes);
 if(profile==='template'){
  const {workbook,sheet,header,headerRow}=await readTemplate(body.template);const mapping=body.mapping; if(!header.some(Boolean))fail('Choose a populated template header row.');
  if(!Array.isArray(mapping)||mapping.length!==header.length||mapping.some(v=>v&&!Object.hasOwn(fields,v)))fail('Review column mapping before export.');
  if(rows.some(row=>row.courierPaymentType==='Paid By Receiver')&&!mapping.includes('courierPaymentType')&&!mapping.includes('payment'))fail('Map Courier Payment Type for receiver-paid shipments.');
  for(const required of ['receiverName','receiverPhone'])if(!mapping.includes(required))fail('Map '+fields[required]+' before export.');
  if(!mapping.includes('receiverAddress')&&!mapping.includes('receiverAddress1'))fail('Map the receiver address before export.');
  for(let i=headerRow+1;i<=sheet.rowCount;i++)for(let col=1;col<=header.length;col++)sheet.getRow(i).getCell(col).value=null;
  for(const [index,row] of rows.entries())for(const [col,key] of mapping.entries())if(key)sheet.getRow(headerRow+index+1).getCell(col+1).value=row[key]??'';
  const output=body.template.format;
  if(output==='csv'){const matrix=Array.from({length:headerRow+rows.length},(_,i)=>Array.from({length:header.length},(_,j)=>sheet.getRow(i+1).getCell(j+1).text));return {bytes:csvBytes(matrix),format:output};}
  return {bytes:Buffer.from(await workbook.xlsx.writeBuffer()),format:output};
 }
 const keys=profile==='easyparcel'?['reference','parcelReference','senderName','senderPhone','senderAddress1','senderAddress2','senderPostcode','senderCity','senderState','senderCountry','receiverName','receiverPhone','receiverAddress1','receiverAddress2','receiverPostcode','receiverCity','receiverState','receiverCountry','receiverEmail','receiverCompany','contents','quantity','value','weight','length','width','height','courier','currency','hsCode','originCountry']:Object.keys(fields);
 if(profile==='easyparcel')for(const row of rows){row.senderPhone=domesticPhone(row.senderPhone,row.senderCountry);row.receiverPhone=domesticPhone(row.receiverPhone,row.receiverCountry);}
 if(profile==='manifest'&&format==='csv')for(const row of rows){
  row.senderPhone=manifestPhone(row.senderPhone,row.senderCountry);
  row.receiverPhone=manifestPhone(row.receiverPhone,row.receiverCountry);
 }
 return shipmentTable(rows,keys,format);
}
module.exports={fields,addressParts,rowsFor,inspectTemplate,exportFile,guessField,filterParcels};
