'use strict';

const {createHash}=require('node:crypto');
const {cents,text,fail}=require('./azobss-finance-model.cjs');
const endpoint='https://preprod-api.myinvois.hasil.gov.my';
const idTypes=['BRN','NRIC','PASSPORT','ARMY'];
const taxTypes=['01','02','03','04','05','06','E'];
const refPattern=/^[A-Za-z0-9_-]{1,180}$/;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

function required(value,name,max=180) {
  const raw=text(value,max+1);
  if (!raw || raw.length>max || /[\p{Cc}\p{Cf}]/u.test(raw)) throw fail(name+' is required or exceeds the supported length.');
  return raw;
}
function code(value,pattern,label) {
  if (typeof value!=='string' || !pattern.test(value)) throw fail('Invalid '+label+'.');
  return value;
}
function party(input,supplier=false) {
  if (!input || typeof input!=='object' || Array.isArray(input)) throw fail('Enter the '+(supplier?'supplier':'buyer')+' details.');
  const idType=input.idType;
  if (!idTypes.includes(idType)) throw fail('Choose a supported identification type.');
  const idValue=code(input.idValue,/^[A-Za-z0-9-]{1,30}$/,'identification number');
  if (idType==='NRIC' && !/^\d{12}$/.test(idValue) || idValue.length>(idType==='BRN'?20:12)) throw fail('Invalid identification number length.');
  const value={name:required(input.name,'Registered name',300),tin:code(input.tin,/^[A-Z]{1,2}\d{3,12}$/,'TIN'),
    idType,idValue,sst:code(input.sst,/^(NA|[A-Za-z0-9-]+(?:;[A-Za-z0-9-]+)?)$/,'SST number (or NA)'),
    phone:code(input.phone,/^\+[1-9]\d{5,14}$/,'contact number in international format'),
    email:input.email?code(input.email,/^[^\s@]{1,64}@[^\s@]{1,180}$/,'email'):'',
    address:required(input.address,'Address line',150),city:required(input.city,'City',50),
    postcode:code(input.postcode,/^\d{5}$/,'Malaysian postcode'),
    state:code(input.state,/^(0[1-9]|1[0-6])$/,'Malaysian state code')};
  if (supplier) Object.assign(value,{ttx:code(input.ttx,/^(NA|[A-Za-z0-9-]{1,35})$/,'tourism tax number (or NA)'),
    msic:code(input.msic,/^\d{5}$/,'MSIC code'),activity:required(input.activity,'Business activity',300)});
  if (value.sst.length>35) throw fail('SST number exceeds the supported length.');
  return value;
}

function positive(value,label,zero=false) {
  const sen=cents(value);
  if (sen<0 || !zero && sen===0) throw fail(label+' must be '+(zero?'zero or positive.':'positive.'));
  return sen;
}

function invoiceLines(input,expectedSen,{consolidated=false}={}) {
  if (!Array.isArray(input) || !input.length || input.length>100) throw fail('Provide 1 to 100 invoice lines.');
  const rows=input.map(line=>{
    if (!line || typeof line!=='object') throw fail('Invalid line item.');
    const quantity=Number(line.quantity);
    if (typeof line.quantity==='boolean' || !Number.isSafeInteger(quantity) || quantity<1 || quantity>100000) throw fail('Quantity must be a positive whole number.');
    const unitSen=positive(line.unitPrice,'Unit price',true);
    const baseSen=quantity*unitSen;
    if (!Number.isSafeInteger(baseSen)) throw fail('Invoice amount exceeds the supported range.');
    const taxType=line.taxType;
    if (!taxTypes.includes(taxType)) throw fail('Select an explicit tax type.');
    const percent=Number(line.taxRate);
    if (line.taxRate==='' || line.taxRate===null || line.taxRate===undefined || typeof line.taxRate==='boolean' || !Number.isFinite(percent) || percent<0 || percent>100 ||
        Math.abs(percent*100-Math.round(percent*100))>1e-8) throw fail('Use a tax rate with up to two decimal places.');
    const taxSen=positive(line.taxAmount,'Tax amount',true);
    if (taxType==='06' || taxType==='E') {
      if (taxSen!==0 || percent!==0) throw fail('Not applicable or exempt lines must have zero tax.');
    } else if (taxSen!==Math.round(baseSen*Math.round(percent*100)/10000)) {
      throw fail('Tax does not match the stated line amount and rate.');
    }
    const exemption=taxType==='E'?required(line.exemption,'Tax exemption reason',300):'';
    const classification=code(line.classification,/^0(?:0[1-9]|[1-3]\d|4[0-5])$/,'classification code');
    if(consolidated?classification!=='004':['004','009','033','034','035','036','037','045'].includes(classification))
      throw fail(consolidated?'Use classification 004 for all consolidated receipt lines.':'Choose a classification for an ordinary individual invoice.');
    return {description:required(line.description,'Line description',300),classification,
      quantity,unitSen,baseSen,taxType,percent,taxSen,exemption};
  });
  const baseSen=rows.reduce((sum,row)=>sum+row.baseSen,0);
  const taxSen=rows.reduce((sum,row)=>sum+row.taxSen,0);
  if (!Number.isSafeInteger(baseSen+taxSen) || baseSen+taxSen!==expectedSen) {
    throw fail('Invoice line total including tax must match the confirmed Sales & Receipts amount.',409);
  }
  return {rows,baseSen,taxSen,totalSen:expectedSen};
}

