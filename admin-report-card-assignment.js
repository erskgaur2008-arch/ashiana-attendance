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
 host.innerHTML=rows.map(x=>'<article class="rounded-xl border border-slate-200 bg-white p-3"><div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div class="min-w-0"><div class="font-bold text-slate-900">'+esc(x.subject_name)+' <span class="font-normal text-slate-500">('+esc(x.subject_code||'')+')</span></div><div class="mt-1 text-[10px] text-slate-600">'+esc(x.session||'')+' · '+esc(x.term||'')+' · '+esc(x.exam_name)+' · '+esc(x.class_name)+' - '+esc(x.section)+'</div><div class="mt-1 text-[10px] text-slate-500">'+(x.grading_mode==='grade'?'Grade entry':'Maximum marks: '+esc(x.max_marks))+' · Publication: '+esc(x.publication_status||'DRAFT')+'</div></div><div class="flex shrink-0 gap-2"><button type="button" onclick="editAdminReportCardAssignment(\''+esc(x.id)+'\')" class="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-[10px] font-bold text-indigo-800">Edit</button><button type="button" onclick="deleteAdminReportCardAssignment(\''+esc(x.id)+'\')" class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] font-bold text-rose-800">Delete</button></div></div></article>').join('');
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