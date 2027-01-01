import {createHash} from 'node:crypto';
import {calendarOAuthFetch,writableCalendar} from './calendar-oauth.mjs';
import {ViennaDate,formatDate} from './time.mjs';
import schemaSql from './vehicle-schema.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex'),fail=(s,status=400)=>Object.assign(Error(s),{status});
const sql=(env,q,...p)=>env.DB.prepare(q).bind(...p),schemas=new WeakMap();
export const BSB_VEHICLE_CALENDAR='c_43d273202b139dc401116a3f514cd5f78722107603633a6e0341e122a125d891@group.calendar.google.com';
const BSB_VEHICLES=[['Skoda',['Skod','Škoda']],['Cupra',[]],['Bus',[]],['Crafter',[]],['Reno 4',['Reno4','Renault 4','Renault4']],['Reno 5',['Reno5','Renault 5','Renault5']]];
export const VEHICLE_ACTIONS=new Set(['vehicleState','vehicleCheck','vehicleSetup','vehicleReserve','vehicleCancel','vehicleResolve','vehicleBlock']);
const ACTIVE=['PENDING','CONFIRMED','CANCEL_PENDING'];
async function ensure(env){
 if(env.WRITE_ENABLED!=='true'){const tables=(await sql(env,"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('vehicle_settings','vehicle_bookings')").all()).results;if(tables.length!==2)throw fail('Fahrzeugmodul ist in diesem schreibgeschützten System noch nicht eingerichtet.',503);return;}
 if(!schemas.has(env.DB))schemas.set(env.DB,env.DB.exec(schemaSql.replace(/--[^\n]*/g,'').replace(/\n/g,' ')).catch(e=>{schemas.delete(env.DB);throw e;}));await schemas.get(env.DB);
}
const norm=s=>String(s||'').normalize('NFKC').toLocaleLowerCase('de-AT').trim();
const publicBooking=r=>({id:r.id,vehicleId:r.vehicle_id,vehicleName:r.vehicle_name,start:new Date(r.start_ms).toISOString(),end:new Date(r.end_ms).toISOString(),purpose:r.purpose,status:r.status,error:r.error,userId:r.user_id});
function context(snapshot,p){
 const actor=snapshot.user,cid=String(p.companyId||actor?.companyId||'');
 if(!actor||actor.status!=='ACTIVE')throw fail('Bitte anmelden.',401);
 if(!cid||actor.role!=='SYSADMIN'&&actor.companyId!==cid)throw fail('Kein Zugriff auf diese Firma.',403);
 const row=snapshot.records.find(r=>r.table_name==='Companies'&&r.record_id===cid),company=row&&JSON.parse(row.data);
 if(!company||![true,'true','TRUE'].includes(company.active))throw fail('Firma ist nicht aktiv.',403);
 const people=snapshot.records.filter(r=>r.table_name==='Users').map(r=>JSON.parse(r.data)).filter(u=>u.companyId===cid&&u.status==='ACTIVE');
 return {actor,cid,company,people,key:'calendar:'+cid,canEdit:['ADMIN','SYSADMIN'].includes(actor.role)};
}
async function settings(env,cid){const row=await sql(env,'SELECT * FROM vehicle_settings WHERE company_id=?',cid).first();return row?{...row,vehicles:JSON.parse(row.vehicles_json)}:null;}
export function vehicleBlockOverlaps(v,start,end){return v?.blocked===true&&(!v.blockEnd||v.blockStart<end&&v.blockEnd>start);}
async function assertBookable(env,cid,id,start,end){const cfg=await settings(env,cid),v=cfg?.vehicles.find(v=>v.id===id);if(!v||vehicleBlockOverlaps(v,start,end))throw Object.assign(fail(v?.blockReason?'Fahrzeug gesperrt: '+v.blockReason:'Dieses Fahrzeug ist für diesen Zeitraum gesperrt.',409),{vehicleBlocked:true});return v;}

