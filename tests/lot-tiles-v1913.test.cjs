const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('fs'),vm=require('node:vm');
const src=fs.readFileSync(require('path').resolve(__dirname,'../assets/js/azobss-lot-selection-map.js'),'utf8');
test('Only cadastral images use the AZOBSS tile service. Retry once, then use the original endpoint.',()=>{
 const ctx={window:{location:new URL('https://www.azobss.com/PA-BM/'),setTimeout:fn=>fn()},BACKEND_BASE:'https://backend.example',URL,settled:false,cadastralReloadSerial:0,cadastralTileStates:new Map(),jupemTileRetryCounts:new WeakMap()};
 vm.runInNewContext(src.slice(src.indexOf('const tileOrigin ='),src.indexOf('function scheduleCadastralTileStatus'))+src.slice(src.indexOf('function retryFailedJupemTile'),src.indexOf('function markJupemTileLoaded')),ctx);
 const tile={src:ctx.cadastralTileUrl('2','10','lots'),isConnected:true,dataset:{}};
 a.equal(new URL(tile.src).hostname,'azobss-lot-tiles.zedan9107.workers.dev');
 a.match(tile.src,/negeri=10&scope=adjacent&layerMode=lots/);
 a.doesNotMatch(ctx.cadastralTileUrl('1','01'),/adjacent/);
 ctx.retryFailedJupemTile({tile});a.match(tile.src,/workers.dev.*_azretry=1/);
 ctx.retryFailedJupemTile({tile});a.match(tile.src,/backend.example.*scope=adjacent&layerMode=lots.*_azretry=2/);
 const last=tile.src;ctx.retryFailedJupemTile({tile});a.equal(tile.src,last);a.equal(tile.dataset.retryExhausted,'1');
});
