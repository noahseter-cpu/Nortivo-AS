import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {issuerGlyph} from '../dist/terminal/issuer-logos.mjs';

const dist=new URL('../dist/',import.meta.url);
const sprite=await readFile(new URL('terminal/issuers/marks.svg',dist),'utf8');

test('watchlist and chart use local company marks with stable share class aliases',()=>{
  for(const ticker of ['AAPL','TSLA','NVDA','MSFT','AMZN','GOOG','META','AMD','SPY','NFLX']){
    const markup=issuerGlyph(ticker);
    const match=markup.match(/href="\/terminal\/issuers\/marks.svg#([a-z0-9]+)"/);
    assert.ok(match,ticker);
    assert.ok(sprite.includes('<symbol id="'+match[1]+'"'),ticker);
    assert.equal(issuerGlyph(' '+ticker.toLowerCase()+' '),markup);
  }
  assert.equal(issuerGlyph('GOOG'),issuerGlyph('GOOGL'));
  assert.equal(issuerGlyph('BRK.A'),issuerGlyph('BRK.B'));
  assert.equal(issuerGlyph('SPY'),issuerGlyph('STT'));
});
test('unmapped or invalid symbols never create URLs or inject text into the terminal',()=>{
  for(const ticker of ['UNKNOWN-TICKER','../company','https://example.org','<img>','__proto__','',undefined,null,{},0]){
    assert.equal(issuerGlyph(ticker),'');
  }
});
test('the catalog points to available local images and emits no third-party requests',async()=>{
  const index=await readFile(new URL('market-edition/assets/search-index.js',dist),'utf8');
  const tickers=new Set(Array.from(index.matchAll(/g:"Companies",t:".*?",m:"([^"]+)",u:"companies\//g),m=>m[1]));
  const paths=new Set();
  for(const ticker of tickers){
    const logo=issuerGlyph(ticker);
    if(!logo||logo.startsWith('<svg'))continue;
    const result=logo.match(/src="\/(market-edition\/companies\/[a-z0-9_-]+\/logo\.(?:png|svg))"/);
    assert.ok(result,ticker);
    paths.add(result[1]);
  }
  assert.ok(paths.size>1400);
  for (const path of paths)assert.ok((await stat(new URL(path,dist))).size>0,path);
});