function instant(value){
 const s=String(value||'');if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/.test(s))throw fail('Beginn und Ende mit Datum und Uhrzeit eingeben.');
 const [y,m,d]=s.slice(0,10).split('-').map(Number);if(new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10)!==s.slice(0,10))throw fail('Ungültiges Datum.');
 const ms=+new ViennaDate(s);if(!Number.isFinite(ms))throw fail('Ungültiger Zeitraum.');
 if(!/(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&formatDate(new Date(ms),'Europe/Vienna',"yyyy-MM-dd'T'HH:mm")!==s.slice(0,16))throw fail('Diese Ortszeit ist ungültig. Bitte Datum und Uhrzeit prüfen.');return ms;
}
function range(p){const start=instant(p.start),end=instant(p.end);if(end<=start||end-start>93*86400000)throw fail('Das Ende muss nach dem Beginn liegen; maximal 93 Tage pro Reservierung.');return {start,end};}
function monthRange(month){if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(String(month)))throw fail('Gültigen Monat auswählen.');const [y,m]=month.split('-').map(Number);return {start:+new ViennaDate(y,m-1,1),end:+new ViennaDate(y,m,1)};}
async function json(response,label){if(!response.ok)throw fail(label+' (HTTP '+response.status+').',response.status===403?403:503);return response.json();}
async function events(env,key,calendarId,start,end){
 let page='',result=[];for(let i=0;i<20;i++){
  const q=new URLSearchParams({timeMin:new Date(start).toISOString(),timeMax:new Date(end).toISOString(),timeZone:'Europe/Vienna',singleEvents:'true',showDeleted:'false',orderBy:'startTime',maxResults:'2500'});if(page)q.set('pageToken',page);
  const data=await json(await calendarOAuthFetch(env,key,'calendars/'+encodeURIComponent(calendarId)+'/events?'+q),'Fahrzeugkalender konnte nicht geladen werden');
  if(!Array.isArray(data.items))throw fail('Der Kalender hat keine vollständige Terminliste geliefert.',503);
  result.push(...data.items.filter(e=>e.status!=='cancelled'));page=data.nextPageToken;if(!page)return result;
 }throw fail('Zu viele Termine. Zeitraum verkleinern; eine vollständige Belegungsprüfung ist gerade nicht möglich.',503);
}
function eventRange(e){const start=e.start?.dateTime?Date.parse(e.start.dateTime):e.start?.date?+new ViennaDate(e.start.date+'T00:00'):NaN,end=e.end?.dateTime?Date.parse(e.end.dateTime):e.end?.date?+new ViennaDate(e.end.date+'T00:00'):NaN;return {start,end,unknown:e.endTimeUnspecified||!Number.isFinite(start)||!Number.isFinite(end)||end<=start};}
function aliasIn(title,alias){const escape=norm(alias).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return new RegExp('(^|[^\\p{L}\\p{N}])'+escape+'($|[^\\p{L}\\p{N}])','u').test(norm(title));}
export function vehicleIdsForEvent(e,vehicles,cid){
 const props=e.extendedProperties?.private||{};
 if(props.ftVehicleCompany===cid&&vehicles.some(v=>v.id===props.ftVehicleId))return [props.ftVehicleId];
 return vehicles.filter(v=>[v.name,...v.aliases].some(alias=>aliasIn(e.summary,alias))).map(v=>v.id);
}
function conflicts(items,cfg,cid,vehicleId,start,end,exclude=''){
 return items.filter(e=>e.id!==exclude).filter(e=>{const r=eventRange(e);if(!r.unknown&&!(r.start<end&&r.end>start))return false;const ids=vehicleIdsForEvent(e,cfg.vehicles,cid);return !ids.length||ids.includes(vehicleId);});
}
async function getEvent(env,c,row){const r=await calendarOAuthFetch(env,c.key,'calendars/'+encodeURIComponent(row.calendar_id)+'/events/'+encodeURIComponent(row.event_id));if([404,410].includes(r.status))return null;return json(r,'Reservierungsstatus konnte nicht geprüft werden');}
function ownEvent(e,c,row){return e?.extendedProperties?.private?.ftVehicleCompany===c.cid&&e.extendedProperties.private.ftVehicleBooking===row.id&&e.extendedProperties.private.ftVehicleId===row.vehicle_id;}
async function update(env,row,status,error='',lease=0){
 const owned=row._ownedLease!==undefined,guard=status==='CONFIRMED'?" AND EXISTS(SELECT 1 FROM vehicle_settings s,json_each(s.vehicles_json) v WHERE s.company_id=vehicle_bookings.company_id AND json_extract(v.value,'$.id')=vehicle_bookings.vehicle_id AND (coalesce(json_extract(v.value,'$.blocked'),0)=0 OR (coalesce(json_extract(v.value,'$.blockEnd'),0)>0 AND (json_extract(v.value,'$.blockStart')>=vehicle_bookings.end_ms OR json_extract(v.value,'$.blockEnd')<=vehicle_bookings.start_ms))))":'',changed=await sql(env,'UPDATE vehicle_bookings SET status=?,error=?,lease_until=?,updated_at=? WHERE id=? AND company_id=?'+(owned?' AND lease_until=?':'')+guard+' RETURNING *',status,String(error).slice(0,300),lease,new Date().toISOString(),row.id,row.company_id,...(owned?[row._ownedLease]:[])).first();
 return publicBooking(changed||await sql(env,'SELECT * FROM vehicle_bookings WHERE id=? AND company_id=?',row.id,row.company_id).first());
}
async function removeOwnEvent(env,c,row,e){
 if(!e||e.status==='cancelled')return;
 if(!ownEvent(e,c,row)||!e.etag)throw fail('Der Kalendereintrag wurde verändert. Bitte im Google-Kalender prüfen; es wurde nichts gelöscht.',409);
 const r=await calendarOAuthFetch(env,c.key,'calendars/'+encodeURIComponent(row.calendar_id)+'/events/'+encodeURIComponent(row.event_id)+'?sendUpdates=none',{method:'DELETE',headers:{'If-Match':e.etag}});
 if(!r.ok&&![404,410].includes(r.status))throw fail('Stornierung noch nicht bestätigt (HTTP '+r.status+'). Bitte Status erneut prüfen.',503);
}
async function resolve(env,c,row){
 if(!['PENDING','CANCEL_PENDING'].includes(row.status))return publicBooking(row);
 const now=Date.now(),lease=now+120000,claimed=await sql(env,"UPDATE vehicle_bookings SET lease_until=? WHERE id=? AND company_id=? AND lease_until<? AND status IN ('PENDING','CANCEL_PENDING') RETURNING id",lease,row.id,c.cid,now).first();
 if(!claimed)return publicBooking({...row,error:'Die Reservierung wird gerade geprüft. Bitte gleich erneut aktualisieren.'});
 row._ownedLease=lease;
 const renew=async(checkBlock=true)=>{if(checkBlock&&row.status==='PENDING')await assertBookable(env,c.cid,row.vehicle_id,row.start_ms,row.end_ms);const next=Date.now()+120000;const saved=await sql(env,'UPDATE vehicle_bookings SET lease_until=? WHERE id=? AND company_id=? AND lease_until=? AND lease_until>? AND status=? RETURNING id',next,row.id,c.cid,row._ownedLease,Date.now(),row.status).first();if(!saved)throw Object.assign(fail('Die Reservierung wurde inzwischen weiterbearbeitet.',409),{leaseLost:true});row._ownedLease=next;};
 let attempted=Boolean(row.google_attempted);
 try{
  const cfg=await settings(env,c.cid);if(!cfg||cfg.calendar_id!==row.calendar_id||!cfg.vehicles.some(v=>v.id===row.vehicle_id))throw fail('Die Fahrzeugzuordnung wurde geändert. Firmenadmin verständigen.',409);
  if(row.status==='PENDING')await assertBookable(env,c.cid,row.vehicle_id,row.start_ms,row.end_ms);
  await writableCalendar(env,c.key,row.calendar_id);
  let e=await getEvent(env,c,row);
  if(row.status==='CANCEL_PENDING'){await renew();await removeOwnEvent(env,c,row,e);return await update(env,row,'CANCELLED');}
  if(e?.status==='cancelled')return await update(env,row,'CANCELLED');
  if(e&&!ownEvent(e,c,row))throw fail('Kalendereintrag stimmt nicht mit dieser Reservierung überein.',409);
  const items=await events(env,c.key,row.calendar_id,row.start_ms,row.end_ms);
  if(conflicts(items,cfg,c.cid,row.vehicle_id,row.start_ms,row.end_ms,row.event_id).length){
   if(e){await renew();attempted=true;await removeOwnEvent(env,c,row,e);}return await update(env,row,'CONFLICT','Das Fahrzeug ist in diesem Zeitraum bereits reserviert oder ein Kalendereintrag ist noch keinem Fahrzeug zugeordnet.');
  }
  if(!e){
   const name=c.people.find(u=>u.id===row.user_id)?.name||'Mitarbeiter';
   const data={id:row.event_id,summary:row.vehicle_name+' · '+name,description:['Fahrzeugreservierung über FireTime Pro','Reserviert für: '+name,row.purpose].filter(Boolean).join('\n'),start:{dateTime:new Date(row.start_ms).toISOString(),timeZone:'Europe/Vienna'},end:{dateTime:new Date(row.end_ms).toISOString(),timeZone:'Europe/Vienna'},transparency:'opaque',extendedProperties:{private:{ftVehicleCompany:c.cid,ftVehicleBooking:row.id,ftVehicleId:row.vehicle_id}}};
   await renew();await sql(env,'UPDATE vehicle_bookings SET google_attempted=1 WHERE id=? AND company_id=? AND lease_until=?',row.id,c.cid,row._ownedLease).run();attempted=true;
   const r=await calendarOAuthFetch(env,c.key,'calendars/'+encodeURIComponent(row.calendar_id)+'/events?sendUpdates=none',{method:'POST',body:JSON.stringify(data)});
   if(r.status===409)e=await getEvent(env,c,row);
   else if(!r.ok&&r.status>=400&&r.status<500){await sql(env,'UPDATE vehicle_bookings SET google_attempted=0 WHERE id=? AND company_id=?',row.id,c.cid).run();attempted=false;throw fail('Reservierung wurde von Google abgelehnt (HTTP '+r.status+').',503);}
   else e=await json(r,'Google hat die Reservierung noch nicht bestätigt');
   if(!ownEvent(e,c,row))throw fail('Google hat den Reservierungseintrag noch nicht bestätigt.',503);
   const after=await events(env,c.key,row.calendar_id,row.start_ms,row.end_ms);
   if(conflicts(after,cfg,c.cid,row.vehicle_id,row.start_ms,row.end_ms,row.event_id).length){await renew();await removeOwnEvent(env,c,row,e);return await update(env,row,'CONFLICT','Während des Speicherns wurde eine Überschneidung erkannt. Diese FireTime-Reservierung wurde zurückgenommen.');}
  }
  await assertBookable(env,c.cid,row.vehicle_id,row.start_ms,row.end_ms);return await update(env,row,'CONFIRMED');
 }catch(err){
  if(err.leaseLost)return publicBooking(await sql(env,'SELECT * FROM vehicle_bookings WHERE id=? AND company_id=?',row.id,c.cid).first());
  if(err.vehicleBlocked){
   if(attempted){try{await renew(false);await removeOwnEvent(env,c,row,await getEvent(env,c,row));return await update(env,row,'FAILED',err.message);}catch(cleanup){return update(env,row,'PENDING','Fahrzeug gesperrt. Rücknahme der Buchung noch nicht bestätigt: '+cleanup.message);}}
   return update(env,row,'FAILED',err.message);
  }
  // An uncertain Google write keeps the interval blocked and the stable event ID.
  // Explicit status lookup can safely recover it; never create a second event.
  return update(env,row,row.status==='CANCEL_PENDING'?'CANCEL_PENDING':attempted?'PENDING':'FAILED',String(err.message||err));
 }
}
async function setup(env,c,p){
 if(!c.canEdit)throw fail('Nur der Firmenadmin darf Fahrzeuge und Kalender verwalten.',403);
 if(!Array.isArray(p.vehicles)||!p.vehicles.length||p.vehicles.length>50||p.vehicles.some(v=>!v||typeof v!=='object'))throw fail('Bitte 1 bis 50 Fahrzeuge anlegen.');
 const previous=await settings(env,c.cid),names=new Set(),aliases=new Set();
 if(!Number.isInteger(p.revision)||p.revision<0||!previous&&p.revision!==0)throw fail('Die Fahrzeugliste wurde geändert. Bitte neu laden.',409);
 const vehicles=p.vehicles.map(v=>{
  const name=String(v.name||'').trim();if(name.length<2||name.length>80||names.has(norm(name)))throw fail('Fahrzeugnamen müssen eindeutig sein und 2 bis 80 Zeichen haben.');names.add(norm(name));
  const words=[...new Set((Array.isArray(v.aliases)?v.aliases:[]).map(x=>String(x).trim()).filter(a=>a&&norm(a)!==norm(name)))];if(words.length>10||words.some(a=>a.length<2||a.length>80))throw fail('Je Fahrzeug maximal zehn Kalenderbegriffe mit 2 bis 80 Zeichen.');
  for(const a of [name,...words]){if(aliases.has(norm(a)))throw fail('Ein Kalenderbegriff darf nur zu einem Fahrzeug gehören.');aliases.add(norm(a));}
  const old=previous?.vehicles.find(x=>x.id===v.id||norm(x.name)===norm(name));return {id:old?.id||hash(c.cid+'|'+norm(name)).slice(0,24),name,aliases:words.filter(a=>norm(a)!==norm(name)),blocked:old?.blocked===true,blockReason:old?.blockReason||'',blockedBy:old?.blockedBy||'',blockedAt:old?.blockedAt||'',blockStart:Number(old?.blockStart)||0,blockEnd:Number(old?.blockEnd)||0};
 });
 const calendarId=String(p.calendarId||'').trim();await writableCalendar(env,c.key,calendarId);
 const pending=(await sql(env,"SELECT * FROM vehicle_bookings WHERE company_id=? AND end_ms>? AND status IN ('PENDING','CONFIRMED','CANCEL_PENDING')",c.cid,Date.now()).all()).results;
 for(const row of pending.filter(r=>r.calendar_id!==calendarId||!vehicles.some(v=>v.id===r.vehicle_id))){
  if(row.status==='CONFIRMED'){const e=await getEvent(env,c,row);if(!e||e.status==='cancelled'){await update(env,row,'CANCELLED');continue;}}
  throw fail('Für entfernte Fahrzeuge oder den bisherigen Kalender bestehen noch Reservierungen. Diese zuerst stornieren.',409);
 }
 const row=await sql(env,'INSERT INTO vehicle_settings VALUES(?,?,?,1,?,?) ON CONFLICT(company_id) DO UPDATE SET calendar_id=excluded.calendar_id,vehicles_json=excluded.vehicles_json,revision=vehicle_settings.revision+1,updated_by=excluded.updated_by,updated_at=excluded.updated_at WHERE vehicle_settings.revision=? RETURNING company_id',c.cid,calendarId,JSON.stringify(vehicles),c.actor.id,new Date().toISOString(),Number(p.revision||0)).first();
 if(!row)throw fail('Die Fahrzeuge wurden zwischenzeitlich geändert. Bitte neu laden.',409);return {saved:true};
}
export async function vehicleApi(env,snapshot,action,p={}){
 const c=context(snapshot,p);await ensure(env);
 if(action==='vehicleSetup')return setup(env,c,p);
 const cfg=await settings(env,c.cid),integration=await sql(env,'SELECT key FROM integrations WHERE key=?',c.key).first();
 if(action==='vehicleBlock'){
  if(!c.canEdit)throw fail('Nur Firmenadmin und Systemadmin dürfen Fahrzeuge sperren.',403);
  if(!cfg||typeof p.blocked!=='boolean'||!cfg.vehicles.some(v=>v.id===p.vehicleId))throw fail('Fahrzeug und Sperrstatus prüfen.');
  const reason=String(p.reason||'').trim();if(reason.length>200)throw fail('Sperrgrund maximal 200 Zeichen.');
  let blockStart=0,blockEnd=0;const mode=p.mode||'immediate';
  if(p.blocked&&!['immediate','period'].includes(mode))throw fail('Sofort oder Zeitraum auswählen.');
  if(p.blocked&&mode==='period'){blockStart=instant(p.start);blockEnd=instant(p.end);if(blockEnd<=blockStart||blockEnd<=Date.now())throw fail('Das Ende der Sperre muss nach dem Beginn und in der Zukunft liegen.');}
  const vehicles=cfg.vehicles.map(v=>v.id===p.vehicleId?{...v,blocked:p.blocked,blockStart,blockEnd,blockReason:p.blocked?reason:'',blockedBy:c.actor.id,blockedAt:new Date().toISOString()}:v);
  const changed=await sql(env,'UPDATE vehicle_settings SET vehicles_json=?,revision=revision+1,updated_by=?,updated_at=? WHERE company_id=? AND revision=? RETURNING company_id',JSON.stringify(vehicles),c.actor.id,new Date().toISOString(),c.cid,cfg.revision).first();
  if(!changed)throw fail('Die Fahrzeugliste wurde gleichzeitig geändert. Bitte aktualisieren.',409);return {blocked:p.blocked,vehicleId:p.vehicleId,blockStart,blockEnd};
 }
 if(action==='vehicleState'){
  const calendarId=cfg?.calendar_id||(norm(c.company.slug)==='bsb3100'?BSB_VEHICLE_CALENDAR:''),r=monthRange(p.month);let items=[],calendarError='';
  if(integration&&calendarId&&env.CALENDAR_ENABLED==='true')try{items=await events(env,c.key,calendarId,r.start,r.end);}catch(err){calendarError=String(err.message||err);}
  const rows=(await sql(env,"SELECT * FROM vehicle_bookings WHERE company_id=? AND start_ms<? AND end_ms>? AND status IN ('PENDING','CONFIRMED','CANCEL_PENDING','CONFLICT','FAILED') ORDER BY start_ms",c.cid,r.end,r.start).all()).results;
  const people=new Map(snapshot.records.filter(x=>x.table_name==='Users').map(x=>{const u=JSON.parse(x.data);return [u.id,u.name];}));
  const mapped=items.map(e=>{const booking=rows.find(b=>b.event_id===e.id&&b.calendar_id===calendarId&&ownEvent(e,c,b)),slot=eventRange(e),ids=vehicleIdsForEvent(e,cfg?.vehicles||[],c.cid);return {id:e.id,title:String(e.summary||'Reserviert').slice(0,300),vehicleIds:ids,start:slot.unknown?new Date(r.start).toISOString():new Date(slot.start).toISOString(),end:slot.unknown?new Date(r.end).toISOString():new Date(slot.end).toISOString(),allDay:Boolean(e.start?.date),unknownTime:Boolean(slot.unknown),booking:booking?{...publicBooking(booking),userName:people.get(booking.user_id)||'Mitarbeiter',canCancel:c.canEdit||booking.user_id===c.actor.id}:null};});
  const suggestedVehicles=norm(c.company.slug)==='bsb3100'?BSB_VEHICLES.map(([name,aliases])=>({id:hash(c.cid+'|'+norm(name)).slice(0,24),name,aliases})):[];
  return {calendarId,vehicles:cfg?.vehicles||[],suggestedVehicles:c.canEdit?suggestedVehicles:[],users:c.canEdit?c.people.map(u=>({id:u.id,name:u.name})):[{id:c.actor.id,name:c.actor.name}],revision:cfg?.revision||0,configured:Boolean(cfg),connected:Boolean(integration),enabled:env.CALENDAR_ENABLED==='true',canEdit:c.canEdit,calendarError,events:mapped,pending:rows.filter(b=>b.status!=='CONFIRMED'&&!mapped.some(e=>e.booking?.id===b.id)).map(b=>({...publicBooking(b),userName:people.get(b.user_id)||'Mitarbeiter',canCancel:c.canEdit||b.user_id===c.actor.id})),month:p.month,now:new Date().toISOString()};
 }
 if(action==='vehicleCancel'||action==='vehicleResolve'){
  const row=await sql(env,'SELECT * FROM vehicle_bookings WHERE id=? AND company_id=?',String(p.id||''),c.cid).first();if(!row||!c.canEdit&&row.user_id!==c.actor.id)throw fail('Diese Reservierung gehört nicht zu deinem Konto.',403);
  if(action==='vehicleCancel'){
   if(!ACTIVE.includes(row.status))return publicBooking(row);
   const busy=await sql(env,"UPDATE vehicle_bookings SET status='CANCEL_PENDING',updated_at=? WHERE id=? AND company_id=? AND lease_until<? RETURNING id",new Date().toISOString(),row.id,c.cid,Date.now()).first();
   if(!busy)throw fail('Die Reservierung wird gerade bearbeitet. Bitte gleich erneut versuchen.',409);row.status='CANCEL_PENDING';
  }return resolve(env,c,row);
 }
 if(!cfg||!integration||env.CALENDAR_ENABLED!=='true')throw fail('Der Firmenadmin muss zuerst Fahrzeugkalender und Fahrzeuge einrichten.',503);
 const vehicle=cfg.vehicles.find(v=>v.id===p.vehicleId);if(!vehicle)throw fail('Fahrzeug auswählen.');const r=range(p);
 if(vehicleBlockOverlaps(vehicle,r.start,r.end))throw fail(vehicle.blockReason?'Fahrzeug gesperrt: '+vehicle.blockReason:'Dieses Fahrzeug ist für Reservierungen gesperrt.',409);
 if(action==='vehicleCheck'){const items=await events(env,c.key,cfg.calendar_id,r.start,r.end),busy=conflicts(items,cfg,c.cid,vehicle.id,r.start,r.end);const local=await sql(env,"SELECT id FROM vehicle_bookings WHERE company_id=? AND vehicle_id=? AND status IN ('PENDING','CANCEL_PENDING') AND start_ms<? AND end_ms>? LIMIT 1",c.cid,vehicle.id,r.end,r.start).first();return {available:!busy.length&&!local,conflicts:busy.map(e=>({title:String(e.summary||'Reserviert').slice(0,300),unassigned:!vehicleIdsForEvent(e,cfg.vehicles,c.cid).length})),localPending:Boolean(local)};}
 if(action!=='vehicleReserve')throw fail('Unbekannte Fahrzeugaktion.');
 const userId=String(p.userId||c.actor.id);if(!c.canEdit&&userId!==c.actor.id)throw fail('Mitarbeiter können nur unter ihrem eigenen Namen reservieren.',403);if(!c.people.some(u=>u.id===userId))throw fail('Aktiven Mitarbeiter dieser Firma auswählen.',403);
 const requestId=String(p.requestId||'');if(!/^[a-zA-Z0-9_-]{16,100}$/.test(requestId))throw fail('Reservierung erneut öffnen. Anfragekennung fehlt.');
 if(r.start<Date.now()-300000)throw fail('Eine neue Reservierung darf nicht in der Vergangenheit beginnen.');
 const purpose=String(p.purpose||'').trim();if(purpose.length>500)throw fail('Bemerkung maximal 500 Zeichen.');
 const id=hash(c.cid+'|'+c.actor.id+'|'+requestId),signature=hash(JSON.stringify([vehicle.id,userId,r.start,r.end,purpose])),old=await sql(env,'SELECT * FROM vehicle_bookings WHERE id=?',id).first();
 if(old){if(old.request_hash!==signature)throw fail('Diese Anfragekennung wurde bereits verwendet. Formular erneut öffnen.',409);return resolve(env,c,old);}
 const created=new Date().toISOString();
 const inserted=await sql(env,"INSERT INTO vehicle_bookings(id,company_id,user_id,created_by,vehicle_id,vehicle_name,calendar_id,event_id,start_ms,end_ms,purpose,request_hash,status,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,'PENDING',?,? WHERE EXISTS(SELECT 1 FROM vehicle_settings WHERE company_id=? AND revision=?) AND NOT EXISTS(SELECT 1 FROM vehicle_bookings WHERE company_id=? AND vehicle_id=? AND status IN ('PENDING','CANCEL_PENDING') AND start_ms<? AND end_ms>?) ON CONFLICT(id) DO NOTHING RETURNING *",id,c.cid,userId,c.actor.id,vehicle.id,vehicle.name,cfg.calendar_id,'ft'+id,r.start,r.end,purpose,signature,created,created,c.cid,cfg.revision,c.cid,vehicle.id,r.end,r.start).first();
 if(!inserted)throw fail('Der Zeitraum ist bereits belegt oder die Fahrzeugliste wurde geändert. Bitte aktualisieren.',409);
 return resolve(env,c,inserted);
}
