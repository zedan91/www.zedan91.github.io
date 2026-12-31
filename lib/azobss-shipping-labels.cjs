'use strict';

const {createHash}=require('node:crypto');
const delivery=require('./azobss-tech-delivery.js');
const shippingExport=require('./azobss-shipping-export.cjs');
const {trackingUrl,shareLink}=require('./azobss-shipping-tracking.cjs');
const {writeTransitionTx}=require('./azobss-pc-customer-notifications-v1538');
const {createWaybillQueue,queueState,publicWaybill,MAX_PDF_BYTES}=require('./azobss-shipping-waybills.cjs');
const COLLECTION='azobssShippingLabels';
const MAX_ORDERS=50,MAX_PARCELS=10,MAX_LIST=300;
const hardware=new Set(['physical','computer-it','hardware','computer','pc','electronics']);
const nonPhysical=/\b(?:labour|labor|installation service|repair service|diagnostic service|remote support|software licen[cs]e|activation key|format windows|delivery charge|shipping charge|upah|caj pemasangan)\b/i;
const clean=(value,max=500)=>String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim().slice(0,max);
function fail(message,status=400){throw Object.assign(new Error(message),{status});}
function sourceId(source,id){
  if(!['pc','manual'].includes(source)||typeof id!=='string'||!id.trim()||id.length>160||/[\/\\\u0000-\u001f]/.test(id))fail('Invalid shipping order reference.');
  return createHash('sha256').update(source+'|'+id).digest('hex');
}
const addressTypes=['Home','Office','School'];
const consignmentTypes=['Parcel','Document'];
const courierPaymentTypes=['Paid By Me','Paid By Receiver'];
function choice(value,allowed,label){
  if(value==null||value==='')return allowed[0];
  if(!allowed.includes(value))fail('Choose a valid '+label+'.');
  return value;
}
function shippingSender(sender){
  return {...sender,address:clean(sender?.address).replace(/^Tingkat\s+1\s*,\s*/i,'')};
}
function dateMs(value){return Number(value?.toMillis?.()||value)||0;}
function isPaid(source,row){const status=clean(row.status,30).toLowerCase();return (source==='manual'?status:clean(row.paymentStatus||row.status,30).toLowerCase())==='paid'&&!['refunded','cancelled','void','failed'].includes(status);}
function manualItems(row){
  const items=Array.isArray(row.items)&&row.items.length?row.items:[{category:row.category,name:row.productName||row.itemName,qty:row.quantity||1}];
  return items.filter(item=>hardware.has(clean(item.procurementCategory||item.category,40).toLowerCase())&&!nonPhysical.test(clean(item.name||item.productName)));
}
function orderModel(source,id,row={}){
  const key=sourceId(source,id);
  if(!isPaid(source,row)||row.adminTrashed||row.deleted||row.hiddenFromSalesReceipts)return null;
  if(source==='pc'&&(row.shippingMethod!==delivery.COURIER||['cancelled','refunded'].includes(row.fulfillmentStatus)))return null;
  if(source==='manual'&&(row.source!=='admin-manual-sale'||/pickup|collection|ambil sendiri/i.test(String(row.shippingMethod||''))))return null;
  const rawItems=source==='manual'?manualItems(row):Array.isArray(row.items)?row.items:[];
  const items=rawItems.map(item=>({name:clean(item.name||item.productName,180),qty:Number(item.qty||item.quantity||1),unitPrice:Number(item.confirmedUnitPrice??item.unitPrice??item.price??0)})).filter(item=>item.name&&Number.isFinite(item.qty)&&item.qty>0);
  if(!items.length)return null;
  const address=clean(row.customerAddress||(source==='manual'?row.billingAddress||row.fullAddress||row.address:''),500);
  const parts=shippingExport.addressParts(address,row.shippingAddressParts||{});
  const checkoutParcels=Array.isArray(row.delivery?.parcels)?row.delivery.parcels:row.shippingParcels;
  const suggestedParcels=Array.isArray(checkoutParcels)?checkoutParcels.slice(0,MAX_PARCELS).map(p=>({estimatedWeight:Number(p.kg)||0,fragile:p.tier==='sensitive',...(Number(p.itemCount)>0?{itemCount:Number(p.itemCount)}:{})})):[];
  return {key,source,id,reference:clean(row.receiptNo||row.invoiceNo||row.documentNo||row.orderId||id,120),orderNo:clean(row.orderId||id,120),dateMs:dateMs(row.paidAtMs||row.saleDateMs||row.createdAtMs||row.createdAt),
    recipient:{name:clean(row.customerName||row.customerCompany,120),phone:clean(row.customerPhone,40),address,...parts,addressType:addressTypes.includes(row.shippingAddressParts?.addressType)?row.shippingAddressParts.addressType:'Home',email:clean(row.customerEmail,180),company:clean(row.customerCompany,100)},
    items,suggestedParcels,carrier:clean(row.courier,100),trackingNumber:clean(row.trackingNumber,800),trackingManaged:Array.isArray(row.shippingLabelParcels),fulfillmentStatus:clean(row.fulfillmentStatus,60)};
}
function senderModel(settings={}){
  const location=delivery.normalizeSettings(settings).location;
  return shippingSender({name:location.name==='AZOBSS'?'AZOBSS ENTERPRISE':location.name,address:location.address,phone:location.phone});
}
function recipientModel(raw){
  const recipient={name:clean(raw?.name,120),phone:clean(raw?.phone,40),address:clean(raw?.address,500),addressType:choice(raw?.addressType,addressTypes,'address type')};
  for(const [key,max] of Object.entries({postcode:20,city:80,state:80,country:80,email:180,company:100}))if(raw?.[key]!==undefined)recipient[key]=clean(raw[key],max);
  if(!recipient.name||recipient.address.length<10||recipient.phone.replace(/\D/g,'').length<7)fail('Recipient name, phone and complete delivery address are required.');
  return recipient;
}
function parcelModel(raw){
  if(!Array.isArray(raw)||raw.length<1||raw.length>MAX_PARCELS)fail('Choose between 1 and 10 parcels per order.');
  const parcels=raw.map((entry,index)=>{
    const courier=clean(entry?.courier,80),trackingNumber=clean(entry?.trackingNumber,80);
    if(trackingNumber&&!courier)fail('Select a courier before entering a tracking number.');
    const parcel={number:index+1,courier,trackingNumber,fragile:entry?.fragile===true,consignmentType:choice(entry?.consignmentType,consignmentTypes,'consignment type'),courierPaymentType:choice(entry?.courierPaymentType,courierPaymentTypes,'courier payment type')};
    if(entry?.trackingLink){
      const link=shareLink(entry.trackingLink,courier);
      if(!link||!trackingNumber)fail('Enter the tracking number and an official GrabExpress or Lalamove HTTPS share link.');
      parcel.trackingLink=link;
    }
    if(entry?.dangerousGoods!=null&&entry.dangerousGoods!==''){
      if(!['yes','no'].includes(entry.dangerousGoods))fail('Choose Yes or No for dangerous goods.');
      parcel.dangerousGoods=entry.dangerousGoods;
    }
    for(const [key,max] of Object.entries({contents:500,hsCode:40,originCountry:80}))if(entry?.[key]!==undefined)parcel[key]=clean(entry[key],max);
    for(const [key,max,min] of [['quantity',10000,1],['value',1e7,0],['weight',1000,0.001],['length',1000,.1],['width',1000,.1],['height',1000,.1]]){
      if(entry?.[key]==null||entry[key]==='')continue;
      const value=Number(entry[key]);if(!Number.isFinite(value)||value<min||value>max||(key==='quantity'&&!Number.isInteger(value)))fail('Invalid '+key+' for parcel '+(index+1)+'.');
      parcel[key]=value;
    }
    return parcel;
  });
  const tracking=parcels.map(x=>x.trackingNumber.toLowerCase()).filter(Boolean);
  if(new Set(tracking).size!==tracking.length)fail('A tracking number can only be used once per order.');
  return parcels;
}
const itemFields=['contents','quantity','value'];
const itemMissing=value=>value==null||String(value).trim()==='';
function mayCompleteItems(parcels){
  return parcels?.length===1&&!parcels[0].trackingNumber&&itemFields.some(key=>itemMissing(parcels[0][key]));
}
function completeItemsFromOrder(parcels,order){
  if(!mayCompleteItems(parcels)||!order?.items?.length)return parcels;
  const original=parcels[0],items=order.items;
  if(!items.every(item=>item.name&&Number.isSafeInteger(item.qty)&&item.qty>0))return parcels;
  const quantity=items.reduce((sum,item)=>sum+item.qty,0);
  if(quantity>10000)return parcels;
  const defaults={contents:items.map(item=>item.qty+' × '+item.name).join('; ').slice(0,500),quantity};
  if(items.every(item=>Number.isFinite(item.unitPrice)&&item.unitPrice>0)){
    const value=Math.round(items.reduce((sum,item)=>sum+item.qty*item.unitPrice,0)*100)/100;
    if(value<=1e7)defaults.value=value;
  }
  // A manually allocated parcel can describe a subset of a sale. Only fill
  // missing fields when the existing fields agree with the complete sale.
  if(itemFields.some(key=>!itemMissing(original[key])&&String(original[key])!==String(defaults[key])))return parcels;
  const completed={...original};
  for(const key of itemFields)if(itemMissing(completed[key])&&defaults[key]!==undefined)completed[key]=defaults[key];
  return [completed];
}
function shipmentStatus(record,fulfillmentStatus=''){
  const dispatchedAtMs=dateMs(record?.dispatchedAtMs);
  const carrierStatus=['shipped','in-transit','delivered'].includes(fulfillmentStatus)?fulfillmentStatus:'';
  return {state:carrierStatus==='delivered'?'delivered':carrierStatus||dispatchedAtMs?'shipped':'not-shipped',dispatchedAtMs,carrierStatus};
}
function publicRecord(data={}){
  return {key:data.key,source:data.source,id:data.id,reference:data.reference,orderNo:data.orderNo,sender:shippingSender(data.sender),recipient:{...data.recipient,addressType:addressTypes.includes(data.recipient?.addressType)?data.recipient.addressType:'Home'},parcels:(data.parcels||[]).map(p=>({...p,consignmentType:consignmentTypes.includes(p.consignmentType)?p.consignmentType:'Parcel',courierPaymentType:courierPaymentTypes.includes(p.courierPaymentType)?p.courierPaymentType:'Paid By Me',trackingUrl:p.trackingNumber?trackingUrl(p):''})),
    ...publicWaybill(data),dispatchedAtMs:dateMs(data.dispatchedAtMs),revision:data.revision,createdAtMs:data.createdAtMs,updatedAtMs:data.updatedAtMs,history:Array.isArray(data.history)?data.history:[]};
}
function makeService(db,{getBucket}={}){
  if(!db)fail('Shipping records are temporarily unavailable.',503);
  const settingsRef=db.collection('settings').doc('pcShopDelivery');
  const records=db.collection(COLLECTION);
  const sourceRef=(source,id)=>db.collection(source==='pc'?'pcShopOrders':'receipts').doc(id);
  async function loadOrder(row,tx){
    const ref=sourceRef(row.source,row.id);
    const doc=tx?await tx.get(ref):await ref.get();
    return doc.exists?orderModel(row.source,row.id,doc.data()):null;
  }
  const waybills=createWaybillQueue({db,records,loadOrder,statusFor:shipmentStatus,publicRecord,getBucket});
  async function resolveSaleItems(saved,{requireCurrent=false}={}){
    return Promise.all(saved.map(async record=>{
      if(!requireCurrent&&record.source!=='pc'&&!mayCompleteItems(record.parcels))return record;
      const doc=await sourceRef(record.source,record.id).get();
      const order=doc.exists?orderModel(record.source,record.id,doc.data()):null;
      if(!order){
        if(requireCurrent)fail('A selected order is no longer eligible for shipping.',409);
        return record;
      }
      return {...record,fulfillmentStatus:order.fulfillmentStatus,parcels:completeItemsFromOrder(record.parcels,order)};
    }));
  }
  async function historyPage(after=''){
    let query=records.orderBy('updatedAtMs','desc');
    if(after){if(!/^[a-f0-9]{64}$/.test(after))fail('Invalid shipping history cursor.');const cursor=await records.doc(after).get();if(!cursor.exists)fail('Shipping history has changed. Refresh the list.',409);query=query.startAfter(cursor);}
    const snapshot=await query.limit(MAX_LIST).get();
    return {history:await resolveSaleItems(snapshot.docs.map(doc=>publicRecord(doc.data()))),nextHistory:snapshot.size===MAX_LIST?snapshot.docs.at(-1).id:''};
  }
  async function list(refs=[]){
    if(!Array.isArray(refs)||refs.length>MAX_ORDERS)fail('Select up to 50 orders.');
    const requested=refs.map(ref=>({source:ref?.source,id:ref?.id,key:sourceId(ref?.source,ref?.id)}));
    const [settings,pc,manual,history]=await Promise.all([
      settingsRef.get(),db.collection('pcShopOrders').where('paymentStatus','==','paid').limit(MAX_LIST).get(),
      db.collection('receipts').where('source','==','admin-manual-sale').limit(MAX_LIST).get(),
      historyPage()
    ]);
    const orders=[...pc.docs.map(doc=>orderModel('pc',doc.id,doc.data())),...manual.docs.map(doc=>orderModel('manual',doc.id,doc.data()))].filter(Boolean).sort((a,b)=>b.dateMs-a.dateMs);
    for(const ref of requested){
      if(!orders.some(row=>row.key===ref.key)){
        const doc=await sourceRef(ref.source,ref.id).get();const order=doc.exists?orderModel(ref.source,ref.id,doc.data()):null;if(order)orders.push(order);
      }
      if(!history.history.some(row=>row.key===ref.key)){
        const doc=await records.doc(ref.key).get();if(doc.exists)history.history.push(...await resolveSaleItems([publicRecord(doc.data())]));
      }
    }
    return {sender:senderModel(settings.data()||{}),orders,...history,limit:MAX_LIST};
  }
  async function save(entries,identity){
    if(!Array.isArray(entries)||entries.length<1||entries.length>MAX_ORDERS)fail('Select between 1 and 50 orders.');
    const inputs=entries.map(entry=>({source:entry?.source,id:entry?.id,key:sourceId(entry?.source,entry?.id),revision:Number(entry?.revision||0),recipient:recipientModel(entry?.recipient),parcels:parcelModel(entry?.parcels)}));
    if(new Set(inputs.map(x=>x.key)).size!==inputs.length)fail('An order can only be selected once.');
    const numbers=inputs.flatMap(x=>x.parcels.map(p=>p.trackingNumber.toLowerCase()).filter(Boolean));
    if(new Set(numbers).size!==numbers.length)fail('A tracking number cannot belong to multiple selected parcels.');
    return db.runTransaction(async tx=>{
      const [settings,...snapshots]=await Promise.all([tx.get(settingsRef),...inputs.flatMap(input=>[
        tx.get(sourceRef(input.source,input.id)),tx.get(records.doc(input.key)),
        ...(input.source==='pc'?[tx.get(db.collection('purchaseLogs').doc('pcshop-'+input.id))]:[])
      ])]);
      const sender=senderModel(settings.data()||{}),now=Date.now(),saved=[];
      let offset=0;
      for(const input of inputs){
        const source=snapshots[offset++],record=snapshots[offset++],log=input.source==='pc'?snapshots[offset++]:null;
        const order=source.exists?orderModel(input.source,input.id,source.data()):null;
        if(!order)fail('Only existing fully paid physical orders for delivery can create shipping labels.',409);
        const previous=record.exists?record.data():null;
        if(!Number.isSafeInteger(input.revision)||input.revision!==Number(previous?.revision||0))fail('A shipping label has changed. Refresh and try again.',409);
        input.parcels=completeItemsFromOrder(input.parcels,order);
        const details={sender,recipient:input.recipient,parcels:input.parcels};
        // Use the existing PC order tracking fields for customer order lookup.
        // Recording a tracking number does not change the order's fulfillment status.
        if(input.source==='pc'){
          const tracked=input.parcels.filter(x=>x.trackingNumber);
          const trackingNumber=tracked.map(x=>x.trackingNumber).join(', ');
          const courier=[...new Set(tracked.map(x=>x.courier))].join(', ');
          const fields={courier,trackingNumber,shippingLabelParcels:input.parcels,updatedAtMs:now};
          const sameTracking=row=>row.courier===courier&&row.trackingNumber===trackingNumber&&JSON.stringify(row.shippingLabelParcels)===JSON.stringify(input.parcels);
          if(!sameTracking(source.data())){
            tx.set(sourceRef(input.source,input.id),fields,{merge:true});
            writeTransitionTx(db,tx,source.data(),{...source.data(),...fields},'admin',now);
          }
          if(log?.exists&&String(log.data().orderId)===input.id&&!sameTracking(log.data()))tx.set(log.ref,fields,{merge:true});
        }
        if(previous&&JSON.stringify(details)===JSON.stringify({sender:previous.sender,recipient:previous.recipient,parcels:previous.parcels})){
          saved.push(publicRecord(previous));
          continue;
        }
        const next={key:input.key,source:input.source,id:input.id,reference:order.reference,orderNo:order.orderNo,...details,dispatchedAtMs:dateMs(previous?.dispatchedAtMs),dispatchedBy:clean(previous?.dispatchedBy,160),revision:input.revision+1,
          createdAtMs:previous?.createdAtMs||now,updatedAtMs:now,
          packedAtMs:previous?.packedAtMs||0,waybill:previous?.waybill||null,printed:previous?.printed||null,
          history:[...(previous?.history||[]).slice(-24),{atMs:now,by:clean(identity.uid,160),action:previous?'updated':'created',parcels:input.parcels}]};
        next.waybillQueue=queueState(next);
        tx.set(records.doc(input.key),next);
        saved.push(publicRecord(next));
      }
      return saved;
    });
  }
  async function loadSaved(keys,{newShipment=false,fillItems=false}={}){
    if(!Array.isArray(keys)||keys.length<1||keys.length>MAX_ORDERS||keys.some(key=>typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))||new Set(keys).size!==keys.length)fail('Choose saved shipping labels.');
    const docs=await Promise.all(keys.map(key=>records.doc(key).get()));
    if(docs.some(doc=>!doc.exists))fail('A selected shipping label no longer exists.',404);
    const saved=docs.map(doc=>publicRecord(doc.data()));
    return newShipment||fillItems?resolveSaleItems(saved,{requireCurrent:newShipment}):saved;
  }
  async function statuses(refs){
    if(!Array.isArray(refs)||refs.length>MAX_ORDERS)fail('Select up to 50 orders.');
    const rows=[...new Map(refs.map(ref=>{const key=sourceId(ref?.source,ref?.id);return [key,{key,source:ref.source,id:ref.id}];})).values()];
    if(!rows.length)return [];
    const docs=await db.getAll(...rows.flatMap(row=>[sourceRef(row.source,row.id),records.doc(row.key)]));
    return rows.flatMap((row,index)=>{
      const source=docs[index*2],label=docs[index*2+1],order=source.exists?orderModel(row.source,row.id,source.data()):null;
      return order?[{source:row.source,id:row.id,...shipmentStatus(label.data(),order.fulfillmentStatus)}]:[];
    });
  }
  async function dispatch(entries,shipped,identity){
    if(typeof shipped!=='boolean'||!Array.isArray(entries)||!entries.length||entries.length>MAX_ORDERS)fail('Choose up to 50 saved shipping labels.');
    if(entries.some(entry=>typeof entry?.key!=='string'||!/^[a-f0-9]{64}$/.test(entry.key)||!Number.isSafeInteger(entry.revision))||new Set(entries.map(entry=>entry.key)).size!==entries.length)fail('Choose valid saved shipping labels.');
    return db.runTransaction(async tx=>{
      const labels=await tx.getAll(...entries.map(entry=>records.doc(entry.key)));
      if(labels.some(label=>!label.exists))fail('Save shipping labels before recording handover.',409);
      const values=labels.map(label=>label.data());
      const sources=await tx.getAll(...values.map(row=>sourceRef(row.source,row.id)));
      const now=Date.now(),actor=clean(identity.uid,160);
      return values.map((row,index)=>{
        const source=sources[index],order=source.exists?orderModel(row.source,row.id,source.data()):null;
        if(!order)fail('A selected order is no longer eligible for shipping.',409);
        const status=shipmentStatus(row,order.fulfillmentStatus);
        if(status.carrierStatus){
          if(!shipped)fail(order.reference+': update the PC order fulfilment status in Requests & Orders.',409);
          return {...publicRecord(row),fulfillmentStatus:order.fulfillmentStatus};
        }
        if(Boolean(status.dispatchedAtMs)===shipped)return {...publicRecord(row),fulfillmentStatus:order.fulfillmentStatus};
        if(entries[index].revision!==row.revision)fail('A shipping label has changed. Refresh and try again.',409);
        const update={dispatchedAtMs:shipped?now:0,dispatchedBy:shipped?actor:'',revision:row.revision+1,updatedAtMs:now,
          history:[...(row.history||[]).slice(-24),{atMs:now,by:actor,action:shipped?'handed to courier':'handover undone'}]};
        update.waybillQueue=queueState({...row,...update});
        tx.update(labels[index].ref,update);
        return {...publicRecord({...row,...update}),fulfillmentStatus:order.fulfillmentStatus};
      });
    });
  }
  return {list,historyPage,save,loadSaved,statuses,dispatch,waybills};
}
const paperSizes={
  A4:{width:595.28,height:841.89,cols:2,rows:2},
  A5:{width:595.28,height:419.53,cols:2,rows:1},
  A6:{width:297.64,height:419.53,cols:1,rows:1}
};
function flattenRecords(records){return records.flatMap(record=>record.parcels.map(parcel=>({...record,parcel,parcelCount:record.parcels.length})));}

