import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {testEnv,call} from './helpers.mjs';
import {execute} from '../dist/worker.js';
import {sealCalendar} from '../dist/calendar-oauth.mjs';
import {vehicleIdsForEvent,BSB_VEHICLE_CALENDAR} from '../dist/vehicles.mjs';
const origin='https://firetime.test',future='2030-01-15',json=(x,status=200)=>new Response(JSON.stringify(x),{status});
async function fixture(){
 const env=testEnv();Object.assign(env,{CALENDAR_ENABLED:'true',CALENDAR_AUTH:'oauth',FT_PEPPER:'synthetic-vehicle-pepper-more-than-32-characters',GOOGLE_DRIVE_CLIENT_ID:'synthetic-'+randomUUID(),GOOGLE_DRIVE_CLIENT_SECRET:'synthetic'});
 const key='calendar:c1';env.DB.sqlite.prepare('INSERT INTO integrations VALUES(?,?,?,?)').run(key,await sealCalendar(env,key,{refreshToken:'synthetic-'+randomUUID()}),JSON.stringify({clientId:env.GOOGLE_DRIVE_CLIENT_ID,email:'synthetic@example.test'}),new Date().toISOString());
 const saved=globalThis.fetch,items=new Map(),requests=[],mode={role:'owner',ambiguous:false,readError:false,race:false};
 const range=e=>[Date.parse(e.start.dateTime||e.start.date+'T00:00:00+01:00'),Date.parse(e.end.dateTime||e.end.date+'T00:00:00+01:00')];
 globalThis.fetch=async(url,o={})=>{
  const u=new URL(url),method=o.method||'GET';requests.push({url:u,method,body:o.body,headers:o.headers});
  if(u.hostname==='oauth2.googleapis.com')return json({access_token:'synthetic',expires_in:3600});
  if(u.pathname.includes('/calendarList/'))return json({id:BSB_VEHICLE_CALENDAR,summary:'BSB Fahrzeuge',accessRole:mode.role,timeZone:'Europe/Vienna'});
  const m=u.pathname.match(/\/events(?:\/([^/]+))?$/);assert.ok(m,'Unexpected request '+url);
  if(mode.readError&&method==='GET')return json({},503);
  if(method==='POST'){
   const e=JSON.parse(o.body);if(items.has(e.id))return json({},409);e.etag='"v1"';e.status='confirmed';items.set(e.id,e);if(mode.afterPost){const hook=mode.afterPost;mode.afterPost=null;await hook();}
   if(mode.race)items.set('race',{id:'race',summary:'Skoda andere Person',start:e.start,end:e.end,etag:'"external"'});
   if(mode.ambiguous){mode.ambiguous=false;throw Error('Synthetische unterbrochene Antwort');}return json(e,201);
  }
  if(method==='DELETE'){const e=items.get(m[1]);if(!e)return new Response(null,{status:404});assert.equal(o.headers['If-Match'],e.etag);items.delete(m[1]);return new Response(null,{status:204});}
  if(m[1])return items.has(m[1])?json(items.get(m[1])):json({},404);
  if(mode.onList){const hook=mode.onList;mode.onList=null;await hook();}assert.equal(u.searchParams.get('singleEvents'),'true');assert.equal(u.searchParams.get('timeZone'),'Europe/Vienna');
  const a=Date.parse(u.searchParams.get('timeMin')),b=Date.parse(u.searchParams.get('timeMax'));
  return json({items:[...items.values()].filter(e=>{const [s,t]=range(e);return t>a&&s<b;})});
 };
 const api=(role,action,data={})=>execute(env,call(role,action,{companyId:'c1',...data}),'',origin).then(r=>r.data);
 const setup=()=>api('a','vehicleSetup',{calendarId:BSB_VEHICLE_CALENDAR,revision:0,vehicles:[{name:'Skoda',aliases:['ST-100','Škoda']},{name:'Cupra',aliases:['ST-200']}]});
 const state=()=>api('1','vehicleState',{month:'2030-01'});
 const vehicle=async(name='Skoda')=>(await state()).vehicles.find(v=>v.name===name).id;
 const reserve=async(role='1',extra={})=>api(role,'vehicleReserve',{vehicleId:await vehicle(),userId:role==='2'?'u2':'u1',start:future+'T08:00',end:future+'T10:00',requestId:randomUUID(),...extra});
 return {env,api,setup,state,vehicle,reserve,items,requests,mode,close(){globalThis.fetch=saved;env.DB.sqlite.close();}};
}
test('vehicle setup is tenant-scoped, admin-only, verifies Google write permission and preserves its revision',async()=>{
 const x=await fixture();try{
  const initial=await x.api('a','vehicleState',{month:'2030-01'});assert.equal(initial.calendarId,BSB_VEHICLE_CALENDAR);assert.deepEqual(initial.suggestedVehicles.map(v=>v.name),['Skoda','Cupra','Bus','Crafter','Reno 4','Reno 5']);
  await assert.rejects(()=>x.api('1','vehicleSetup',{vehicles:[]}),/Firmenadmin/);
  await assert.rejects(()=>x.api('1','vehicleState',{companyId:'c2',month:'2030-01'}),/Zugriff/);
  x.mode.role='reader';await assert.rejects(()=>x.setup(),/Schreibrechte/);x.mode.role='owner';await x.setup();
  assert.equal((await x.state()).vehicles.length,2);await assert.rejects(()=>x.setup(),/zwischenzeitlich/);
 }finally{x.close();}
});
test('existing titles match whole vehicle names or plates; unassigned and all-day bookings block conservatively',async()=>{
 const x=await fixture();try{
  await x.setup();const vehicles=(await x.state()).vehicles;
  assert.deepEqual(vehicleIdsForEvent({summary:'ST-100 Max'},vehicles,'c1'),[vehicles[0].id]);
  assert.deepEqual(vehicleIdsForEvent({summary:'Skodachtest'},vehicles,'c1'),[]);
  x.items.set('old',{id:'old',summary:'Cupra Max',start:{dateTime:future+'T08:00:00+01:00'},end:{dateTime:future+'T10:00:00+01:00'}});
  assert.equal((await x.api('1','vehicleCheck',{vehicleId:await x.vehicle(),start:future+'T08:00',end:future+'T10:00'})).available,true);
  assert.equal((await x.api('1','vehicleCheck',{vehicleId:await x.vehicle('Cupra'),start:future+'T08:00',end:future+'T10:00'})).available,false);
  x.items.set('unknown',{id:'unknown',summary:'Max',start:{date:future},end:{date:'2030-01-16'}});
  assert.equal((await x.api('1','vehicleCheck',{vehicleId:await x.vehicle(),start:future+'T13:00',end:future+'T14:00'})).available,false);
  assert.equal((await x.state()).events.find(e=>e.id==='unknown').vehicleIds.length,0);
 }finally{x.close();}
});
test('a booking writes one confirmed Google event in Vienna time and repeated intent never duplicates it',async()=>{
 const x=await fixture();try{
  await x.setup();const requestId=randomUUID(),r=await x.reserve('1',{requestId});assert.equal(r.status,'CONFIRMED');
  const e=[...x.items.values()][0];assert.equal(e.summary,'Skoda · Test u1');assert.equal(e.start.dateTime,'2030-01-15T07:00:00.000Z');assert.equal(e.start.timeZone,'Europe/Vienna');
  const again=await x.reserve('1',{requestId});assert.equal(again.id,r.id);assert.equal(x.requests.filter(r=>r.method==='POST'&&r.url.pathname.endsWith('/events')).length,1);
  await assert.rejects(()=>x.reserve('1',{requestId,end:future+'T11:00'}),/Anfragekennung/);
  const state=await x.state();assert.equal(state.events[0].booking.canCancel,true);assert.equal(state.events[0].booking.userName,'Test u1');
 }finally{x.close();}
});
test('concurrent FireTime bookings for the same vehicle cannot both succeed; different vehicles can overlap',async()=>{
 const x=await fixture();try{
  await x.setup();const out=await Promise.allSettled([x.reserve(),x.reserve('2')]);assert.equal(out.filter(r=>r.status==='fulfilled'&&r.value.status==='CONFIRMED').length,1);assert.equal(x.items.size,1);
  const other=await x.reserve('2',{vehicleId:await x.vehicle('Cupra')});assert.equal(other.status,'CONFIRMED');assert.equal(x.items.size,2);
  const adjacent=await x.reserve('2',{start:future+'T10:00',end:future+'T11:00'});assert.equal(adjacent.status,'CONFIRMED');
 }finally{x.close();}
});
test('ambiguous Google insert stays pending even if later status reads fail; recovery uses the same event',async()=>{
 const x=await fixture();try{
  await x.setup();x.mode.ambiguous=true;const r=await x.reserve();assert.equal(r.status,'PENDING');assert.equal(x.items.size,1);
  x.mode.readError=true;const read=await x.api('1','vehicleResolve',{id:r.id});assert.equal(read.status,'PENDING');x.mode.readError=false;
  const done=await x.api('1','vehicleResolve',{id:r.id});assert.equal(done.status,'CONFIRMED');assert.equal(x.requests.filter(r=>r.method==='POST'&&r.url.pathname.endsWith('/events')).length,1);
 }finally{x.close();}
});
test('only the booking owner or an admin can cancel; deletion uses the current etag and never touches an old external event',async()=>{
 const x=await fixture();try{
  await x.setup();const r=await x.reserve();await assert.rejects(()=>x.api('2','vehicleCancel',{id:r.id}),/Konto/);
  x.items.set('external',{id:'external',summary:'Cupra Alte Reservierung',etag:'"outside"',start:{dateTime:'2030-01-16T08:00:00Z'},end:{dateTime:'2030-01-16T09:00:00Z'}});
  await assert.rejects(()=>x.api('a','vehicleCancel',{id:'external'}),/Konto/);
  const cancelled=await x.api('1','vehicleCancel',{id:r.id});assert.equal(cancelled.status,'CANCELLED');assert.ok(x.items.has('external'));assert.equal(x.items.size,1);
 }finally{x.close();}
});
test('an external booking arriving during insertion rolls back only the new FireTime event',async()=>{
 const x=await fixture();try{
  await x.setup();x.mode.race=true;const r=await x.reserve();assert.equal(r.status,'CONFLICT');assert.equal(x.items.size,1);assert.ok(x.items.has('race'));
 }finally{x.close();}
});
test('admins can reserve for a named employee; staff cannot impersonate another person',async()=>{
 const x=await fixture();try{
  await x.setup();await assert.rejects(()=>x.reserve('1',{userId:'u2'}),/eigenen Namen/);
  const r=await x.reserve('a',{userId:'u2'});assert.equal(r.userId,'u2');assert.equal([...x.items.values()][0].summary,'Skoda · Test u2');assert.equal(x.env.DB.sqlite.prepare('SELECT created_by FROM vehicle_bookings').get().created_by,'a1');
 }finally{x.close();}
});
test('calendar deletions and edits remain the source of truth and calendar outages never report availability',async()=>{
 const x=await fixture();try{
  await x.setup();const r=await x.reserve();x.items.clear();assert.equal((await x.state()).events.length,0);
  const again=await x.api('1','vehicleCheck',{vehicleId:await x.vehicle(),start:future+'T08:00',end:future+'T10:00'});assert.equal(again.available,true);
  x.mode.readError=true;await assert.rejects(()=>x.api('1','vehicleCheck',{vehicleId:r.vehicleId,start:future+'T08:00',end:future+'T10:00'}),/geladen/);assert.match((await x.state()).calendarError,/geladen/);
 }finally{x.close();}
});


