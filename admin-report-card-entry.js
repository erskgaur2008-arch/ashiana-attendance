(function(){
'use strict';
let options=[],sheet=null,selection=null,request=0;
const $=id=>document.getElementById(id);
const esc=value=>window.studentEscape?studentEscape(value):String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function feedback(messages,error=true){const host=$('admin-report-entry-feedback');if(!host)return;host.className='mt-3 rounded-xl border p-3 text-xs '+(error?'border-rose-200 bg-rose-50 text-rose-800':'border-emerald-200 bg-emerald-50 text-emerald-800');host.innerHTML=(Array.isArray(messages)?messages:[messages]).map(x=>'<p>'+esc(x)+'</p>').join('');}
async function loadOptions(){
 const cls=$('admin-report-entry-class-section'),host=$('admin-report-entry-sheet');if(!cls||!host)return;
 if((typeof currentAuthUser==='undefined'||currentAuthUser?.type!=='ADMIN')){host.textContent='Admin access is required.';return;}
 cls.innerHTML='<option value="">Loading classes...</option>';host.textContent='Loading report-card classes and exams...';
 try{
  const {data,error}=await supabaseClient.rpc('report_card_exam_options');if(error)throw error;options=Array.isArray(data)?data:[];
  const groups=new Map();options.forEach(x=>{const key=String(x.class_name)+'||'+String(x.section);if(!groups.has(key))groups.set(key,{class_name:x.class_name,section:x.section});});
  const sorted=[...groups.entries()].sort((a,b)=>(a[1].class_name+' '+a[1].section).localeCompare(b[1].class_name+' '+b[1].section,undefined,{numeric:true}));
  cls.innerHTML='<option value="">Select class / section</option>'+sorted.map(([k,x])=>'<option value="'+esc(k)+'">'+esc(x.class_name)+' - '+esc(x.section)+'</option>').join('');
  host.textContent=sorted.length?'Select a class / section, exam and subject.':'No active exam class/sections found. Configure exams and subjects first.';
 }catch(e){cls.innerHTML='<option value="">Could not load</option>';host.textContent='Unable to load options: '+(e?.message||e);}
}
function classChanged(){
 const [cl,se]=String($('admin-report-entry-class-section')?.value||'').split('||'),exam=$('admin-report-entry-exam'),sub=$('admin-report-entry-subject');
 sheet=null;selection=null;const rows=options.filter(x=>String(x.class_name)===cl&&String(x.section)===se);
 exam.innerHTML='<option value="">Select exam</option>'+rows.map(x=>'<option value="'+esc(x.exam_id)+'">'+esc(x.academic_session||'')+(x.academic_session?' · ':'')+esc(x.exam_name||'Exam')+'</option>').join('');
 exam.disabled=!rows.length;sub.innerHTML='<option value="">Select exam first</option>';sub.disabled=true;
 $('admin-report-entry-sheet').textContent=rows.length?'Select an exam.':'No configured exams for this class / section.';
}
async function loadSheet(){
 const [cl,se]=String($('admin-report-entry-class-section')?.value||'').split('||'),exam=$('admin-report-entry-exam'),sub=$('admin-report-entry-subject');
 selection=options.find(x=>String(x.exam_id)===String(exam.value)&&String(x.class_name)===cl&&String(x.section)===se);sheet=null;const id=++request;
 if(!selection)return;
 $('admin-report-entry-sheet').textContent='Loading students and subjects...';sub.disabled=true;
 try{
  const {data,error}=await supabaseClient.rpc('report_card_sheet',{p_exam_id:selection.exam_id,p_class:selection.class_name,p_section:selection.section});if(error)throw error;if(id!==request)return;
  sheet=data||{};const subjects=typeof reportCardSortSubjects==='function'?reportCardSortSubjects(sheet.subjects||[],cl,selection.report_card_format):(sheet.subjects||[]);
  sub.innerHTML='<option value="">Select subject</option>'+subjects.map(s=>'<option value="'+esc(s.subject_id)+'">'+esc(s.name)+(s.grade_only?' · Grade':' · Max '+esc(s.max_marks))+'</option>').join('');sub.disabled=!subjects.length;
  $('admin-report-entry-sheet').textContent=subjects.length?'Select a subject to show the student list.':'No active subjects configured for this exam.';
 }catch(e){if(id===request)$('admin-report-entry-sheet').textContent='Unable to load student list: '+(e?.message||e);}
}
function getSubject(){return sheet?.subjects?.find(s=>String(s.subject_id)===String($('admin-report-entry-subject')?.value));}
function render(){
 const host=$('admin-report-entry-sheet'),subject=getSubject();if(!sheet||!selection||!subject){if(host)host.textContent='Select a subject to show the student list.';return;}
 const students=sheet.students||[],byCell=new Map((sheet.marks||[]).map(m=>[m.student_id+'|'+m.subject_id,m])),locked=['SUBMITTED','APPROVED'].includes(String(sheet.status||'DRAFT').toUpperCase());
 const rows=students.map((s,i)=>{const m=byCell.get(s.student_id+'|'+subject.subject_id),v=m?.absent?'AB':subject.grade_only?(m?.grade||''):(m?.marks??'');return '<tr class="border-t"><td class="p-2">'+(i+1)+'</td><td class="p-2">'+esc(s.roll_no||'—')+'</td><td class="p-2 font-semibold">'+esc(s.name)+'<small class="block font-normal text-slate-500">'+esc(s.enroll_no)+'</small></td><td class="p-2"><input data-admin-report-value="'+i+'" value="'+esc(v)+'" '+(locked?'disabled':'')+' placeholder="'+(subject.grade_only?'A1–E / AB':'0–'+esc(subject.max_marks)+' / AB')+'" class="w-full min-w-24 rounded-lg border p-2"></td></tr>';}).join('');
 const status=String(sheet.status||'DRAFT').toUpperCase(),subjectMarks=(sheet.marks||[]).filter(m=>String(m.subject_id)===String(subject.subject_id)),hasSavedMarks=subjectMarks.length>0;
 const deleteButton=hasSavedMarks&&status!=='APPROVED'?'<button type="button" onclick="deleteAdminReportEntryMarks()" class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 font-bold text-rose-800">Delete Marks Entry</button>':'';
 host.innerHTML='<div class="flex flex-wrap items-center justify-between gap-2"><div><b class="rounded-full bg-slate-100 px-2 py-1">'+esc(status)+'</b><p class="mt-2">'+students.length+' students · '+esc(subject.name)+' · '+(subject.grade_only?'Grade entry':'Maximum: '+esc(subject.max_marks))+'</p></div><div class="flex flex-wrap gap-2"><button type="button" onclick="downloadAdminReportEntryCsv()" class="rounded-lg border bg-indigo-50 px-3 py-2 font-bold text-indigo-800">Download CSV</button><label for="admin-report-entry-file" class="cursor-pointer rounded-lg bg-indigo-700 px-3 py-2 font-bold text-white '+(locked?'pointer-events-none opacity-50':'')+'">Import CSV</label><input id="admin-report-entry-file" type="file" accept=".csv,text/csv" class="hidden" onchange="importAdminReportEntryCsv(this)" '+(locked?'disabled':'')+'></div></div><div class="mt-3 overflow-x-auto rounded-xl border"><table class="w-full min-w-[520px] text-left text-xs"><thead class="bg-slate-50"><tr><th class="p-2">#</th><th class="p-2">Roll No.</th><th class="p-2">Student / Admission No.</th><th class="p-2">'+(subject.grade_only?'Grade / AB':'Marks / AB')+'</th></tr></thead><tbody>'+rows+'</tbody></table></div><div id="admin-report-entry-feedback" class="hidden"></div><div class="mt-3 flex flex-wrap gap-2">'+(locked?'<p class="text-slate-500">This report card is locked while '+status.toLowerCase()+'. You may delete this subject entry to withdraw the submission; approved results cannot be deleted.</p>':'<button type="button" onclick="saveAdminReportEntryMarks()" class="rounded-xl bg-emerald-700 px-4 py-2.5 font-bold text-white">Save Marks</button><button type="button" onclick="submitAdminReportEntry()" class="rounded-xl bg-slate-800 px-4 py-2.5 font-bold text-white">Submit for Approval</button>')+deleteButton+'</div>';
}
function csvCell(v){return typeof teacherReportCardCsvCell==='function'?teacherReportCardCsvCell(v):'"'+String(v??'').replace(/"/g,'""')+'"';}
function csvHeader(s){return typeof teacherReportCardCsvHeader==='function'?teacherReportCardCsvHeader(s):(s.grade_only?s.name+' (Grade)':s.name+' (Max '+s.max_marks+')');}
function downloadCsv(){
 const s=getSubject();if(!s||!sheet)return;const marks=new Map((sheet.marks||[]).map(m=>[m.student_id+'|'+m.subject_id,m]));
 const rows=[['enroll_no','roll_no','student_name',csvHeader(s)],...(sheet.students||[]).map(st=>{const m=marks.get(st.student_id+'|'+s.subject_id);return [st.enroll_no,st.roll_no,st.name,m?.absent?'AB':s.grade_only?(m?.grade||''):(m?.marks??'')];})];
 const csv='\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n',url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='report-card-'+String(selection.exam_name||'exam').replace(/[^a-z0-9_-]+/gi,'-')+'-'+String(s.name||'subject').replace(/[^a-z0-9_-]+/gi,'-')+'.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function validate(values){
 const s=getSubject(),students=sheet.students||[],errors=[],rows=[];
 if(values.length!==students.length)errors.push('CSV must include every active student exactly once ('+students.length+' expected).');
 students.forEach((st,i)=>{const raw=String(values[i]??'').trim(),v=raw.toUpperCase();if(s.grade_only){if(v==='AB')rows.push({enroll_no:st.enroll_no,subject_code:s.code,grade:'',marks:'',absent:true});else if(!v)rows.push({enroll_no:st.enroll_no,subject_code:s.code,grade:'',marks:'',absent:false});else if(['A1','A2','B1','B2','C1','C2','D','E'].includes(v))rows.push({enroll_no:st.enroll_no,subject_code:s.code,grade:v,marks:'',absent:false});else errors.push(st.enroll_no+': invalid grade; use A1 to E or AB.');}else{if(v==='AB')rows.push({enroll_no:st.enroll_no,subject_code:s.code,grade:'',marks:'',absent:true});else if(!raw)rows.push({enroll_no:st.enroll_no,subject_code:s.code,grade:'',marks:'',absent:false});else if(/^\d{1,5}(?:\.\d{1,2})?$/.test(raw)&&Number(raw)<=Number(s.max_marks))rows.push({enroll_no:st.enroll_no,subject_code:s.code,grade:'',marks:raw,absent:false});else errors.push(st.enroll_no+': enter 0 to '+s.max_marks+' or AB.');}});
 return {rows,errors};
}
async function save(values){
 const s=getSubject();if(!selection||!s||!sheet)return;const input=values|| (sheet.students||[]).map((_,i)=>document.querySelector('[data-admin-report-value="'+i+'"]')?.value||'');
 const {rows,errors}=validate(input);if(errors.length){feedback(errors.slice(0,40));return;}
 try{const {data,error}=await supabaseClient.rpc('report_card_save_marks',{p_exam_id:selection.exam_id,p_class:selection.class_name,p_section:selection.section,p_rows:rows});if(error)throw error;if(!data?.success)throw new Error(data?.message||'Marks were not saved.');alert('Saved '+Number(data.saved||0)+' marks as draft.');const sid=$('admin-report-entry-subject').value;await loadSheet();$('admin-report-entry-subject').value=sid;render();}catch(e){feedback(e?.message||String(e));}
}
async function importCsv(input){
 try{const file=input?.files?.[0];if(!file)return;if(file.size>5*1024*1024)throw new Error('CSV must be 5 MB or smaller.');const parsed=parseTeacherReportCardCsv(await file.text());if(parsed.length<2)throw new Error('CSV has no student rows.');
 const s=getSubject(),expected=['enroll_no','roll_no','student_name',csvHeader(s)].map(x=>x.toLowerCase()),headers=parsed[0].map(x=>String(x||'').trim().toLowerCase());if(headers.length!==expected.length||expected.some(x=>!headers.includes(x)))throw new Error('CSV columns do not match this subject template. Download a fresh CSV.');
 const ei=headers.indexOf('enroll_no'),mi=headers.indexOf(csvHeader(s).toLowerCase()),students=sheet.students||[],roster=new Map(students.map(x=>[String(x.enroll_no||'').trim().toUpperCase(),x])),seen=new Set(),values=new Array(students.length);
 parsed.slice(1).forEach((row,i)=>{if(row.length!==headers.length)throw new Error('Invalid CSV column count at row '+(i+2));const key=String(row[ei]||'').trim().toUpperCase(),st=roster.get(key);if(!st)throw new Error('Unknown admission number at row '+(i+2));if(seen.has(key))throw new Error('Duplicate admission number: '+key);seen.add(key);values[students.indexOf(st)]=row[mi]||'';});
 if(seen.size!==students.length)throw new Error('CSV must include every active student exactly once.');await save(values);
 }catch(e){feedback(e?.message||String(e));}finally{if(input)input.value='';}
}
async function deleteMarks(){
 const subject=getSubject();if(!selection||!subject)return;
 const status=String(sheet?.status||'DRAFT').toUpperCase();
 if(status==='APPROVED'){feedback('Approved report-card entries cannot be deleted.');return;}
 if(!confirm('Delete all saved marks / grades for '+subject.name+' in '+selection.class_name+' - '+selection.section+'?'+(status==='SUBMITTED'?' This will also withdraw the submitted report card from the approval queue and return it to Draft.':'')+' This action cannot be undone.'))return;
 try{
  const {data,error}=await supabaseClient.rpc('report_card_admin_delete_marks',{p_exam_id:selection.exam_id,p_class:selection.class_name,p_section:selection.section,p_subject_id:subject.subject_id});
  if(error)throw error;if(!data?.success)throw new Error(data?.message||'Marks entry could not be deleted.');
  alert('Deleted '+Number(data.deleted||0)+' saved marks / grades.'+(data.submission_withdrawn?' Submission returned to Draft.':''));
  await loadSheet();$('admin-report-entry-subject').value=subject.subject_id;render();
 }catch(e){feedback(e?.message||String(e));}
}
async function submit(){
 if(!selection)return;if(!confirm('Submit marks for '+selection.class_name+' - '+selection.section+' to the approval queue?'))return;
 try{const {data,error}=await supabaseClient.rpc('report_card_submit',{p_exam_id:selection.exam_id,p_class:selection.class_name,p_section:selection.section});if(error)throw error;if(!data?.success)throw new Error(data?.message||'Submission failed.');alert('Report card submitted for approval.');await loadSheet();}catch(e){feedback(e?.message||String(e));}
}
window.adminReportEntryClassChanged=classChanged;window.loadAdminReportEntrySheet=loadSheet;window.renderAdminReportEntrySheet=render;window.downloadAdminReportEntryCsv=downloadCsv;window.importAdminReportEntryCsv=importCsv;window.saveAdminReportEntryMarks=()=>save();window.submitAdminReportEntry=submit;window.deleteAdminReportEntryMarks=deleteMarks;
const prior=window.loadAdminReportCards;
if(typeof prior==='function')window.loadAdminReportCards=function(){void loadOptions();return prior.apply(this,arguments);};
document.addEventListener('DOMContentLoaded',()=>{if($('admin-tab-report-cards')&&!$('admin-tab-report-cards').classList.contains('hidden'))void loadOptions();});
})();