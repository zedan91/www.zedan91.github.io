(() => {
  'use strict';
  const panel=document.getElementById('dm-erp-panel');
  if (!panel) return;
  const $=selector=>panel.querySelector(selector);
  const view=$('[data-erp-view]'),work=$('[data-erp-work]'),records=$('[data-erp-records]');
  const status=$('[data-erp-status]'),next=$('[data-erp-next]');
  const api='https://azobss-backend.onrender.com/api/admin/document-manager';
  const myr=new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR'});
  const date=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kuala_Lumpur'}).format(new Date());
  const money=value=>myr.format(Number(value || 0)/100);
  const values=form=>Object.fromEntries(new FormData(form));
  const body=value=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
  const call=(action,value)=>window.azAdminFetchJson(api+'/erp/'+action,value?body(value):{});
  let generation=0,cursor='',settings={},gmailPage='';
  const node=(tag,label)=>{
    const result=document.createElement(tag);
    if (label!==undefined) result.textContent=label;
    return result;
  };
  function say(text,error=false) {status.textContent=text;status.dataset.error=String(error);}
  async function run(control,action) {
    const page=generation;
    control.disabled=true;say('');
    try {await action(page);}
    catch (error) {if (page===generation) say(error.message,true);}
    finally {control.disabled=false;}
  }
  function button(label,action) {
    const result=node('button',label);
    result.type='button';result.className='btn gray';
    result.addEventListener('click',()=>run(result,action));
    return result;
  }
  function field(label,name,attrs='') {return '<label>'+label+'<input name="'+name+'" '+attrs+'></label>';}
  function makeForm(title,fields,label,handler) {
    const form=node('form');form.append(node('h4',title));
    const group=node('div');group.className='dm-erp-fields';group.innerHTML=fields;form.append(group);
    const submit=node('button',label);submit.className='btn';form.append(submit);
    form.addEventListener('submit',event=>{event.preventDefault();run(submit,page=>handler(form,page));});
    work.append(form);return form;
  }
  function lineSet(form,heading,markup) {
    const fieldset=node('fieldset');fieldset.append(node('legend',heading));
    const add=button('Add line',()=>append());
    fieldset.append(add);form.insertBefore(fieldset,form.lastElementChild);
    function append(data={}) {
      const line=node('div');line.className='dm-erp-fields';line.innerHTML=markup;
      for (const input of line.querySelectorAll('[data-line]')) if (data[input.dataset.line]!==undefined) input.value=data[input.dataset.line];
      line.append(button('Remove',()=>line.remove()));fieldset.insertBefore(line,add);
    }
    return {append,values:()=>[...fieldset.querySelectorAll('.dm-erp-fields')].map(row=>
      Object.fromEntries([...row.querySelectorAll('[data-line]')].map(input=>[input.dataset.line,input.value])))};
  }
  async function download(action,input,filename,page) {
    const token=await window.azAdminAuthHeaders?.();
    if (!token?.Authorization) throw Error('Administrator sign-in required.');
    const response=await fetch(api+'/erp/'+action,{...body(input),headers:{...body(input).headers,...token},credentials:'omit'});
    if (!response.ok) throw Error((await response.json().catch(()=>({}))).error || 'Download failed.');
    const blob=await response.blob();
    if (page!==generation) return;
    const url=URL.createObjectURL(blob),link=node('a');link.href=url;link.download=filename;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);say('Download complete.');
  }
  async function save(action,input,page) {
    const result=await call(action,input);
    if (page!==generation) return null;
    await loadRecords(page);
    if (page===generation) say('Record saved.');
    return result.record;
  }
  function dataLine(label,key,attrs='') {return '<label>'+label+'<input data-line="'+key+'" '+attrs+'></label>';}
  function copyId(card,id) {
    const code=node('input');code.readOnly=true;code.value=id;code.setAttribute('aria-label','Record ID');
    code.addEventListener('focus',()=>code.select());card.append(code,button('Copy ID',async()=>{await navigator.clipboard.writeText(id);say('Record ID copied.');}));
  }
  function actions(card){const group=node('div');group.className='dm-erp-actions';card.append(group);return group;}
  function detail(card,text){if(text)card.append(node('p',text));}
  function openDocument(id) {return window.azDocumentManager?.openById(id);}

  function gmail() {
    if (!settings.gmailConfigured) {
      work.append(node('p','Gmail Not Configured. Set up a dedicated supplier label and read-only OAuth access.'));return;
    }
    const form=makeForm('Find attachments in the supplier label',field('Supplier email','sender','type="email"')+
      field('Days','days','type="number" min="1" max="90" value="30" required')+
      '<label>Target folder<select name="folder"><option value="supplier">Supplier Invoices &amp; Receipts</option><option value="expenses">Business Expenses &amp; Receipts</option><option value="tax">Tax &amp; Accounting</option><option value="other">Other Documents</option></select></label>',
      'Search supplier emails',async(form,page)=>{gmailPage='';await search(page);});
    const result=node('div');work.append(result);
    const more=button('Next emails',page=>search(page));more.hidden=true;work.append(more);
    async function search(page) {
      const data=await call('gmail/search',{...values(form),pageToken:gmailPage});
      if (page!==generation) return;
      result.replaceChildren();gmailPage=data.nextPageToken;more.hidden=!gmailPage;
      for (const email of data.messages) {
        const card=node('article');
        card.append(node('h4',email.subject || 'Supplier email'));
        detail(card,email.sender+' · '+(email.receivedAt?new Date(email.receivedAt).toLocaleDateString('en-MY'):''));
        for (const part of email.parts) {
          const row=actions(card);
          row.append(node('span',part.name+' · '+Math.round(part.size/1024)+' KB'),button('Import attachment',async page=>{
            const imported=await save('gmail/import',{messageId:email.id,partId:part.partId,folder:form.elements.folder.value},page);
            if (imported && page===generation) say(imported.status==='duplicate'?'Original already exists in Document Manager.':'Attachment imported.');
          }));
        }
        result.append(card);
      }
      if(!data.messages.length)result.append(node('p','No supported attachments found.'));
    }
  }
  function supplier(existing) {
    const form=makeForm('Supplier profile',field('Registered supplier name','name','required maxlength="180"')+
      field('Contact person','contact')+field('Email','email','type="email"')+field('Phone','phone')+
      field('Payment terms (days)','termsDays','type="number" min="0" max="365" value="0" required')+
      field('Notes','notes','maxlength="600"'),'Save supplier',async(form,page)=>{
        await save('supplier/save',{...values(form),...(existing?{revision:existing.revision}:{})},page);
      });
    if(existing)for(const input of form.elements) if(input.name && existing[input.name]!==undefined)input.value=existing[input.name];
  }
  function asset(existing) {
    const form=makeForm('Business asset register',field('Asset ID','reference','required maxlength="80"')+
      field('Asset name','name','required maxlength="180"')+field('Category','category','required maxlength="80"')+
      field('Brand','brand')+field('Model','model')+field('Serial number','serial')+field('Purchase date','date','type="date" required')+
      field('Purchase cost (RM)','purchaseCost','type="number" min="0" step="0.01" required')+field('Supplier','supplier')+
      field('Warranty expiry','warrantyExpiry','type="date"')+field('Location','location')+field('Condition','condition')+
      '<label>Status<select name="status"><option value="active">Active</option><option value="under-repair">Under repair</option><option value="disposed">Disposed</option><option value="archived">Archived</option></select></label>'+
      field('Supporting document ID','documentId','maxlength="36"')+field('Approved asset expense ID (optional)','expenseId','maxlength="64"')+field('Notes','notes','maxlength="500"'),
      'Save asset',async(form,page)=>{await save('asset/save',{...values(form),...(existing?{revision:existing.revision}:{})},page);});
    if(existing){for(const input of form.elements)if(input.name && existing[input.name]!==undefined)input.value=existing[input.name];
      form.elements.reference.readOnly=true;form.elements.documentId.value=existing.document?.id || '';form.elements.purchaseCost.value=(existing.purchaseCostSen/100).toFixed(2);}
    else form.elements.date.value=date();
  }
  function po() {
    const form=makeForm('Create purchase order',field('Supplier record ID','supplierId','required maxlength="64"')+
      field('Purchase order number','reference','required')+field('Order date','date','type="date" required')+
      field('Expected delivery','expectedDate','type="date"')+field('Supporting document ID','documentId','maxlength="36"')+
      field('Notes','notes'),'Save purchase order',async(form,page)=>{
        const data={...values(form),lines:lines.values()};
        const key=JSON.stringify(data);
        if(form.dataset.signature!==key){form.dataset.signature=key;form.dataset.requestId=crypto.randomUUID();}
        const row=await save('po/create',{...data,requestId:form.dataset.requestId},page);
        if(row){form.reset();form.elements.date.value=date();delete form.dataset.signature;}
      });
    form.elements.date.value=date();
    const lines=lineSet(form,'Order items',dataLine('Item or SKU','sku','required')+
      dataLine('Qty','quantity','type="number" min="1" value="1" required')+
      dataLine('Unit cost RM','unitCost','type="number" min="0" step=".01" required'));
    lines.append();
  }
  function receive(row) {
    work.replaceChildren();
    const form=makeForm('Match received order · '+row.reference,field('Approved purchase record ID','purchaseId','required maxlength="64"'),
      'Confirm received purchase',async(form,page)=>{
        await save('po/review',{id:row.id,status:'received',purchaseId:form.elements.purchaseId.value},page);
      });
    detail(form,'Use the approved purchase created in Business Finance. Its item quantities and unit costs must match.');
  }
  function reminder() {
    const form=makeForm('Create reminder',
      '<label>Type<select name="type"><option value="invoice-due">Invoice due</option><option value="warranty">Warranty</option><option value="rma">RMA</option><option value="license">Licence expiry</option><option value="agreement">Agreement expiry</option><option value="document-review">Document review</option><option value="backup">Backup</option></select></label>'+
      field('Title','title','required')+field('Due date','date','type="date" required')+field('Document Manager ID','documentId','maxlength="36"')+
      field('Notes','notes'),'Save reminder',async(form,page)=>{
        const data=values(form),key=JSON.stringify(data);
        if(form.dataset.signature!==key){form.dataset.signature=key;form.dataset.requestId=crypto.randomUUID();}
        if(await save('reminder/create',{...data,requestId:form.dataset.requestId},page)){form.reset();form.elements.date.value=date();delete form.dataset.signature;}
      });
    form.elements.date.value=date();
    work.append(button('View due reminders',async page=>{
      const result=await call('dashboard');
      if(page!==generation)return;
      reminders.replaceChildren(node('h4','Due within 30 days and open claims'));
      for(const row of result.warnings){detail(reminders,row.date+' · '+row.type+' · '+row.title+(Number.isFinite(row.outstandingSen)?' · '+money(row.outstandingSen):''));}
      if(!result.warnings.length)detail(reminders,'No upcoming reminders.');
    }));
    const reminders=node('div');work.append(reminders);
  }
  function invoice(existing) {
    detail(work,'MyInvois sandbox · '+(settings.myinvoisConfigured?'API configured':'API Not Configured')+
      ' · '+(settings.supplierConfigured?'Supplier profile configured':'Supplier profile Not Configured'));
    if(!settings.supplierConfigured)return;
    if(!existing){
      const group=actions(work);
      group.append(button('Prepare credit / debit / refund note',()=>{work.replaceChildren();noteForm();}),
        button('Prepare consolidated invoice',()=>{work.replaceChildren();consolidatedForm();}));
    }
    const form=makeForm('Prepare individual domestic MYR invoice',field('Paid invoice or receipt number','reference','required')+
      field('Buyer registered name','name','required')+field('Buyer TIN','tin','required')+
      '<label>Buyer ID type<select name="idType"><option>BRN</option><option>NRIC</option><option>PASSPORT</option><option>ARMY</option></select></label>'+
      field('Buyer ID number','idValue','required')+field('SST registration (NA if applicable)','sst','required')+
      field('Phone with +country code','phone','required')+field('Email (optional)','email','type="email"')+
      field('Registered address','address','required')+field('City','city','required')+field('Postcode','postcode','required maxlength="5"')+
      '<label>State code<select name="state"><option value="">Choose state</option>'+[
        'Johor','Kedah','Kelantan','Melaka','Negeri Sembilan','Pahang','Pulau Pinang','Perak','Perlis','Selangor','Terengganu','Sabah','Sarawak','Kuala Lumpur','Labuan','Putrajaya'
      ].map((name,index)=>'<option value="'+String(index+1).padStart(2,'0')+'">'+name+'</option>').join('')+'</select></label>'+
      field('Supporting document ID','documentId','maxlength="36"'),'Save sandbox draft',async(form,page)=>{
        const data=values(form);
        const result=await call('invoice/lookup',{reference:data.reference});
        if(page!==generation)return;
        const {reference,documentId,...buyer}=data;
        await save('invoice/draft',{receiptId:result.receipt.id,buyer,documentId,lines:lines.values(),
          ...(existing?{revision:existing.revision}:{})},page);
      });
    form.insertBefore(button('Check confirmed sale amount',async page=>{
      const result=await call('invoice/lookup',{reference:form.elements.reference.value});
      if(page===generation)say(result.receipt.document+' · '+money(result.receipt.amountSen));
    }),form.lastElementChild);
    const lines=lineSet(form,'Invoice lines — match the confirmed total',
      dataLine('Description','description','required')+dataLine('Classification code','classification','required maxlength="3"')+
      dataLine('Quantity','quantity','type="number" min="1" value="1" required')+
      dataLine('Unit price RM','unitPrice','type="number" min="0" step=".01" required')+
      '<label>Tax type<select data-line="taxType"><option value="">Choose tax type</option><option value="01">01 Sales tax</option><option value="02">02 Service tax</option><option value="03">03 Tourism tax</option><option value="04">04 High-value goods tax</option><option value="05">05 Low-value goods tax</option><option value="06">06 Not applicable</option><option value="E">E Exemption</option></select></label>'+
      dataLine('Tax rate %','taxRate','type="number" min="0" step=".01" required')+
      dataLine('Tax amount RM','taxAmount','type="number" min="0" step=".01" required')+dataLine('Exemption reason','exemption'));
    detail(form,'Choose applicable official classification and tax codes. Sandbox drafts use UBL invoice version 1.0.');
    if(existing){
      form.elements.reference.value=existing.receiptId;
      form.elements.documentId.value=existing.document?.id || '';
      for(const [key,value] of Object.entries(existing.buyer))if(form.elements[key])form.elements[key].value=value;
      for(const line of existing.lines.rows)lines.append({...line,unitPrice:(line.unitSen/100).toFixed(2),taxRate:line.percent,taxAmount:(line.taxSen/100).toFixed(2)});
    }else lines.append();
  }
  const taxChoices='<label>Tax type<select data-line="taxType"><option value="">Choose tax type</option><option value="01">01 Sales tax</option><option value="02">02 Service tax</option><option value="03">03 Tourism tax</option><option value="04">04 High-value goods tax</option><option value="05">05 Low-value goods tax</option><option value="06">06 Not applicable</option><option value="E">E Exemption</option></select></label>';
  function noteForm(existing){
    const form=makeForm('Prepare Sandbox adjustment note',
      '<label>Document type<select name="documentType"><option value="02">Credit note</option><option value="03">Debit note</option><option value="04">Refund note</option></select></label>'+
      field('Validated original Sandbox invoice record ID','originalInvoiceId','required maxlength="64"')+
      field('Unique note number','invoiceNo','required maxlength="50"')+field('Reviewed adjustment amount RM','amount','type="number" min=".01" step=".01" required')+
      field('Reason','reason','required maxlength="600"')+field('Confirmed Finance refund record ID (refund notes)','refundId','maxlength="64"')+
      field('Supporting document ID','documentId','maxlength="36"'),'Save Sandbox note draft',async(form,page)=>{
        await save('invoice/note-draft',{...values(form),lines:lines.values(),...(existing?.revision?{revision:existing.revision}:{})},page);
      });
    const lines=lineSet(form,'Adjustment lines',dataLine('Description','description','required')+
      dataLine('Classification code','classification','required maxlength="3"')+dataLine('Quantity','quantity','type="number" min="1" value="1" required')+
      dataLine('Unit price RM','unitPrice','type="number" min="0" step=".01" required')+taxChoices+
      dataLine('Tax rate %','taxRate','type="number" min="0" step=".01" required')+dataLine('Tax amount RM','taxAmount','type="number" min="0" step=".01" required')+dataLine('Exemption reason','exemption'));
    if(existing?.revision){
      for(const [key,value] of Object.entries(existing))if(form.elements[key]&&typeof value==='string')form.elements[key].value=value;
      form.elements.amount.value=(existing.totalSen/100).toFixed(2);form.elements.documentId.value=existing.document?.id||'';
      for(const item of existing.lines.rows)lines.append({...item,unitPrice:(item.unitSen/100).toFixed(2),taxRate:item.percent,taxAmount:(item.taxSen/100).toFixed(2)});
    }else{if(existing?.id)form.elements.originalInvoiceId.value=existing.id;lines.append();}
    detail(form,'Refund notes require the matching confirmed Finance refund. The validated original invoice supplies the buyer and reference.');
  }
  function consolidatedForm(existing){
    const form=makeForm('Prepare consolidated Sandbox invoice',
      field('Unique invoice number','invoiceNo','required maxlength="50"')+field('Receipt month','period','type="month" required')+
      field('Supporting document ID','documentId','maxlength="36"')+
      '<label class="dm-rename-choice"><input name="confirmEligibility" type="checkbox" required> I reviewed the eligibility of every receipt and confirmed no individual e-Invoice was requested or issued.</label>',
      'Save consolidated Sandbox draft',async(form,page)=>{
        const raw=values(form);
        await save('invoice/consolidated-draft',{invoiceNo:raw.invoiceNo,period:raw.period,documentId:raw.documentId,confirmEligibility:form.elements.confirmEligibility.checked,
          receipts:lines.values(),...(existing?.revision?{revision:existing.revision}:{})},page);
      });
    const lines=lineSet(form,'Eligible paid receipts — one line per receipt',
      dataLine('Paid receipt ID','receiptId','required maxlength="180"')+dataLine('Base amount RM','baseAmount','type="number" min="0" step=".01" required')+
      taxChoices+dataLine('Tax rate %','taxRate','type="number" min="0" step=".01" required')+dataLine('Tax amount RM','taxAmount','type="number" min="0" step=".01" required')+dataLine('Exemption reason','exemption'));
    if(existing?.revision){
      form.elements.invoiceNo.value=existing.invoiceNo;form.elements.period.value=existing.period;form.elements.documentId.value=existing.document?.id||'';
      existing.receipts.forEach((item,index)=>{const line=existing.lines.rows[index];lines.append({receiptId:item.receiptId,baseAmount:(line.baseSen/100).toFixed(2),
        taxType:line.taxType,taxRate:line.percent,taxAmount:(line.taxSen/100).toFixed(2),exemption:line.exemption});});
    }else{form.elements.period.value=date().slice(0,7);lines.append();}
    detail(form,'Class 004 and General Public buyer are applied by the backend. Confirm receipt eligibility and any applicable restrictions before authorising submission.');
  }
  function analytics() {
    const form=makeForm('Supplier and financial analytics',field('Month or year','period','required placeholder="YYYY-MM or YYYY" pattern="[0-9]{4}(-[0-9]{2})?"'),
      'Review period',async(form,page)=>{
        const {analytics}=await call('analytics',values(form));
        if(page!==generation)return;
        result.replaceChildren();
        if(analytics.audit)table(result,'Accounting checks',['Duplicates excluded','Conflicts held for review','Unapproved or unconfirmed'],[[analytics.audit.duplicates,analytics.audit.conflicts,analytics.audit.excluded]]);
        table(result,'Supplier spend and outstanding',['Supplier','Total','Outstanding','Overdue'],analytics.suppliers.map(row=>[row.supplier,money(row.totalSen),money(row.outstandingSen),money(row.overdueSen)]));
        table(result,'SKU purchasing costs',['Item','Quantity','Average','Latest'],analytics.products.map(row=>[row.sku,row.quantity,money(row.averageUnitSen),money(row.lastUnitSen)]));
        table(result,'Monthly operating profit',['Month','Net revenue','Gross','Refunds','Depreciation','Net','Tax recorded','After tax'],analytics.months.map(row=>[row.month,money(row.salesSen),money(row.grossSen),money(row.refundSen),money(row.depreciationSen),money(row.netSen),money(row.taxSen),money(row.afterTaxSen??row.netSen)]));
      });
    form.elements.period.value=date().slice(0,7);
    const buttons=actions(work);
    for(const format of ['PDF','CSV','XLSX'])buttons.append(button('Download '+format,page=>download('analytics',
      {...values(form),format:format.toLowerCase()},'AZOBSS-ERP-analytics.'+format.toLowerCase(),page)));
    const result=node('div');work.append(result);
  }
  function table(container,title,columns,rows) {
    container.append(node('h4',title));const wrap=node('div');wrap.className='dm-erp-table';
    const table=node('table');const head=node('tr');columns.forEach(label=>head.append(node('th',label)));table.append(head);
    for(const row of rows){const tr=node('tr');row.forEach(value=>tr.append(node('td',String(value ?? ''))));table.append(tr);}
    wrap.append(table);container.append(wrap);
  }
  function ocr() {
    const form=makeForm('Review a saved OCR receipt',field('Document Manager ID','id','required maxlength="36"'),
      'Review locally',async(form,page)=>review(false,page));
    if(settings.aiConfigured)form.insertBefore(button('Review with AI',page=>{
      if(window.confirm('Send the saved OCR text to the configured AI provider for review?'))return review(true,page);
    }),form.lastElementChild);
    else detail(form,'AI provider Not Configured. Local extracted-text checks are available.');
    if(settings.aiUsage)detail(form,'Monthly AI OCR reviews: '+settings.aiUsage.used+' / '+settings.aiUsage.limit);
    const result=node('div');work.append(result);
    async function review(ai,page){
      const data=await call('ocr',{...values(form),ai});if(page!==generation)return;
      result.replaceChildren();
      table(result,'Receipt checks',['Field','Saved value','Extracted value'],Object.keys(data.saved).map(key=>[key,data.saved[key],data.extracted[key]]));
      for(const warning of data.warnings)detail(result,warning);
      for(const line of data.evidence)detail(result,line);
      if(data.ai){
        table(result,'AI candidates — review against original',['Field','Candidate','Evidence'],Object.entries(data.ai.suggestions).map(([key,row])=>[key,row.value,row.evidence]));
        table(result,'AI candidate lines',['Description','Quantity','Amount','Evidence'],data.ai.items.map(row=>[row.description,row.quantity,row.amount,row.evidence]));
      }
    }
  }
  function recordCard(row){
    const card=node('article');card.append(node('h4',[row.invoiceNo || row.reference || row.name || row.title,row.status,row.date].filter(Boolean).join(' · ')));
    if(Number.isFinite(row.totalSen))detail(card,money(row.totalSen));
    if(row.sender)detail(card,row.sender);
    if(typeof row.supplier==='string')detail(card,row.supplier);
    if(row.kind==='asset'){detail(card,row.category+' · '+[row.brand,row.model,row.serial].filter(Boolean).join(' · '));detail(card,money(row.purchaseCostSen)+' · '+[row.location,row.condition].filter(Boolean).join(' · '));if(row.warrantyExpiry)detail(card,'Warranty expiry '+row.warrantyExpiry);}
    if(row.termsDays!==undefined)detail(card,'Payment terms '+row.termsDays+' days');
    if(row.expectedDate)detail(card,'Expected '+row.expectedDate);
    if(row.reason)detail(card,row.reason);
    if(row.uuid)detail(card,'Sandbox document ID '+row.uuid);
    if(row.items)for(const item of row.items)detail(card,item.quantity+' × '+item.sku+' · '+money(item.unitCostSen));
    const group=actions(card);copyId(group,row.id);
    if(row.document)group.append(button('Open document',()=>openDocument(row.document.id)));
    if(row.kind==='asset')group.append(button('Edit asset',()=>{work.replaceChildren();asset(row);}));
    if(row.kind==='supplier')group.append(button('Edit supplier',()=>{work.replaceChildren();supplier(row);}));
    if(row.kind==='po' && row.status==='pending')group.append(button('Approve',page=>save('po/review',{id:row.id,status:'approved'},page)));
    if(row.kind==='po' && ['pending','approved'].includes(row.status))group.append(button('Cancel order',page=>save('po/review',{id:row.id,status:'cancelled'},page)));
    if(row.kind==='po' && row.status==='approved')group.append(button('Match received purchase',()=>receive(row)));
    if(row.kind==='reminder' && row.status==='open')group.append(button('Mark done',page=>save('reminder/complete',{id:row.id},page)));
    if(row.kind==='invoice'){
      if(row.consolidated)detail(card,'Consolidated invoice · '+row.period);
      else if(row.documentType&&row.documentType!=='01')detail(card,({'02':'Credit note','03':'Debit note','04':'Refund note'})[row.documentType]+' · Original '+row.originalInvoiceNo);
      group.append(button('Download UBL sandbox JSON',page=>download('invoice/download',{id:row.id},'AZOBSS-SANDBOX-'+row.invoiceNo.replace(/[^A-Za-z0-9_.-]/g,'_')+'.json',page)));
      if(row.status==='draft')group.append(button('Review draft',async page=>{
        const {record}=await call('invoice/read',{id:row.id});if(page!==generation)return;
        work.replaceChildren(node('h4','Review sandbox draft · '+record.invoiceNo));
        detail(work,'Supplier '+record.supplier.name+' · TIN '+record.supplier.tin+' · '+record.supplier.idType+' '+record.supplier.idValue);
        detail(work,'Buyer '+record.buyer.name+' · TIN '+record.buyer.tin+' · '+record.buyer.idType+' '+record.buyer.idValue);
        detail(work,record.buyer.address+' · '+record.buyer.postcode+' '+record.buyer.city+' · State code '+record.buyer.state);
        table(work,'Invoice lines',['Description','Qty','Classification','Unit price','Tax type','Tax amount'],
          record.lines.rows.map(line=>[line.description,line.quantity,line.classification,money(line.unitSen),line.taxType,money(line.taxSen)]));
        detail(work,'Reviewed total '+money(record.totalSen)+' · SHA-256 '+record.sha256);
        work.append(button('Edit draft',()=>{work.replaceChildren();if(record.consolidated)consolidatedForm(record);else if(['02','03','04'].includes(record.documentType))noteForm(record);else invoice(record);}));
        work.append(button('Approve reviewed draft',page=>save('invoice/approve',{id:row.id,sha256:record.sha256,confirm:true},page)));
      }));
      if(row.status==='approved'){
        group.append(button('Reopen draft',page=>save('invoice/reopen',{id:row.id},page)));
        if(settings.sandboxSubmissionEnabled)group.append(button('Submit to sandbox',page=>{
          if(window.confirm('Submit this reviewed invoice to the MyInvois sandbox?'))return save('invoice/submit',{id:row.id,sha256:row.sha256,confirm:true},page);
        }));
      }
      if(['submitted','unknown','submitting','valid','invalid','cancelled'].includes(row.status))group.append(button('Check sandbox status',async page=>{
        const submissionUid=row.submissionUid || window.prompt('Enter the verified sandbox submission UID from the portal.');
        if(submissionUid)await save('invoice/refresh',{id:row.id,submissionUid},page);
      }));
      if(row.status==='valid'&&!row.consolidated&&(!row.documentType||row.documentType==='01'))group.append(button('Prepare adjustment note',()=>{work.replaceChildren();noteForm({id:row.id});}));
      if((row.consolidated||['02','03','04'].includes(row.documentType))&&['draft','approved','invalid','rejected','cancelled'].includes(row.status))
        group.append(button('Discard advanced record',page=>{if(window.confirm('Discard this record and release its unused receipt or adjustment claims?'))return save('invoice/discard',{id:row.id,confirm:true},page);}));
    }
    return card;
  }
  async function loadRecords(page,after=''){
    const kind=view.value;if(!['gmail','invoice','supplier','po','reminder','asset'].includes(kind))return;
    const data=await call('records',{kind,...(after?{after}:{})});if(page!==generation)return;
    records.replaceChildren(...(data.records.length?data.records.map(recordCard):[node('p','No records yet.')]));
    cursor=data.next || '';next.hidden=!cursor;
  }
  async function switchView(){
    const page=++generation;work.replaceChildren();records.replaceChildren();next.hidden=true;say('');
    try{
      settings=await call('status');if(page!==generation)return;
      ({gmail,invoice,supplier,asset,po,analytics,reminder,ocr})[view.value]();
      await loadRecords(page);
    }catch(error){if(page===generation)say(error.message,true);}
  }
  panel.addEventListener('toggle',()=>{if(panel.open && !work.childNodes.length)switchView();});
  view.addEventListener('change',switchView);
  $('[data-erp-reload]').addEventListener('click',switchView);
  next.addEventListener('click',event=>run(event.currentTarget,page=>loadRecords(page,cursor)));
  window.azDocumentErp={reset(){++generation;settings={};cursor='';gmailPage='';work.replaceChildren();records.replaceChildren();next.hidden=true;panel.open=false;view.value='gmail';say('');}};
})();
