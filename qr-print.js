/* QR se Print - Admin page: school print QR, auto-print settings, print queue and report. Opened from Communications & Parents. */
(()=>{"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const PROD="https://erskgaur2008-arch.github.io/ashiana-attendance/print.html";
// The native app runs on https://localhost, so always point the QR at the public GitHub Pages page there.
const printUrl=()=>/github\.io$/i.test(location.hostname)?new URL("./print.html",document.baseURI).href:PROD;
const client=async()=>window.__ashianaMainSupabaseClient||window.supabaseClient||window.mainClient||(typeof window.__ashianaGetMainSupabaseClient==="function"?await window.__ashianaGetMainSupabaseClient():null);
async function api(action,extra={}){
 const c=await client();if(!c?.functions?.invoke)throw Error("Application connection is not ready.");
 const {data,error}=await c.functions.invoke("qr-print",{body:{action,...extra}});
 if(error){let m=error.message;try{const j=await error.context?.json?.();if(j?.error)m=j.error;}catch(_){}throw Error(m||"Request failed.");}
 if(data?.error)throw Error(data.error);return data||{};
}
let qrLib=null,timer=null,tab="queue",settings=null,reportData=null,newKey="";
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
function printPoster(){
 const canvas=$("qrp-qr")?.querySelector("canvas"),img=$("qrp-qr")?.querySelector("img");
 const src=canvas?canvas.toDataURL("image/png"):(img?.src||"");
 if(!src)return;
 const w=window.open("","_blank");if(!w){alert("Pop-up blocked. Allow pop-ups to print the poster.");return;}
 w.document.open();
 w.document.write('<!DOCTYPE html><html><head><title>QR se Print</title><style>@page{size:A4;margin:0}body{font-family:Arial,sans-serif;text-align:center;margin:0;padding:25mm 15mm}h1{font-size:40px;margin:0 0 6px}h2{font-size:30px;margin:0 0 18px;color:#065f46}img{width:110mm;height:110mm}p{font-size:20px;margin:14px 0}</style></head><body><h1>Ashiana Public School</h1><h2>QR se Print</h2><img alt="Print QR code" src="'+esc(src)+'"><p><b>1.</b> Camera se QR scan karein &nbsp; <b>2.</b> File chunkar bhejein</p><p><b>3.</b> Office se apna print le lein</p></body></html>');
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
async function loadQueue(quiet){
 const host=$("qrp-list");if(!host)return;
 if(!quiet)host.textContent="Loading print queue…";
 try{
  const {jobs}=await api("admin-list");
  const pending=jobs.filter(j=>j.status==="PENDING").length,failed=jobs.filter(j=>j.status==="FAILED").length;
  $("qrp-count").textContent=[pending?pending+" pending":"",failed?failed+" failed":""].filter(Boolean).join(" · ")||"All clear";
  if(!jobs.length){host.innerHTML='<p class="text-xs text-slate-500">No print requests yet.</p>';return;}
  host.innerHTML=jobs.map(j=>{
   const wait=j.status==="PENDING"&&!j.release&&settings&&!settings.auto_print,gone=!!j.file_deleted_at;
   return '<article class="border rounded-xl p-3 bg-white" data-job="'+esc(j.id)+'"><div class="flex flex-wrap items-start justify-between gap-2"><div class="min-w-0"><b>'+esc(j.customer_name)+'</b>'+(j.phone?' <span class="text-xs text-slate-500">· '+esc(j.phone)+'</span>':'')+'<p class="text-sm break-words">'+esc(j.file_name)+' <span class="text-xs text-slate-500">('+esc(kb(j.byte_size))+')</span></p><p class="text-xs text-slate-600 mt-1">'+badge(j.status)+' '+esc(j.copies)+' copy · '+esc(j.paper)+' · '+(j.is_color?"Colour":"B&amp;W")+' · '+(j.is_duplex?"Both sides":"Single side")+(j.printer_name?' · 🖨️ '+esc(j.printer_name):'')+'</p>'+(wait?'<p class="text-xs text-amber-700 mt-1">Auto-print is off — press “Print now”.</p>':'')+(gone?'<p class="text-xs text-slate-500 mt-1">🗑 File deleted after printing</p>':'')+(j.error_message?'<p class="text-xs text-rose-700 mt-1">⚠ '+esc(j.error_message)+'</p>':'')+(j.note?'<p class="text-xs text-slate-600 mt-1">📝 '+esc(j.note)+'</p>':'')+'<p class="text-[10px] text-slate-400 mt-1">Sent '+esc(dt(j.created_at))+(j.printed_at?' · Printed '+esc(dt(j.printed_at)):'')+'</p></div><div class="flex gap-2 flex-wrap">'
   +(j.status==="PENDING"&&!j.release?'<button type="button" data-act="now" class="text-xs rounded-lg bg-emerald-700 text-white font-bold px-3 py-2">Print now</button>':'')
   +((j.status==="PRINTED"||j.status==="FAILED")&&!gone?'<button type="button" data-act="again" class="text-xs rounded-lg bg-emerald-700 text-white font-bold px-3 py-2">Reprint</button>':'')
   +(gone?'':'<button type="button" data-act="open" class="text-xs rounded-lg border font-bold px-3 py-2">Open</button>')
   +(j.status==="PENDING"||j.status==="FAILED"?'<button type="button" data-act="done" class="text-xs rounded-lg border font-bold px-3 py-2">Mark printed</button>':'')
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
  });
 }catch(e){msg(host,e.message||"Could not load print queue.",true);}
}

/* ---------- Printer settings ---------- */
async function loadSettings(){
 try{settings=await api("get-settings");}catch(e){settings=null;const h=$("qrp-printer");if(h)msg(h,e.message,true);return;}
 renderPrinter();
}
function renderPrinter(){
 const host=$("qrp-printer");if(!host||!settings)return;
 const s=settings;
 const status=!s.has_agent_key?'<span class="text-slate-600">Not set up</span>':s.agent_online?'<span class="text-emerald-700 font-bold">● Online</span>':'<span class="text-rose-700 font-bold">● Offline</span> <span class="text-xs text-slate-500">(last seen '+esc(dt(s.agent_last_seen))+')</span>';
 host.innerHTML='<div class="space-y-3">'+(newKey?'<div class="p-3 rounded-xl text-sm bg-amber-50 text-amber-900 border border-amber-200"><b>New agent key — copy it now. It is shown only once.</b><input id="qrp-key-val" readonly class="w-full text-xs p-2 border rounded-lg mt-2 font-mono bg-white" value="'+esc(newKey)+'"><div class="flex gap-2 mt-2"><button type="button" id="qrp-key-copy" class="text-xs rounded-lg bg-amber-700 text-white font-bold px-3 py-2">Copy key</button><button type="button" id="qrp-key-hide" class="text-xs rounded-lg border font-bold px-3 py-2">I have saved it — hide</button></div></div>':'')+'<p class="text-sm">Print agent (school computer): '+status+'</p>'
  +'<label class="block text-xs font-bold">Printer<select id="qrp-sel" class="w-full text-sm p-3 border rounded-xl mt-1"><option value="">— Select printer —</option>'+(s.printers||[]).map(p=>'<option value="'+esc(p)+'"'+(p===s.selected_printer?" selected":"")+'>'+esc(p)+'</option>').join("")+'</select></label>'
  +((s.printers||[]).length?'':'<p class="text-xs text-slate-500">Printer list appears here once the print agent is running.</p>')
  +'<label class="flex items-center gap-2 text-sm"><input id="qrp-auto" type="checkbox"'+(s.auto_print?" checked":"")+'> <span><b>Auto-print</b> — print new requests immediately on the selected printer</span></label>'
  +'<label class="block text-xs font-bold">After printing, the uploaded file is<select id="qrp-ret" class="w-full text-sm p-3 border rounded-xl mt-1">'+[["NOW","Deleted right away (best privacy, no reprint)"],["DAYS_7","Deleted after 7 days (reprint possible until then)"],["DAYS_30","Deleted after 30 days"],["KEEP","Kept until I delete it"]].map(([v,l])=>'<option value="'+v+'"'+((s.file_retention||"DAYS_7")===v?" selected":"")+'>'+l+'</option>').join("")+'</select><span class="block font-normal text-slate-500 mt-1">The request details stay in the report either way; only the file is removed.</span></label>'
  +'<div class="flex gap-2 flex-wrap"><button type="button" id="qrp-save" class="text-sm rounded-xl bg-emerald-700 text-white font-bold px-4 py-2">Save settings</button><button type="button" id="qrp-key" class="text-sm rounded-xl border font-bold px-4 py-2">'+(s.has_agent_key?"Create new agent key":"Create agent key")+'</button></div><div id="qrp-printer-msg"></div>'
  +'<details class="text-xs text-slate-600"><summary class="font-bold cursor-pointer">Agent setup (once, on the office computer)</summary><ol class="list-decimal ml-4 mt-2 space-y-1"><li>Install Node.js 18+ and SumatraPDF on the computer connected to the printer.</li><li>Copy the <code>print-agent</code> folder from the project to that computer.</li><li>Create an agent key above and put it in <code>print-agent/config.json</code> (see README there).</li><li>Run <code>start-agent.bat</code>. This page shows “Online” once it is running.</li></ol></details></div>';
 $("qrp-save").onclick=async()=>{
  const m=$("qrp-printer-msg");
  try{await api("save-settings",{selected_printer:$("qrp-sel").value,auto_print:$("qrp-auto").checked,file_retention:$("qrp-ret").value});msg(m,"Settings saved.");await loadSettings();$("qrp-printer-msg").innerHTML=m.innerHTML;}catch(e){msg(m,e.message,true);}
 };
 $("qrp-key").onclick=async()=>{
  if(s.has_agent_key&&!confirm("This will stop the current agent until you update its key. Continue?"))return;
  const m=$("qrp-printer-msg");
  try{const d=await api("rotate-agent-key");newKey=d.agent_key;await loadSettings();}catch(e){msg(m,e.message,true);}
 };
 const kc=$("qrp-key-copy");
 if(kc){
  const inp=$("qrp-key-val");
  inp.onfocus=()=>inp.select();
  kc.onclick=async()=>{inp.select();try{await navigator.clipboard.writeText(newKey);kc.textContent="Copied ✓";}catch(_){try{document.execCommand("copy");kc.textContent="Copied ✓";}catch(__){kc.textContent="Select the key and press Ctrl+C";}}};
  $("qrp-key-hide").onclick=()=>{newKey="";renderPrinter();};
 }
}

/* ---------- Report ---------- */
const ymd=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
async function loadReport(){
 const host=$("qrp-report");if(!host)return;
 host.textContent="Loading report…";
 try{
  reportData=await api("report",{from:$("qrp-from").value,to:$("qrp-to").value});
  const j=reportData.jobs,c=s=>j.filter(x=>x.status===s).length;
  const sheets=j.filter(x=>x.status==="PRINTED").reduce((a,x)=>a+x.copies,0);
  host.innerHTML='<div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center mb-3">'+[["Requests",j.length],["Printed",c("PRINTED")],["Failed",c("FAILED")],["Pending",c("PENDING")+c("PRINTING")],["Copies printed",sheets]].map(([k,v])=>'<div class="rounded-xl border bg-white p-2"><div class="text-lg font-extrabold">'+esc(v)+'</div><div class="text-[11px] text-slate-500">'+esc(k)+'</div></div>').join("")+'</div>'
   +'<div class="flex gap-2 mb-3 flex-wrap"><button type="button" id="qrp-csv-jobs" class="text-xs rounded-lg border font-bold px-3 py-2">Download jobs CSV</button><button type="button" id="qrp-csv-log" class="text-xs rounded-lg border font-bold px-3 py-2">Download log CSV</button></div>'
   +'<h4 class="font-bold text-sm mb-1">Jobs</h4><div class="overflow-x-auto"><table class="w-full text-xs"><thead><tr class="text-left text-slate-500"><th class="p-1">Sent</th><th class="p-1">Name</th><th class="p-1">File</th><th class="p-1">Copies</th><th class="p-1">Printer</th><th class="p-1">Status</th><th class="p-1">Printed</th></tr></thead><tbody>'+(j.map(x=>'<tr class="border-t"><td class="p-1 whitespace-nowrap">'+esc(dt(x.created_at))+'</td><td class="p-1">'+esc(x.customer_name)+'</td><td class="p-1 break-all">'+esc(x.file_name)+'</td><td class="p-1">'+esc(x.copies)+'</td><td class="p-1">'+esc(x.printer_name||"—")+'</td><td class="p-1">'+badge(x.status)+(x.error_message?'<div class="text-rose-700">'+esc(x.error_message)+'</div>':'')+'</td><td class="p-1 whitespace-nowrap">'+esc(dt(x.printed_at))+'</td></tr>').join("")||'<tr><td colspan="7" class="p-2 text-slate-500">No jobs in this period.</td></tr>')+'</tbody></table></div>'
   +'<h4 class="font-bold text-sm mt-4 mb-1">Activity log</h4><div class="overflow-x-auto"><table class="w-full text-xs"><thead><tr class="text-left text-slate-500"><th class="p-1">Time</th><th class="p-1">Event</th><th class="p-1">Name</th><th class="p-1">File</th><th class="p-1">Printer</th><th class="p-1">Detail</th></tr></thead><tbody>'+(reportData.events.map(x=>'<tr class="border-t"><td class="p-1 whitespace-nowrap">'+esc(dt(x.created_at))+'</td><td class="p-1 font-bold">'+esc(x.event)+'</td><td class="p-1">'+esc(x.customer_name||"")+'</td><td class="p-1 break-all">'+esc(x.file_name||"")+'</td><td class="p-1">'+esc(x.printer_name||"")+'</td><td class="p-1">'+esc(x.detail||"")+'</td></tr>').join("")||'<tr><td colspan="6" class="p-2 text-slate-500">No activity in this period.</td></tr>')+'</tbody></table></div>';
  $("qrp-csv-jobs").onclick=()=>downloadCsv("qr-print-jobs-"+reportData.from+"_to_"+reportData.to+".csv",[["Sent","Name","Phone","File","Copies","Paper","Colour","Both sides","Printer","Status","Error","Attempts","Printed"]].concat(reportData.jobs.map(x=>[x.created_at,x.customer_name,x.phone||"",x.file_name,x.copies,x.paper,x.is_color?"Colour":"B&W",x.is_duplex?"Yes":"No",x.printer_name||"",x.status,x.error_message||"",x.attempts,x.printed_at||""])));
  $("qrp-csv-log").onclick=()=>downloadCsv("qr-print-log-"+reportData.from+"_to_"+reportData.to+".csv",[["Time","Event","Name","File","Printer","Detail"]].concat(reportData.events.map(x=>[x.created_at,x.event,x.customer_name||"",x.file_name||"",x.printer_name||"",x.detail||""])));
 }catch(e){msg(host,e.message||"Could not load report.",true);}
}

/* ---------- Shell ---------- */
async function drawQr(){
 const box=$("qrp-qr");if(!box||box.dataset.done)return;
 try{await loadQr();box.dataset.done="1";box.replaceChildren();new window.QRCode(box,{text:printUrl(),width:200,height:200,correctLevel:window.QRCode.CorrectLevel.M});}
 catch(e){box.textContent=e.message;}
}
function showTab(t){
 tab=t;
 ["queue","printer","report"].forEach(k=>{
  $("qrp-pane-"+k).classList.toggle("hidden",k!==t);
  const b=$("qrp-tab-"+k);b.className="flex-1 text-sm font-bold rounded-xl px-3 py-2 "+(k===t?"bg-emerald-700 text-white":"bg-white border");
 });
 if(t==="queue")loadQueue();
 if(t==="printer")loadSettings();
 if(t==="report")loadReport();
}
function install(){
 const portal=$("admin-portal-view"),btn=$("admin-nav-qr-print");
 if(!portal||!btn||$("admin-qr-print-overlay"))return;
 const overlay=document.createElement("div");
 overlay.id="admin-qr-print-overlay";
 overlay.className="fixed inset-0 z-[240] hidden overflow-y-auto bg-slate-950/60 p-3 sm:p-6";
 const today=new Date(),weekAgo=new Date(Date.now()-6*86400000);
 overlay.innerHTML='<div class="max-w-4xl mx-auto my-4 bg-slate-50 rounded-2xl shadow-2xl overflow-hidden"><div class="sticky top-0 z-10 flex items-center justify-between gap-3 bg-white border-b px-4 py-3"><div><h2 class="font-extrabold text-slate-900">QR se Print</h2><p class="text-xs text-slate-500">Scan, upload, auto-print</p></div><button type="button" data-close class="rounded-xl px-4 py-2 bg-slate-100 text-slate-800 font-bold" aria-label="Close QR se Print">Close ✕</button></div><div class="p-3 sm:p-5 space-y-4">'
 +'<section class="bg-white rounded-2xl border border-emerald-200 p-4"><div class="flex flex-wrap items-center gap-4 justify-center sm:justify-start"><div id="qrp-qr" class="p-2 bg-white"></div><div class="text-center sm:text-left min-w-0"><h3 class="font-extrabold text-slate-900">School print QR</h3><p class="text-xs text-slate-500 mb-2">Parents, students and teachers scan this to send a file. No login needed.</p><p id="qrp-link" class="text-[11px] text-slate-500 break-all"></p><div class="flex gap-2 mt-2 flex-wrap justify-center sm:justify-start"><button type="button" id="qrp-copy" class="text-xs rounded-lg border font-bold px-3 py-2">Copy link</button><button type="button" id="qrp-poster" class="text-xs rounded-lg bg-emerald-700 text-white font-bold px-3 py-2">Print QR poster</button></div></div></div></section>'
 +'<div class="flex gap-2"><button type="button" id="qrp-tab-queue"></button><button type="button" id="qrp-tab-printer"></button><button type="button" id="qrp-tab-report"></button></div>'
 +'<section id="qrp-pane-queue" class="bg-white rounded-2xl border border-slate-200 p-4"><div class="flex items-center justify-between gap-2 mb-3"><h3 class="font-extrabold text-slate-900">Print queue <span id="qrp-count" class="text-xs font-bold text-amber-700"></span></h3><button type="button" id="qrp-refresh" class="text-xs text-emerald-700 font-bold">Refresh</button></div><div id="qrp-list" class="space-y-3"></div></section>'
 +'<section id="qrp-pane-printer" class="hidden bg-white rounded-2xl border border-slate-200 p-4"><h3 class="font-extrabold text-slate-900 mb-3">Printer &amp; auto-print</h3><div id="qrp-printer"></div></section>'
 +'<section id="qrp-pane-report" class="hidden bg-white rounded-2xl border border-slate-200 p-4"><h3 class="font-extrabold text-slate-900 mb-3">Print report &amp; log</h3><div class="flex flex-wrap items-end gap-2 mb-3"><label class="text-xs font-bold">From<input id="qrp-from" type="date" class="block text-sm p-2 border rounded-xl mt-1" value="'+ymd(weekAgo)+'"></label><label class="text-xs font-bold">To<input id="qrp-to" type="date" class="block text-sm p-2 border rounded-xl mt-1" value="'+ymd(today)+'"></label><button type="button" id="qrp-load" class="text-sm rounded-xl bg-emerald-700 text-white font-bold px-4 py-2">Show</button></div><div id="qrp-report"></div></section>'
 +'</div></div>';
 document.body.appendChild(overlay);
 $("qrp-link").textContent=printUrl();
 [["queue","Queue"],["printer","Printer"],["report","Report"]].forEach(([k,l])=>{const b=$("qrp-tab-"+k);b.textContent=l;b.onclick=()=>showTab(k);});
 const stop=()=>{if(timer){clearInterval(timer);timer=null;}};
 const close=()=>{stop();newKey="";overlay.classList.add("hidden");window.hideAdminUtilityPage?.("qr-print",overlay);};
 window.openAdminQrPrint=function(){
  overlay.classList.remove("hidden");if(!window.showAdminUtilityPage?.("qr-print",overlay))return;
  drawQr();loadSettings().then(()=>showTab(tab));
  stop();timer=setInterval(()=>{if(overlay.classList.contains("hidden"))return stop();if(tab==="queue")loadQueue(true);if(tab==="printer"&&!newKey&&!document.activeElement?.closest?.("#qrp-printer"))loadSettings();},10000);
  if(window.lucide)window.lucide.createIcons();
 };
 window.closeAdminQrPrint=close;
 overlay.querySelector("[data-close]").addEventListener("click",close);
 overlay.addEventListener("click",e=>{if(e.target===overlay)close();});
 $("qrp-refresh").addEventListener("click",()=>loadQueue());
 $("qrp-load").addEventListener("click",loadReport);
 $("qrp-poster").addEventListener("click",printPoster);
 $("qrp-copy").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(printUrl());$("qrp-copy").textContent="Copied ✓";}catch(_){prompt("Print link:",printUrl());}});
}
function boot(){
 let queued=false;
 const run=()=>{queued=false;install();};
 const schedule=()=>{if(queued)return;queued=true;window.requestAnimationFrame(run);};
 run();
 if(!window.MutationObserver)return;
 const observer=new MutationObserver(schedule);
 observer.observe(document.body,{childList:true});
 const root=$("admin-portal-view");if(root)observer.observe(root,{childList:true,subtree:true});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
})();
