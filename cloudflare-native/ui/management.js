// Keep login addresses and calendar assignments next to the account they belong to.
const MG_STAFF=staff,MG_PROFILE=profile,MG_ACTION=action,MG_SUBMIT=submit;
function mgCalendarForm(kind,user,suffix,calendars){
 const current=String(user?user.calendarId||'':firm().calendarId||''),uid=user?.id||'';
 return '<form id="uiCalendarForm'+suffix+'" data-kind="'+kind+'"><input type="hidden" name="userId" value="'+E(uid)+'"><div class="cols">'+select('calendarChoice','Vorhandenen Kalender auswählen',[['','Kalender auswählen oder ID eingeben'],...calendars.map(c=>[c.id,c.name+(c.primary?' (Hauptkalender)':'')])],current)+input(user?'Persönliche Kalender-ID':'Hauptkalender-ID für Bereitschaftsdienste','calendarId',current,'text','maxlength="250" autocomplete="off"')+'</div><div class="actions"><button type="submit" class="btn primary">Kalender prüfen und speichern</button>'+uiButton('Zuordnung entfernen','calendarClear',kind)+'</div></form>';
}
function mgCalendarConnection(kind,user,suffix){
 const p={companyId:firm().id,kind,userId:user?.id||''};
 return uiRemote('calendarAccountStatus',p,status=>{
  if(!status.configured)return '<p class="ui-note">Die Kalenderverbindung wird vom FireTime-Systemadmin eingerichtet.</p>';
  let html=kind==='personal'?uiKpis([['Google-Konto',status.email||'Noch nicht verbunden'],['Verbindung',status.connected?'Verbunden':'Noch nicht verbunden']]):uiKpis([['Verbindung',status.connected?'Mit Admin-Konto verbunden':'Noch nicht verbunden']]);
  if(status.connected)html+=uiRemote('calendarList',p,r=>mgCalendarForm(kind,user,suffix,r.calendars),'mgCalendarList'+suffix);
  else html+=input(user?'Persönliche Kalender-ID':'Hauptkalender-ID für Bereitschaftsdienste','unconnectedCalendarId',user?.calendarId||(!user?firm().calendarId:'')||'','text','readonly');
  if(user)html+='<div id="mgCalendarDelivery'+suffix+'" role="status">'+mgCalendarDelivery(status.taskDelivery)+'</div><button type="button" class="btn" data-act="calendarDeliveryStatus" data-kind="'+kind+'" data-user="'+E(user.id)+'" data-output="mgCalendarDelivery'+suffix+'">Aufgaben-Kalender prüfen</button>';
  html+='<div class="actions">'+uiButton(kind==='personal'?(status.connected?'Google-Zugriff erneuern':'Google Kalender verbinden'):(status.connected?'Admin-Zugriff erneuern':'Admin-Konto verbinden'),'calendarConnect',kind)+'</div>';
  if(me().role==='SYSADMIN'&&suffix==='Company')html+=uiFold('Zentrale Google-Einrichtung','<code class="management-address">'+E(status.callbackUrl)+'</code>');
  return html;
 },'mgCalendarAccount'+suffix);
}
uiCalendarPanel=function(kind){
 if(!firm()||!has('CALENDAR'))return '';
 const personal=kind==='personal';
 return '<section class="card"><h2>'+(personal?'Mein Google-Kalender':'Bereitschaft – Hauptkalender')+'</h2><p>'+(personal?'Deine Bereitschaftsdienste und Aufgabenfristen werden in diesen Kalender übertragen.':'Hier werden die Bereitschaftsdienste der Firma eingetragen. Persönliche Kalender ordnest du unter Mitarbeiter → Kalender zu.')+'</p>'+mgCalendarConnection(kind,personal?me():null,personal?'Personal':'Company')+'</section>';
};
staff=function(){
 const template=document.createElement('template');template.innerHTML=MG_STAFF();if(!isAdmin())return template.innerHTML;
 const user=myUsers().find(u=>u.id===ST.edit),form=template.content.querySelector('#staffForm');
 if(user&&form){
  for(const div of [...form.querySelectorAll('div')])if(div.children.length===0&&div.textContent.trim().startsWith('E-Mail:'))div.remove();
  const name=form.querySelector('.ui-basic-fields [name="name"]')?.closest('label');
  name?.insertAdjacentHTML('afterend',input('Anmelde-E-Mail','email',user.email,'email','required maxlength="200" autocomplete="off"'));
 }
 if(has('CALENDAR'))for(const button of template.content.querySelectorAll('[data-act="editStaff"]'))button.insertAdjacentHTML('afterend','<button type="button" class="btn" data-act="calendarStaffPick" data-id="'+E(button.dataset.id)+'">Kalender</button>');
 for(const button of template.content.querySelectorAll('[data-act="editStaff"]')){
  const u=myUsers().find(x=>x.id===button.dataset.id);if(!u)continue;
  if(u.status==='DELETED'){const row=button.closest('tr');if(row){row.querySelector('td:last-child').innerHTML='Zugang gelöscht · Nachweise bleiben erhalten';for(const td of row.querySelectorAll('td'))if(td.textContent==='DELETED')td.textContent='Zugang gelöscht';}continue;}
  if(u.id===me().id||u.role==='SYSADMIN')continue;
  button.insertAdjacentHTML('afterend','<button type="button" class="btn" data-act="userAccess" data-operation="'+(u.status==='DISABLED'?'unblock':'block')+'" data-id="'+E(u.id)+'">'+(u.status==='DISABLED'?'Freigeben':'Sperren')+'</button><button type="button" class="btn" data-act="userAccess" data-operation="delete" data-id="'+E(u.id)+'">Benutzer löschen</button>');
  if(u.status==='DISABLED')for(const el of button.closest('tr')?.querySelectorAll('[data-act="invite"],[data-act="staffPasswordReset"]')||[])el.remove();
 }
 const picked=myUsers().find(u=>u.id===(ST.uiCalendarStaff||ST.edit));
 if(picked&&has('CALENDAR')){
  const panel='<h2>Persönlicher Bereitschaftskalender · '+E(picked.name)+'</h2>'+mgCalendarConnection('company',picked,'Staff')+'<p>Bereitschaftsdienste und Aufgabenfristen für '+E(picked.name)+' werden in diesen Kalender übertragen.</p>';
  template.content.querySelector('#staffForm')?.closest('details')?.insertAdjacentHTML('afterend','<section class="card management-calendar" id="staffCalendarPanel">'+panel+'</section>');
 }
 return template.innerHTML;
};
profile=function(){
 const template=document.createElement('template');template.innerHTML=MG_PROFILE();
 const account=[...template.content.querySelectorAll('.card')].find(el=>el.querySelector('h2')?.textContent==='Mein Konto');
 account?.insertAdjacentHTML('beforeend',uiFold('Anmelde-E-Mail ändern','<form id="accountEmailForm">'+input('Neue Anmelde-E-Mail','email',me().email,'email','required maxlength="200" autocomplete="email"')+input('Aktuelles Passwort','currentPassword','','password','required maxlength="200" autocomplete="current-password"')+'<button type="submit" class="btn primary">E-Mail speichern</button></form>'));
 return template.innerHTML;
};
function mgCalendarDelivery(s){
 if(!s)return '';
 if(!s.calendarId)return '<p>Google-Verbindung und Kalenderauswahl sind zwei Schritte: Bitte einen Kalender auswählen und „Kalender prüfen und speichern“ drücken.</p>';
 if(s.sameAsMain)return '<p class="ui-note">Als persönlicher Kalender ist der Firmen-Bereitschaftskalender eingetragen. Bitte einen anderen Kalender auswählen.</p>';
 if(s.failed||s.lastError)return '<p class="ui-note">Kalenderübertragung noch nicht bestätigt: '+E(s.lastError||'Zustellung fehlgeschlagen')+'. Bei abgelaufenem Google-Zugriff bitte die Verbindung erneuern.</p>';
 if(s.queued||s.missing)return '<p>Aufgabenfristen: '+E(s.sent)+' von '+E(s.tasks)+' von Google bestätigt. Weitere Übertragungen sind vorgemerkt oder werden beim nächsten automatischen Abgleich erfasst.</p>';
 return '<p>Aufgabenfristen: '+E(s.sent)+' von '+E(s.tasks)+' von Google bestätigt. Zielkalender: '+E(s.calendarId)+'</p>';
}
action=async function(button){
 if(button.dataset.act==='userAccess'){
  const u=myUsers().find(x=>x.id===button.dataset.id),op=button.dataset.operation;if(!u)return;
  const question=op==='delete'?'Benutzerzugang von '+u.name+' dauerhaft löschen? Stunden, Berichte und Nachweise bleiben erhalten. Der Zugang kann danach nicht wieder aktiviert werden.':op==='block'?'Zugang von '+u.name+' sperren? Bestehende Anmeldungen werden beendet.':'Zugang von '+u.name+' wieder freigeben?';
  if(!confirm(question))return;button.disabled=true;
  try{const r=await api('userAccess',{id:u.id,operation:op});ST.edit='';ST.uiCalendarStaff='';await load({force:true});say(r.message);}catch(err){say(err.message,true);}finally{if(button.isConnected)button.disabled=false;}return;
 }
 if(button.dataset.act==='calendarDeliveryStatus'){
  button.disabled=true;try{const result=await api('calendarAccountStatus',{companyId:firm().id,kind:button.dataset.kind,userId:button.dataset.user});const output=document.getElementById(button.dataset.output);if(output)output.innerHTML=mgCalendarDelivery(result.taskDelivery);}catch(err){say(err.message,true);}finally{if(button.isConnected)button.disabled=false;}return;
 }

 if(button.dataset.act==='calendarStaffPick'){
  ST.uiCalendarStaff=button.dataset.id;page();document.getElementById('staffCalendarPanel')?.scrollIntoView?.({behavior:'smooth',block:'start'});return;
 }
 if(['editStaff','cancelEdit'].includes(button.dataset.act))ST.uiCalendarStaff='';
 return MG_ACTION(button);
};
submit=async function(form){
 if(form.getAttribute('id')!=='accountEmailForm')return MG_SUBMIT(form);
 if(!form.reportValidity())return;
 const button=form.querySelector('button[type="submit"]');button.disabled=true;
 try{
  const result=await api('accountEmailUpdate',fields(form));
  try{localStorage.setItem(FT_SAVED_EMAIL_KEY,result.email);}catch{}
  await load({force:true});say(result.message);
 }catch(err){say(err.message,true);}finally{if(button.isConnected)button.disabled=false;}
};
document.addEventListener('change',event=>{
 const field=event.target,form=field.closest?.('form');
 if(field.name==='calendarChoice'&&(form?.getAttribute('id')||'').startsWith('uiCalendarForm'))form.elements.namedItem('calendarId').value=field.value;
});
