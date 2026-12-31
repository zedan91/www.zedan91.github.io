'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const ExcelJS=require('exceljs');

const templateDir=path.join(__dirname,'data','shipping-templates');
const profiles={
 poslaju:{name:'Pos Laju',file:'SendParcel_PRO_Domestic_NON_COD.xlsx',sheet:'Domestic',formats:['xlsx']},
 'easyparcel-official':{name:'EasyParcel',file:'EasyParcel_Bulk_Single_Pick_Up_Template_NextGen_v2.2.xlsx',sheet:'order',formats:['xlsx']},
 ninjavan:{name:'Ninja Van',file:'NinjaVan_MY_Parcel_Excel_Sample.xlsx',sheet:'Sheet 1',formats:['xlsx','csv']},
 gdex:{name:'GDEX',file:'GDEX_BulkUploadTemplate.xlsx',sheet:'Template',formats:['xlsx']},
 lalamove:{name:'Lalamove',file:'Lalamove_MY_Import_Addresses.csv',formats:['csv']},
 grabexpress:{name:'GrabExpress',file:'GrabExpress_MY_Klang_Valley.xlsx',sheet:'Template',formats:['xlsx']}
};
const fail=message=>{throw Object.assign(new Error(message),{status:400});};
const text=value=>String(value??'').trim();
const normalized=value=>text(value).toLowerCase().replace(/[^a-z0-9]/g,'');
const eastMalaysia=new Set(['sabah','sarawak','labuan']);
function localPhone(row,profile){
 let digits=text(row.receiverPhone).replace(/\D/g,'');
 if(digits.startsWith('0060'))digits=digits.slice(4);
 else if(digits.startsWith('60'))digits=digits.slice(2);
 else if(digits.startsWith('0'))digits=digits.slice(1);
 if(!/^\d{7,10}$/.test(digits))fail(row.parcelReference+': confirm the Malaysian receiver phone number.');
 if(profile==='easyparcel-official'&&!/^1\d{8,9}$/.test(digits))fail(row.parcelReference+': EasyParcel requires a Malaysian mobile number.');
 return digits;
}
function streetAddress(row){
 const full=text(row.receiverAddress),matches=[...full.matchAll(/\b\d{5}\b/g)];
 const match=matches.findLast(m=>m[0]===row.receiverPostcode);
 if(!match)return full;
 let suffix=full.slice(match.index+5);
 for(const part of [row.receiverCity,row.receiverState,row.receiverCountry,'Malaysia'])if(part)suffix=suffix.replace(new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),'');
 return /^[\s,;.-]*$/.test(suffix)?full.slice(0,match.index).replace(/[\s,;.-]+$/,''):full;
}
function splitStreet(address){
 if(address.length<=70)return [address,''];
 let at=address.lastIndexOf(',',69);if(at<12)at=address.lastIndexOf(' ',69);if(at<12)at=70;
 return [address.slice(0,at).trim(),address.slice(at).replace(/^[\s,]+/,'')];
}
function requireDimensions(row){
 if(![row.length,row.width,row.height].every(v=>Number.isFinite(v)&&v>0))fail(row.parcelReference+': enter the actual packed length, width and height (cm).');
}
function ninjaSize(row){
 requireDimensions(row);
 const sides=[row.length,row.width,row.height],sum=sides.reduce((a,b)=>a+b,0);
 if(row.weight>30||sum>200||Math.max(...sides)>100)fail(row.parcelReference+': exceeds the standard Ninja Van parcel size or weight limit.');
 // Official Malaysia size bands use the higher of the actual-weight and total-dimension tiers.
 return row.weight<=4&&sum<=50?'S':row.weight<=10&&sum<=100?'M':row.weight<=20&&sum<=150?'L':'XL';
}
function validRow(row,profile){
 const carrier=profiles[profile].name;
 if(normalized(row.receiverCountry)!=='malaysia'||normalized(row.senderCountry)!=='malaysia')fail(row.parcelReference+': '+carrier+' domestic template requires Malaysian sender and recipient addresses.');
 if(!/^\d{5}$/.test(row.receiverPostcode))fail(row.parcelReference+': confirm the five-digit Malaysian postcode.');
 if(row.tracking)fail(row.parcelReference+': tracking already exists. Use the parcel manifest for existing shipments.');
 if(!Number.isSafeInteger(row.quantity)||row.quantity<1||!Number.isFinite(row.value)||row.value<0||!Number.isFinite(row.weight)||row.weight<=0)fail(row.parcelReference+': confirm item quantity, declared value and packed weight.');
 const street=streetAddress(row),phone=localPhone(row,profile);
 if(street.length<3)fail(row.parcelReference+': enter the complete street address.');
 if(row.receiverEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.receiverEmail))fail(row.parcelReference+': correct the optional receiver email.');
 return {street,phone,state:normalized(row.receiverState)==='penang'?'Pulau Pinang':row.receiverState};
}
function easyParcelRow(row,index,values){
 const {street,phone,state}=values;
 requireDimensions(row);
 if(row.receiverName.length<3||row.receiverName.length>35||street.length>70||row.receiverCity.length<3||row.receiverCity.length>35||row.receiverCompany.length>27)fail(row.parcelReference+': EasyParcel accepts names/cities of 3–35 characters, street addresses up to 70 and company names up to 27. Review the recipient details.');
 if(eastMalaysia.has(normalized(row.senderState))!==eastMalaysia.has(normalized(state))&&!row.hsCode)fail(row.parcelReference+': enter the HS Code for an East/West Malaysia shipment.');
 // Saved parcels store an aggregate contents description and declared total, not individual prices.
 // Export one consolidated item line so quantity × declared price always equals the actual total.
 return {'No.':index+1,'Receiver Name *':row.receiverName,'Receiver Phone Number Country *':'Malaysia +60','Receiver Phone Number *':phone,'Receiver Company':row.receiverCompany,'Receiver Email':row.receiverEmail,'Receiver Address *':street,'Receiver Postcode *':row.receiverPostcode,'Receiver City *':row.receiverCity,'Receiver State *':state,'Receiver Country *':'Malaysia','Parcel Weight (kg) *':row.weight,'Length (cm) *':row.length,'Width (cm) *':row.width,'Height (cm) *':row.height,'Parcel Currency *':'MYR','Item Name *':row.quantity>1?row.contents+' ('+row.quantity+' items)':row.contents,'Price Per Item *':row.value,'Quantity *':1,'HS Code':row.hsCode,'Reference / Remark':row.parcelReference,'Item Country of Origin':row.originCountry};
}
function ninjaRow(row,values){
 const {street,phone,state}=values;
 const size=ninjaSize(row),[address1,address2]=splitStreet(street);
 if(!['yes','no'].includes(row.dangerousGoods))fail(row.parcelReference+': confirm whether the parcel contains dangerous goods before Ninja Van export.');
 return {'NAME':row.receiverName,'ADDRESS 1':address1,'PACKAGE TYPE':'Parcel','ADDRESS 2':address2,'CITY':row.receiverCity,'STATE':state,'EMAIL':row.receiverEmail,'CONTACT':phone,'POSTCODE':row.receiverPostcode,'SIZE':size,'WEIGHT':row.weight,'DELIVERY TYPE':'STANDARD','SHIPPER ORDER NO':row.parcelReference,'INSTRUCTIONS':row.fragile==='Yes'?'Fragile - handle with care':'','WEEKEND DELIVERY':'False','GOODS VALUE':row.value,'PARCEL DESCRIPTION':row.quantity>1?row.contents+' ('+row.quantity+' items)':row.contents,'IS DANGEROUS GOOD':row.dangerousGoods==='yes'?'True':'False','CASH ON DELIVERY':0};
}
function gdexDescription(row){
 const limit=40,noteLimit=50;
 // A single parcel's item count is redundant in Content; retain multi-item counts in the note.
 const original=text(row.contents).replace(/\s+/gu,' ');
 const description=row.quantity===1?original.replace(/^1\s*[×x]\s+/iu,''):original;
 const quantityNote=row.quantity>1?row.quantity+' items':'';
 const fragileNote=row.fragile==='Yes'?'Fragile - handle with care':'';
 const join=parts=>parts.filter(Boolean).join(' | ');
 if(description.length<=limit)return {content:description,note:join([quantityNote,fragileNote])};
 // Keep an explicit model code intact and preserve the product family and final product type.
 const modelMatch=description.match(/^(.*?)\s*(?:\[([^\[\]]+)\]|\(([^()]+)\))$/u);
 const model=modelMatch&&(modelMatch[2]||modelMatch[3]);
 let words,priority,content;
 if(model&&/\d/u.test(model)){
  const name=modelMatch[1].trim().split(/\s+/u);
  words=[...name,model];
  const modelIndex=words.length-1;
  const typeIndex=name.length>1?name.length-1:-1;
  priority=[modelIndex,0,...name.map((_,index)=>index).filter(index=>index!==0&&index!==typeIndex)];
  // Reserve the final product-type word where the model and brand leave room.
  if(typeIndex>0)priority.splice(2,0,typeIndex);
  content=selected=>[...name.filter((_,index)=>selected.has(index)&&index!==typeIndex),...(selected.has(modelIndex)?[model]:[]),...(selected.has(typeIndex)?[name[typeIndex]]:[])].join(' ');
 }else{
  words=description.split(/\s+/u);
  // Choose intact numeric/model tokens before optional descriptive words. Keep original order.
  priority=[...words.map((_,index)=>index).filter(index=>/\d/u.test(words[index])),0,...words.map((_,index)=>index)];
  content=selected=>words.filter((_,index)=>selected.has(index)).join(' ');
 }
 const selected=new Set();
 for(const index of priority){
  if(selected.has(index))continue;
  selected.add(index);
  if(content(selected).length>limit)selected.delete(index);
 }
 const shortened=content(selected)||'Parcel';
 const notes=[quantityNote,row.fragile==='Yes'?'Fragile':''].filter(Boolean);
 const omitted=words.map((_,index)=>index).filter(index=>!selected.has(index));
 const detailPriority=[...omitted.filter(index=>/\d/u.test(words[index])),...omitted];
 const included=new Set();
 for(const index of detailPriority){
  if(included.has(index))continue;
  included.add(index);
  if(join([...notes,words.filter((_,i)=>included.has(i)).join(' ')]).length>noteLimit)included.delete(index);
 }
 const detail=words.filter((_,index)=>included.has(index)).join(' ');
 return {content:shortened,note:join([...notes,detail])};
}
function gdexRow(row,values){
 const {street,phone,state}=values;
 if(street.length>180||row.parcelReference.length>50)fail(row.parcelReference+': GDEX allows up to 180 address characters and 50 reference characters.');
 const description=gdexDescription(row);
 return {'Name':row.receiverName,'Contact No':'60'+phone,'Email':row.receiverEmail,'Address (MAX 180 Chars)':street,'Postal Code':row.receiverPostcode,'City':row.receiverCity,'State':state,'Parcel Type':row.consignmentType||'Parcel','Pieces':1,'Content':description.content,'Value Of Content(RM)':row.value,'Weight(KG)':row.weight,'Enhanced Liability':'N','Tracking SMS':'N','Customer Note 1 (MAX 50 Chars)':row.parcelReference,'Customer Note 2 (MAX 50 Chars)':description.note};
}
async function lalamoveRoute(rows,csvBytes){
 const first=rows[0],stops=new Map();
 if(rows.some(row=>row.senderAddress!==first.senderAddress||row.senderPhone!==first.senderPhone||row.senderName!==first.senderName))fail('Lalamove route requires one consistent pickup address.');
 for(const row of rows){
  const {phone}=validRow(row,'lalamove');
  const stop=[row.receiverAddress,row.receiverName,'0'+phone,''];
  // A single route visits each recipient/address once, even for multiple parcels.
  stops.set(JSON.stringify(stop),stop);
 }
 if(stops.size>19)fail('Lalamove accepts up to 19 delivery stops plus one pickup per route. Select a smaller batch.');
 const senderPhone=localPhone({receiverPhone:first.senderPhone,parcelReference:first.parcelReference},'lalamove');
 const template=new ExcelJS.Workbook();
 const bytes=await fs.readFile(path.join(templateDir,profiles.lalamove.file));
 await template.csv.read(require('node:stream').Readable.from([bytes]),{map:value=>String(value)});
 const sheet=template.worksheets[0];
 const header=sheet.getRow(1).values.slice(1),instructions=sheet.getRow(2).values.slice(1);
 if(JSON.stringify(header)!==JSON.stringify(['1. Address','2. Name','3. Phone','4. Block/floor']))throw new Error('Lalamove template columns changed.');
 // The importer skips the header and mandatory instruction row. Preserve both.
 const matrix=[header,instructions,[first.senderAddress,first.senderName,'0'+senderPhone,''],...stops.values()];
 return {bytes:csvBytes(matrix).subarray(3),format:'csv'};
}
async function exportOfficial(rows,profile,format,csvBytes){
 const config=profiles[profile];
 if(rows.some(row=>row.courierPaymentType==='Paid By Receiver'))fail(config.name+' template has no verified receiver-paid courier charge field. Use the manifest or a verified mapped template for counter processing.');
 if(profile==='ninjavan'&&rows.some(row=>row.consignmentType==='Document'))fail('The verified Ninja Van parcel template does not specify Document as a package type. Confirm the correct courier format.');
 if(!config.formats.includes(format))fail(config.name+' official template requires '+config.formats.join(' or ').toUpperCase()+'.');
 if(profile==='lalamove')return lalamoveRoute(rows,csvBytes);
 if(profile==='poslaju')return posWorkbook(rows,config);
 if(profile==='grabexpress')return grabExpressWorkbook(rows,config);
 const mapped=rows.map((row,index)=>{
  const values=validRow(row,profile);
  if(profile==='easyparcel-official')return easyParcelRow(row,index,values);
  if(profile==='ninjavan')return ninjaRow(row,values);
  return gdexRow(row,values);
 });
 const workbook=new ExcelJS.Workbook();
 await workbook.xlsx.readFile(path.join(templateDir,config.file));
 const sheet=workbook.getWorksheet(config.sheet);
 if(!sheet)throw new Error('Missing carrier template worksheet.');
 const header=Array.from({length:sheet.columnCount},(_,i)=>sheet.getRow(1).getCell(i+1).text.trim());
 if(mapped.some(row=>Object.keys(row).some(key=>!header.includes(key))))throw new Error('Carrier template columns changed.');
 const matrix=mapped.map(row=>header.map(column=>row[column]??''));
 if(format==='csv'){
  const csvHeader=(await fs.readFile(path.join(templateDir,'NinjaVan_MY_Parcel_CSV_Sample.csv'),'utf8')).replace(/^\uFEFF/,'').split(/\r?\n/,1)[0].split(',');
  if(JSON.stringify(csvHeader)!==JSON.stringify(header))throw new Error('Ninja Van CSV and Excel template columns differ.');
  return {bytes:csvBytes([csvHeader,...matrix]),format};
 }
 // Clear the vendor's illustrative sample rows, retaining the exact header and supporting tabs.
 for(let i=2;i<=sheet.rowCount;i++)for(let col=1;col<=header.length;col++)sheet.getRow(i).getCell(col).value=null;
 for(const [index,row] of matrix.entries())for(const [col,value] of row.entries())if(value!=='')sheet.getRow(index+2).getCell(col+1).value=value;
 return {bytes:Buffer.from(await workbook.xlsx.writeBuffer()),format};
}

