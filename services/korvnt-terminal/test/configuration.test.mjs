import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validatedDeployment,contrastOnSurface} from '../server/deployment-config.mjs';
const examples=JSON.parse(await readFile(new URL('../config/examples.json',import.meta.url),'utf8'));
test('one versioned schema supports operations and a distinct customer without authority fields',()=>{
 const own=validatedDeployment('operations',examples.operations),customer=validatedDeployment('customer-north',examples['customer-north']);
 assert.equal(own.workspaceName,'KORVNT Operations');assert.equal(customer.workspaceName,'Northline Security');assert.notEqual(own.accent,customer.accent);
 assert.equal(customer.rolePolicy.defaultRole,'viewer');assert.equal(customer.retention.automatic,false);
 assert.ok(contrastOnSurface(own.accent)>=4.5&&contrastOnSurface(customer.accent)>=4.5);
 assert.deepEqual(own.enabledModules,customer.enabledModules);assert.equal(own.reporting.currencyConversion,false);
});
test('configuration rejects remote styles, grants, unsafe contrast and unsupported deployment promises',()=>{
 for(const input of [{version:2},{orgId:'other'},{accent:'url(https://example.test)'},{accent:'#181b21'},
  {logo:'https://example.test/logo.svg'},{enabledModules:['trade']},{enabledModules:['incident-map','incident-map']},
  {rolePolicy:{defaultRole:'admin'}},{rolePolicy:{managedAccess:'global'}},{deployment:{remoteAccess:true}},
  {deployment:{model:'air-gapped'}},{retention:{automatic:true}},{retention:{days:0}},{reporting:{currencyConversion:true}}])
  assert.throws(()=>validatedDeployment('operations',input));
});
test('asset grouping validates structure but never creates an access grant',()=>{
 const c=validatedDeployment('customer-north',{assetGroups:[{id:'public-web',label:'Public services',assetIds:['web-1','api-2']}]});
 assert.deepEqual(c.assetGroups[0].assetIds,['web-1','api-2']);assert.equal(c.permissions,undefined);
 assert.throws(()=>validatedDeployment('operations',{assetGroups:[{id:'x',label:'Group',assetIds:['a','a']}]}));
 assert.throws(()=>validatedDeployment('operations',{assetGroups:[{id:'x',label:'Group',assetIds:[],role:'admin'}]}));
});
