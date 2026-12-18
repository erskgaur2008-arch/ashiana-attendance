/* Event Photo Gallery — UI is injected into existing Admin and Student portals. */
(()=>{"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const client=async()=>window.__ashianaMainSupabaseClient||window.supabaseClient||window.mainClient||(typeof window.__ashianaGetMainSupabaseClient==="function"?await window.__ashianaGetMainSupabaseClient():null);
async function api(action,extra={}){const c=await client();if(!c?.functions?.invoke)throw Error("Application connection is not ready.");const {data,error}=await c.functions.invoke("event-photo-gallery",{body:{action,...extra}});if(error)throw Error(data?.error||error.message||"Gallery request failed.");if(data?.error)throw Error(data.error);return data||{};}
function studentToken(){return String(sessionStorage.getItem("aps_student_session_token_v1")||localStorage.getItem("aps_student_session_token_v1")||"");}
function showMessage(host,msg,error=false){host.innerHTML='<div class="p-3 rounded-xl text-sm '+(error?'bg-rose-50 text-rose-800':'bg-emerald-50 text-emerald-800')+'">'+esc(msg)+'</div>';}
async function renderStudentGallery(host){showMessage(host,"Loading school event photos…");try{const data=await api("student-list",{student_session_token:studentToken()});if(!data.events?.length){showMessage(host,"No published event photos are available for your class yet.");return;}host.innerHTML=data.events.map(e=>'<article class="bg-white border border-orange-100 rounded-2xl p-4 mb-4"><div class="flex justify-between gap-2"><div><h4 class="font-extrabold text-slate-900">'+esc(e.title)+'</h4><p class="text-xs text-slate-500">'+esc(e.event_date)+'</p></div><span class="text-[10px] font-bold bg-orange-50 text-orange-700 rounded-full px-2 py-1 self-start">'+esc(e.photos.length)+' photos</span></div>'+(e.description?'<p class="text-sm text-slate-600 mt-2">'+esc(e.description)+'</p>':'')+'<div class="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3">'+e.photos.map(p=>'<button type="button" class="text-left" data-gallery-photo="'+esc(p.url)+'" data-gallery-caption="'+esc(p.caption)+'"><img loading="lazy" src="'+esc(p.url)+'" alt="'+esc(p.caption||e.title)+'" class="w-full aspect-square object-cover rounded-xl bg-slate-100"><span class="block text-[10px] text-slate-500 mt-1">'+esc(p.caption||"View photo")+'</span></button>').join("")+'</div></article>').join("");host.querySelectorAll("[data-gallery-photo]").forEach(b=>b.addEventListener("click",()=>{const w=document.createElement("div");w.className="fixed inset-0 z-[250] bg-black/90 flex flex-col items-center justify-center p-4";w.innerHTML='<button type="button" class="self-end text-white text-2xl p-3" aria-label="Close photo">×</button><img src="'+esc(b.dataset.galleryPhoto)+'" alt="'+esc(b.dataset.galleryCaption)+'" class="max-w-full max-h-[78vh] object-contain rounded-xl"><p class="text-white text-sm mt-3">'+esc(b.dataset.galleryCaption)+'</p>';w.addEventListener("click",()=>w.remove());document.body.appendChild(w);}));}catch(e){showMessage(host,e.message||"Unable to load event photos.",true);}}
function installStudent(){
 const portal=$("student-portal-view");if(!portal||$("student-event-gallery-button"))return;
 const grid=portal.querySelector(".grid.grid-cols-2");if(!grid)return;
 const b=document.createElement("button");b.id="student-event-gallery-button";b.type="button";b.dataset.roleModule="event-photos";b.className="p-4 rounded-2xl border border-orange-200 bg-orange-50 text-left";
 b.innerHTML='<i data-lucide="images" class="w-5 h-5 text-orange-700"></i><b class="block mt-2 text-sm">Event Photos</b><span class="text-[10px] text-slate-500">View published school galleries</span>';
 const applyPermission=()=>b.classList.toggle("hidden",window.AshianaRolePermissions?.canOpen?.("event-photos")!==true);
 window.addEventListener("ashiana-role-permissions-updated",applyPermission);applyPermission();
 b.addEventListener("click",async()=>{
  if(typeof window.studentDashboardSection==="function"){
   await window.studentDashboardSection("event-photos");
   const host=$("student-dashboard-panel-body");if(host)await renderStudentGallery(host);
  }else{
   const panel=$("student-dashboard-panel"),host=$("student-dashboard-panel-body");
   if(panel&&host){panel.classList.remove("hidden");await renderStudentGallery(host);}
  }
 });
 grid.appendChild(b);if(window.lucide)window.lucide.createIcons();
}
function syncAdminGalleryClassOptions(sel){
const target=$("epg-class"),section=$("epg-section");
if(!sel||!target)return;
const opts=Array.from(sel.options).filter(o=>o.value&&o.value!=="ALL");
const signature=opts.map(o=>o.value+"|"+o.textContent).join("~");
if(target.dataset.sourceSignature!==signature){
 const previous=target.value;
 target.replaceChildren(...opts.map(o=>{const n=document.createElement("option");n.value=o.value;n.textContent=o.textContent;return n;}));
 target.dataset.sourceSignature=signature;
 if(opts.some(o=>o.value===previous))target.value=previous;
}
const parts=(target.value||"").split("||");
if(section){
 const sections=opts.map(o=>o.value.split("||")).filter(p=>p.length>1&&p[0]===parts[0]&&p[1]);
 const sectionSignature=sections.map(p=>p[1]).join("|");
 if(section.dataset.sourceSignature!==sectionSignature){
  const old=section.value;
  section.replaceChildren(...sections.map(p=>{const n=document.createElement("option");n.value=p[1];n.textContent=p[1];return n;}));
  section.dataset.sourceSignature=sectionSignature;
  if(sections.some(p=>p[1]===old))section.value=old;
 }
}
}
function installAdmin(){const sel=$("admin-student-portal-class");if(!sel)return;if($("admin-event-gallery")){syncAdminGalleryClassOptions(sel);return;}const controls=sel.closest(".bg-white");if(!controls)return;const section=document.createElement("section");section.id="admin-event-gallery";section.className="bg-white rounded-2xl border border-orange-200 shadow-sm p-4 sm:p-5 mt-4";section.innerHTML='<div class="flex items-center justify-between gap-2"><div><h3 class="font-extrabold text-slate-900">Event Photo Gallery</h3><p class="text-xs text-slate-500">Share event photographs with all students or a selected class/section.</p></div><span class="text-xs font-bold text-orange-700">Photos</span></div><div class="grid gap-3 mt-4"><input id="epg-title" maxlength="180" class="w-full text-sm p-3 border rounded-xl" placeholder="Event name (e.g. Annual Function)"><input id="epg-date" type="date" class="w-full text-sm p-3 border rounded-xl"><textarea id="epg-description" maxlength="3000" rows="2" class="w-full text-sm p-3 border rounded-xl" placeholder="Event description (optional)"></textarea><label class="flex items-start gap-2 text-xs text-slate-700"><input id="epg-public-website" type="checkbox" class="mt-0.5 accent-emerald-700"><span><b>Also publish in public website gallery</b><small class="block text-slate-500">Only select this when the school has permission to publish identifiable student photos publicly.</small></span></label><select id="epg-audience" class="w-full text-sm p-3 border rounded-xl"><option value="ALL">All students</option><option value="CLASS">Selected class (all sections)</option><option value="SECTION">Selected class and section</option></select><div id="epg-class-wrap" class="hidden"><label class="text-xs font-bold">Class / Section</label><select id="epg-class" class="w-full text-sm p-3 border rounded-xl mt-1"></select></div><div id="epg-section-wrap" class="hidden"><label class="text-xs font-bold">Section</label><select id="epg-section" class="w-full text-sm p-3 border rounded-xl mt-1"></select></div><label class="text-xs font-bold">Event photographs (JPG, PNG, WebP; max 1 MB each)<input id="epg-files" type="file" accept="image/jpeg,image/png,image/webp" multiple class="block w-full text-xs mt-2"></label><button id="epg-publish" class="w-full rounded-xl bg-emerald-700 text-white font-extrabold p-3">Create & Publish Event</button><p id="epg-status" class="text-xs text-slate-500"></p></div><hr class="my-4"><div class="flex justify-between items-center"><h4 class="font-bold">Manage Events</h4><button id="epg-refresh" class="text-xs text-emerald-700 font-bold">Refresh</button></div><div id="epg-list" class="mt-3 space-y-3"></div>';
controls.insertAdjacentElement("afterend",section);
const classes=sel;const target=$("epg-class");syncAdminGalleryClassOptions(classes);
function parseTarget(){const v=target.value||"",p=v.split("||");return {cls:p[0]||"",sec:p[1]||""};}
$("epg-audience").addEventListener("change",()=>{const a=$("epg-audience").value;$("epg-class-wrap").classList.toggle("hidden",a==="ALL");$("epg-section-wrap").classList.toggle("hidden",a!=="SECTION");const current=parseTarget();$("epg-section").innerHTML=Array.from(classes.options).filter(o=>o.value!=="ALL").map(o=>o.value.split("||")).filter(p=>p[0]===current.cls).map(p=>'<option value="'+esc(p[1])+'">'+esc(p[1])+'</option>').join("");});
target.addEventListener("change",()=>{$("epg-audience").dispatchEvent(new Event("change"));});
async function refresh(){const list=$("epg-list");showMessage(list,"Loading events…");try{const d=await api("admin-list");list.innerHTML=(d.events||[]).map(e=>'<article class="border rounded-xl p-3"><div class="flex items-start justify-between gap-2"><div><b>'+esc(e.title)+'</b><p class="text-xs text-slate-500">'+esc(e.event_date)+' · '+esc(e.status)+' · '+esc(e.audience_type==='ALL'?'All students':e.class_name+(e.section?' / '+e.section:''))+'</p></div><div class="flex gap-2"><button data-toggle-event="'+esc(e.id)+'" data-status="'+esc(e.status)+'" class="text-xs text-emerald-700 font-bold">'+(e.status==="PUBLISHED"?"Unpublish":"Publish")+'</button><button data-del-event="'+esc(e.id)+'" class="text-xs text-rose-700 font-bold">Delete</button></div></div><label class="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-900 mt-3"><input type="checkbox" data-public-event="'+esc(e.id)+'" '+(e.public_website?"checked":"")+' class="mt-0.5 accent-emerald-700"><span><b>Visible on public website</b><small class="block">Confirm appropriate parent/guardian permission for all identifiable students in these photos.</small></span></label><div class="grid grid-cols-3 gap-2 mt-2">'+(e.photos||[]).map(p=>'<div><img src="'+esc(p.url||"")+'" alt="" class="w-full aspect-square object-cover rounded-lg"><button data-del-photo="'+esc(p.id)+'" class="text-[10px] text-rose-700">Remove photo</button></div>').join("")+'</div><label class="block text-xs mt-2">Add photos<input data-add-photos="'+esc(e.id)+'" type="file" accept="image/jpeg,image/png,image/webp" multiple class="block w-full text-xs mt-1"></label></article>').join("")||'<p class="text-xs text-slate-500">No events yet.</p>';
list.querySelectorAll("[data-del-event]").forEach(b=>b.onclick=async()=>{if(!confirm("Delete this event and its photos?"))return;await api("delete-event",{id:b.dataset.delEvent});await refresh();});
list.querySelectorAll("[data-toggle-event]").forEach(b=>b.onclick=async()=>{try{const current=(d.events||[]).find(e=>e.id===b.dataset.toggleEvent);if(!current)return;if(current.status!=="PUBLISHED"&&!current.photos?.length){alert("Add at least one photo before publishing this event.");return;}await api("update-event",{id:current.id,title:current.title,description:current.description||"",event_date:current.event_date,audience_type:current.audience_type,class_name:current.class_name||"",section:current.section||"",status:current.status==="PUBLISHED"?"DRAFT":"PUBLISHED",public_website:current.public_website===true});await refresh();}catch(err){alert(err.message||"Could not update event status.");}});
list.querySelectorAll("[data-del-photo]").forEach(b=>b.onclick=async()=>{await api("delete-photo",{id:b.dataset.delPhoto});await refresh();});list.querySelectorAll("[data-public-event]").forEach(box=>box.onchange=async()=>{const current=(d.events||[]).find(e=>e.id===box.dataset.publicEvent);if(!current)return;if(box.checked&&!confirm("Confirm the school has appropriate parent/guardian permission to publish identifiable student photographs from this event publicly?")){box.checked=false;return;}try{await api("update-event",{id:current.id,title:current.title,description:current.description||"",event_date:current.event_date,audience_type:current.audience_type,class_name:current.class_name||"",section:current.section||"",status:current.status,public_website:box.checked});await refresh();}catch(err){box.checked=!box.checked;alert(err.message||"Could not update public website visibility.");}});
list.querySelectorAll("[data-add-photos]").forEach(inp=>inp.onchange=async()=>{try{for(const f of inp.files){await upload(inp.dataset.addPhotos,f,"");}await refresh();}catch(err){alert(err.message);}});
}catch(e){showMessage(list,e.message,true);}}
async function upload(eventId,file,caption){if(file.size>1*1024*1024)throw Error(file.name+" exceeds 1 MB.");const allowed={"image/jpeg":{ext:[".jpg",".jpeg"],sig:[255,216,255]},"image/png":{ext:[".png"],sig:[137,80,78,71,13,10,26,10]},"image/webp":{ext:[".webp"],riff:true}};const kind=allowed[file.type];if(!kind)throw Error(file.name+": unsupported image type. Choose JPG, PNG or WebP.");const lower=file.name.toLowerCase();if(!kind.ext.some(ext=>lower.endsWith(ext)))throw Error(file.name+": file extension does not match its image type.");const head=new Uint8Array(await file.slice(0,12).arrayBuffer());if(kind.riff){if(String.fromCharCode(...head.slice(0,4))!=="RIFF"||String.fromCharCode(...head.slice(8,12))!=="WEBP")throw Error(file.name+": file content is not a valid WebP image.");}else if(!kind.sig.every((v,i)=>head[i]===v))throw Error(file.name+": file content does not match the selected image type.");const base64=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);});return api("upload-photo",{event_id:eventId,file_name:file.name,mime_type:file.type,base64,caption});}
$("epg-publish").onclick=async()=>{const status=$("epg-status"),a=$("epg-audience").value,t=parseTarget();if($("epg-public-website").checked&&!confirm("Confirm the school has appropriate parent/guardian permission to publish identifiable student photographs from this event on the public website?"))return;try{status.textContent="Saving event…";const d=await api("create-event",{title:$("epg-title").value,description:$("epg-description").value,event_date:$("epg-date").value,audience_type:a,class_name:a==="ALL"?"":t.cls,section:a==="SECTION"?$("epg-section").value:"",status:"DRAFT",public_website:$("epg-public-website").checked});const files=Array.from($("epg-files").files||[]);for(const f of files){status.textContent="Uploading "+f.name+"…";await upload(d.id,f,"");}if(files.length){await api("update-event",{id:d.id,title:$("epg-title").value,description:$("epg-description").value,event_date:$("epg-date").value,audience_type:a,class_name:a==="ALL"?"":t.cls,section:a==="SECTION"?$("epg-section").value:"",status:"PUBLISHED",public_website:$("epg-public-website").checked});}status.textContent=files.length?"Event published with photos.":"Event saved as draft; add photos before publishing.";await refresh();}catch(e){status.textContent=e.message||"Could not save event.";status.className="text-xs text-rose-700";}};
$("epg-refresh").onclick=refresh;refresh();}

