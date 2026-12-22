((root,factory)=>{
  const moduleValue=factory();
  if(typeof module==='object'&&module.exports)module.exports=moduleValue;
  else root.azReceiptDetails=moduleValue;
})(globalThis,()=>{
  'use strict';
  const labels={
    documentType:/^(?:document type|jenis dokumen)\s*[:#-]\s*(.+)$/i,
    customer:/^(?:customer|bill to|sold to|pelanggan|nama pelanggan)\s*[:#-]\s*(.+)$/i,
    company:/^(?:company|company name|syarikat)\s*[:#-]\s*(.+)$/i,
    transactionReference:/^(?:transaction ref(?:erence)?|payment ref(?:erence)?|rujukan transaksi)\s*[:#-]\s*(.+)$/i,
    purchaseOrder:/^(?:purchase order|po\s*(?:no\.?|number|#)|pesanan belian)\s*[:#-]\s*(.+)$/i,
    paymentDate:/^(?:payment date|paid date|tarikh bayaran)\s*[:#-]\s*(.+)$/i,
    dueDate:/^(?:due date|pay by|tarikh akhir)\s*[:#-]\s*(.+)$/i,
    subtotal:/^(?:sub\s*total|jumlah kecil)\s*[:#-]?\s*((?:(?:RM|MYR)\s*)?[\d,. ]+)$/i,
    discount:/^(?:discount|diskaun)\s*[:#-]?\s*((?:(?:RM|MYR)\s*)?[\d,. ]+)$/i,
    tax:/^(?:tax|cukai)\s*[:#-]?\s*((?:(?:RM|MYR)\s*)?[\d,. ]+)$/i,
    sst:/^(?:SST|service tax|sales tax)\s*[:#-]?\s*((?:(?:RM|MYR)\s*)?[\d,. ]+)$/i,
    shipping:/^(?:shipping|delivery fee|postage|penghantaran)\s*[:#-]?\s*((?:(?:RM|MYR)\s*)?[\d,. ]+)$/i,
    paymentMethod:/^(?:payment method|paid via|kaedah bayaran)\s*[:#-]\s*(.+)$/i,
    paymentStatus:/^(?:payment status|status bayaran)\s*[:#-]\s*(.+)$/i,
    bank:/^(?:bank|bank name|nama bank)\s*[:#-]\s*(.+)$/i,
    notes:/^(?:notes|remarks|catatan)\s*[:#-]\s*(.+)$/i
  };
  const moneyKeys=['subtotal','discount','tax','sst','shipping'];
  const dateKeys=['paymentDate','dueDate'];
  const names=Object.keys(labels);
  const itemKeys=['name','description','brand','model','sku','serial','quantity','unitPrice','warranty','warrantyExpiry'];
  function money(value){
    const match=/^(?:(?:RM|MYR)\s*)?(\d{1,12}(?:,\d{3})*(?:\.\d{1,2})?)$/i.exec(value.trim());
    if(!match)return '';
    const amount=Number(match[1].replaceAll(',',''));
    return Number.isFinite(amount)&&amount<=999999999999?amount.toFixed(2):'';
  }
  function date(value){
    const raw=value.trim();
    const iso=/^(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})$/.exec(raw);
    const local=/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(raw);
    if(!iso&&!local)return '';
    const [year,month,day]=iso?iso.slice(1):[local[3],local[2],local[1]];
    const result=[year,month.padStart(2,'0'),day.padStart(2,'0')].join('-');
    const parsed=new Date(result+'T00:00:00Z');
    return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===result?result:'';
  }
  function clean(value,max=160){
    return typeof value==='string'?value.trim().replace(/[\p{Cc}\p{Cf}]/gu,'').slice(0,max):'';
  }
  function extract(text){
    const result={};
    const lines=String(text).split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
    for(const key of names){
      const match=lines.map(line=>labels[key].exec(line)).find(Boolean);
      if(match)result[key]=moneyKeys.includes(key)?money(match[1]):dateKeys.includes(key)?date(match[1]):clean(match[1]);
    }
    const items=[];
    // Only accept a line with a real separated quantity and unit price.
    // Unlabelled amounts, total rows and ambiguous layouts remain for manual review.
    const header=lines.findIndex(line=>/\b(?:item|description|product|barang)\b/i.test(line)&&/\b(?:qty|quantity|kuantiti)\b/i.test(line)&&/\b(?:unit price|unit cost|harga seunit)\b/i.test(line));
    if(header>=0){
      for(const line of lines.slice(header+1)){
        if(/^(?:total|subtotal|tax|sst|discount|shipping|jumlah|cukai|diskaun)\b/i.test(line))break;
        const columns=line.split(/\s{2,}|\t|\s*\|\s*/).map(x=>x.trim()).filter(Boolean);
        if(columns.length<3)continue;
        const qty=columns.findIndex((value,index)=>index>0&&/^\d{1,5}$/.test(value));
        if(qty<1||qty+1>=columns.length||!money(columns[qty+1]))continue;
        items.push({name:clean(columns.slice(0,qty).join(' ')),quantity:columns[qty],unitPrice:money(columns[qty+1])});
        if(items.length===40)break;
      }
    }
    const single={};
    const itemPatterns={name:/^(?:product|item|barang)\s*:\s*(.+)$/i,description:/^(?:description|keterangan)\s*:\s*(.+)$/i,brand:/^(?:brand|jenama)\s*:\s*(.+)$/i,model:/^model\s*:\s*(.+)$/i,
      sku:/^sku\s*:\s*(.+)$/i,serial:/^(?:serial(?: number)?|no\.? siri)\s*:\s*(.+)$/i,quantity:/^(?:qty|quantity|kuantiti)\s*:\s*(\d{1,5})$/i,
      unitPrice:/^(?:unit price|unit cost|harga seunit)\s*:\s*(.+)$/i,warranty:/^(?:warranty|waranti)\s*:\s*(.+)$/i,warrantyExpiry:/^(?:warranty expiry|tarikh tamat waranti)\s*:\s*(.+)$/i};
    for(const key of itemKeys){
      const matches=lines.map(line=>itemPatterns[key].exec(line)).filter(Boolean);
      if(matches.length!==1)continue;
      const value=matches[0][1];
      single[key]=key==='unitPrice'?money(value):key==='warrantyExpiry'?date(value):clean(value);
    }
    if(!items.length&&single.name)items.push(single);
    return {...result,items};
  }
  function validate(value){
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid extended receipt details.');
    const result={};
    for(const key of names){
      if(value[key]===undefined||value[key]==='')continue;
      const raw=value[key];
      if(typeof raw!=='string'||raw.length>160||/[\p{Cc}\p{Cf}]/u.test(raw))throw Error('Invalid receipt detail '+key+'.');
      const normalized=moneyKeys.includes(key)?money(raw):dateKeys.includes(key)?date(raw):raw.trim();
      if(!normalized)throw Error('Invalid receipt detail '+key+'.');
      result[key]=normalized;
    }
    const items=value.items||[];
    if(!Array.isArray(items)||items.length>40)throw Error('Review up to 40 receipt items.');
    result.items=items.map(item=>{
      if(!item||typeof item!=='object'||!clean(item.name))throw Error('Enter a name for every receipt item.');
      const cleanItem={};
      for(const key of itemKeys){
        const raw=item[key];
        if(raw===undefined||raw==='')continue;
        if(typeof raw!=='string'||raw.length>160||/[\p{Cc}\p{Cf}]/u.test(raw))throw Error('Invalid item '+key+'.');
        let normalized=raw.trim();
        if(key==='unitPrice')normalized=money(raw);
        if(key==='warrantyExpiry')normalized=date(raw);
        if(key==='quantity'&&(!/^\d{1,5}$/.test(raw)||Number(raw)<1))normalized='';
        if(!normalized)throw Error('Invalid item '+key+'.');
        cleanItem[key]=normalized;
      }
      return cleanItem;
    });
    return result;
  }
  return {extract,validate,names,itemKeys,moneyKeys,dateKeys};
});
