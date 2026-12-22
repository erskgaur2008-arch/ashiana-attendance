(function(){
'use strict';
let data={sessions:[],terms:[],exams:[],classes:[],subjects:[],assignments:[]},editingAssignmentId=null;
const $=id=>document.getElementById(id);
const esc=v=>window.studentEscape?studentEscape(v):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function feedback(message,error=true){const el=$('admin-report-assign-feedback');if(!el)return;el.className='mt-3 rounded-xl border p-3 text-xs '+(error?'border-rose-200 bg-rose-50 text-rose-800':'border-emerald-200 bg-emerald-50 text-emerald-800');el.textContent=message;}
async function loadOptions(){
 const term=$('admin-report-assign-term');if(!term)return;
 if(typeof currentAuthUser==='undefined'||currentAuthUser?.type!=='ADMIN')return;
 term.innerHTML='<option value="">Loading terms...</option>';
 try{
  const {data:result,error}=await supabaseClient.rpc('report_card_assignment_options');if(error)throw error;
  data=result||{};
  term.innerHTML='<option value="">Select term</option>'+(data.terms||[]).map(x=>'<option value="'+esc(x)+'">'+esc(x)+'</option>').join('');
  $('admin-report-assign-classes').innerHTML=(data.classes||[]).length?(data.classes||[]).map((x,i)=>'<label class="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50"><input type="checkbox" class="admin-report-assign-class" value="'+i+'"><span>'+esc(x.class_name)+' - '+esc(x.section)+'</span><small class="ml-auto text-slate-400">'+Number(x.student_count||0)+' students</small></label>').join(''):'No active classes / sections found.';
  $('admin-report-assign-subjects').innerHTML=(data.subjects||[]).length?(data.subjects||[]).map(x=>'<label class="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50"><input type="checkbox" class="admin-report-assign-subject" value="'+esc(x.id)+'"><span>'+esc(x.name)+'</span><small class="ml-auto text-slate-400">'+esc(x.code||'')+'</small></label>').join(''):'No active subjects found.';
  term.value='';examChanged();renderAssignments();
 }catch(e){term.innerHTML='<option value="">Could not load terms</option>';feedback(e?.message||String(e));}
}
function termChanged(){
 const term=$('admin-report-assign-term')?.value||'',exam=$('admin-report-assign-exam');
 const exams=(data.exams||[]).filter(x=>String(x.term)===term);
 exam.innerHTML='<option value="">Select exam</option>'+exams.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.session||'')+(x.session?' · ':'')+esc(x.name)+' ('+esc(x.status||'')+')</option>').join('');
 exam.disabled=!term||!exams.length;
}
function examChanged(){const id=$('admin-report-assign-exam')?.value||'',exam=(data.exams||[]).find(x=>String(x.id)===id);if(exam&&!editingAssignmentId)$('admin-report-assign-max').value=50;}
function modeChanged(){
 const grade=$('admin-report-assign-mode')?.value==='grade',input=$('admin-report-assign-max');
 input.disabled=grade;input.value=grade?'100':(input.value==='100'?'50':input.value);input.classList.toggle('bg-slate-100',grade);
}
function toggleAll(kind){const selector=kind==='classes'?'.admin-report-assign-class':'.admin-report-assign-subject',boxes=[...document.querySelectorAll(selector)],all=boxes.length&&boxes.every(x=>x.checked);boxes.forEach(x=>x.checked=!all);}
function renderAssignments(){
 const host=$('admin-report-assign-list');if(!host)return;
 const rows=data.assignments||[];
 if(!rows.length){host.innerHTML='<p class="rounded-xl border border-dashed p-4 text-center text-slate-500">No active exam and subject assignments found.</p>';return;}
 const groups=new Map();
 rows.forEach(x=>{
  const markKey=x.grading_mode==='grade'?'GRADE':'MARKS:'+String(x.max_marks);
  const key=[x.term||'',x.exam_id||'',markKey].join('|');
  if(!groups.has(key))groups.set(key,{term:x.term||'',exam_id:x.exam_id,exam_name:x.exam_name||'',session:x.session||'',markKey,grading_mode:x.grading_mode,max_marks:x.max_marks,classes:new Map(),subjects:new Map(),items:[]});
  const g=groups.get(key);
  g.classes.set(String(x.class_name)+'|'+String(x.section),{class_name:x.class_name,section:x.section});
  g.subjects.set(String(x.subject_id),{subject_name:x.subject_name,subject_code:x.subject_code||''});
  g.items.push(x);
 });
 const list=[...groups.values()].sort((a,b)=>a.term.localeCompare(b.term)||a.exam_name.localeCompare(b.exam_name)||a.markKey.localeCompare(b.markKey));
 const compactClassList=values=>{
  if(values.length<=8)return values.map(v=>'<span class="ashiana-assign-chip">'+esc(v)+'</span>').join(' ');
  const shown=values.slice(0,6).map(v=>'<span class="ashiana-assign-chip">'+esc(v)+'</span>').join(' ');
  const hidden=values.slice(6).map(v=>'<span class="ashiana-assign-chip">'+esc(v)+'</span>').join(' ');
  return shown+' <details class="ashiana-more-chips"><summary>+'+(values.length-6)+' more</summary><div class="ashiana-more-chips-body">'+hidden+'</div></details>';
 };
 const cellList=values=>values.map(v=>'<span class="ashiana-assign-chip is-subject">'+esc(v)+'</span>').join(' ');
 const body=list.map((g,index)=>{
  const classes=[...g.classes.values()].sort((a,b)=>(a.class_name+' '+a.section).localeCompare(b.class_name+' '+b.section)).map(x=>x.class_name+' - '+x.section);
  const subjects=[...g.subjects.values()].sort((a,b)=>a.subject_name.localeCompare(b.subject_name)).map(x=>x.subject_name+(x.subject_code?' ('+x.subject_code+')':''));
  const isGrade=g.grading_mode==='grade';
  const mark='<span class="ashiana-marks-pill '+(isGrade?'is-grade':'is-marks')+'">'+(isGrade?'Grade':'Max '+esc(g.max_marks)+' marks')+'</span>';
  const detailRows=g.items.slice().sort((a,b)=>(a.class_name+' '+a.section+' '+a.subject_name).localeCompare(b.class_name+' '+b.section+' '+b.subject_name)).map(x=>'<tr class="border-t border-slate-100"><td class="p-2 whitespace-nowrap">'+esc(x.class_name)+' - '+esc(x.section)+'</td><td class="p-2">'+esc(x.subject_name)+'</td><td class="p-2 whitespace-nowrap"><button type="button" onclick="editAdminReportCardAssignment(\''+esc(x.id)+'\')" class="ashiana-tem-mini-btn">Edit</button> <button type="button" onclick="deleteAdminReportCardAssignment(\''+esc(x.id)+'\')" class="ashiana-tem-mini-btn is-danger">Delete</button></td></tr>').join('');
  return '<tr class="border-t border-slate-200 align-top"><td class="p-3 whitespace-nowrap font-bold text-slate-800">'+esc(g.session)+'<div class="mt-1"><span class="ashiana-tem-pill">'+esc(g.term)+'</span></div></td><td class="p-3 whitespace-nowrap font-extrabold text-slate-900">'+esc(g.exam_name)+'</td><td class="p-3 min-w-[240px]"><div class="flex flex-wrap gap-1.5 items-center">'+compactClassList(classes)+'</div><div class="mt-1.5 text-[11px] text-slate-500 font-medium">'+classes.length+' class / section(s)</div></td><td class="p-3 whitespace-nowrap">'+mark+'</td><td class="p-3 min-w-[200px]"><div class="flex flex-wrap gap-1.5">'+cellList(subjects)+'</div><div class="mt-1.5 text-[11px] text-slate-500 font-medium">'+subjects.length+' subject(s)</div></td><td class="p-3 whitespace-nowrap"><details class="ashiana-manage-details"><summary class="ashiana-manage-btn">Manage ('+g.items.length+')</summary><div class="ashiana-manage-panel"><table class="w-full text-left text-[11px]"><thead class="bg-slate-50"><tr><th class="p-2">Class / Section</th><th class="p-2">Subject</th><th class="p-2">Actions</th></tr></thead><tbody>'+detailRows+'</tbody></table></div></details></td></tr>';
 }).join('');
 host.innerHTML='<div class="overflow-x-auto rounded-xl border border-slate-200"><table class="w-full min-w-[760px] border-collapse text-left text-xs"><thead class="bg-slate-50"><tr><th class="p-3">Term</th><th class="p-3">Exam</th><th class="p-3">Classes</th><th class="p-3">Marks</th><th class="p-3">Subjects</th><th class="p-3">Manage</th></tr></thead><tbody>'+body+'</tbody></table></div><p class="mt-2 text-[10px] text-slate-500">Assignments are grouped by term, exam and identical marks / grade setting. Expand Manage to edit or delete an individual class-subject assignment. No exam or marks are deleted by this view.</p>';
}
function setEditControls(on){
 ['admin-report-assign-term','admin-report-assign-exam'].forEach(id=>{if($(id))$(id).disabled=on;});
 document.querySelectorAll('.admin-report-assign-class,.admin-report-assign-subject').forEach(x=>x.disabled=on);
 const save=$('admin-report-assign-save'),cancel=$('admin-report-assign-cancel');
 if(save)save.textContent=on?'Save Assignment Changes':'Submit & Save Assignments';
 if(cancel)cancel.classList.toggle('hidden',!on);
}
function editAssignment(id){
 const x=(data.assignments||[]).find(a=>String(a.id)===String(id));if(!x)return;
 editingAssignmentId=x.id;
 $('admin-report-assign-term').value=x.term||'';termChanged();
 $('admin-report-assign-exam').value=x.exam_id;
 $('admin-report-assign-max').value=x.max_marks;
 $('admin-report-assign-mode').value=x.grading_mode||'marks';modeChanged();
 setEditControls(true);
 feedback('Editing '+x.subject_name+' for '+x.class_name+' - '+x.section+'. Only maximum marks and assessment type can be changed here.',false);
 $('admin-report-assign-save')?.scrollIntoView({behavior:'smooth',block:'center'});
}
function cancelEdit(){
 editingAssignmentId=null;setEditControls(false);$('admin-report-assign-term').value='';termChanged();
 document.querySelectorAll('.admin-report-assign-class,.admin-report-assign-subject').forEach(x=>x.checked=false);
 $('admin-report-assign-mode').value='marks';$('admin-report-assign-max').value=50;modeChanged();
 feedback('Edit cancelled.',false);
}
async function deleteAssignment(id){
 const x=(data.assignments||[]).find(a=>String(a.id)===String(id));if(!x)return;
 if(!confirm('Remove '+x.subject_name+' from '+x.exam_name+' · '+x.class_name+' - '+x.section+'? The assignment will be hidden from marks entry. Existing saved marks will be preserved and can reappear if the subject is assigned again.'))return;
 try{const {data:result,error}=await supabaseClient.rpc('report_card_admin_delete_assignment',{p_assignment_id:id});if(error)throw error;if(!result?.success)throw new Error(result?.message||'Assignment could not be removed.');feedback('Assignment removed. Existing marks were retained.',false);await loadOptions();if(typeof window.loadAdminReportCards==='function')await window.loadAdminReportCards();}
 catch(e){feedback(e?.message||String(e));}
}
async function save(){
 const mode=$('admin-report-assign-mode')?.value,max=Number($('admin-report-assign-max')?.value);
 if(mode==='marks'&&(!Number.isFinite(max)||max<=0||max>1000))return feedback('Maximum marks must be greater than 0 and no more than 1000.');
 const btn=$('admin-report-assign-save');if(btn){btn.disabled=true;btn.textContent='Saving...';}
 try{
  if(editingAssignmentId){
   const {data:result,error}=await supabaseClient.rpc('report_card_admin_update_assignment',{p_assignment_id:editingAssignmentId,p_max_marks:mode==='grade'?100:max,p_grading_mode:mode});
   if(error)throw error;if(!result?.success)throw new Error(result?.message||'Assignment was not updated.');
   editingAssignmentId=null;setEditControls(false);feedback('Assignment updated successfully.',false);await loadOptions();
  }else{
   const examId=$('admin-report-assign-exam')?.value,term=$('admin-report-assign-term')?.value;
   const classes=[...document.querySelectorAll('.admin-report-assign-class:checked')].map(x=>data.classes[Number(x.value)]).filter(Boolean);
   const subjects=[...document.querySelectorAll('.admin-report-assign-subject:checked')].map(x=>x.value);
   if(!term||!examId)return feedback('Select a term and exam.');
   if(!classes.length)return feedback('Select at least one class / section.');
   if(!subjects.length)return feedback('Select at least one subject.');
   const exam=(data.exams||[]).find(x=>String(x.id)===String(examId));
   if(!exam||String(exam.term)!==String(term))return feedback('The selected exam does not belong to this term.');
   if(!confirm('Save '+subjects.length+' subject assignment(s) for '+classes.length+' class / section(s) in '+exam.name+'? Existing unselected active subjects in these class/exam combinations will be deactivated; saved marks are retained.'))return;
   const {data:result,error}=await supabaseClient.rpc('report_card_assign_exam_subjects',{p_exam_id:examId,p_term:term,p_classes:classes.map(x=>({class_name:x.class_name,section:x.section})),p_subject_ids:subjects,p_max_marks:mode==='grade'?100:max,p_grading_mode:mode});
   if(error)throw error;if(!result?.success)throw new Error(result?.message||'Assignments were not saved.');
   feedback('Saved successfully: '+Number(result.classes_saved||0)+' class / section(s), '+Number(result.subject_assignments_saved||0)+' subject assignments.',false);
   await loadOptions();
  }
  if(typeof window.loadAdminReportCards==='function')await window.loadAdminReportCards();
 }catch(e){feedback(e?.message||String(e));}
 finally{if(btn){btn.disabled=false;btn.textContent=editingAssignmentId?'Save Assignment Changes':'Submit & Save Assignments';}}
}
window.adminReportAssignTermChanged=termChanged;window.adminReportAssignExamChanged=examChanged;window.adminReportAssignModeChanged=modeChanged;window.adminReportAssignToggleAll=toggleAll;
window.saveAdminReportCardAssignments=save;window.editAdminReportCardAssignment=editAssignment;window.deleteAdminReportCardAssignment=deleteAssignment;window.cancelAdminReportCardAssignmentEdit=cancelEdit;window.refreshAdminReportCardAssignments=loadOptions;
const prior=window.loadAdminReportCards;
if(typeof prior==='function')window.loadAdminReportCards=function(){void loadOptions();return prior.apply(this,arguments);};
document.addEventListener('DOMContentLoaded',()=>{if($('admin-report-assign-term'))void loadOptions();});
})();