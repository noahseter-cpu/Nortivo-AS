import test from 'node:test';
import assert from 'node:assert/strict';
import {applicationRoute} from '../netlify/routing/application-routes.mjs';
import operationsHeaders,{OPERATIONS_CSP} from '../netlify/edge-functions/korvnt-operations.js';
import {readFile} from 'node:fs/promises';

test('operations APIs stay on the parent host and KORVNT only links to the canonical console',()=>{
  for(const path of ['/operations/','/operations/api/session','/operations/demo/api/snapshot','/.netlify/functions/korvnt-terminal']) {
    assert.equal(applicationRoute('https://nortivo.no'+path).kind,'pass');
    assert.equal(applicationRoute('https://invest.nortivo.no'+path).kind,'deny');
    for(const host of ['korvnt.no','www.korvnt.no','security.nortivo.no']) {
      const result=applicationRoute('https://'+host+path+'?email=private@example.test',{korvntReady:true,korvntAliasReady:true});
      if(path==='/operations/') {
        assert.equal(result.kind,'redirect');
        assert.equal(result.location,'https://nortivo.no/operations/#workspace');
      } else assert.equal(result.kind,'deny');
      assert.equal(applicationRoute('https://'+host+path,{method:'POST',korvntReady:true}).kind,'deny');
    }
  }
});

test('ownership proof is confined to the three explicitly configured project hosts',()=>{
  for(const host of ['nortivo.no','invest.nortivo.no','korvnt.no']) {
    assert.equal(applicationRoute('https://'+host+'/.well-known/korvnt-verification.txt',{korvntReady:true}).kind,'pass');
  }
  assert.equal(applicationRoute('https://korvnt.no/.well-known/korvnt-verification.txt',{method:'POST',korvntReady:true}).kind,'deny');
});

test('operations edge returns one scoped policy while preserving private response status and cookies',async()=>{
  const cookie='__Host-nortivo_admin_core='+'a'.repeat(43)+'; Path=/; Secure; HttpOnly; SameSite=Strict';
  const result=await operationsHeaders(new Request('https://nortivo.no/operations/'),{next:async()=>new Response('{"ok":true}',{status:200,headers:{'set-cookie':cookie,'content-security-policy':"script-src 'self'",'content-type':'application/json'}})});
  assert.equal(result.status,200);assert.equal(result.headers.get('set-cookie'),cookie);
  assert.equal(result.headers.get('content-security-policy'),OPERATIONS_CSP);
  assert.equal(result.headers.get('cdn-cache-control'),'no-store');
  assert.ok(!OPERATIONS_CSP.includes("'unsafe-inline'"));assert.ok(!OPERATIONS_CSP.includes("'unsafe-eval'"));
  assert.equal((await operationsHeaders(new Request('https://korvnt.no/operations/api/session'),{next:()=>assert.fail('foreign host must not continue')})).status,404);
  assert.equal(await operationsHeaders(new Request('https://nortivo.no/operations/api/session'),{next:()=>assert.fail('native API must resolve without a static continuation')}),undefined);
  assert.equal((await operationsHeaders(new Request('https://korvnt.no/operations/'),{})).headers.get('location'),'https://nortivo.no/operations/#workspace');
});

test('ownership proof is the fixed non-secret public deployment challenge',async()=>{
  assert.equal((await readFile(new URL('../dist/.well-known/korvnt-verification.txt',import.meta.url),'utf8')).trim(),'korvnt-operations-648e5822-88a6-42a2-8e0e-7d92799a9dc6-v1');
});
