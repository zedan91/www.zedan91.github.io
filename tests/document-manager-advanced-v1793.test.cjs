'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const details=require('../assets/js/azobss-receipt-details.js');
const image=require('../assets/js/azobss-receipt-image.js');

test('extended OCR extracts explicit source values and conservative table lines',()=>{
  const result=details.extract('Customer: QA Customer\nDue date: 31/12/2032\nPayment method: FPX\nSubtotal RM 250.00\nProduct  Qty  Unit Price\nNVIDIA RTX 5070  1  RM250.00\nTotal RM250.00');
  assert.equal(result.customer,'QA Customer');
  assert.equal(result.dueDate,'2032-12-31');
  assert.equal(result.paymentMethod,'FPX');
  assert.equal(result.subtotal,'250.00');
  assert.deepEqual(result.items,[{name:'NVIDIA RTX 5070',quantity:'1',unitPrice:'250.00'}]);
  assert.deepEqual(details.extract('RTX 5070 RM250.00\nTotal RM250.00').items,[]);
  assert.throws(()=>details.validate({items:[{name:'GPU',quantity:'0'}]}));
  assert.throws(()=>details.validate({dueDate:'2032-02-31'}));
});

test('projective image transformation preserves colours and rejects invalid corners',()=>{
  const width=10,height=10,input=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<input.length;i+=4){input[i]=40;input[i+1]=80;input[i+2]=120;input[i+3]=255;}
  const corrected=image.rectify(input,width,height,[[1000,1000],[9000,1200],[8500,9000],[1500,8500]]);
  assert(corrected.width>4&&corrected.height>4);
  assert.deepEqual([...corrected.data.slice(0,4)],[40,80,120,255]);
  assert.throws(()=>image.rectify(input,width,height,[[0,0],[10000,10000],[10000,0],[0,10000]]));
  const gray=image.enhance(input,width,height,'grayscale');
  assert.equal(gray[0],gray[1]);assert.equal(gray[1],gray[2]);assert.equal(input[0],40);
  const bw=image.enhance(input,width,height,'blackwhite');
  assert([0,255].includes(bw[0]));assert.equal(bw[3],255);
});