function createPdf(records,paper,PDFDocument){
  const size=paperSizes[paper];
  if(!size)fail('Choose A4, A5 or A6.');
  if(!PDFDocument)fail('PDF export is temporarily unavailable.',503);
  const labels=flattenRecords(records);
  // Standard PDF fonts cannot reliably paint arbitrary non-Latin glyphs. The
  // browser print action retains the original address using system fonts.
  if(labels.some(label=>[label.sender.name,label.sender.address,label.recipient.name,label.recipient.address,label.reference,label.parcel.courier,label.parcel.trackingNumber].some(value=>/[^\u0009\u000a\u000d\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d]/.test(String(value||'')))))
    fail('For non-Latin addresses, use Print and choose Save as PDF to preserve the text.');
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({autoFirstPage:false,margin:0,info:{Title:'AZOBSS Shipping Labels',Author:'AZOBSS ENTERPRISE'}});
    const chunks=[];doc.on('data',chunk=>chunks.push(chunk));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);
    const margin=12,gap=8,cellW=(size.width-margin*2-gap*(size.cols-1))/size.cols,cellH=(size.height-margin*2-gap*(size.rows-1))/size.rows;
    try{
      function drawLabel(label,x,y){
        const inset=12,w=cellW-inset*2,xx=x+inset;
        const line=(text,top,sz=10,bold=false)=>doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(sz).fillColor('#111827').text(String(text||''),xx,top,{width:w,align:'left',lineBreak:false});
        function block(value,top,maxHeight,startSize=11,bold=false){
          doc.font(bold?'Helvetica-Bold':'Helvetica').fillColor('#111827');
          let fontSize=startSize;
          const options={width:w,lineGap:1};
          for(;fontSize>=7.5;fontSize-=.5){doc.fontSize(fontSize);if(doc.heightOfString(String(value||''),options)<=maxHeight)break;}
          if(fontSize<7.5)fail('An address is too long for a readable label. Shorten the address while retaining delivery details.');
          doc.text(String(value||''),xx,top,options);
        }
        doc.roundedRect(x,y,cellW,cellH,5).lineWidth(.8).strokeColor('#111827').stroke();
        line('AZOBSS  /  SHIPPING LABEL',y+12,11,true);
        doc.moveTo(xx,y+31).lineTo(x+cellW-inset,y+31).strokeColor('#111827').stroke();
        line('TO / RECIPIENT - '+(label.recipient.addressType||'Home'),y+40,8,true);
        block(label.recipient.name,y+52,31,13,true);
        block(label.recipient.phone,y+85,16,11,true);
        block(label.recipient.address,y+105,92,11,false);
        doc.moveTo(xx,y+202).lineTo(x+cellW-inset,y+202).strokeColor('#888888').stroke();
        line('FROM / SENDER',y+212,8,true);
        block(label.sender.name,y+224,22,10,true);
        block(label.sender.phone,y+248,15,10);
        block(label.sender.address,y+265,54,9);
        doc.moveTo(xx,y+324).lineTo(x+cellW-inset,y+324).strokeColor('#888888').stroke();
        block('Order: '+label.reference+'  |  '+(label.parcel.consignmentType||'Parcel')+' '+label.parcel.number+'/'+label.parcelCount,y+334,19,8.5,true);
        block([[label.parcel.courier||'Courier: not assigned',label.parcel.courierPaymentType==='Paid By Receiver'?'Paid By Receiver':''].filter(Boolean).join(' | '),label.parcel.trackingNumber?'Tracking: '+label.parcel.trackingNumber:'Tracking: not recorded'].join('\n'),y+352,28,9);
        if(label.parcel.fragile)line('FRAGILE - HANDLE WITH CARE',y+383,8,true);
      }
      labels.forEach((label,index)=>{
        const slot=index%(size.cols*size.rows);
        if(slot===0)doc.addPage({size:[size.width,size.height],margin:0});
        drawLabel(label,margin+(slot%size.cols)*(cellW+gap),margin+Math.floor(slot/size.cols)*(cellH+gap));
      });
      doc.end();
    }catch(error){doc.end();reject(error);}
  });
}

