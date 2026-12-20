'use strict';

const {Worker, isMainThread, parentPort, workerData} = require('node:worker_threads');
const MAX_PIXELS = 24_000_000;

async function decode(bytes) {
  const heif = require('libheif-js/wasm-bundle');
  const images = new heif.HeifDecoder().decode(bytes);
  if (!images.length || images.length > 12) throw Error('Unsupported HEIC image collection.');
  const image = images.find(item => item.is_primary()) || images[0];
  const width = image.get_width(), height = image.get_height();
  if (!width || !height || width * height > MAX_PIXELS) throw Error('HEIC dimensions exceed the limit.');
  const rendered = await new Promise((resolve, reject) => image.display({
    data: new Uint8ClampedArray(width * height * 4), width, height
  }, result => result ? resolve(result.data) : reject(Error('HEIC decode failed.'))));
  return require('sharp')(Buffer.from(rendered), {raw:{width,height,channels:4}})
    .resize({width:2200,height:2200,fit:'inside',withoutEnlargement:true})
    .flatten({background:'#fff'}).jpeg({quality:90}).toBuffer();
}

let processing = 0;
async function convertHeic(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 12 * 1024 * 1024 || bytes.length < 16 ||
      bytes.toString('ascii',4,8) !== 'ftyp' || !/heic|heix|hevc|hevx|mif1|msf1/.test(bytes.toString('ascii',8,64))) {
    throw Error('Invalid HEIC container.');
  }
  if (processing >= 1) throw Object.assign(Error('Image processing is busy. Retry shortly.'),{code:'HEIC_BUSY'});
  processing++;
  let worker;
  try {
    worker = new Worker(__filename,{workerData:bytes,resourceLimits:{maxOldGenerationSizeMb:128}});
    return await new Promise((resolve,reject) => {
      const timeout = setTimeout(() => reject(Error('HEIC decoding timed out.')),15_000);
      const complete = callback => value => {clearTimeout(timeout);callback(value);};
      worker.once('message',complete(result => result.error ? reject(Error(result.error)) : resolve(Buffer.from(result.bytes))));
      worker.once('error',complete(reject));
      worker.once('exit',complete(() => reject(Error('HEIC decoder stopped.'))));
    });
  } finally {
    if (worker) await worker.terminate();
    processing--;
  }
}

if (!isMainThread) {
  decode(Buffer.from(workerData)).then(bytes => parentPort.postMessage({bytes}),error => parentPort.postMessage({error:error.message}));
}
module.exports = {convertHeic};
