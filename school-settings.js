/* Ashiana global school identity and administrator settings. */
(function(){
'use strict';
const BUCKET='school-profile-assets';
const DEFAULTS={school_name:'Ashiana Public School',school_address:'Sector 46-A, Chandigarh',phone_number:'',email_address:'',tagline:'',affiliation_details:'',logo_path:null,academic_session_id:null};
let profile={...DEFAULTS},sessions=[],logoUrl='',loading=false,saving=false;
const $=id=>document.getElementById(id);
const esc=v=>String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
async function client(){if(window.__ashianaGetMainSupabaseClient)return window.__ashianaGetMainSupabaseClient();throw new Error('School settings database connection is not available.');}
function isAdmin(){return typeof currentAuthUser!=='undefined'&&currentAuthUser?.type==='ADMIN';}
function notify(message,type){if(window.showToast)window.showToast(message,type||'info');else alert(message);}
function sessionKey(label){const v=String(label||'').trim().replace(/[–—]/g,'-');const m=v.match(/^(\d{4})-(\d{2}|\d{4})$/);return m?m[1]+'-'+(m[2].length===2?m[2]:m[2].slice(2)):v;}
function ensureModal(){
 if($('admin-school-settings-modal'))return;
 const wrap=document.createElement('div');wrap.id='admin-school-settings-modal';wrap.className='hidden fixed inset-0 z-[10040] bg-slate-950/60 p-2 sm:p-5 overflow-y-auto';
 wrap.innerHTML=`
 <section class="mx-auto my-2 sm:my-6 w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl">
  <header class="flex items-center justify-between gap-3 bg-emerald-950 px-4 py-4 text-white sm:px-6">
   <div><p class="text-[10px] font-bold uppercase tracking-[.18em] text-emerald-200">Administrator</p><h2 class="text-lg font-extrabold sm:text-xl">School Settings</h2><p class="mt-1 text-xs text-emerald-100">Manage the official identity used across Ashiana Attendance.</p></div>
   <button type="button" id="school-settings-close" class="rounded-xl bg-white/10 px-3 py-2 text-sm font-bold">Back</button>
  </header>
  <form id="school-settings-form" class="space-y-4 p-4 sm:p-6">
   <div class="flex flex-col items-center gap-3 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4 sm:flex-row">
    <div class="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-emerald-200 bg-white"><img id="school-settings-logo-preview" src="./logo%202.png" alt="School logo preview" class="h-full w-full object-contain"></div>
    <div class="w-full"><label class="block text-sm font-bold text-slate-800">School logo</label><p class="mt-1 text-xs text-slate-500">PNG, JPG, WEBP or SVG · maximum 5 MB. Used in shared app headers and school documents.</p><input id="school-settings-logo" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" class="mt-2 block w-full text-xs"><button type="button" id="school-settings-remove-logo" class="mt-2 text-xs font-bold text-rose-700">Use default school logo</button></div>
   </div>
   <section class="rounded-2xl border border-violet-200 bg-violet-50/70 p-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
     <div class="min-w-0 flex-1">
      <p class="text-[10px] font-black uppercase tracking-[.16em] text-violet-700">Staff attendance security</p>
      <h3 class="mt-1 text-sm font-extrabold text-slate-900">Biometric Attendance Control</h3>
      <p class="mt-1 text-xs leading-relaxed text-slate-600">When enabled, all staff must register a secure device passkey on Android or a supported web browser. The device will request fingerprint, face, or screen-lock verification before attendance. When disabled, staff use their Employee ID and 4-digit PIN.</p>
     </div>
     <span id="school-biometric-policy-badge" class="shrink-0 rounded-full bg-slate-200 px-3 py-1 text-[10px] font-extrabold text-slate-700">Loading…</span>
    </div>
    <div class="mt-3 flex flex-wrap items-center gap-2">
     <button type="button" id="school-biometric-policy-toggle" disabled class="rounded-xl bg-violet-800 px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-50">Loading biometric setting…</button>
     <span id="school-biometric-policy-status" class="text-[10px] text-slate-600" role="status" aria-live="polite">Reading the current school-wide policy…</span>
    </div>
    <p class="mt-2 text-[10px] leading-relaxed text-violet-900">Disabling this option does not delete employees’ registered biometric credentials. Re-enabling it requires staff to verify with their registered device biometric again.</p>
   </section>
   <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
    <label class="block text-xs font-bold text-slate-700 sm:col-span-2">School name<input id="school-settings-name" required maxlength="120" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm font-semibold" placeholder="Ashiana Public School"></label>
    <label class="block text-xs font-bold text-slate-700 sm:col-span-2">School address<textarea id="school-settings-address" required maxlength="300" rows="2" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="Full school address"></textarea></label>
    <label class="block text-xs font-bold text-slate-700">Phone number<input id="school-settings-phone" type="tel" maxlength="30" inputmode="tel" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="School contact number"></label>
    <label class="block text-xs font-bold text-slate-700">Email address<input id="school-settings-email" type="email" maxlength="160" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="office@school.in"></label>
    <label class="block text-xs font-bold text-slate-700 sm:col-span-2">Affiliation details<input id="school-settings-affiliation" maxlength="180" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="Affiliated to CBSE | Affiliation No. 2630065"><span class="mt-1 block text-[10px] font-normal text-slate-500">Printed on student and staff ID cards.</span></label>
    <label class="block text-xs font-bold text-slate-700 sm:col-span-2">Academic session<select id="school-settings-session" required class="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm"><option value="">Loading academic sessions…</option></select><span class="mt-1 block text-[10px] font-normal text-slate-500">Uses an existing session configured in the school database.</span></label>
   </div>
   <p id="school-settings-status" class="rounded-xl bg-slate-50 p-3 text-xs text-slate-600" aria-live="polite">Changes are saved centrally and shared across supported app screens.</p>
   <div class="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end"><button type="button" id="school-settings-cancel" class="rounded-xl border border-slate-300 px-5 py-3 text-sm font-bold text-slate-700">Cancel</button><button id="school-settings-save" type="submit" class="rounded-xl bg-emerald-800 px-6 py-3 text-sm font-extrabold text-white">Save School Settings</button></div>
  </form>
 </section>`;
 document.body.appendChild(wrap);
 $('school-settings-close').onclick=window.closeSchoolSettings;
 $('school-settings-cancel').onclick=window.closeSchoolSettings;
 $('school-settings-remove-logo').onclick=()=>{profile.logo_path=null;logoUrl='';$('school-settings-logo-preview').src='./logo%202.png';};
 $('school-settings-logo').addEventListener('change',previewSelectedLogo);
 $('school-settings-form').addEventListener('submit',save);
 $('school-biometric-policy-toggle').addEventListener('click',toggleBiometricPolicy);
 wrap.addEventListener('click',e=>{if(e.target===wrap)window.closeSchoolSettings();});
}
function publicLogoUrl(c,row){if(!row?.logo_path)return '';let url=c.storage.from(BUCKET).getPublicUrl(row.logo_path).data.publicUrl;const stamp=row.updated_at?new Date(row.updated_at).getTime():Date.now();return url+(url.includes('?')?'&':'?')+'v='+encodeURIComponent(stamp);}
async function refreshProfileFromServer(){const c=await client();const r=await c.from('school_profile_settings').select('*').eq('school_code','ashiana').maybeSingle();if(r.error)throw r.error;if(r.data){profile={...DEFAULTS,...r.data};logoUrl=publicLogoUrl(c,r.data);const session=profile.academic_session_id?sessions.find(x=>x.id===profile.academic_session_id):null;if(session)profile.academic_session_label=session.label;applyEverywhere();}return {...profile,logo_url:logoUrl};}
window.refreshAshianaSchoolProfile=refreshProfileFromServer;
function status(message,error=false){const el=$('school-settings-status');if(!el)return;el.textContent=message;el.className='rounded-xl p-3 text-xs '+(error?'bg-rose-50 text-rose-800':'bg-emerald-50 text-emerald-800');}
function fill(){
 $('school-settings-name').value=profile.school_name||DEFAULTS.school_name;
 $('school-settings-address').value=profile.school_address||DEFAULTS.school_address;
 $('school-settings-phone').value=profile.phone_number||'';
 $('school-settings-email').value=profile.email_address||'';
 $('school-settings-affiliation').value=profile.affiliation_details||'';
 const sel=$('school-settings-session');sel.innerHTML='<option value="">Select academic session</option>'+sessions.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.label)+(x.is_active?' · Active':'')+'</option>').join('');
 sel.value=profile.academic_session_id||sessions.find(x=>x.is_active)?.id||sessions[0]?.id||'';
 $('school-settings-logo-preview').src=logoUrl||'./logo%202.png';
}
async function load(){
 if(loading)return;loading=true;status('Loading saved school settings…');
 try{
  const c=await client();
  const [p,s]=await Promise.all([
   c.from('school_profile_settings').select('*').eq('school_code','ashiana').maybeSingle(),
   c.from('academic_sessions').select('id,label,is_active').eq('school_code','ashiana').order('starts_on',{ascending:false})
  ]);
  if(p.error)throw p.error;if(s.error)throw s.error;
  profile={...DEFAULTS,...(p.data||{})};sessions=s.data||[];profile.academic_session_label=sessions.find(x=>x.id===profile.academic_session_id)?.label||sessions.find(x=>x.is_active)?.label||sessions[0]?.label||'';if(!profile.academic_session_id)profile.academic_session_id=sessions.find(x=>x.is_active)?.id||sessions[0]?.id||null;
  logoUrl=publicLogoUrl(c,profile);
  fill();applyEverywhere();status('Saved school profile loaded.');
  await loadBiometricPolicy();
 }catch(e){status(e.message||'Could not load school settings.',true);}
 finally{loading=false;}
}
function renderBiometricPolicy(enabled, message){
 const badge=$('school-biometric-policy-badge'),button=$('school-biometric-policy-toggle'),detail=$('school-biometric-policy-status');
 if(!badge||!button||!detail)return;
 const active=enabled===true;
 badge.textContent=active?'BIOMETRIC REQUIRED':'PIN ATTENDANCE';
 badge.className='shrink-0 rounded-full px-3 py-1 text-[10px] font-extrabold '+(active?'bg-emerald-100 text-emerald-800':'bg-slate-200 text-slate-700');
 button.disabled=false;
 button.dataset.enabled=active?'true':'false';
 button.textContent=active?'Disable Biometric Attendance':'Enable Biometric Attendance';
 button.className='rounded-xl px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-50 '+(active?'bg-rose-700 hover:bg-rose-800':'bg-violet-800 hover:bg-violet-900');
 detail.textContent=message||(active?'Staff register a secure device passkey; Android Credential Manager or the browser requests the device biometric.':'Staff attendance uses Employee ID and 4-digit PIN.');
}
async function loadBiometricPolicy(){
 const button=$('school-biometric-policy-toggle'),badge=$('school-biometric-policy-badge'),detail=$('school-biometric-policy-status');
 if(button){button.disabled=true;button.textContent='Loading…';}
 try{
  const c=await client();
  const {data,error}=await c.functions.invoke('staff-passkeys',{body:{action:'admin-policy-status'}});
  if(error)throw new Error(data?.error||error.message||'Could not load biometric policy.');
  if(data?.error)throw new Error(data.error);
  renderBiometricPolicy(data?.enabled===true,data?.updated_at?'Last updated '+new Date(data.updated_at).toLocaleString():'School-wide setting loaded.');
 }catch(e){
  if(badge){badge.textContent='UNAVAILABLE';badge.className='shrink-0 rounded-full bg-rose-100 px-3 py-1 text-[10px] font-extrabold text-rose-800';}
  if(button){button.disabled=true;button.textContent='Setting unavailable';}
  if(detail)detail.textContent=e?.message||'Could not read the biometric setting.';
 }
}
async function toggleBiometricPolicy(){
 if(saving||!isAdmin())return;
 const button=$('school-biometric-policy-toggle');
 const current=button?.dataset.enabled==='true';
 const next=!current;
 const promptText=next
  ? 'Enable biometric attendance for the whole school? Staff will need to register a biometric passkey before they can mark attendance.'
  : 'Disable biometric attendance for the whole school? Staff will use their Employee ID and 4-digit PIN to mark attendance.';
 if(!confirm(promptText))return;
 if(button){button.disabled=true;button.textContent='Saving…';}
 try{
  const c=await client();
  const {data,error}=await c.functions.invoke('staff-passkeys',{body:{action:'admin-policy-update',enabled:next}});
  if(error)throw new Error(data?.error||error.message||'Could not save biometric policy.');
  if(data?.error)throw new Error(data.error);
  renderBiometricPolicy(data?.enabled===true,'Saved by '+(data?.updated_by||'administrator')+'.');
  notify(next?'Biometric attendance enabled for all staff.':'Biometric attendance disabled. Staff can use Employee ID and PIN.','success');
 }catch(e){
  if(button){button.disabled=false;button.textContent=current?'Disable Biometric Attendance':'Enable Biometric Attendance';}
  notify(e?.message||'Could not save biometric policy.','error');
 }
}
async function previewSelectedLogo(){
 const f=$('school-settings-logo').files?.[0];if(!f)return;
 if(!/^image\/(png|jpeg|webp|svg\+xml)$/.test(f.type)||f.size>5*1024*1024){$('school-settings-logo').value='';status('Choose a PNG, JPG, WEBP or SVG image smaller than 5 MB.',true);return;}
 $('school-settings-logo-preview').src=URL.createObjectURL(f);
}
async function save(e){
 e.preventDefault();if(saving||!isAdmin())return;
 const name=$('school-settings-name').value.trim(),address=$('school-settings-address').value.trim(),email=$('school-settings-email').value.trim();
 if(!name||!address){status('School name and address are required.',true);return;}
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){status('Enter a valid school email address.',true);return;}
 saving=true;const btn=$('school-settings-save');btn.disabled=true;btn.textContent='Saving…';
 try{
  const c=await client();let logoPath=profile.logo_path||null;const file=$('school-settings-logo').files?.[0];
  if(file){const ext=(file.name.split('.').pop()||'png').toLowerCase().replace(/[^a-z0-9]/g,'')||'png';logoPath='ashiana/profile/school-logo.'+ext;
   const up=await c.storage.from(BUCKET).upload(logoPath,file,{upsert:true,contentType:file.type,cacheControl:'3600'});if(up.error)throw up.error;}
  const sessionId=$('school-settings-session').value||null;
  const payload={school_code:'ashiana',school_name:name,school_address:address,phone_number:$('school-settings-phone').value.trim(),email_address:email,affiliation_details:$('school-settings-affiliation').value.trim(),logo_path:logoPath,academic_session_id:sessionId,updated_at:new Date().toISOString(),updated_by:String(currentAuthUser?.email||currentAuthUser?.id||'administrator')};
  const saved=await c.from('school_profile_settings').upsert(payload,{onConflict:'school_code'}).select('*').single();if(saved.error)throw saved.error;
  profile={...DEFAULTS,...saved.data};logoUrl=logoPath?c.storage.from(BUCKET).getPublicUrl(logoPath).data.publicUrl:'';
  // Keep the existing admit-card branding table in sync so exam documents use the canonical school identity.
  const admit=await c.from('school_admit_card_settings').upsert({school_code:'ashiana',school_name:name,school_address:address},{onConflict:'school_code'});
  if(admit.error)console.warn('Admit-card branding sync was not available:',admit.error.message);
  const selected=sessions.find(x=>x.id===sessionId);if(selected)syncAcademicSession(selected.label);
  applyEverywhere();fill();$('school-settings-logo').value='';status('School settings saved. Shared school identity updated.');
  notify('School settings saved successfully.','success');
 }catch(err){status(err.message||'Could not save school settings.',true);}
 finally{saving=false;btn.disabled=false;btn.textContent='Save School Settings';}
}
function syncAcademicSession(label){
 const key=sessionKey(label);
 try{localStorage.setItem('aps_admin_academic_session_v1',key);sessionStorage.setItem('aps_admin_academic_session_v1',key);}catch(_){}
 const display=String(label||key).replace(/-/g,'–');
 const current=$('admin-selected-academic-session');if(current)current.textContent=display;
 const login=$('admin-login-academic-session');if(login){let option=[...login.options].find(x=>x.value===key);if(!option){option=document.createElement('option');option.value=key;option.textContent=display+' · School setting';login.appendChild(option);}login.value=key;}
 window.dispatchEvent(new CustomEvent('ashiana:school-profile-updated',{detail:{...profile,academic_session_label:label}}));
}
function updateTextIdentity(root){
 const old=window.ASHIANA_SCHOOL_PROFILE||DEFAULTS;
 const pairs=[
  [old.school_name,profile.school_name],[DEFAULTS.school_name,profile.school_name],
  [old.school_address,profile.school_address],[DEFAULTS.school_address,profile.school_address],
  [old.phone_number,profile.phone_number],[old.email_address,profile.email_address]
 ].filter(x=>x[0]&&x[1]&&x[0]!==x[1]);
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
 while((node=walker.nextNode())){let value=node.nodeValue;for(const [from,to] of pairs)value=value.split(from).join(to);if(value!==node.nodeValue)node.nodeValue=value;}
}
function applyEverywhere(){
 updateTextIdentity(document);
 const map={name:profile.school_name,address:profile.school_address,phone:profile.phone_number,email:profile.email_address,tagline:'',affiliation:profile.affiliation_details,session:profile.academic_session_label||''};
 document.querySelectorAll('[data-school-setting]').forEach(el=>{
  const key=el.getAttribute('data-school-setting');if(key==='logo'){if(logoUrl)el.src=logoUrl;else if(!el.dataset.defaultSrc)el.src='./logo%202.png';}
  else if(Object.prototype.hasOwnProperty.call(map,key))el.textContent=map[key]||'';
 });
 document.querySelectorAll('img[data-school-setting="logo"]').forEach(img=>{img.alt=(profile.school_name||DEFAULTS.school_name)+' logo';});
 const meta=document.querySelector('meta[name="description"]');if(meta)meta.content=(profile.school_name||DEFAULTS.school_name)+' portal for attendance, school updates and student services.';
 document.querySelectorAll('[data-school-setting=phone]').forEach(el=>{if(profile.phone_number){el.textContent=profile.phone_number;if(el.tagName==='A')el.href='tel:'+profile.phone_number.replace(/[^+0-9]/g,'');}});document.querySelectorAll('[data-school-setting=email]').forEach(el=>{if(profile.email_address){el.textContent=profile.email_address;if(el.tagName==='A')el.href='mailto:'+profile.email_address;}});
 document.title=(profile.school_name||DEFAULTS.school_name)+' | Attendance & School Portal';
 window.ASHIANA_SCHOOL_PROFILE={...profile,logo_url:logoUrl,academic_session_label:profile.academic_session_label||''};
 window.dispatchEvent(new CustomEvent('ashiana:school-profile-updated',{detail:window.ASHIANA_SCHOOL_PROFILE}));
}
window.getAshianaSchoolProfile=()=>({...profile,logo_url:logoUrl});
window.openSchoolSettings=async function(){
 if(!isAdmin()&&!window.AshianaRolePermissions?.canOpenAdminPage?.('school-settings')){notify('Administrator access is required.','error');return;}
 ensureModal();const modal=$('admin-school-settings-modal');modal.classList.remove('hidden');
 if(window.showAdminUtilityPage)window.showAdminUtilityPage('school-settings',modal);
 await load();
};
window.closeSchoolSettings=function(){
 const modal=$('admin-school-settings-modal');if(!modal)return;
 modal.classList.add('hidden');if(window.hideAdminUtilityPage)window.hideAdminUtilityPage('school-settings',modal);
};
async function boot(){
 try{const c=await client();const r=await c.from('school_profile_settings').select('*').eq('school_code','ashiana').maybeSingle();if(r.error)throw r.error;
  if(r.data){profile={...DEFAULTS,...r.data};logoUrl=profile.logo_path?c.storage.from(BUCKET).getPublicUrl(profile.logo_path).data.publicUrl:'';const sess=profile.academic_session_id?await c.from('academic_sessions').select('id,label').eq('id',profile.academic_session_id).maybeSingle():{data:null};profile.academic_session_label=sess.data?.label||'';if(profile.academic_session_label)syncAcademicSession(profile.academic_session_label);applyEverywhere();}
 }catch(e){console.warn('School profile could not be loaded:',e.message);}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
if(typeof MutationObserver!=='undefined'){
 const observer=new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===Node.ELEMENT_NODE||node.nodeType===Node.TEXT_NODE)updateTextIdentity(node);});
 observer.observe(document.documentElement,{childList:true,subtree:true});
}
})();
