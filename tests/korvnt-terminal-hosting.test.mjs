import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import vm from 'node:vm';
import {safeBasePath,basePathFromDocument,requestPath} from '../services/korvnt-terminal/web/base-path.mjs';
import {ScopedClient} from '../services/korvnt-terminal/web/workspace-client.mjs';
import {metricName} from '../services/korvnt-terminal/web/map-view.mjs';
import {buildKorvntTerminal,hostedEntry} from '../scripts/build-korvnt-terminal.mjs';

test('operations base is selected only from the entry HTML and cannot become an origin or traversal',()=>{
  assert.equal(safeBasePath('/operations'),'/operations');assert.equal(safeBasePath(''),'');assert.equal(safeBasePath('/'),'');
  for(const value of ['https://evil.example','//evil.example','/operations/','/operations/../api','/operations?x=1','/operations#x','/operations%2f..','/operations\\evil','/operations\" onload=\"x']){
    assert.throws(()=>safeBasePath(value));assert.equal(basePathFromDocument({documentElement:{dataset:{operationsBase:value}}}),'');
  }
  assert.equal(basePathFromDocument({documentElement:{dataset:{operationsBase:'/operations'}}}),'/operations');
  assert.equal(requestPath('/api/session','/operations'),'/operations/api/session');
  assert.equal(requestPath('/operations/api/session','/operations'),'/operations/api/session');
  assert.equal(requestPath('/demo/api/snapshot','/operations'),'/operations/demo/api/snapshot');
  for(const path of ['//evil/api/session','https://evil/api/session','/api/../../admin','/api/%2e%2e/admin','/api/organizations/%2fsecret/snapshot','/api//login'])assert.throws(()=>requestPath(path,'/operations'));
});

test('hosted request metric names the sampled application decision while demo and local keep their approved label',()=>{
  assert.equal(metricName({demo:false},'blockedRequests','/operations'),'Application denials');
  assert.equal(metricName({demo:true},'blockedRequests','/operations'),'Requests blocked');
  assert.equal(metricName({demo:false},'blockedRequests',''),'Requests blocked');
});

test('hosted and local clients keep scope, authentication and demo transport separate',async()=>{
  const seen=[];
  const transport=async(path,options)=>{seen.push({path,options});return {ok:true,json:async()=>({ok:true})};};
  const owner=new ScopedClient(false,transport,{basePath:'/operations'});owner.switchScope('private-organization','csrf');
  await owner.request('/api/session');await owner.request(owner.path('tickets'),{body:{title:'Private'}});
  assert.equal(seen[0].path,'/operations/api/session');assert.equal(seen[1].path,'/operations/api/organizations/private-organization/tickets');
  assert.equal(seen[1].options.headers['X-CSRF-Token'],'csrf');assert.equal(seen[1].options.credentials,'same-origin');
  const demo=new ScopedClient(true,transport,{basePath:'/operations'});await demo.request(demo.path('snapshot'));
  assert.equal(seen[2].path,'/operations/demo/api/snapshot');assert.equal(seen[2].options.credentials,'omit');
  await assert.rejects(demo.request(demo.path('tickets'),{body:{}}),/read-only/);
  const local=new ScopedClient(false,transport);await local.request('/api/session');assert.equal(seen.at(-1).path,'/api/session');
  const mfa=new ScopedClient(false,async()=>({ok:false,status:403,json:async()=>({error:{code:'MFA_REQUIRED',message:'Enter your current authenticator code.'}})}),{basePath:'/operations'});
  await assert.rejects(mfa.request('/api/login',{body:{}}),error=>error.code==='MFA_REQUIRED'&&/authenticator/.test(error.message));
});

test('external bootstrap sets the fixed local or hosted Cesium base before the renderer',async()=>{
  const script=await readFile(new URL('../services/korvnt-terminal/web/cesium-bootstrap.mjs',import.meta.url),'utf8');
  for(const base of ['', '/operations']){
    const context={document:{documentElement:{dataset:{operationsBase:base}}}};vm.runInNewContext(script,context);
    assert.equal(context.CESIUM_BASE_URL,base+'/vendor/cesium/');
  }
  const source=await readFile(new URL('../services/korvnt-terminal/web/index.html',import.meta.url),'utf8');
  const html=hostedEntry(source);
  assert.match(html,/data-operations-base="\/operations"/);
  for(const path of ['app.mjs','styles.css','assets/core-symbol.svg','vendor/cesium/Widgets/widgets.css','vendor/cesium/Cesium.js','cesium-bootstrap.mjs'])assert.ok(html.includes('="/operations/'+path+'"'));
  assert.ok(html.indexOf('/operations/cesium-bootstrap.mjs')<html.indexOf('/operations/vendor/cesium/Cesium.js'));
  assert.doesNotMatch(html,/<script[^>]*>\s*[^<\s]/);
  assert.throws(()=>hostedEntry(source,'/operations\" onload=\"bad'));
});

