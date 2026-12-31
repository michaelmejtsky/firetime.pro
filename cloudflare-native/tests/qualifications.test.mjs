import test from 'node:test';
import assert from 'node:assert/strict';
import {testEnv,call,record} from './helpers.mjs';
import {execute} from '../dist/worker.js';
import {Runtime} from '../dist/runtime.mjs';
import {createCore} from '../dist/core.mjs';
import {loadSnapshot,commit} from '../dist/store.mjs';
import {ViennaDate} from '../dist/time.mjs';
const save=(env,userId='u1',lastTraining='2023-06-21',qualificationIds=['default_bma'])=>execute(env,call('a','qualificationsSave',{userId,lastTraining,qualificationIds}));
async function tick(env,day){const snapshot=await loadSnapshot(env,{},{system:true}),runtime=new Runtime(snapshot),fixed=Date.parse(day+'T11:00:00Z');runtime.globals.Date=class extends ViennaDate{constructor(...args){super(...(args.length?args:[fixed]));}static now(){return fixed;}};const result=createCore(runtime).ft_qualReminders_();await commit(env,snapshot,runtime);return result;}
const rows=(env,t)=>env.DB.sqlite.prepare('SELECT data FROM records WHERE table_name=?').all(t).map(r=>JSON.parse(r.data));
test('qualifications are tenant-scoped, admin-managed and staff see only their own record',async()=>{
 const env=testEnv();try{
  const custom=await execute(env,call('a','qualificationTypeSave',{name:'Liftwart'}));await save(env,'u1','2024-02-29',['default_bma','default_extinguisher','default_rwa',custom.data.id]);
  const own=await execute(env,call('1','qualificationsGet'));assert.equal(own.data.catalog.find(q=>q.id==='default_bma').name,'Technik Seminar BMA');assert.equal(own.data.catalog.find(q=>q.id==='default_sprinkler').name,'Technik Seminar Sprinkler');assert.equal(own.data.catalog.filter(q=>q.name==='Technik Seminar RWA').length,1);assert.ok(own.data.catalog.some(q=>q.id==='default_rwa'&&q.name==='Fachkundiger Rauchwärmeabzugsanlage'));assert.ok(own.data.employees[0].qualificationIds.includes('default_bma'));assert.equal(own.data.catalog.find(q=>q.id==='default_extinguisher').name,'Fachkundiger Feuerlöscher ÖNORM F 1053');for(const id of ['default_extinguisher','default_rwa'])assert.ok(own.data.employees[0].qualificationIds.includes(id));for(const name of ['Fachkundiger Feuerlöscher ÖNORM F 1056','Fachkundiger Brandschutzklappen'])assert.equal(own.data.catalog.filter(q=>q.name===name).length,1);assert.equal(own.data.employees.length,1);assert.equal(own.data.employees[0].id,'u1');assert.equal(own.data.employees[0].firePass.expiresOn,'2029-02-28');assert.equal(own.data.employees[0].firePass.remindOn,'2027-08-28');
  const other=await execute(env,call('c','qualificationsGet'));assert.ok(!other.data.catalog.some(q=>q.name==='Liftwart'));assert.ok(!other.data.employees.some(e=>e.id==='u1'));
  for(const action of ['qualificationsSave','qualificationTypeSave'])await assert.rejects(()=>execute(env,call('1',action,{userId:'u1',qualificationIds:[],name:'Test'})),/Berechtigung|erlaubt|berechtigt|Zugriff/i);
  await assert.rejects(()=>execute(env,call('a','qualificationsSave',{userId:'x1',qualificationIds:[]})),/Zugriff|Firma|nicht gefunden/i);
  await assert.rejects(()=>execute(env,call('a','qualificationTypeSave',{name:'technik seminar bma'})),/bereits/);
  await assert.rejects(()=>save(env,'u1','2023-06-21',['bogus']));await assert.rejects(()=>save(env,'u1','2023-02-30',[]));await assert.rejects(()=>save(env,'u1','2099-01-01',[]));
 }finally{env.DB.sqlite.close();}
});
test('18-month warning and expiry notify employee and admin once, renewal schedules a new cycle',async()=>{
 const env=testEnv();Object.assign(env,{MAIL_ENABLED:'true',MAIL_API_KEY:'synthetic',MAIL_FROM:'sender@example.test'});try{
  await save(env);assert.equal((await tick(env,'2026-12-20')).queued,0);
  assert.equal((await tick(env,'2026-12-21')).queued,2);assert.equal((await tick(env,'2026-12-22')).queued,0);
  let out=rows(env,'Notifications');assert.deepEqual(new Set(out.map(n=>n.userId)),new Set(['u1','a1']));assert.ok(out.every(n=>n.kind==='FIREPASS'&&n.status==='QUEUED'));
  assert.equal((await tick(env,'2028-06-21')).queued,0);assert.equal((await tick(env,'2028-06-22')).queued,2);assert.equal((await tick(env,'2028-06-23')).queued,0);
  await save(env,'u1','2026-12-01',[]);assert.equal((await tick(env,'2028-06-23')).queued,0);assert.equal((await tick(env,'2030-06-01')).queued,2);
  assert.equal(env.DB.sqlite.prepare("SELECT count(*) n FROM outbox WHERE kind='mail'").get().n,6);
 }finally{env.DB.sqlite.close();}
});
test('missing dates do not send reminders and an admin employee is notified only once',async()=>{
 const env=testEnv();Object.assign(env,{MAIL_ENABLED:'true',MAIL_API_KEY:'synthetic',MAIL_FROM:'sender@example.test'});try{await save(env,'u1','',[]);assert.equal((await tick(env,'2026-12-21')).queued,0);await save(env,'a1');assert.equal((await tick(env,'2026-12-21')).queued,1);}finally{env.DB.sqlite.close();}
});
test('qualification-constrained assignments reject unqualified recipients atomically',async()=>{
 const env=testEnv();try{
  await save(env);const request={kind:'TASK',title:'BMA prüfen',body:'Prüfung',recipientIds:['u1','u2'],requiredQualificationId:'default_bma'};
  await assert.rejects(()=>execute(env,call('a','tasksCreate',request)),/Qualifikation/);assert.equal(rows(env,'CommThreads').length,0);
  const result=await execute(env,call('a','tasksCreate',{...request,recipientIds:['u1']}));assert.equal(result.data.created,1);
  await assert.rejects(()=>execute(env,call('a','tasksCreate',{...request,requiredQualificationId:'firepass',recipientIds:['u2']})),/Qualifikation/);
  assert.equal(record(env,'Users','u1').monthlyHours,25);
 }finally{env.DB.sqlite.close();}
});