function installAdminGalleryMenuPage(){
 const section=$("admin-event-gallery");
 const portal=$("admin-portal-view");
 const menuButton=$("admin-nav-event-gallery");
 if(!section||!portal||!menuButton||$("admin-event-gallery-overlay"))return;
 // Keep the gallery out of Student Portal Management from initial render onward.
 const placeholder=document.createComment("Event Photo Gallery is opened from Communications & Parents");
 if(section.parentNode)section.parentNode.insertBefore(placeholder,section);
 const overlay=document.createElement("div");
 overlay.id="admin-event-gallery-overlay";
 overlay.className="fixed inset-0 z-[240] hidden overflow-y-auto bg-slate-950/60 p-3 sm:p-6";
 overlay.innerHTML='<div class="max-w-4xl mx-auto my-4 bg-slate-50 rounded-2xl shadow-2xl overflow-hidden"><div class="sticky top-0 z-10 flex items-center justify-between gap-3 bg-white border-b px-4 py-3"><div><h2 class="font-extrabold text-slate-900">Event Photo Gallery</h2><p class="text-xs text-slate-500">Admin gallery management</p></div><button type="button" data-close-gallery class="rounded-xl px-4 py-2 bg-slate-100 text-slate-800 font-bold" aria-label="Close Event Photo Gallery">Close ✕</button></div><div data-gallery-modal-content class="p-3 sm:p-5"></div></div>';
 document.body.appendChild(overlay);
 const contentHost=overlay.querySelector("[data-gallery-modal-content]");
 // Move the existing manager once, preserving all existing event/photo handlers and state.
 contentHost.appendChild(section);
 section.classList.remove("mt-4");
 const close=()=>{overlay.classList.add("hidden");window.hideAdminUtilityPage?.("event-gallery",overlay);};
 window.openAdminEventPhotoGallery=function(){overlay.classList.remove("hidden");if(!window.showAdminUtilityPage?.("event-gallery",overlay))return;if(window.lucide)window.lucide.createIcons();};
 window.closeAdminEventPhotoGallery=close;
 overlay.querySelector("[data-close-gallery]").addEventListener("click",close);
 overlay.addEventListener("click",e=>{if(e.target===overlay)close();});
 if(window.lucide)window.lucide.createIcons();
}

function boot(){
 let queued=false;
 const run=()=>{queued=false;installStudent();installAdmin();installAdminGalleryMenuPage();};
 const schedule=()=>{if(queued)return;queued=true;window.requestAnimationFrame(run);};
 run();
 if(!window.MutationObserver)return;
 const observer=new MutationObserver(schedule);
 // Watch only the portal roots that host this feature. A document-wide
 // subtree observer reran all installers for every unrelated page mutation.
 observer.observe(document.body,{childList:true});
 ["admin-portal-view","student-portal-view"].forEach(id=>{
  const root=$(id);
  if(root)observer.observe(root,{childList:true,subtree:true});
 });
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
})();
