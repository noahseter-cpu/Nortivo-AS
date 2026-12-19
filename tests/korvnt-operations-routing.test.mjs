import test from 'node:test';
import assert from 'node:assert/strict';
import {applicationRoute} from '../netlify/routing/application-routes.mjs';
import operationsHeaders,{OPERATIONS_CSP} from '../netlify/edge-functions/korvnt-operations.js';
import {readFile} from 'node:fs/promises';

const ready={korvntReady:true,korvntAliasReady:true};
const edgeEnv={get:name=>['KORVNT_SITE_READY','KORVNT_ALIAS_READY'].includes(name)?'true':undefined};

test('KORVNT alone serves the console and API; old document entries redirect without private query or fragments',()=>{
  for(const path of ['/operations/','/operations/app.mjs','/operations/api/session','/operations/demo/api/snapshot']) {
    assert.equal(applicationRoute('https://korvnt.no'+path,ready).kind,'pass');
    assert.equal(applicationRoute('https://invest.nortivo.no'+path,ready).kind,'deny');
    for(const host of ['nortivo.no','www.nortivo.no','www.korvnt.no','security.nortivo.no']) {
      const result=applicationRoute('https://'+host+path+'?demo=1&email=private@example.test#private-fragment',ready);
      if(path==='/operations/') {
        assert.equal(result.kind,'redirect');
        assert.equal(result.location,'https://korvnt.no/operations/?demo=1#workspace');
      } else assert.equal(result.kind,'deny');
      assert.equal(applicationRoute('https://'+host+path,{...ready,method:'POST'}).kind,'deny');
    }
  }
  for(const host of ['nortivo.no','korvnt.no','www.korvnt.no']) {
    assert.equal(applicationRoute('https://'+host+'/.netlify/functions/korvnt-terminal',ready).kind,'deny');
  }
  assert.equal(applicationRoute('https://korvnt.no/operations/',{...ready,method:'POST'}).kind,'deny');
  assert.equal(applicationRoute('https://korvnt.no/operations/api/login',{...ready,method:'POST'}).kind,'pass');
  assert.equal(applicationRoute('https://korvnt.no/operations/').status,503);
  assert.equal(applicationRoute('http://korvnt.no/operations/',ready).kind,'deny');
  assert.equal(applicationRoute('https://korvnt.no:444/operations/',ready).kind,'deny');
  assert.equal(applicationRoute('https://korvnt.no/assets/security-core/terminal-showcase.jpg',ready).kind,'pass');
  assert.equal(applicationRoute('https://korvnt.no/assets/security-core/private-screenshot.jpg',ready).kind,'deny');
});

test('ownership proof is confined to the three explicitly configured project hosts',()=>{
  for(const host of ['nortivo.no','invest.nortivo.no','korvnt.no']) {
    assert.equal(applicationRoute('https://'+host+'/.well-known/korvnt-verification.txt',{korvntReady:true}).kind,'pass');
  }
  assert.equal(applicationRoute('https://korvnt.no/.well-known/korvnt-verification.txt',{method:'POST',korvntReady:true}).kind,'deny');
});

test('operations edge scopes renderer policy to KORVNT and redirects documents only',async()=>{
  const cookie='__Host-korvnt_operations='+'a'.repeat(43)+'; Path=/; Secure; HttpOnly; SameSite=Strict';
  const result=await operationsHeaders(new Request('https://korvnt.no/operations/'),{next:async()=>new Response('{"ok":true}',{status:200,headers:{'set-cookie':cookie,'content-security-policy':"script-src 'self'",'content-type':'application/json'}})},edgeEnv);
  assert.equal(result.status,200);assert.equal(result.headers.get('set-cookie'),cookie);
  assert.equal(result.headers.get('content-security-policy'),OPERATIONS_CSP);
  assert.equal(result.headers.get('cdn-cache-control'),'no-store');
  assert.ok(!OPERATIONS_CSP.includes("'unsafe-inline'"));assert.ok(!OPERATIONS_CSP.includes("'unsafe-eval'"));
  assert.ok(OPERATIONS_CSP.includes("'unsafe-hashes'"));
  assert.ok(OPERATIONS_CSP.includes("'sha256-BVJq0J0CcoIBO7ikkmisQ5kYoOnqxRUC37ihQ3YWZQQ='"));
  const [netlifyToml,serverIndex]=await Promise.all([
    readFile(new URL('../netlify.toml',import.meta.url),'utf8'),
    readFile(new URL('../services/korvnt-terminal/server/index.mjs',import.meta.url),'utf8'),
  ]);
  assert.ok(netlifyToml.includes(`Content-Security-Policy = "${OPERATIONS_CSP}"`));
  assert.ok(serverIndex.includes(`"${OPERATIONS_CSP}"`));
  for(const host of ['nortivo.no','www.nortivo.no','www.korvnt.no','invest.nortivo.no']) {
    assert.equal((await operationsHeaders(new Request('https://'+host+'/operations/api/session'),{next:()=>assert.fail('foreign host must not continue')},edgeEnv)).status,404);
  }
  assert.equal(await operationsHeaders(new Request('https://korvnt.no/operations/api/session'),{next:()=>assert.fail('native API must resolve without a static continuation')},edgeEnv),undefined);
  const redirect=await operationsHeaders(new Request('https://nortivo.no/operations/?demo=1&token=private'),{},edgeEnv);
  assert.equal(redirect.headers.get('location'),'https://korvnt.no/operations/?demo=1#workspace');
  assert.equal(redirect.headers.get('set-cookie'),null);
  assert.equal((await operationsHeaders(new Request('https://nortivo.no/operations/',{method:'POST',body:'private'}),{},edgeEnv)).status,404);
});

test('ownership proof is the fixed non-secret public deployment challenge',async()=>{
  assert.equal((await readFile(new URL('../dist/.well-known/korvnt-verification.txt',import.meta.url),'utf8')).trim(),'korvnt-operations-648e5822-88a6-42a2-8e0e-7d92799a9dc6-v1');
});