async function shippingRoute(req,res,{pathname,parsed,getDb,getBucket,adminIdentity,readBinary,send,PDFDocument}){
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  const json=(status,value)=>send(res,status,JSON.stringify(value),'application/json; charset=utf-8',headers);
  const identity=await adminIdentity(req,parsed);
  if(!identity?.isAdmin||!identity.uid||identity.authMethod==='api-secret')return json(403,{ok:false,error:'Administrator sign-in required.'});
  try{
    const service=makeService(getDb(),{getBucket});
    if(req.method==='GET'&&pathname==='/api/admin/shipping-labels/waybills/notice')return json(200,{ok:true,...await service.waybills.notice()});
    if(req.method==='GET'&&pathname==='/api/admin/shipping-labels')return json(200,{ok:true,...await service.list()});
    if(req.method==='GET'&&pathname==='/api/admin/shipping-labels/history')return json(200,{ok:true,...await service.historyPage(clean(parsed?.query?.after,64))});
    if(req.method!=='POST')return json(405,{ok:false,error:'Use POST.'});
    const bodyLimit=pathname.endsWith('/waybills/attach')?Math.ceil(MAX_PDF_BYTES/3)*4+1024:
      pathname.endsWith('/template')||pathname.endsWith('/export')?2*1024*1024:768*1024;
    let body;
    try{body=JSON.parse((await readBinary(req,bodyLimit)).toString('utf8'));}
    catch(_){return json(400,{ok:false,error:'Invalid request.'});}
    if(!body||typeof body!=='object'||Array.isArray(body))return json(400,{ok:false,error:'Invalid request.'});
    if(pathname==='/api/admin/shipping-labels/list')return json(200,{ok:true,...await service.list(body.refs)});
    if(pathname==='/api/admin/shipping-labels/save')return json(200,{ok:true,records:await service.save(body.entries,identity)});
    if(pathname==='/api/admin/shipping-labels/status')return json(200,{ok:true,statuses:await service.statuses(body.refs)});
    if(pathname==='/api/admin/shipping-labels/dispatch')return json(200,{ok:true,records:await service.dispatch(body.entries,body.shipped,identity)});
    if(pathname==='/api/admin/shipping-labels/waybills/pack')return json(200,{ok:true,records:await service.waybills.pack(body.entries,identity)});
    if(pathname==='/api/admin/shipping-labels/waybills/attach')return json(200,{ok:true,records:[await service.waybills.attach(body,identity)]});
    if(pathname==='/api/admin/shipping-labels/waybills/batch'){
      const pdf=await service.waybills.prepare(body,identity);
      return send(res,200,pdf,'application/pdf',{...headers,'Content-Disposition':'attachment; filename="AZOBSS-waybills.pdf"'});
    }
    if(pathname==='/api/admin/shipping-labels/waybills/confirm')return json(200,{ok:true,...await service.waybills.confirm(body.jobId,identity)});
    if(pathname==='/api/admin/shipping-labels/template')return json(200,{ok:true,...await shippingExport.inspectTemplate(body.template)});
    if(pathname==='/api/admin/shipping-labels/export'){
      const newShipment=['counter-csv','easyparcel-official','ninjavan','gdex','lalamove','grabexpress','poslaju'].includes(body.profile)||String(body.parcelFilter||'').startsWith('untracked');
      const records=await service.loadSaved(body.keys,{fillItems:true,newShipment});
      if(newShipment&&records.some(row=>shipmentStatus(row,row.fulfillmentStatus).state!=='not-shipped'))fail('A selected order was already shipped. Use the full manifest for shipping records.',409);
      const exported=await shippingExport.exportFile(records,body);
      return send(res,200,exported.bytes,exported.format==='csv'?'text/csv; charset=utf-8':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',{...headers,'Content-Disposition':'attachment; filename="AZOBSS-shipments.'+exported.format+'"'});
    }
    if(pathname==='/api/admin/shipping-labels/pdf'){
      const records=await service.loadSaved(body.keys);
      const paper=clean(body.paper,2).toUpperCase();
      return send(res,200,await createPdf(records,paper,PDFDocument),'application/pdf',{...headers,'Content-Disposition':'attachment; filename="AZOBSS-shipping-labels-'+paper+'.pdf"'});
    }
    return json(404,{ok:false,error:'Shipping label action not found.'});
  }catch(error){
    if(!error.status)console.warn('Shipping labels:',error?.message||error);
    return json(error.status||500,{ok:false,error:error.status?error.message:'Shipping labels could not be processed. Please try again.'});
  }
}
module.exports={shippingRoute,makeService,orderModel,sourceId,parcelModel,recipientModel,senderModel,createPdf,paperSizes,flattenRecords,COLLECTION,completeItemsFromOrder,shipmentStatus};

