'use strict';

const {period,fail}=require('./azobss-finance-model.cjs');
const {codec,COLLECTIONS,makeService}=require('./azobss-finance-service.cjs');
const {selectedDocuments,dateOf}=require('./azobss-document-backup.cjs');

const money=sen=>Number.isSafeInteger(sen)?(sen/100).toFixed(2):'';
const total=(rows,field)=>rows.reduce((sum,row)=>sum+(row[field] || 0),0);
const csvCell=value=>{
  let printable=String(value ?? '');
  if (/^[\s\p{Cc}]*[=+\-@]/u.test(printable) && !/^-?\d+(?:\.\d+)?$/.test(printable)) printable="'"+printable;
  return '"'+printable.replace(/"/g,'""')+'"';
};
const reportNames={
  expenses:'Operating expenses',purchases:'Supplier purchases',sales:'Registered sales',
  profit:'Profit and loss',bank:'Bank reconciliation',stock:'Stock purchased',warranty:'Warranty and RMA',
  assets:'Business assets',tax:'Tax supporting documents',all:'Business management report'
};

async function buildReport(db,secret,kind,rangeInput) {
  if (!Object.hasOwn(reportNames,kind)) throw fail('Choose a report type.');
  const range=period(rangeInput);
  const sheets={};
  const want=name=>kind==='all' || kind===name;
  if (kind!=='tax') {
    const store=codec(secret);
    const snapshot=await db.collection(COLLECTIONS.operations).where('date','>=',range.from).where('date','<=',range.to).limit(5001).get();
    if (snapshot.size>5000) throw fail('Choose a shorter period for this report.',413);
    const {rows:records,summary:audit}=require('./azobss-accounting-audit.cjs').auditOperations(snapshot.docs.filter(doc=>['purchase','expense','sale','warranty','stock','allocation','refund','supplier-return','adjustment'].includes(doc.data().kind))
      .map(doc=>({...store.unpack(doc.data().data,doc.id),id:doc.id})));
    const byKind=(kind,status)=>records.filter(row=>row.kind===kind && (!status || row.status===status));
    const purchases=byKind('purchase','approved');
    const expenses=byKind('expense','approved').filter(row=>row.classification==='operating');
    const sales=byKind('sale','confirmed');
    const assets=byKind('expense','approved').filter(row=>row.classification==='asset');
    const refunds=byKind('refund','confirmed'),supplierReturns=byKind('supplier-return','confirmed'),adjustments=byKind('adjustment','confirmed');
    const refundSen=total(refunds,'totalSen'),restockCostSen=total(refunds,'restockCostSen');
    const supplierReturnLossSen=total(supplierReturns,'originalCostSen')-total(supplierReturns,'totalSen');
    const depreciationSen=total(adjustments.filter(row=>row.type==='depreciation'),'totalSen'),taxSen=total(adjustments.filter(row=>row.type==='tax'),'totalSen');
    const cogs=total(sales,'costSen')-restockCostSen;
    const direct=total(sales,'directSen');
    const revenue=total(sales,'totalSen')-refundSen;
    const spending=total(expenses,'totalSen');
    if (want('profit')) sheets['Profit and loss']=[
      ['Description','MYR / count'],
      ['Registered sales before returns',money(total(sales,'totalSen'))],['Customer refunds',money(refundSen)],['Revenue after refunds',money(revenue)],
      ['Cost returned to stock',money(restockCostSen)],['Cost of goods sold',money(cogs)],['Gross profit',money(revenue-cogs)],
      ['Direct sale costs',money(direct)],['Approved operating expenses',money(spending)],
      ['Supplier return losses',money(supplierReturnLossSen)],['Recorded book depreciation',money(depreciationSen)],
      ['Net operating profit',money(revenue-cogs-direct-spending-supplierReturnLossSen-depreciationSen)],['Recorded tax expense adjustments',money(taxSen)],
      ['Profit after recorded tax adjustments',money(revenue-cogs-direct-spending-supplierReturnLossSen-depreciationSen-taxSen)],['Registered sales count',sales.length],
      ['Duplicate postings excluded',audit.duplicates],['Conflicting postings held for review',audit.conflicts],['Unapproved or unconfirmed postings excluded',audit.excluded],
      ['Pending expense count',byKind('expense','pending').length],
      ['Basis','Registered sales, confirmed refunds and approved operating expenses; recorded book depreciation and tax expense adjustments.']
    ];
    if (want('expenses')) sheets['Expenses']=[
      ['Date','Payee','Reference','Amount MYR','Bank matched MYR','Document ID'],
      ...expenses.map(row=>[row.date,row.party,row.reference,money(row.totalSen),money(row.bankPaidSen),row.document?.id || ''])
    ];
    if (want('purchases')) sheets['Purchases']=[
      ['Date','Supplier','Invoice','Total MYR','Matched MYR','Evidence ID'],
      ...purchases.map(row=>[row.date,row.party,row.reference,money(row.totalSen),money(row.bankPaidSen),row.document?.id || ''])
    ];
    if (want('sales')) sheets['Sales']=[
      ['Date','Receipt','Revenue MYR','COGS MYR','Direct cost MYR','Net before overhead MYR','Bank matched MYR'],
      ...sales.map(row=>[row.date,row.reference,money(row.totalSen),money(row.costSen),money(row.directSen),
        money(row.totalSen-row.costSen-row.directSen),money(row.bankPaidSen)])
    ];
    if(want('sales')||want('profit'))sheets['Customer refunds']=[['Date','Refund reference','Original sale','Amount MYR','Cost returned to stock MYR','Evidence ID'],...refunds.map(row=>[row.date,row.reference,row.saleReference,money(row.totalSen),money(row.restockCostSen),row.document?.id||''])];
    if(want('purchases')||want('stock'))sheets['Supplier returns']=[['Date','Reference','Supplier','Settlement','Credit MYR','Stock cost MYR','Evidence ID'],...supplierReturns.map(row=>[row.date,row.reference,row.party,row.settlement,money(row.totalSen),money(row.originalCostSen),row.document?.id||''])];
    if(want('profit'))sheets['Adjustments']=[['Date','Type','Reference','Asset','Amount MYR','Evidence ID'],...adjustments.map(row=>[row.date,row.type,row.reference,row.assetName,money(row.totalSen),row.document?.id||''])];
    if (want('stock')) sheets['Stock purchased']=[
      ['Purchase date','Supplier','Invoice','SKU','Serial','Received qty','Current available qty','Unit cost MYR'],
      ...byKind('stock').map(row=>[row.date,row.party,row.reference,row.sku,row.serial,row.quantity,row.available,money(row.unitCostSen)])
    ];
    if (want('warranty')) sheets['Warranty']=[
      ['Sale date','Expires','SKU','Serial','Receipt','Supplier','Supplier invoice','Status','RMA'],
      ...byKind('warranty').map(row=>[row.date,row.expires,row.sku,row.serial,row.reference,row.supplier,row.supplierReference,row.status,row.rmaReference || ''])
    ];
    if (want('assets')) sheets['Assets']=[
      ['Purchase date','Payee','Reference','Asset cost MYR','Evidence ID'],
      ...assets.map(row=>[row.date,row.party,row.reference,money(row.totalSen),row.document?.id || ''])
    ];
    if (want('assets')) {
      const records=await db.collection('azBusinessErpRecords').where('kind','==','asset').limit(5001).get();
      if(records.size>5000)throw fail('Asset register exceeds report size limit.',413);
      const inventory=records.docs.map(doc=>store.unpack(doc.data().data,doc.id)).filter(row=>row.date>=range.from&&row.date<=range.to);
      sheets['Asset register']=[['Asset ID','Name','Category','Brand','Model','Serial','Purchase date','Purchase cost MYR','Supplier','Warranty expiry','Location','Condition','Status','Document ID','Expense ID'],
        ...inventory.map(row=>[row.reference,row.name,row.category,row.brand,row.model,row.serial,row.date,money(row.purchaseCostSen),row.supplier,row.warrantyExpiry,row.location,row.condition,row.status,row.document?.id || '',row.expenseId])];
    }
    if (want('bank')) {
      try {
        const bank=await makeService(db,secret).report(range.key);
        const r=bank.reconciliation;
        sheets['Bank summary']=[['Description','MYR / count'],
          ['Opening book bank balance',money(r.openingBankSen)],['Closing book bank balance',money(r.closingBookSen)],
          ['Statement ending bank balance',money(r.bankClosingSen)],['Unreconciled difference',money(r.differenceSen)],
          ['Reconciled transactions',r.reconciled],['Transactions needing review',r.needsReview],['Repeated full matches in suspense',r.repeatedSales||0],['Repeated bank rows excluded',r.duplicateEntries||0]];
      } catch (error) {
        if (error.statusCode!==400 || kind==='bank') throw error;
        sheets['Bank summary']=[['Description','Status'],['Bank reconciliation',error.message]];
      }
      sheets['Bank allocations']=[['Bank date','Reference','Direction','Amount MYR','Status','Document references'],
        ...byKind('allocation').map(row=>[row.date,row.reference,row.direction,money(row.totalSen),row.status || 'confirmed',
          row.lines.map(line=>line.reference+' ('+money(line.amountSen)+')').join(', ')])];
    }
  }
  if (want('tax')) {
    const output=[['Document date','Title','Supplier','Reference','Amount','Currency','Document ID']];
    for await (const {id,row} of selectedDocuments(db,{folder:'tax',from:range.from,to:range.to})) {
      if (output.length>5000) throw fail('Choose a shorter period for tax supporting documents.',413);
      output.push([dateOf(row),row.title,row.receipt?.supplier || '',row.receipt?.reference || '',row.receipt?.amount || '',row.receipt?.currency || '',id]);
    }
    sheets['Tax documents']=output;
  }
  const summary=[['AZOBSS ENTERPRISE',reportNames[kind]],['Period',range.from+' to '+range.to],['Currency','MYR'],
    ['Coverage','Approved/registered business records. Stock availability and warranty status reflect the current record.'],
    ['Tax documents','Supporting records only. Tax eligibility requires separate assessment.']];
  return {title:reportNames[kind],range,sheets:{Summary:summary,...sheets}};
}

async function formatReport(report,format) {
  const filename='AZOBSS-business-report-'+report.range.key+'.'+format;
  if (format==='csv') {
    return {filename,type:'text/csv; charset=utf-8',body:Buffer.from('\uFEFF'+Object.entries(report.sheets)
      .flatMap(([name,rows])=>[[name],...rows,[]]).map(row=>row.map(csvCell).join(',')).join('\r\n'))};
  }
  if (format==='xlsx') {
    const workbook=new (require('exceljs').Workbook)();
    for (const [name,rows] of Object.entries(report.sheets)) {
      const sheet=workbook.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});
      rows.forEach(values=>sheet.addRow(values));
      sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
      sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF15314E'}};
      sheet.columns.forEach(column=>{column.width=26;});
    }
    return {filename,type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',body:Buffer.from(await workbook.xlsx.writeBuffer())};
  }
  if (format!=='pdf') throw fail('Choose PDF, CSV or XLSX.');
  const PDFDocument=require('pdfkit');
  const pdf=new PDFDocument({size:'A4',margin:38,info:{Title:report.title}});
  const chunks=[];
  const ready=new Promise((resolve,reject)=>{
    pdf.on('data',chunk=>chunks.push(chunk));
    pdf.on('end',()=>resolve(Buffer.concat(chunks)));
    pdf.on('error',reject);
  });
  pdf.font('Helvetica-Bold').fontSize(18).fillColor('#15314e').text('AZOBSS | '+report.title);
  pdf.font('Helvetica').fontSize(10).text(report.range.from+' to '+report.range.to+'  |  MYR').moveDown();
  for (const [name,rows] of Object.entries(report.sheets)) {
    if (pdf.y>660) pdf.addPage();
    pdf.font('Helvetica-Bold').fontSize(13).text(name).moveDown(.4);
    const columns=rows[0] || [];
    for (const row of rows.slice(1)) {
      if (pdf.y>700) pdf.addPage();
      pdf.font('Helvetica').fontSize(9).fillColor('#24374a').text(row.map((item,index)=>
        item===undefined || item===''?'':columns[index]+': '+item).filter(Boolean).join('  |  ')).moveDown(.35);
    }
    pdf.moveDown(.6);
  }
  pdf.end();
  return {filename,type:'application/pdf',body:await ready};
}

module.exports={buildReport,formatReport};
