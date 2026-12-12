import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdir, mkdtemp, readdir, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createMasterPreviewServer} from '../scripts/preview-master.mjs';

test('opt-in Operations preview serves the working app and demo only on the local KORVNT host', async t => {
  const root = fileURLToPath(new URL('../.local/', import.meta.url));
  await mkdir(root, {recursive:true, mode:0o700});
  const scratch = await mkdtemp(path.join(root, 'korvnt-local-review-'));
  let preview;
  t.after(async () => {
    if (preview?.server.listening) await new Promise(resolve => preview.server.close(resolve));
    await rm(scratch, {recursive:true, force:true});
  });
  const dataDir = path.join(scratch, 'fixtures'), distDir = path.join(scratch, 'dist');
  const assets = path.join(distDir, 'operations', 'assets');
  await mkdir(assets, {recursive:true});
  await writeFile(path.join(assets, 'market-readings.json'), '{"sample":true}');
  await writeFile(path.join(assets, 'market-positioning.svg'), '<svg/>');
  const probe = http.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const {port} = probe.address();
  await new Promise(resolve => probe.close(resolve));
  preview = await createMasterPreviewServer({fixtures:true, localOperations:true, dataDir, distDir, port});
  await new Promise(resolve => preview.server.listen(port, '127.0.0.1', resolve));
  function read(route, method='GET', host='korvnt.localhost', headers={}) {
    return new Promise((resolve, reject) => {
      const req = http.request({hostname:'127.0.0.1', port, path:route, method,
        headers:{Host:host+':'+port, ...headers}}, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('end', () => resolve({status:response.statusCode, headers:response.headers,
          body:Buffer.concat(chunks).toString('utf8')}));
      });
      req.on('error', reject);
      req.end();
    });
  }
  for (const url of ['/operations/', '/operations/?demo=1']) {
    const entry = await read(url);
    assert.equal(entry.status, 200);
    assert.equal(entry.headers.location, undefined);
    assert.match(entry.headers['content-security-policy'], /worker-src 'self' blob:/);
    assert.match(entry.body, /data-operations-base="\/operations"/);
    assert.match(entry.body, /data-operations-preview="readonly"/);
    assert.match(entry.body, /src="\/operations\/app.mjs"/);
  }
  const demo = await read('/operations/demo/api/snapshot');
  const snapshot = JSON.parse(demo.body);
  assert.equal(snapshot.dataset.kind, 'demo');
  assert.ok(snapshot.events.length);
  assert.equal(demo.headers['set-cookie'], undefined);
  assert.equal((await read('/operations/app.mjs')).status, 200);
  assert.equal((await read('/operations/assets/market-readings.json')).body, '{"sample":true}');
  assert.equal((await read('/operations/assets/market-positioning.svg')).body, '<svg/>');
  const session = await read('/operations/api/session');
  assert.deepEqual(JSON.parse(session.body), {authenticated:false, organizations:[]});
  assert.equal((await read('/operations/api/login', 'POST')).status, 403);
  assert.equal((await read('/operations/demo/api/snapshot', 'POST')).status, 403);
  assert.equal((await read('/operations/api/organizations')).status, 404);
  assert.equal((await read('/operations/app.mjs', 'GET', 'nortivo.localhost')).status, 404);
  assert.equal((await read('/operations/demo/api/snapshot','GET','korvnt.localhost',{Origin:'http://nortivo.localhost:'+port})).status, 403);
  const alias = await read('/operations/?demo=1&other=ignored', 'GET', 'nortivo.localhost');
  assert.equal(alias.headers.location, 'http://korvnt.localhost:'+port+'/operations/?demo=1#workspace');
  assert.ok(!(await readdir(dataDir)).includes('operations-unused'));
});
