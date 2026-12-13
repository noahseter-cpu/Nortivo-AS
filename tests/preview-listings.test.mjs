import assert from 'node:assert/strict';
import {test} from 'node:test';
import {previewListings} from '../scripts/preview-listings.mjs';
import {normalizeCatalog} from '../netlify/product/providers-data.mjs';

test('a missing or unverified local snapshot falls back to known listings and never substitutes pricing',async()=>{
  for(const read of [async()=>{throw Object.assign(new Error(),{code:'ENOENT'});},async()=>Buffer.from('damaged')]){
    const listings=await previewListings(read);
    assert.equal(listings.metadata.source,'Nortivo research directory');
    assert.equal(listings.search('META')[0].mic_code,'XNAS');
    const [spy]=normalizeCatalog({data:listings.search('SPY')});
    assert.equal(spy.id,'ARCX:SPY:USD');
    assert.equal(spy.assetType,'etf');
    assert.deepEqual(listings.search('AMD'),[]);
    assert.deepEqual(listings.search(''),[]);
    assert.equal(Object.hasOwn(listings.search('MSFT')[0],'price'),false);
  }
});

test('verified Nasdaq Trader snapshot matches ticker, company name, venue and class with exact matches first',async t=>{
  const listings=await previewListings();
  if(listings.metadata.source!=='Nasdaq Trader')return t.skip('Optional research snapshot unavailable');
  assert.equal(listings.metadata.listingDate,'2026-12-11');
  assert.equal(listings.size,7862);
  assert.equal(listings.equities,3731);
  for(const [query,id,type='stock'] of [
    ['a','XNYS:A:USD'],['F','XNYS:F:USD'],['AMD','XNAS:AMD:USD'],['NVIDIA','XNAS:NVDA:USD'],
    ['brk-b','XNYS:BRK.B:USD'],['Berkshire Hathaway','XNYS:BRK.A:USD'],['Coca Cola Company','XNYS:KO:USD'],
    ['PLTR','XNAS:PLTR:USD'],['JPM','XNYS:JPM:USD'],['SPY','ARCX:SPY:USD','etf'],['QQQ','XNAS:QQQ:USD','etf']
  ]){
    const rows=listings.search(query);
    assert.ok(rows.length<=30);
    const result=normalizeCatalog({data:rows});
    assert.equal(result[0]?.id,id,query);
    assert.equal(result[0].assetType,type);
  }
  for(const symbol of ['ZZZTT','GOOGM','AACIW','AMJ','AZUL','AACG','AMJB'])
    assert.ok(!listings.search(symbol).some(row=>row.symbol===symbol),symbol);
});
