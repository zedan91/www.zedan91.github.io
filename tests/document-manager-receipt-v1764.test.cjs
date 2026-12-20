'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fields = require('../assets/js/azobss-receipt-fields');

test('recognizes Malay and English receipt labels and favors payment total over subtotal', () => {
  const text = 'PEMBEKAL: Kedai Digital Murni\nTarikh: 18/12/2026\nNo. Resit: R-1764\n'+
    'Subtotal RM 85.00\nCukai RM 5.10\nJUMLAH BAYARAN RM 90.10';
  assert.deepEqual(fields.extract(text),{
    supplier:'Kedai Digital Murni',date:'2026-12-18',reference:'R-1764',amount:'90.10',currency:'MYR'
  });
  const english = fields.extract('Sample Store\nINVOICE NO: UK-013\nDATE: 2026-12-05\nAmount paid:\nUSD 1,800.25');
  assert.deepEqual(english,{supplier:'Sample Store',date:'2026-12-05',reference:'UK-013',amount:'1800.25',currency:'USD'});
  assert.equal(fields.suggestedName(english,'original.JPG'),'2026-12-05_SAMPLE-STORE_UK-013_USD1800.25.jpg');
});

test('recognizes invoice references without a number label and avoids dates and amounts', () => {
  const cases = [
    ['SYNTHETIC QA SUPPLIER\n\nINVOICE QA1773\nDate 2032-05-01\nTotal RM 12.34','QA1773'],
    ['TAX INVOICE INV-2026/002','INV-2026/002'],
    ['Resit 008289','008289'],
    ['Invoice No.\nINV_2026-9','INV_2026-9'],
    ['Invoice No.AB123','AB123'],
    ['Invoice # A-12','A-12'],
    ['No. Invois: INV-003','INV-003'],
    ['Invoice QA1773\nInvoice No: FINAL-99','FINAL-99'],
    ['Invoice Date: 2026-12-20',''],
    ['INVOICE 2026-12-20',''],
    ['INVOICE 12.34',''],
    ['INVOICE RM12.34',''],
    ['INVOICE TOTAL',''],
    ['INVOICE NO:\nDate: 2026-12-20',''],
    ['INVOICE NO:\nTotal RM 12.34','']
  ];
  for (const [text,expected] of cases) assert.equal(fields.extract(text).reference,expected,text);
  const receipt = fields.extract(cases[0][0]);
  assert.equal(fields.suggestedName(receipt,'original.png'),'2032-05-01_SYNTHETIC-QA-SUPPLIER_QA1773_RM12.34.png');
});

test('leaves unknown fields blank and accepts only real calendar dates', () => {
  assert.equal(fields.extract('INVOICE\nDate: 31/02/2026\nSubtotal RM 1.00').amount,'');
  assert.equal(fields.extract('INVOICE\nDate: 31/02/2026\nSubtotal RM 1.00').date,'');
  assert.equal(fields.isDate('2024-02-29'),true);
  assert.equal(fields.isDate('2026-02-29'),false);
  assert.equal(fields.suggestedName({date:'',supplier:'',reference:'',amount:'',currency:''},'original.pdf'),'');
});

test('crops a bright receipt with padding and leaves ambiguous paper borders unchanged', () => {
  const width=200,height=240;
  const pixels=new Uint8Array(width*height).fill(45);
  for (let y=30;y<217;y++) for (let x=33;x<167;x++) pixels[y*width+x]=242;
  const crop=fields.findPaperCrop(pixels,width,height);
  assert.ok(fields.validCrop(crop));
  assert.ok(crop.left<1650 && crop.left>1400);
  assert.ok(crop.top<1250 && crop.top>1050);
  assert.ok(crop.width>6700 && crop.width<7200);
  assert.ok(crop.height>7700 && crop.height<8300);
  assert.deepEqual(fields.findPaperCrop(new Uint8Array(width*height).fill(225),width,height),fields.fullCrop);
  assert.equal(fields.validCrop({left:0,top:2000,width:10000,height:9000}),false);
});

