(function () {
  'use strict';

  const panel=document.getElementById('finance-operations');
  if (!panel) return;
  const $=selector=>panel.querySelector(selector);
  const view=$('[data-ops-view]');
  const work=$('[data-ops-work]');
  const records=$('[data-ops-records]');
  const status=$('[data-ops-status]');
  const more=$('[data-ops-next]');
  const api='https://azobss-backend.onrender.com/api/admin/finance/operations/';
  const myr=new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR'});
  const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kuala_Lumpur'}).format(new Date());
  const format=sen=>myr.format(sen/100);
  const formValues=form=>Object.fromEntries(new FormData(form));
  const amount=label=>'<label>'+label+' (RM)<input name="amount" type="number" min="0.01" step="0.01" required></label>';
  const evidence='<label>Document Manager ID <small>Optional</small><input name="documentId" maxlength="36"></label>';
  const memo='<label>Notes <small>Optional</small><input name="notes" maxlength="600"></label>';
  const date='<label>Date<input name="date" type="date" required></label>';
  let generation=0;
  let cursor;

  function node(tag,label) {
    const result=document.createElement(tag);
    if (label!==undefined) result.textContent=label;
    return result;
  }

  function button(label,action) {
    const result=node('button',label);
    result.type='button';
    result.className='btn gray';
    result.addEventListener('click',()=> run(result,action));
    return result;
  }

  function show(message,error=false) {
    status.textContent=message;
    status.dataset.error=String(error);
  }

  async function run(control,action) {
    const page=generation;
    control.disabled=true;
    show('');
    try { await action(page); }
    catch (error) { if (page===generation) show(error.message,true); }
    finally { control.disabled=false; }
  }

  function request(path,query={},input) {
    const search=new URLSearchParams(query).toString();
    const options=input ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)} : undefined;
    return window.azAdminFetchJson(api+path+(search?'?'+search:''),options);
  }

  function makeForm(heading,fields,label,action) {
    const form=node('form');
    form.className='finance-ops-form';
    form.append(node('h4',heading));
    const inputs=node('div');
    inputs.className='finance-ops-fields';
    inputs.innerHTML=fields;
    form.append(inputs);
    const submit=node('button',label);
    submit.className='btn';
    form.append(submit);
    form.addEventListener('submit',event=>{
      event.preventDefault();
      run(submit,page=>action(form,page));
    });
    work.append(form);
    return form;
  }

  function rowSet(form,heading,fields) {
    const list=node('fieldset');
    list.className='finance-ops-lines';
    list.append(node('legend',heading));
    function add(values={}) {
      const line=node('div');
      line.className='finance-ops-fields';
      line.innerHTML=fields;
      for (const field of line.querySelectorAll('input')) {
        if(values[field.dataset.line]!==undefined){if(field.type==='checkbox')field.checked=values[field.dataset.line]===true;else field.value=values[field.dataset.line];}
      }
      line.append(button('Remove line',()=>line.remove()));
      list.insertBefore(line,addLine);
    }
    const addLine=button('Add line',()=>add());
    list.append(addLine);
    form.insertBefore(list,form.lastElementChild);
    return {add,clear:()=>list.querySelectorAll('.finance-ops-fields').forEach(line=>line.remove()),
      values:()=>[...list.querySelectorAll('.finance-ops-fields')].map(line=>Object.fromEntries(
        [...line.querySelectorAll('[data-line]')].map(input=>[input.dataset.line,input.type==='checkbox'?input.checked:input.value])
      ))};
  }

  async function submit(path,form,extra,page) {
    const input={...formValues(form),...extra};
    const signature=JSON.stringify(input);
    if (form.dataset.signature!==signature) {
      form.dataset.signature=signature;
      form.dataset.requestId=crypto.randomUUID();
    }
    await request(path,{}, {...input,requestId:form.dataset.requestId});
    if (page!==generation) return;
    form.reset();
    if (form.elements.date) form.elements.date.value=today();
    delete form.dataset.signature;
    await loadRecords(page);
    if (page===generation) show('Record saved.');
  }

  function purchase(documentId) {
    const form=makeForm('Record supplier purchase',date+
      '<label>Supplier<input name="party" maxlength="180" required></label>'+
      '<label>Supplier invoice number<input name="reference" maxlength="180" required></label>'+
      evidence+memo,'Save for approval',async (form,page)=>{
        await submit('purchase',form,{lines:lines.values()},page);
        if (page===generation) { lines.clear(); lines.add(); }
      });
    form.elements.date.value=today();
    const lines=rowSet(form,'Items received',
      '<label>Item or SKU<input data-line="sku" maxlength="180" required></label>'+
      '<label>Qty<input data-line="quantity" type="number" min="1" max="10000" value="1" required></label>'+
      '<label>Unit cost (RM)<input data-line="unitCost" type="number" min="0" step="0.01" required></label>'+
      '<label>Serial number<input data-line="serial" maxlength="120"></label>'+
      '<label>Supplier warranty (months)<input data-line="warrantyMonths" type="number" min="0" max="120" value="0"></label>');
    lines.add();
    const fromReceipt=button('Load reviewed receipt',async page=>{
      const id=form.elements.documentId.value.trim();
      if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Enter a Document Manager ID first.');
      const result=await window.azAdminFetchJson('https://azobss-backend.onrender.com/api/admin/document-manager/'+encodeURIComponent(id)+'/receipt');
      if(page!==generation)return;
      const receipt=result.receipt;
      if(!receipt)throw Error('Review OCR and save receipt details in Document Manager first.');
      form.elements.party.value=receipt.supplier||'';
      form.elements.reference.value=receipt.reference||'';
      form.elements.date.value=receipt.date||'';
      const items=receipt.details?.items||[];
      lines.clear();
      for(const item of items){
        const months=/^(\d{1,3})\s*(?:months?|bulan)$/i.exec(item.warranty||'');
        lines.add({sku:item.sku||item.name||'',quantity:item.quantity||'',unitCost:item.unitPrice||'',serial:item.serial||'',
          warrantyMonths:months&&Number(months[1])<=120?Number(months[1]):''});
      }
      if(!items.length)lines.add({sku:'',quantity:'',unitCost:'',warrantyMonths:''});
      show('Reviewed receipt loaded. Check every item, quantity and unit cost before saving for approval.');
    });
    form.insertBefore(fromReceipt,form.lastElementChild);
    if(typeof documentId==='string'){form.elements.documentId.value=documentId;fromReceipt.click();}
  }

  function expense() {
    const form=makeForm('Record expense',date+
      '<label>Payee<input name="party" maxlength="180" required></label>'+
      '<label>Reference<input name="reference" maxlength="180"></label>'+amount('Amount')+
      '<label>Classification<select name="classification"><option value="operating">Operating expense</option>'+
      '<option value="asset">Capital asset</option><option value="transfer">Transfer</option>'+
      '<option value="personal">Personal or owner withdrawal</option></select></label>'+evidence+memo,
      'Save for approval',(form,page)=>submit('expense',form,{},page));
    form.elements.date.value=today();
  }

  function sale(lot) {
    const form=makeForm('Register paid sale and issue stock',
      '<label>Receipt number or ID<input name="reference" maxlength="180" required></label>'+
      '<label class="finance-ops-check"><input name="useReceiptCost" type="checkbox">Use product cost already recorded on the receipt if no lots are selected</label>',
      'Register sale',async (form,page)=>{
        const {receipt}=await request('receipt',{reference:form.elements.reference.value.trim()});
        if (page!==generation) return;
        await submit('sale',form,{receiptId:receipt.id,lines:lines.values(),useReceiptCost:form.elements.useReceiptCost.checked},page);
        if (page===generation) lines.clear();
      });
    const lines=rowSet(form,'Stock lots issued',
      '<label>Stock lot ID<input data-line="id" maxlength="64" required></label>'+
      '<label>Qty<input data-line="quantity" type="number" min="1" max="10000" value="1" required></label>');
    if (lot) lines.add({id:lot.id});
  }

  function warranty(sold) {
    const form=makeForm('Register customer warranty',
      '<label>Registered sale ID<input name="saleId" maxlength="64" required></label>'+
      '<label>Issued stock lot ID<input name="lotId" maxlength="64" required></label>'+
      '<label>Sold unit number<input name="unit" type="number" min="1" value="1" required></label>'+
      '<label>Warranty (months)<input name="months" type="number" min="1" max="120" required></label>'+evidence,
      'Register warranty',(form,page)=>submit('warranty',form,{},page));
    if (sold) {
      form.elements.saleId.value=sold.saleId;
      form.elements.lotId.value=sold.lotId;
    }
  }
  function refund(sale){
    const form=makeForm('Record customer refund and optional returned units',date+
      '<label>Registered sale ID<input name="saleId" maxlength="64" required></label>'+
      '<label>Refund reference<input name="reference" maxlength="180" required></label>'+amount('Actual refunded amount')+
      '<label>Reason<input name="reason" maxlength="600" required></label>'+evidence,
      'Record confirmed refund',async(form,page)=>{await submit('refund',form,{lines:lines.values()},page);if(page===generation)lines.clear();});
    form.elements.date.value=today();if(sale?.id)form.elements.saleId.value=sale.id;
    const lines=rowSet(form,'Returned units (optional; one row per sold unit)',
      '<label>Original stock lot ID<input data-line="lotId" maxlength="64" required></label>'+
      '<label>Sold unit number<input data-line="unit" type="number" min="1" max="10000" value="1" required></label>'+
      '<label class="finance-ops-check"><input type="checkbox" data-line="restock">Resellable; return to available stock</label>');
    work.append(node('p','Record the refund after payment has been confirmed. This action updates the ledger and stock records.'));
  }
  function supplierReturn(purchase){
    const form=makeForm('Return available stock to supplier',date+
      '<label>Approved purchase ID<input name="purchaseId" maxlength="64" required></label>'+
      '<label>Supplier credit / refund reference<input name="reference" maxlength="180" required></label>'+
      '<label>Settlement<select name="settlement"><option value="credit">Credit against outstanding payable</option><option value="cash">Confirmed cash refund</option></select></label>'+
      amount('Supplier credit amount')+'<label>Reason<input name="reason" maxlength="600" required></label>'+evidence,
      'Record supplier return',async(form,page)=>{await submit('supplier-return',form,{lines:lines.values()},page);if(page===generation){lines.clear();lines.add();}});
    form.elements.date.value=today();if(purchase?.id)form.elements.purchaseId.value=purchase.id;
    const lines=rowSet(form,'Returned stock lots',
      '<label>Stock lot ID<input data-line="lotId" maxlength="64" required></label><label>Qty<input data-line="quantity" type="number" min="1" value="1" required></label>');
    lines.add();
  }
  function adjustment(){
    const form=makeForm('Record reviewed accounting adjustment',date+
      '<label>Type<select name="type"><option value="depreciation">Book depreciation</option><option value="tax">Tax expense adjustment</option></select></label>'+
      '<label>Business asset record ID (depreciation)<input name="assetId" maxlength="64"></label>'+
      '<label>Reference<input name="reference" maxlength="180" required></label>'+amount('Approved adjustment')+
      '<label>Reason / calculation reference<input name="reason" maxlength="600" required></label>'+evidence,
      'Record adjustment',(form,page)=>submit('adjustment',form,{},page));
    form.elements.date.value=today();
  }

  function editWarranty(row) {
    const next={active:['reported'],reported:['in-service','resolved','rejected'],
      'in-service':['resolved','rejected'],resolved:['reported'],rejected:['reported']};
    work.replaceChildren();
    const form=makeForm('Update warranty · '+row.sku,
      '<label>Status<select name="status"></select></label>'+
      '<label>RMA reference<input name="reference" maxlength="180"></label>'+
      '<label>Claim note<input name="notes" maxlength="600" required></label>',
      'Save warranty status',async (form,page)=>{
        await submit('warranty-status',form,{id:row.id},page);
        if (page===generation) { work.replaceChildren(); warranty(); }
      });
    for (const value of next[row.status] || []) form.elements.status.add(new Option(value,value));
    form.elements.reference.value=row.rmaReference || '';
    form.scrollIntoView({block:'nearest'});
  }

  function allocation(bankId) {
    const form=makeForm('Match imported bank transaction',
      '<label>Bank transaction ID<input name="bankId" maxlength="64" required></label>',
      'Confirm allocation',async (form,page)=>{
        if (!lines.values().length) throw Error('Add an allocation line first.');
        await submit('allocation',form,{bankId:form.elements.bankId.value.trim(),lines:lines.values()},page);
        if (page===generation) { lines.clear(); matches.replaceChildren(); }
      });
    const matches=node('div');
    matches.className='finance-ops-matches';
    const lookup=button('Find matching records',async page=>{
      if (!form.elements.bankId.reportValidity()) return;
      const result=await request('bank',{id:form.elements.bankId.value.trim()});
      if (page!==generation) return;
      const {entry}=result;
      matches.replaceChildren(node('p',[entry.date,entry.reference || entry.description,
        format(entry.amountSen),format(entry.availableSen)+' available'].filter(Boolean).join(' · ')));
      for (const match of result.matches) {
        const name=[match.reference || match.party,match.date,format(match.remainingSen)].filter(Boolean).join(' · ');
        const add=button('Use '+name,()=>lines.add({id:match.id,amount:(Math.min(entry.availableSen,match.remainingSen)/100).toFixed(2)}));
        matches.append(add);
      }
      if (!result.matches.length) matches.append(node('p','No close matches. Add a line with a record ID to match it manually.'));
    });
    form.insertBefore(lookup,form.lastElementChild);
    form.insertBefore(matches,form.lastElementChild);
    const lines=rowSet(form,'Allocations',
      '<label>Purchase, expense or sale ID<input data-line="id" maxlength="64" required></label>'+
      '<label>Amount (RM)<input data-line="amount" type="number" min="0.01" step="0.01" required></label>');
    if (bankId) {
      form.elements.bankId.value=bankId;
      lookup.click();
    }
  }

  function reverseAllocation(row) {
    work.replaceChildren();
    const form=makeForm('Reverse allocation · '+(row.reference || format(row.totalSen)),
      '<label>Reason<input name="reason" maxlength="600" required></label>',
      'Reverse allocation',async (form,page)=>{
        await submit('allocation-void',form,{id:row.id},page);
        if (page===generation) { work.replaceChildren(); allocation(); }
      });
    form.elements.reason.focus();
  }

  function profit() {
    const output=node('dl');
    output.className='finance-ops-profit';
    const form=makeForm('Operating profit review',
      '<label>Month or year<input name="period" pattern="[0-9]{4}(-[0-9]{2})?" placeholder="YYYY-MM" required></label>',
      'Review period',async (form,page)=>{
        const {report}=await request('profit',{period:form.elements.period.value});
        if (page!==generation) return;
        output.replaceChildren();
        const metrics=[
          ['Duplicate postings excluded',report.audit?.duplicates??'–'],['Conflicts held for review',report.audit?.conflicts??'–'],['Unapproved or unconfirmed postings excluded',report.audit?.excluded??'–'],
          ['Registered sales ('+report.salesCount+')',format(report.revenueSen)],
          ['Cost of goods sold',format(report.cogsSen)],['Gross profit',format(report.grossSen)],
          ['Direct sale costs',format(report.directSen)],
          ['Approved operating expenses ('+report.expenseCount+')',format(report.operatingSen)],
          ['Customer refunds',format(report.refundSen||0)],['Cost returned to stock',format(report.restockCostSen||0)],
          ['Supplier return losses',format(report.supplierReturnLossSen||0)],['Recorded book depreciation',format(report.depreciationSen||0)],
          ['Net operating profit',format(report.netSen)],
          ['Recorded tax adjustments',format(report.taxSen||0)],['Profit after recorded tax adjustments',format(report.afterTaxSen??report.netSen)],
          ['Expenses awaiting approval',String(report.pendingExpenseCount)]
        ];
        for (const [label,value] of metrics) output.append(node('dt',label),node('dd',value));
      });
    form.elements.period.value=today().slice(0,7);
    work.append(node('p','Includes registered paid sales and approved operating expenses for the period.'),output);
  }

  function recordCard(row) {
    const card=node('article');
    const heading=[row.reference || row.sku || row.party || 'Bank allocation',
      row.party && row.reference ? row.party : '',row.date,row.status].filter(Boolean).join(' · ');
    card.append(node('h4',heading));
    const details=[];
    if (Number.isFinite(row.totalSen)) details.push(format(row.totalSen));
    if(Number.isFinite(row.bankPaidSen)&&!(row.kind==='supplier-return'&&row.settlement==='credit'))details.push(format(row.bankPaidSen)+' matched',format(Math.max(0,row.totalSen-(row.supplierCreditSen||0)-row.bankPaidSen))+' outstanding');
    if(row.kind==='supplier-return')details.push(row.settlement==='credit'?'Supplier credit against payable':'Cash refund');
    if(row.kind==='adjustment')details.push(row.type,row.assetName||'');
    if(row.reason)details.push(row.reason);
    if (row.kind==='stock') details.push(row.sku,row.available+' available',format(row.unitCostSen)+' per unit');
    if (row.classification) details.push(row.classification);
    if (row.serial) details.push('Serial '+row.serial);
    if (row.supplierWarrantyUntil) details.push('Supplier warranty through '+row.supplierWarrantyUntil);
    if (row.expires) details.push('Customer warranty through '+row.expires);
    if (row.supplierReference) details.push(row.supplier+' · '+row.supplierReference);
    if (row.rmaReference) details.push('RMA '+row.rmaReference);
    if (details.length) card.append(node('p',details.join(' · ')));
    for (const value of [row.claimNote,row.notes,row.reason]) if (value) card.append(node('p',value));
    if (row.items?.length || row.lines?.length) {
      const itemList=node('ul');
      for (const item of row.items || row.lines) {
        const label=item.sku ? item.quantity+' × '+item.sku+' · '+format(item.unitCostSen)+' each' :
          (item.reference || item.kind)+' · '+format(item.amountSen);
        const line=node('li',label);
        if (row.kind==='sale') line.append(button('Register warranty',()=>{
          switchView('warranty',{saleId:row.id,lotId:item.lotId});
        }));
        itemList.append(line);
      }
      card.append(itemList);
    }
    const code=node('input');
    code.readOnly=true;
    code.value=row.id;
    code.setAttribute('aria-label','Record ID');
    code.addEventListener('focus',()=>code.select());
    const actions=node('div');
    actions.className='finance-ops-toolbar';
    actions.append(code,button('Copy ID',async ()=>{
      code.select();
      await navigator.clipboard.writeText(row.id);
      show('Record ID copied.');
    }));
    if (row.document) actions.append(button(row.document.title || 'Open linked document',async ()=>{
      if (!window.azDocumentManager?.openById) throw Error('Document Manager is still loading.');
      await window.azDocumentManager.openById(row.document.id);
    }));
    if (row.status==='pending') {
      for (const [label,next] of [['Approve','approved'],['Reject','rejected']]) {
        actions.append(button(label,async page=>{
          await request('review',{}, {id:row.id,status:next});
          if (page!==generation) return;
          await loadRecords(page);
          if (page===generation) show(label==='Approve'?'Record approved.':'Record rejected.');
        }));
      }
    }
    if (row.kind==='stock' && row.available>0) actions.append(button('Issue to sale',()=>switchView('sale',row)));
    if (row.kind==='warranty'&&row.status!=='returned') actions.append(button('Update RMA',()=>editWarranty(row)));
    if(row.kind==='sale')actions.append(button('Record refund / return',()=>switchView('refund',row)));
    if(row.kind==='purchase'&&row.status==='approved')actions.append(button('Return stock',()=>switchView('supplier-return',row)));
    if (row.kind==='allocation' && row.status!=='voided') actions.append(button('Reverse allocation',()=>reverseAllocation(row)));
    card.append(actions);
    return card;
  }

  async function loadRecords(page,after) {
    const kind=view.value;
    if (kind==='profit') return;
    const result=await request('records',{kind,...(after?{after}:{})});
    if (page!==generation) return;
    records.replaceChildren(...(result.records.length?result.records.map(recordCard):[node('p','No records yet.')]));
    cursor=result.next;
    more.hidden=!cursor;
  }

  function switchView(kind,value) {
    view.value=kind;
    const page=++generation;
    work.replaceChildren();
    records.replaceChildren();
    more.hidden=true;
    show('');
    const forms={purchase,expense,sale,warranty,allocation,profit,refund,'supplier-return':supplierReturn,adjustment};
    if (kind!=='stock') forms[kind](value);
    return loadRecords(page).catch(error=>{ if (page===generation) show(error.message,true); });
  }

  panel.addEventListener('toggle',()=>{ if (panel.open && !work.childNodes.length) switchView(view.value); });
  view.addEventListener('change',()=>switchView(view.value));
  $('[data-ops-reload]').addEventListener('click',event=>run(event.currentTarget,page=>loadRecords(page)));
  more.addEventListener('click',()=>run(more,page=>loadRecords(page,cursor)));
  window.azFinanceOperations={
    openPurchase(id) {
      panel.open=true;
      switchView('purchase',id);
      panel.scrollIntoView({block:'nearest'});
    },
    openBank(id) {
      panel.open=true;
      switchView('allocation',id);
      panel.scrollIntoView({block:'nearest'});
    },
    reset() {
      ++generation;
      panel.open=false;
      view.value='purchase';
      records.replaceChildren();
      work.replaceChildren();
      more.hidden=true;
      show('');
    }
  };
})();