const v=(value,attrs={})=>[{_:value,...attrs}];
const rm=sen=>v(sen/100,{currencyID:'MYR'});
const taxCategory=(type,exemption='')=>[{
  ID:v(type),...(exemption?{TaxExemptionReason:v(exemption)}:{}),
  TaxScheme:[{ID:v('OTH',{schemeID:'UN/ECE 5153',schemeAgencyID:'6'})}]
}];
function ublParty(input,supplier) {
  const identifiers=[
    {ID:v(input.tin,{schemeID:'TIN'})},{ID:v(input.idValue,{schemeID:input.idType})},{ID:v(input.sst,{schemeID:'SST'})}
  ];
  if (supplier) identifiers.push({ID:v(input.ttx,{schemeID:'TTX'})});
  return {
    ...(supplier?{IndustryClassificationCode:v(input.msic,{name:input.activity})}:{}),
    PartyIdentification:identifiers,
    PostalAddress:[{CityName:v(input.city),PostalZone:v(input.postcode),CountrySubentityCode:v(input.state),
      AddressLine:[{Line:v(input.address)}],Country:[{IdentificationCode:v('MYS',{listID:'ISO3166-1',listAgencyID:'6'})}]}],
    PartyLegalEntity:[{RegistrationName:v(input.name)}],
    Contact:[{Telephone:v(input.phone),...(input.email?{ElectronicMail:v(input.email)}:{})}]
  };
}
function taxSubtotal(row) {
  return {TaxableAmount:rm(row.baseSen),TaxAmount:rm(row.taxSen),...(row.taxType==='E'?{}:{Percent:v(row.percent)}),
    TaxCategory:taxCategory(row.taxType,row.exemption)};
}
const generalBuyer=()=>({name:'General Public',tin:'EI00000000010',idType:'BRN',idValue:'NA',sst:'NA',phone:'NA',email:'NA',address:'NA',city:'',postcode:'',state:''});
function generalUblParty(){
  return {PartyIdentification:[{ID:v('EI00000000010',{schemeID:'TIN'})},{ID:v('NA',{schemeID:'BRN'})},{ID:v('NA',{schemeID:'SST'})}],
    PostalAddress:[{AddressLine:[{Line:v('NA')}]}],PartyLegalEntity:[{RegistrationName:v('General Public')}],Contact:[{Telephone:v('NA'),ElectronicMail:v('NA')}]};
}
function buildUbl({invoiceNo,supplier,buyer,lines,issuedAt,documentType='01',original,consolidated=false}) {
  const date=new Date(issuedAt).toISOString();
  if(!['01','02','03','04'].includes(documentType)||consolidated&&documentType!=='01')throw fail('Unsupported document type.');
  if(documentType!=='01'&&(!original||!/^[0-9A-Z]{26}$/i.test(original.uuid||'')||!original.invoiceNo))throw fail('A validated original Sandbox invoice is required.');
  const groups=new Map();
  for (const row of lines.rows) {
    const key=[row.taxType,row.percent,row.exemption].join('|');
    const subtotal=groups.get(key) || {...row,baseSen:0,taxSen:0};
    subtotal.baseSen+=row.baseSen;subtotal.taxSen+=row.taxSen;
    groups.set(key,subtotal);
  }
  const doc={
    _D:'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
    _A:'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
    _B:'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
    Invoice:[{
      ID:v(invoiceNo),IssueDate:v(date.slice(0,10)),IssueTime:v(date.slice(11,19)+'Z'),
      InvoiceTypeCode:v(documentType,{listVersionID:'1.0'}),DocumentCurrencyCode:v('MYR'),TaxCurrencyCode:v('MYR'),
      ...(documentType!=='01'&&{BillingReference:[{InvoiceDocumentReference:[{ID:v(original.invoiceNo),UUID:v(original.uuid)}]}]}),
      AccountingSupplierParty:[{Party:[ublParty(supplier,true)]}],
      AccountingCustomerParty:[{Party:[consolidated?generalUblParty():ublParty(buyer,false)]}],
      TaxTotal:[{TaxAmount:rm(lines.taxSen),TaxSubtotal:[...groups.values()].map(taxSubtotal)}],
      LegalMonetaryTotal:[{LineExtensionAmount:rm(lines.baseSen),TaxExclusiveAmount:rm(lines.baseSen),
        TaxInclusiveAmount:rm(lines.totalSen),PayableAmount:rm(lines.totalSen)}],
      InvoiceLine:lines.rows.map((row,index)=>({
        ID:v(String(index+1)),InvoicedQuantity:v(row.quantity,{unitCode:'C62'}),LineExtensionAmount:rm(row.baseSen),
        TaxTotal:[{TaxAmount:rm(row.taxSen),TaxSubtotal:[taxSubtotal(row)]}],
        Item:[{CommodityClassification:[{ItemClassificationCode:v(row.classification,{listID:'CLASS'})}],Description:v(row.description)}],
        Price:[{PriceAmount:rm(row.unitSen)}],ItemPriceExtension:[{Amount:rm(row.baseSen)}]
      }))
    }]
  };
  const serialized=JSON.stringify(doc);
  return {document:doc,serialized,sha256:hash(Buffer.from(serialized))};
}

