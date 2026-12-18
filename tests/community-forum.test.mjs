import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createTerminalHandler } from '../netlify/functions/terminal.mjs';
import { forumSource } from '../netlify/community-forum.mjs';
import { createInitialState } from '../netlify/terminal/engine.mjs';
import { COOKIE, sha256, token } from '../netlify/terminal/security.mjs';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import { previewLeagueRepository } from '../scripts/market-edition-league-preview.mjs';

const invest = 'http://invest.localhost:4490';
const company = 'http://nortivo.localhost:4490';
const secret = 'isolated-community-forum-test-secret';
const clock = () => Date.now();

async function fixture(t) {
  const store = await createLocalStore(':memory:');
  const repository = previewLeagueRepository(store);
  t.after(async()=>{ try { await repository.close(); } finally { store.close(); } });
  const preview = origin => createTerminalHandler({
    store, forumRepository:repository, now:clock,
    env:{TERMINAL_LOCAL:'true', PRODUCT_ENABLED:'true', TERMINAL_ORIGIN:origin, TERMINAL_SESSION_SECRET:secret},
    fetcher: () => { throw new Error('External provider access is disabled.'); },
  });
  const handlers = new Map([[invest,preview(invest)],[company,preview(company)]]);
  async function person(verified, moderator = false) {
    const id = randomUUID(), now = clock();
    const email = id + '@forum-fixture.invalid';
    await store.createUser({ id, kind:'user', name:'Local fixture', email, created_at:now, expires_at:null,
      password_hash:'local-derivation-is-outside-this-test' }, createInitialState({now}));
    const raw = token(), hash = sha256(raw);
    await store.createSession({token_hash:hash,user_id:id,created_at:now,expires_at:now+60_000});
    const account = { emailVerified:verified, createdAt:now,
      ...(moderator ? { access:{ role:'owner', active:true, grantedAt:now, grantedBy:'operator' } } : {}) };
    await store.product.transact([{ ns:'accounts',key:id,ownerId:id,expectedVersion:null,value:account }]);
    const upgrade = async () => {
      await store.product.transact([
        { ns:'mfa',key:id,ownerId:id,expectedVersion:null,value:{enabled:true} },
        { ns:'mfa_sessions',key:hash,ownerId:id,expectedVersion:null,value:{scope:'security',verifiedAt:now,validUntil:now+60_000} },
      ]);
    };
    return { raw, id, email, upgrade };
  }
  async function request({ host=invest, origin=host, mode, thread, before, beforeAt, body, session, csrf }={}) {
    const url = new URL('/.netlify/functions/terminal',host);
    const queryStringParameters = { action:'community-forum', ...(mode ? {mode} : {}), ...(thread ? {thread} : {}),
      ...(before ? {before} : {}), ...(beforeAt != null ? {beforeAt} : {}) };
    url.search = new URLSearchParams(queryStringParameters);
    const result = await handlers.get(host)({
      rawUrl:url.href, queryStringParameters, httpMethod:body ? 'POST' : 'GET',
      headers:{origin,'content-type':'application/json','x-nf-client-connection-ip':'127.0.0.1',
        ...(session ? {cookie:COOKIE+'='+session} : {}), ...(csrf ? {'x-csrf-token':csrf} : {})},
      ...(body ? {body:JSON.stringify(body)} : {}),
    });
    return { status:result.statusCode, headers:result.headers, body:JSON.parse(result.body) };
  }
  async function identity(person) {
    const result = await request({session:person.raw,mode:'session'});
    return { session:person.raw, csrf:result.body.csrf };
  }
  return {person,request,identity,repository};
}

