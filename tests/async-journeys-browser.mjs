// Local Chromium regressions for out-of-order responses. No real accounts or external services.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {pathToFileURL} from 'node:url';
import {createMasterPreviewServer} from '../scripts/preview-master.mjs';

const {chromium}=await import(process.env.WORKFLOW_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.WORKFLOW_PLAYWRIGHT_MODULE).href : 'playwright');
const probe=createServer();
await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
const port=probe.address().port;
await new Promise(resolve=>probe.close(resolve));
const dataDir=await mkdtemp(join(tmpdir(),'nortivo-async-'));
const preview=await createMasterPreviewServer({fixtures:true,port,marketEdition:true,dataDir});
const {company,invest}=preview.origins;
const id='4e0c0b3c-0995-4354-801e-0e3f43861813';
let browser;
try {
  await new Promise((ok,fail)=>preview.server.once('error',fail).listen(port,'127.0.0.1',ok));
  browser=await chromium.launch({executablePath:process.env.WORKFLOW_BROWSER_EXE||undefined,
    args:['--disable-background-networking','--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP * ~NOTFOUND']});
  for(const width of [390,1440]){
    async function scenario(name,check){
      const ctx=await browser.newContext({viewport:{width,height:850},reducedMotion:'reduce',serviceWorkers:'block'});
      const errors=[];
      await ctx.route('**/*',route=>[company,invest].includes(new URL(route.request().url()).origin)?route.continue():route.abort());
      await ctx.routeWebSocket('**/*',socket=>socket.close());
      const page=await ctx.newPage();
      page.setDefaultTimeout(4500);
      page.on('pageerror',err=>errors.push(err.message));
      try{
        await check(page);
        assert.deepEqual(errors,[]);
        console.log('PASS',width,name);
      }catch(err){
        console.error('FAIL',width,name,err.message.split('\n')[0].slice(0,130));
        process.exitCode=1;
      }finally{await ctx.close()}
    }
    const library=async p=>{
      await p.goto(company+'/analyzer/');
      await p.click('#open-library');
      await p.click('[data-company=AAPL]');
      await p.waitForFunction(()=>document.querySelector('#issuer-name').textContent.includes('Apple')&&!document.querySelector('#scan-filing').disabled);
    };
    await scenario('typing another ticker invalidates the older selection',async p=>{
      await library(p);
      await p.fill('#issuer-query','MSFT');
      assert(await p.isDisabled('#scan-filing'),'old issuer remains scannable');
      assert(await p.isHidden('#filing-control'),'old issuer still selected');
      await p.press('#issuer-query','Enter');
      await p.waitForFunction(()=>document.querySelector('#issuer-name').textContent.includes('Microsoft')&&!document.querySelector('#scan-filing').disabled);
    });
    await scenario('a delayed search cannot replace a newer edit',async p=>{
      await library(p);
      const resume=Promise.withResolvers();
      await p.route('**/filing-analyzer?action=search*',async route=>{
        await resume.promise;
        await route.fulfill({json:{mode:'archive',issuers:[{symbol:'MSFT',name:'Microsoft',cik:'0000789019'}]}}).catch(()=>{});
      });
      const started=p.waitForRequest('**/filing-analyzer?action=search*');
      await p.fill('#issuer-query','MSFT');await p.press('#issuer-query','Enter');
      await started;
      await p.fill('#issuer-query','NVDA');resume.resolve();
      await p.waitForTimeout(160);
      assert.equal(await p.inputValue('#issuer-query'),'NVDA');
      assert(await p.isDisabled('#scan-filing'));
    });
    await scenario('the older reports request carries the original boundary time',async p=>{
      const nextAt='20261216220113000990';
      let older;
      await p.route('**/terminal?action=community-forum*',async route=>{
        const query=new URL(route.request().url()).searchParams;
        const mode=query.get('mode');
        if(mode==='session')return route.fulfill({json:{verified:true,signed:true,moderator:true,author:'Reader A',csrf:'local-fixture'}});
        if(mode==='reports' && !query.has('before'))
          return route.fulfill({json:{entries:[{id,author:'Reader B',body:'Reported post',reports:1}],next:id,nextAt}});
        if(mode==='reports')older=query;
        return route.fulfill({json:{entries:[]}});
      });
      await p.goto(invest+'/forum/');
      if(width<=800)await p.click('#forum-info-toggle');
      await p.click('#moderate');
      await p.click('#more');
      await p.waitForSelector('#more',{state:'hidden'});
      assert.equal(older.get('before'),id);
      assert.equal(older.get('beforeAt'),nextAt);
    });
    async function thread(p){
      const state={author:'Reader A',posts:0,reads:0};
      await p.route('**/terminal?action=community-forum*',async route=>{
        const request=route.request(),mode=new URL(request.url()).searchParams.get('mode');
        if(mode==='session')return route.fulfill({json:{verified:true,signed:true,author:state.author,csrf:'local-fixture'}});
        if(request.method()==='POST'){
          state.posts++;
          await state.pending?.promise;
          return route.fulfill({json:{ok:true,thread:id}}).catch(()=>{});
        }
        state.reads++;
        return route.fulfill({json:{thread:{id,title:'Local post',body:'Offline',author:'Other'},entries:[]}}).catch(()=>{});
      });
      await p.goto(invest+'/forum/?thread='+id+'&compose=1');
      await p.fill('#post-body','First message from the previous account.');
      return state;
    }
    await scenario('closing the composer does not leak the previous account draft',async p=>{
      const state=await thread(p);
      await p.click('#cancel-compose');
      state.author='Reader B';
      const loaded=p.waitForResponse(r=>r.url().includes('mode=thread'));
      await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
      await loaded;
      await p.click('#compose-link');
      assert.equal(await p.inputValue('#post-body'),'');
    });
    await scenario('an in-flight reply cannot discard a newer draft',async p=>{
      const state=await thread(p);
      state.pending=Promise.withResolvers();
      const sending=p.waitForRequest(r=>r.method()==='POST');
      await p.click('#compose-form [type=submit]');await sending;
      const editing=await p.isEditable('#post-body');
      if(editing)await p.fill('#post-body','New unsent message');
      const loaded=p.waitForResponse(r=>r.url().includes('mode=thread'));
      state.pending.resolve();await loaded;
      assert.equal(state.posts,1);
      if(editing)assert.equal(await p.inputValue('#post-body'),'New unsent message');
      else assert(await p.isEditable('#post-body'));
    });
  }
}finally{
  await browser?.close();
  preview.server.closeAllConnections();
  await new Promise(resolve=>preview.server.close(resolve));
  await rm(dataDir,{recursive:true,force:true});
}