test('hosting build copies public browser files and runtime only, with unchanged geography bytes',async()=>{
  const scratch=await mkdtemp(join(tmpdir(),'korvnt-hosting-'));
  const outputDir=join(scratch,'operations'),runtime=join(scratch,'cesium','Build','Cesium');
  try{
    await mkdir(runtime,{recursive:true});await writeFile(join(scratch,'cesium','package.json'),JSON.stringify({name:'cesium',version:'1.138.0'}));
    await writeFile(join(runtime,'Cesium.js'),'globalThis.Cesium={};');
    for(const folder of ['Assets','Workers','ThirdParty','Widgets']){await mkdir(join(runtime,folder));await writeFile(join(runtime,folder,folder==='Widgets'?'widgets.css':'runtime.js'),'/* public runtime */');}
    await writeFile(join(runtime,'Workers','private-source.js.map'),'not a runtime asset');
    const build=await buildKorvntTerminal({outputDir,cesiumRoot:runtime});
    const paths=build.files.map(file=>file.path);
    for(const path of ['app.mjs','base-path.mjs','cesium-bootstrap.mjs','assets/geography/credits.html','assets/geography/cesium-license.txt','vendor/cesium/Cesium.js','vendor/cesium/Widgets/widgets.css'])assert.ok(paths.includes(path),path);
    assert.ok(paths.every(path=>!/(?:^|\/)(?:server|test|tests|node_modules|\.env|private|data)(?:\/|$)|\.map$|\.sqlite|\.db$/.test(path)));
    for(const name of ['app.mjs','base-path.mjs','workspace-client.mjs','live-refresh.mjs','globe.mjs']){
      const source=await readFile(join(outputDir,name),'utf8');assert.doesNotMatch(source,/(?:from\s*|import\s*\()['"](?:node:|.*server\/)/);
    }
    for(const path of ['markets.mjs','assets/markets.css','assets/market-readings.json'])assert.ok(paths.includes(path),path);
    const publicData=JSON.parse(await readFile(join(outputDir,'assets/market-readings.json'),'utf8'));
    assert.deepEqual(publicData,JSON.parse(await readFile(new URL('../scripts/korvnt-readings.json',import.meta.url),'utf8')));
    assert.equal(publicData.series.length,8);
    assert.ok(publicData.series.every(s=>s.length===52&&s.length===publicData.dates.length&&s.every(Number.isFinite)));
    for(const key of Object.keys(publicData.desks))assert.ok(paths.includes('assets/market-'+key+'.svg'));
    const tile='assets/geography/tiles/3/9/7.jpg';
    assert.deepEqual(await readFile(join(outputDir,tile)),await readFile(new URL('../services/korvnt-terminal/web/'+tile,import.meta.url)));
    assert.match(await readFile(join(outputDir,'styles.css'),'utf8'),/url\(\.\/assets\/manrope-regular.ttf\)/);
    const manifest=JSON.parse(await readFile(join(outputDir,'terminal-manifest.json'),'utf8'));assert.equal(manifest.basePath,'/operations');assert.ok(manifest.files.every(file=>file.bytes>0&&/^[a-f0-9]{64}$/.test(file.sha256)));
    await buildKorvntTerminal({outputDir,cesiumRoot:runtime});
    await writeFile(join(outputDir,'unexpected-private.json'),'must not be published');
    await assert.rejects(buildKorvntTerminal({outputDir,cesiumRoot:runtime}),/Unrecognized files/);
    await access(join(outputDir,'unexpected-private.json'));
    const unmanaged=join(scratch,'unmanaged');await mkdir(unmanaged);await writeFile(join(unmanaged,'keep.txt'),'keep');
    await assert.rejects(buildKorvntTerminal({outputDir:unmanaged,cesiumRoot:runtime}),/not a managed build/);await access(join(unmanaged,'keep.txt'));
    await assert.rejects(buildKorvntTerminal({outputDir:resolve('services/korvnt-terminal/web'),cesiumRoot:runtime}),/dedicated/);
  }finally{await rm(scratch,{recursive:true,force:true});}
});
