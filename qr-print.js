/* QR se Print - Admin page: school print QR + office print queue. Opened from Communications & Parents. */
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
let qrLib=null;
function loadQr(){
 if(typeof window.QRCode==="function")return Promise.resolve();
 if(!qrLib)qrLib=new Promise((res,rej)=>{const s=document.createElement("script");s.src=new URL("./assets/vendor/qrcode.min.js",document.baseURI).href;s.onload=res;s.onerror=()=>rej(Error("QR library could not be loaded."));document.head.appendChild(s);});
 return qrLib;
}
const kb=n=>n>=1048576?(n/1048576).toFixed(1)+" MB":Math.max(1,Math.round(n/1024))+" KB";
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
  }else w.location.href=d.url; // PDFs open in the browser viewer; Word/PowerPoint download for the office computer.
 }catch(e){if(w)w.close();alert(e.message||"Could not open the file.");}
}
async function refresh(){
 const host=$("qrp-list");if(!host)return;
 host.textContent="Loading print queue…";
 try{
  const {jobs}=await api("admin-list");
  const pending=jobs.filter(j=>j.status==="PENDING").length;
  $("qrp-count").textContent=pending?pending+" pending":"No pending jobs";
  if(!jobs.length){host.innerHTML='<p class="text-xs text-slate-500">No print requests yet.</p>';return;}
  host.innerHTML=jobs.map(j=>'<article class="border rounded-xl p-3 bg-white" data-job="'+esc(j.id)+'"><div class="flex flex-wrap items-start justify-between gap-2"><div class="min-w-0"><b>'+esc(j.customer_name)+'</b>'+(j.phone?' <span class="text-xs text-slate-500">· '+esc(j.phone)+'</span>':'')+'<p class="text-sm break-words">'+esc(j.file_name)+' <span class="text-xs text-slate-500">('+esc(kb(j.byte_size))+')</span></p><p class="text-xs text-slate-600 mt-1"><span class="font-bold '+(j.status==="PENDING"?"text-amber-700":"text-emerald-700")+'">'+(j.status==="PENDING"?"Pending":"Printed")+'</span> · '+esc(j.copies)+' copy · '+esc(j.paper)+' · '+(j.is_color?"Colour":"B&amp;W")+' · '+(j.is_duplex?"Both sides":"Single side")+'</p>'+(j.note?'<p class="text-xs text-slate-600 mt-1">📝 '+esc(j.note)+'</p>':'')+'<p class="text-[10px] text-slate-400 mt-1">'+esc(new Date(j.created_at).toLocaleString("en-IN"))+'</p></div><div class="flex gap-2 flex-wrap"><button type="button" data-act="open" class="text-xs rounded-lg bg-emerald-700 text-white font-bold px-3 py-2">Open / Print</button>'+(j.status==="PENDING"?'<button type="button" data-act="done" class="text-xs rounded-lg border font-bold px-3 py-2">Mark printed</button>':'')+'<button type="button" data-act="del" class="text-xs rounded-lg border border-rose-200 text-rose-700 font-bold px-3 py-2">Delete</button></div></div></article>').join("");
  host.querySelectorAll("[data-job]").forEach(card=>{
   const job=jobs.find(j=>j.id===card.dataset.job);
   card.querySelector("[data-act=open]").onclick=()=>openFile(job);
   const done=card.querySelector("[data-act=done]");
   if(done)done.onclick=async()=>{try{await api("mark-printed",{id:job.id});await refresh();}catch(e){alert(e.message);}};
   card.querySelector("[data-act=del]").onclick=async()=>{if(!confirm("Delete this request and its file?"))return;try{await api("delete-job",{id:job.id});await refresh();}catch(e){alert(e.message);}};
  });
 }catch(e){host.innerHTML='<div class="p-3 rounded-xl text-sm bg-rose-50 text-rose-800">'+esc(e.message||"Could not load print queue.")+'</div>';}
}
async function drawQr(){
 const box=$("qrp-qr");if(!box||box.dataset.done)return;
 try{await loadQr();box.dataset.done="1";box.replaceChildren();new window.QRCode(box,{text:printUrl(),width:220,height:220,correctLevel:window.QRCode.CorrectLevel.M});}
 catch(e){box.textContent=e.message;}
}
function install(){
 const portal=$("admin-portal-view"),btn=$("admin-nav-qr-print");
 if(!portal||!btn||$("admin-qr-print-overlay"))return;
 const overlay=document.createElement("div");
 overlay.id="admin-qr-print-overlay";
 overlay.className="fixed inset-0 z-[240] hidden overflow-y-auto bg-slate-950/60 p-3 sm:p-6";
 overlay.innerHTML='<div class="max-w-3xl mx-auto my-4 bg-slate-50 rounded-2xl shadow-2xl overflow-hidden"><div class="sticky top-0 z-10 flex items-center justify-between gap-3 bg-white border-b px-4 py-3"><div><h2 class="font-extrabold text-slate-900">QR se Print</h2><p class="text-xs text-slate-500">Scan, upload, print</p></div><button type="button" data-close class="rounded-xl px-4 py-2 bg-slate-100 text-slate-800 font-bold" aria-label="Close QR se Print">Close ✕</button></div><div class="p-3 sm:p-5 space-y-4"><section class="bg-white rounded-2xl border border-emerald-200 p-4 text-center"><h3 class="font-extrabold text-slate-900">School print QR</h3><p class="text-xs text-slate-500 mb-3">Parents, students and teachers scan this to send a file to the office. No login needed.</p><div id="qrp-qr" class="inline-block p-2 bg-white"></div><p id="qrp-link" class="text-[11px] text-slate-500 break-all mt-2"></p><div class="flex gap-2 justify-center mt-3"><button type="button" id="qrp-copy" class="text-xs rounded-lg border font-bold px-3 py-2">Copy link</button><button type="button" id="qrp-poster" class="text-xs rounded-lg bg-emerald-700 text-white font-bold px-3 py-2">Print QR poster</button></div></section><section class="bg-white rounded-2xl border border-slate-200 p-4"><div class="flex items-center justify-between gap-2 mb-3"><h3 class="font-extrabold text-slate-900">Print queue <span id="qrp-count" class="text-xs font-bold text-amber-700"></span></h3><button type="button" id="qrp-refresh" class="text-xs text-emerald-700 font-bold">Refresh</button></div><div id="qrp-list" class="space-y-3"></div></section></div></div>';
 document.body.appendChild(overlay);
 $("qrp-link").textContent=printUrl();
 const close=()=>{overlay.classList.add("hidden");window.hideAdminUtilityPage?.("qr-print",overlay);};
 window.openAdminQrPrint=function(){overlay.classList.remove("hidden");if(!window.showAdminUtilityPage?.("qr-print",overlay))return;drawQr();refresh();if(window.lucide)window.lucide.createIcons();};
 window.closeAdminQrPrint=close;
 overlay.querySelector("[data-close]").addEventListener("click",close);
 overlay.addEventListener("click",e=>{if(e.target===overlay)close();});
 $("qrp-refresh").addEventListener("click",refresh);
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