test('public Nortivo discussions and verified Invest writing use the same private forum storage', async t => {
  const {person,request,identity} = await fixture(t);
  const member = await person(true), unverified = await person(false);
  const writer = await identity(member);
  const id = randomUUID();
  const draft = { op:'create',id,title:'Reviewing the December report',body:'The report discusses a rotation.',source:'2026-12-09.takeaways' };
  assert.deepEqual((await request({host:company})).body,{entries:[]});
  assert.equal((await request({body:draft})).status,401);
  assert.equal((await request({body:draft,...await identity(unverified)})).status,403);
  assert.equal((await request({body:draft,session:writer.session})).body.error,'csrf');
  assert.equal((await request({body:draft,...writer,origin:company})).status,403);
  assert.equal((await request({host:company,body:draft,...writer})).status,400);
  assert.deepEqual((await request({body:draft,...writer})).body,{ok:true,thread:id});
  assert.deepEqual((await request({body:draft,...writer})).body,{ok:true,thread:id});
  assert.equal((await request({body:{...draft,title:'Unrelated replacement'},...writer})).status,409);

  const reply = {op:'reply',id:randomUUID(),thread:id,body:'The volume also stood out.'};
  assert.deepEqual((await request({body:reply,...writer})).body,{ok:true,thread:id});
  const detail = await request({host:company,mode:'thread',thread:id});
  assert.equal(detail.status,200);
  assert.match(detail.headers['Cache-Control'],/no-store/);
  assert.match(detail.body.thread.author,/^Member [0-9a-f]{12}$/);
  assert.equal(detail.body.thread.source,'2026-12-09.takeaways');
  assert.equal(detail.body.entries[0].body,reply.body);
  assert.equal(detail.body.entries[0].author,detail.body.thread.author);
  assert.equal(JSON.stringify(detail.body).includes(member.email),false);
  assert.equal(JSON.stringify(detail.body).includes(member.id),false);
  assert.equal((await request({host:company,mode:'thread',thread:id,before:randomUUID()})).status,400);
});

test('reports are deduplicated and review and hiding require fresh operator verification', async t => {
  const {person,request,identity} = await fixture(t);
  const writer = await identity(await person(true));
  const viewer = await identity(await person(true));
  const owner = await person(true,true), moderator = await identity(owner);
  const id = randomUUID();
  await request({body:{op:'create',id,title:'A local fixture discussion',body:'This content stays in the test database.'},...writer});
  for (let attempt=0; attempt<2; attempt++) {
    assert.deepEqual((await request({body:{op:'report',id},...viewer})).body,{ok:true});
  }
  assert.equal((await request({mode:'reports',...viewer})).body.error,'forbidden');
  assert.equal((await request({mode:'reports',...moderator})).body.error,'stepup');
  await owner.upgrade();
  const reported = await request({mode:'reports',...moderator});
  assert.equal(reported.status,200,JSON.stringify(reported.body));
  assert.equal(reported.body.entries[0].reports,1);
  assert.equal(JSON.stringify(reported.body).includes(owner.id),false);
  assert.deepEqual((await request({body:{op:'hide',id},...moderator})).body,{ok:true});
  assert.equal((await request({host:company,mode:'thread',thread:id})).body.error,'missing');
  assert.deepEqual((await request({host:company})).body,{entries:[]});
});

test('forum schema is limited to the service role and report references accept known sections and real dates', async t => {
  const db = new PGlite();
  t.after(()=>db.close());
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
  for (const file of ['terminal.sql','community-forum.sql']) {
    await db.exec(await readFile(new URL('../supabase/'+file,import.meta.url),'utf8'));
  }
  const privileges = await db.query(`SELECT
    has_table_privilege('anon','public.nortivo_forum_posts','SELECT') as read_anon,
    has_table_privilege('authenticated','public.nortivo_forum_reports','SELECT') as read_user,
    has_function_privilege('authenticated','public.nortivo_forum_rpc(uuid,text,jsonb)','EXECUTE') as execute_user,
    has_function_privilege('service_role','public.nortivo_forum_rpc(uuid,text,jsonb)','EXECUTE') as execute_service`);
  assert.deepEqual(privileges.rows,[{read_anon:false,read_user:false,execute_user:false,execute_service:true}]);
  assert.equal(forumSource('2026-12-09.equities'),'2026-12-09.equities');
  assert.equal(forumSource('2026-02-30.equities'),null);
  assert.equal(forumSource('2026-12-09.unknown'),null);
  assert.equal(forumSource('https://example.invalid'),null);
});

test('Forum requires a positive typed receipt from storage before acknowledging a post or thread',async t=>{
  const {person,request,identity,repository}=await fixture(t);
  const writer=await identity(await person(true));
  const id=randomUUID();
  const body={op:'create',id,title:'Test post',body:'Fixture only.'};
  for(const payload of [{},{error:'offline'},{ok:true,thread:randomUUID()}]){
    repository.forumRpc=async()=>payload;
    assert.equal((await request({body,...writer})).status,503);
  }
  repository.forumRpc=async()=>({entries:[],thread:{id:randomUUID()}});
  assert.equal((await request({mode:'thread',thread:id})).status,503);
  repository.forumRpc=async()=>({entries:[],next:'unknown'});
  assert.equal((await request()).status,503);
});

