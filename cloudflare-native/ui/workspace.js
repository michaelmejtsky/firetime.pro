// Presentation only: keep forms, action names, authorization and accounting intact.
const WORK_PAGE=page,WORK_REMOTE=uiRemote,WORK_MOBILE=mobileNav,WORK_PROFILE=profile;
const WORK_MANUAL='/anleitung-mitarbeiter.pdf';
const WORK_FLAME='<svg viewBox="0 0 24 28" aria-hidden="true"><path fill="currentColor" d="M13 1c1 6-5 7-3 13 1-3 4-4 5-7 1 4 7 7 7 13a10 10 0 0 1-20 0C2 12 10 10 13 1Z"/><path fill="#fff" opacity=".8" d="M13 15c0 3-4 4-3 8a3 3 0 0 0 6-1c0-3-2-4-3-7Z"/></svg>';
const WORK_ICONS={dashboard:'<path d="m3 10 9-7 9 7v11h-6v-7H9v7H3Z"/>',time:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',availability:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5"/>',messages:'<rect x="4" y="3" width="16" height="19" rx="2"/><path d="m7 9 2 2 3-4m2 3h3m-10 6h10"/>',more:'<path d="M4 6h16M4 12h16M4 18h16"/>'};
function workIcon(key){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(WORK_ICONS[key]||WORK_ICONS.more)+'</svg>';}
function workManualLink(){return '<a class="btn work-manual-link" href="'+WORK_MANUAL+'" target="_blank" rel="noopener">Bedienungsanleitung (PDF)</a>';}
// General help paragraphs live in the employee handbook instead of pop-ups.
hint=()=>'';
function workClean(root){
 root.querySelectorAll('.ui-task-body>p.ui-caption').forEach(el=>el.classList.add('work-data-meta'));
 const selectors='.ft-page-hint,.ft-absence-help,.ft-leave-account-note,.ft-leave-intro,.ft-leave-history-foot,.ft-balance-start-help,.ft-staff-leave-opening-note,.ft-staff-decimal-help,.ft-staff-special-tip,.ft-home-schedule-footnote,.ft-duty-section-head p,p.ui-caption:not(.work-data-meta)';
 root.querySelectorAll(selectors).forEach(el=>{if(!el.querySelector('input,select,textarea,button,[role="status"]'))el.remove();});
 const generic=[/^Die Aufgabe wurde zur Überarbeitung zurückgesendet\./,/^Brandschutzpass: fünf Jahre ab letzter Weiterbildung\./,/^Mit dem Speichern bestätige ich/];
 root.querySelectorAll('p.ui-note,p').forEach(el=>{
  if(el.querySelector('input,select,textarea,button,a')||el.closest('.ui-task-body')&&!el.classList.contains('ui-note'))return;
  if(generic.some(re=>re.test(el.textContent.trim())))el.remove();
 });
 // Update interface labels without touching user-supplied descriptions.
 const labels={
  'Arbeitszeit starten / beenden':'Stempeluhr','Arbeitszeit mit einem Knopfdruck':'Stempeluhr',
  'Arbeitszeit manuell erfassen':'Arbeitszeit nachtragen','Pause selbst erfassen / keine Pause':'Pause eintragen',
  'Ort und Beschreibung (optional)':'Ort & Beschreibung','Als erledigt zur Kontrolle senden':'Erledigt melden',
  'Durchführung melden':'Aufgabe erledigen','Rückfrage zur Aufgabe':'Rückfrage & Anhänge',
  'Zur Aufgabe zurückgesendet':'Zurückgesendet','Noch nicht bestätigt':'Bestätigung offen',
  'Mitarbeiter einzeln · Urlaubskonto, Historie & PDF':'Urlaubskonto & Auszüge','Urlaubskonto, Historie & PDF':'Urlaubskonto & Auszüge',
  'PDF erstellen und speichern':'PDF erstellen & speichern','Beginn / tatsächliche Abfahrt':'Beginn / Abfahrt',
  'Ende / Rückkehr':'Ende / Rückkehr','🔔 Benachrichtigungen':'Benachrichtigungen',
  'Passwort zurücksetzen (E-Mail)':'Passwort vergessen?','Abgeschlossene Aufgaben':'Abgeschlossene Aufgaben'
 };
 root.querySelectorAll('h2,h3,summary,button,label.field>span').forEach(el=>{
  if(el.children.length===0&&labels[el.textContent.trim()])el.textContent=labels[el.textContent.trim()];
 });
 root.querySelectorAll('summary').forEach(el=>{if(!el.children.length)el.textContent=el.textContent.replace(/^Noch nicht bestätigt(?=\s*\()/,'Bestätigung offen');});
 const timer=root.querySelector('.ft-timer-card');if(timer){timer.classList.remove('card');timer.querySelector('h2')?.remove();}
 root.querySelectorAll('details.ui-fold>.ui-fold-body>.card').forEach(card=>{card.classList.remove('card');card.classList.add('work-inset');if(card.querySelector('#staffForm'))card.querySelector(':scope>h2')?.remove();});
 // Keep decisions short but explicit about pauses actually taken.
 const auto=root.querySelector('[name="autoBreak"]')?.closest('label')?.querySelector('span');
 if(auto)auto.innerHTML='30 Minuten Pause bei mehr als 6 Stunden berücksichtigen<small>Diese Pause habe ich tatsächlich genommen.</small>';
 const endPause=root.querySelector('#uiTimerAutoBreak')?.closest('label')?.querySelector('span');if(endPause)endPause.textContent='Tatsächlich genommene Pause auf 30 Minuten ergänzen';
 // Export controls are secondary to the month's submission.
 const exports=[...root.querySelectorAll('[data-act="pdfSave"],[data-act="pdfLocal"],[data-act="pdfArchive"]')];
 if(exports.length&&!root.querySelector('.work-report-exports')){
  const fold=document.createElement('details');fold.className='ui-fold work-report-exports';fold.innerHTML='<summary>PDF & Archiv</summary><div class="ui-fold-body actions"></div>';
  const parent=exports[0].closest('.actions');if(parent){parent.after(fold);for(const button of exports){button.classList.remove('primary');fold.lastElementChild.append(button);}if(!parent.children.length)parent.remove();}
 }
 // The staff table becomes readable cards on a phone, including the name.
 root.querySelectorAll('table').forEach(table=>{
  const heads=[...table.querySelectorAll('tr:first-child th')].map(th=>th.textContent.trim());
  if(heads.includes('Rolle')&&heads.includes('Soll')&&heads.includes('Aktion')){
   const values={STAFF:'Mitarbeiter',ADMIN:'Firmenadmin',SYSADMIN:'Systemadmin',ACTIVE:'Aktiv',INVITED:'Einladung offen',DISABLED:'Gesperrt'};
   table.classList.add('work-staff-table');for(const row of table.querySelectorAll('tr'))[...row.querySelectorAll('td')].forEach((td,i)=>{td.dataset.label=heads[i]||'';if(['Rolle','Status'].includes(heads[i])&&values[td.textContent.trim()])td.textContent=values[td.textContent.trim()];});
  }
 });
}
function workMarkup(html){const template=document.createElement('template');template.innerHTML=String(html||'');workClean(template.content);return template.innerHTML;}
uiRemote=function(type,p,render,id){return WORK_REMOTE(type,p,data=>workMarkup(render(data)),id);};
mobileNav=function(){
 const template=document.createElement('template');template.innerHTML=WORK_MOBILE();
 for(const button of template.content.querySelectorAll('.ft-mobile-bar button')){const icon=button.querySelector('.ft-nav-symbol');if(icon)icon.innerHTML=workIcon(button.dataset.tab||'more');}
 const panel=template.content.querySelector('.ft-mobile-panel');if(panel)panel.insertAdjacentHTML('beforeend','<section class="ft-mobile-group work-help"><h3>Anleitung</h3>'+workManualLink()+'</section>');
 return template.innerHTML;
};
profile=function(){
 const template=document.createElement('template');template.innerHTML=WORK_PROFILE();
 if(me()?.role==='STAFF')for(const el of template.content.querySelectorAll('details.card'))if(el.querySelector('summary')?.textContent.includes('Ladezeiten-Diagnose'))el.remove();
 const account=[...template.content.children].find(el=>el.classList.contains('card')&&el.querySelector('h2')?.textContent==='Mein Konto');if(account)template.content.prepend(account);
 const calendar=[...template.content.querySelectorAll('section.card')].find(el=>el.querySelector('h2')?.textContent==='Mein Google-Kalender');
 if(calendar){const fold=document.createElement('details');fold.className='ui-fold';fold.innerHTML='<summary>Mein Google-Kalender</summary><div class="ui-fold-body"></div>';calendar.querySelector('h2')?.remove();calendar.querySelector(':scope>p')?.remove();calendar.replaceWith(fold);fold.lastElementChild.append(...calendar.childNodes);}
 const password=template.content.querySelector('#passwordForm')?.closest('.card');
 if(password){const fold=document.createElement('details');fold.className='ui-fold';fold.innerHTML='<summary>Passwort ändern</summary><div class="ui-fold-body"></div>';password.querySelector('h2')?.remove();password.querySelector('p.muted.small')?.remove();password.replaceWith(fold);fold.lastElementChild.append(...password.childNodes);}
 const push=template.content.querySelector('.ft-account-push');if(push){push.querySelector('h2')?.remove();push.querySelector('p')?.remove();}
 const qual=template.content.querySelector('#uiQualifications')?.closest('section');
 if(qual&&me()?.role==='STAFF'){const fold=document.createElement('details');fold.className='ui-fold';fold.innerHTML='<summary>Ausbildungen & Brandschutzpass</summary><div class="ui-fold-body"></div>';qual.querySelector('h2')?.remove();qual.replaceWith(fold);fold.lastElementChild.append(...qual.childNodes);}
 template.content.appendChild(document.createElement('section')).outerHTML='<section class="card work-help"><h2>Bedienungsanleitung</h2>'+workManualLink()+'</section>';
 return template.innerHTML;
};
page=function(){
 const result=WORK_PAGE();if(!ST.h?.me)return result;
 document.body.dataset.workTab=ST.tab;document.body.dataset.workRole=me().role;
 const root=document.getElementById('content');if(root){
  workClean(root);
  const duplicate=root.querySelector(':scope>.ui-toolbar h2');if(duplicate&&['Verfügbarkeit','Mein Urlaub','Meine Aufgaben','Aufgaben verwalten'].includes(duplicate.textContent.trim()))duplicate.remove();
  if(ST.tab==='availability'){
   const field=root.querySelector('#monthPick')?.closest('label'),toolbar=root.querySelector('.ui-toolbar');if(field&&toolbar){const oldActions=field.closest('.actions');toolbar.append(field);if(oldActions&&!oldActions.children.length)oldActions.remove();}
   const editor=root.querySelector('#uiAvailabilityEditor>summary');if(editor)editor.textContent='Tage auswählen';
   const body=root.querySelector('#uiAvailabilityEditor .work-inset');if(body){body.querySelector(':scope>h2')?.remove();for(const note of body.querySelectorAll(':scope>p'))if(note.textContent.startsWith('Je Tag klicken:'))note.remove();}
  }
 }
 document.getElementById('ft-help-header')?.replaceChildren();
 const top=document.querySelector('.top'),head=document.querySelector('.ft-page-head');
 if(head){let context=head.querySelector('.work-context');if(!context){context=document.createElement('div');context.className='work-context';head.append(context);}context.textContent=[firm()?.name,['dashboard','time','standby','work','availability','reports','totals'].includes(ST.tab)?ftPdfMonthLabel(ST.month):''].filter(Boolean).join(' · ');}
 if(top&&!top.querySelector('.work-guide'))top.insertAdjacentHTML('beforeend','<a class="work-guide" href="'+WORK_MANUAL+'" target="_blank" rel="noopener">Anleitung</a>');
 const brand=document.querySelector('.side .brand em');if(brand)brand.innerHTML=WORK_FLAME;
 const nav=document.querySelector('.side .nav');if(nav&&!document.querySelector('.side .work-manual-link'))nav.insertAdjacentHTML('afterend',workManualLink());
 return result;
};
