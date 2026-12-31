import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {testEnv,call,record,seed} from './helpers.mjs';
import {execute} from '../dist/worker.js';
import {sealCalendar} from '../dist/calendar-oauth.mjs';
import {drainOutbox} from '../dist/effects.mjs';
async function fixture(){
 const env=testEnv();Object.assign(env,{MIGRATION_MODE:'production',CUTOVER_CONFIRMED:'true',CALENDAR_ENABLED:'true',CALENDAR_AUTH:'oauth',FT_PEPPER:'synthetic-task-revoke-pepper-over-32-characters',GOOGLE_DRIVE_CLIENT_ID:'revoke-'+randomUUID(),GOOGLE_DRIVE_CLIENT_SECRET:'synthetic'});
 const key='calendar-user:c1:u1';env.DB.sqlite.prepare('INSERT INTO integrations VALUES(?,?,?,?)').run(key,await sealCalendar(env,key,{refreshToken:'synthetic'}),JSON.stringify({clientId:env.GOOGLE_DRIVE_CLIENT_ID}),new Date().toISOString());seed(env,'EmployeePreferences',{id:'pref',companyId:'c1',userId:'u1',calendarId:'personal@example.test',calendarConnectionKey:key});
 const saved=globalThis.fetch,events=new Map(),mode={},requests=[];const json=(x,status=200)=>Response.json(x,{status});
 globalThis.fetch=async(url,o={})=>{const u=new URL(url),method=o.method||'GET';requests.push({path:u.pathname,method});if(u.hostname==='oauth2.googleapis.com')return json({access_token:'synthetic',expires_in:3600});if(u.pathname.includes('/calendarList/'))return mode.accessLost?json({},404):json({accessRole:'owner'});const id=decodeURIComponent(u.pathname.split('/').at(-1));if(method==='POST'){const e=JSON.parse(o.body);if(events.has(e.id))return json({},409);events.set(e.id,e);if(mode.holdPost)await mode.holdPost();return json(e,201);}if(method==='PATCH'){if(!events.has(id))return json({},404);events.set(id,{...events.get(id),...JSON.parse(o.body)});return json(events.get(id));}if(method==='DELETE'){if(mode.accessLost)return json({},404);if(mode.denyDelete)return json({},403);const had=events.delete(id);return had?new Response(null,{status:204}):json({},404);}throw Error('Unexpected request '+url);};
 const api=(role,action,data={})=>execute(env,call(role,action,{companyId:'c1',...data}));
 const create=async()=>{const r=await api('a','tasksCreate',{recipientIds:['u1'],title:'Prüfauftrag',body:'Bitte prüfen',dueDate:'2027-01-15'});return r.data.threads[0].id;};
 const revoke=id=>api('a','taskRevoke',{threadId:id}),status=async id=>(await api('a','commList')).data.threads.find(t=>t.id===id);
 const drain=async()=>{for(let i=0;i<4;i++)await drainOutbox(env);};
 return {env,api,create,revoke,status,drain,events,mode,requests,close(){globalThis.fetch=saved;env.DB.sqlite.close();}};
}
test('creator revokes an accepted task, retains its history and removes its Google deadline with an auditable delivery status',async()=>{
 const x=await fixture();try{
  const id=await x.create();await x.drain();assert.equal(x.events.size,1);await x.api('1','commTaskStatus',{threadId:id,status:'ACCEPTED'});
  await x.revoke(id);assert.equal(record(x.env,'CommThreads',id).status,'CANCELLED');assert.equal((await x.status(id)).calendarRemoval.status,'PENDING');
  await x.drain();assert.equal(x.events.size,0);assert.equal((await x.status(id)).calendarRemoval.status,'SENT');
  const replies=x.env.DB.sqlite.prepare("SELECT data FROM records WHERE table_name='CommReplies'").all().map(r=>JSON.parse(r.data));assert.ok(replies.some(r=>Buffer.from(r.bodyEncoded,'base64url').toString().includes('widerrufen')));
  const count=x.env.DB.sqlite.prepare("SELECT count(*) n FROM outbox WHERE kind='calendar'").get().n;assert.equal((await x.revoke(id)).data.changed,false);assert.equal(x.env.DB.sqlite.prepare("SELECT count(*) n FROM outbox WHERE kind='calendar'").get().n,count);
 }finally{x.close();}
});
test('a failed or queued old calendar creation cannot resurrect a revoked task or block its deletion',async()=>{
 const x=await fixture();try{
  const id=await x.create(),old=x.env.DB.sqlite.prepare("SELECT id FROM outbox WHERE kind='calendar'").get().id;x.env.DB.sqlite.prepare("UPDATE outbox SET status='ERROR' WHERE id=?").run(old);
  const result=await x.revoke(id);await drainOutbox(x.env,{jobIds:result.data.calendarJobIds});assert.equal((await x.status(id)).calendarRemoval.status,'SENT');
  x.env.DB.sqlite.prepare("UPDATE outbox SET status='QUEUED',available_at=0 WHERE id=?").run(old);await x.drain();assert.equal(x.events.size,0);assert.equal(x.requests.filter(r=>r.method==='POST'&&r.path.endsWith('/events')).length,0);
 }finally{x.close();}
});
test('revocation during a Google POST cleans up that same event and serializes the pending delete',async()=>{
 const x=await fixture();let release;try{
  const id=await x.create();let arrived;const ready=new Promise(r=>arrived=r),gate=new Promise(r=>release=r);x.mode.holdPost=async()=>{arrived();await gate;};const send=drainOutbox(x.env);await ready;assert.equal(x.events.size,1);
  const cancel=await x.revoke(id);await drainOutbox(x.env,{jobIds:cancel.data.calendarJobIds});assert.equal((await x.status(id)).calendarRemoval.status,'PENDING');release();await send;await x.drain();assert.equal(x.events.size,0);assert.equal((await x.status(id)).calendarRemoval.status,'SENT');
 }finally{release?.();x.close();}
});
test('a Google deletion error remains visible instead of falsely confirming calendar removal',async()=>{
 const x=await fixture();try{
  const id=await x.create();await x.drain();const cancel=await x.revoke(id);x.mode.denyDelete=true;x.env.DB.sqlite.prepare("UPDATE outbox SET attempts=7 WHERE id=?").run(cancel.data.calendarJobIds[0]);await drainOutbox(x.env,{jobIds:cancel.data.calendarJobIds});
  const t=await x.status(id);assert.equal(t.calendarRemoval.status,'ERROR');assert.match(t.calendarRemoval.error,/403/);assert.equal(x.events.size,1);
 }finally{x.close();}
});
test('only the creator can revoke, and revoked tasks reject stale status, edit and reply requests',async()=>{
 const x=await fixture();try{
  const id=await x.create();await assert.rejects(()=>x.api('1','taskRevoke',{threadId:id}),/Berechtigung/);await assert.rejects(()=>x.api('b','taskRevoke',{threadId:id}),/Berechtigung|gefunden|Ersteller/);
  await x.revoke(id);for(const [role,action,data] of [['1','commTaskStatus',{status:'ACCEPTED'}],['a','commTaskStatus',{status:'OPEN',note:'Zurück'}],['a','taskUpdate',{title:'Falsche Änderung'}],['1','commReply',{body:'Alt'}]])await assert.rejects(()=>x.api(role,action,{threadId:id,...data}),/widerrufen/);
  assert.equal(record(x.env,'CommThreads',id).status,'CANCELLED');
 }finally{x.close();}
});

test('an inaccessible calendar returning 404 cannot falsely confirm deadline removal',async()=>{
 const x=await fixture();try{
  const id=await x.create();await x.drain();const cancel=await x.revoke(id);x.mode.accessLost=true;x.env.DB.sqlite.prepare("UPDATE outbox SET attempts=7 WHERE id=?").run(cancel.data.calendarJobIds[0]);await drainOutbox(x.env,{jobIds:cancel.data.calendarJobIds});
  const t=await x.status(id);assert.equal(t.calendarRemoval.status,'ERROR');assert.match(t.calendarRemoval.error,/404/);assert.equal(x.events.size,1);
 }finally{x.close();}
});
