/* Ashiana global school identity and administrator settings. */
(function(){
'use strict';
const BUCKET='school-profile-assets';
const DEFAULTS={school_name:'Ashiana Public School',school_address:'Sector 46-A, Chandigarh',phone_number:'',email_address:'',website_url:'',tagline:'',affiliation_details:'',logo_path:null,academic_session_id:null,staff_geofence_enabled:true,staff_geofence_latitude:30.7044541,staff_geofence_longitude:76.7675926,staff_geofence_radius_m:50};
let profile={...DEFAULTS},sessions=[],logoUrl='',loading=false,saving=false,profileRefreshPromise=null,profileChannel=null,lastProfileRefresh=0,profileSyncStarted=false;
const PROFILE_CACHE_KEY='ashiana_school_profile_cache_v1';
const PROFILE_REFRESH_INTERVAL_MS=300000;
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
   <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
    <label class="block text-xs font-bold text-slate-700 sm:col-span-2">School name<input id="school-settings-name" required maxlength="120" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm font-semibold" placeholder="Ashiana Public School"></label>
    <label class="block text-xs font-bold text-slate-700 sm:col-span-2">School address<textarea id="school-settings-address" required maxlength="300" rows="2" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="Full school address"></textarea></label>
    <label class="block text-xs font-bold text-slate-700">Phone number<input id="school-settings-phone" type="tel" maxlength="30" inputmode="tel" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="School contact number"></label>
    <label class="block text-xs font-bold text-slate-700">Email address<input id="school-settings-email" type="email" maxlength="160" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="office@school.in"></label>
    <label class="block text-xs font-bold text-slate-700">School website<input id="school-settings-website" type="url" maxlength="240" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="https://www.school.in"></label>
    <label class="block text-xs font-bold text-slate-700 sm:col-span-2">School tagline<input id="school-settings-tagline" maxlength="180" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="School motto or tagline"></label>
    <label class="block text-xs font-bold text-slate-700 sm:col-span-2">Affiliation details<input id="school-settings-affiliation" maxlength="180" class="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="Affiliated to CBSE | Affiliation No. 2630065"><span class="mt-1 block text-[10px] font-normal text-slate-500">Printed on student and staff ID cards.</span></label>
    <label class="block text-xs font-bold text-slate-700 sm:col-span-2">Academic session<select id="school-settings-session" required class="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm"><option value="">Loading academic sessions…</option></select><span class="mt-1 block text-[10px] font-normal text-slate-500">Uses an existing session configured in the school database.</span></label>
   </div>
   <section class="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
     <div class="min-w-0"><h3 class="text-sm font-extrabold text-slate-900">Staff Biometric Verification</h3><p class="mt-1 text-xs leading-relaxed text-slate-600">Control whether staff can register or use biometric verification for attendance across the school. Staff ID + PIN attendance remains available when this is disabled. Existing biometric registrations are retained.</p><p id="school-biometric-policy-status" class="mt-2 text-xs font-semibold text-slate-600" aria-live="polite">Loading policy…</p></div>
     <div class="flex shrink-0 items-center gap-2"><button type="button" id="school-biometric-policy-toggle" disabled class="rounded-xl bg-slate-300 px-4 py-3 text-sm font-extrabold text-white">Loading…</button></div>
    </div>
   </section>
   <section class="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
    <div><h3 class="text-sm font-extrabold text-slate-900">Staff Geofence Control</h3><p class="mt-1 text-xs leading-relaxed text-slate-600">Set the campus location and permitted radius for staff attendance. This applies to both biometric and Staff ID + PIN attendance. Location validation is enforced by the server.</p></div>
    <label class="flex items-center justify-between gap-3 rounded-xl bg-white p-3"><span class="text-sm font-bold text-slate-800">Require staff to be inside campus</span><input id="school-geofence-enabled" type="checkbox" class="h-5 w-5 accent-emerald-700"></label>
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
     <label class="block text-xs font-bold text-slate-700">School latitude<input id="school-geofence-latitude" type="number" min="-90" max="90" step="0.0000001" required class="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm" inputmode="decimal"></label>
     <label class="block text-xs font-bold text-slate-700">School longitude<input id="school-geofence-longitude" type="number" min="-180" max="180" step="0.0000001" required class="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm" inputmode="decimal"></label>
     <label class="block text-xs font-bold text-slate-700 sm:col-span-2">Permitted radius (metres)<input id="school-geofence-radius" type="number" min="25" max="1000" step="5" required class="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm" inputmode="numeric"><span class="mt-1 block text-[10px] font-normal text-slate-500">Allowed range: 25–1,000 metres. GPS accuracy requirement remains 25 metres or better.</span></label>
    </div>
    <a id="school-geofence-map-link" href="https://www.google.com/maps" target="_blank" rel="noopener noreferrer" class="inline-flex rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-slate-700">Open school location in Google Maps</a>
    <p class="text-[10px] leading-relaxed text-slate-500">Copy the campus coordinates from Google Maps into the fields above. Saving applies the settings to all staff attendance methods. Changes are recorded in the security audit log.</p>
   </section>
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
 $('school-biometric-policy-toggle').addEventListener('click',toggleSchoolBiometricPolicy);
 ['school-geofence-latitude','school-geofence-longitude'].forEach(id=>$(id).addEventListener('input',updateGeofenceMapLink));
 wrap.addEventListener('click',e=>{if(e.target===wrap)window.closeSchoolSettings();});
}
function publicLogoUrl(c,row){
 if(!row?.logo_path)return '';
 const url=c.storage.from(BUCKET).getPublicUrl(row.logo_path).data.publicUrl;
 const stamp=row.updated_at?new Date(row.updated_at).getTime():String(row.logo_path);
 return url+(url.includes('?')?'&':'?')+'v='+encodeURIComponent(stamp);
}
function persistProfileCache(){
 try{const safe={};for(const key of ['school_name','school_address','phone_number','email_address','website_url','tagline','affiliation_details','logo_path','academic_session_id','updated_at'])safe[key]=profile[key]??DEFAULTS[key]??null;localStorage.setItem(PROFILE_CACHE_KEY,JSON.stringify({profile:safe,logo_url:logoUrl,cached_at:Date.now()}));}catch(_){}
}
function applyCachedProfile(value){
 if(!value||!value.profile||typeof value.profile!=='object')return false;
 profile={...DEFAULTS,...value.profile};
 logoUrl=String(value.logo_url||'');
 applyEverywhere();
 return true;
}
function restoreCachedProfile(){
 try{const raw=localStorage.getItem(PROFILE_CACHE_KEY);if(raw)return applyCachedProfile(JSON.parse(raw));}catch(_){}
 return false;
}
async function refreshProfileFromServer(options={}){
 if(profileRefreshPromise)return profileRefreshPromise;
 const force=options.force===true;
 if(!force&&Date.now()-lastProfileRefresh<15000)return {...profile,logo_url:logoUrl};
 profileRefreshPromise=(async()=>{
  const c=await client();
  const r=await c.from('school_public_profile').select('*').eq('school_code','ashiana').maybeSingle();
  if(r.error)throw r.error;
  if(r.data){
   profile={...DEFAULTS,...r.data};
   logoUrl=publicLogoUrl(c,r.data);
   const session=profile.academic_session_id?sessions.find(x=>x.id===profile.academic_session_id):null;
   if(session)profile.academic_session_label=session.label;
   else if(profile.academic_session_id){
    const sr=await c.from('academic_sessions').select('id,label').eq('id',profile.academic_session_id).maybeSingle();
    if(!sr.error&&sr.data)profile.academic_session_label=sr.data.label||'';
   }
   persistProfileCache();
   applyEverywhere();
  }
  lastProfileRefresh=Date.now();
  return {...profile,logo_url:logoUrl};
 })();
 try{return await profileRefreshPromise;}
 finally{profileRefreshPromise=null;}
}
window.refreshAshianaSchoolProfile=()=>refreshProfileFromServer({force:true});
function startProfileSynchronization(){
 if(profileSyncStarted)return;
 profileSyncStarted=true;
 const refresh=()=>{if(document.visibilityState==='hidden')return;refreshProfileFromServer({force:true}).catch(error=>console.warn('School profile refresh deferred:',error?.message||error));};
 window.addEventListener('focus',refresh);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh();});
 window.addEventListener('storage',event=>{
  if(event.key!==PROFILE_CACHE_KEY||!event.newValue)return;
  try{applyCachedProfile(JSON.parse(event.newValue));}catch(_){}
 });
 // Supabase Realtime provides near-immediate updates when the table is in the
 // project's Realtime publication. Focus refresh and polling remain fallbacks.
 client().then(c=>{
  if(typeof c.channel!=='function')return;
  profileChannel=c.channel('ashiana-school-profile-settings')
   .on('postgres_changes',{event:'*',schema:'public',table:'school_profile_settings',filter:'school_code=eq.ashiana'},()=>refresh())
   .subscribe();
 }).catch(error=>console.warn('School profile realtime subscription unavailable:',error?.message||error));
 window.setInterval(()=>{if(document.visibilityState==='visible')refresh();},PROFILE_REFRESH_INTERVAL_MS);
}
function status(message,error=false){const el=$('school-settings-status');if(!el)return;el.textContent=message;el.className='rounded-xl p-3 text-xs '+(error?'bg-rose-50 text-rose-800':'bg-emerald-50 text-emerald-800');}
function fill(){
 $('school-settings-name').value=profile.school_name||DEFAULTS.school_name;
 $('school-settings-address').value=profile.school_address||DEFAULTS.school_address;
 $('school-settings-phone').value=profile.phone_number||'';
 $('school-settings-email').value=profile.email_address||'';
 $('school-settings-website').value=profile.website_url||'';
 $('school-settings-tagline').value=profile.tagline||'';
 $('school-settings-affiliation').value=profile.affiliation_details||'';
 const sel=$('school-settings-session');sel.innerHTML='<option value="">Select academic session</option>'+sessions.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.label)+(x.is_active?' · Active':'')+'</option>').join('');
 sel.value=profile.academic_session_id||sessions.find(x=>x.is_active)?.id||sessions[0]?.id||'';
 $('school-settings-logo-preview').src=logoUrl||'./logo%202.png';
 $('school-geofence-enabled').checked=profile.staff_geofence_enabled!==false;
 $('school-geofence-latitude').value=String(profile.staff_geofence_latitude??DEFAULTS.staff_geofence_latitude);
 $('school-geofence-longitude').value=String(profile.staff_geofence_longitude??DEFAULTS.staff_geofence_longitude);
 $('school-geofence-radius').value=String(profile.staff_geofence_radius_m??DEFAULTS.staff_geofence_radius_m);
 updateGeofenceMapLink();
}
function updateGeofenceMapLink(){const lat=Number($('school-geofence-latitude')?.value),lon=Number($('school-geofence-longitude')?.value);const link=$('school-geofence-map-link');if(link&&Number.isFinite(lat)&&Number.isFinite(lon))link.href='https://www.google.com/maps?q='+encodeURIComponent(lat+','+lon);}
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
 }catch(e){status(e.message||'Could not load school settings.',true);}
 finally{loading=false;}
}
async function biometricPolicyRequest(action,extra={}){
 const c=await client();
 const result=await c.functions.invoke('staff-passkeys',{body:{role:'admin',action,...extra}});
 if(result.error){
  let message=result.data?.error||result.error.message||'Biometric policy request failed.';
  try{const payload=await result.error.context?.clone?.().json();message=payload?.error||payload?.message||message;}catch(_){}
  throw new Error(message);
 }
 if(result.data?.error)throw new Error(result.data.error);
 return result.data||{};
}
async function loadSchoolBiometricPolicy(){
 const button=$('school-biometric-policy-toggle'),label=$('school-biometric-policy-status');
 if(!button||!label)return;
 button.disabled=true;button.textContent='Loading…';label.textContent='Checking school-wide policy…';
 try{
  const policy=await biometricPolicyRequest('policy-status');
  const enabled=policy.enabled===true;
  button.dataset.enabled=enabled?'true':'false';
  button.textContent=enabled?'Disable Biometric':'Enable Biometric';
  button.className='rounded-xl px-4 py-3 text-sm font-extrabold text-white '+(enabled?'bg-rose-700':'bg-emerald-700');
  label.textContent=enabled?'Enabled school-wide · Staff biometric verification is allowed.':'Disabled school-wide · Staff must use Staff ID + PIN.';
  button.disabled=false;
 }catch(error){
  button.dataset.enabled='unknown';button.textContent='Unavailable';button.className='rounded-xl bg-slate-400 px-4 py-3 text-sm font-extrabold text-white';
  label.textContent='Could not load policy: '+(error.message||'Unknown error')+'. Biometric verification is protected by server-side policy checks.';
 }
}
async function toggleSchoolBiometricPolicy(){
 const button=$('school-biometric-policy-toggle');
 if(!button||button.disabled||!isAdmin())return;
 const current=button.dataset.enabled;
 if(current!=='true'&&current!=='false')return;
 const next=current!=='true';
 const message=next
  ?'Enable biometric verification for staff across the school?'
  :'Disable biometric verification for staff across the school? Staff ID + PIN will remain available. Existing biometric registrations will be retained.';
 if(!window.confirm(message))return;
 button.disabled=true;button.textContent='Saving…';
 try{
  await biometricPolicyRequest('policy-update',{enabled:next});
  notify(next?'Staff biometric verification enabled school-wide.':'Staff biometric verification disabled school-wide.','success');
  await loadSchoolBiometricPolicy();
 }catch(error){
  notify(error.message||'Could not update biometric policy.','error');
  await loadSchoolBiometricPolicy();
 }
}
async function previewSelectedLogo(){
 const f=$('school-settings-logo').files?.[0];if(!f)return;
 if(!/^image\/(png|jpeg|webp|svg\+xml)$/.test(f.type)||f.size>5*1024*1024){$('school-settings-logo').value='';status('Choose a PNG, JPG, WEBP or SVG image smaller than 5 MB.',true);return;}
 $('school-settings-logo-preview').src=URL.createObjectURL(f);
}
async function save(e){
 e.preventDefault();if(saving||!isAdmin())return;
 const name=$('school-settings-name').value.trim(),address=$('school-settings-address').value.trim(),email=$('school-settings-email').value.trim(),websiteInput=$('school-settings-website').value.trim();
 if(!name||!address){status('School name and address are required.',true);return;}
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){status('Enter a valid school email address.',true);return;}
 let websiteUrl='';if(websiteInput){try{const parsed=new URL(/^https?:\/\//i.test(websiteInput)?websiteInput:'https://'+websiteInput);if(parsed.protocol!=='https:')throw new Error();websiteUrl=parsed.href;}catch(_){status('Enter a valid secure school website address (HTTPS).',true);return;}}
 saving=true;const btn=$('school-settings-save');btn.disabled=true;btn.textContent='Saving…';
 try{
  const c=await client();let logoPath=profile.logo_path||null;const file=$('school-settings-logo').files?.[0];
  if(file){const ext=(file.name.split('.').pop()||'png').toLowerCase().replace(/[^a-z0-9]/g,'')||'png';logoPath='ashiana/profile/school-logo.'+ext;
   const up=await c.storage.from(BUCKET).upload(logoPath,file,{upsert:true,contentType:file.type,cacheControl:'3600'});if(up.error)throw up.error;}
  const sessionId=$('school-settings-session').value||null;
  const geoLat=Number($('school-geofence-latitude').value),geoLon=Number($('school-geofence-longitude').value),geoRadius=Number($('school-geofence-radius').value);
  if(!Number.isFinite(geoLat)||geoLat < -90||geoLat > 90||!Number.isFinite(geoLon)||geoLon < -180||geoLon > 180){status('Enter valid school GPS coordinates.',true);return;}
  if(!Number.isInteger(geoRadius)||geoRadius<25||geoRadius>1000){status('Geofence radius must be a whole number between 25 and 1,000 metres.',true);return;}
  const payload={school_code:'ashiana',school_name:name,school_address:address,phone_number:$('school-settings-phone').value.trim(),email_address:email,website_url:websiteUrl,tagline:$('school-settings-tagline').value.trim(),affiliation_details:$('school-settings-affiliation').value.trim(),logo_path:logoPath,academic_session_id:sessionId,staff_geofence_enabled:$('school-geofence-enabled').checked,staff_geofence_latitude:geoLat,staff_geofence_longitude:geoLon,staff_geofence_radius_m:geoRadius,updated_at:new Date().toISOString(),updated_by:String(currentAuthUser?.email||currentAuthUser?.id||'administrator')};
  let saved=await c.from('school_profile_settings').upsert(payload,{onConflict:'school_code'}).select('*').single();
  let websiteMigrationPending=false;
  if(saved.error&&/website_url|column .* does not exist|schema cache/i.test(String(saved.error.message||''))){
   const legacyPayload={...payload};delete legacyPayload.website_url;
   saved=await c.from('school_profile_settings').upsert(legacyPayload,{onConflict:'school_code'}).select('*').single();
   websiteMigrationPending=true;
  }
  if(saved.error)throw saved.error;
  profile={...DEFAULTS,...saved.data};
  if(websiteMigrationPending)profile.website_url='';
  logoUrl=publicLogoUrl(c,saved.data);profile.academic_session_label=sessions.find(x=>x.id===sessionId)?.label||'';persistProfileCache();
  // Keep the existing admit-card branding table in sync so exam documents use the canonical school identity.
  const admit=await c.from('school_admit_card_settings').upsert({school_code:'ashiana',school_name:name,school_address:address},{onConflict:'school_code'});
  if(admit.error)console.warn('Admit-card branding sync was not available:',admit.error.message);
  const selected=sessions.find(x=>x.id===sessionId);if(selected)syncAcademicSession(selected.label);
  applyEverywhere();fill();$('school-settings-logo').value='';status(websiteMigrationPending?'School settings saved, but the website field is waiting for the new database migration. Other school details are synchronized.':'School settings saved. Shared school identity updated.');
  notify(websiteMigrationPending?'School details saved. Apply the school website migration to enable website updates.':'School settings saved successfully.','success');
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
function replaceInsensitive(value,from,to){
 const source=String(value==null?'':value),needle=String(from||'');
 if(!needle||to===null||to===undefined)return source;
 const lower=source.toLowerCase(),target=needle.toLowerCase();let out='',cursor=0,at;
 while((at=lower.indexOf(target,cursor))!==-1){out+=source.slice(cursor,at)+String(to);cursor=at+needle.length;}
 return out+source.slice(cursor);
}
function replaceIdentityText(value){
 let result=String(value==null?'':value);
 const current=window.ASHIANA_SCHOOL_PROFILE||DEFAULTS;
 const name=String(profile.school_name||DEFAULTS.school_name).trim();
 const address=String(profile.school_address||DEFAULTS.school_address).trim();
 const pairs=[
  [current.school_name,name],[DEFAULTS.school_name,name],['ASHIANA PUBLIC SCHOOL',name],
  ['Sector 46-A, Chandigarh (U.T.)',address],[current.school_address,address],[DEFAULTS.school_address,address],
  ['SECTOR 46-A, CHANDIGARH',address],
  [current.phone_number,profile.phone_number],[current.email_address,profile.email_address],[current.website_url,profile.website_url],
  ['ashianapublicschool@gmail.com',profile.email_address],['+91-9872500460',profile.phone_number],['9872500460',profile.phone_number],['ashianapublicschool.com',profile.website_url]
 ];
 pairs.push(['Affiliated to CBSE, Affiliation No. 2630065',profile.affiliation_details||'']);pairs.push(['Official CBSE Affiliation',profile.affiliation_details||'']);
 for(const pair of pairs)if(pair[0]&&pair[1]!==null&&pair[1]!==undefined&&String(pair[0]).trim()!==String(pair[1]).trim())result=replaceInsensitive(result,pair[0],pair[1]);
 result=replaceInsensitive(result,'Ashiana Faculty Attendance',name+' Attendance');
 result=replaceInsensitive(result,'Ashiana Attendance',name+' Attendance');
 return result;
}
function nameForBranding(){return String(profile.school_name||DEFAULTS.school_name);}
function updateTextIdentity(root){
 if(!root)return;
 const skip=node=>node&&node.nodeType===Node.ELEMENT_NODE&&/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(node.tagName);
 const updateText=node=>{
  if(node&&node.nodeType===Node.TEXT_NODE&&!skip(node.parentElement)){
   const next=replaceIdentityText(node.nodeValue);if(next!==node.nodeValue)node.nodeValue=next;
  }
 };
 if(root.nodeType===Node.TEXT_NODE){updateText(root);return;}
 if(root.nodeType!==Node.ELEMENT_NODE&&root!==document)return;
 const updateElement=el=>{
  if(!el||el.nodeType!==Node.ELEMENT_NODE||skip(el))return;
  for(const attr of ['alt','title','aria-label','placeholder'])if(el.hasAttribute(attr)){
   const old=el.getAttribute(attr),next=replaceIdentityText(old);if(next!==old)el.setAttribute(attr,next);
  }
  if(el.matches('img')&&(el.matches('[data-school-setting="logo"]')||/school.{0,20}logo|logo.{0,20}school/i.test(el.alt||'')||/(^|\/)logo(%20| )?2\.png([?#]|$)|report-card-school-logo\.png/i.test(el.getAttribute('src')||''))){
   el.src=logoUrl||el.dataset.defaultSrc||'./logo%202.png';el.alt=nameForBranding()+' logo';
  }
 };
 if(root.nodeType===Node.ELEMENT_NODE)updateElement(root);
 if(root.querySelectorAll)root.querySelectorAll('img,[title],[aria-label],[placeholder],[alt]').forEach(updateElement);
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
 while((node=walker.nextNode()))updateText(node);
}
window.applyAshianaSchoolBranding=function(root){updateTextIdentity(root||document);};
function applyEverywhere(){
 updateTextIdentity(document);
 document.querySelectorAll('img,[title],[aria-label],[placeholder],[alt]').forEach(updateTextIdentity);
 const map={name:profile.school_name,address:profile.school_address,phone:profile.phone_number,email:profile.email_address,website:profile.website_url,tagline:profile.tagline,affiliation:profile.affiliation_details,session:profile.academic_session_label||''};
 document.querySelectorAll('[data-school-setting]').forEach(el=>{
  const key=el.getAttribute('data-school-setting');if(key==='logo'){if(logoUrl)el.src=logoUrl;else if(!el.dataset.defaultSrc)el.src='./logo%202.png';}
  else if(Object.prototype.hasOwnProperty.call(map,key))el.textContent=map[key]||'';
 });
 document.querySelectorAll('img[data-school-setting="logo"]').forEach(img=>{img.alt=(profile.school_name||DEFAULTS.school_name)+' logo';});
 const meta=document.querySelector('meta[name="description"]');if(meta)meta.content=(profile.school_name||DEFAULTS.school_name)+' portal for attendance, school updates and student services.';
 const appTitle=document.querySelector('meta[name="apple-mobile-web-app-title"]');if(appTitle)appTitle.content=(profile.school_name||DEFAULTS.school_name)+' Attendance';
 document.querySelectorAll('[data-school-setting=phone]').forEach(el=>{el.textContent=profile.phone_number||'';if(el.tagName==='A'){if(profile.phone_number)el.href='tel:'+profile.phone_number.replace(/[^+0-9]/g,'');else el.removeAttribute('href');}});document.querySelectorAll('[data-school-setting=email]').forEach(el=>{el.textContent=profile.email_address||'';if(el.tagName==='A'){if(profile.email_address)el.href='mailto:'+profile.email_address;else el.removeAttribute('href');}});
 document.querySelectorAll('[data-school-setting=website]').forEach(el=>{el.textContent=profile.website_url||'';if(el.tagName==='A'){if(profile.website_url)el.href=profile.website_url;else el.removeAttribute('href');}});
 document.title=(profile.school_name||DEFAULTS.school_name)+' | Attendance & School Portal';
 window.ASHIANA_SCHOOL_PROFILE={...profile,logo_url:logoUrl,academic_session_label:profile.academic_session_label||''};
 window.dispatchEvent(new CustomEvent('ashiana:school-profile-updated',{detail:window.ASHIANA_SCHOOL_PROFILE}));
}
window.getAshianaSchoolProfile=()=>({...profile,logo_url:logoUrl});
window.openSchoolSettings=async function(){
 if(!isAdmin()&&!window.AshianaRolePermissions?.canOpenAdminPage?.('school-settings')){notify('Administrator access is required.','error');return;}
 ensureModal();const modal=$('admin-school-settings-modal');modal.classList.remove('hidden');
 if(window.showAdminUtilityPage)window.showAdminUtilityPage('school-settings',modal);
 await Promise.all([load(),loadSchoolBiometricPolicy()]);
};
window.closeSchoolSettings=function(){
 const modal=$('admin-school-settings-modal');if(!modal)return;
 modal.classList.add('hidden');if(window.hideAdminUtilityPage)window.hideAdminUtilityPage('school-settings',modal);
};
async function boot(){
 restoreCachedProfile();
 try{
  const fresh=await refreshProfileFromServer({force:true});
  if(fresh.academic_session_label)syncAcademicSession(fresh.academic_session_label);
 }catch(e){console.warn('School profile could not be loaded; cached school identity will be used when available:',e.message);}
 startProfileSynchronization();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
if(typeof MutationObserver!=='undefined'){
 // Batch school-branding updates to one animation frame. Large dashboard
 // renders can insert hundreds of nodes at once; processing every record
 // synchronously repeatedly walks newly-created subtrees.
 const pendingIdentityNodes=new Set();
 let identityUpdateQueued=false;
 const flushIdentityUpdates=()=>{
  identityUpdateQueued=false;
  const nodes=Array.from(pendingIdentityNodes);pendingIdentityNodes.clear();
  nodes.forEach(node=>{if(node&&node.isConnected)updateTextIdentity(node);});
 };
 const scheduleIdentityUpdates=()=>{
  if(identityUpdateQueued)return;
  identityUpdateQueued=true;
  requestAnimationFrame(flushIdentityUpdates);
 };
 const observer=new MutationObserver(records=>{
  for(const record of records){
   if(record.type==='characterData')pendingIdentityNodes.add(record.target);
   for(const node of record.addedNodes||[])if(node.nodeType===Node.ELEMENT_NODE||node.nodeType===Node.TEXT_NODE)pendingIdentityNodes.add(node);
  }
  if(pendingIdentityNodes.size)scheduleIdentityUpdates();
 });
 observer.observe(document.documentElement,{childList:true,characterData:true,subtree:true});
}
})();
