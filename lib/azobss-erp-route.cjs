'use strict';

const {makeErp}=require('./azobss-erp-service.cjs');
const {fromEnv:gmailFromEnv}=require('./azobss-erp-gmail.cjs');
const {fromEnv:myInvoisFromEnv,party}=require('./azobss-erp-myinvois.cjs');
const {createOcrAi}=require('./azobss-erp-ocr-ai.cjs');
const {formatReport}=require('./azobss-document-business-reports.cjs');
const {fail}=require('./azobss-finance-model.cjs');
const prefix='/api/admin/document-manager/erp/';

async function readJson(req) {
  const chunks=[];
  let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>128*1024) throw fail('ERP request is too large.',413);
    chunks.push(chunk);
  }
  let input;
  try {input=JSON.parse(Buffer.concat(chunks).toString() || '{}');}
  catch (_) {throw fail('Invalid ERP request.');}
  if (!input || typeof input!=='object' || Array.isArray(input)) throw fail('Invalid ERP request.');
  return input;
}
function configuration(env) {
  try {return party(JSON.parse(env.AZOBSS_MYINVOIS_SANDBOX_SUPPLIER_JSON || 'null'),true);}
  catch (_) {return null;}
}
function analyticsReport(data) {
  const rm=value=>(value/100).toFixed(2);
  return {title:'Advanced ERP analytics',range:data.range,sheets:{
    Summary:[['AZOBSS ERP','Management report'],['Period',data.range.from+' to '+data.range.to],
      ['Basis','Approved purchases, registered paid sales and approved operating expenses.']],
    Suppliers:[['Supplier','Purchases','Total MYR','Bank matched MYR','Outstanding MYR','Overdue MYR'],
      ...data.suppliers.map(row=>[row.supplier,row.purchases,rm(row.totalSen),rm(row.paidSen),rm(row.outstandingSen),rm(row.overdueSen)])],
    'SKU cost trends':[['SKU','Units','Cost MYR','Weighted average MYR','Lowest unit MYR','Highest unit MYR','Latest recorded unit MYR','Latest purchase'],
      ...data.products.map(row=>[row.sku,row.quantity,rm(row.costSen),rm(row.averageUnitSen),rm(row.minUnitSen),rm(row.maxUnitSen),rm(row.lastUnitSen),row.lastDate])],
    'Monthly operating profit':[['Month','Revenue MYR','COGS MYR','Direct cost MYR','Operating expense MYR','Gross MYR','Refunds MYR','Restock cost MYR','Supplier return losses MYR','Depreciation MYR','Net MYR','Recorded tax MYR','After recorded tax MYR'],
      ...data.months.map(row=>[row.month,rm(row.salesSen),rm(row.cogsSen),rm(row.directSen),rm(row.expenseSen),rm(row.grossSen),rm(row.refundSen),rm(row.restockCostSen),rm(row.supplierReturnLossSen),rm(row.depreciationSen),rm(row.netSen),rm(row.taxSen),rm(row.afterTaxSen)])]
  }};
}