function grabSize(row){
 requireDimensions(row);
 const sides=[row.length,row.width,row.height].sort((a,b)=>a-b);
 const sizes=[
  {name:'S',dimensions:[10,30,30],weight:3},
  {name:'M',dimensions:[43,43,43],weight:10},
  {name:'L',dimensions:[50,50,100],weight:50},
  {name:'XL',dimensions:[80,80,100],weight:100}
 ];
 const size=sizes.find(({dimensions,weight})=>row.weight<=weight&&sides.every((side,index)=>side<=dimensions[index]));
 if(!size)fail(row.parcelReference+': exceeds the GrabExpress packed dimensions or weight limit.');
 return size.name;
}
function grabPhone(row,phone){
 const local=localPhone({receiverPhone:phone,parcelReference:row.parcelReference},'grabexpress');
 if(!/^1\d{8,9}$/.test(local))fail(row.parcelReference+': GrabExpress requires Malaysian mobile contact numbers.');
 return '0'+local;
}
function grabCategory(contents){
 if(/\b(?:pc|laptop|notebook|desktop|computer|monitor|gpu|cpu|ssd|ram|keyboard|mouse|printer|motherboard|adapter|cooling fan|electronics|power supply|psu|charger|graphics card)\b/i.test(contents))return 'Barang elektronik';
 return 'Lain-lain';
}
function grabRow(row,index){
 const {street}=validRow(row,'grabexpress');
 if(row.courier&&row.courier!=='GrabExpress')fail(row.parcelReference+': assign GrabExpress to the parcel or select the GrabExpress parcel filter.');
 if(row.dangerousGoods==='yes')fail(row.parcelReference+': check GrabExpress restrictions for dangerous goods before export.');
 const size=grabSize(row);
 const senderStreet=streetAddress({receiverAddress:row.senderAddress,receiverPostcode:row.senderPostcode,receiverCity:row.senderCity,receiverState:row.senderState,receiverCountry:row.senderCountry});
 // Preserve the original street and unit details because Grab resolves addresses to map locations.
 return [index+1,row.senderName,grabPhone(row,row.senderPhone),row.senderAddress,'',senderStreet,
  row.receiverName,grabPhone(row,row.receiverPhone),row.receiverAddress,'',street,Math.ceil(row.weight),
  size,grabCategory(row.contents),'',row.fragile==='Yes'?'Fragile - handle with care':'',row.parcelReference,'',''];
}
async function grabExpressWorkbook(rows,config){
 if(rows.length>150)fail('GrabExpress supports up to 150 parcels per Excel file. Select a smaller batch.');
 const matrix=rows.map(grabRow);
 const workbook=new ExcelJS.Workbook();
 await workbook.xlsx.readFile(path.join(templateDir,config.file));
 const sheet=workbook.getWorksheet(config.sheet);
 const expected=['NO','SENDER_NAME','SENDER_PHONE','SENDER_ADDRESS','SENDER_ADMIN_AREA','SENDER_ADDRESS_DETAIL','RECEIVER_NAME','RECEIVER_PHONE','RECEIVER_ADDRESS','RECEIVER_ADMIN_AREA','RECEIVER_ADDRESS_DETAIL','ITEM_WEIGHT','PARCEL_SIZE','PARCEL','COD','DELIVERY_INSTRUCTION','REFERENCE_CODE','SERVICE_TYPE','VEHICLE_TYPE'];
 if(!sheet||JSON.stringify(sheet.getRow(3).values.slice(1))!==JSON.stringify(expected))throw new Error('GrabExpress template columns changed.');
 for(let i=4;i<=sheet.rowCount;i++)for(let col=1;col<=expected.length;col++)sheet.getRow(i).getCell(col).value=null;
 for(const [index,row] of matrix.entries())for(const [col,value] of row.entries())if(value!=='')sheet.getRow(index+4).getCell(col+1).value=value;
 return {bytes:Buffer.from(await workbook.xlsx.writeBuffer()),format:'xlsx'};
}