test('reminders enqueue independent push and mail channels and retry unconfigured mail later',async()=>{
 let env=testEnv();Object.assign(env,{PUSH_ENABLED:'true',FT_PEPPER:'synthetic-qualification-pepper-more-than-32-characters'});
 const {productionSettings}=await import('../dist/production.mjs');env=await productionSettings(env,{createPush:true});
 const {seed}=await import('./helpers.mjs');for(const userId of ['u1','a1'])seed(env,'PushDevices',{id:'push-'+userId,companyId:'c1',userId,endpoint:'https://web.push.apple.com/'+userId,p256dh:Buffer.alloc(65,4).toString('base64url'),auth:Buffer.alloc(16,3).toString('base64url')});
 try{
  await save(env);assert.equal((await tick(env,'2026-12-21')).queued,2);assert.equal((await tick(env,'2026-12-22')).queued,0);
  assert.equal(env.DB.sqlite.prepare("SELECT count(*) n FROM outbox WHERE kind='push'").get().n,2);
  Object.assign(env,{MAIL_ENABLED:'true',MAIL_API_KEY:'synthetic',MAIL_FROM:'sender@example.test'});assert.equal((await tick(env,'2026-12-22')).queued,2);assert.equal((await tick(env,'2026-12-23')).queued,0);
  assert.equal(env.DB.sqlite.prepare("SELECT count(*) n FROM outbox WHERE kind='mail'").get().n,2);
  assert.equal(env.DB.sqlite.prepare("SELECT count(*) n FROM outbox WHERE kind='push'").get().n,2);
 }finally{env.DB.sqlite.close();}
});

