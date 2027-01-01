import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
import {webcrypto,randomUUID} from 'node:crypto';
import {testEnv,seed,record} from './helpers.mjs';
import {execute} from '../dist/worker.js';

// Execute the shipped HTML and event handlers against an isolated real backend.
// No network, user account, Google service or real recipient is involved.
async function ui(role='1',{storedInstalled=false,storage={},url='https://isolated.test/'}={}){
 const env=testEnv();env.CALENDAR_AUTH='oauth';
 for(const [id,status] of [['open','OPEN'],['accepted','ACCEPTED'],['done','DONE'],['returned','RETURNED'],['closed','CLOSED']])seed(env,'CommThreads',{id,companyId:'c1',kind:'TASK',createdBy:'a1',recipientId:'u1',titleEncoded:Buffer.from('Prüfauftrag '+status).toString('base64url'),bodyEncoded:Buffer.from('Durchführung dokumentieren').toString('base64url'),status,dueDate:'2026-12-15',createdAt:'2026-11-01T09:00:00Z',updatedAt:'2026-11-01T09:00:00Z'});
 const html=fs.readFileSync(new URL('../dist/public/index.html',import.meta.url),'utf8').replace('<script src="./config.js"></script>','<script>window.FT_API_URL="https://isolated.test/api";</script>');
 const errors=[],pending=new Set(),vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(html,{url,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
  for(const [key,value] of Object.entries(storage))w.localStorage.setItem(key,value);
  w.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
  w.confirm=()=>true;w.prompt=()=> 'Bitte Foto ergänzen';w.alert=()=>{};w.scrollTo=()=>{};
  w.crypto.randomUUID=randomUUID;Object.defineProperty(w.crypto,'subtle',{value:webcrypto.subtle});
  w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.Response=Response;w.AbortController=AbortController;
  w.fetch=async(url,opts={})=>{
   assert.ok(String(url).endsWith('/api'),'External network is disabled: '+url);
   const input=JSON.parse(opts.body),p=(async()=>{try{
    const out=input.type==='pushInfo'?{ok:true,data:{configured:false,publicKey:''}}:await execute(env,input,opts.headers?.['X-Request-Id']||'','https://isolated.test');
    return new Response(JSON.stringify(out));
   }catch(err){return new Response(JSON.stringify({ok:false,error:err.message}),{status:err.status||400});}})();
   pending.add(p);try{return await p;}finally{pending.delete(p);}
  };
  w.sessionStorage.setItem('ft_token',role.repeat(64));w.localStorage.setItem('ft_pwa_offer_seen_v1','yes');
  if(storedInstalled)w.localStorage.setItem('ft_pwa_installed_v1','yes');
 }});
 const w=dom.window;
 const settle=async()=>{for(let i=0;i<8;i++){await Promise.all([...pending]);await new Promise(r=>setTimeout(r,5));}};
 const view=async tab=>{w.eval(`ST.tab=${JSON.stringify(tab)};`);await w.eval('load({force:true})');await settle();};
 const click=async selector=>{const el=w.document.querySelector(selector);assert.ok(el,'Missing control '+selector);el.click();await settle();};
 await settle();
 return {env,w,errors,settle,view,click,close(){w.close();env.DB.sqlite.close();}};
}