// SendParcel PRO Domestic NON-COD. Preserve the vendor's full-column validation
// rules by editing only the data cells. Expanding those rules in ExcelJS would
// allocate over one million validation objects per column.
async function posWorkbook(rows,config){
 const JSZip=require('node:module').createRequire(require.resolve('exceljs'))('jszip');
 const seen=new Set();
 const matrix=rows.map(row=>{
  const {street,phone}=validRow(row,'poslaju');
  const check=(value,min,max,label)=>{
   const s=text(value);
   if(s.length<min||s.length>max||/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(s))fail(row.parcelReference+': '+label+' must have '+min+' to '+max+' characters.');
   return s;
  };
  if(row.courier!=='Pos Laju')fail('Select only Pos Laju parcels or filter by courier.');
  if(row.dangerousGoods==='yes')fail(row.parcelReference+': confirm restricted goods with Pos Malaysia before export.');
  if(!/^\d{5}$/.test(row.senderPostcode))fail('Check the sender postcode in delivery settings.');
  if(!['Document','Parcel'].includes(row.consignmentType))fail('Select Parcel or Document.');
  if(!Number.isFinite(row.weight)||row.weight<0.01||row.weight>60||(row.consignmentType==='Document'&&row.weight>=2))fail(row.parcelReference+': check packed weight (0.01–60 kg, documents under 2 kg).');
  requireDimensions(row);
  if([row.length,row.width,row.height].some(x=>x<0.1||x>200))fail(row.parcelReference+': each side must be 0.1–200 cm.');
  const ref=check(row.parcelReference,1,50,'Sender reference');
  if(seen.has(ref.toUpperCase()))fail('Duplicate parcel reference. Check '+ref+'.');
  seen.add(ref.toUpperCase());
  const senderPhone='0'+localPhone({receiverPhone:row.senderPhone,parcelReference:ref},'poslaju');
  const senderStreet=streetAddress({receiverAddress:row.senderAddress,receiverPostcode:row.senderPostcode,receiverCity:row.senderCity,receiverState:row.senderState,receiverCountry:row.senderCountry});
  const senderEmail=text(process.env.AZOBSS_POS_SENDER_EMAIL||'zedan9107@gmail.com');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail))fail('Check the SendParcel sender email.');
  return [check(row.senderName,3,50,'Sender name'),check(senderEmail,3,100,'Sender email'),senderPhone,check(senderStreet,10,200,'Sender address'),row.senderPostcode,
   check(row.receiverName,3,50,'Receiver name'),check(row.receiverEmail,0,100,'Receiver email'),'0'+phone,check(street,10,200,'Receiver address'),row.receiverPostcode,
   row.weight,row.width,row.length,row.height,row.consignmentType,check(row.contents,5,100,'Item description'),
   'Qty '+row.quantity+(row.fragile==='Yes'?' · Fragile':''),ref,''];
 });
 if(!matrix.length||matrix.length>500)fail('Choose 1 to 500 Pos Laju parcels.');
 const zip=await JSZip.loadAsync(await fs.readFile(path.join(templateDir,config.file)));
 const file='xl/worksheets/sheet1.xml';
 const original=await zip.file(file).async('string');
 const escape=value=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 const data=matrix.map((values,i)=>{
  const n=i+2;
  return '<row r="'+n+'">'+values.map((value,j)=>{
   const coordinate=String.fromCharCode(65+j)+n;
   if(value==='')return '';
   return '<c r="'+coordinate+'"'+(typeof value==='number'?'><v>'+value+'</v>':' t="inlineStr"><is><t>'+escape(value)+'</t></is>')+'</c>';
  }).join('')+'</row>';
 }).join('');
 const sheet=original.replace(/(<sheetData>\s*<row r="1"[^>]*>[\s\S]*?<\/row>)[\s\S]*?<\/sheetData>/,(_,header)=>header+data+'</sheetData>')
  .replace(/<dimension ref="[^"]+"\/>/,'<dimension ref="A1:S'+(matrix.length+1)+'"/>');
 if(sheet===original)throw new Error('Unexpected SendParcel Pro template.');
 zip.file(file,sheet);
 return {format:'xlsx',bytes:await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'})};
}


module.exports={profiles,exportOfficial,streetAddress};

