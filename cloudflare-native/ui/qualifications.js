FT_CLARITY_READS.add('qualificationsGet');
const QUAL_STAFF=staff,QUAL_PROFILE=profile,QUAL_TASKS=ftMessages_,QUAL_SUBMIT=submit;
function uiQualStatus(pass){return '<span class="ui-pill '+({VALID:'ok',DUE:'warn',EXPIRED:'bad',MISSING:'neutral'}[pass.status]||'neutral')+'">'+({VALID:'Gültig',DUE:'Weiterbildung einplanen',EXPIRED:'Abgelaufen',MISSING:'Noch kein Datum'}[pass.status]||'')+'</span>';}
function uiQualPass(pass){return uiQualStatus(pass)+(pass.lastTraining?'<p>Letzte Weiterbildung: '+uiDate(pass.lastTraining)+'<br>Gültig bis einschließlich: <b>'+uiDate(pass.expiresOn)+'</b><br>Erinnerung ab: '+uiDate(pass.remindOn)+'</p>':'<p>Das Datum der letzten absolvierten Weiterbildung fehlt.</p>');}
function uiQualCourse(q,e,edit=false){
 const held=e.qualificationIds.includes(q.id),pass=e.qualificationValidity?.[q.id]||{status:'MISSING',lastTraining:''};
 if(!edit)return '<div class="ui-qual-course"><b>'+E(q.name)+'</b>'+(q.expiryTracked?uiQualPass(pass):'')+'</div>';
 return '<div class="ui-qual-course"><label class="cbox"><input type="checkbox" name="qualificationIds" value="'+E(q.id)+'"'+(held?' checked':'')+'><span>'+E(q.name)+'</span></label>'+(q.expiryTracked?'<div data-qual-date="'+E(q.id)+'"'+(!held?' hidden':'')+'>'+input('Letzte absolvierte Weiterbildung','qualificationDate_'+q.id,pass.lastTraining,'date','max="'+ftTimeToday_()+'" data-qualification-date="'+E(q.id)+'"')+'<div data-qual-validity>'+uiQualPass(pass)+'</div></div>':'')+'</div>';
}
function uiQualPanel(data){
 if(!data.canEdit){const e=data.employees[0];return e?'<h3>Mein Brandschutzpass</h3>'+uiQualPass(e.firePass)+'<h3>Meine Ausbildungen</h3>'+((data.catalog.filter(q=>e.qualificationIds.includes(q.id)).map(q=>uiQualCourse(q,e)).join(''))||'<p>Noch keine Ausbildungen hinterlegt.</p>')+'<p class="ui-caption">Dein Firmenadmin pflegt die Daten.</p>':'';}
 const selected=data.employees.find(u=>u.id===(ST.uiQualUser||ST.edit))||data.employees[0];
 const courseFilter=ST.uiQualFilter||'';
 const list=data.employees.filter(e=>!courseFilter||(courseFilter==='firepass'?['VALID','DUE'].includes(e.firePass.status):e.qualificationIds.includes(courseFilter)));
 return '<p>Brandschutzpass: fünf Jahre ab letzter Weiterbildung. Mitarbeiter und Firmenadmin werden ab 18 Monaten vor Ablauf informiert. Feuerlöscher- und RWA-Fachkundige: fünf Jahre Gültigkeit, Erinnerung ein Jahr vor Ablauf.</p>'+select('uiQualFilter','Übersicht filtern',[['','Alle Mitarbeiter'],['firepass','Gültiger Brandschutzpass'],...data.catalog.map(q=>[q.id,q.name])],courseFilter)+'<div class="ui-qual-list">'+list.map(e=>'<article class="card"><b>'+E(e.name)+'</b> '+uiQualStatus(e.firePass)+'<div>'+data.catalog.filter(q=>e.qualificationIds.includes(q.id)).map(q=>uiQualCourse(q,e)).join('')+'</div>'+(e.firePass.expiresOn?'<small>Brandschutzpass bis '+uiDate(e.firePass.expiresOn)+'</small>':'')+'</article>').join('')+'</div>'+(!list.length?'<p>Keine passenden Mitarbeiter.</p>':'')+(selected?uiFold('Ausbildungen & Brandschutzpass bearbeiten',select('uiQualUser','Mitarbeiter',data.employees.map(e=>[e.id,e.name]),selected.id)+'<form id="uiQualificationsForm" data-user="'+E(selected.id)+'">'+input('Letzte absolvierte Brandschutz-Weiterbildung','lastTraining',selected.firePass.lastTraining,'date','max="'+new Date().toLocaleDateString('sv-SE')+'"')+uiQualPass(selected.firePass)+'<h3>Vorhandene Ausbildungen</h3>'+data.catalog.map(q=>uiQualCourse(q,selected,true)).join('')+'<button class="btn primary" type="submit">Qualifikationen speichern</button></form>',true):'<p>Bitte zuerst einen Mitarbeiter anlegen.</p>')+uiFold('Eigene Ausbildung hinzufügen','<form id="uiQualificationTypeForm">'+input('Bezeichnung der Ausbildung','name','','text','required minlength="2" maxlength="80"')+'<button class="btn" type="submit">Ausbildung hinzufügen</button></form>');
}
function uiQualifications(){return '<section class="card"><h2>Qualifikationen & Brandschutzpass</h2>'+uiRemote('qualificationsGet',{companyId:firm().id},uiQualPanel,'uiQualifications')+'</section>';}
staff=function(){return QUAL_STAFF()+uiQualifications();};
profile=function(){return QUAL_PROFILE()+(firm()?uiQualifications():'');};
function uiQualTaskApply(data){
 const form=document.querySelector('#uiTaskCreateForm');if(!form||data.companyId!==firm()?.id)return;
 const id=form.elements.namedItem('requiredQualificationId')?.value||'';
 for(const checkbox of form.querySelectorAll('[name="recipientIds"]')){
  const employee=data.employees.find(e=>e.id===checkbox.value),matches=!id||(id==='firepass'?['VALID','DUE'].includes(employee?.firePass.status):employee?.qualificationIds.includes(id));
  const label=checkbox.closest('label');label.hidden=!matches;if(!matches)checkbox.checked=false;
  let info=label.querySelector('[data-qual-info]');if(!info){info=document.createElement('small');info.dataset.qualInfo='1';label.append(info);}
  info.textContent=employee?' · '+data.catalog.filter(q=>employee.qualificationIds.includes(q.id)).map(q=>q.name).join(', '):'';
 }
}
ftMessages_=function(){
 const html=QUAL_TASKS();if(!isAdmin()||!ST.commCompose)return html;
 const template=document.createElement('template');template.innerHTML=html;const people=template.content.querySelector('.ui-people');if(!people)return html;
 const panel=document.createElement('div');panel.innerHTML=uiRemote('qualificationsGet',{companyId:firm().id},data=>{
  const scoped={...data,companyId:firm().id};ST.uiQualTasks=scoped;queueMicrotask(()=>uiQualTaskApply(scoped));
  return select('requiredQualificationId','Benötigte Qualifikation (optional)',[['','Alle Mitarbeiter'],['firepass','Gültiger Brandschutzpass'],...data.catalog.map(q=>[q.id,q.name])],'')+'<p class="ui-caption">Bei einer Auswahl werden nur Mitarbeiter mit dieser hinterlegten Qualifikation angeboten.</p>';
 },'uiTaskQualifications');people.before(panel);return template.innerHTML;
};
document.addEventListener('change',event=>{
 const el=event.target;
 if(el.name==='qualificationIds'){const section=el.closest('.ui-qual-course')?.querySelector('[data-qual-date]');if(section)section.hidden=!el.checked;}
 if(el.dataset.qualificationDate){const box=el.closest('[data-qual-date]'),value=el.value;let pass={status:'MISSING',lastTraining:''};if(value){const months=(day,n)=>{const [y,m,d]=day.split('-').map(Number),end=new Date(Date.UTC(y,m-1+n+1,0));return new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth(),Math.min(d,end.getUTCDate()))).toISOString().slice(0,10);},expiresOn=months(value,60),remindOn=months(expiresOn,-12),today=ftTimeToday_();pass={lastTraining:value,expiresOn,remindOn,status:today>expiresOn?'EXPIRED':today>=remindOn?'DUE':'VALID'};}box.querySelector('[data-qual-validity]').innerHTML=uiQualPass(pass);}
 if(el.name==='uiQualUser'){ST.uiQualUser=el.value;page();}
 if(el.name==='uiQualFilter'){ST.uiQualFilter=el.value;page();}
 if(el.name==='requiredQualificationId'&&ST.uiQualTasks)uiQualTaskApply(ST.uiQualTasks);
});
submit=async function(form){
 const type=form.getAttribute('id');if(!['uiQualificationsForm','uiQualificationTypeForm'].includes(type))return QUAL_SUBMIT(form);
 const button=form.querySelector('button[type="submit"]');button.disabled=true;
 try{
  const p={companyId:firm().id,...fields(form)};
  if(type==='uiQualificationsForm'){p.userId=form.dataset.user;p.qualificationDates=Object.fromEntries([...form.querySelectorAll('[data-qualification-date]')].map(el=>[el.dataset.qualificationDate,el.value]));p.qualificationIds=[...form.querySelectorAll('[name="qualificationIds"]:checked')].map(e=>e.value);await api('qualificationsSave',p);}
  else await api('qualificationTypeSave',p);
  FT_CLARITY_CACHE.clear();page();say(type==='uiQualificationsForm'?'Ausbildungen und Brandschutzpass gespeichert.':'Ausbildung hinzugefügt.');
 }catch(err){say(err.message,true);}finally{if(button.isConnected)button.disabled=false;}
};