function createMyInvois({clientId,clientSecret,request=fetch}) {
  if (!clientId || !clientSecret) return null;
  let token,expires=0,pending;
  async function login() {
    if (token && expires>Date.now()+60000) return token;
    if (!pending) pending=(async ()=>{
      const response=await request(endpoint+'/connect/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
        body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'client_credentials',scope:'InvoicingAPI'})});
      const value=await response.json().catch(()=>({}));
      if (!response.ok || typeof value.access_token!=='string') throw fail('MyInvois sandbox login failed (HTTP '+response.status+').',503);
      token=value.access_token;
      expires=Date.now()+Number(value.expires_in || 3600)*1000;
      return token;
    })().finally(()=>{pending=null;});
    return pending;
  }
  async function call(path,options={}) {
    const token=await login();
    return request(endpoint+path,{...options,redirect:'error',signal:AbortSignal.timeout(45000),
      headers:{Authorization:'Bearer '+token,Accept:'application/json',...options.headers}});
  }
  async function validate(identity) {
    const response=await call('/api/v1.0/taxpayer/validate/'+encodeURIComponent(identity.tin)+'?'+
      new URLSearchParams({idType:identity.idType,idValue:identity.idValue}));
    if (response.status===200) return true;
    if (response.status===404 || response.status===400) return false;
    throw fail('MyInvois sandbox TIN check failed (HTTP '+response.status+').',503);
  }
  async function submit(record) {
    const bytes=Buffer.from(record.serialized);
    if (hash(bytes)!==record.sha256 || bytes.length>300*1024) throw fail('Invalid reviewed invoice payload.',409);
    const response=await call('/api/v1.0/documentsubmissions',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({documents:[{format:'JSON',document:bytes.toString('base64'),documentHash:record.sha256,codeNumber:record.invoiceNo}]})});
    const value=await response.json().catch(()=>({}));
    const accepted=value.acceptedDocuments?.find(row=>row.invoiceCodeNumber===record.invoiceNo);
    const submissionUid=value.submissionUID || value.submissionUid;
    if ([200,202].includes(response.status) && accepted?.uuid && submissionUid &&
        refPattern.test(accepted.uuid) && refPattern.test(submissionUid)) {
      return {status:'submitted',submissionUid,uuid:accepted.uuid};
    }
    const rejected=value.rejectedDocuments?.find(row=>row.invoiceCodeNumber===record.invoiceNo);
    if ([200,202,400].includes(response.status) && rejected && !accepted) return {status:'rejected',reason:'MyInvois sandbox rejected the submitted document.'};
    // A timeout, conflict, unexpected result or server error can hide an accepted
    // submission. Never automatically repeat a tax document submission.
    throw fail('MyInvois sandbox submission outcome is uncertain (HTTP '+response.status+'). Review before retrying.',503);
  }
  async function submission(submissionUid) {
    code(submissionUid,refPattern,'submission UID');
    const response=await call('/api/v1.0/documentsubmissions/'+submissionUid+'?pageNo=1&pageSize=100');
    if (!response.ok) throw fail('MyInvois sandbox status lookup failed (HTTP '+response.status+').',503);
    return response.json();
  }
  return {login,validate,submit,submission};
}

function fromEnv(env) {
  return createMyInvois({clientId:env.AZOBSS_MYINVOIS_SANDBOX_CLIENT_ID,clientSecret:env.AZOBSS_MYINVOIS_SANDBOX_CLIENT_SECRET});
}
module.exports={createMyInvois,fromEnv,party,invoiceLines,buildUbl,generalBuyer,hash};
