// v1740: procurement drafts are a new record, never a sale mutation.
const clean=v=>String(v??'').trim();
const positive=v=>Number.isFinite(Number(v))&&Number(v)>0?Number(v):0;
const round=v=>Math.round((v+Number.EPSILON)*100)/100;
const spec=/^(CPU|GPU|Motherboard|RAM|SSD|HDD|Storage|Cooler|PSU|Casing|Case|Monitor|OS|Wi-?Fi|Connectivity|Fans?|Keyboard|Mouse|Power Supply|Operating System|Network|Accessories)\s*:\s*(.+)$/i;
const nonPhysical=/^(OS|Operating System|Connectivity|Network)$/i;
const integrated=/\b(?:integrated|onboard|UHD Graphics|Intel HD Graphics|Intel Iris|Radeon (?:integrated|graphics\b(?!\s*\d)))\b/i;
const physical=new Set(['physical','computer-it','hardware','computer','pc','electronics']);
export function purchaseItems(row={}){
 const items=[],warnings=[];
 const append=(name,qty,unitPrice=0,sku='',unit='pcs')=>{
   name=clean(name);qty=positive(qty);unitPrice=round(positive(unitPrice));sku=clean(sku);
   if(!name||!qty)return;
   const key=JSON.stringify([name.toLowerCase(),sku.toLowerCase(),unit,unitPrice]);
   const prior=items.find(x=>x.key===key);
   if(prior){prior.qty=round(prior.qty+qty);return;}
   items.push({key,name,qty,unitPrice,sku,unit,serialNumber:'',warrantyUntil:'',category:'other'});
 };
 for(const item of Array.isArray(row.items)?row.items:[]){
   const name=clean(item.name||item.productName||item.description),qty=positive(item.qty??item.quantity);
   if(!name||!qty)continue;
   const lines=name.split(/\r?\n/).map(clean).filter(Boolean);
   const bundle=item.bundleType==='custom-pc'||/\bcustom\s+pc\b/i.test(lines[0]||'');
   if(bundle){
     const bom=Array.isArray(item.bundleComponents)?item.bundleComponents.filter(c=>clean(c.name)&&positive(c.qty)): [];
     if(bom.length){
       for(const c of bom)append(c.name,qty*positive(c.qty),c.unitCost??0,c.supplierSku||c.sku||'',clean(c.unit)||'pcs');
       warnings.push('Custom PC: confirm component dealer prices, SKU and quantities.');
       continue;
     }
     const specs=lines.some(v=>spec.test(v))?lines:(Array.isArray(item.specs)?item.specs.map(clean):[]);
     let count=0;
     for(const line of specs){
       const m=spec.exec(line);if(!m)continue;
       const [,kind,desc]=m;
       if(nonPhysical.test(kind)||(/^GPU$/i.test(kind)&&integrated.test(desc))||/^(?:none|not included|without|n\/a|no dedicated gpu)\b/i.test(desc))continue;
       const match=/\s+[x×]\s*(\d+)\s*$/i.exec(desc);
       const per=match?positive(match[1]):1;
       if(!per)continue;
       append(kind+': '+(match?desc.slice(0,match.index).trim():desc),qty*per);count++;
     }
     warnings.push(count?'Custom PC: confirm component dealer prices, SKU and quantities.':'Custom PC has no usable component list. Add the required hardware manually.');
     continue;
   }
   if(!physical.has(clean(item.procurementCategory||item.category).toLowerCase()))continue;
   if(/\b(?:labour|labor|installation service|repair service|diagnostic service|remote support|software licen[cs]e|activation key|format windows|delivery charge|shipping charge|upah|caj pemasangan)\b/i.test(name))continue;
   const option=clean(item.optionLabel);
   append(name+(option&&!name.includes(option)?' - '+option:''),qty,item.unitCost??item.cost??0,item.supplierSku||item.sku||'',clean(item.unit)||'pcs');
 }
 return {items:items.map(({key,...item})=>item),warnings:[...new Set(warnings)]};
}
export function poTotals(items=[],extras={}){
 const subtotal=round(items.reduce((sum,item)=>sum+round(positive(item.qty)*positive(item.unitPrice)),0));
 const discount=Math.min(subtotal,round(positive(extras.discount)));
 const shipping=round(positive(extras.shipping));
 const taxRate=Math.min(100,positive(extras.taxRate));
 const taxable=round(subtotal-discount+shipping);
 const tax=round(taxable*taxRate/100);
 return {subtotal,discount,shipping,taxRate,tax,total:round(taxable+tax)};
}
export function canCreatePO(row){return clean(row?.status).toLowerCase()==='paid'&&purchaseGroupedItems(row).items.length>0;}

// A conservative address comparison: any other destination must use blind shipping.
export function normalizeShipAddress(value){
 return clean(value).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+malaysia$/,'').trim();
}
export function poShipMode(address,buyerAddress,mode){
 if(mode==='external')return 'external';
 const dest=normalizeShipAddress(address),buyer=normalizeShipAddress(buyerAddress);
 return dest&&dest!==buyer?'external':'azobss';
}
export function poBlindShipping(address,buyerAddress,mode,requested=false){
 return poShipMode(address,buyerAddress,mode)==='external'||requested===true;
}

// Keep each PC as one procurement package; quantities in its BOM are per set.
export function purchaseGroupedItems(row={}){
 const items=[],warnings=[];
 for(const item of Array.isArray(row.items)?row.items:[]){
   const name=clean(item.name||item.productName||item.description);
   const qty=positive(item.qty??item.quantity);
   if(!name||!qty)continue;
   const nameLines=name.split(/\r?\n/).map(clean).filter(Boolean);
   const firstSpec=nameLines.findIndex(l=>spec.test(l));
   const title=(firstSpec>0?nameLines.slice(0,firstSpec):nameLines.slice(0,1)).join(' - ');
   const bundle=item.bundleType==='custom-pc'||/\bcustom\s+pc\b/i.test(title);
   const result=purchaseItems({items:[{...item,qty:bundle?1:qty}]});
   warnings.push(...result.warnings);
   if(!bundle){items.push(...result.items);continue;}
   const components=result.items.filter(c=>!(/^(?:OS|Operating System|Connectivity|Network)\s*:/i.test(c.name)||/^(?:GPU:\s*)?(?:Intel UHD Graphics|Intel HD Graphics|Intel Iris|Integrated Graphics)\b/i.test(c.name)||(/^GPU\s*:/i.test(c.name)&&integrated.test(c.name)))).map(c=>({name:c.name,qty:c.qty,unitPrice:c.unitPrice,sku:c.sku,unit:c.unit}));
   const unitPrice=components.length&&components.every(c=>c.unitPrice>0)?round(components.reduce((sum,c)=>sum+c.qty*c.unitPrice,0)):0;
   items.push({name:title,qty,unitPrice,unit:'set',sku:'',category:'other',serialNumber:'',warrantyUntil:'',fulfilment:'assembled',components,showComponentCosts:false});
 }
 const combined=[];
 for(const item of items){
   const key=JSON.stringify([item.name,item.unit,item.sku,item.unitPrice,item.fulfilment||'',item.components||[]]);
   const previous=combined.find(x=>x.key===key);
   if(previous)previous.item.qty=round(previous.item.qty+item.qty);
   else combined.push({key,item});
 }
 return {items:combined.map(x=>x.item),warnings:[...new Set(warnings)]};
}
