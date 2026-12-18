import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Terminal Pro migrations and product transaction smoke run on a fresh PostgreSQL database', async t => {
  const database = new PGlite();
  t.after(() => database.close());
  await database.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
  for (const file of ['../supabase/terminal.sql','../supabase/product.sql','./product-sql-smoke.sql']) {
    await database.exec(await readFile(new URL(file, import.meta.url), 'utf8'));
  }
  const result = await database.query('SELECT count(*)::integer AS records FROM public.product_records');
  assert.equal(result.rows[0].records, 0);
});

// Exercise the server's real RPC adapter and JSONB serialization. Only the
// model and transport are fixtures. No external database or API calls.
test('a Pro explanation survives a lost usage commit receipt on the PostgreSQL path',async t=>{
  const {createProductRemoteStore}=await import('../netlify/product/store.mjs');
  const {explainAi}=await import('../netlify/product/ai.mjs');
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
  for(const file of ['../supabase/terminal.sql','../supabase/product.sql'])
    await db.exec(await readFile(new URL(file,import.meta.url),'utf8'));
  await db.exec('SET ROLE service_role');
  let loseReceipt=true,calls=0;
  const store=createProductRemoteStore(async(path,{body})=>{
    if(path==='rpc/product_get'){
      const {rows}=await db.query('SELECT public.product_get($1,$2) AS result',[body.p_ns,body.p_key]);
      return rows[0].result;
    }
    assert.equal(path,'rpc/product_transact');
    const {rows}=await db.query('SELECT public.product_transact($1::jsonb) AS result',[JSON.stringify(body.p_changes)]);
    if(loseReceipt&&body.p_changes.some(c=>c.ns==='ai_requests'&&c.value.state==='completed')){
      loseReceipt=false;
      throw new Error('reply lost after commit');
    }
    return rows[0].result;
  });
  const ctx={now:Date.parse('2026-12-01T12:00:00Z'),env:{OPENAI_API_KEY:'fixture'},store,
    user:{kind:'user',id:'f3333333-3333-4333-8333-333333333333'},entitlements:{tier:'pro'},requireFeature:async()=>{},
    fetcher:async()=>{
      calls++;
      const text=JSON.stringify({text:'Synthetic explanation.',citations:[],uncertainty:'Test only.'});
      return Response.json({status:'completed',usage:{input_tokens:21,output_tokens:8},
        output:[{type:'message',content:[{type:'output_text',text}]}]});
    }};
  const body={requestId:'explanation-postgres-1',kind:'basic',question:'Explain a price chart.'};
  await assert.rejects(explainAi(ctx,body,{}),{code:'AI_SETTLEMENT_PENDING'});
  const replay=await explainAi(ctx,body,{});
  assert.equal(replay.replayed,true);
  assert.equal(replay.usage.remainingRequests,199);
  assert.equal(replay.usage.remainingTokens,2200000-29);
  assert.equal(calls,1);
});

test('PostgreSQL checks the account revision without writing it when saving a paper job',async t=>{
  const {createProductRemoteStore}=await import('../netlify/product/store.mjs');
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
  for(const file of ['../supabase/terminal.sql','../supabase/product.sql'])
    await db.exec(await readFile(new URL(file,import.meta.url),'utf8'));
  await db.exec('SET ROLE service_role');
  const store=createProductRemoteStore(async(path,{body})=>{
    assert.equal(path,'rpc/product_transact');
    const {rows}=await db.query('SELECT public.product_transact($1::jsonb) AS result',[JSON.stringify(body.p_changes)]);
    return rows[0].result;
  });
  const ownerId='a1111111-1111-4111-8111-111111111111';
  const account={ns:'accounts',key:ownerId,ownerId,expectedVersion:null,value:{enabled:true}};
  const job={ns:'jobs',key:'crypto-paper:'+ownerId,ownerId,expectedVersion:null,value:{status:'running'}};
  const guard={...account,expectedVersion:1,checkOnly:true};
  const read=async row=>(await db.query('SELECT public.product_get($1,$2) AS item',[row.ns,row.key])).rows[0].item;
  assert.equal((await store.transact([account])).status,'applied');
  assert.equal((await store.transact([guard,job])).status,'applied');
  assert.equal((await read(account)).version,1);
  assert.equal((await store.transact([{...account,expectedVersion:1,value:{disabled:true}}])).status,'applied');
  const late={...job,expectedVersion:1,value:{status:'advanced'}};
  assert.equal((await store.transact([guard,late])).status,'conflict');
  assert.deepEqual((await read(job)).value,job.value);
  assert.deepEqual((await read(account)).value,{disabled:true});
});
