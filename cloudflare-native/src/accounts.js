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
