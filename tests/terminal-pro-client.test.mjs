import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import * as core from '../dist/assets/product-core.js';

test('Terminal Pro submits the version displayed for the selected strategy even after a refresh',async()=>{
 const source=(await readFile(new URL('../dist/assets/product-client.js',import.meta.url),'utf8'))
  .replace(/^import .*;\r?\n/gm,'').replace('export async function startProduct','async function startProduct');
 const scope=vm.createContext({...core,esc:core.escapeHtml,URLSearchParams,location:{pathname:'/en/terminal/',search:''},crypto:{randomUUID:()=> 'reviewed-version'}});
 vm.runInContext(source,scope);
 vm.runInContext(`
  brokerStatus={connections:[{id:'c',mode:'paper',status:'connected',automationRevision:4}]};
  strategies=[{id:'one',version:1,name:'One',connectionId:'c',enabled:true},{id:'two',version:5,name:'Two',connectionId:'c',enabled:true}];
  showDialog=(_,html)=>{globalThis.html=html};bindForm=(_,callback)=>{globalThis.submit=callback};
  api=(action,{body})=>{globalThis.submitted={action,body}};loadTerminalData=closeDialog=renderTerminal=()=>{};
  automationConsent();strategies[1].version=6;brokerStatus.connections[0].automationRevision=5;
 `,scope);
 assert.match(scope.html,/Two · v5/);
 await scope.submit({strategyId:'two',maxOrdersPerDay:'5'});
 assert.equal(scope.submitted.action,'product-broker-consent');
 assert.equal(scope.submitted.body.strategyId,'two');
 assert.equal(scope.submitted.body.strategyVersion,5);
 assert.equal(scope.submitted.body.expectedAutomationRevision,4);
 assert.equal(scope.submitted.body.liveConsentConfirmed,undefined);
});

test('operator check explicitly requests data providers without invoking AI or brokerage', async () => {
  const source=await readFile(new URL('../dist/assets/product-client.js',import.meta.url),'utf8');
  const call=source.match(/case'admin-probe':await (post\([^;]+\));/)?.[1];
  assert.ok(call);
  let received;
  vm.runInNewContext(call, {post:(name,params)=>{received={name,services:Array.from(params.services)};}});
  assert.deepEqual(received,{name:'product-health-probe',services:['market','strategy','news','calendar']});
});

test('the broker panel identifies fractional holdings that require broker management', async () => {
  const source=(await readFile(new URL('../dist/assets/product-client.js',import.meta.url),'utf8'))
    .replace(/^import .*;\r?\n/gm,'').replace('export async function startProduct','async function startProduct');
  const scope=vm.createContext({...core,esc:core.escapeHtml,URLSearchParams,location:{pathname:'/en/terminal/',search:''}});
  vm.runInContext(source,scope);
  vm.runInContext(`
    brokerStatus={connections:[{id:'c',mode:'paper',status:'connected',positions:[{symbol:'AAPL',quantity:'1.50',marketValue:'150',currency:'USD'}]}]};
    showDialog=(_,html)=>{globalThis.html=html};
    brokerPage();
  `,scope);
  assert.match(scope.html,/Manage fractional shares at your broker/);
  vm.runInContext("brokerStatus.connections[0].positions[0].quantity='1.00';brokerPage()",scope);
  assert.doesNotMatch(scope.html,/Manage fractional shares at your broker/);
});
