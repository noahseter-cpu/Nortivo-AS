import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {applicationRoute} from '../netlify/routing/application-routes.mjs';
import {createMasterPreviewServer} from '../scripts/preview-master.mjs';

test('responsive marketing imagery has an exact public allowlist without opening application files',()=>{
  for(const file of ['aperture-960.jpg','aperture-1586.jpg','korvnt-signal.webp','regions.js','ridge.webp','ridge-1500.webp','ridge-2400.webp','ridge-3300.webp','distance.webp','crosswind.webp','enquiry-process.png','enquiry-process-768.png']){
    assert.equal(applicationRoute('https://korvnt.no/assets/security-core/'+file,{korvntReady:true}).kind,'pass');
  }
  for(const file of ['enquiry-process-original.png','aperture-2000.jpg','ridge-1000.webp','ridge.blend','korvnt-signal.blend','market-panel.js','private.json','server.mjs']){
    assert.equal(applicationRoute('https://korvnt.no/assets/security-core/'+file,{korvntReady:true}).kind,'deny');
  }
});

test('local marketing preview opens existing HTTPS applications without proxying APIs, writes or private parameters',async()=>{
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'korvnt-marketing-review-'));
  const probe=http.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const preview=await createMasterPreviewServer({fixtures:true,port,dataDir});
  const read=(url,method='GET')=>new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port,path:url,method,headers:{Host:'korvnt.localhost:'+port}},res=>{
      res.resume();res.on('end',()=>resolve({status:res.statusCode,headers:res.headers}));
    });req.on('error',reject);req.end();
  });
  try{
    await new Promise(resolve=>preview.server.listen(port,'127.0.0.1',resolve));
    const privateEntry=await read('/operations/?discard=private-placeholder');
    assert.equal(privateEntry.status,307);assert.equal(privateEntry.headers.location,'https://korvnt.no/operations/#workspace');
    const demo=await read('/operations/?demo=1&discard=private-placeholder');
    assert.equal(demo.status,307);assert.equal(demo.headers.location,'https://korvnt.no/operations/?demo=1#workspace');
    for(const [url,method] of [['/operations/api/session','GET'],['/operations/app.mjs','GET'],['/operations/api/login','POST'],['/operations/','POST']]){
      const denied=await read(url,method);assert.equal(denied.status,404);assert.equal(denied.headers.location,undefined);
    }
  }finally{
    await new Promise(resolve=>preview.server.close(resolve));await rm(dataDir,{recursive:true,force:true});
  }
});