test('shipped interface renders every available staff, admin and system-admin view without JavaScript errors',async()=>{
 for(const role of ['1','a','b']){
  const x=await ui(role);try{
   for(const tab of x.w.eval('nav()')){await x.view(tab);assert.ok(x.w.document.querySelector('#content')?.textContent.trim(),role+' '+tab+' is empty');}
   assert.deepEqual(x.errors,[]);
  }finally{x.close();}
 }
});
test('employee task tabs expose acceptance, required completion photo, returned tasks and the completed archive',async()=>{
 const x=await ui();try{
  await x.view('messages');assert.equal(x.w.document.querySelector('.top h1').textContent,'Aufgaben');
  assert.ok(!x.w.document.querySelector('[data-act="ui:taskNew"]'));
  await x.click('[data-act="commAccept"][data-id="open"]');assert.equal(record(x.env,'CommThreads','open').status,'ACCEPTED');
  await x.click('[data-key="uiTaskFilter"][data-id="ACCEPTED"]');
  assert.ok(x.w.document.querySelector('#ftCommCompleteForm input[name="photo"][required]'));
  await x.click('[data-key="uiTaskFilter"][data-id="RETURNED"]');assert.match(x.w.document.querySelector('#content').textContent,/Prüfauftrag RETURNED/);
  await x.click('[data-act="commAccept"][data-id="returned"]');assert.equal(record(x.env,'CommThreads','returned').status,'ACCEPTED');
  assert.match(x.w.document.querySelector('#content').textContent,/Abgeschlossene Aufgaben/);
  assert.ok(x.w.document.querySelector('details[data-task="closed"]'));
  assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});
test('admin task composer assigns independently to selected employees and return uses the explicit returned state',async()=>{
 const x=await ui('a');try{
  await x.view('messages');await x.click('[data-act="ui:taskNew"]');
  const f=x.w.document.querySelector('#uiTaskCreateForm');f.elements.title.value='Neue Prüfaufgabe';f.elements.body.value='Dokumentation prüfen';
  for(const id of ['u1','u2'])f.querySelector('[name="recipientIds"][value="'+id+'"]').checked=true;
  f.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();
  const threads=x.env.DB.sqlite.prepare("SELECT data FROM records WHERE table_name='CommThreads'").all().map(r=>JSON.parse(r.data)).filter(t=>Buffer.from(t.titleEncoded,'base64url').toString()==='Neue Prüfaufgabe');
  assert.equal(threads.length,2);assert.deepEqual(new Set(threads.map(t=>t.recipientId)),new Set(['u1','u2']));
  await x.click('[data-key="uiTaskFilter"][data-id="DONE"]');await x.click('[data-act="commReopen"][data-id="done"]');
  assert.equal(record(x.env,'CommThreads','done').status,'RETURNED');assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});
test('manual time form submits the selected activity and one confirmed automatic pause to the real backend',async()=>{
 const x=await ui();try{
  await x.view('time');const f=x.w.document.querySelector('#uiTimeForm');
  f.elements.start.value='2026-11-04T08:00';f.elements.end.value='2026-11-04T15:00';
  f.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();
  const rows=x.env.DB.sqlite.prepare("SELECT data FROM records WHERE table_name='Activities'").all().map(r=>JSON.parse(r.data));
  assert.equal(rows.length,1);assert.equal(rows[0].userId,'u1');assert.equal(rows[0].breakMinutes,30);assert.equal(rows[0].type,'OBJECT');assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});
// Safari exposes a named form control before the form's own `id` property.
// JSDOM does not reproduce named-property clobbering, so model it explicitly.
function shadowFormId(form){
 const control=form.elements.namedItem('id');assert.ok(control);
 Object.defineProperty(form,'id',{configurable:true,get:()=>control});
 assert.notEqual(typeof form.id,'string');
}
test('staff save creates and edits an employee when the hidden id field shadows form.id',async()=>{
 const x=await ui('a');try{
  await x.view('staff');let f=x.w.document.querySelector('#staffForm');shadowFormId(f);
  f.elements.namedItem('name').value='Neue Testperson';f.elements.namedItem('email').value='new-staff@example.test';
  await x.click('#staffForm [data-ft-staff-save="1"]');
  const find=()=>x.env.DB.sqlite.prepare("SELECT data FROM records WHERE table_name='Users' AND email='new-staff@example.test'").get();
  assert.ok(find(),'The employee must be saved even when invitation delivery is unavailable');
  const u=JSON.parse(find().data);assert.equal(u.name,'Neue Testperson');assert.equal(u.status,'INVITED');
  await x.click('[data-act="editStaff"][data-id="'+u.id+'"]');f=x.w.document.querySelector('#staffForm');shadowFormId(f);
  f.elements.namedItem('name').value='Bearbeitete Testperson';f.elements.namedItem('monthlyHours').value='30,5';
  await x.click('#staffForm [data-ft-staff-save="1"]');
  assert.equal(JSON.parse(find().data).name,'Bearbeitete Testperson');assert.equal(JSON.parse(find().data).monthlyHours,30.5);
  assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});
test('time form submits when its hidden id control shadows form.id',async()=>{
 const x=await ui();try{
  await x.view('time');const f=x.w.document.querySelector('#uiTimeForm');shadowFormId(f);
  f.elements.namedItem('start').value='2026-11-06T08:00';f.elements.namedItem('end').value='2026-11-06T09:00';
  f.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();
  assert.equal(x.env.DB.sqlite.prepare("SELECT count(*) n FROM records WHERE table_name='Activities'").get().n,1);
  assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});
test('employee invitation and status controls never label queued mail as sent',async()=>{
 const x=await ui('a');try{
  Object.assign(x.env,{MAIL_ENABLED:'true',MAIL_API_KEY:'synthetic-test-only',MAIL_FROM:'sender@example.test'});
  await x.view('staff');
  await x.click('[data-act="invite"][data-id="u1"]');
  let toast=x.w.document.querySelector('#toast');
  assert.match(toast.textContent,/vorgemerkt/);assert.doesNotMatch(toast.textContent,/verschickt|erfolgreich versendet/);assert.ok(toast.classList.contains('bad'));
  await x.click('[data-act="ui:inviteStatus"][data-id="u1"]');
  toast=x.w.document.querySelector('#toast');assert.match(toast.textContent,/noch nicht bestätigt/);
  assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});
test('native install entry remains available after a previous installation was removed',async()=>{
 const x=await ui('1',{storedInstalled:true});try{
  assert.ok(x.w.document.querySelector('#ft-install-open').classList.contains('is-visible'));
  await x.click('#ft-install-open');assert.equal(x.w.document.querySelector('#ft-install-mask').getAttribute('aria-hidden'),'false');
 }finally{x.close();}
});

test('availability selection keeps its fold open and survives reload in the same month',async()=>{
 const x=await ui();let storage,url;
 try{
  await x.view('availability');await x.click('[data-act="ui:availabilityMonth"][data-id="2026-12"]');
  const editor=x.w.document.querySelector('#uiAvailabilityEditor');assert.ok(editor);editor.open=true;
  assert.equal(editor.querySelector('summary').textContent,'Tage auswählen');
  assert.ok(!editor.contains(x.w.document.querySelector('#monthPick')),'Month selection stays outside the day editor');
  assert.ok(!editor.querySelector('.card'),'The day editor has no second card around it');
  await x.click('[data-act="availDay"][data-id="5"]');
  assert.equal(x.w.document.querySelector('#uiAvailabilityEditor').open,true);assert.equal(x.w.eval('ST.avail[5]'),'YES');
  await x.click('[data-act="availDay"][data-id="6"]');
  assert.equal(x.w.document.querySelector('#uiAvailabilityEditor').open,true);
  storage=Object.fromEntries(Object.entries(x.w.localStorage));url=x.w.location.href;
  assert.match(url,/tab=availability/);assert.match(url,/month=2026-12/);assert.deepEqual(x.errors,[]);
 }finally{x.close();}
 const reloaded=await ui('1',{storage,url});try{
  assert.equal(reloaded.w.eval('ST.tab'),'availability');assert.equal(reloaded.w.eval('ST.month'),'2026-12');
  await reloaded.view('availability');assert.equal(reloaded.w.eval('ST.avail[5]'),'YES');assert.equal(reloaded.w.eval('ST.avail[6]'),'YES');
  assert.equal(reloaded.w.document.querySelector('#uiAvailabilityEditor').open,true);
  await reloaded.click('[data-act="ui:availabilityMonth"][data-id="2027-01"]');assert.notEqual(reloaded.w.eval('ST.avail[5]'),'YES');
  await reloaded.click('[data-act="ui:availabilityMonth"][data-id="2026-12"]');assert.equal(reloaded.w.eval('ST.avail[5]'),'YES');
  assert.deepEqual(reloaded.errors,[]);
 }finally{reloaded.close();}
 const other=await ui('2',{storage,url});try{await other.view('availability');assert.notEqual(other.w.eval('ST.avail[5]'),'YES');}finally{other.close();}
});

test('employee handbook is shipped and reachable; personal settings keep their forms inside labelled folds',async()=>{
 const handbook=fs.readFileSync(new URL('../dist/public/anleitung-mitarbeiter.pdf',import.meta.url));
 assert.equal(handbook.subarray(0,5).toString(),'%PDF-');
 const x=await ui();try{
  await x.view('profile');const root=x.w.document.querySelector('#content');
  assert.equal(root.firstElementChild.querySelector('h2').textContent,'Mein Konto');
  assert.ok(root.querySelector('#passwordForm').closest('details.ui-fold'));
  assert.equal(root.querySelector('#passwordForm').closest('details.ui-fold').open,false);
  assert.ok(root.querySelector('#uiQualifications').closest('details.ui-fold'));
  assert.ok(!root.textContent.includes('Ladezeiten-Diagnose'));
  assert.ok(x.w.document.querySelector('.ft-mobile-sheet a[href="/anleitung-mitarbeiter.pdf"]'));
  assert.ok(x.w.document.querySelector('.side a[href="/anleitung-mitarbeiter.pdf"]'));
  assert.ok(x.w.document.querySelector('.top a[href="/anleitung-mitarbeiter.pdf"]'));
  assert.equal(x.w.eval("hint('Langer allgemeiner Hinweis')"),'');
  x.w.eval("ST.pushSettings={error:'Synthetischer Verbindungsfehler'};page();");
  assert.match(root.textContent,/Synthetischer Verbindungsfehler/);
  assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});

test('monthly PDF controls remain available while submitting an employee month still updates the backend',async()=>{
 const x=await ui();try{
  await x.view('reports');const root=x.w.document.querySelector('#content'),exports=root.querySelector('.work-report-exports');
  assert.ok(exports);assert.equal(exports.querySelector('summary').textContent,'PDF & Archiv');
  assert.deepEqual([...exports.querySelectorAll('button')].map(b=>b.dataset.act).sort(),['pdfArchive','pdfLocal','pdfSave']);
  assert.ok(!exports.contains(root.querySelector('[data-act="submitMonth"]')));
  await x.click('[data-act="submitMonth"]');
  const month=x.env.DB.sqlite.prepare("SELECT data FROM records WHERE table_name='Months' AND user_id='u1'").get();
  assert.equal(JSON.parse(month.data).status,'SUBMITTED');
  assert.match(x.w.document.querySelector('#content').textContent,/Eingereicht/);
  assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});

test('mobile navigation puts availability in the bar and standby in More for staff and admin',async()=>{
 for(const role of ['1','a']){
  const x=await ui(role);try{
   assert.ok(x.w.document.querySelector('.ft-mobile-bar [data-tab="availability"]'));
   assert.ok(!x.w.document.querySelector('.ft-mobile-bar [data-tab="standby"]'));
   assert.ok(x.w.document.querySelector('.ft-mobile-sheet [data-tab="standby"]'));
   assert.ok(!x.w.document.querySelector('.ft-mobile-sheet [data-tab="availability"]'));
   await x.click('.ft-mobile-bar [data-tab="availability"]');assert.equal(x.w.eval('ST.tab'),'availability');
  }finally{x.close();}
 }
});

test('system-admin push status finishes without selecting a company and exposes lookup errors',async()=>{
 const x=await ui('b');try{
  await x.view('profile');await x.click('[data-act="pushRefresh"]');
  assert.ok(x.w.eval('ST.pushSettings'));assert.doesNotMatch(x.w.document.querySelector('#content').textContent,/Push-Status wird ermittelt/);
  x.w.eval("ST.pushSettings={error:'Synthetischer Verbindungsfehler'};page();");
  assert.match(x.w.document.querySelector('#content').textContent,/Push-Prüfung fehlgeschlagen: Synthetischer Verbindungsfehler/);
  assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});

test('admin saves a custom qualification and fire-pass date, keeps tasks independent; employee sees own qualifications',async()=>{
 const x=await ui('a');try{
  await x.view('staff');let form=x.w.document.querySelector('#uiQualificationTypeForm');assert.ok(form);form.elements.name.value='Liftwart';form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();
  const course=JSON.parse(x.env.DB.sqlite.prepare("SELECT data FROM records WHERE table_name='QualificationTypes'").get().data);
  form=x.w.document.querySelector('#uiQualificationsForm');assert.equal(form.dataset.user,'u1');form.elements.lastTraining.value='2023-06-21';form.querySelector('[name="qualificationIds"][value="'+course.id+'"]').checked=true;form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();
  const pass=JSON.parse(x.env.DB.sqlite.prepare("SELECT data FROM records WHERE table_name='FirePassRecords'").get().data);assert.equal(pass.lastTraining,'2023-06-21');assert.match(x.w.document.querySelector('#uiQualifications').textContent,/Weiterbildung einplanen/);
  await x.view('messages');await x.click('[data-act="ui:taskNew"]');assert.equal(x.w.document.querySelector('[name="requiredQualificationId"]'),null);assert.equal(x.w.document.querySelector('[data-qual-info]'),null);
  for(const id of ['u1','u2'])assert.equal(x.w.document.querySelector('[name="recipientIds"][value="'+id+'"]').closest('label').hidden,false);
  x.w.eval("ST.token='1'.repeat(64);ST.h=null;ST.tab='profile';");await x.view('profile');assert.match(x.w.document.querySelector('#uiQualifications').textContent,/Liftwart/);assert.ok(!x.w.document.querySelector('#uiQualificationsForm'));assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});

test('vehicle navigation, simple booking fields, calendar filter and a reservation reach the backend',async()=>{
 const x=await ui(),saved=globalThis.fetch;try{
  const {sealCalendar}=await import('../dist/calendar-oauth.mjs');Object.assign(x.env,{CALENDAR_ENABLED:'true',FT_PEPPER:'synthetic-ui-vehicle-pepper-over-32-characters',GOOGLE_DRIVE_CLIENT_ID:'ui-vehicle-client',GOOGLE_DRIVE_CLIENT_SECRET:'synthetic'});
  x.env.DB.sqlite.prepare('INSERT INTO integrations VALUES(?,?,?,?)').run('calendar:c1',await sealCalendar(x.env,'calendar:c1',{refreshToken:'synthetic-ui'}),JSON.stringify({clientId:'ui-vehicle-client'}),new Date().toISOString());
  x.env.DB.sqlite.prepare('INSERT INTO vehicle_settings VALUES(?,?,?,1,?,?)').run('c1','cars@example.test',JSON.stringify([{id:'skoda',name:'Skoda',aliases:[]}]),'a1',new Date().toISOString());
  const events=new Map();globalThis.fetch=async(url,o={})=>{
   const u=new URL(url);if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'synthetic',expires_in:3600});
   if(u.pathname.includes('/calendarList/'))return Response.json({id:'cars@example.test',accessRole:'owner'});
   if(o.method==='POST'){const e=JSON.parse(o.body);e.etag='"v1"';events.set(e.id,e);return Response.json(e);}
   const id=u.pathname.match(/\/events\/(.+)$/)?.[1];return id?(events.has(id)?Response.json(events.get(id)):Response.json({},{status:404})):Response.json({items:[...events.values()]});
  };
  assert.ok(x.w.document.querySelector('.ft-mobile-sheet [data-tab="vehicles"]'),JSON.stringify(x.w.eval('({nav:nav(),modules:ST.h.modules,buttons:[...document.querySelectorAll(".ft-mobile-sheet [data-tab]")].map(b=>b.dataset.tab)})')));await x.view('vehicles');
  let form=x.w.document.querySelector('#vehicleReserveForm');assert.ok(form);assert.equal(form.elements.bookerName.readOnly,true);assert.ok(form.elements.day&&form.elements.from&&form.elements.to&&form.elements.endDay.required);assert.equal(form.querySelectorAll('fieldset').length,2);assert.ok(![...form.querySelectorAll('details')].some(d=>d.querySelector('summary')?.textContent==='Mehrere Tage'));assert.ok(!form.elements.purpose);
  form.elements.day.value='2030-01-15';form.elements.endDay.value='2030-01-17';form.elements.from.value='08:00';form.elements.to.value='10:00';await x.click('[data-act="vehicleCheck"]');assert.match(x.w.document.getElementById('vehicleCheckResult').textContent,/frei/);
  form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();
  assert.equal(events.size,1);assert.equal(x.env.DB.sqlite.prepare('SELECT status FROM vehicle_bookings').get().status,'CONFIRMED');assert.equal(x.w.eval('ST.month'),'2030-01');
  assert.match(x.w.document.querySelector('.vehicle-agenda').textContent,/Skoda · Test u1/);assert.deepEqual(x.errors,[]);
 }finally{globalThis.fetch=saved;x.close();}
});

test('admin edits the login email in staff basic fields; own account change confirms the current password',async()=>{
 const x=await ui('a');try{
  await x.view('staff');await x.click('[data-act="editStaff"][data-id="u1"]');
  const form=x.w.document.querySelector('#staffForm');assert.ok(form.querySelector('.ui-basic-fields input[name="email"]'));form.elements.namedItem('email').value='changed-ui@example.test';
  await x.click('#staffForm [data-ft-staff-save="1"]');assert.equal(record(x.env,'Users','u1').email,'changed-ui@example.test');
  await x.view('profile');const own=x.w.document.querySelector('#accountEmailForm');assert.ok(own);own.closest('details').open=true;own.elements.email.value='admin-new@example.test';own.elements.currentPassword.value='long-test-password';
  own.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();assert.equal(record(x.env,'Users','a1').email,'admin-new@example.test');assert.equal(x.w.eval('me().email'),'admin-new@example.test');assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});
test('main standby calendar and employee calendar IDs are visible at their own locations and save via the firm connection',async()=>{
 const x=await ui('a'),saved=globalThis.fetch;try{
  const {sealCalendar}=await import('../dist/calendar-oauth.mjs');Object.assign(x.env,{CALENDAR_ENABLED:'true',FT_PEPPER:'synthetic-calendar-management-pepper-over-32-characters',GOOGLE_DRIVE_CLIENT_ID:'ui-calendar-management-client',GOOGLE_DRIVE_CLIENT_SECRET:'synthetic'});
  x.env.DB.sqlite.prepare('INSERT INTO integrations VALUES(?,?,?,?)').run('calendar:c1',await sealCalendar(x.env,'calendar:c1',{refreshToken:'synthetic-management'}),JSON.stringify({clientId:'ui-calendar-management-client',email:'firm@example.test'}),new Date().toISOString());
  globalThis.fetch=async(url)=>{const u=new URL(url),json=x=>new Response(JSON.stringify(x));if(u.hostname==='oauth2.googleapis.com')return json({access_token:'synthetic-management',expires_in:3600});if(u.pathname.endsWith('/calendarList'))return json({items:[{id:'choice@example.test',summary:'Auswahlkalender',accessRole:'owner'}]});if(u.pathname.includes('/calendarList/'))return json({id:decodeURIComponent(u.pathname.split('/').at(-1)),summary:'Geprüfter Kalender',accessRole:'owner'});throw Error('Unexpected request '+url);};
  await x.view('settings');let form=x.w.document.querySelector('#uiCalendarFormCompany');assert.ok(form);assert.equal(form.elements.userId.type,'hidden');assert.match(form.closest('section').textContent,/Bereitschaft – Hauptkalender/);form.elements.calendarId.value='standby-main@example.test';
  form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();assert.equal(record(x.env,'Companies','c1').calendarId,'standby-main@example.test');
  await x.view('staff');await x.click('[data-act="calendarStaffPick"][data-id="u1"]');form=x.w.document.querySelector('#uiCalendarFormStaff');assert.ok(form);assert.equal(form.parentElement.closest('#staffForm'),null);assert.equal(form.elements.userId.value,'u1');form.elements.calendarChoice.value='choice@example.test';form.elements.calendarChoice.dispatchEvent(new x.w.Event('change',{bubbles:true}));assert.equal(form.elements.calendarId.value,'choice@example.test');
  form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();const pref=x.env.DB.sqlite.prepare("SELECT data FROM records WHERE table_name='EmployeePreferences' AND user_id='u1'").get();assert.equal(JSON.parse(pref.data).calendarId,'choice@example.test');assert.equal(JSON.parse(pref.data).calendarConnectionKey,'calendar:c1');assert.equal(record(x.env,'Companies','c1').calendarId,'standby-main@example.test');
  form=x.w.document.querySelector('#uiCalendarFormStaff');assert.equal(form.elements.calendarId.value,'choice@example.test');assert.deepEqual(x.errors,[]);
 }finally{globalThis.fetch=saved;x.close();}
});
test('vehicle UI omits blocked vehicles and staff configuration hints; admins can release a vehicle',async()=>{
 const data={configured:true,connected:true,enabled:true,calendarError:'',vehicles:[{id:'a',name:'Skoda',aliases:[],blocked:true,blockReason:'Werkstatt'},{id:'b',name:'Cupra',aliases:[]}],events:[{id:'unknown',title:'Bestehender Termin',vehicleIds:[],start:'2030-01-15T10:00:00Z',end:'2030-01-15T11:00:00Z',booking:null}],pending:[],users:[{id:'u1',name:'Test u1'}],now:'2030-01-01T10:00:00Z',revision:1,canEdit:false};
 const x=await ui();try{
  const body=x.w.eval('ftVehicleBody('+JSON.stringify(data)+')'),holder=x.w.document.createElement('div');holder.innerHTML=body;
  assert.equal(holder.querySelector('[name="vehicleId"] option[value="a"]'),null);assert.ok(holder.querySelector('[name="vehicleId"] option[value="b"]'));assert.match(holder.querySelector('.vehicle-cards').textContent,/Gesperrt.*Werkstatt/);assert.equal(holder.querySelector('[data-act="vehicleBlock"]'),null);assert.doesNotMatch(body,/Termine ohne Fahrzeugzuordnung sperren/);assert.equal(holder.querySelector('#vehicleSetupForm'),null);
  holder.innerHTML=x.w.eval('ftVehicleBody('+JSON.stringify({...data,canEdit:true})+')');assert.equal(holder.querySelector('[data-act="vehicleBlock"][data-id="a"]').textContent,'Freigeben');assert.equal(holder.querySelector('[data-act="vehicleBlock"][data-id="a"]').dataset.blocked,'false');assert.ok(holder.querySelector('#vehicleSetupForm'));assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});

test('expert qualification date fields reveal on selection, save independent dates and appear in the employee account',async()=>{
 const x=await ui('a');try{
  await x.view('staff');const selector=x.w.document.querySelector('[name="uiQualUser"]');selector.value='u1';selector.dispatchEvent(new x.w.Event('change',{bubbles:true}));await x.settle();
  const form=x.w.document.querySelector('#uiQualificationsForm');for(const [id,date] of [['default_extinguisher','2022-01-15'],['default_extinguisher_1056','2023-02-28'],['default_rwa','2024-06-01']]){
   const check=form.querySelector('[name="qualificationIds"][value="'+id+'"]');assert.ok(form.querySelector('[data-qual-date="'+id+'"]').hidden);check.checked=true;check.dispatchEvent(new x.w.Event('change',{bubbles:true}));assert.equal(form.querySelector('[data-qual-date="'+id+'"]').hidden,false);
   const input=form.querySelector('[data-qualification-date="'+id+'"]');input.value=date;input.dispatchEvent(new x.w.Event('change',{bubbles:true}));assert.match(input.closest('[data-qual-date]').textContent,/Gültig bis/);assert.match(input.closest('[data-qual-date]').textContent,id==='default_extinguisher'?/15.01.2025/:id==='default_extinguisher_1056'?/28.02.2026/:/01.06.2029/);
  }
  form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();
  const records=x.env.DB.sqlite.prepare("SELECT data FROM records WHERE table_name='EmployeeQualifications' AND user_id='u1'").all().map(r=>JSON.parse(r.data));assert.equal(records.find(r=>r.qualificationId==='default_rwa').lastTraining,'2024-06-01');
  x.w.eval("ST.token='1'.repeat(64)");await x.view('profile');const content=x.w.document.querySelector('#uiQualifications');assert.match(content.textContent,/Fachkundiger Feuerlöscher ÖNORM F 1053/);assert.match(content.textContent,/15.01.2025/);assert.match(content.textContent,/01.06.2029/);assert.equal(content.querySelector('form'),null);assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});

test('vehicle block dialog saves a timed period; cards switch on and off without clearing booking inputs',async()=>{
 const x=await ui('a');try{
  x.w.eval("ST.tab='vehicles';ST.month='2030-01'");let now=Date.parse('2030-01-15T07:00:00+01:00');x.w.Date.now=()=>now;
  const begin=now+3600000,end=begin+3600000,data={configured:true,connected:true,enabled:true,calendarError:'',vehicles:[{id:'car',name:'Skoda',aliases:[],blocked:false}],events:[],pending:[],users:[{id:'a1',name:'Test a1'}],now:new Date(now).toISOString(),revision:1,canEdit:true};
  const content=x.w.document.getElementById('content');content.innerHTML=x.w.eval('ftVehicleBody('+JSON.stringify(data)+')');await x.click('[data-act="vehicleBlock"]');let form=x.w.document.querySelector('#vehicleBlockForm');assert.ok(form);assert.equal(form.elements.mode.value,'immediate');assert.equal(form.elements.startDay.disabled,true);
  form.elements.mode.value='period';form.elements.mode.dispatchEvent(new x.w.Event('change',{bubbles:true}));assert.equal(form.elements.startDay.disabled,false);form.elements.startDay.value='2030-01-15';form.elements.startTime.value='08:00';form.elements.endDay.value='2030-01-15';form.elements.endTime.value='09:00';
  x.w.api=async()=>{throw Error('Das Ende muss nach dem Beginn liegen.');};form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();assert.match(form.querySelector('[data-vehicle-block-error]').textContent,/Ende muss/);assert.ok(x.w.document.querySelector('#vehicleBlockDialog'));
  let saved;x.w.api=async(action,p)=>{assert.equal(action,'vehicleBlock');saved=p;return {};};x.w.ftVehicleRefresh=()=>{};form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();assert.equal(saved.mode,'period');assert.equal(saved.start,'2030-01-15T08:00');assert.equal(saved.end,'2030-01-15T09:00');assert.equal(x.w.document.querySelector('#vehicleBlockDialog'),null);
  data.vehicles[0]={...data.vehicles[0],blocked:true,blockStart:begin,blockEnd:end};let onBoundary;x.w.setTimeout=callback=>{onBoundary=callback;return 0;};content.innerHTML=x.w.eval('ftVehicleBody('+JSON.stringify(data)+')');assert.match(content.querySelector('.vehicle-cards').textContent,/Sperre geplant/);const booking=content.querySelector('#vehicleReserveForm');booking.elements.day.value='2030-01-17';
  now=begin;onBoundary();assert.match(content.querySelector('.vehicle-cards').textContent,/Gesperrt/);assert.equal(booking.elements.day.value,'2030-01-17');now=end;onBoundary();assert.match(content.querySelector('.vehicle-cards').textContent,/Jetzt frei/);assert.equal(booking.elements.day.value,'2030-01-17');assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});

test('personal calendar status explains a missing selection and exposes actual task delivery errors on demand',async()=>{
 const x=await ui();try{
  Object.assign(x.env,{GOOGLE_DRIVE_CLIENT_ID:'status-client',GOOGLE_DRIVE_CLIENT_SECRET:'synthetic'});await x.view('profile');
  const panel=x.w.document.getElementById('mgCalendarDeliveryPersonal');assert.ok(panel);assert.match(panel.textContent,/Kalenderauswahl|Kalender auswählen/);assert.ok(x.w.document.querySelector('[data-act="calendarDeliveryStatus"]'));
  x.w.api=async(action,p)=>{assert.equal(action,'calendarAccountStatus');assert.equal(p.userId,'u1');return {taskDelivery:{calendarId:'personal@example.test',tasks:1,sent:0,queued:0,failed:1,lastError:'Kalenderzustellung HTTP 403'}};};
  await x.click('[data-act="calendarDeliveryStatus"]');assert.match(panel.textContent,/HTTP 403/);assert.doesNotMatch(panel.textContent,/von Google bestätigt/);assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});

test('company calendar panels hide the connected email while the personal account retains its own Google identity',async()=>{
 const x=await ui('a');try{
  const connected={configured:true,connected:true,email:'michael-private@example.test',taskDelivery:null};
  x.w.eval('FT_CLARITY_CACHE.set(uiCacheKey("calendarAccountStatus",{companyId:"c1",kind:"company",userId:""}),{at:Date.now(),value:'+JSON.stringify(connected)+'})');
  await x.view('settings');let panel=x.w.document.getElementById('mgCalendarAccountCompany');assert.ok(panel);assert.match(panel.textContent,/Mit Admin-Konto verbunden/);assert.doesNotMatch(panel.textContent,/michael-private@example.test/);assert.doesNotMatch(panel.textContent,/Google-Konto/);
  x.w.eval('FT_CLARITY_CACHE.set(uiCacheKey("calendarAccountStatus",{companyId:"c1",kind:"company",userId:"u1"}),{at:Date.now(),value:'+JSON.stringify(connected)+'})');
  await x.view('staff');await x.click('[data-act="calendarStaffPick"][data-id="u1"]');panel=x.w.document.getElementById('mgCalendarAccountStaff');assert.match(panel.textContent,/Mit Admin-Konto verbunden/);assert.doesNotMatch(panel.textContent,/michael-private@example.test/);
  x.w.eval('FT_CLARITY_CACHE.set(uiCacheKey("calendarAccountStatus",{companyId:"c1",kind:"personal",userId:"a1"}),{at:Date.now(),value:'+JSON.stringify(connected)+'})');
  await x.view('profile');panel=x.w.document.getElementById('mgCalendarAccountPersonal');assert.match(panel.textContent,/michael-private@example.test/);assert.match(panel.textContent,/Google-Konto/);assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});

test('task creators can revoke and see the cancelled archive while employees lose all editing controls',async()=>{
 const x=await ui('a');try{
  await x.view('messages');assert.ok(x.w.document.querySelector('[data-act="ui:taskRevoke"][data-id="open"]'));await x.click('[data-act="ui:taskRevoke"][data-id="open"]');assert.equal(record(x.env,'CommThreads','open').status,'CANCELLED');
  assert.equal(x.w.eval('ST.uiTaskFilter'),'CANCELLED');assert.ok(x.w.document.querySelector('[data-task="open"][data-state="CANCELLED"]'));assert.equal(x.w.document.querySelector('[data-task="open"] #uiTaskEditForm'),null);
  x.w.eval("ST.token='1'.repeat(64);ST.h=null;ST.uiTaskFilter='CANCELLED'");await x.view('messages');const task=x.w.document.querySelector('[data-task="open"]');assert.ok(task);assert.match(task.textContent,/widerrufen/);assert.equal(task.querySelector('form'),null);assert.equal(task.querySelector('[data-act="commAccept"]'),null);assert.equal(task.querySelector('[data-act="ui:taskRevoke"]'),null);assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});

test('admin can block, unblock and delete access from the employee row without losing historical records',async()=>{
 const x=await ui('a');try{
  await x.view('staff');assert.ok(x.w.document.querySelector('[data-act="userAccess"][data-id="u1"][data-operation="block"]'));
  assert.ok(!x.w.document.querySelector('[data-act="userAccess"][data-id="a1"]'));
  await x.click('[data-act="userAccess"][data-id="u1"][data-operation="block"]');assert.equal(record(x.env,'Users','u1').status,'DISABLED');
  await x.click('[data-act="userAccess"][data-id="u1"][data-operation="unblock"]');assert.equal(record(x.env,'Users','u1').status,'ACTIVE');
  await x.click('[data-act="userAccess"][data-id="u1"][data-operation="delete"]');assert.equal(record(x.env,'Users','u1').status,'DELETED');
  assert.ok(!x.w.document.querySelector('[data-act="editStaff"][data-id="u1"]'));assert.match(x.w.document.querySelector('#content').textContent,/Zugang gelöscht/);assert.deepEqual(x.errors,[]);
 }finally{x.close();}
});
