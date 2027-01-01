import test from 'node:test';
import assert from 'node:assert/strict';
import {testEnv,call,record,seed} from './helpers.mjs';
import {execute} from '../dist/worker.js';
import {digest} from '../dist/runtime.mjs';
const api=(env,role,action,data)=>execute(env,call(role,action,data));
test('blocking invalidates sessions, activation/reset links and push devices; unblocking retains history and password',async()=>{
 const env=testEnv();try{
  const user=record(env,'Users','u1'),token='d'.repeat(64);seed(env,'Invites',{id:digest(token),userId:'u1',expiresAt:'2035-01-01'});seed(env,'PushDevices',{id:'device',companyId:'c1',userId:'u1'});seed(env,'Months',{id:'report',companyId:'c1',userId:'u1',month:'2026-12',status:'FINAL'});
  for(const [id,kind,payload] of [['mail','mail',{message:{to:user.email}}],['push','push',{actor:{id:user.id}}],['other','mail',{message:{to:'u2@example.test'}}]])env.DB.sqlite.prepare('INSERT INTO outbox(id,kind,payload,created_at) VALUES(?,?,?,?)').run(id,kind,JSON.stringify(payload),new Date().toISOString());
  await api(env,'a','userAccess',{id:'u1',operation:'block'});assert.equal(record(env,'Users','u1').status,'DISABLED');assert.equal(record(env,'Sessions',digest('1'.repeat(64))),null);assert.equal(record(env,'PushDevices','device'),null);
  await assert.rejects(()=>api(env,'1','home',{}),/anmelden|abgelaufen|aktiv/);await assert.rejects(()=>execute(env,{type:'activate',invite:token,password:'1234'}));await assert.rejects(()=>api(env,'a','userInvite',{id:'u1'}),/gesperrt/);
  for(const id of ['mail','push'])assert.equal(env.DB.sqlite.prepare('SELECT status FROM outbox WHERE id=?').get(id).status,'CANCELLED');assert.equal(env.DB.sqlite.prepare("SELECT status FROM outbox WHERE id='other'").get().status,'QUEUED');
  await api(env,'a','userAccess',{id:'u1',operation:'unblock'});assert.equal(record(env,'Users','u1').passwordHash,user.passwordHash);assert.equal(record(env,'Months','report').status,'FINAL');assert.ok((await execute(env,{type:'login',email:user.email,password:'long-test-password'})).data.token);
 }finally{env.DB.sqlite.close();}
});
test('deleted access cannot be restored or invited and business records remain',async()=>{
 const env=testEnv();try{
  seed(env,'Activities',{id:'work',companyId:'c1',userId:'u1',start:'2026-12-01T10:00:00Z',end:'2026-12-01T11:00:00Z'});
  await api(env,'a','userAccess',{id:'u1',operation:'delete'});assert.equal(record(env,'Users','u1').status,'DELETED');assert.equal(record(env,'Users','u1').passwordHash,'');assert.ok(record(env,'Activities','work'));
  for(const [action,data] of [['userUpdate',{status:'ACTIVE'}],['userAccess',{operation:'unblock'}],['userInvite',{}],['userPasswordReset',{}]])await assert.rejects(()=>api(env,'a',action,{id:'u1',...data}),/gelöscht/);
 }finally{env.DB.sqlite.close();}
});
test('access permissions protect self, other companies, systemadmin and final active company administrator',async()=>{
 const env=testEnv();try{
  for(const [role,id] of [['a','a1'],['a','x1'],['b','s1'],['b','a1'],['1','u2']])await assert.rejects(()=>api(env,role,'userAccess',{id,operation:'delete'}));
  await assert.rejects(()=>api(env,'b','userUpdate',{id:'a1',role:'STAFF'}),/Firmenadmin/);
  await api(env,'a','userUpdate',{id:'u2',status:'DISABLED'});assert.equal(record(env,'Sessions',digest('2'.repeat(64))),null);
  seed(env,'ActivityTimers',{id:'running',companyId:'c1',userId:'u1',start:'2027-01-01T08:00:00Z'});await assert.rejects(()=>api(env,'a','userAccess',{id:'u1',operation:'delete'}),/Arbeitszeit/);
  const invited=record(env,'Users','u2');invited.passwordHash='';env.DB.sqlite.prepare("UPDATE records SET data=? WHERE table_name='Users' AND record_id='u2'").run(JSON.stringify(invited));await api(env,'a','userAccess',{id:'u2',operation:'unblock'});assert.equal(record(env,'Users','u2').status,'INVITED');
 }finally{env.DB.sqlite.close();}
});
