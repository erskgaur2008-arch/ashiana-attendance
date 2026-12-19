(()=>{"use strict";
const slug=document.body?.dataset?.admissionSlug;if(!slug)return;
const SB="https://oalfzgluqroqbbrulhpr.supabase.co/functions/v1/public-website",KEY="sb_publishable_PND9f9FKbNrxlEakSgLKYA_5EsqLHkg";
let lastSignature="";
async function refresh(){
 try{
  const r=await fetch(SB,{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","apikey":KEY,"Authorization":"Bearer "+KEY},body:JSON.stringify({action:"list-admission-public"})});
  if(!r.ok)return;const d=await r.json(),x=(d.pages||[]).find(p=>p.slug===slug);if(!x)return;
  const signature=JSON.stringify(x);if(signature===lastSignature)return;lastSignature=signature;
  const h=document.querySelector(".hero h1"),intro=document.querySelector(".hero p");if(h)h.textContent=x.title;
  if(intro)intro.textContent=x.academic_session?"Official school admission information · Session "+x.academic_session:"Information published by Ashiana Public School.";
  const main=document.querySelector("main.content");if(!main)return;
  if(slug==="admission-enquiry"){
   let box=main.querySelector(".managed-admission-copy");
   if(!box){box=document.createElement("article");box.className="panel managed-admission-copy";const form=main.querySelector("form");if(form)form.parentElement.insertBefore(box,form);else main.prepend(box);}
   box.replaceChildren();const title=document.createElement("h2");title.textContent=x.title;const body=document.createElement("p");body.style.whiteSpace="pre-line";body.textContent=x.body;box.append(title,body);return;
  }
  const host=main.querySelector(".panel")||main.querySelector("#notices")||main;if(!host)return;
  host.replaceChildren();const title=document.createElement("h2");title.textContent=x.title;const body=document.createElement("p");body.style.whiteSpace="pre-line";body.textContent=x.body;host.append(title,body);
  if(x.document_url){const link=document.createElement("a");link.className="btn";link.href=x.document_url;link.target="_blank";link.rel="noopener";link.textContent="Open official school document ↗";host.append(link);}
 }catch(_){}
}
refresh();let inFlight=false;
const refreshVisible=async()=>{if(document.visibilityState!=="visible"||inFlight)return;inFlight=true;try{await refresh();}finally{inFlight=false;}};
window.addEventListener("ashiana:public-content-changed",event=>{if(event.detail?.table==="public_admission_content")refreshVisible();});
// Quiet recovery check only; normal updates arrive through Realtime.
setInterval(refreshVisible,300000);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")refreshVisible();});
window.addEventListener("focus",refreshVisible);
})();
// Realtime listener is loaded separately so the static page remains usable offline.
import("https://esm.sh/@supabase/supabase-js@2.45.4").then(({createClient})=>{
 const client=createClient("https://oalfzgluqroqbbrulhpr.supabase.co","sb_publishable_PND9f9FKbNrxlEakSgLKYA_5EsqLHkg");
 const channel=client.channel("ashiana-public-content").on("broadcast",{event:"content_changed"},({payload})=>window.dispatchEvent(new CustomEvent("ashiana:public-content-changed",{detail:payload||{}}))).subscribe();
 window.addEventListener("pagehide",()=>client.removeChannel(channel),{once:true});
}).catch(()=>{});