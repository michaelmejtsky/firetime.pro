import test from 'node:test';
import assert from 'node:assert/strict';
import {testEnv,call,record,seed} from './helpers.mjs';
import {execute} from '../dist/worker.js';
import {digest} from '../dist/runtime.mjs';
const api=(env,role,action,data)=>execute(env,call(role,action,data));
test('admin changes a staff login email without changing password, balances or sessions',async()=>{
 const env=testEnv();try{
  const before=record(env,'Users','u1');
  const r=await api(env,'a','userUpdate',{id:'u1',email:'  NEW.Login@example.test  '});assert.equal(r.data.email,'new.login@example.test');
  const after=record(env,'Users','u1');for(const key of ['passwordHash','salt','monthlyHours','leaveBalance','status'])assert.equal(after[key],before[key]);
  assert.ok((await execute(env,{type:'login',email:after.email,password:'long-test-password'})).data.token);
  await assert.rejects(()=>execute(env,{type:'login',email:before.email,password:'long-test-password'}),/Passwort ungültig/);
  assert.equal((await api(env,'1','home',{companyId:'c1',month:'2026-12',view:'shell',reportsMode:'none'})).data.me.email,after.email);
 }finally{env.DB.sqlite.close();}
});
test('login email uniqueness is global and rolls back an entire staff edit on conflict',async()=>{
 const env=testEnv();try{
  for(const email of ['u2@example.test','x1@example.test']){
   await assert.rejects(()=>api(env,'a','userUpdate',{id:'u1',name:'Must not persist',email}),/bereits/);
   assert.equal(record(env,'Users','u1').name,'Test u1');assert.equal(record(env,'Users','u1').email,'u1@example.test');
  }
  await assert.rejects(()=>api(env,'a','userUpdate',{id:'u1',email:'not-an-email'}),/E-Mail/);
  await assert.rejects(()=>api(env,'a','userUpdate',{id:'x1',email:'other@example.test'}),/Zugriff|Berechtigung|Firma|nicht gefunden/);
  await assert.rejects(()=>api(env,'1','userUpdate',{id:'u1',email:'staff@example.test'}),/Berechtigung/);
  await assert.rejects(()=>api(env,'a','userUpdate',{id:'s1',email:'system@example.test'}),/Zugriff|Berechtigung|Systemadmin|nicht gefunden/);
 }finally{env.DB.sqlite.close();}
});
test('own email change requires current password and works for employees and the systemadmin',async()=>{
 const env=testEnv();try{
  await assert.rejects(()=>api(env,'1','accountEmailUpdate',{email:'own@example.test',currentPassword:'wrong'}),/Passwort/);
  await assert.rejects(()=>api(env,'1','accountEmailUpdate',{id:'u2',email:'own@example.test',currentPassword:'long-test-password'}),/eigene/);
  assert.equal(record(env,'Users','u1').email,'u1@example.test');
  const change=await api(env,'1','accountEmailUpdate',{email:'own@example.test',currentPassword:'long-test-password'});assert.equal(change.data.changed,true);
  assert.equal((await api(env,'1','accountEmailUpdate',{email:'own@example.test',currentPassword:'long-test-password'})).data.changed,false);
  const sys=await api(env,'b','accountEmailUpdate',{email:'sys@example.test',currentPassword:'long-test-password'});assert.equal(sys.data.email,'sys@example.test');
  assert.ok((await execute(env,{type:'login',email:'sys@example.test',password:'long-test-password'})).data.token);
 }finally{env.DB.sqlite.close();}
});
test('changing login address invalidates previous invitation/reset links and cancels queued old-address mail only',async()=>{
 const env=testEnv(),invite='d'.repeat(64),reset='e'.repeat(64);try{
  seed(env,'Invites',{id:digest(invite),userId:'u1',expiresAt:'2035-01-01T00:00:00Z',usedAt:''});
  seed(env,'Invites',{id:'reset:'+digest(reset),userId:'u1',expiresAt:'2035-01-01T00:00:00Z',usedAt:''});
  seed(env,'Invites',{id:'other',userId:'u2',expiresAt:'2035-01-01T00:00:00Z',usedAt:''});
  for(const [id,to,status,lease] of [['old','u1@example.test','QUEUED',0],['retry','u1@example.test','RETRY',0],['error','u1@example.test','ERROR',0],['expired-worker','u1@example.test','RUNNING',0],['other','u2@example.test','QUEUED',0],['sent','u1@example.test','SENT',0],['in-flight','u1@example.test','QUEUED',Date.now()+60000]])env.DB.sqlite.prepare('INSERT INTO outbox(id,kind,payload,status,lease_until,created_at) VALUES(?,?,?,?,?,?)').run(id,'mail',JSON.stringify({message:{to}}),status,lease,new Date().toISOString());
  await api(env,'a','userUpdate',{id:'u1',email:'new@example.test'});
  assert.ok(record(env,'Invites',digest(invite)).usedAt);assert.ok(record(env,'Invites','reset:'+digest(reset)).usedAt);assert.equal(record(env,'Invites','other').usedAt,'');
  const status=id=>env.DB.sqlite.prepare('SELECT status FROM outbox WHERE id=?').get(id).status;
  for(const id of ['old','retry','error','expired-worker'])assert.equal(status(id),'CANCELLED');assert.equal(status('other'),'QUEUED');assert.equal(status('sent'),'SENT');assert.equal(status('in-flight'),'QUEUED');
  await assert.rejects(()=>execute(env,{type:'activate',invite,password:'1234'}),/ungültig|abgelaufen/);
  await assert.rejects(()=>execute(env,{type:'resetConfirm',resetToken:reset,password:'1234'}),/verwendet/);
 }finally{env.DB.sqlite.close();}
});
