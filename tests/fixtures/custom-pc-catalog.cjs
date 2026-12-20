'use strict';
// Frozen public Viewnet catalogue subset from the accepted 16 December 2026 release.
// Tests for valid purchases must remain repeatable when a later supplier feed is partial.
const path = require('node:path');
const {loadViewnetProducts,publicViewnetProducts} = require('../../lib/azobss-viewnet-catalog-v1526');
const data = require('./custom-pc-viewnet-2026-12-16.json');
const catalog = loadViewnetProducts({rootDir:path.resolve(__dirname,'../..'),env:{},catalogData:data});
const pub = {latestSourceDate:data.latestSourceDate,products:publicViewnetProducts(catalog)};
module.exports = {catalog,pub};
