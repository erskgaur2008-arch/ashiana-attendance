'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const formatsSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261027055824_report_card_class_band_formats.sql'), 'utf8');
const publishingSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261027042425_report_card_marks_publishing.sql'), 'utf8');

function section(source, start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, 'Missing source marker: ' + start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, 'Missing end marker: ' + end);
  return source.slice(from, to);
}

// Both cumulative and standard student report cards must expose the same
// print wrapper consumed by printStudentReportCard().
assert.ok((html.match(/onclick="printStudentReportCard\(this\)"/g) || []).length >= 2,
  'Cumulative and standard report cards must both expose a Print Report Card action');
assert.ok(html.includes("button?.closest('.student-report-card-wrap')"),
  'Print handler must locate the report card within its own wrapper');
assert.ok(html.includes("wrapper?.querySelector('.student-report-card')"),
  'Print handler must target the report-card article, not the whole dashboard');
assert.match(html, /@page\s*\{\s*size\s*:\s*A4\s+portrait\s*;/,
  'Final student report-card print must use A4 portrait paper');
assert.ok(html.includes('zoom:.75'),
  'Portrait print must scale the full report-card table to fit the page width');

const genericStudentCard = section(
  html,
  'host.innerHTML=cards.map(card=>{',
  '}).join("");'
);
assert.ok(genericStudentCard.includes('student-report-card-wrap'),
  'Standard report card must use the print wrapper');
assert.ok(genericStudentCard.includes('class="student-report-card overflow-hidden'),
  'Standard report card article must carry the print target class');

const cumulativeCard = section(
  html,
  'function renderCumulativeStudentReportCard(data,cards,profile,session){',
  '\nfunction studentPortalAvatarMarkup'
);
assert.ok(cumulativeCard.includes('student-report-card-wrap'),
  'Cumulative report card must retain the print wrapper');

const submit = section(
  formatsSql,
  'create or replace function public.report_card_submit(',
  '\ncreate or replace function public.student_report_cards_by_session'
);
assert.match(submit, /m\.marks is null and m\.grade is null and not m\.is_absent/,
  'Submission completeness must accept grade-only subjects and reject blank grade cells');

const studentFetch = section(
  formatsSql,
  'create or replace function public.student_report_cards_by_session(p_token text)',
  "notify pgrst"
);
assert.ok(studentFetch.includes('public.student_session_student_id(p_token)'),
  'Student results must resolve identity from the validated session token');
assert.match(studentFetch, /p\.status\s*=\s*'APPROVED'/,
  'Student result retrieval must return approved publications only');

assert.match(publishingSql, /revoke all on function public\.student_report_cards_by_session\(text\) from public, authenticated;/,
  'Student report-card RPC must not be executable by authenticated users');
assert.match(publishingSql, /grant execute on function public\.student_report_cards_by_session\(text\) to anon;/,
  'Student report-card RPC must retain the anonymous session-token entry point');

assert.ok(html.includes('CSV must include every active student exactly once'),
  'CSV upload must require the complete active-student roster');
assert.ok(html.includes('CSV columns do not match the current class template'),
  'CSV upload must reject changed or unexpected subject columns');


const adminEntry = fs.readFileSync(path.join(root, 'admin-report-card-entry.js'), 'utf8');
const vm = require('node:vm');
assert.doesNotThrow(() => new vm.Script(adminEntry), 'Admin report-card entry script must parse as JavaScript');
assert.ok(html.includes('id="admin-report-entry-class-section"'), 'Admin report-card workflow must provide a class/section selector');
assert.ok(html.includes('id="admin-report-entry-exam"'), 'Admin report-card workflow must provide an exam selector');
assert.ok(html.includes('id="admin-report-entry-subject"'), 'Admin report-card workflow must provide a subject selector');
assert.ok(html.includes('admin-report-card-entry.js'), 'Admin report-card entry script must be loaded');
assert.ok(adminEntry.includes("report_card_exam_options"), 'Admin entry must load permitted class/exam options from the report-card RPC');
assert.ok(adminEntry.includes("report_card_sheet"), 'Admin entry must load the student roster and configured subjects');
assert.ok(adminEntry.includes("report_card_save_marks"), 'Admin entry must save marks through the validated report-card RPC');
assert.ok(adminEntry.includes("parseTeacherReportCardCsv"), 'Admin CSV import must use the existing CSV parser');
assert.ok(adminEntry.includes('CSV must include every active student exactly once'), 'Admin CSV import must require each active student exactly once');
assert.ok(adminEntry.includes("SUBMITTED','APPROVED"), 'Admin entry must lock submitted and approved sheets');


const assignmentUi = fs.readFileSync(path.join(root, 'admin-report-card-assignment.js'), 'utf8');
const assignmentSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261213100000_admin_report_card_exam_assignments.sql'), 'utf8');
assert.doesNotThrow(() => new vm.Script(assignmentUi), 'Admin report-card assignment script must parse as JavaScript');
for (const id of ['admin-report-assign-term','admin-report-assign-exam','admin-report-assign-max','admin-report-assign-mode','admin-report-assign-classes','admin-report-assign-subjects']) {
  assert.ok(html.includes('id="'+id+'"'), 'Exam assignment workflow must include '+id);
}
assert.ok(html.includes('admin-report-card-assignment.js'), 'Exam assignment script must be loaded');
assert.ok(assignmentUi.includes('report_card_assignment_options'), 'Assignment UI must load server-authorized options');
assert.ok(assignmentUi.includes('report_card_assign_exam_subjects'), 'Assignment UI must save through the protected assignment RPC');
assert.match(assignmentSql, /auth\.uid\(\) is null or not coalesce\(private\.is_admin\(\), false\)/, 'Assignment RPC must require an authenticated admin');
assert.ok(assignmentSql.includes("v_exam.exam_header is distinct from p_term"), 'Assignment RPC must validate the selected term');
assert.ok(assignmentSql.includes("v_status in ('SUBMITTED', 'APPROVED')"), 'Assignment RPC must protect submitted and approved report cards');
assert.ok(assignmentSql.includes('grant execute on function public.report_card_assign_exam_subjects'), 'Assignment RPC must be executable by authenticated users only');


const assignmentManagement = fs.readFileSync(path.join(root, 'supabase/migrations/20261213153100_report_card_assignment_management.sql'), 'utf8');
assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.join(root, 'admin-report-card-assignment.js'), 'utf8')), 'Assignment management UI must parse');
assert.ok(html.includes('id="admin-report-assign-list"'), 'Admin must see the created assignment list');
assert.ok(html.includes('admin-report-assign-cancel'), 'Assignment edit must provide a cancel control');
assert.ok(assignmentUi.includes('report_card_admin_update_assignment'), 'Assignment edit must use the protected update RPC');
assert.ok(assignmentUi.includes('report_card_admin_delete_assignment'), 'Assignment delete must use the protected soft-delete RPC');
assert.ok(html.includes('Created Exam & Subject Assignments'), 'Assignment UI must render the saved assignments list');
assert.ok(assignmentManagement.includes('marks_preserved'), 'Assignment removal must preserve saved marks');
assert.ok(adminEntry.includes('report_card_admin_delete_marks'), 'Admin marks entry must expose the protected marks deletion action');
assert.ok(adminEntry.includes('Delete Marks Entry'), 'Admin marks entry must show a delete action for saved or submitted marks');
assert.ok(assignmentManagement.includes("set active = false"), 'Deleting an assignment must deactivate it instead of destroying the assignment row');
assert.ok(assignmentManagement.includes("v_status = 'APPROVED'"), 'Approved report-card marks must be protected from deletion');
assert.ok(assignmentManagement.includes("set status = 'DRAFT'"), 'Deleting submitted marks must withdraw the publication back to draft');
for (const fn of ['report_card_admin_update_assignment','report_card_admin_delete_assignment','report_card_admin_delete_marks']) {
  assert.match(assignmentManagement, new RegExp('create or replace function public\\.'+fn), fn+' RPC must be defined');
  assert.match(assignmentManagement, new RegExp('grant execute on function public\\.'+fn), fn+' RPC must be granted to authenticated users');
}