test('terminal reminder delivery errors are not silently requeued as possible duplicates',async()=>{
 const env=testEnv();Object.assign(env,{MAIL_ENABLED:'true',MAIL_API_KEY:'synthetic',MAIL_FROM:'sender@example.test'});try{
  await save(env);await tick(env,'2026-12-21');env.DB.sqlite.exec("UPDATE records SET data=json_set(data,'$.status','ERROR') WHERE table_name='Notifications'; UPDATE outbox SET status='ERROR'");
  assert.equal((await tick(env,'2026-12-22')).queued,0);assert.ok(rows(env,'Notifications').every(n=>n.status==='ERROR'));
 }finally{env.DB.sqlite.close();}
});

test('each expert qualification has its own five-year period and warns after four years, once per recipient and phase',async()=>{
 const env=testEnv();Object.assign(env,{MAIL_ENABLED:'true',MAIL_API_KEY:'synthetic',MAIL_FROM:'sender@example.test'});const ids=['default_extinguisher','default_extinguisher_1056','default_rwa'];
 const update=dates=>execute(env,call('a','qualificationsSave',{userId:'u1',lastTraining:'',qualificationIds:ids,qualificationDates:Object.fromEntries(ids.map(id=>[id,dates]))}));
 try{
  await update('2022-01-15');const own=(await execute(env,call('1','qualificationsGet'))).data;
  for(const id of ids){assert.equal(own.employees[0].qualificationValidity[id].expiresOn,'2027-01-15');assert.equal(own.employees[0].qualificationValidity[id].remindOn,'2026-01-15');}
  assert.equal((await tick(env,'2026-01-14')).queued,0);assert.equal((await tick(env,'2026-01-15')).queued,6);assert.equal((await tick(env,'2026-01-16')).queued,0);
  assert.equal((await tick(env,'2027-01-15')).queued,0);assert.equal((await tick(env,'2027-01-16')).queued,6);assert.equal((await tick(env,'2027-01-17')).queued,0);
  assert.ok(rows(env,'Notifications').every(n=>n.kind==='QUALIFICATION'));assert.deepEqual(new Set(rows(env,'Notifications').map(n=>n.userId)),new Set(['u1','a1']));
  await update('2026-12-01');assert.equal((await tick(env,'2027-01-17')).queued,0);assert.equal((await tick(env,'2030-12-01')).queued,6);
 }finally{env.DB.sqlite.close();}
});
test('expert dates remain independent, survive old clients and reject invalid dates without changing existing records',async()=>{
 const env=testEnv(),ids=['default_extinguisher','default_rwa'];try{
  await execute(env,call('a','qualificationsSave',{userId:'u1',qualificationIds:ids,qualificationDates:{default_extinguisher:'2020-02-29',default_rwa:'2024-06-01'}}));
  await save(env,'u1','',ids);let e=(await execute(env,call('1','qualificationsGet'))).data.employees[0];assert.equal(e.qualificationValidity.default_extinguisher.expiresOn,'2025-02-28');assert.equal(e.qualificationValidity.default_rwa.expiresOn,'2029-06-01');
  for(const dates of [{default_rwa:'2099-01-01'},{default_rwa:'2024-02-30'},{other:'2024-01-01'}])await assert.rejects(()=>execute(env,call('a','qualificationsSave',{userId:'u1',qualificationIds:ids,qualificationDates:dates})),/Datum|Zukunft|Weiterbildungsdaten/);
  e=(await execute(env,call('1','qualificationsGet'))).data.employees[0];assert.equal(e.qualificationValidity.default_rwa.lastTraining,'2024-06-01');
  await save(env,'u2','',['default_extinguisher']);const other=(await execute(env,call('2','qualificationsGet'))).data.employees[0];assert.equal(other.qualificationValidity.default_extinguisher.status,'MISSING');
  await save(env,'u1','',[]);assert.equal((await tick(env,'2026-12-31')).queued,0);
 }finally{env.DB.sqlite.close();}
});
