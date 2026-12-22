'use strict';

const {test,before,after} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const http = require('node:http');
const {Readable} = require('node:stream');
const {createDocumentManager} = require('../lib/azobss-document-manager');

const base = '/api/admin/document-manager';
const records = new Map();
const objects = new Map();
const clock = Date.UTC(2026,11,18);
let failNextFinalization = false;
let privateStorage = true;
let available = true;
let configuredStorage = true;
let stored = 0;
let url;
let server;
let transactions = Promise.resolve();

function snapshot(id, value) {
  return {id,exists:value !== undefined,data:() => value === undefined ? undefined : structuredClone(value)};
}
function query(store, predicates = [], orders = [], cursor = null, max = Infinity) {
  function rows() {
    const sort = (left,right) => {
      for (const [field,dir] of orders) {
        const a = field === '__name__' ? left[0] : left[1][field];
        const b = field === '__name__' ? right[0] : right[1][field];
        if (a !== b) return (a < b ? -1 : 1) * (dir === 'desc' ? -1 : 1);
      }
      return 0;
    };
    return [...store.entries()].filter(([id,row]) => predicates.every(fn => fn(row)) &&
      orders.every(([key]) => key === '__name__' || key in row) &&
      (!cursor || sort([id,row],[cursor[1],{createdAtMs:cursor[0]}]) > 0))
      .sort(sort).slice(0,max);
  }
  return {
    doc(id) {
      return {
        async get() { return snapshot(id,store.get(id)); },
        async create(value) {
          if (store.has(id)) throw Object.assign(new Error(),{code:6});
          store.set(id,structuredClone(value));
        },
        async set(value) { store.set(id,structuredClone(value)); },
        async update(value) {
          if (value.state === 'ready' && failNextFinalization) {
            failNextFinalization = false;
            throw new Error('simulated finalization failure');
          }
          store.set(id,{...store.get(id),...structuredClone(value)});
        }
      };
    },
    where(key,op,value) {
      const match = row => {
        const field = key.split('.').reduce((value,part)=>value?.[part],row);
        if (op === '==') return field === value;
        if (op === '>=') return field >= value;
        if (op === 'in') return value.includes(field);
        if (op === 'array-contains-any') return value.some(item=>field?.includes(item));
        return field?.includes(value);
      };
      return query(store,[...predicates,match],orders,cursor,max);
    },
    orderBy(key,dir) { return query(store,predicates,[...orders,[key,dir]],cursor,max); },
    startAfter(...values) { return query(store,predicates,orders,values,max); },
    limit(limit) { return query(store,predicates,orders,cursor,limit); },
    async get() { return {docs:rows().map(parts => snapshot(...parts))}; },
    count() { return this.aggregate({count:'count'}); },
    aggregate(fields) {
      return {get:async () => ({data:() => Object.fromEntries(Object.entries(fields).map(([key, field]) =>
        [key,field === 'count' ? rows().length : rows().reduce((total,[,row]) => total + row[field],0)]))})};
    }
  };
}

const db = {
  collection(name) {
    if (!records.has(name)) records.set(name,new Map());
    return query(records.get(name));
  },
  runTransaction(work) {
    const tx = {get:ref => ref.get(), create:(ref,row) => ref.create(row), set:(ref,row) => ref.set(row),
      update:(ref,row) => ref.update(row)};
    const result = transactions.then(() => work(tx));
    transactions = result.catch(() => {});
    return result;
  }
};
const bucket = {
  get name() { return privateStorage ? 'private-test' : 'misconfigured-test'; },
  async getMetadata() {
    return [{iamConfiguration:{publicAccessPrevention:privateStorage ? 'enforced' : 'inherited',
      uniformBucketLevelAccess:{enabled:privateStorage}}}];
  },
  file(key,options) {
    return {
      async save(bytes, opts) {
        assert.match(key,/^document-manager\/original\/[0-9a-f-]{36}$/);
        assert.equal(opts.preconditionOpts.ifGenerationMatch,0);
        assert.equal(opts.validation,'crc32c');
        assert.equal(opts.metadata.cacheControl,'private, no-store');
        if (objects.has(key)) throw Object.assign(new Error(),{code:412});
        objects.set(key,{bytes:Buffer.from(bytes),meta:{...opts.metadata,size:bytes.length,generation:'1234'}});
        stored++;
      },
      async getMetadata() { return [objects.get(key).meta]; },
      createReadStream() {
        assert.equal(options.generation,'1234');
        return Readable.from([objects.get(key).bytes]);
      }
    };
  }
};

