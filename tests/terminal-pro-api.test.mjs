import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { aliases, operations, resolveOperation, TERMINAL_PATH } from '../netlify/product/api-contract.mjs';
import { createTerminalProApi } from '../netlify/product/terminal-api.mjs';
import { createInitialState } from '../netlify/terminal/engine.mjs';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import { sha256, csrfToken } from '../netlify/terminal/security.mjs';
import { startSandbox } from '../services/terminal-pro/local.mjs';
import { publicStatus } from '../services/terminal-pro/status.mjs';

test('contract is unique and preserves the product API methods and aliases', () => {
  assert.equal(operations.filter(op => op.method === 'GET').length, 26);
  assert.equal(operations.filter(op => op.method === 'POST').length, 46);
  for (const op of operations) assert.equal(resolveOperation(op.method,op.action), op);
  assert.equal(Object.keys(aliases).length,8);
  for (const [name, target] of Object.entries(aliases)) {
    const op = operations.find(value => value.action === target);
    assert.equal(resolveOperation(op.method, name), op);
  }
  assert.equal(resolveOperation('POST','product-quotes'), undefined);
  assert.equal(resolveOperation('GET','product-ai'), undefined);
});

test('standalone API requires product mode and never dispatches unrelated site actions', async () => {
  const disabled = createTerminalProApi({env:{}});
  assert.equal((await disabled({})).statusCode,404);
  const api = createTerminalProApi({env:{PRODUCT_ENABLED:'true'}});
  for (const action of ['community-forum','market-league','workflow-chat']) {
    const result = await api({httpMethod:'POST',queryStringParameters:{action}});
    assert.equal(result.statusCode,404);
  }
});

test('loopback backend boots without credentials, serves a read-only replay and ends the session', async t => {
  const { origin, close } = await startSandbox();
  t.after(close);
  let cookie, csrf;
  async function request(action, body) {
    const result = await fetch(origin + TERMINAL_PATH + '?action=' + action, {
      method:body ? 'POST':'GET', body:body && JSON.stringify(body),
      headers:{origin,'content-type':'application/json',...(cookie && {cookie}),...(csrf && {'x-csrf-token':csrf})},
    });
    const data = await result.json();
    return {status:result.status, data, headers:result.headers};
  }
  assert.equal((await request('product-entry')).data.capabilities.demoReadOnly,true);
  const plans = await request('product-pricing');
  assert.equal(plans.data.availability.pro.ready,false);
  assert.equal((await request('product-quotes')).status,401);
  assert.equal((await request('product-crypto')).status,401);
  const guest = await request('guest',{});
  assert.equal(guest.status,200);
  cookie = guest.headers.get('set-cookie').split(';')[0];
  csrf = guest.data.csrfToken;
  assert.equal((await request('session')).data.user.kind,'guest');
  assert.equal((await request('market&mode=sample')).data.mode,'sample');
  assert.equal((await request('command',{})).data.error.code,'DEMO_READ_ONLY');
  assert.equal((await request('product-strategy',{})).data.error.code,'ACCOUNT_REQUIRED');
  assert.equal((await request('product-market-watch',{})).data.error.code,'ACCOUNT_REQUIRED');
  assert.equal((await request('product-stock-analysis',{})).data.error.code,'ACCOUNT_REQUIRED');
  assert.equal((await request('product-crypto',{operation:'start'})).data.error.code,'ACCOUNT_REQUIRED');
  assert.equal((await request('logout',{})).status,200);
  assert.equal((await request('product')).status,401);
  assert.equal((await fetch(origin + '/')).status,404);
});