const assignmentTableUi = fs.readFileSync(path.join(root, 'admin-report-card-assignment.js'), 'utf8');
assert.ok(assignmentTableUi.includes('<th class="p-3">Term</th>'), 'Assignment summary table must show Term column');
assert.ok(assignmentTableUi.includes('<th class="p-3">Exam</th>'), 'Assignment summary table must show Exam column');
assert.ok(assignmentTableUi.includes('<th class="p-3">Classes</th>'), 'Assignment summary table must show Classes column');
assert.ok(assignmentTableUi.includes('<th class="p-3">Marks</th>'), 'Assignment summary table must show Marks column');
assert.ok(assignmentTableUi.includes('<th class="p-3">Subjects</th>'), 'Assignment summary table must show Subjects column');
assert.ok(assignmentTableUi.includes('Manage ('), 'Grouped table must retain individual edit / delete actions');
assert.ok(assignmentTableUi.includes('markKey'), 'Assignments must be grouped by identical marks / grade settings');


const classVProfile = section(html, 'class_v_result_cum_marksheet:{', 'class_ix_result_cum_marksheet:{');
for (const expected of ["type:'Unit Test-I',label:'Unit Test I',max:30","type:'Internal Assessment-I',label:'Internal Ass. I',max:20","type:'Unit Test-II',label:'Unit Test II',max:30","type:'Internal Assessment-II',label:'Internal Ass. II',max:20"]) {
  assert.ok(classVProfile.includes(expected), 'Class V profile must include '+expected);
}
assert.ok(!classVProfile.includes("type:'Half-Yearly'") && !classVProfile.includes("type:'Annual'"), 'Class V marks total must exclude Half Yearly and Annual');
const classIxProfile = section(html, 'class_ix_result_cum_marksheet:{', 'class_vi_viii_result_cum_marksheet:{');
for (const expected of ["type:'Half-Yearly',label:'Half Yearly',max:80","type:'Internal Assessment-I',label:'Internal Ass. I',max:20","type:'Annual',label:'Annual',max:80","type:'Internal Assessment-II',label:'Internal Ass. II',max:20"]) {
  assert.ok(classIxProfile.includes(expected), 'Class IX profile must include '+expected);
}
assert.ok(html.includes('grandTotal*100/grandMax'), 'Final grade must use the profile maximum rather than a fixed 200-mark denominator');
assert.ok(html.includes('IX:9') && html.includes("'9':9"), 'Class IX must be recognized for report-card profile selection');

console.log('Report-card regression checks passed: print actions, grade completeness, session isolation, approval filtering, RPC grants and CSV validation.');