before(async () => {
  const handle = createDocumentManager({
    authenticate:async token => token === 'admin' ? {uid:'admin-1'} : null,
    getDb:() => available ? db : null,
    getBucket:() => configuredStorage ? bucket : null,
    json:(res,code,body) => res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(body)),
    rateLimit:() => false, securityHeaders:headers => ({...headers,'X-Content-Type-Options':'nosniff'}),
    inspectImage:async bytes => bytes.length === 16 ? 'png' : 'wrong',
    aggregate:{count:() => 'count',sum:key => key},
    documentId:() => '__name__', maxBytes:256, now:() => clock
  });
  server = http.createServer((req,res) => void handle(req,res,new URL(req.url,'http://localhost')));
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  url = 'http://127.0.0.1:' + server.address().port + base;
});
after(() => server?.close());

function request(path,opts = {}) {
  const {token='admin',headers,...other} = opts;
  return fetch(url + path,{...other,headers:{...(token ? {Authorization:'Bearer ' + token} : {}),...headers}});
}

function send(path,body,method = 'POST') {
  return request(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
}

function upload(id,body,{name='Acme Receipt.txt',folder='expenses',type='text/plain',token='admin',title,keepBoth} = {}) {
  const meta = encodeURIComponent(JSON.stringify({name,folder,title,keepBoth}));
  return request('/'+id,{method:'PUT',token,headers:{'X-AZOBSS-Document-Metadata':meta,'Content-Type':type},body});
}

test('enforces administrator authentication, configured database and private storage', async () => {
  assert.equal((await request('/status',{token:''})).status,401);
  assert.equal((await request('/status',{token:'revoked'})).status,403);
  assert.equal((await request('/status',{token:'customer'})).status,403);
  assert.equal((await request('/status',{token:'staff',headers:{'x-admin-key':'test'}})).status,403);
  assert.equal((await request('/status',{token:'',headers:{'x-admin-key':'test'}})).status,401);
  assert.deepEqual(await (await request('/status')).json(),{ok:true,maxBytes:256,cameraJpegQuality:0.95,malwareScannerConfigured:false,mfaRequired:false});
  available = false;
  assert.equal((await request('/status')).status,503);
  available = true;
  configuredStorage = false;
  assert.equal((await request('/status')).status,503);
  configuredStorage = true;
  privateStorage = false;
  assert.equal((await request('/status')).status,503);
  assert.equal((await upload(randomUUID(),'private')).status,503);
  privateStorage = true;
});

test('creates top-level categories and nested folders, preserving the originals when title and folder change', async () => {
  const initial = await (await request('/folders')).json();
  assert.equal(initial.folders.length,15);
  const top = await (await send('/folders',{name:'Accounts FY2026',parentId:''})).json();
  const nested = await (await send('/folders',{name:'December',parentId:top.folder.id})).json();
  assert.equal(top.folder.parentId,'');
  assert.equal(nested.folder.parentId,top.folder.id);
  const missing = await send('/folders',{name:'Unknown parent',parentId:randomUUID()});
  assert.equal(missing.status,404);
  const id = randomUUID();
  const input = 'Synthetic receipt total RM93.20';
  const result = await upload(id,input,{folder:nested.folder.id,title:'December Retail Receipt'});
  assert.equal(result.status,201);
  const {document} = await result.json();
  assert.deepEqual(Object.keys(document).sort(),['contentType','createdAtMs','folderId','id','originalName','size','title']);
  assert.equal(document.folderId,nested.folder.id);
  assert.equal((await request('/'+id+'/original',{token:'customer'})).status,403);
  assert.equal((await request('/'+id+'/original',{token:''})).status,401);
  const original = await request('/'+id+'/original');
  assert.equal(original.status,200);
  assert.equal(original.headers.get('cache-control'),'private, no-store');
  assert.match(original.headers.get('content-disposition'),/^attachment; filename\*=UTF-8''Acme%20Receipt\.txt$/);
  assert.equal(await original.text(),input);
  assert.equal((await request('/'+id+'/preview')).status,415);

  const update = await send('/'+id,{title:'Viewnet Disbursement',folder:top.folder.id},'PATCH');
  assert.equal(update.status,200);
  assert.equal((await update.json()).document.folderId,top.folder.id);
  const search = await (await send('/search',{q:'VIEWNÉT',folder:top.folder.id})).json();
  assert.equal(search.rows[0].title,'Viewnet Disbursement');
  assert.deepEqual((await (await send('/search',{q:'December',folder:nested.folder.id})).json()).rows,[]);
  assert.equal(await (await request('/'+id+'/original')).text(),input);
  const repeat = await upload(id,input,{folder:nested.folder.id,title:'December Retail Receipt'});
  assert.equal(repeat.status,201);
  assert.equal((await repeat.json()).document.title,'Viewnet Disbursement');
});

test('rejects unsupported, malformed, oversized and empty files', async () => {
  const png = Buffer.alloc(16);
  Buffer.from([137,80,78,71,13,10,26,10]).copy(png);
  const imageId = randomUUID();
  assert.equal((await upload(imageId,png,{name:'receipt.png',type:'image/png'})).status,201);
  assert.equal((await request('/'+imageId+'/preview',{token:''})).status,401);
  assert.equal((await request('/'+imageId+'/preview',{token:'customer'})).status,403);
  const preview = await request('/'+imageId+'/preview');
  assert.equal(preview.status,200);
  assert.equal(preview.headers.get('Content-Type'),'image/png');
  assert.equal(preview.headers.get('Cache-Control'),'private, no-store');
  assert.equal(preview.headers.has('Content-Disposition'),false);
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()),png);
  assert.equal((await upload(randomUUID(),png.subarray(0,8),{name:'receipt.png',type:'image/png'})).status,415);
  assert.equal((await upload(randomUUID(),'<svg/>',{name:'receipt.svg',type:'image/svg+xml'})).status,415);
  assert.equal((await upload(randomUUID(),Buffer.from([0xff]),{name:'receipt.txt'})).status,415);
  assert.equal((await upload(randomUUID(),'text',{name:'receipt.pdf',type:'application/pdf'})).status,415);
  assert.equal((await upload(randomUUID(),'text',{name:'../receipt.txt'})).status,400);
  assert.equal((await upload(randomUUID(),'x'.repeat(257))).status,413);
  assert.equal((await upload(randomUUID(),'')).status,400);
});

