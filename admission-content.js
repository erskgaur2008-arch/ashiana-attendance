(()=>{"use strict";
const slug=document.body?.dataset?.admissionSlug;if(!slug)return;
const SB="https://oalfzgluqroqbbrulhpr.supabase.co/functions/v1/public-website",KEY="sb_publishable_PND9f9FKbNrxlEakSgLKYA_5EsqLHkg";
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
(async()=>{try{const r=await fetch(SB,{method:"POST",headers:{"Content-Type":"application/json","apikey":KEY,"Authorization":"Bearer "+KEY},body:JSON.stringify({action:"list-admission-public"})});if(!r.ok)return;const d=await r.json(),x=(d.pages||[]).find(p=>p.slug===slug);if(!x)return;
const h=document.querySelector(".hero h1"),intro=document.querySelector(".hero p");if(h)h.textContent=x.title;if(intro&&x.academic_session)intro.textContent="Official school admission information · Session "+x.academic_session;
const main=document.querySelector("main.content");if(!main)return;
if(slug==="admission-enquiry"){const form=main.querySelector("form");if(form){const box=document.createElement("article");box.className="panel managed-admission-copy";const p=document.createElement("p");p.textContent=x.body;box.append(p);form.parentElement.insertBefore(box,form);}return;}
const host=main.querySelector(".panel")||main.querySelector("#notices")||main;
host.replaceChildren();const title=document.createElement("h2");title.textContent=x.title;const body=document.createElement("p");body.style.whiteSpace="pre-line";body.textContent=x.body;host.append(title,body);
if(x.document_url){const link=document.createElement("a");link.className="btn";link.href=x.document_url;link.target="_blank";link.rel="noopener";link.textContent="Open official school document ↗";host.append(link);}
}catch(_){/* Static source page remains available if the content service is offline. */}})();
})();