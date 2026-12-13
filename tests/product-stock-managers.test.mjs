import test from 'node:test';
import assert from 'node:assert/strict';
import {managerPositions} from '../netlify/product/stock-managers.mjs';

const june=Date.parse('2026-08-15T05:00:00Z');
const september=Date.parse('2026-11-17T05:00:00Z');
const rows=(symbol,now=september)=>managerPositions('XNAS:'+symbol+':USD',now);
const position=(symbol,manager,now)=>rows(symbol,now).find(r=>r.manager.startsWith(manager));

test('whole filing day embargo, exact class and grouped non-option share totals',()=>{
  assert.deepEqual(rows('AAPL',june-1),[]);
  for(const at of [june,september-1]){
    const [a]=rows('AAPL',at);
    assert.equal(a.period,'2026-06-30');
    assert.equal(a.previousShares,null);
    assert.equal(a.changePct,null);
    assert.equal(a.availableAt,new Date(june).toISOString());
    assert.match(a.url,/56757\.xml$/);
  }
  const a=position('AAPL','Berkshire');
  assert.equal(a.period,'2026-09-30');
  assert.equal(a.availableAt,new Date(september).toISOString());
  assert.equal(a.shares,227917808);
  assert.equal(a.changePct,0);
  assert.equal(a.url,'https://www.sec.gov/Archives/edgar/data/1067983/000119312526463399/xslForm13F_X02/60471.xml');
  assert.equal(position('GOOGL','Berkshire').shares,78791167);
  assert.equal(position('GOOG','Berkshire').shares,27188433);
  assert.equal(position('GOOG','Tiger'),undefined);
});

test('managers retain distinct quarter changes and missing holdings remain unknown',()=>{
  assert.equal(rows('MSFT').length,3);
  const ms=position('MSFT','Pershing');
  assert.equal(ms.previousShares,6206730);
  assert.equal(ms.shares,4064779);
  assert.ok(Math.abs(ms.changePct-100*(4064779/6206730-1))<0.00005);
  assert.match(ms.url,/2026053\/000117266126005427/);
  assert.equal(position('MSFT','Tiger').changePct,0);
  assert.ok(position('MSFT','Coatue').changePct>0);
  assert.equal(position('AMD','Coatue',june).shares,95987);
  assert.equal(position('AMD','Coatue'),undefined);
  const [crm]=managerPositions('XNYS:CRM:USD',september);
  assert.equal(crm.previousShares,null);
  assert.equal(crm.changePct,null);
  assert.equal(crm.shares,8032477);
});

test('rejects unverified identifiers and clocks, returns detached data',()=>{
  for(const id of ['AAPL','XNYS:AAPL:USD','XNAS:CRM:USD','XNAS:AAPL:EUR','XNAS:aapl:USD','constructor',null,{},'XNAS:XYZ:USD'])
    assert.deepEqual(managerPositions(id,september),[]);
  for(const at of [undefined,NaN,Infinity,Number.MAX_SAFE_INTEGER,null,'today'])
    assert.deepEqual(managerPositions('XNAS:NVDA:USD',at),[]);
  const previous=rows('NVDA');
  previous[0].shares=1;
  assert.equal(position('NVDA','Tiger').shares,12000000);
});