test('reconciles interrupted uploads and stores only one immutable original for concurrent retries', async () => {
  const id = randomUUID();
  const before = stored;
  failNextFinalization = true;
  assert.equal((await upload(id,'Retry content',{title:'Retry recovery'})).status,503);
  assert.equal((await request('/'+id+'/original')).status,404);
  assert.deepEqual((await (await send('/search',{q:'Retry recovery'})).json()).rows,[]);
  const successes = await Promise.all([upload(id,'Retry content',{title:'Retry recovery'}),upload(id,'Retry content',{title:'Retry recovery'})]);
  assert.deepEqual(successes.map(result => result.status),[201,201]);
  assert.equal(stored,before+1);
  assert.equal(await (await request('/'+id+'/original')).text(),'Retry content');
  assert.equal((await upload(id,'Different content')).status,409);
});

test('search cursor uses the document id as a tiebreaker and summary totals all ready documents', async () => {
  for (let n = 1; n <= 26; n++) {
    assert.equal((await upload(randomUUID(),'summary '+n,{name:'match-'+n+'.txt'})).status,201);
  }
  const first = await (await send('/search',{folder:'expenses',q:'match'})).json();
  assert.equal(first.rows.length,24);
  const next = await (await send('/search',{folder:'expenses',q:'match',cursor:first.nextCursor})).json();
  assert.equal(next.rows.length,2);
  assert.equal(next.nextCursor,'');
  assert.equal(new Set([...first.rows,...next.rows].map(row => row.id)).size,26);
  assert.equal((await send('/search',{cursor:'bad'})).status,400);
  const summary = await (await request('/summary')).json();
  assert.equal(summary.total,29);
  assert.equal(summary.thisMonth,summary.total);
  assert.equal(summary.bytes,[...objects.values()].reduce((total,object) => total + object.bytes.length,0));
});

test('stores a reviewed receipt crop and title without replacing the original or opening access', async () => {
  const id = randomUUID();
  const png = Buffer.alloc(16);
  Buffer.from([137,80,78,71,13,10,26,10]).copy(png);
  png[15] = 1;
  assert.equal((await upload(id,png,{name:'original.png',type:'image/png'})).status,201);
  const endpoint = '/'+id+'/receipt';
  assert.equal((await request(endpoint,{token:'customer'})).status,403);
  const draft = {supplier:'Kedai Sintetik',reference:'R-9',date:'2026-12-18',amount:'19.80',currency:'MYR',text:'Mock notebook order',page:1,
    crop:{left:1000,top:1000,width:8000,height:8000},source:'ocr',confidence:91,rename:true};
  assert.equal((await send(endpoint,{...draft,date:'2026-02-31'},'PATCH')).status,400);
  assert.equal((await send(endpoint,{...draft,page:2},'PATCH')).status,400);
  const save = await send(endpoint,draft,'PATCH');
  assert.equal(save.status,200);
  const {document,receipt} = await save.json();
  assert.equal(document.receiptName,'2026-12-18_KEDAI-SINTETIK_R-9_RM19.80.png');
  assert.equal(document.originalName,'original.png');
  assert.deepEqual(receipt.crop,draft.crop);
  assert.equal((await (await request(endpoint)).json()).receipt.text,draft.text);
  assert.equal((await (await send('/search',{q:'notebook order'})).json()).rows[0].id,id);
  await send('/'+id,{title:'Manually edited',folder:'expenses'},'PATCH');
  assert.equal((await (await send('/search',{q:'notebook order'})).json()).rows[0].id,id);
  assert.deepEqual(Buffer.from(await (await request('/'+id+'/original')).arrayBuffer()),png);
});