test('a stale request cannot create or restore an event after its reservation was cancelled',async()=>{
 const x=await fixture();try{
  await x.setup();const vehicleId=await x.vehicle();let release,arrived;const gate=new Promise(r=>release=r),ready=new Promise(r=>arrived=r);x.mode.onList=async()=>{arrived();await gate;};
  const booking=x.api('1','vehicleReserve',{vehicleId,start:future+'T08:00',end:future+'T10:00',requestId:randomUUID()});await ready;x.env.DB.sqlite.prepare("UPDATE vehicle_bookings SET status='CANCELLED',lease_until=0").run();release();const r=await booking;
  assert.equal(r.status,'CANCELLED');assert.equal(x.items.size,0);
 }finally{x.close();}
});

test('only firm and system admins can block vehicles; blocked bookings fail even with a forged request',async()=>{
 const x=await fixture();try{
  await x.setup();const vehicleId=await x.vehicle();
  await assert.rejects(()=>x.api('1','vehicleBlock',{vehicleId,blocked:true}),/Firmenadmin/);
  await assert.rejects(()=>x.api('a','vehicleBlock',{companyId:'c2',vehicleId,blocked:true}),/Zugriff/);
  await x.api('a','vehicleBlock',{vehicleId,blocked:true,reason:'Werkstatt'});assert.equal((await x.state()).vehicles[0].blocked,true);
  await assert.rejects(()=>x.reserve(),/Werkstatt/);await assert.rejects(()=>x.api('1','vehicleCheck',{vehicleId,start:future+'T08:00',end:future+'T10:00'}),/Werkstatt/);assert.equal(x.items.size,0);
  const state=await x.state();await x.api('a','vehicleSetup',{calendarId:state.calendarId,revision:state.revision,vehicles:state.vehicles});assert.equal((await x.state()).vehicles[0].blockReason,'Werkstatt');
  await x.api('b','vehicleBlock',{vehicleId,blocked:false});assert.equal((await x.state()).vehicles[0].blocked,false);assert.equal((await x.reserve()).status,'CONFIRMED');
 }finally{x.close();}
});
test('blocking a vehicle during availability checking stops the pending Google write',async()=>{
 const x=await fixture();try{
  await x.setup();const vehicleId=await x.vehicle();x.mode.onList=()=>x.api('a','vehicleBlock',{vehicleId,blocked:true,reason:'Defekt'});
  const r=await x.api('1','vehicleReserve',{vehicleId,start:future+'T08:00',end:future+'T10:00',requestId:randomUUID()});assert.equal(r.status,'FAILED');assert.match(r.error,/Defekt/);assert.equal(x.items.size,0);
 }finally{x.close();}
});
test('a block arriving after Google insertion rolls back the new event but keeps established reservations',async()=>{
 const x=await fixture();try{
  await x.setup();const earlier=await x.reserve('1',{start:future+'T06:00',end:future+'T07:00'}),vehicleId=earlier.vehicleId;
  x.mode.afterPost=()=>x.api('a','vehicleBlock',{vehicleId,blocked:true,reason:'Nicht fahrbereit'});
  const r=await x.reserve();assert.equal(r.status,'FAILED');assert.equal(x.items.size,1);assert.equal(x.env.DB.sqlite.prepare('SELECT status FROM vehicle_bookings WHERE id=?').get(earlier.id).status,'CONFIRMED');
  assert.equal((await x.api('1','vehicleCancel',{id:earlier.id})).status,'CANCELLED');assert.equal(x.items.size,0);
 }finally{x.close();}
});
test('multi-day reservations cover the whole interval and allow an adjacent booking after return',async()=>{
 const x=await fixture();try{
  await x.setup();const r=await x.reserve('1',{start:'2030-01-15T16:30',end:'2030-01-18T08:00'});assert.equal(r.status,'CONFIRMED');
  assert.equal((await x.api('1','vehicleCheck',{vehicleId:r.vehicleId,start:'2030-01-16T08:00',end:'2030-01-16T10:00'})).available,false);
  assert.equal((await x.reserve('2',{start:'2030-01-18T08:00',end:'2030-01-18T09:00'})).status,'CONFIRMED');
 }finally{x.close();}
});

