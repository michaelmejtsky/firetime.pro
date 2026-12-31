// Tenant-owned qualifications; dates are business rules configured for FireTime.
const FT_QUAL_DEFAULTS=[['bma','Technik-Seminar BMA'],['sprinkler','Technik-Seminar Sprinkler'],['extinguisher','Fachkundiger Feuerlöscher ÖNORM F 1053'],['extinguisher_1056','Fachkundiger Feuerlöscher ÖNORM F 1056'],['rwa','Fachkundiger - Rauch-Wärme-Abzugsanlage'],['rwa_seminar','Technik-Seminar RWA'],['fire_dampers','Fachkundiger Brandschutzklappen'],['wall_hydrants','Fachkundiger für Wandhydranten'],['lighting','Not- & Sicherheitsbeleuchtung Überprüfung']];
const FT_QUAL_DATED=['default_extinguisher','default_extinguisher_1056','default_rwa'];
function ft_qualTerm_(id){return ['default_extinguisher','default_extinguisher_1056'].includes(id)?36:60;}
function ft_qualValidity_(row,today){return ft_qualPass_(row,today,12,ft_qualTerm_(row.qualificationId));}
function ft_qualRows_(table){return ft_absenceRows_(table,runtime.schema[table],false);}
function ft_qualPut_(table,row){const old=ft_qualRows_(table).find(x=>x.id===row.id);if(old){Object.assign(old,row);ft_absenceSave_(table,runtime.schema[table],old);}else ft_absenceAdd_(table,runtime.schema[table],row);}
function ft_qualCatalog_(cid){return [...FT_QUAL_DEFAULTS.map(([id,name])=>({id:'default_'+id,name,expiryTracked:FT_QUAL_DATED.includes('default_'+id),validityMonths:FT_QUAL_DATED.includes('default_'+id)?ft_qualTerm_('default_'+id):0})),...ft_qualRows_('QualificationTypes').filter(x=>x.companyId===cid).map(x=>({id:x.id,name:x.name}))];}
function ft_qualDate_(value){const s=String(value||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||Number(s.slice(0,4))<1900||new Date(s+'T12:00:00Z').toISOString().slice(0,10)!==s)throw Error('Bitte ein gültiges Datum eintragen.');return s;}
function ft_qualMonths_(day,months){const [y,m,d]=day.split('-').map(Number),base=new Date(Date.UTC(y,m-1+months,1,12)),last=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()+1,0,12)).getUTCDate();base.setUTCDate(Math.min(d,last));return base.toISOString().slice(0,10);}
function ft_qualPass_(row,today=ft_localDate_(new Date()),warningMonths=18,validityMonths=60){
 const lastTraining=row?.lastTraining||'',expiresOn=lastTraining?ft_qualMonths_(lastTraining,validityMonths):'',remindOn=expiresOn?ft_qualMonths_(expiresOn,-warningMonths):'';
 return {lastTraining,expiresOn,remindOn,status:!lastTraining?'MISSING':today>expiresOn?'EXPIRED':today>=remindOn?'DUE':'VALID'};
}
function ft_qualCompany_(actor,p){const c=ft_company_(actor,p.companyId||actor.companyId);if(!c||!c.id)throw Error('Bitte eine Firma auswählen.');return c;}
function ft_qualGet_(actor,p){
 const c=ft_qualCompany_(actor,p),own=actor.role==='STAFF',rows=ft_qualRows_('EmployeeQualifications'),passes=ft_qualRows_('FirePassRecords');
 const employees=ft_get_('Users').filter(u=>u.companyId===c.id&&u.role!=='SYSADMIN'&&(!own||u.id===actor.id)).map(u=>({id:u.id,name:u.name,role:u.role,status:u.status,qualificationIds:rows.filter(r=>r.companyId===c.id&&r.userId===u.id&&ft_bool_(r.held)).map(r=>r.qualificationId),qualificationValidity:Object.fromEntries(rows.filter(r=>r.companyId===c.id&&r.userId===u.id&&FT_QUAL_DATED.includes(r.qualificationId)).map(r=>[r.qualificationId,ft_qualValidity_(r)])),firePass:ft_qualPass_(passes.find(r=>r.companyId===c.id&&r.userId===u.id))}));
 return {catalog:ft_qualCatalog_(c.id),employees,canEdit:!own};
}
function ft_qualTypeSave_(actor,p){
 ft_allowed_(actor,['ADMIN','SYSADMIN']);const c=ft_qualCompany_(actor,p),name=String(p.name||'').trim();
 if(ft_qualCatalog_(c.id).length>=100)throw Error('Maximal 100 Ausbildungen pro Firma.');
 if(name.length<2||name.length>80)throw Error('Ausbildungsname: 2 bis 80 Zeichen.');
 if(ft_qualCatalog_(c.id).some(x=>x.name.toLocaleLowerCase()===name.toLocaleLowerCase()))throw Error('Diese Ausbildung ist bereits vorhanden.');
 const row={id:ft_uuid_(),companyId:c.id,name,updatedBy:actor.id,updatedAt:ft_now_()};ft_qualPut_('QualificationTypes',row);ft_audit_(actor,'QUALIFICATION_TYPE_CREATE','QualificationTypes',row.id,{},row);return {id:row.id};
}
function ft_qualSave_(actor,p){
 ft_allowed_(actor,['ADMIN','SYSADMIN']);const c=ft_qualCompany_(actor,p),u=ft_user_(actor,String(p.userId||''));if(u.companyId!==c.id||u.role==='SYSADMIN')throw Error('Kein Zugriff auf diesen Mitarbeiter.');
 const ids=p.qualificationIds;if(!Array.isArray(ids)||ids.length>100||new Set(ids).size!==ids.length||ids.some(id=>!ft_qualCatalog_(c.id).some(q=>q.id===id)))throw Error('Bitte gültige Ausbildungen auswählen.');
 const date=p.lastTraining?ft_qualDate_(p.lastTraining):'';if(date&&date>ft_localDate_(new Date()))throw Error('Die letzte absolvierte Weiterbildung darf nicht in der Zukunft liegen.');
 const dates=p.qualificationDates;
 if(dates!==undefined&&(!dates||typeof dates!=='object'||Array.isArray(dates)||Object.keys(dates).some(id=>!FT_QUAL_DATED.includes(id))))throw Error('Ungültige Weiterbildungsdaten.');
 const courseDates={};for(const id of FT_QUAL_DATED){const old=ft_qualRows_('EmployeeQualifications').find(r=>r.companyId===c.id&&r.userId===u.id&&r.qualificationId===id);const value=dates&&Object.prototype.hasOwnProperty.call(dates,id)?dates[id]:old?.lastTraining||'';const date=value?ft_qualDate_(value):'';if(date&&date>ft_localDate_(new Date()))throw Error('Die letzte absolvierte Weiterbildung darf nicht in der Zukunft liegen.');courseDates[id]=date;}
 const before=ft_qualGet_(actor,{companyId:c.id}).employees.find(e=>e.id===u.id);
 for(const q of ft_qualCatalog_(c.id))ft_qualPut_('EmployeeQualifications',{id:'qualification_'+ft_sha_(c.id+'|'+u.id+'|'+q.id),companyId:c.id,userId:u.id,qualificationId:q.id,held:ids.includes(q.id),lastTraining:courseDates[q.id]||'',updatedBy:actor.id,updatedAt:ft_now_()});
 const pass={id:'firepass_'+ft_sha_(c.id+'|'+u.id),companyId:c.id,userId:u.id,lastTraining:date,updatedBy:actor.id,updatedAt:ft_now_()};ft_qualPut_('FirePassRecords',pass);
 const after={qualificationIds:ids,qualificationValidity:ft_qualGet_(actor,{companyId:c.id}).employees.find(e=>e.id===u.id).qualificationValidity,firePass:ft_qualPass_(pass)};ft_audit_(actor,'EMPLOYEE_QUALIFICATIONS_SAVE','FirePassRecords',pass.id,before,after);return after;
}
function ft_qualMatches_(cid,uid,id){if(id==='firepass'){const pass=ft_qualPass_(ft_qualRows_('FirePassRecords').find(r=>r.companyId===cid&&r.userId===uid));return ['VALID','DUE'].includes(pass.status);}return ft_qualRows_('EmployeeQualifications').some(r=>r.companyId===cid&&r.userId===uid&&r.qualificationId===id&&ft_bool_(r.held));}
function ft_qualReminders_(){
 let queued=0;const today=ft_localDate_(new Date()),users=ft_get_('Users'),companies=ft_get_('Companies');
 for(const row of ft_qualRows_('FirePassRecords')){
  const pass=ft_qualPass_(row,today);if(!['DUE','EXPIRED'].includes(pass.status))continue;
  const company=companies.find(c=>c.id===row.companyId&&ft_bool_(c.active)),employee=users.find(u=>u.id===row.userId&&u.companyId===row.companyId&&u.status==='ACTIVE');if(!company||!employee)continue;
  const reference=row.id+'|'+pass.lastTraining+'|'+(pass.status==='EXPIRED'?'expired':'18months');
  const title=pass.status==='EXPIRED'?'Brandschutzpass: Weiterbildung überfällig':'Brandschutzpass: Weiterbildung einplanen';
  const body=employee.name+': Letzte Weiterbildung '+pass.lastTraining+'. Gültig bis einschließlich '+pass.expiresOn+'. Bitte die Weiterbildung vor Ablauf absolvieren und das neue Datum in FireTime eintragen.\n\n'+(ft_clientUrl_(company)||ft_publicGithubUrl_());
  queued+=ft_qualNotify_(company,employee,'FIREPASS',reference,title,body);
 }
 for(const row of ft_qualRows_('EmployeeQualifications')){
  if(!ft_bool_(row.held)||!FT_QUAL_DATED.includes(row.qualificationId))continue;
  const pass=ft_qualValidity_(row,today);if(!['DUE','EXPIRED'].includes(pass.status))continue;
  const company=companies.find(c=>c.id===row.companyId&&ft_bool_(c.active)),employee=users.find(u=>u.id===row.userId&&u.companyId===row.companyId&&u.status==='ACTIVE');if(!company||!employee)continue;
  const name=ft_qualCatalog_(company.id).find(q=>q.id===row.qualificationId).name,reference=row.id+'|'+pass.lastTraining+'|'+(pass.status==='EXPIRED'?'expired':'12months');
  const title=name+': '+(pass.status==='EXPIRED'?'Weiterbildung überfällig':'Weiterbildung einplanen');
  const body=employee.name+': '+name+'. Letzte Weiterbildung '+pass.lastTraining+'. Gültig bis einschließlich '+pass.expiresOn+'. Bitte vor Ablauf erneuern und das neue Weiterbildungsdatum in FireTime eintragen.\n\n'+(ft_clientUrl_(company)||ft_publicGithubUrl_());
  queued+=ft_qualNotify_(company,employee,'QUALIFICATION',reference,title,body);
 }
 return {queued};
}

function ft_qualNotify_(company,employee,kind,reference,title,body){
 let queued=0;const recipients=[employee,...ft_get_('Users').filter(u=>u.companyId===company.id&&u.role==='ADMIN'&&u.status==='ACTIVE')];
 for(const recipient of [...new Map(recipients.map(u=>[u.id,u])).values()]){
  const failed=k=>ft_get_('Notifications').some(n=>n.id===ft_sha_(company.id+'|'+recipient.id+'|'+k+'|'+reference)&&n.status==='ERROR');
  if(recipient.email&&!failed(kind)&&ft_notification_(company,recipient,kind,reference,title,body))queued++;
  if(!failed('PUSH_'+kind)&&ft_pushOperationalOnce_(company,recipient,'PUSH_'+kind,reference,title,body))queued++;
 }return queued;
}
