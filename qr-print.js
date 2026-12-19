/* QR se Print - Admin page: print counters (one per PC/printer), print queue and report. Opened from Communications & Parents. */
(()=>{"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const PROD="https://erskgaur2008-arch.github.io/ashiana-attendance/print.html";
// The native app runs on https://localhost, so always point QR codes at the public GitHub Pages page there.
const baseUrl=()=>/github\.io$/i.test(location.hostname)?new URL("./print.html",document.baseURI).href:PROD;
const counterUrl=id=>baseUrl()+"?c="+encodeURIComponent(id);
const client=async()=>window.__ashianaMainSupabaseClient||window.supabaseClient||window.mainClient||(typeof window.__ashianaGetMainSupabaseClient==="function"?await window.__ashianaGetMainSupabaseClient():null);
async function api(action,extra={}){
 const c=await client();if(!c?.functions?.invoke)throw Error("Application connection is not ready.");
 const {data,error}=await c.functions.invoke("qr-print",{body:{action,...extra}});
 if(error){let m=error.message;try{const j=await error.context?.json?.();if(j?.error)m=j.error;}catch(_){}throw Error(m||"Request failed.");}
 if(data?.error)throw Error(data.error);return data||{};
}
let qrLib=null,timer=null,tab="queue",stations=[],retention="DAYS_7",reportData=null,filterId="";
const newKeys={},qrOpen=new Set();
function loadQr(){
 if(typeof window.QRCode==="function")return Promise.resolve();
 if(!qrLib)qrLib=new Promise((res,rej)=>{const s=document.createElement("script");s.src=new URL("./assets/vendor/qrcode.min.js",document.baseURI).href;s.onload=res;s.onerror=()=>rej(Error("QR library could not be loaded."));document.head.appendChild(s);});
 return qrLib;
}
const kb=n=>n>=1048576?(n/1048576).toFixed(1)+" MB":Math.max(1,Math.round(n/1024))+" KB";
const dt=v=>v?new Date(v).toLocaleString("en-IN",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}):"—";
const STATUS={PENDING:["Pending","text-amber-700 bg-amber-50"],PRINTING:["Printing…","text-sky-700 bg-sky-50"],PRINTED:["Printed","text-emerald-700 bg-emerald-50"],FAILED:["Failed","text-rose-700 bg-rose-50"]};
const badge=s=>{const [t,c]=STATUS[s]||[s,"bg-slate-100"];return '<span class="text-[11px] font-bold rounded-full px-2 py-0.5 '+c+'">'+esc(t)+'</span>';};
const msg=(host,text,err)=>{host.innerHTML='<div class="p-3 rounded-xl text-sm '+(err?"bg-rose-50 text-rose-800":"bg-emerald-50 text-emerald-800")+'">'+esc(text)+'</div>';};
function csvCell(v){let t=String(v??"");if(/^[=+\-@\t\r]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';}
function downloadCsv(name,rows){
 const blob=new Blob(["\ufeff"+rows.map(r=>r.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function printPoster(st,host){
 const canvas=host.querySelector("canvas"),img=host.querySelector("img");
 const src=canvas?canvas.toDataURL("image/png"):(img?.src||"");
 if(!src)return;
 const w=window.open("","_blank");if(!w){alert("Pop-up blocked. Allow pop-ups to print the poster.");return;}
 w.document.open();
 w.document.write('<!DOCTYPE html><html><head><title>QR se Print</title><style>@page{size:A4;margin:0}body{font-family:Arial,sans-serif;text-align:center;margin:0;padding:25mm 15mm}h1{font-size:40px;margin:0 0 6px}h2{font-size:30px;margin:0 0 6px;color:#065f46}h3{font-size:24px;margin:0 0 18px;color:#334155}img{width:110mm;height:110mm}p{font-size:20px;margin:14px 0}</style></head><body><h1>Ashiana Public School</h1><h2>QR se Print</h2><h3>'+esc(st.name)+'</h3><img alt="Print QR code" src="'+esc(src)+'"><p><b>1.</b> Camera se QR scan karein &nbsp; <b>2.</b> File chunkar bhejein</p><p><b>3.</b> Is counter se apna print le lein</p></body></html>');
 w.document.close();
 const img2=w.document.querySelector("img");
 const go=()=>{w.focus();w.print();};
 if(img2.complete)go();else img2.onload=go;
}
async function openFile(job){
 const w=window.open("","_blank");
 try{
  const d=await api("signed-url",{id:job.id});
  if(!w){location.href=d.url;return;}
  if((d.mime_type||"").startsWith("image/")){
   w.document.open();w.document.write('<!DOCTYPE html><html><head><title>Print</title><style>@page{margin:8mm}body{margin:0}img{max-width:100%;max-height:100vh;display:block;margin:auto}</style></head><body><img alt="" id="i"></body></html>');w.document.close();
   const im=w.document.getElementById("i");im.onload=()=>{w.focus();w.print();};im.src=d.url;
  }else w.location.href=d.url;
 }catch(e){if(w)w.close();alert(e.message||"Could not open the file.");}
}

/* ---------- Queue ---------- */
function fillFilter(){
 const f=$("qrp-filter");if(!f)return;
 f.innerHTML='<option value="">All counters</option>'+stations.map(s=>'<option value="'+esc(s.id)+'"'+(s.id===filterId?" selected":"")+'>'+esc(s.name)+'</option>').join("");
}
async function loadQueue(quiet){
 const host=$("qrp-list");if(!host)return;
 if(!quiet)host.textContent="Loading print queue…";
 try{
  const {jobs:all}=await api("admin-list");
  const jobs=filterId?all.filter(j=>j.station_id===filterId):all;
  const pending=jobs.filter(j=>j.status==="PENDING").length,failed=jobs.filter(j=>j.status==="FAILED").length;
  $("qrp-count").textContent=[pending?pending+" pending":"",failed?failed+" failed":""].filter(Boolean).join(" · ")||"All clear";
  if(!jobs.length){host.innerHTML='<p class="text-xs text-slate-500">No print requests yet.</p>';return;}
  host.innerHTML=jobs.map(j=>{
   const st=stations.find(s=>s.id===j.station_id);
   const gone=!!j.file_deleted_at;
   const wait=j.status==="PENDING"&&!j.release&&st&&!st.auto_print;
   const movable=(j.status==="PENDING"||j.status==="FAILED")&&!gone&&stations.length>1;
   return '<article class="border rounded-xl p-3 bg-white" data-job="'+esc(j.id)+'"><div class="flex flex-wrap items-start justify-between gap-2"><div class="min-w-0"><b>'+esc(j.customer_name)+'</b>'+(j.phone?' <span class="text-xs text-slate-500">· '+esc(j.phone)+'</span>':'')+'<p class="text-sm break-words">'+esc(j.file_name)+' <span class="text-xs text-slate-500">('+esc(kb(j.byte_size))+')</span></p><p class="text-xs text-slate-600 mt-1">'+badge(j.status)+' 🖥 '+esc(j.station_name||"No counter")+' · '+esc(j.copies)+' copy · '+esc(j.paper)+' · '+(j.is_color?"Colour":"B&amp;W")+' · '+(j.is_duplex?"Both sides":"Single side")+(j.printer_name?' · 🖨️ '+esc(j.printer_name):'')+'</p>'
   +(wait?'<p class="text-xs text-amber-700 mt-1">Auto-print is off for this counter — press “Print now”.</p>':'')
   +(st&&!st.enabled&&j.status==="PENDING"?'<p class="text-xs text-amber-700 mt-1">This counter is switched off.</p>':'')
   +(!j.station_id?'<p class="text-xs text-amber-700 mt-1">This counter was removed — move the job to another counter.</p>':'')
   +(gone?'<p class="text-xs text-slate-500 mt-1">🗑 File deleted after printing</p>':'')+(j.error_message?'<p class="text-xs text-rose-700 mt-1">⚠ '+esc(j.error_message)+'</p>':'')+(j.note?'<p class="text-xs text-slate-600 mt-1">📝 '+esc(j.note)+'</p>':'')+'<p class="text-[10px] text-slate-400 mt-1">Sent '+esc(dt(j.created_at))+(j.printed_at?' · Printed '+esc(dt(j.printed_at)):'')+'</p></div><div class="flex gap-2 flex-wrap items-start">'
   +(j.status==="PENDING"&&!j.release&&j.station_id?'<button type="button" data-act="now" class="text-xs rounded-lg bg-emerald-700 text-white font-bold px-3 py-2">Print now</button>':'')
   +((j.status==="PRINTED"||j.status==="FAILED")&&!gone&&j.station_id?'<button type="button" data-act="again" class="text-xs rounded-lg bg-emerald-700 text-white font-bold px-3 py-2">Reprint</button>':'')
   +(gone?'':'<button type="button" data-act="open" class="text-xs rounded-lg border font-bold px-3 py-2">Open</button>')
   +(j.status==="PENDING"||j.status==="FAILED"?'<button type="button" data-act="done" class="text-xs rounded-lg border font-bold px-3 py-2">Mark printed</button>':'')
   +(movable?'<select data-act="move" class="text-xs rounded-lg border px-2 py-2" aria-label="Move to another counter"><option value="">Move to…</option>'+stations.filter(s=>s.id!==j.station_id).map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join("")+'</select>':'')
   +'<button type="button" data-act="del" class="text-xs rounded-lg border border-rose-200 text-rose-700 font-bold px-3 py-2">Delete</button></div></div></article>';
  }).join("");
  host.querySelectorAll("[data-job]").forEach(card=>{
   const job=jobs.find(j=>j.id===card.dataset.job);
   const on=(act,fn)=>{const b=card.querySelector('[data-act="'+act+'"]');if(b)b.onclick=fn;};
   const act=(action,confirmText)=>async()=>{if(confirmText&&!confirm(confirmText))return;try{await api(action,{id:job.id});await loadQueue(true);}catch(e){alert(e.message);}};
   on("open",()=>openFile(job));
   on("now",act("print-now"));
   on("again",act("reprint","Print this job again?"));
   on("done",act("mark-printed","Mark as printed without printing?"));
   on("del",act("delete-job","Delete this request and its file?"));
   const mv=card.querySelector('[data-act="move"]');
   if(mv)mv.onchange=async()=>{if(!mv.value)return;try{await api("move-job",{id:job.id,station_id:mv.value});await loadQueue(true);}catch(e){alert(e.message);mv.value="";}};
  });
 }catch(e){msg(host,e.message||"Could not load print queue.",true);}
}

/* ---------- Counters ---------- */
async function loadStations(){
 try{
  const [a,b]=await Promise.all([api("stations-list"),api("get-settings")]);
  stations=a.stations||[];retention=b.file_retention||"DAYS_7";
 }catch(e){const h=$("qrp-counters");if(h)msg(h,e.message,true);return false;}
 fillFilter();fillReportFilter();
 return true;
}
function stationStatus(s){
 if(!s.has_agent_key)return '<span class="text-slate-600">Not set up</span>';
 return s.agent_online?'<span class="text-emerald-700 font-bold">● Online</span>':'<span class="text-rose-700 font-bold">● Offline</span> <span class="text-xs text-slate-500">(last seen '+esc(dt(s.agent_last_seen))+')</span>';
}
function renderCounters(){
 const host=$("qrp-counters");if(!host)return;
 const cards=stations.map(s=>{
  const k=newKeys[s.id];
  return '<article class="border rounded-2xl p-3 space-y-3 '+(s.enabled?'bg-white':'bg-slate-50 opacity-90')+'" data-st="'+esc(s.id)+'">'
  +'<div class="flex flex-wrap items-center justify-between gap-2"><div class="flex items-center gap-2 min-w-0"><input data-f="name" maxlength="60" class="text-sm font-bold p-2 border rounded-lg min-w-0" value="'+esc(s.name)+'" aria-label="Counter name"><span class="text-xs">'+stationStatus(s)+'</span></div><span class="text-xs text-slate-500">'+(s.open_jobs?esc(s.open_jobs)+' open job'+(s.open_jobs>1?"s":""):"No open jobs")+'</span></div>'
  +(k?'<div class="p-3 rounded-xl text-sm bg-amber-50 text-amber-900 border border-amber-200"><b>New agent key for “'+esc(s.name)+'” — copy it now. It is shown only once.</b><input data-f="keyval" readonly class="w-full text-xs p-2 border rounded-lg mt-2 font-mono bg-white" value="'+esc(k)+'"><div class="flex gap-2 mt-2"><button type="button" data-a="keycopy" class="text-xs rounded-lg bg-amber-700 text-white font-bold px-3 py-2">Copy key</button><button type="button" data-a="keyhide" class="text-xs rounded-lg border font-bold px-3 py-2">I have saved it — hide</button></div></div>':'')
  +'<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 '+(s.enabled?'bg-emerald-50 border border-emerald-200':'bg-rose-50 border border-rose-200')+'"><div class="text-sm"><b>'+(s.enabled?'🟢 Active':'⛔ Inactive')+'</b><div class="text-xs text-slate-600">'+(s.enabled?'QR se nayi requests aa rahi hain aur printer print kar raha hai.':'QR band hai (naya upload nahi hoga) aur printer par print nahi hoga. Pending jobs ruke rahenge.')+'</div></div><button type="button" data-a="toggle" class="text-sm rounded-xl font-bold px-4 py-2 '+(s.enabled?'bg-rose-600 text-white':'bg-emerald-700 text-white')+'">'+(s.enabled?'Inactive karein':'Active karein')+'</button></div>'
  +(s.printer_local?'<p class="text-sm"><b>Printer:</b> 🖨️ '+esc(s.selected_printer||"—")+' <span class="text-xs text-slate-500">(chosen on that PC — change it there from Start menu › “QR se Print - change printer”)</span></p>':'<label class="block text-xs font-bold">Printer on this PC<select data-f="printer" class="w-full text-sm p-3 border rounded-xl mt-1"><option value="">— Select printer —</option>'+(s.printers||[]).map(p=>'<option value="'+esc(p)+'"'+(p===s.selected_printer?" selected":"")+'>'+esc(p)+'</option>').join("")+'</select></label>'+((s.printers||[]).length?'':'<p class="text-xs text-slate-500">The printer list appears once this counter’s print agent is running.</p>'))
  +'<label class="flex items-center gap-2 text-sm"><input data-f="auto" type="checkbox"'+(s.auto_print?" checked":"")+'> <span><b>Auto-print</b> — print new requests immediately</span></label>'
  +'<div class="flex gap-2 flex-wrap"><button type="button" data-a="save" class="text-sm rounded-xl bg-emerald-700 text-white font-bold px-4 py-2">Save</button><button type="button" data-a="qr" class="text-sm rounded-xl border font-bold px-4 py-2">'+(qrOpen.has(s.id)?"Hide QR":"Show QR")+'</button><button type="button" data-a="key" class="text-sm rounded-xl border font-bold px-4 py-2">'+(s.has_agent_key?"New agent key":"Create agent key")+'</button><button type="button" data-a="del" class="text-sm rounded-xl border border-rose-200 text-rose-700 font-bold px-4 py-2">Delete</button></div>'
  +'<div data-m class="text-sm"></div>'
  +(qrOpen.has(s.id)?'<div class="text-center border-t pt-3"><div data-qr class="inline-block p-2 bg-white"></div><p class="text-[11px] text-slate-500 break-all mt-2">'+esc(counterUrl(s.id))+'</p><div class="flex gap-2 justify-center mt-2"><button type="button" data-a="copy" class="text-xs rounded-lg border font-bold px-3 py-2">Copy link</button><button type="button" data-a="poster" class="text-xs rounded-lg bg-emerald-700 text-white font-bold px-3 py-2">Print QR poster</button></div></div>':'')
  +'</article>';
 }).join("");
 const retOpts=[["NOW","Deleted right away (best privacy, no reprint)"],["DAYS_7","Deleted after 7 days (reprint possible until then)"],["DAYS_30","Deleted after 30 days"],["KEEP","Kept until I delete it"]];
 host.innerHTML='<div class="space-y-3">'
  +'<p class="text-xs text-slate-600">Each PC with a printer is one <b>counter</b>: its own QR code, print agent, printer and queue. Install the print agent on each PC and use that counter’s key.</p>'
  +(cards||'<p class="text-sm text-slate-500">No counters yet. Add one below.</p>')
  +'<div class="border rounded-2xl p-3 bg-slate-50 flex flex-wrap gap-2 items-end"><label class="text-xs font-bold flex-1 min-w-[10rem]">New counter name<input id="qrp-newname" maxlength="60" class="block w-full text-sm p-2 border rounded-xl mt-1 bg-white" placeholder="e.g. Office, Library, Accounts"></label><button type="button" id="qrp-add" class="text-sm rounded-xl bg-emerald-700 text-white font-bold px-4 py-2">Add counter</button></div><div id="qrp-addmsg"></div>'
  +'<div class="border rounded-2xl p-3 bg-white"><label class="block text-xs font-bold">After printing, uploaded files are<select id="qrp-ret" class="w-full text-sm p-3 border rounded-xl mt-1">'+retOpts.map(([v,l])=>'<option value="'+v+'"'+(retention===v?" selected":"")+'>'+l+'</option>').join("")+'</select><span class="block font-normal text-slate-500 mt-1">Applies to all counters. Request details stay in the report; only the file is removed.</span></label><button type="button" id="qrp-retsave" class="mt-2 text-sm rounded-xl border font-bold px-4 py-2">Save</button><span id="qrp-retmsg" class="text-sm ml-2"></span></div>'
  +'<details class="text-xs text-slate-600"><summary class="font-bold cursor-pointer">Setting up a new PC</summary><ol class="list-decimal ml-4 mt-2 space-y-1"><li>Add a counter here and press “Create agent key”.</li><li>On that PC run <code>QR-se-Print-Setup.exe</code> and paste the key when it asks.</li><li>During setup a window asks which printer this PC should use.</li><li>Back here the counter shows “Online”: tick Auto-print and press Save.</li><li>Press “Show QR” and print the poster for that counter’s desk.</li></ol></details></div>';
 host.querySelectorAll("[data-st]").forEach(card=>{
  const s=stations.find(x=>x.id===card.dataset.st),m=card.querySelector("[data-m]");
  const f=n=>card.querySelector('[data-f="'+n+'"]');
  const on=(a,fn)=>{const b=card.querySelector('[data-a="'+a+'"]');if(b)b.onclick=fn;};
  on("toggle",async()=>{const on_=!s.enabled;if(!on_&&!confirm('Counter "'+s.name+'" Inactive karein? Iska QR aur printer dono band ho jayenge.'))return;try{await api("station-update",{id:s.id,enabled:on_});await loadStations();renderCounters();}catch(e){msg(m,e.message,true);}});
  on("save",async()=>{try{await api("station-update",{id:s.id,name:f("name").value,selected_printer:f("printer")?f("printer").value:undefined,auto_print:f("auto").checked});await loadStations();renderCounters();const mm=$("qrp-counters").querySelector('[data-st="'+s.id+'"] [data-m]');if(mm)msg(mm,"Saved.");}catch(e){msg(m,e.message,true);}});
  on("key",async()=>{if(s.has_agent_key&&!confirm("This stops the current agent on this counter until you enter the new key there. Continue?"))return;try{const d=await api("rotate-agent-key",{id:s.id});newKeys[s.id]=d.agent_key;await loadStations();renderCounters();}catch(e){msg(m,e.message,true);}});
  on("keyhide",()=>{delete newKeys[s.id];renderCounters();});
  on("keycopy",async()=>{const i=f("keyval"),b=card.querySelector('[data-a="keycopy"]');i.select();try{await navigator.clipboard.writeText(newKeys[s.id]);b.textContent="Copied ✓";}catch(_){try{document.execCommand("copy");b.textContent="Copied ✓";}catch(__){b.textContent="Select the key and press Ctrl+C";}}});
  on("del",async()=>{if(!confirm('Delete counter "'+s.name+'"? Its QR code will stop working.'))return;try{await api("station-delete",{id:s.id});qrOpen.delete(s.id);delete newKeys[s.id];await loadStations();renderCounters();}catch(e){msg(m,e.message,true);}});
  on("qr",()=>{if(qrOpen.has(s.id))qrOpen.delete(s.id);else qrOpen.add(s.id);renderCounters();});
  on("copy",async()=>{const b=card.querySelector('[data-a="copy"]');try{await navigator.clipboard.writeText(counterUrl(s.id));b.textContent="Copied ✓";}catch(_){prompt("Print link:",counterUrl(s.id));}});
  on("poster",()=>printPoster(s,card.querySelector("[data-qr]")));
  const kv=f("keyval");if(kv)kv.onfocus=()=>kv.select();
  const q=card.querySelector("[data-qr]");
  if(q)loadQr().then(()=>{q.replaceChildren();new window.QRCode(q,{text:counterUrl(s.id),width:200,height:200,correctLevel:window.QRCode.CorrectLevel.M});}).catch(e=>{q.textContent=e.message;});
 });
 $("qrp-add").onclick=async()=>{const m=$("qrp-addmsg");try{await api("station-create",{name:$("qrp-newname").value});await loadStations();renderCounters();}catch(e){msg(m,e.message,true);}};
 $("qrp-retsave").onclick=async()=>{const m=$("qrp-retmsg");try{await api("save-settings",{file_retention:$("qrp-ret").value});retention=$("qrp-ret").value;m.textContent="Saved ✓";}catch(e){m.textContent=e.message;}};
}

/* ---------- Counter users ---------- */
async function loadUsers(){
 const host=$("qrp-users");if(!host)return;
 host.textContent="Loading counter users…";
 try{
  const d=await api("users-list"),users=d.users||[];
  host.innerHTML='<div class="space-y-3"><div class="border rounded-xl p-3 bg-slate-50"><h4 class="font-bold text-sm mb-2">Create counter login</h4><div class="grid sm:grid-cols-2 gap-2"><label class="text-xs font-bold">Full name<input id="qrpu-name" class="block w-full border rounded-lg p-2 mt-1" maxlength="80" placeholder="Counter operator name"></label><label class="text-xs font-bold">Email / Username<input id="qrpu-email" type="email" class="block w-full border rounded-lg p-2 mt-1" placeholder="operator@school.in" autocomplete="off"></label><label class="text-xs font-bold">Temporary password<input id="qrpu-pass" type="password" minlength="12" class="block w-full border rounded-lg p-2 mt-1" placeholder="At least 12 characters" autocomplete="new-password"></label><label class="text-xs font-bold">Assigned counter<select id="qrpu-station" class="block w-full border rounded-lg p-2 mt-1">'+stations.filter(s=>s.enabled).map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join("")+'</select></label></div><button id="qrpu-create" type="button" class="mt-3 rounded-lg bg-emerald-700 text-white px-4 py-2 text-sm font-bold">Create user</button><p id="qrpu-msg" class="text-xs mt-2" role="status"></p><p class="text-[11px] text-slate-500 mt-2">Give the temporary password securely to the operator. The user can change it after signing in. Counter login: <a class="text-emerald-700 underline font-bold" href="./qr-print-counter.html" target="_blank" rel="noopener">Open QR Print Counter Portal</a>.</p></div><h4 class="font-bold text-sm">Existing users ('+users.length+')</h4>'+(users.length?users.map(u=>'<article class="border rounded-xl p-3 space-y-2" data-user="'+esc(u.id)+'"><div class="flex justify-between gap-2"><div><b>'+esc(u.display_name)+'</b><p class="text-xs text-slate-500">'+esc(u.email)+'</p></div><span class="text-xs font-bold '+(u.active?'text-emerald-700':'text-rose-700')+'">'+(u.active?'Active':'Disabled')+'</span></div><div class="grid sm:grid-cols-2 gap-2"><label class="text-xs font-bold">Assigned counter<select data-u="station" class="block w-full border rounded-lg p-2 mt-1">'+stations.map(s=>'<option value="'+esc(s.id)+'"'+(s.id===u.station_id?' selected':'')+'>'+esc(s.name)+(s.enabled?'':' (inactive)')+'</option>').join("")+'</select></label><label class="text-xs font-bold">Reset temporary password<input data-u="password" type="password" minlength="12" class="block w-full border rounded-lg p-2 mt-1" placeholder="Leave blank to keep current"></label></div><div class="flex flex-wrap gap-2"><button data-a="save" type="button" class="text-xs rounded-lg bg-emerald-700 text-white px-3 py-2 font-bold">Save counter</button><button data-a="toggle" type="button" class="text-xs rounded-lg border px-3 py-2 font-bold">'+(u.active?'Deactivate':'Activate')+'</button><button data-a="reset" type="button" class="text-xs rounded-lg border px-3 py-2 font-bold">Reset password</button></div><p data-msg class="text-xs" role="status"></p></article>').join(""):'<p class="text-xs text-slate-500">No QR Print users created yet.</p>')+'</div>';
 $("qrpu-create").onclick=async()=>{const m=$("qrpu-msg");try{await api("user-create",{display_name:$("qrpu-name").value,email:$("qrpu-email").value,password:$("qrpu-pass").value,station_id:$("qrpu-station").value});await loadUsers();}catch(e){m.textContent=e.message;}};
 host.querySelectorAll("[data-user]").forEach(card=>{
  const u=users.find(x=>x.id===card.dataset.user),m=card.querySelector("[data-msg]");
  const run=async(action,payload)=>{try{await api(action,payload);await loadUsers();}catch(e){m.textContent=e.message;}};
  card.querySelector('[data-a="save"]').onclick=()=>run("user-update",{id:u.id,station_id:card.querySelector('[data-u="station"]').value});
  card.querySelector('[data-a="toggle"]').onclick=()=>run("user-update",{id:u.id,active:!u.active});
  card.querySelector('[data-a="reset"]').onclick=()=>{const password=card.querySelector('[data-u="password"]').value;if(password.length<12){m.textContent="Enter a temporary password of at least 12 characters.";return;}run("user-reset-password",{id:u.id,password});};
 });
 }catch(e){msg(host,e.message,true);}
}

/* ---------- Report ---------- */
const ymd=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
function fillReportFilter(){
 const f=$("qrp-rfilter");if(!f)return;const cur=f.value;
 f.innerHTML='<option value="">All counters</option>'+stations.map(s=>'<option value="'+esc(s.name)+'">'+esc(s.name)+'</option>').join("");
 f.value=cur;
}
async function loadReport(){
 const host=$("qrp-report");if(!host)return;
 host.textContent="Loading report…";
 try{
  reportData=await api("report",{from:$("qrp-from").value,to:$("qrp-to").value});
  const want=$("qrp-rfilter").value;
  const j=reportData.jobs.filter(x=>!want||x.station_name===want),ev=reportData.events.filter(x=>!want||x.station_name===want);
  const c=s=>j.filter(x=>x.status===s).length;
  const sheets=j.filter(x=>x.status==="PRINTED").reduce((a,x)=>a+x.copies,0);
  host.innerHTML='<div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center mb-3">'+[["Requests",j.length],["Printed",c("PRINTED")],["Failed",c("FAILED")],["Pending",c("PENDING")+c("PRINTING")],["Copies printed",sheets]].map(([k,v])=>'<div class="rounded-xl border bg-white p-2"><div class="text-lg font-extrabold">'+esc(v)+'</div><div class="text-[11px] text-slate-500">'+esc(k)+'</div></div>').join("")+'</div>'
   +'<div class="flex gap-2 mb-3 flex-wrap"><button type="button" id="qrp-csv-jobs" class="text-xs rounded-lg border font-bold px-3 py-2">Download jobs CSV</button><button type="button" id="qrp-csv-log" class="text-xs rounded-lg border font-bold px-3 py-2">Download log CSV</button></div>'
   +'<h4 class="font-bold text-sm mb-1">Jobs</h4><div class="overflow-x-auto"><table class="w-full text-xs"><thead><tr class="text-left text-slate-500"><th class="p-1">Sent</th><th class="p-1">Counter</th><th class="p-1">Name</th><th class="p-1">File</th><th class="p-1">Copies</th><th class="p-1">Printer</th><th class="p-1">Status</th><th class="p-1">Printed</th></tr></thead><tbody>'+(j.map(x=>'<tr class="border-t"><td class="p-1 whitespace-nowrap">'+esc(dt(x.created_at))+'</td><td class="p-1">'+esc(x.station_name||"—")+'</td><td class="p-1">'+esc(x.customer_name)+'</td><td class="p-1 break-all">'+esc(x.file_name)+'</td><td class="p-1">'+esc(x.copies)+'</td><td class="p-1">'+esc(x.printer_name||"—")+'</td><td class="p-1">'+badge(x.status)+(x.error_message?'<div class="text-rose-700">'+esc(x.error_message)+'</div>':'')+'</td><td class="p-1 whitespace-nowrap">'+esc(dt(x.printed_at))+'</td></tr>').join("")||'<tr><td colspan="8" class="p-2 text-slate-500">No jobs in this period.</td></tr>')+'</tbody></table></div>'
   +'<h4 class="font-bold text-sm mt-4 mb-1">Activity log</h4><div class="overflow-x-auto"><table class="w-full text-xs"><thead><tr class="text-left text-slate-500"><th class="p-1">Time</th><th class="p-1">Event</th><th class="p-1">Counter</th><th class="p-1">Name</th><th class="p-1">File</th><th class="p-1">Printer</th><th class="p-1">Detail</th></tr></thead><tbody>'+(ev.map(x=>'<tr class="border-t"><td class="p-1 whitespace-nowrap">'+esc(dt(x.created_at))+'</td><td class="p-1 font-bold">'+esc(x.event)+'</td><td class="p-1">'+esc(x.station_name||"")+'</td><td class="p-1">'+esc(x.customer_name||"")+'</td><td class="p-1 break-all">'+esc(x.file_name||"")+'</td><td class="p-1">'+esc(x.printer_name||"")+'</td><td class="p-1">'+esc(x.detail||"")+'</td></tr>').join("")||'<tr><td colspan="7" class="p-2 text-slate-500">No activity in this period.</td></tr>')+'</tbody></table></div>';
  $("qrp-csv-jobs").onclick=()=>downloadCsv("qr-print-jobs-"+reportData.from+"_to_"+reportData.to+".csv",[["Sent","Counter","Name","Phone","File","Copies","Paper","Colour","Both sides","Printer","Status","Error","Attempts","Printed"]].concat(j.map(x=>[x.created_at,x.station_name||"",x.customer_name,x.phone||"",x.file_name,x.copies,x.paper,x.is_color?"Colour":"B&W",x.is_duplex?"Yes":"No",x.printer_name||"",x.status,x.error_message||"",x.attempts,x.printed_at||""])));
  $("qrp-csv-log").onclick=()=>downloadCsv("qr-print-log-"+reportData.from+"_to_"+reportData.to+".csv",[["Time","Event","Counter","Name","File","Printer","Detail"]].concat(ev.map(x=>[x.created_at,x.event,x.station_name||"",x.customer_name||"",x.file_name||"",x.printer_name||"",x.detail||""])));
 }catch(e){msg(host,e.message||"Could not load report.",true);}
}

/* ---------- Shell ---------- */
async function showTab(t){
 tab=t;
 ["queue","counters","users","report"].forEach(k=>{
  $("qrp-pane-"+k).classList.toggle("hidden",k!==t);
  const b=$("qrp-tab-"+k);b.className="flex-1 text-sm font-bold rounded-xl px-3 py-2 "+(k===t?"bg-emerald-700 text-white":"bg-white border");
 });
 if(t==="queue"){await loadStations();loadQueue();}
 if(t==="counters"){if(await loadStations())renderCounters();}
 if(t==="users"){if(await loadStations())await loadUsers();}
 if(t==="report"){await loadStations();loadReport();}
}
function install(){
 const portal=$("admin-portal-view"),btn=$("admin-nav-qr-print");
 if(!portal||!btn||$("admin-qr-print-overlay"))return;
 const overlay=document.createElement("div");
 overlay.id="admin-qr-print-overlay";
 overlay.className="fixed inset-0 z-[240] hidden overflow-y-auto bg-slate-950/60 p-3 sm:p-6";
 const today=new Date(),weekAgo=new Date(Date.now()-6*86400000);
 overlay.innerHTML='<div class="max-w-4xl mx-auto my-4 bg-slate-50 rounded-2xl shadow-2xl overflow-hidden"><div class="sticky top-0 z-10 flex items-center justify-between gap-3 bg-white border-b px-4 py-3"><div><h2 class="font-extrabold text-slate-900">QR se Print</h2><p class="text-xs text-slate-500">Print counters, queue and report</p></div><button type="button" data-close class="rounded-xl px-4 py-2 bg-slate-100 text-slate-800 font-bold" aria-label="Close QR se Print">Close ✕</button></div><div class="p-3 sm:p-5 space-y-4">'
 +'<div class="flex gap-2"><button type="button" id="qrp-tab-queue"></button><button type="button" id="qrp-tab-counters"></button><button type="button" id="qrp-tab-users"></button><button type="button" id="qrp-tab-report"></button></div>'
 +'<section id="qrp-pane-queue" class="bg-white rounded-2xl border border-slate-200 p-4"><div class="flex flex-wrap items-center justify-between gap-2 mb-3"><h3 class="font-extrabold text-slate-900">Print queue <span id="qrp-count" class="text-xs font-bold text-amber-700"></span></h3><div class="flex items-center gap-2"><select id="qrp-filter" class="text-xs p-2 border rounded-lg" aria-label="Filter by counter"></select><button type="button" id="qrp-refresh" class="text-xs text-emerald-700 font-bold">Refresh</button></div></div><div id="qrp-list" class="space-y-3"></div></section>'
 +'<section id="qrp-pane-counters" class="hidden bg-white rounded-2xl border border-slate-200 p-4"><h3 class="font-extrabold text-slate-900 mb-3">Counters (PCs &amp; printers)</h3><div id="qrp-counters"></div></section>'
 +'<section id="qrp-pane-users" class="hidden bg-white rounded-2xl border border-slate-200 p-4"><h3 class="font-extrabold text-slate-900 mb-3">QR Print counter users</h3><div id="qrp-users"></div></section>'
 +'<section id="qrp-pane-report" class="hidden bg-white rounded-2xl border border-slate-200 p-4"><h3 class="font-extrabold text-slate-900 mb-3">Print report &amp; log</h3><div class="flex flex-wrap items-end gap-2 mb-3"><label class="text-xs font-bold">From<input id="qrp-from" type="date" class="block text-sm p-2 border rounded-xl mt-1" value="'+ymd(weekAgo)+'"></label><label class="text-xs font-bold">To<input id="qrp-to" type="date" class="block text-sm p-2 border rounded-xl mt-1" value="'+ymd(today)+'"></label><label class="text-xs font-bold">Counter<select id="qrp-rfilter" class="block text-sm p-2 border rounded-xl mt-1"></select></label><button type="button" id="qrp-load" class="text-sm rounded-xl bg-emerald-700 text-white font-bold px-4 py-2">Show</button></div><div id="qrp-report"></div></section>'
 +'</div></div>';
 document.body.appendChild(overlay);
 [["queue","Queue"],["counters","Counters"],["users","Users"],["report","Report"]].forEach(([k,l])=>{const b=$("qrp-tab-"+k);b.textContent=l;b.onclick=()=>showTab(k);});
 const stop=()=>{if(timer){clearInterval(timer);timer=null;}};
 const close=()=>{stop();for(const k in newKeys)delete newKeys[k];overlay.classList.add("hidden");window.hideAdminUtilityPage?.("qr-print",overlay);};
 window.openAdminQrPrint=function(){
  overlay.classList.remove("hidden");if(!window.showAdminUtilityPage?.("qr-print",overlay))return;
  showTab(tab);
  stop();timer=setInterval(async()=>{
   if(overlay.classList.contains("hidden"))return stop();
   if(tab==="queue"){await loadStations();loadQueue(true);}
   if(tab==="counters"&&!Object.keys(newKeys).length&&!document.activeElement?.closest?.("#qrp-counters")){if(await loadStations())renderCounters();}
  },10000);
  if(window.lucide)window.lucide.createIcons();
 };
 window.closeAdminQrPrint=close;
 overlay.querySelector("[data-close]").addEventListener("click",close);
 overlay.addEventListener("click",e=>{if(e.target===overlay)close();});
 $("qrp-refresh").addEventListener("click",()=>loadQueue());
 $("qrp-filter").addEventListener("change",e=>{filterId=e.target.value;loadQueue();});
 $("qrp-load").addEventListener("click",loadReport);
}
function boot(){
 let queued=false;
 const run=()=>{queued=false;install();};
 const schedule=()=>{if(queued)return;queued=true;(window.requestAnimationFrame||((fn)=>setTimeout(fn,0)))(run);};
 // The Admin Portal may be mounted after this deferred script has run. Install
 // synchronously during the QR button's capture phase so its inline navigation
 // handler always finds window.openAdminQrPrint.
 document.addEventListener("click",event=>{
  if(event.target?.closest?.("#admin-nav-qr-print"))install();
 },true);
 run();
 if(!window.MutationObserver)return;
 const observer=new MutationObserver(schedule);
 // Observe descendants too: the portal and its navigation can be inserted
 // inside an already-existing application shell after login.
 observer.observe(document.body,{childList:true,subtree:true});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot,{once:true});else boot();
})();