function createErpRoute({authenticate,getDb,json,securityHeaders,rateLimit=()=>false,maxBytes,documentManager,
  env=process.env,gmailOverride,myinvoisOverride,aiOverride,
  secret=env.AZOBSS_FINANCE_DATA_KEY || env.SOLATTIME_ORDER_CIPHER_KEY}) {
  const gmail=gmailOverride===undefined?gmailFromEnv(env,maxBytes):gmailOverride;
  const myinvois=myinvoisOverride===undefined?myInvoisFromEnv(env):myinvoisOverride;
  const ai=aiOverride===undefined?createOcrAi({apiKey:env.AZOBSS_OCR_AI_API_KEY,model:env.AZOBSS_OCR_AI_MODEL}):aiOverride;
  const configuredLimit=Number(env.AZOBSS_OCR_AI_MONTHLY_LIMIT||0);
  const monthlyLimit=Number.isSafeInteger(configuredLimit)&&configuredLimit>0?configuredLimit:null;
  const supplierProfile=configuration(env);
  const allowSandbox=env.AZOBSS_MYINVOIS_ENABLE_SANDBOX_SUBMISSION==='true';
  return async function erpRoute(req,res,parsed) {
    try {
      const token=/^Bearer (\S+)$/i.exec(String(req.headers.authorization || ''))?.[1];
      if (!token) return json(res,401,{ok:false,error:'Administrator sign-in required.'});
      const actor=await authenticate(token);
      if (!actor?.uid) return json(res,403,{ok:false,error:'Administrator access required.'});
      if (rateLimit(req,res,'document-erp-admin',120,60_000)) return;
      const action=parsed.pathname.slice(prefix.length);
      const db=getDb();
      if (!db) throw fail('ERP database is unavailable.',503);
      const month=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit'}).format(new Date());
      const usageRef=()=>db.collection('azBusinessDocumentFolders').doc('_ocr-ai-usage');
      async function aiUsage(){
        const period=month(),previous=(await usageRef().get()).data();
        return {period,used:previous?.period===period?previous.used:0,limit:monthlyLimit};
      }
      async function limitedAiReview(raw){
        const period=month(),ref=usageRef();
        await db.runTransaction(async tx=>{
          const previous=(await tx.get(ref)).data();
          const used=previous?.period===period?previous.used:0;
          if(!Number.isSafeInteger(used)||used<0)throw fail('AI processing usage is invalid.',503);
          if(monthlyLimit!==null&&used>=monthlyLimit)throw fail('Monthly AI OCR review limit reached.',429);
          tx.set(ref,{period,used:used+1,updatedAtMs:Date.now()});
        });
        return ai(raw);
      }
      if (req.method==='GET' && action==='status') return json(res,200,{ok:true,
        ...(ai&&monthlyLimit!==null&&{aiUsage:await aiUsage()}),
        gmailConfigured:!!gmail,myinvoisConfigured:!!myinvois,supplierConfigured:!!supplierProfile,
        sandboxSubmissionEnabled:!!myinvois && !!supplierProfile && allowSandbox,aiConfigured:!!ai,
        environment:'sandbox'});
      const service=makeErp({db,secret,gmail,myinvois,supplierProfile,allowSandbox,
        importOriginal:documentManager?.importOriginal,aiReview:ai&&monthlyLimit!==null?limitedAiReview:ai});
      if (req.method==='GET' && action==='dashboard') return json(res,200,{ok:true,...await service.dashboard()});
      if (req.method!=='POST') return json(res,404,{ok:false,error:'ERP action not found.'});
      const input=await readJson(req);
      if (action==='gmail/search') {
        if (!gmail) throw fail('Gmail import is not configured.',503);
        if (rateLimit(req,res,'erp-gmail-search',10,60000)) return;
        return json(res,200,{ok:true,...await gmail.list(input)});
      }
      if (action==='records') return json(res,200,{ok:true,...await service.list(input.kind,input.after)});
      if (action==='invoice/lookup') return json(res,200,{ok:true,receipt:await service.lookupReceipt(input.reference)});
      if (action==='invoice/read') return json(res,200,{ok:true,record:await service.get(input.id,'invoice')});
      if (action==='invoice/download') {
        const record=await service.get(input.id,'invoice');
        const bytes=Buffer.from(record.serialized);
        res.writeHead(200,securityHeaders({'Content-Type':'application/json','Content-Length':String(bytes.length),
          'Content-Disposition':'attachment; filename="AZOBSS-SANDBOX-'+record.invoiceNo.replace(/[^a-zA-Z0-9_.-]/g,'_')+'.json"',
          'Cache-Control':'private, no-store'}));
        return res.end(bytes);
      }
      if (action==='invoice/tin') {
        if (rateLimit(req,res,'erp-myinvois-tin',10,60000)) return;
        return json(res,200,{ok:true,...await service.validateTin(input)});
      }
      if (action==='ocr') {
        if (input.ai===true && rateLimit(req,res,'erp-ocr-ai',10,60000)) return;
        return json(res,200,{ok:true,...await service.ocr(input)});
      }
      if (action==='analytics') {
        const data=await service.analytics(input.period);
        if (!input.format || input.format==='json') return json(res,200,{ok:true,analytics:data});
        const file=await formatReport(analyticsReport(data),input.format);
        res.writeHead(200,securityHeaders({'Content-Type':file.type,'Content-Disposition':'attachment; filename="'+file.filename+'"',
          'Cache-Control':'private, no-store','Content-Length':String(file.body.length)}));
        return res.end(file.body);
      }
      if (action==='invoice/submit' && rateLimit(req,res,'erp-myinvois-submit',8,60000)) return;
      if (action==='gmail/import' && rateLimit(req,res,'erp-gmail-import',20,60000)) return;
      const actions={
        'gmail/import':'importAttachment','supplier/save':'supplier','asset/save':'asset','po/create':'purchaseOrder','po/review':'reviewOrder',
        'reminder/create':'reminder','reminder/complete':'completeReminder','invoice/draft':'invoiceDraft',
        'invoice/note-draft':'noteDraft','invoice/consolidated-draft':'consolidatedDraft',
        'invoice/approve':'approveInvoice','invoice/reopen':'reopenInvoice','invoice/discard':'discardAdvancedInvoice','invoice/submit':'submitInvoice','invoice/refresh':'refreshInvoice'
      };
      if (Object.hasOwn(actions,action)) return json(res,200,{ok:true,record:await service[actions[action]](input,actor)});
      return json(res,404,{ok:false,error:'ERP action not found.'});
    } catch (error) {
      if (res.destroyed || res.headersSent) {if (!res.destroyed) res.destroy();return;}
      const status=error.statusCode || error.httpStatus || 503;
      return json(res,status,{ok:false,error:error.statusCode || error.httpStatus?error.message:'ERP could not complete this request. Please retry.'});
    }
  };
}
module.exports={createErpRoute};
