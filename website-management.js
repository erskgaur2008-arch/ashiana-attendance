/* Admin-only manager for public Ashiana Attendance website content. */
(()=>{"use strict";
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const getClient=()=>window.__ashianaMainSupabaseClient||window.supabaseClient||window.mainClient||(typeof window.__ashianaGetMainSupabaseClient==="function"?window.__ashianaGetMainSupabaseClient():null);
let editingId="";
async function api(action,extra={}){const c=await getClient();if(!c?.functions?.invoke)throw Error("Application connection is not ready.");const {data,error}=await c.functions.invoke("public-website",{body:{action,...extra}});if(error)throw Error(data?.error||error.message||"Website management request failed.");if(data?.error)throw Error(data.error);return data||{};}
function localDate(value){if(!value)return "";const d=new Date(value);return Number.isNaN(d.valueOf())?"":new Date(d.valueOf()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
function ensure(){
 if($("public-website-manager"))return;
 const modal=document.createElement("div");modal.id="public-website-manager";modal.className="fixed inset-0 z-[245] hidden overflow-y-auto bg-slate-950/60 p-3 sm:p-6";
 modal.innerHTML='<div class="max-w-5xl mx-auto my-4 bg-slate-50 rounded-2xl shadow-2xl overflow-hidden"><header class="sticky top-0 z-10 bg-white border-b p-4 flex items-center justify-between gap-3"><div><p class="text-[10px] uppercase tracking-widest font-extrabold text-emerald-700">Public website</p><h2 class="text-lg font-extrabold text-slate-900">Website Content Manager</h2><p class="text-xs text-slate-500">Manage public circulars and announcements. Admission enquiries appear in the existing Admission Leads page.</p></div><button type="button" id="pwm-close" class="rounded-xl bg-slate-100 px-4 py-2 text-sm font-bold">Close ✕</button></header><div class="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-4 p-4"><section class="bg-white border rounded-2xl p-4"><h3 class="font-extrabold text-slate-900">Create / edit circular</h3><form id="pwm-form" class="mt-3 space-y-3"><input id="pwm-title" required maxlength="180" placeholder="Circular title" class="w-full rounded-xl border p-3 text-sm"><input id="pwm-summary" maxlength="500" placeholder="Short summary (optional)" class="w-full rounded-xl border p-3 text-sm"><textarea id="pwm-body" required maxlength="12000" rows="7" placeholder="Circular details" class="w-full rounded-xl border p-3 text-sm"></textarea><label class="block text-xs font-bold">Publish from<input id="pwm-published" type="datetime-local" required class="mt-1 w-full rounded-xl border p-3 text-sm"></label><label class="block text-xs font-bold">Expiry (optional)<input id="pwm-expires" type="datetime-local" class="mt-1 w-full rounded-xl border p-3 text-sm"></label><label class="block text-xs font-bold">Status<select id="pwm-status" class="mt-1 w-full rounded-xl border p-3 text-sm"><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="ARCHIVED">Archived</option></select></label><div class="flex gap-2"><button class="rounded-xl bg-emerald-800 text-white px-4 py-3 text-xs font-extrabold" type="submit">Save circular</button><button class="rounded-xl border px-4 py-3 text-xs font-bold" id="pwm-reset" type="button">New circular</button></div><p id="pwm-status-message" class="text-xs text-slate-500" role="status" aria-live="polite"></p></form></section><section class="bg-white border rounded-2xl p-4"><div class="flex items-center justify-between gap-2"><h3 class="font-extrabold text-slate-900">Website circulars</h3><button id="pwm-refresh" type="button" class="text-xs font-bold text-emerald-800">Refresh</button></div><div id="pwm-list" class="mt-3 space-y-2 text-xs text-slate-500">Loading circulars…</div><div class="mt-4 rounded-xl bg-amber-50 p-3 text-[11px] text-amber-900">Only published circulars within their publication and expiry dates appear on the public website. Student-specific notices remain inside authenticated portals.</div></section></div></div>';
 document.body.appendChild(modal);
 $("pwm-close").onclick=close;
 modal.addEventListener("click",e=>{if(e.target===modal)close();});
 $("pwm-reset").onclick=reset;
 $("pwm-refresh").onclick=load;
 $("pwm-form").addEventListener("submit",save);
}
function close(){const modal=$("public-website-manager");modal?.classList.add("hidden");}
function reset(){editingId="";$("pwm-form").reset();$("pwm-published").value=localDate(new Date().toISOString());$("pwm-status-message").textContent="New circular. Save as draft or publish when ready.";}
async function load(){
 const host=$("pwm-list");host.textContent="Loading circulars…";
 try{const d=await api("admin-list");const rows=d.circulars||[];host.innerHTML=rows.map(x=>'<article class="rounded-xl border border-slate-200 p-3"><div class="flex items-start justify-between gap-2"><div class="min-w-0"><b class="text-slate-900">'+esc(x.title)+'</b><p class="mt-1 text-[10px] text-slate-500">'+esc(x.status)+' · '+esc(new Date(x.published_at).toLocaleString())+'</p><p class="mt-2 text-xs text-slate-600">'+esc(x.summary||x.body.slice(0,180))+'</p></div><div class="flex gap-2 shrink-0"><button type="button" data-edit-circular="'+esc(x.id)+'" class="text-emerald-800 font-bold">Edit</button><button type="button" data-delete-circular="'+esc(x.id)+'" class="text-rose-700 font-bold">Delete</button></div></div></article>').join("")||'<p class="rounded-xl bg-slate-50 p-4">No circulars yet.</p>';
 host.querySelectorAll("[data-edit-circular]").forEach(b=>b.onclick=()=>{const x=rows.find(r=>r.id===b.dataset.editCircular);if(!x)return;editingId=x.id;$("pwm-title").value=x.title;$("pwm-summary").value=x.summary||"";$("pwm-body").value=x.body;$("pwm-published").value=localDate(x.published_at);$("pwm-expires").value=localDate(x.expires_at);$("pwm-status").value=x.status;$("pwm-status-message").textContent="Editing selected circular.";});
 host.querySelectorAll("[data-delete-circular]").forEach(b=>b.onclick=async()=>{const x=rows.find(r=>r.id===b.dataset.deleteCircular);if(!x||!confirm("Delete this circular from the website?"))return;try{await api("delete-circular",{id:x.id});if(editingId===x.id)reset();await load();}catch(e){host.textContent=e.message||"Could not delete circular.";}}); 
 }catch(e){host.textContent=e.message||"Could not load circulars.";}
}
async function save(event){event.preventDefault();const msg=$("pwm-status-message");const published=new Date($("pwm-published").value),expires=$("pwm-expires").value?new Date($("pwm-expires").value):null;if(Number.isNaN(published.valueOf())||(expires&&Number.isNaN(expires.valueOf()))||(expires&&expires<=published)){msg.textContent="Check the publication and expiry dates.";return;}
 try{msg.textContent="Saving…";await api("save-circular",{id:editingId||undefined,title:$("pwm-title").value,summary:$("pwm-summary").value,body:$("pwm-body").value,status:$("pwm-status").value,published_at:published.toISOString(),expires_at:expires?expires.toISOString():""});msg.textContent="Circular saved.";editingId="";await load();}catch(e){msg.textContent=e.message||"Could not save circular.";}
}
function install(){
 const portal=$("admin-portal-view"),gallery=$("admin-nav-event-gallery"),links=gallery?.parentElement;
 if(!portal||!links||$("admin-nav-website-manager"))return;
 const b=document.createElement("button");b.type="button";b.id="admin-nav-website-manager";b.title="Manage public website circulars and announcements";b.innerHTML='<i data-lucide="globe"></i><span>Public Website Manager</span>';
 b.addEventListener("click",window.openPublicWebsiteManager);if(gallery)gallery.insertAdjacentElement("afterend",b);else links.appendChild(b);
 if(window.lucide)window.lucide.createIcons();
}
window.openPublicWebsiteManager=async function(){ensure();const modal=$("public-website-manager");modal.classList.remove("hidden");reset();await load();};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",install);else install();
const observer=new MutationObserver(install);observer.observe(document.body,{childList:true,subtree:true});
})();