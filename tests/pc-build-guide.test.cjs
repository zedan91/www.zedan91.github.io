'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assess } = require('../assets/js/azobss-pc-build-guide');
const catalog = require('../assets/js/azobss-pc-builder-v1546');

const products = require('../PC-Build/viewnet-storefront-v1526.json').products;
const component = (id, cat, qty = 1) => {
  const product = products.find(row => row.id === 'VNP-' + id);
  assert.ok(product, id);
  return { cat, p: { ...product, label: catalog.categoryFor(product) ? product.displayName : product.name }, qty };
};
const cpu = component('4512115b5dc0--0', 'amd-cpu');
const memory = qty => component('c28b40d0cf37--0', 'ram', qty);
const fps = (result, name, resolution = '1080p') => result.recommendedGames.find(game => game.label === name).benchmarks[resolution]?.value;
const fit = (result, name) => result.software.find(app => app.name === name).fit?.level;

test('Build Sendiri reassesses an integrated GPU, a dedicated GPU, a changed resolution and missing benchmark data', () => {
  const integrated = assess([cpu, memory(2)]);
  assert.equal(integrated.spec.ram, 16);
  assert.equal(integrated.spec.modules, 2);
  assert.equal(fps(integrated, 'VALORANT'), 192);
  assert.equal(fps(assess([cpu, memory(1)]), 'VALORANT'), undefined);

  const gpu3050 = component('3f782a6cc664--0', 'gpu');
  const discrete = assess([cpu, memory(2), gpu3050]);
  assert.equal(fps(discrete, 'VALORANT'), 370);
  assert.equal(fps(discrete, 'VALORANT', '1440p'), 236);
  assert.equal(fps(discrete, 'VALORANT', '4K'), 114);
  assert.equal(fps(discrete, 'Minecraft for Windows'), undefined);
  assert.equal(fps(assess([memory(2), gpu3050]), 'VALORANT'), undefined);
  assert.equal(fps(assess([cpu, memory(2), gpu3050], true), 'VALORANT'), undefined);
});

test('Software fit responds to RAM and SSD while integrated shared memory stays unverified', () => {
  const gpu = component('ad7efab2e9a7--0', 'gpu');
  const ssd = component('e46398678464--1', 'ssd');
  assert.equal(fit(assess([cpu, memory(2)]), 'Blender'), 'check');
  assert.equal(fit(assess([cpu, memory(2), gpu]), 'AutoCAD 2026'), 'basic');
  assert.equal(fit(assess([cpu, memory(4), gpu]), 'AutoCAD 2026'), 'good');
  assert.equal(fit(assess([cpu, memory(4), gpu]), 'Adobe Premiere'), 'basic');
  const withStorage = assess([cpu, memory(4), gpu, ssd]);
  assert.equal(withStorage.spec.ssdGB, 1000);
  assert.equal(fit(withStorage, 'Adobe Premiere'), 'good');
});

test('A verified price never confirms stock and withdrawn fallbacks cannot be selected', () => {
  const policy = { ok: true, hiddenProductIds: [], hiddenStoreIds: [] };
  const verified = { id: 'VNP-example--0', sourceStatus: 'verified', availability: 'unknown', available: false };
  assert.equal(catalog.priceCurrent(verified), true);
  assert.equal(catalog.stockConfirmed(verified), false);
  assert.equal(catalog.stockConfirmed({ ...verified, availability: 'available', available: true }), true);
  assert.deepEqual(catalog.mergeProducts([{ ...verified, sourceStatus: 'not_quoted' }], [], policy), []);
  const old = { ...verified, price: 100, sourceLatestDate: '2026-12-23' };
  const fresh = { ...old, price: 120, sourceLatestDate: '2026-12-24' };
  assert.equal(catalog.mergeProducts([old], [fresh], policy)[0].price, 120);
  assert.equal(catalog.mergeProducts([fresh], [old], policy)[0].price, 120);
});
