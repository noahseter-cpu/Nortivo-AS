import test from 'node:test';
import assert from 'node:assert/strict';
import {createOperationsFunction,config} from '../netlify/functions/korvnt-terminal.mjs';
test('native operations paths preserve the original authority, request path, CSRF and response cookie',async()=>{
  assert.deepEqual(config.path,['/operations/api/*','/operations/demo/api/*']);
  let received;
  const fn=createOperationsFunction({handle:async event=>{received=event;return {statusCode:200,headers:{'Content-Type':'application/json','Set-Cookie':'__Host-example=value; Secure; HttpOnly; Path=/'},body:'{"ok":true}'};}});
  const response=await fn(new Request('https://nortivo.no/operations/api/login',{method:'POST',headers:{Origin:'https://nortivo.no','Content-Type':'application/json','X-CSRF-Token':'test'},body:'{}'}));
  assert.equal(received.rawUrl,'https://nortivo.no/operations/api/login');assert.equal(received.headers.host,'nortivo.no');
  assert.equal(received.headers['x-csrf-token'],'test');assert.equal(received.body,'{}');
  assert.equal(response.status,200);assert.match(response.headers.get('set-cookie'),/Secure; HttpOnly/);
});
test('native adapter rejects oversized streamed bodies before invoking the security service',async()=>{
  const fn=createOperationsFunction({handle:()=>assert.fail('oversized payload must not reach service')});
  const response=await fn(new Request('https://nortivo.no/operations/api/login',{method:'POST',body:'x'.repeat(16385)}));
  assert.equal(response.status,413);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
});
