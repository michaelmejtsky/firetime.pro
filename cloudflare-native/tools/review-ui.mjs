import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
import {webcrypto,randomUUID} from 'node:crypto';
import {testEnv,seed,record} from '../tests/helpers.mjs';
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


const directory=new URL('../../../tmp/manual-review/',import.meta.url);fs.mkdirSync(directory,{recursive:true});
const inventory={};
for(const role of ['1','a']){const x=await ui(role);try{for(const tab of ['dashboard','time','availability','messages','standby','reports','leave','profile',...(role==='a'?['staff']:[])]){await x.view(tab);
if(tab==='time'||tab==='availability')for(const el of x.w.document.querySelectorAll('#content>details.ui-fold'))el.open=true;
if(tab==='availability'){await x.click('[data-act="availAllNo"]');await x.click('[data-act="availDay"][data-id="5"]');await x.click('[data-act="availDay"][data-id="5"]');}
const clone=x.w.document.documentElement.cloneNode(true);clone.querySelectorAll('script').forEach(el=>el.remove());
inventory[role+'-'+tab]=x.w.document.querySelector('#content').textContent;
fs.writeFileSync(new URL(role+'-'+tab+'.html',directory),'<!DOCTYPE html>'+clone.outerHTML);
}assert.deepEqual(x.errors,[]);}finally{x.close();}}
fs.writeFileSync(new URL('inventory.json',directory),JSON.stringify(inventory,null,2));console.log('Employee and admin snapshots validated.');