test('scheduled blocks reject overlapping bookings, allow exact boundaries and preserve their period during setup',async()=>{
 const x=await fixture();try{
  await x.setup();const vehicleId=await x.vehicle();await x.api('a','vehicleBlock',{vehicleId,blocked:true,mode:'period',start:future+'T08:00',end:future+'T10:00',reason:'Werkstatt'});
  for(const [start,end] of [['07:00','08:01'],['08:00','10:00'],['09:59','11:00']])await assert.rejects(()=>x.reserve('1',{start:future+'T'+start,end:future+'T'+end}),/Werkstatt/);
  assert.equal((await x.api('1','vehicleCheck',{vehicleId,start:future+'T06:00',end:future+'T08:00'})).available,true);
  assert.equal((await x.reserve('1',{start:future+'T06:00',end:future+'T08:00'})).status,'CONFIRMED');assert.equal((await x.reserve('2',{start:future+'T10:00',end:future+'T11:00'})).status,'CONFIRMED');
  const state=await x.state(),v=state.vehicles.find(v=>v.id===vehicleId);assert.equal(v.blockStart,Date.parse(future+'T08:00:00+01:00'));assert.equal(v.blockEnd,Date.parse(future+'T10:00:00+01:00'));
  await x.api('a','vehicleSetup',{calendarId:state.calendarId,revision:state.revision,vehicles:state.vehicles});assert.equal((await x.state()).vehicles.find(v=>v.id===vehicleId).blockEnd,v.blockEnd);
  await x.api('b','vehicleBlock',{vehicleId,blocked:false});assert.equal((await x.reserve()).status,'CONFIRMED');
 }finally{x.close();}
});
test('invalid, past and daylight-saving gap block periods fail without changing the existing block',async()=>{
 const x=await fixture();try{
  await x.setup();const vehicleId=await x.vehicle();await x.api('a','vehicleBlock',{vehicleId,blocked:true,reason:'Existing'});
  for(const p of [{mode:'bad'},{mode:'period',start:future+'T10:00',end:future+'T08:00'},{mode:'period',start:'2020-01-01T08:00',end:'2020-01-01T09:00'},{mode:'period',start:'2030-03-31T02:30',end:'2030-03-31T04:00'}])await assert.rejects(()=>x.api('a','vehicleBlock',{vehicleId,blocked:true,...p}));
  assert.equal((await x.state()).vehicles.find(v=>v.id===vehicleId).blockReason,'Existing');
  await assert.rejects(()=>x.api('1','vehicleBlock',{vehicleId,blocked:true,mode:'period',start:future+'T08:00',end:future+'T10:00'}),/Firmenadmin/);
 }finally{x.close();}
});
test('a scheduled block arriving during a Google write rolls back only an overlapping unconfirmed booking',async()=>{
 for(const overlap of [true,false]){
  const x=await fixture();try{
   await x.setup();const vehicleId=await x.vehicle();x.mode.afterPost=()=>x.api('a','vehicleBlock',{vehicleId,blocked:true,mode:'period',start:future+(overlap?'T09:00':'T10:00'),end:future+'T12:00'});
   const result=await x.reserve();assert.equal(result.status,overlap?'FAILED':'CONFIRMED');assert.equal(x.items.size,overlap?0:1);
  }finally{x.close();}
 }
});