test('customer Pro requests use entitled quotes and persist a strategy exactly once with local fixtures', async t => {
  const store = await createLocalStore(':memory:');
  t.after(() => store.close());
  const now = Date.parse('2026-12-11T17:00:00Z'), userId = randomUUID(), origin = 'https://invest.nortivo.no';
  const env = {
    PRODUCT_ENABLED:'true', TERMINAL_ORIGIN:origin, TERMINAL_SESSION_SECRET:randomBytes(48).toString('hex'),
    TWELVE_DATA_API_KEY:'local-fixture', PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({
      market:{provider:'twelve',externalDisplay:true,markets:['US'],documentRef:'fixture-only',validUntil:'2099-01-01T00:00:00Z',nonDisplay:true,delayMinutes:0},
    }),
  };
  await store.createUser({id:userId,kind:'user',email:'pro@example.test',password_hash:'unused',created_at:now,expires_at:null},createInitialState({now}));
  await store.product.transact([{ns:'accounts',key:userId,ownerId:userId,expectedVersion:null,
    value:{emailVerified:true,billing:{tier:'pro',paidUntil:now+60000}}}]);
  const token = randomBytes(32).toString('base64url');
  await store.createSession({token_hash:sha256(token),user_id:userId,created_at:now,expires_at:now+60000});
  const called = [];
  const api = createTerminalProApi({store,env,now:()=>now,fetcher:async input => {
    const url = new URL(input);
    called.push(url.host+url.pathname);
    return Response.json({symbol:'AAPL',mic_code:'XNAS',currency:'USD',close:'201.50',previous_close:'201.00',
      timestamp:Math.floor(now/1000),is_market_open:true});
  }});
  async function call(action, body, params={}) {
    const query = new URLSearchParams({action,...params});
    const res = await api({httpMethod:body?'POST':'GET',rawUrl:origin+TERMINAL_PATH+'?'+query,body:body && JSON.stringify(body),
      headers:{origin, 'content-type':'application/json',cookie:'nortivo_terminal='+token,
        'x-csrf-token':csrfToken(token,env.TERMINAL_SESSION_SECRET),'x-nf-client-connection-ip':'127.0.0.1'}});
    const data = JSON.parse(res.body);
    assert.equal(res.statusCode,200,data.error?.code);
    return data;
  }
  assert.equal((await call('product-entry')).product.entitlements.tier,'pro');
  const instrumentId='XNAS:AAPL:USD';
  const {quote} = await call('product-quotes',null,{instrumentId});
  assert.equal(quote.freshness,'current');
  assert.equal(quote.receivedAt,new Date(now).toISOString());
  assert.equal(quote.instrumentId,instrumentId);
  const body = {requestId:randomUUID(),strategy:{instrumentId,fast:20,slow:50,quantity:'1',mode:'paper',connectionId:'',enabled:false}};
  const first=await call('product-strategy',body), second=await call('product-strategy',body);
  assert.equal(first.strategy.id, second.strategy.id);
  assert.equal((await call('product-strategy')).strategies.length,1);
  assert.deepEqual(called,['api.twelvedata.com/quote']);
});

test('public preflight reads only anonymous status and excludes upstream data from logs', async () => {
  const good={configured:true,permissionsReady:true,reachable:true,freshness:'current'};
  const readiness=Object.fromEntries(['email','market','news','calendar','strategy','ai','broker','worker'].map(name=>[name,{...good}]));
  readiness.market.customerExecutionFeed=true;
  readiness.broker.purchasable=true;
  readiness.strategy.supported=true;
  const fake=async(url,options)=>{
    assert.equal(options.method,'GET');
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    const action=new URL(url).searchParams.get('action');
    if (action==='product-entry') return Response.json({sessionKind:null,product:null,capabilities:{productEnabled:true,signupEnabled:true,emailVerification:true,mfa:true}});
    assert.equal(action,'product-plans');
    return Response.json({readiness,availability:{pro:{ready:true,missing:[],configured:true}},plans:[{tier:'pro',prices:{
      month:{interval:'month',currency:'USD',amount:7500},year:{interval:'year',currency:'USD',amount:72000},
    }}]});
  };
  assert.equal((await publicStatus(fake)).publicChecksPass,true);
  readiness.ai={...good,reachable:false,reason:'do not print raw upstream data'};
  const result=await publicStatus(fake);
  assert.equal(result.publicChecksPass,false);
  assert.deepEqual(result.blocked,['ai']);
  assert(!JSON.stringify(result).includes('do not print'));
  await assert.rejects(publicStatus(async()=>Response.json({})), /Unexpected public response/);
});

