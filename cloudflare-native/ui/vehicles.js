// A shared company calendar, with separate vehicle identities and signed-in owners.
LABELS.vehicles='Fahrzeuge';
const VEH_NAV=nav,VEH_ACTION=action,VEH_SUBMIT=submit;
nav=function(){const tabs=VEH_NAV();if(firm()&&has('CALENDAR'))tabs.splice(tabs.indexOf('profile'),0,'vehicles');return tabs;};
for(const type of ['vehicleState','vehicleCheck'])FT_CLARITY_READS.add(type);
function ftVehicleRow(v={}){return '<div class="vehicle-config-row" data-vehicle-id="'+E(v.id||'')+'">'+input('Fahrzeug','vehicleName',v.name||'','text','maxlength="80"')+input('Weitere Bezeichnungen im Kalender (mit | trennen)','vehicleAliases',(v.aliases||[]).join(' | '),'text','maxlength="800"')+'<button type="button" class="btn danger" data-act="vehicleRowRemove">Entfernen</button></div>';}
function ftVehicles_(){return monthPick()+uiRemote('vehicleState',{companyId:firm().id,month:ST.month},ftVehicleBody,'ftVehicleState');}
function ftVehicleBody(data){
 ST.vehicleData=data;const ready=data.configured&&data.connected&&data.enabled&&!data.calendarError;
 const status=!data.enabled?'Kalenderdienst ist nicht aktiviert.':!data.connected?'Der Firmenadmin muss das Google-Konto unter Firmenprofil → Google Kalender verbinden.':data.calendarError||(!data.configured?'Fahrzeuge werden vom Firmenadmin eingerichtet.':'');
 const busyAtNow=v=>data.events.some(e=>(!e.vehicleIds.length||e.vehicleIds.includes(v.id))&&Date.parse(e.start)<=Date.parse(data.now)&&Date.parse(e.end)>Date.parse(data.now))||data.pending.some(b=>b.vehicleId===v.id&&['PENDING','CONFIRMED','CANCEL_PENDING'].includes(b.status)&&Date.parse(b.start)<=Date.parse(data.now)&&Date.parse(b.end)>Date.parse(data.now));
 const uncertain=v=>!ready||data.events.some(e=>e.unknownTime&&(!e.vehicleIds.length||e.vehicleIds.includes(v.id)));
 let html='<div class="ui-toolbar"><div></div><button type="button" class="btn" data-act="vehicleRefresh">Aktualisieren</button></div>'+(status?'<p class="ui-note" role="status">'+E(status)+'</p>':'');
 const bookable=data.vehicles.filter(v=>!v.blocked);
 if(data.vehicles.length)html+='<div class="vehicle-cards">'+data.vehicles.map(v=>'<div class="card"><strong>'+E(v.name)+'</strong><span class="ui-pill '+(v.blocked?'bad':uncertain(v)?'warn':busyAtNow(v)?'warn':'ok')+'">'+(v.blocked?'Gesperrt':uncertain(v)?'Status offen':busyAtNow(v)?'Jetzt reserviert':'Jetzt frei')+'</span>'+(v.blocked&&v.blockReason?'<p class="vehicle-block-reason">'+E(v.blockReason)+'</p>':'')+(data.canEdit?'<button type="button" class="btn'+(v.blocked?'':' danger')+'" data-act="vehicleBlock" data-id="'+E(v.id)+'" data-blocked="'+(!v.blocked)+'">'+(v.blocked?'Freigeben':'Fahrzeug sperren')+'</button>':'')+'</div>').join('')+'</div>';
 if(ready&&bookable.length){
  const begin=ST.month===ftTimeToday_().slice(0,7)?stampInput(new Date(Date.now()+3600000).toISOString()):ST.month+'-01T08:00',end=ST.month===ftTimeToday_().slice(0,7)?stampInput(new Date(Date.now()+7200000).toISOString()):ST.month+'-01T10:00';
  const owner=data.canEdit?select('userId','Name',data.users.map(u=>[u.id,u.name]),data.users.some(u=>u.id===me().id)?me().id:data.users[0]?.id):input('Name','bookerName',me().name,'text','readonly')+'<input type="hidden" name="userId" value="'+E(me().id)+'">';
  html+=uiFold('Fahrzeug reservieren','<form id="vehicleReserveForm"><input type="hidden" name="requestId" value="'+E(crypto.randomUUID())+'"><div class="cols">'+select('vehicleId','Fahrzeug',bookable.map(v=>[v.id,v.name]),bookable[0]?.id)+owner+'</div><div class="vehicle-period"><fieldset><legend>Beginn</legend><div class="vehicle-time-fields">'+input('Datum von','day',begin.slice(0,10),'date','required')+input('Uhrzeit von','from',begin.slice(11,16),'time','required')+'</div></fieldset><fieldset><legend>Ende</legend><div class="vehicle-time-fields">'+input('Datum bis','endDay',end.slice(0,10),'date','required')+input('Uhrzeit bis','to',end.slice(11,16),'time','required')+'</div></fieldset></div>'+'<div class="actions"><button type="button" class="btn" data-act="vehicleCheck">Verfügbarkeit prüfen</button><button type="submit" class="btn primary">Reservieren</button></div><p id="vehicleCheckResult" role="status"></p></form>');
 }
 if(ready&&!bookable.length)html+='<p class="ui-note">Alle Fahrzeuge sind derzeit gesperrt. Neue Reservierungen sind erst nach der Freigabe möglich.</p>';
 const options=[['','Alle Fahrzeuge'],...data.vehicles.map(v=>[v.id,v.name]),['unknown','Ohne Zuordnung']];
 const all=[...data.events.map(e=>({...e,booking:e.booking})),...data.pending.map(b=>({id:b.id,title:b.vehicleName+' · '+b.userName,vehicleIds:[b.vehicleId],start:b.start,end:b.end,booking:b}))].sort((a,b)=>a.start.localeCompare(b.start));
 ST.vehicleDisplay=all;
 html+='<section class="card"><div class="ui-toolbar"><h2>Reservierungen · '+E(ftPdfMonthLabel(ST.month))+'</h2>'+select('vehicleFilter','Fahrzeug anzeigen',options,'')+'</div>'+ftVehicleCalendar(all.filter(e=>!e.booking||['PENDING','CONFIRMED','CANCEL_PENDING'].includes(e.booking.status)))+'<div class="actions"><button type="button" class="btn" data-act="vehicleAllDays">Alle Tage anzeigen</button><span id="vehicleDayLabel"></span></div><div class="vehicle-agenda">'+(all.map(e=>ftVehicleItem(e,data)).join('')||'<p class="ui-empty">Keine Reservierungen in diesem Monat.</p>')+'</div><p class="ui-empty vehicle-filter-empty" hidden>Keine Reservierungen für diese Auswahl.</p></section>';
 if(data.canEdit&&data.events.some(e=>!e.vehicleIds.length))html+='<p class="ui-note">Termine ohne Fahrzeugzuordnung sperren den betroffenen Zeitraum für alle Fahrzeuge, bis der Firmenadmin die Bezeichnung zugeordnet hat.</p>';
 if(data.canEdit)html+=uiFold('Fahrzeuge & Kalender einrichten','<form id="vehicleSetupForm" data-revision="'+data.revision+'">'+input('Kalender-ID','calendarId',data.calendarId,'text','required maxlength="250"')+(!data.connected?'<button type="button" class="btn" data-act="ui:calendarConnect" data-id="company">Google Kalender verbinden</button>':'')+'<div id="vehicleConfigRows">'+(data.configured?data.vehicles:data.suggestedVehicles.length?data.suggestedVehicles:[{}]).map(ftVehicleRow).join('')+'</div><div class="actions"><button type="button" class="btn" data-act="vehicleRowAdd">Fahrzeug hinzufügen</button><button type="submit" class="btn primary">Kalender prüfen & Fahrzeuge speichern</button></div></form>',!data.configured);
 return html;
}
function ftVehicleCalendar(items){
 const [year,month]=ST.month.split('-').map(Number),offset=(new Date(year,month-1,1).getDay()+6)%7;
 return '<div class="vehicle-calendar">'+['Mo','Di','Mi','Do','Fr','Sa','So'].map(day=>'<b>'+day+'</b>').join('')+'<span></span>'.repeat(offset)+Array.from({length:days(ST.month)},(_,i)=>{const day=ST.month+'-'+String(i+1).padStart(2,'0'),count=items.filter(e=>ftVehicleOverlapsDay(e,day)).length;return '<button type="button" class="vehicle-day" data-act="vehicleDay" data-day="'+day+'">'+(i+1)+(count?'<small>'+count+' reserv.</small>':'')+'</button>';}).join('')+'</div>';
}
function ftVehicleItem(e,data){
 const b=e.booking,labels={PENDING:'Wird geprüft',CONFIRMED:'Reserviert',CANCEL_PENDING:'Stornierung wird geprüft',CANCELLED:'Storniert',CONFLICT:'Überschneidung',FAILED:'Nicht reserviert'},names=e.vehicleIds.map(id=>data.vehicles.find(v=>v.id===id)?.name).filter(Boolean);
 return '<article class="vehicle-entry" data-vehicle-entry="'+E(e.id)+'"><div><strong>'+E(e.title)+'</strong><span class="ui-pill '+(b?.status==='FAILED'||b?.status==='CONFLICT'?'bad':b?.status==='PENDING'||b?.status==='CANCEL_PENDING'||!names.length?'warn':'neutral')+'">'+E(!names.length?'Ohne Zuordnung':b?labels[b.status]||b.status:names.join(', '))+'</span></div><p>'+(e.unknownTime?'Zeitangabe im Kalender unvollständig; bitte vom Firmenadmin prüfen lassen.':E(ftViennaDateTime(e.start))+' bis '+E(ftViennaDateTime(e.end))+(e.allDay?' · Ganztägig':''))+'</p>'+(b?.error?'<p class="ui-note">'+E(b.error)+'</p>':'')+(b?.canCancel?'<div class="actions">'+(['PENDING','CANCEL_PENDING'].includes(b.status)?'<button type="button" class="btn" data-act="vehicleResolve" data-id="'+E(b.id)+'">Status prüfen</button>':'')+(['PENDING','CONFIRMED'].includes(b.status)?'<button type="button" class="btn danger" data-act="vehicleCancel" data-id="'+E(b.id)+'">Reservierung stornieren</button>':'')+'</div>':'')+'</article>';
}
function ftVehicleFilter(){
 const selected=document.querySelector('[name="vehicleFilter"]')?.value||'',day=ST.vehicleDay||'';let count=0;
 for(const row of document.querySelectorAll('[data-vehicle-entry]')){const e=ST.vehicleDisplay.find(x=>x.id===row.dataset.vehicleEntry);const match=(!selected||(selected==='unknown'?!e.vehicleIds.length:e.vehicleIds.includes(selected)))&&(!day||ftVehicleOverlapsDay(e,day));row.hidden=!match;if(match)count++;}
 const empty=document.querySelector('.vehicle-filter-empty');if(empty)empty.hidden=Boolean(count);
 const label=document.getElementById('vehicleDayLabel');if(label)label.textContent=day?D(day):'';
 for(const button of document.querySelectorAll('.vehicle-day'))button.classList.toggle('on',button.dataset.day===day);
}
function ftVehicleOverlapsDay(e,day){const a=stampInput(e.start),b=stampInput(e.end);return a.slice(0,10)<=day&&(b.slice(0,10)>day||b.slice(0,10)===day&&b.slice(11,16)!=='00:00');}
function ftVehiclePayload(form){const p=fields(form);return {...p,companyId:firm().id,start:p.day+'T'+p.from,end:(p.endDay||p.day)+'T'+p.to};}
function ftVehicleRefresh(){ST.vehicleDay='';FT_CLARITY_CACHE.clear();page();}
function ftVehicleOutcome(result){if(result.status==='CONFIRMED')ST.month=stampInput(result.start).slice(0,7);say(result.status==='CONFIRMED'?'Fahrzeug reserviert.':result.status==='CANCELLED'?'Reservierung storniert.':result.error||'Reservierungsstatus wird noch geprüft.',!['CONFIRMED','CANCELLED'].includes(result.status));ftVehicleRefresh();}
action=async function(button){
 const act=button.dataset.act;
 if(act==='vehicleBlock'){
  const blocked=button.dataset.blocked==='true',vehicle=ST.vehicleData.vehicles.find(v=>v.id===button.dataset.id);if(!vehicle)return;
  const reason=blocked?prompt(vehicle.name+' sperren – Grund (optional):',''):'';if(reason===null)return;
  button.disabled=true;try{await api('vehicleBlock',{companyId:firm().id,vehicleId:vehicle.id,blocked,reason});say(blocked?'Fahrzeug gesperrt. Bestehende Reservierungen bleiben erhalten.':'Fahrzeug wieder freigegeben.');ftVehicleRefresh();}catch(err){say(err.message,true);if(button.isConnected)button.disabled=false;}return;
 }
 if(act==='vehicleRowAdd'){document.getElementById('vehicleConfigRows').insertAdjacentHTML('beforeend',ftVehicleRow());return;}
 if(act==='vehicleRowRemove'){button.closest('.vehicle-config-row').remove();return;}
 if(act==='vehicleDay'){ST.vehicleDay=button.dataset.day;ftVehicleFilter();return;}
 if(act==='vehicleAllDays'){ST.vehicleDay='';ftVehicleFilter();return;}
 if(act==='vehicleRefresh'){ftVehicleRefresh();return;}
 if(['vehicleCancel','vehicleResolve'].includes(act)){
  if(act==='vehicleCancel'&&!confirm('Diese Fahrzeugreservierung im BSB-Kalender stornieren?'))return;
  button.disabled=true;try{ftVehicleOutcome(await api(act,{companyId:firm().id,id:button.dataset.id}));}catch(err){say(err.message,true);if(button.isConnected)button.disabled=false;}return;
 }
 if(act==='vehicleCheck'){
  const form=button.closest('form');if(!form.reportValidity())return;button.disabled=true;
  try{const r=await api('vehicleCheck',ftVehiclePayload(form));document.getElementById('vehicleCheckResult').textContent=r.available?'Für diesen Zeitraum frei.':'Für diesen Zeitraum belegt.'+(r.conflicts.length?' '+r.conflicts.map(x=>x.title).join(' · '):'');}catch(err){say(err.message,true);}finally{button.disabled=false;}return;
 }
 return VEH_ACTION(button);
};
submit=async function(form){
 const id=form.getAttribute('id');if(!['vehicleSetupForm','vehicleReserveForm'].includes(id))return VEH_SUBMIT(form);
 const button=form.querySelector('button[type="submit"]');button.disabled=true;
 try{
  if(id==='vehicleSetupForm'){const vehicles=[...form.querySelectorAll('.vehicle-config-row')].map(row=>({id:row.dataset.vehicleId,name:row.querySelector('[name="vehicleName"]').value.trim(),aliases:row.querySelector('[name="vehicleAliases"]').value.split('|').map(s=>s.trim()).filter(Boolean)})).filter(v=>v.name);await api('vehicleSetup',{companyId:firm().id,revision:Number(form.dataset.revision),calendarId:form.elements.calendarId.value,vehicles});say('Fahrzeuge und Kalender gespeichert.');ftVehicleRefresh();}
  else ftVehicleOutcome(await api('vehicleReserve',ftVehiclePayload(form)));
 }catch(err){say(err.message,true);}finally{if(button.isConnected)button.disabled=false;}
};
document.addEventListener('change',event=>{if(event.target.name==='vehicleFilter')ftVehicleFilter();if(event.target.closest?.('#vehicleReserveForm')){const form=event.target.closest('form');if(event.target.name==='day'&&form.elements.endDay.value<form.elements.day.value)form.elements.endDay.value=form.elements.day.value;const result=document.getElementById('vehicleCheckResult');if(result)result.textContent='';}});
