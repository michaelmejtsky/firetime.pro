import test from 'node:test';
import assert from 'node:assert/strict';
import {testEnv,call} from './helpers.mjs';
import {execute} from '../dist/worker.js';
import {productionSettings} from '../dist/production.mjs';
test('central system admin registers only their own device, queues a test and unregisters without a company',async()=>{
 let env=testEnv();Object.assign(env,{PUSH_ENABLED:'true',FT_PEPPER:'synthetic-private-pepper-at-least-32-chars'});env=await productionSettings(env,{createPush:true});
 const subscription={endpoint:'https://web.push.apple.com/synthetic-system-device',keys:{p256dh:Buffer.alloc(65,4).toString('base64url'),auth:Buffer.alloc(16,3).toString('base64url')}};
 try{
  const registered=await execute(env,call('b','pushRegister',{subscription}));assert.ok(registered.data.deviceId);
  const status=await execute(env,call('b','pushStatus'));assert.equal(status.data.deviceCount,1);assert.equal(status.data.deliveryConfigured,true);
  assert.equal((await execute(env,call('1','pushStatus'))).data.deviceCount,0);
  const queued=await execute(env,call('b','pushTest'));assert.equal(queued.data.push.queued,1);
  assert.equal(JSON.parse(env.DB.sqlite.prepare("SELECT payload FROM outbox WHERE kind='push'").get().payload).actor.id,'s1');
  await assert.rejects(()=>execute(env,call('b','pushRegister',{subscription,companyId:'c1'})),/Mitarbeiterkonto/);
  await execute(env,call('b','pushUnregister',{deviceId:registered.data.deviceId}));assert.equal((await execute(env,call('b','pushStatus'))).data.deviceCount,0);
 }finally{env.DB.sqlite.close();}
});
