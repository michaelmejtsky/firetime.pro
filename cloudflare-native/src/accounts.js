// Login identity changes do not replace the independently connected Google accounts.
function ft_loginEmailSet_(actor,user,value){
 const email=ft_email_(value),oldEmail=String(user.email||'').trim().toLowerCase();
 if(email===oldEmail)return {email,changed:false};
 if(ft_get_('Users').some(u=>u.id!==user.id&&String(u.email||'').trim().toLowerCase()===email))throw Error('Diese E-Mail-Adresse wird bereits für einen Zugang verwendet.');
 user.email=email;ft_save_('Users',user);
 // Activation/reset links addressed to the previous mailbox stop working atomically.
 for(const invite of ft_get_('Invites').filter(i=>i.userId===user.id&&!i.usedAt)){invite.usedAt=ft_now_();ft_save_('Invites',invite);}
 (runtime.emailChanges??=[]).push({userId:user.id,oldEmail,newEmail:email});
 ft_audit_(actor,'LOGIN_EMAIL_CHANGE','Users',user.id,{companyId:user.companyId,email:oldEmail},{companyId:user.companyId,email});
 return {email,changed:true};
}
function ft_accountEmailUpdate_(actor,p){
 if(p.id&&p.id!==actor.id)throw Error('Hier kannst du nur deine eigene Anmelde-E-Mail ändern.');
 const password=String(p.currentPassword||'');
 if(!password||password.length>200||ft_password_(password,actor.salt)!==actor.passwordHash)throw Error('Das aktuelle Passwort ist nicht richtig.');
 const result=ft_loginEmailSet_(actor,actor,p.email);
 return {...result,message:result.changed?'Anmelde-E-Mail gespeichert. Beim nächsten Login die neue Adresse verwenden.':'Die Anmelde-E-Mail ist unverändert.'};
}

// Access removal retains the employee record and its payroll/report references.
function ft_accessGuard_(actor,user,status,role){
 ft_allowed_(actor,['SYSADMIN','ADMIN']);
 if(user.role==='SYSADMIN')throw Error('Der Systemadmin kann hier nicht gesperrt oder gelöscht werden.');
 if(user.status==='DELETED')throw Error('Dieser Benutzerzugang wurde gelöscht und kann nicht wieder aktiviert werden.');
 if(actor.id===user.id&&(status!==user.status||role!==user.role))throw Error('Den eigenen Zugang kannst du hier nicht sperren, löschen oder herabstufen.');
 if(user.role==='ADMIN'&&user.status==='ACTIVE'&&(status!=='ACTIVE'||role!=='ADMIN')&&!ft_get_('Users').some(u=>u.id!==user.id&&u.companyId===user.companyId&&u.role==='ADMIN'&&u.status==='ACTIVE'))throw Error('Mindestens ein aktiver Firmenadmin muss bestehen bleiben.');
}
function ft_accessInvalidate_(user){
 for(const table of ['Sessions','Invites'])for(const row of ft_get_(table).filter(r=>r.userId===user.id).sort((a,b)=>b.__row-a.__row))ft_sheet_(table).deleteRow(row.__row);
 const devices=ft_pushRows_().filter(r=>r.userId===user.id&&r.companyId===user.companyId).sort((a,b)=>b.__row-a.__row);
 if(devices.length){const sh=ft_absenceSheet_('PushDevices',FT_PUSH_COLS_,false);for(const row of devices)sh.deleteRow(row.__row);}
 (runtime.accessChanges??=[]).push({userId:user.id,email:String(user.email||'').trim().toLowerCase()});
}
function ft_userUpdateAccess_(actor,p,user){
 const status=p.status;
 if(!['ACTIVE','INVITED','DISABLED'].includes(status))throw Error('Ungültiger Status');
 ft_legacy_userUpdate_(actor,p);const updated=ft_user_(actor,user.id);
 if(status!=='ACTIVE')ft_accessInvalidate_(updated);
 ft_employeePrefSave_(actor,updated,p);if(p.email!==undefined)ft_loginEmailSet_(actor,updated,p.email);
 return ft_safe_(updated);
}
function ft_userAccess_(actor,p){
 const user=ft_user_(actor,p.id),operation=String(p.operation||'');
 if(!['block','unblock','delete'].includes(operation))throw Error('Ungültige Benutzeraktion.');
 const status=operation==='delete'?'DELETED':operation==='block'?'DISABLED':user.passwordHash?'ACTIVE':'INVITED';
 ft_accessGuard_(actor,user,status,user.role);
 if(operation==='unblock'&&user.status!=='DISABLED')throw Error('Nur gesperrte Zugänge können freigegeben werden.');
 if(operation==='delete'&&ft_get_('ActivityTimers').some(t=>t.userId===user.id))throw Error('Bitte die laufende Arbeitszeit zuerst beenden.');
 const before=ft_safe_(user);user.status=status;
 if(operation==='delete'){user.passwordHash='';user.salt='';}
 ft_save_('Users',user);if(operation!=='unblock')ft_accessInvalidate_(user);
 ft_audit_(actor,'USER_'+operation.toUpperCase(),'Users',user.id,before,ft_safe_(user));
 return {user:ft_safe_(user),message:operation==='delete'?'Benutzerzugang gelöscht. Stunden, Berichte und Nachweise bleiben erhalten.':operation==='block'?'Zugang gesperrt. Bestehende Anmeldungen wurden beendet.':status==='INVITED'?'Zugang freigegeben. Bitte eine neue Einladung senden.':'Zugang wieder freigegeben.'};
}