test('warns about identical uploads before writing originals and explicitly keeps both', async () => {
  const first = randomUUID(), second = randomUUID();
  const body = 'Synthetic binary duplicate';
  const before = stored;
  assert.equal((await upload(first,body)).status,201);
  const rejected = await upload(second,body);
  assert.equal(rejected.status,409);
  assert.equal((await rejected.json()).duplicateDocuments[0].id,first);
  assert.equal(stored,before+1);
  assert.equal((await upload(second,body,{keepBoth:true})).status,201);
  assert.equal(stored,before+2);
  const {duplicates} = await (await request('/'+second+'/insights')).json();
  assert.deepEqual(duplicates.map(d=>[d.id,d.level]),[[first,'same-file']]);
});

test('auto-files reviewed supplier invoices, detects OCR matches and validates record links', async () => {
  const first=randomUUID(), second=randomUUID(), unrelated=randomUUID();
  const makeImage = n => Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,n]);
  const draft = {supplier:'Viewnet',reference:'VN-1965',date:'2026-12-18',amount:'135.90',currency:'MYR',
    text:'Viewnet Invoice computer storage peripherals wholesale purchase reference',page:1,
    crop:{left:0,top:0,width:10000,height:10000},source:'ocr',confidence:96,rename:true,autoCategory:true};
  for (const [i,id] of [first,second,unrelated].entries()) {
    const folder = i===1 ? 'expenses' : 'other';
    assert.equal((await upload(id,makeImage(10+i),{name:'Supplier Invoice.png',folder,type:'image/png'})).status,201);
    const response = await send('/'+id+'/receipt',i===2 ? {...draft,reference:'VN-1562'} : draft,'PATCH');
    assert.equal(response.status,200);
    assert.equal((await response.json()).document.folderId,i===1 ? 'expenses' : 'supplier');
  }
  const {duplicates} = await (await request('/'+first+'/insights')).json();
  assert.deepEqual(duplicates.map(row=>[row.id,row.level]),[[second,'possible']]);

  const sales = db.collection('receipts');
  await sales.doc('manual-123').set({source:'admin-manual-sale',invoiceNo:'VN-1965',status:'paid',gross:135.9,customerEmail:'private@example.test'});
  await sales.doc('internal-settings').set({source:'admin-auto-invoice-edit',invoiceNo:'VN-1965'});
  const service = db.collection('serviceBookings');
  await service.doc('srv-123').set({bookingId:'srv-123',invoiceNo:'VN-1965',status:'confirmed'});
  const endpoint = '/'+first+'/related-records';
  const result = await (await send(endpoint,{type:'sales',q:'VN-1965'})).json();
  assert.deepEqual(result.records.map(row=>row.id),['manual-123']);
  assert.equal(result.records[0].customerEmail,undefined);
  assert.equal((await send(endpoint,{action:'link',type:'sales',targetId:'internal-settings'},'PATCH')).status,404);
  assert.equal((await send(endpoint,{action:'link',type:'sales',targetId:'manual-123'},'PATCH')).status,200);
  assert.equal((await send(endpoint,{action:'link',type:'sales',targetId:'manual-123'},'PATCH')).status,200);
  assert.equal((await send(endpoint,{action:'link',type:'service',targetId:'srv-123'},'PATCH')).status,200);
  assert.equal((await send(endpoint,{action:'link',type:'document',targetId:second},'PATCH')).status,200);
  const {linked} = await (await request('/'+first+'/insights')).json();
  assert.equal(linked.length,3);
  assert.equal((await (await request('/'+second+'/insights')).json()).linked[0].id,first);
  assert.equal((await send(endpoint,{action:'unlink',type:'document',targetId:second},'PATCH')).status,200);
  assert.deepEqual((await (await request('/'+second+'/insights')).json()).linked,[]);
  assert.equal((await sales.doc('manual-123').get()).data().status,'paid');
  assert.equal((await request('/'+first+'/insights',{token:'customer'})).status,403);
});