test('explicit customer checks isolate commercial health from the private owner feed', async t => {
  const {handleIntegrations} = await import('../netlify/product/providers.mjs');
  const {createOwnerGrant} = await import('../netlify/product/owner.mjs');
  const local=await createLocalStore(':memory:');
  t.after(()=>local.close());
  // The synthetic provider reports an open market. Keep its observation,
  // request and delivery inside the same session even on weekends.
  const now=Date.parse('2026-12-11T17:00:00Z'), calls=[];
  const ctx={store:local.product,now:now-2000,clock:()=>now,user:{kind:'user',id:randomUUID()},account:{emailVerified:true,access:createOwnerGrant(now)},
    env:{PRODUCT_OWNER_MARKET_PROVIDER:'nortivo',TWELVE_DATA_API_KEY:'fixture',
      PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market:{provider:'twelve',externalDisplay:true,markets:['US'],
        documentRef:'fixture-only',validUntil:'2099-01-01T00:00:00Z',delayMinutes:0,nonDisplay:true}})},
    fetcher:async url=>{
      calls.push(new URL(url).host);
      return Response.json({symbol:'AAPL',mic_code:'XNAS',currency:'USD',close:'210.50',is_market_open:true,timestamp:Math.floor(now/1000)});
    }};
  const payload={requestId:randomUUID(),audience:'customer',services:['market']};
  const check = context => handleIntegrations(context,'product-health-probe',payload);
  await assert.rejects(check({...ctx,account:{}}),{code:'ADMIN_REQUIRED'});
  await assert.rejects(handleIntegrations(ctx,'product-health-probe',{...payload,services:['ai']}),{code:'INVALID_PROBE'});
  const result=await check(ctx);
  assert.equal(result.results.market.success,true);
  assert.equal(result.readiness.market.provider,'Twelve Data');
  assert.equal(result.readiness.market.customerExecutionFeed,true);
  assert.equal(ctx.env.PRODUCT_OWNER_MARKET_PROVIDER,'nortivo');
  assert.equal(await ctx.store.get('provider_health','owner_market'),null);
  assert.deepEqual(calls,['api.twelvedata.com']);
});

import { deliver } from '../netlify/product/auth.mjs';

async function mailCheck(t){
  const store=await createLocalStore(':memory:');
  t.after(()=>store.close());
  const origin='https://invest.nortivo.no', now=Date.parse('2026-12-11T17:00Z');
  const env={PRODUCT_ENABLED:'true',TERMINAL_ORIGIN:origin,TERMINAL_SESSION_SECRET:randomBytes(48).toString('hex'),RESEND_API_KEY:'fake-mail-only',AUTH_FROM_EMAIL:'hello@example.test'};
  const ctx={env,store:store.product,origin,now,fetcher:async()=>Response.json({id:'synthetic'})};
  const send=()=>deliver(ctx,'person@example.test','synthetic','verify','en');
  const status=async()=>{
    const api=createTerminalProApi({store,env,now:()=>now,fetcher:ctx.fetcher});
    const result=await api({httpMethod:'GET',rawUrl:origin+TERMINAL_PATH+'?action=product-plans',headers:{origin,'x-nf-client-connection-ip':'127.0.0.1'}});
    assert.equal(result.statusCode,200);
    return JSON.parse(result.body).readiness.email;
  };
  return {ctx,send,status};
}

test('an accepted account email survives a failed provider health write',async t=>{
  const {ctx,send}=await mailCheck(t);
  ctx.store={...ctx.store,get:async()=>{throw new Error('unavailable');}};
  await send();
});
test('account email readiness follows key and sender changes',async t=>{
  const {ctx,send,status}=await mailCheck(t);
  await send();
  assert.equal((await status()).reachable,true);
  for (const change of [{RESEND_API_KEY:'new-fixture'},{AUTH_FROM_EMAIL:'new@example.test'}]){
    Object.assign(ctx.env,change);
    assert.equal((await status()).reachable,null);
    await send();
    assert.equal((await status()).reachable,true);
  }
  assert.doesNotMatch(JSON.stringify((await ctx.store.get('provider_health','email')).value),/fixture|example.test/);
});
test('a provider outage supersedes earlier mail evidence until recovery',async t=>{
  const {ctx,send,status}=await mailCheck(t);
  await send();
  const success=ctx.fetcher;
  ctx.fetcher=async()=>Response.json({},{status:503});
  await assert.rejects(send(),{code:'EMAIL_DELIVERY_FAILED'});
  assert.equal((await status()).reachable,false);
  ctx.fetcher=success;
  await send();
  assert.equal((await status()).reachable,true);
});