test('moderators can page past 20 distinct reported posts without a repeat or an invalid cursor',async t=>{
  const {person,identity,repository,request}=await fixture(t);
  const writer=await person(true),reporter=await person(true);
  const owner=await person(true,true),moderator=await identity(owner);
  await owner.upgrade();
  const ids=[];
  for(let i=0;i<23;i++){
    const id=randomUUID();
    const saved=await repository.forumRpc(writer.id,'create',{id,author:'Member 123456789abc',title:'Local test',body:'Isolated report number '+i});
    assert.equal(saved.ok,true);
    assert.equal((await repository.forumRpc(reporter.id,'report',{id})).ok,true);
    ids.push(id);
  }
  const first=(await request({mode:'reports',...moderator})).body;
  assert.equal(first.entries.length,20);
  assert.equal(first.next,first.entries[19].id);
  const last=(await request({mode:'reports',before:first.next,...moderator})).body;
  assert.equal(last.next,undefined);
  assert.deepEqual([...first.entries,...last.entries].map(x=>x.id).sort(),ids.sort());
  assert.equal((await request({mode:'reports',before:'bad-cursor',...moderator})).status,400);
  await request({body:{op:'hide',id:first.next},...moderator});
  assert.equal((await request({mode:'reports',before:first.next,...moderator})).body.error,'cursor');
});

test('a new report on the page boundary does not replay the first moderation page',async t=>{
  const {person,identity,repository,request}=await fixture(t);
  const writer=await person(true), reporter=await person(true), other=await person(true);
  const owner=await person(true,true), moderator=await identity(owner);
  await owner.upgrade();
  const ids=[];
  for(let i=0;i<23;i++){
    const id=randomUUID();
    assert.equal((await repository.forumRpc(writer.id,'create',{id,author:'Member 123456789abc',title:'Local test',body:'Example '+i})).ok,true);
    assert.equal((await repository.forumRpc(reporter.id,'report',{id})).ok,true);
    ids.push(id);
  }
  const first=(await request({mode:'reports',...moderator})).body;
  assert.ok(first.next);
  assert.equal((await repository.forumRpc(other.id,'report',{id:first.next})).ok,true);
  const cursor={mode:'reports',before:first.next,beforeAt:first.nextAt,...moderator};
  const last=(await request(cursor)).body;
  assert.equal(last.entries.length,3);
  assert.deepEqual([...first.entries,...last.entries].map(x=>x.id).sort(),ids.sort());
  assert.equal((await request({...cursor,beforeAt:'broken'})).status,400);
  assert.equal((await request({...cursor,beforeAt:'0'.repeat(20)})).body.error,'cursor');
  assert.equal((await request({...cursor,before:undefined})).status,400);
});

test('moderation counts all distinct reporters, even when timestamps tie or one post dominates', async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
  for(const file of ['terminal.sql','community-forum.sql','community-forum.sql'])
    await db.exec(await readFile(new URL('../supabase/'+file,import.meta.url),'utf8'));
  await db.exec(`
    INSERT INTO public.terminal_users(id,kind,created_at,expires_at)
      SELECT md5(i::text)::uuid,'guest',1,2 FROM generate_series(1,255) i;
    INSERT INTO public.nortivo_forum_posts(id,author_id,author_label,title,body)
      SELECT md5('post'||i)::uuid,md5('1')::uuid,'Member 123456789abc','Test','Example' FROM generate_series(1,22) i;
    INSERT INTO public.nortivo_forum_reports(post_id,reporter_id,reported_at)
      SELECT id,md5('2')::uuid,'2026-01-01' FROM public.nortivo_forum_posts;
    INSERT INTO public.nortivo_forum_reports(post_id,reporter_id,reported_at)
      SELECT md5('post1')::uuid,md5(i::text)::uuid,'2026-01-02' FROM generate_series(3,255) i;`);
  const reports=async before=>(await db.query("SELECT public.nortivo_forum_rpc(md5('1')::uuid,'reports',$1) AS result",[{before}])).rows[0].result;
  const first=await reports(null);
  assert.equal(first.entries[0].reports,254);
  const second=await reports(first.next);
  assert.equal(second.entries.length,2);
  assert.equal(new Set([...first.entries,...second.entries].map(post=>post.id)).size,22);
});
