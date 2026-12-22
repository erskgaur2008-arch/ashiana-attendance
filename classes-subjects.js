/* Shared class, section, and subject catalogue for Ashiana Attendance. */
(function () {
  'use strict';

  const SCHOOL = 'ashiana';
  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const db = async () => {
    if (window.__ashianaGetMainSupabaseClient) return await window.__ashianaGetMainSupabaseClient();
    if (typeof supabaseClient !== 'undefined' && supabaseClient) return supabaseClient;
    throw new Error('The school database connection is not ready.');
  };
  const isAdmin = () => typeof currentAuthUser !== 'undefined' && String(currentAuthUser?.type || '').toUpperCase() === 'ADMIN';

  let classes = [], sections = [], subjects = [], assignments = [];
  let selectedClassId = '', loading = false, saving = false;

  function notify(message, type = 'info') {
    if (window.showToast) window.showToast(message, type);
    else alert(message);
  }

  function setStatus(message, isError = false) {
    const status = $('classes-subjects-status');
    if (!status) return;
    status.textContent = message;
    status.className = 'rounded-xl p-3 text-xs ' + (isError ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800');
  }

  function selectedClass() {
    return classes.find(row => String(row.id) === String(selectedClassId)) || null;
  }

  function classSections(classId = selectedClassId, activeOnly = true) {
    return sections.filter(row => String(row.class_id) === String(classId) && (!activeOnly || row.active));
  }

  function classAssignments(classId = selectedClassId) {
    return new Set(assignments.filter(row => String(row.class_id) === String(classId) && row.active).map(row => String(row.subject_id)));
  }

  function ensureModal() {
    if ($('admin-classes-subjects-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'admin-classes-subjects-modal';
    modal.className = 'hidden fixed inset-0 z-[10040] overflow-y-auto bg-slate-950/60 p-2 sm:p-5';
    modal.innerHTML = `
      <section class="mx-auto my-2 sm:my-6 w-full max-w-6xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header class="flex items-center justify-between gap-3 bg-emerald-950 px-4 py-4 text-white sm:px-6">
          <div><p class="text-[10px] font-bold uppercase tracking-[.18em] text-emerald-200">Students &amp; academics</p><h2 class="text-lg font-extrabold sm:text-xl">Classes &amp; Subjects</h2><p class="mt-1 text-xs text-emerald-100">Set up classes, sections, and the subjects used by exams, report cards, admit cards, and date sheets.</p></div>
          <button type="button" id="classes-subjects-close" class="rounded-xl bg-white/10 px-3 py-2 text-sm font-bold">Back</button>
        </header>
        <div class="space-y-4 p-4 sm:p-6">
          <div class="grid gap-4 lg:grid-cols-[minmax(230px,.72fr)_minmax(0,1.7fr)]">
            <section class="rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
              <h3 class="text-sm font-extrabold text-slate-900">Classes</h3>
              <form id="classes-subjects-class-form" class="mt-3 flex gap-2">
                <label class="sr-only" for="classes-subjects-class-name">New class name</label>
                <input id="classes-subjects-class-name" required maxlength="80" class="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white p-2.5 text-xs" placeholder="e.g. XI or Nursery">
                <button id="classes-subjects-add-class" type="submit" class="shrink-0 rounded-xl bg-emerald-800 px-3 py-2 text-xs font-bold text-white">Add</button>
              </form>
              <div id="classes-subjects-class-list" class="mt-3 max-h-[48vh] space-y-1 overflow-y-auto"><p class="p-3 text-xs text-slate-500">Loading classes…</p></div>
            </section>
            <div id="classes-subjects-details" class="space-y-4"><div class="rounded-2xl border border-slate-200 p-5 text-sm text-slate-500">Choose a class to manage its sections and subjects.</div></div>
          </div>
          <p id="classes-subjects-status" class="rounded-xl bg-slate-50 p-3 text-xs text-slate-600" role="status" aria-live="polite">Changes are saved to the shared school catalogue.</p>
        </div>
      </section>`;
    document.body.appendChild(modal);
    $('classes-subjects-close').addEventListener('click', window.closeClassesSubjects);
    modal.addEventListener('click', event => { if (event.target === modal) window.closeClassesSubjects(); });
    $('classes-subjects-class-form').addEventListener('submit', addClass);
    modal.addEventListener('submit', event => {
      if (event.target?.id === 'classes-subjects-section-form') addSection(event);
      if (event.target?.id === 'classes-subjects-subject-form') addSubject(event);
    });
    modal.addEventListener('click', event => {
      const classButton = event.target.closest('[data-catalog-class]');
      if (classButton) { selectedClassId = classButton.dataset.catalogClass; render(); return; }
      const sectionButton = event.target.closest('[data-archive-section]');
      if (sectionButton) { setSectionActive(sectionButton.dataset.archiveSection, sectionButton.dataset.active !== 'true'); return; }
      const editSectionButton = event.target.closest('[data-edit-section]');
      if (editSectionButton) { editSection(editSectionButton.dataset.editSection); return; }
      const deleteSectionButton = event.target.closest('[data-delete-section]');
      if (deleteSectionButton) { deleteSection(deleteSectionButton.dataset.deleteSection); return; }
      const editSubjectButton = event.target.closest('[data-edit-subject]');
      if (editSubjectButton) { editSubject(editSubjectButton.dataset.editSubject); return; }
      const deleteSubjectButton = event.target.closest('[data-delete-subject]');
      if (deleteSubjectButton) { deleteSubject(deleteSubjectButton.dataset.deleteSubject); return; }
      const subjectToggle = event.target.closest('[data-catalog-subject-row]');
      if (subjectToggle && !event.target.matches('input,button')) {
        const input = subjectToggle.querySelector('input[type="checkbox"]');
        if (input) { input.checked = !input.checked; setSubjectAssigned(input.dataset.catalogSubject, input.checked); }
      }
    });
    modal.addEventListener('change', event => {
      if (event.target.matches('[data-catalog-subject]')) setSubjectAssigned(event.target.dataset.catalogSubject, event.target.checked);
    });
  }

  async function load() {
    if (loading) return;
    loading = true;
    setStatus('Loading classes, sections, and subjects…');
    try {
      const client = await db();
      const [classResult, sectionResult, subjectResult, assignmentResult] = await Promise.all([
        client.from('school_classes').select('id,class_name,sort_order,active').eq('school_code', SCHOOL).order('sort_order').order('class_name'),
        client.from('school_class_sections').select('id,class_id,section,active').eq('school_code', SCHOOL).order('section'),
        client.from('school_subjects').select('id,subject_code,subject_name,active,default_grading_mode').eq('school_code', SCHOOL).order('subject_name'),
        client.from('school_class_subjects').select('id,class_id,subject_id,active').eq('school_code', SCHOOL)
      ]);
      for (const result of [classResult, sectionResult, subjectResult, assignmentResult]) if (result.error) throw result.error;
      classes = classResult.data || [];
      sections = sectionResult.data || [];
      subjects = subjectResult.data || [];
      assignments = assignmentResult.data || [];
      if (!classes.some(row => String(row.id) === String(selectedClassId))) selectedClassId = classes.find(row => row.active)?.id || classes[0]?.id || '';
      render();
      setStatus(classes.length + ' class(es), ' + sections.filter(row => row.active).length + ' active section(s), and ' + subjects.filter(row => row.active).length + ' active subject(s) loaded.');
    } catch (error) {
      setStatus(error.message || 'Could not load the school catalogue.', true);
    } finally { loading = false; }
  }

  function render() {
    renderClassList();
    renderClassDetails();
    if (window.lucide) window.lucide.createIcons();
  }

  function renderClassList() {
    const host = $('classes-subjects-class-list');
    if (!host) return;
    if (!classes.length) {
      host.innerHTML = '<p class="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-xs text-slate-500">No classes configured yet. Add a class above.</p>';
      return;
    }
    host.innerHTML = classes.map(row => {
      const count = classSections(row.id).length;
      const isSelected = String(row.id) === String(selectedClassId);
      return '<button type="button" data-catalog-class="' + esc(row.id) + '" class="flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left ' + (isSelected ? 'border-emerald-300 bg-emerald-50 text-emerald-950' : 'border-transparent bg-white text-slate-700 hover:border-slate-200') + '"><span class="min-w-0 flex-1 truncate text-xs font-extrabold">' + esc(row.class_name) + '</span><span class="rounded-full bg-white px-2 py-1 text-[9px] font-bold text-slate-500">' + count + ' sections</span>' + (row.active ? '' : '<span class="text-[9px] font-bold text-slate-400">Archived</span>') + '</button>';
    }).join('');
  }

  function renderClassDetails() {
    const host = $('classes-subjects-details');
    const row = selectedClass();
    if (!host) return;
    if (!row) {
      host.innerHTML = '<div class="rounded-2xl border border-slate-200 p-5 text-sm text-slate-500">Choose a class to manage its sections and subjects.</div>';
      return;
    }
    const assigned = classAssignments(row.id);
    const sectionRows = classSections(row.id, false);
    const sectionMarkup = sectionRows.length ? sectionRows.map(section => '<div class="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2"><span class="min-w-0 flex-1 text-xs font-bold text-slate-800">Section ' + esc(section.section) + '</span><span class="text-[9px] font-bold ' + (section.active ? 'text-emerald-700' : 'text-slate-400') + '">' + (section.active ? 'Active' : 'Archived') + '</span><button type="button" data-edit-section="' + esc(section.id) + '" class="rounded-lg border border-sky-200 px-2 py-1 text-[9px] font-bold text-sky-800">Edit</button><button type="button" data-delete-section="' + esc(section.id) + '" class="rounded-lg border border-rose-200 px-2 py-1 text-[9px] font-bold text-rose-700">Delete</button><button type="button" data-archive-section="' + esc(section.id) + '" data-active="' + String(section.active) + '" class="rounded-lg border px-2 py-1 text-[9px] font-bold ' + (section.active ? 'border-slate-200 text-slate-600' : 'border-emerald-200 text-emerald-800') + '">' + (section.active ? 'Archive' : 'Restore') + '</button></div>').join('') : '<p class="text-xs text-slate-500">No sections have been added to this class.</p>';
    const activeSubjects = subjects.filter(subject => subject.active);
    const subjectMarkup = activeSubjects.length ? activeSubjects.map(subject => '<div data-catalog-subject-row="' + esc(subject.id) + '" class="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 hover:border-emerald-300"><label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2"><input type="checkbox" data-catalog-subject="' + esc(subject.id) + '" ' + (assigned.has(String(subject.id)) ? 'checked' : '') + ' class="h-4 w-4 accent-emerald-700"><span class="min-w-0 flex-1"><b class="block truncate text-xs text-slate-800">' + esc(subject.subject_name) + '</b><small class="text-[9px] text-slate-500">' + esc(subject.subject_code) + ' · ' + (subject.default_grading_mode === 'grade' ? 'Grade only' : 'Marks') + '</small></span></label><button type="button" data-edit-subject="' + esc(subject.id) + '" class="rounded-lg border border-sky-200 px-2 py-1 text-[9px] font-bold text-sky-800">Edit</button><button type="button" data-delete-subject="' + esc(subject.id) + '" class="rounded-lg border border-rose-200 px-2 py-1 text-[9px] font-bold text-rose-700">Delete</button></div>').join('') : '<p class="text-xs text-slate-500">Create a subject below, then assign it to this class.</p>';
    host.innerHTML = '<section class="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4"><p class="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Selected class</p><h3 class="mt-1 text-lg font-extrabold text-slate-900">' + esc(row.class_name) + '</h3><p class="mt-1 text-[10px] leading-relaxed text-slate-600">Assigned subjects are shared with active-session exams, report cards, admit cards, and date sheets. Completed-session records stay intact.</p></section>' +
      '<section class="rounded-2xl border border-slate-200 p-4"><div class="flex flex-wrap items-start justify-between gap-2"><div><h4 class="text-sm font-extrabold text-slate-900">Sections</h4><p class="mt-1 text-[10px] text-slate-500">Add the sections available in this class.</p></div><span class="text-[10px] font-bold text-slate-500">' + sectionRows.filter(x => x.active).length + ' active</span></div><form id="classes-subjects-section-form" class="mt-3 flex gap-2"><label class="sr-only" for="classes-subjects-section-name">New section name</label><input id="classes-subjects-section-name" required maxlength="20" class="min-w-0 flex-1 rounded-xl border border-slate-300 p-2.5 text-xs" placeholder="e.g. A"><button type="submit" class="rounded-xl bg-emerald-800 px-3 py-2 text-xs font-bold text-white">Add section</button></form><div class="mt-3 grid gap-2 sm:grid-cols-2">' + sectionMarkup + '</div></section>' +
      '<section class="rounded-2xl border border-slate-200 p-4"><div class="flex flex-wrap items-start justify-between gap-2"><div><h4 class="text-sm font-extrabold text-slate-900">Subjects for ' + esc(row.class_name) + '</h4><p class="mt-1 text-[10px] text-slate-500">Select every subject taught to this class. New assignments are added to the active session exam setup.</p></div><span class="text-[10px] font-bold text-slate-500">' + assigned.size + ' assigned</span></div><div class="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">' + subjectMarkup + '</div><details class="mt-4 rounded-xl border border-dashed border-slate-300 p-3" open><summary class="cursor-pointer text-xs font-bold text-emerald-900">Create subject or assign it to multiple classes</summary><form id="classes-subjects-subject-form" class="mt-3 space-y-3"><div class="grid gap-2 sm:grid-cols-3"><label class="text-[10px] font-bold text-slate-600">Subject code<input id="classes-subject-code" required maxlength="20" class="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-xs" placeholder="SCI"></label><label class="text-[10px] font-bold text-slate-600">Subject name<input id="classes-subject-name" required maxlength="80" class="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-xs" placeholder="Science"></label><label class="text-[10px] font-bold text-slate-600">Assessment type<select id="classes-subject-grading" class="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs"><option value="marks">Marks</option><option value="grade">Grade only</option></select></label></div><fieldset class="rounded-xl bg-slate-50 p-3"><legend class="px-1 text-[10px] font-bold text-slate-700">Assign to classes</legend><div class="grid grid-cols-2 gap-2 sm:grid-cols-4">' + classes.filter(item => item.active).map(item => '<label class="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white p-2 text-[10px] font-semibold text-slate-700"><input type="checkbox" data-subject-target-class="' + esc(item.id) + '" ' + (String(item.id) === String(row.id) ? 'checked' : '') + ' class="h-4 w-4 accent-emerald-700">' + esc(item.class_name) + '</label>').join('') + '</div></fieldset><button type="submit" class="rounded-lg bg-indigo-700 px-4 py-2.5 text-xs font-bold text-white">Create / assign subject to selected classes</button><p class="text-[10px] text-slate-500">To assign an existing subject, enter its exact existing code and name, then select the required classes. Existing examination records are preserved.</p></form></details></section>';
  }


  async function editSection(sectionId) {
    if (!isAdmin() || saving) return;
    const section = sections.find(row => String(row.id) === String(sectionId));
    if (!section) return;
    const nextName = window.prompt('Enter the new section name:', section.section);
    if (nextName === null) return;
    saving = true;
    try {
      const client = await db();
      const result = await client.rpc('admin_rename_school_class_section', { p_section_id: sectionId, p_new_section: nextName.trim() });
      if (result.error) throw result.error;
      await load();
      setStatus('Section renamed. Student, exam, and publication references were updated together.');
    } catch (error) { setStatus(error.message || 'Could not rename the section.', true); }
    finally { saving = false; }
  }

  async function deleteSection(sectionId) {
    if (!isAdmin() || saving) return;
    const section = sections.find(row => String(row.id) === String(sectionId));
    if (!section || !window.confirm('Permanently delete Section ' + section.section + '? This is allowed only when no student or exam records reference it. Otherwise, archive the section.')) return;
    saving = true;
    try {
      const client = await db();
      const result = await client.rpc('admin_delete_school_class_section', { p_section_id: sectionId });
      if (result.error) throw result.error;
      await load();
      setStatus('Section deleted.');
    } catch (error) { setStatus(error.message || 'Could not delete the section.', true); }
    finally { saving = false; }
  }

  async function editSubject(subjectId) {
    if (!isAdmin() || saving) return;
    const subject = subjects.find(row => String(row.id) === String(subjectId));
    if (!subject) return;
    const nextName = window.prompt('Subject name:', subject.subject_name);
    if (nextName === null) return;
    const nextCode = window.prompt('Subject code:', subject.subject_code);
    if (nextCode === null) return;
    const nextMode = window.prompt('Assessment type: enter "marks" or "grade".', subject.default_grading_mode);
    if (nextMode === null) return;
    const gradingMode = nextMode.trim().toLowerCase();
    if (!['marks', 'grade'].includes(gradingMode)) return notify('Assessment type must be marks or grade.', 'error');
    saving = true;
    try {
      const client = await db();
      const result = await client.from('school_subjects').update({
        subject_name: nextName.trim(),
        subject_code: nextCode.trim().toUpperCase(),
        default_grading_mode: gradingMode
      }).eq('id', subjectId).eq('school_code', SCHOOL);
      if (result.error) throw result.error;
      await load();
      setStatus('Subject updated. Existing exam mappings continue to reference the same subject record.');
    } catch (error) { setStatus(error.message || 'Could not update the subject.', true); }
    finally { saving = false; }
  }

  async function deleteSubject(subjectId) {
    if (!isAdmin() || saving) return;
    const subject = subjects.find(row => String(row.id) === String(subjectId));
    if (!subject || !window.confirm('Permanently delete ' + subject.subject_name + '? This is allowed only when no examination records use it. Otherwise, archive it by unchecking it for each class.')) return;
    saving = true;
    try {
      const client = await db();
      const result = await client.rpc('admin_delete_school_subject', { p_subject_id: subjectId });
      if (result.error) throw result.error;
      await load();
      setStatus('Subject deleted.');
    } catch (error) { setStatus(error.message || 'Could not delete the subject.', true); }
    finally { saving = false; }
  }

  async function addClass(event) {
    event.preventDefault();
    if (!isAdmin() || saving) return;
    const input = $('classes-subjects-class-name');
    const className = String(input?.value || '').trim();
    if (!className) return;
    saving = true;
    try {
      const client = await db();
      const result = await client.from('school_classes').insert({ school_code: SCHOOL, class_name: className }).select('id').single();
      if (result.error) throw result.error;
      selectedClassId = result.data.id;
      input.value = '';
      await load();
      setStatus('Class ' + className + ' created. Add its sections and subjects.');
    } catch (error) { setStatus(error.message || 'Could not create the class.', true); }
    finally { saving = false; }
  }

  async function addSection(event) {
    event.preventDefault();
    if (!isAdmin() || saving || !selectedClass()) return;
    const input = $('classes-subjects-section-name');
    const section = String(input?.value || '').trim();
    if (!section) return;
    saving = true;
    try {
      const client = await db();
      const result = await client.from('school_class_sections').upsert({ school_code: SCHOOL, class_id: selectedClassId, section, active: true }, { onConflict: 'class_id,section' });
      if (result.error) throw result.error;
      input.value = '';
      await load();
      setStatus('Section ' + section + ' added to ' + (selectedClass()?.class_name || 'the class') + '.');
    } catch (error) { setStatus(error.message || 'Could not save the section.', true); }
    finally { saving = false; }
  }

  async function addSubject(event) {
    event.preventDefault();
    if (!isAdmin() || saving || !selectedClass()) return;
    const subjectCode = String($('classes-subject-code')?.value || '').trim().toUpperCase();
    const subjectName = String($('classes-subject-name')?.value || '').trim();
    const gradingMode = $('classes-subject-grading')?.value === 'grade' ? 'grade' : 'marks';
    if (!subjectCode || !subjectName) return;
    saving = true;
    try {
      const client = await db();
      let subject = subjects.find(row => row.subject_code.toLowerCase() === subjectCode.toLowerCase() || row.subject_name.toLowerCase() === subjectName.toLowerCase());
      if (subject) {
        if (!subject.active) throw new Error('A matching subject is archived. Restore it before assigning it.');
        if (subject.subject_code.toLowerCase() !== subjectCode.toLowerCase() || subject.subject_name.toLowerCase() !== subjectName.toLowerCase()) {
          throw new Error('That subject code or name is already used by “' + subject.subject_code + ' · ' + subject.subject_name + '”. Enter both the existing code and name to assign it.');
        }
      } else {
        const created = await client.from('school_subjects').insert({ school_code: SCHOOL, subject_code: subjectCode, subject_name: subjectName, default_grading_mode: gradingMode, active: true }).select('id').single();
        if (created.error) throw created.error;
        subject = { id: created.data.id };
      }
      const classIds = Array.from(document.querySelectorAll('[data-subject-target-class]:checked')).map(input => input.dataset.subjectTargetClass);
      if (!classIds.length) throw new Error('Select at least one class for this subject.');
      const assigned = await client.rpc('admin_assign_subject_to_classes', { p_subject_id: subject.id, p_class_ids: classIds });
      if (assigned.error) throw assigned.error;
      await load();
      setStatus(subjectCode + ' · ' + subjectName + ' assigned to ' + classIds.length + ' class(es).');
    } catch (error) { setStatus(error.message || 'Could not create or assign the subject.', true); }
    finally { saving = false; }
  }

  async function setSubjectAssigned(subjectId, active) {
    if (!isAdmin() || saving || !selectedClass()) return;
    const subject = subjects.find(row => String(row.id) === String(subjectId));
    if (!subject) return;
    saving = true;
    try {
      const client = await db();
      const result = await client.from('school_class_subjects').upsert({ school_code: SCHOOL, class_id: selectedClassId, subject_id: subject.id, active }, { onConflict: 'class_id,subject_id' });
      if (result.error) throw result.error;
      assignments = assignments.filter(row => !(String(row.class_id) === String(selectedClassId) && String(row.subject_id) === String(subjectId)));
      assignments.push({ class_id: selectedClassId, subject_id: subjectId, active });
      render();
      setStatus(subject.subject_name + (active ? ' assigned to ' : ' removed from ') + (selectedClass()?.class_name || 'the class') + '.');
    } catch (error) { setStatus(error.message || 'Could not update the subject assignment.', true); await load(); }
    finally { saving = false; }
  }

  async function setSectionActive(sectionId, active) {
    if (!isAdmin() || saving) return;
    saving = true;
    try {
      const client = await db();
      const result = await client.from('school_class_sections').update({ active }).eq('id', sectionId).eq('school_code', SCHOOL);
      if (result.error) throw result.error;
      await load();
      setStatus('Section ' + (active ? 'restored' : 'archived') + '. Existing student records are kept.');
    } catch (error) { setStatus(error.message || 'Could not update the section.', true); }
    finally { saving = false; }
  }

  async function loadCatalog() {
    const client = await db();
    const [classResult, sectionResult] = await Promise.all([
      client.from('school_classes').select('id,class_name,active,sort_order').eq('school_code', SCHOOL).eq('active', true).order('sort_order').order('class_name'),
      client.from('school_class_sections').select('id,class_id,section,active').eq('school_code', SCHOOL).eq('active', true).order('section')
    ]);
    if (classResult.error) throw classResult.error;
    if (sectionResult.error) throw sectionResult.error;
    return { classes: classResult.data || [], sections: sectionResult.data || [] };
  }

  window.populateAshianaClassOptions = async function (selectOrId, selectedValue = '', firstLabel = 'Select class') {
    const select = typeof selectOrId === 'string' ? $(selectOrId) : selectOrId;
    if (!select) return;
    const prior = String(selectedValue || select.value || '');
    try {
      const catalog = await loadCatalog();
      const classNames = [...new Set(catalog.classes.map(row => row.class_name))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      select.innerHTML = '<option value="">' + esc(firstLabel) + '</option>' + classNames.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('');
      if (classNames.includes(prior)) select.value = prior;
      select.dispatchEvent(new CustomEvent('ashiana:class-options-loaded', { bubbles: true }));
    } catch (error) { console.warn('Class catalogue unavailable:', error.message); }
  };

  window.populateAshianaSectionOptions = async function (classSelectId, sectionSelectId, selectedValue = '', firstLabel = 'Select section') {
    const classSelect = $(classSelectId), select = $(sectionSelectId);
    if (!classSelect || !select) return;
    const prior = String(selectedValue || select.value || '');
    try {
      const catalog = await loadCatalog();
      const cls = catalog.classes.find(row => row.class_name === classSelect.value);
      const sectionNames = catalog.sections.filter(row => cls && String(row.class_id) === String(cls.id)).map(row => row.section).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      select.innerHTML = '<option value="">' + esc(firstLabel) + '</option>' + sectionNames.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('');
      if (sectionNames.includes(prior)) select.value = prior;
    } catch (error) { console.warn('Section catalogue unavailable:', error.message); }
  };

  window.populateAshianaSubjectOptions = async function (classSelectId, subjectSelectId, selectedValue = '', firstLabel = 'Select subject', allowedSubjectNames = null) {
    const classSelect = $(classSelectId), select = $(subjectSelectId);
    if (!classSelect || !select) return;
    const requestId = String((Number(select.dataset.catalogRequest || 0) + 1));
    select.dataset.catalogRequest = requestId;
    const prior = String(selectedValue || select.value || '');
    select.innerHTML = '<option value="">Loading subjects…</option>';
    try {
      const client = await db();
      const className = String(classSelect.dataset.className || classSelect.value || '');
      const classRow = classes.find(row => row.class_name === className);
      const selectedClass = classRow || (await client.from('school_classes').select('id').eq('school_code', SCHOOL).eq('class_name', className).maybeSingle()).data;
      if (!selectedClass?.id) {
        if (select.dataset.catalogRequest === requestId) select.innerHTML = '<option value="">' + esc(firstLabel) + '</option>';
        return;
      }
      const result = await client.from('school_class_subjects').select('subject_id,school_subjects!inner(id,subject_name,subject_code,active)').eq('school_code', SCHOOL).eq('class_id', selectedClass.id).eq('active', true);
      if (result.error) throw result.error;
      if (select.dataset.catalogRequest !== requestId) return;
      const allow = Array.isArray(allowedSubjectNames) ? new Set(allowedSubjectNames.map(name => String(name || '').trim().toLowerCase())) : null;
      const rows = (result.data || []).map(row => row.school_subjects).filter(row => row?.active && (!allow || allow.has(String(row.subject_name || '').trim().toLowerCase()))).sort((a, b) => a.subject_name.localeCompare(b.subject_name));
      select.innerHTML = '<option value="">' + esc(firstLabel) + '</option>' + rows.map(row => '<option value="' + esc(row.subject_name) + '">' + esc(row.subject_name) + '</option>').join('');
      if (rows.some(row => row.subject_name === prior)) select.value = prior;
    } catch (error) {
      if (select.dataset.catalogRequest === requestId) select.innerHTML = '<option value="">' + esc(firstLabel) + '</option>';
      console.warn('Subject catalogue unavailable:', error.message);
    }
  };

  window.openClassesSubjects = async function () {
    if (!isAdmin()) return notify('Administrator access is required.', 'error');
    ensureModal();
    const modal = $('admin-classes-subjects-modal');
    modal.classList.remove('hidden');
    if (window.showAdminUtilityPage) window.showAdminUtilityPage('classes-subjects', modal);
    await load();
  };

  window.closeClassesSubjects = function () {
    const modal = $('admin-classes-subjects-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    if (window.hideAdminUtilityPage) window.hideAdminUtilityPage('classes-subjects', modal);
  };
})();
