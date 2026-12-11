(function () {
'use strict';
const $ = id => document.getElementById(id);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const db = () => window.__ashianaMainSupabaseClient || (typeof supabaseClient !== 'undefined' ? supabaseClient : null);
const admin = () => typeof currentAuthUser !== 'undefined' && String(currentAuthUser && currentAuthUser.type || '').toUpperCase() === 'ADMIN';
const BUCKET = 'school-admit-card-assets';
const DEFAULT_INSTRUCTIONS = [
  'Report to the examination centre at the reporting time.',
  'Carry this admit card on every examination day.',
  'Bring permitted stationery only. Electronic devices are not allowed unless authorized.',
  'Follow the invigilator instructions and maintain examination discipline.',
  'Contact the school office if any detail is incorrect.'
];
let exams = [], sessions = [], classes = [], students = [], subjects = [], settings = null;
let busy = false, previewToken = 0, assetUrls = { signature: '', stamp: '' };

function notify(message, type) {
  if (typeof showToast === 'function') showToast(message, type || 'info');
  else alert(message);
}
function timeValue(v) { return String(v || '').slice(0, 5); }
function dateFmt(v) {
  if (!v) return '—';
  const d = new Date(v + 'T00:00:00');
  return isNaN(d.getTime()) ? v : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
function dayFmt(v) {
  if (!v) return '—';
  const d = new Date(v + 'T00:00:00');
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { weekday: 'long' });
}
function timeFmt(v) {
  if (!v) return '—';
  const p = String(v).split(':');
  const d = new Date();
  d.setHours(Number(p[0]), Number(p[1]), 0, 0);
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}
function ticketCode(student, exam) {
  const suffix = String(student.roll_no || student.admission_number || student.enroll_no || student.id || 'STUDENT').replace(/[^a-z0-9]/gi, '').slice(-12).toUpperCase();
  return 'APS-' + String(exam.id).slice(0, 8).toUpperCase() + '-' + suffix;
}
function opaqueQr() {
  try {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map(x => x.toString(16).padStart(2, '0')).join('');
  } catch (_) {
    return 'TKT-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }
}
function injectCss() {
  if ($('exam-admit-css')) return;
  const style = document.createElement('style');
  style.id = 'exam-admit-css';
  style.textContent = [
    '#admin-exam-admit-card-modal{position:fixed;inset:0;z-index:125;background:#07140fdf;overflow:auto;padding:10px}',
    '#admin-exam-admit-card-modal .ea-shell{max-width:1240px;margin:8px auto;background:#f1f5f3;border-radius:16px;overflow:hidden;box-shadow:0 24px 80px #0006}',
    '#admin-exam-admit-card-modal .ea-head{background:linear-gradient(120deg,#052e24,#087443);color:#fff;padding:14px 18px;display:flex;justify-content:space-between;gap:12px;align-items:center}',
    '#admin-exam-admit-card-modal .ea-panel{background:#fff;border:1px solid #dbe4e8;border-radius:12px;padding:13px;margin-bottom:11px}',
    '#admin-exam-admit-card-modal .ea-label{display:block;font-size:10px;font-weight:800;color:#475569;margin-bottom:4px}',
    '#admin-exam-admit-card-modal .ea-input{width:100%;min-height:38px;border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;background:#fff;color:#0f172a;font-size:12px}',
    '#admin-exam-admit-card-modal .ea-btn{min-height:38px;border-radius:7px;padding:8px 12px;font-size:11px;font-weight:800;border:1px solid #cbd5e1;background:#fff;color:#1e293b}',
    '#admin-exam-admit-card-modal .ea-primary{background:#087443;color:#fff;border-color:#087443}',
    '#admin-exam-admit-card-modal .ea-subject{display:grid;grid-template-columns:1.35fr 1fr .8fr .8fr .8fr;gap:7px;align-items:end;padding:9px 0;border-bottom:1px solid #e2e8f0}',
    '#admin-exam-admit-card-modal .ea-student{display:flex;gap:8px;align-items:center;padding:8px;border:1px solid #e2e8f0;border-radius:9px}',
    '#admin-exam-admit-card-modal .ea-student input{accent-color:#087443}',
    '#admin-exam-admit-card-modal .ea-tabs{display:flex;gap:6px;margin-bottom:10px}',
    '#admin-exam-admit-card-modal .ea-tab.active{background:#064e3b;color:#fff;border-color:#064e3b}',
    '#admin-exam-admit-card-modal .ea-preview-stage{overflow:auto;background:#e2e8f0;border-radius:10px;padding:12px;min-height:340px}',
    '#admin-exam-admit-card-modal .ea-preview-ticket{width:190mm;min-height:250mm;background:#fff;margin:0 auto;transform:scale(.43);transform-origin:top center;margin-bottom:-140mm}',
    '#admin-exam-admit-card-modal .ea-ticket{height:270mm;position:relative;border:1.5px solid #124b38;padding:8mm 9mm;color:#17212b;background:#fff;font:11px Arial,sans-serif;box-sizing:border-box;overflow:hidden}',
    '#admin-exam-admit-card-modal .ea-ticket *{box-sizing:border-box}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-top{display:flex;align-items:center;gap:10px;border-bottom:3px double #b18b36;padding-bottom:8px}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-logo{width:66px;height:66px;object-fit:contain}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-school{text-align:center;flex:1}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-school h1{font:700 20px Georgia;color:#064e3b;margin:0}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-school p{font-size:9px;margin:3px 0;color:#475569}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-tag{text-align:center;background:#064e3b;color:#fff;font-weight:bold;letter-spacing:1.5px;padding:7px;width:72%;margin:12px auto}',
    '#admin-exam-admit-card-modal .ea-ticket h3{text-align:center;font-size:14px;margin:7px}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-session{text-align:center;color:#596579;margin-bottom:10px}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-identity{display:grid;grid-template-columns:1fr 30mm;gap:10px;border:1px solid #cbd5d1;padding:9px}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-fields{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-fields small{display:block;color:#64748b;font-size:8px;text-transform:uppercase}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-fields b{display:block;margin-top:3px;font-size:11px}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-photo{width:28mm;height:35mm;object-fit:cover;border:1px solid #94a3b8;padding:2px}',
    '#admin-exam-admit-card-modal .ea-ticket h4{background:#eef5f0;color:#064e3b;font-weight:bold;padding:6px;margin:11px 0 6px;border-left:3px solid #b18b36}',
    '#admin-exam-admit-card-modal .ea-ticket table{width:100%;border-collapse:collapse}',
    '#admin-exam-admit-card-modal .ea-ticket th,#admin-exam-admit-card-modal .ea-ticket td{border:1px solid #b8c5bf;padding:6px 5px;text-align:left;font-size:9px}',
    '#admin-exam-admit-card-modal .ea-ticket th{background:#f1f5f2}',
    '#admin-exam-admit-card-modal .ea-ticket th:last-child{width:22mm}',
    '#admin-exam-admit-card-modal .ea-ticket td.ea-invigilator-sign{height:28px;min-width:22mm}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-qrrow{display:flex;align-items:center;gap:10px;margin-top:10px;padding:8px;border:1px dashed #9aa9a2;font-size:9px;line-height:1.5}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-qr{width:68px;height:68px;flex:none}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-qr img{width:68px;height:68px}',
    '#admin-exam-admit-card-modal .ea-ticket ol{font-size:9px;line-height:1.55;padding-left:17px;margin:5px 0}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-signs{display:flex;justify-content:space-between;gap:12px;margin-top:23px;align-items:end}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-sign{width:32%;text-align:center;font-size:8px;position:relative;padding-top:45px}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-sign img{position:absolute;max-height:40px;max-width:100%;object-fit:contain;left:50%;top:0;transform:translateX(-50%)}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-sign span{display:block;border-top:1px solid #475569;padding-top:5px}',
    '#admin-exam-admit-card-modal .ea-ticket .ea-watermark{position:absolute;top:45%;left:5%;right:5%;text-align:center;transform:rotate(-28deg);font-size:34px;font-weight:900;letter-spacing:3px;color:#0f172a0b;pointer-events:none}',
    '#admin-exam-admit-card-modal .ea-ticket footer{position:absolute;bottom:7mm;left:9mm;right:9mm;text-align:center;border-top:1px solid #d5ded9;padding-top:5px;font-size:8px;color:#64748b}',
    '@media(max-width:700px){#admin-exam-admit-card-modal{padding:0}#admin-exam-admit-card-modal .ea-shell{margin:0;border-radius:0;min-height:100vh}#admin-exam-admit-card-modal .ea-subject{grid-template-columns:1fr 1fr}#admin-exam-admit-card-modal .ea-preview-stage{padding:6px}#admin-exam-admit-card-modal .ea-preview-ticket{transform:scale(.32);margin-bottom:-175mm}#admin-exam-admit-card-modal .ea-head{padding:12px}}',
    '@media print{@page{size:A4 portrait;margin:10mm}.ea-ticket{height:277mm;page-break-after:always;break-after:page}.ea-ticket:last-child{page-break-after:auto;break-after:auto}}'
  ].join('');
  document.head.appendChild(style);
}
function ensure() {
  if ($('admin-exam-admit-card-modal')) return;
  injectCss();
  const modal = document.createElement('section');
  modal.id = 'admin-exam-admit-card-modal';
  modal.className = 'hidden';
  modal.innerHTML =
    '<div class="ea-shell"><header class="ea-head"><div><div class="text-[10px] font-bold uppercase tracking-widest text-emerald-200">Ashiana Public School</div><h2 class="text-lg font-extrabold mt-1">Examination Admit Card Studio</h2><p class="text-[10px] text-emerald-100">Roster-linked · A4 print-ready · Admin only</p></div><div class="flex gap-2"><button id="ea-preview-tab" class="ea-btn ea-tab">Preview</button><button id="ea-close" class="ea-btn !bg-white/10 !text-white !border-white/30">Back</button></div></header>' +
    '<div class="p-3 sm:p-4"><div class="ea-tabs"><button id="ea-editor-tab" class="ea-btn ea-tab active">Editor</button><button id="ea-mobile-preview-tab" class="ea-btn ea-tab">Live Preview</button></div>' +
    '<div id="ea-editor"><section class="ea-panel"><b class="text-sm">1. Examination and class</b><div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3"><div><label class="ea-label">Examination</label><select id="ea-exam" class="ea-input"><option>Loading…</option></select></div><div><label class="ea-label">Class</label><select id="ea-class" class="ea-input"><option value="">Select class</option></select></div><div><label class="ea-label">Section</label><select id="ea-section" class="ea-input"><option value="">Select section</option></select></div></div><p id="ea-summary" class="text-[10px] text-slate-500 mt-3">Select an examination, class and section.</p></section>' +
    '<section class="ea-panel"><div class="flex flex-wrap justify-between items-center gap-2"><div><b class="text-sm">2. School branding and instructions</b><p class="text-[10px] text-slate-500">School details are saved for future admit-card batches. Do not enter unverified CBSE affiliation details.</p></div><button id="ea-save-branding" class="ea-btn ea-primary">Save branding</button></div><div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3"><div><label class="ea-label">School name</label><input id="ea-school-name" class="ea-input" maxlength="120"></div><div><label class="ea-label">School address</label><input id="ea-school-address" class="ea-input" maxlength="240"></div><div><label class="ea-label">Board / affiliation line (optional)</label><input id="ea-board-line" class="ea-input" maxlength="180" placeholder="Leave blank unless officially verified"></div><div><label class="ea-label">Affiliation number (optional)</label><input id="ea-affiliation" class="ea-input" maxlength="40"></div><div><label class="ea-label">School code (optional)</label><input id="ea-school-code" class="ea-input" maxlength="40"></div><div><label class="ea-label">Admit card heading</label><input id="ea-exam-title" class="ea-input" maxlength="100"></div><div><label class="ea-label">Watermark</label><input id="ea-watermark" class="ea-input" maxlength="80"></div><div><label class="ea-label">Left signatory label</label><input id="ea-left-sign" class="ea-input" maxlength="80"></div><div><label class="ea-label">Principal / right signatory label</label><input id="ea-right-sign" class="ea-input" maxlength="80"></div><div><label class="ea-label">Principal signature image (PNG/JPG/WebP, max 2 MB)</label><input id="ea-signature-file" type="file" accept="image/png,image/jpeg,image/webp" class="ea-input"><p id="ea-signature-status" class="text-[10px] text-slate-500 mt-1">No signature image uploaded.</p></div><div><label class="ea-label">School stamp image (PNG/JPG/WebP, max 2 MB)</label><input id="ea-stamp-file" type="file" accept="image/png,image/jpeg,image/webp" class="ea-input"><p id="ea-stamp-status" class="text-[10px] text-slate-500 mt-1">No stamp image uploaded.</p></div></div><div class="mt-3"><label class="ea-label">Candidate instructions (one instruction per line)</label><textarea id="ea-instructions" class="ea-input" rows="5" maxlength="1800"></textarea></div><p id="ea-brand-status" class="text-[10px] text-slate-500 mt-2">Branding settings are private to administrators.</p></section>' +
    '<section class="ea-panel"><div class="flex flex-wrap justify-between items-center gap-2"><div><b class="text-sm">3. Subject timetable</b><p class="text-[10px] text-slate-500">Weekday is calculated automatically from each saved exam date.</p></div><button id="ea-save" class="ea-btn ea-primary">Save timetable</button></div><div id="ea-subjects" class="mt-2 text-xs text-slate-500">Select class and section.</div><div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3"><div><label class="ea-label">Examination centre / room</label><input id="ea-venue" class="ea-input" value="Ashiana Public School" maxlength="120"></div><div><label class="ea-label">Reporting time</label><input id="ea-report" class="ea-input" type="time" value="08:30"></div></div><p id="ea-status" class="text-[10px] text-slate-500 mt-2">Timetable changes are saved to the existing examination subject mappings.</p></section>' +
    '<section class="ea-panel"><div class="flex flex-wrap justify-between items-center gap-2 mb-3"><div><b class="text-sm">4. Select students from existing roster</b><p id="ea-count" class="text-[10px] text-slate-500">Choose a class and section.</p></div><div class="flex flex-wrap gap-2"><button id="ea-all" class="ea-btn">Select all</button><button id="ea-none" class="ea-btn">Clear</button><button id="ea-export" class="ea-btn">Export selected CSV</button><label class="ea-btn cursor-pointer">Select using CSV<input id="ea-csv" type="file" accept=".csv,text/csv" hidden></label></div></div><p class="text-[10px] text-slate-500 mb-2">CSV only selects students already present in this class roster; it never creates or changes student records. Required column: admission_number or roll_no.</p><div id="ea-students" class="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[300px] overflow-y-auto"><p class="text-xs text-slate-400">Students appear here.</p></div><div class="flex flex-wrap justify-between items-center gap-3 border-t mt-3 pt-3"><b id="ea-selected" class="text-xs">0 selected</b><button id="ea-print" class="ea-btn ea-primary">Preview / Print selected admit cards</button></div></section></div>' +
    '<section id="ea-preview-panel" class="ea-panel hidden"><div class="flex flex-wrap justify-between items-center gap-2 mb-2"><div><b class="text-sm">Live admit-card preview</b><p class="text-[10px] text-slate-500">Preview updates when you change the timetable, branding or student selection.</p></div><button id="ea-print-preview" class="ea-btn ea-primary">Print selected batch</button></div><div id="ea-preview-stage" class="ea-preview-stage"><p class="text-xs text-slate-500">Select an examination, class and student to preview.</p></div></section>' +
    '<p class="text-[10px] text-slate-500 text-center mt-2">QR contains a random, non-personal ticket reference. It is not an authentication credential or online verification result.</p></div></div>';
  document.body.appendChild(modal);
  $('ea-close').onclick = close;
  $('ea-exam').onchange = loadData;
  $('ea-class').onchange = loadSections;
  $('ea-section').onchange = loadData;
  $('ea-save').onclick = saveTimetable;
  $('ea-save-branding').onclick = saveBranding;
  $('ea-all').onclick = () => selection(true);
  $('ea-none').onclick = () => selection(false);
  $('ea-students').onchange = () => { countSelected(); renderPreview(); };
  $('ea-print').onclick = printCards;
  $('ea-print-preview').onclick = printCards;
  $('ea-export').onclick = exportCsv;
  $('ea-csv').onchange = selectByCsv;
  $('ea-signature-file').onchange = e => uploadBrandingAsset(e.target.files && e.target.files[0], 'principal_signature_path', 'signature');
  $('ea-stamp-file').onchange = e => uploadBrandingAsset(e.target.files && e.target.files[0], 'school_stamp_path', 'stamp');
  $('ea-editor-tab').onclick = () => setView('editor');
  $('ea-preview-tab').onclick = () => setView('preview');
  $('ea-mobile-preview-tab').onclick = () => setView('preview');
  ['ea-school-name','ea-school-address','ea-board-line','ea-affiliation','ea-school-code','ea-exam-title','ea-watermark','ea-left-sign','ea-right-sign','ea-instructions','ea-venue','ea-report'].forEach(id => {
    $(id).addEventListener('input', () => renderPreview());
  });
  $('ea-subjects').addEventListener('input', e => {
    if (e.target && e.target.dataset && e.target.dataset.k === 'exam_date') {
      const row = e.target.closest('[data-row]');
      const day = row && row.querySelector('[data-day]');
      if (day) day.textContent = dayFmt(e.target.value);
      renderPreview();
    } else if (e.target && e.target.dataset && (e.target.dataset.k === 'start_time' || e.target.dataset.k === 'end_time')) renderPreview();
  });
}
function setView(view) {
  const preview = view === 'preview';
  $('ea-editor').classList.toggle('hidden', preview);
  $('ea-preview-panel').classList.toggle('hidden', !preview);
  $('ea-editor-tab').classList.toggle('active', !preview);
  $('ea-preview-tab').classList.toggle('active', preview);
  $('ea-mobile-preview-tab').classList.toggle('active', preview);
  if (preview) renderPreview();
}
function close() {
  const m = $('admin-exam-admit-card-modal');
  if (m) {
    m.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
    if (window.hideAdminUtilityPage) window.hideAdminUtilityPage('exam-admit-cards', m);
  }
}
function status(message, bad) {
  const el = $('ea-status');
  if (el) { el.textContent = message; el.className = 'text-[10px] mt-2 ' + (bad ? 'text-rose-600' : 'text-slate-500'); }
}
function brandingStatus(message, bad) {
  const el = $('ea-brand-status');
  if (el) { el.textContent = message; el.className = 'text-[10px] mt-2 ' + (bad ? 'text-rose-600' : 'text-slate-500'); }
}
async function options() {
  const c = db();
  if (!c) throw new Error('Database client is not ready.');
  const results = await Promise.all([
    c.from('school_exams').select('id,exam_name,exam_type,starts_on,ends_on,status,academic_session_id').eq('school_code','ashiana').order('created_at',{ascending:false}),
    c.from('student_roster').select('class_name,section').eq('school_code','ashiana').eq('status','ACTIVE').range(0,4999),
    c.from('academic_sessions').select('id,label').eq('school_code','ashiana'),
    c.from('school_class_sections').select('id,class_id,section').eq('school_code','ashiana').eq('active',true),
    c.from('school_classes').select('id,class_name').eq('school_code','ashiana').eq('active',true)
  ]);
  results.forEach(x => { if (x.error) throw x.error; });
  exams = results[0].data || [];
  sessions = results[2].data || [];
  const classNamesById = new Map((results[4].data || []).map(row => [String(row.id), row.class_name]));
  const catalogClasses = (results[3].data || []).map(row => [classNamesById.get(String(row.class_id)), row.section]).filter(row => row[0] && row[1]);
  const rosterClasses = (results[1].data || []).filter(row => row.class_name && row.section).map(row => [row.class_name, row.section]);
  classes = Array.from(new Map([...catalogClasses, ...rosterClasses].map(row => [row[0] + '|' + row[1], row])).values());
  $('ea-exam').innerHTML = '<option value="">Select examination</option>' + exams.map(x => '<option value="' + esc(x.id) + '">' + esc(x.exam_name) + ' · ' + esc(sessions.find(s => s.id === x.academic_session_id) ? sessions.find(s => s.id === x.academic_session_id).label : '') + '</option>').join('');
  const classNames = Array.from(new Set(classes.map(x => x[0]))).sort((a,b) => a.localeCompare(b, undefined, { numeric: true }));
  $('ea-class').innerHTML = '<option value="">Select class</option>' + classNames.map(x => '<option value="' + esc(x) + '">' + esc(x) + '</option>').join('');
  $('ea-summary').textContent = exams.length ? exams.length + ' examination(s) available.' : 'No examinations found. Configure one in Examination / Report Cards.';
}
function loadSections() {
  const cls = $('ea-class').value;
  const secs = Array.from(new Set(classes.filter(x => x[0] === cls).map(x => x[1]))).sort();
  $('ea-section').innerHTML = '<option value="">Select section</option>' + secs.map(x => '<option value="' + esc(x) + '">' + esc(x) + '</option>').join('');
  subjects = []; students = [];
  $('ea-subjects').textContent = 'Select a section.';
  $('ea-students').innerHTML = '';
  countSelected();
  renderPreview();
}
function fillBrandingForm() {
  const s = settings || {};
  $('ea-school-name').value = s.school_name || 'Ashiana Public School';
  $('ea-school-address').value = s.school_address || 'Sector 46-A, Chandigarh';
  $('ea-board-line').value = s.board_line || '';
  $('ea-affiliation').value = s.affiliation_no || '';
  $('ea-school-code').value = s.school_code_display || '';
  $('ea-exam-title').value = s.exam_title || 'EXAMINATION ADMIT CARD';
  $('ea-watermark').value = s.watermark || 'ASHIANA PUBLIC SCHOOL';
  $('ea-left-sign').value = s.left_sign_label || 'Class Teacher / Exam In-charge';
  $('ea-right-sign').value = s.right_sign_label || 'Principal / Authorized Signatory';
  $('ea-instructions').value = Array.isArray(s.instructions) && s.instructions.length ? s.instructions.join('\n') : DEFAULT_INSTRUCTIONS.join('\n');
  $('ea-signature-status').textContent = s.principal_signature_path ? 'Saved principal signature is available.' : 'No signature image uploaded.';
  $('ea-stamp-status').textContent = s.school_stamp_path ? 'Saved school stamp is available.' : 'No stamp image uploaded.';
}
async function loadBranding() {
  const r = await db().from('school_admit_card_settings').select('*').eq('school_code','ashiana').maybeSingle();
  if (r.error) throw r.error;
  settings = r.data || null;
  fillBrandingForm();
  assetUrls = { signature: '', stamp: '' };
  if (settings && settings.principal_signature_path) assetUrls.signature = await signedAsset(settings.principal_signature_path);
  if (settings && settings.school_stamp_path) assetUrls.stamp = await signedAsset(settings.school_stamp_path);
}
async function signedAsset(path) {
  if (!path) return '';
  const r = await db().storage.from(BUCKET).createSignedUrl(path, 600);
  if (r.error) throw r.error;
  return r.data && r.data.signedUrl || '';
}
function brandingPayload() {
  const old = settings || {};
  const instructions = $('ea-instructions').value.split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, 12);
  return {
    school_code: 'ashiana',
    school_name: $('ea-school-name').value.trim() || 'Ashiana Public School',
    school_address: $('ea-school-address').value.trim() || 'Sector 46-A, Chandigarh',
    board_line: $('ea-board-line').value.trim(),
    affiliation_no: $('ea-affiliation').value.trim(),
    school_code_display: $('ea-school-code').value.trim(),
    exam_title: $('ea-exam-title').value.trim() || 'EXAMINATION ADMIT CARD',
    watermark: $('ea-watermark').value.trim(),
    left_sign_label: $('ea-left-sign').value.trim() || 'Class Teacher / Exam In-charge',
    right_sign_label: $('ea-right-sign').value.trim() || 'Principal / Authorized Signatory',
    instructions: instructions.length ? instructions : DEFAULT_INSTRUCTIONS,
    principal_signature_path: old.principal_signature_path || null,
    school_stamp_path: old.school_stamp_path || null,
    updated_at: new Date().toISOString()
  };
}
async function saveBranding() {
  if (!admin()) return notify('Administrator access required.','error');
  const btn = $('ea-save-branding');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const payload = brandingPayload();
    const r = await db().from('school_admit_card_settings').upsert(payload, { onConflict: 'school_code' }).select('*').single();
    if (r.error) throw r.error;
    settings = r.data;
    fillBrandingForm();
    brandingStatus('School branding and instructions saved securely.');
    notify('Admit-card branding saved.','success');
    renderPreview();
  } catch (e) {
    brandingStatus('Could not save branding: ' + (e.message || e), true);
    notify('Branding save failed: ' + (e.message || e),'error');
  } finally { btn.disabled = false; btn.textContent = 'Save branding'; }
}
async function uploadBrandingAsset(file, column, key) {
  if (!admin() || !file) return;
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
    notify('Choose a PNG, JPG or WebP image no larger than 2 MB.','error'); return;
  }
  const input = key === 'signature' ? $('ea-signature-file') : $('ea-stamp-file');
  const label = key === 'signature' ? $('ea-signature-status') : $('ea-stamp-status');
  label.textContent = 'Uploading image…';
  input.disabled = true;
  try {
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = 'ashiana/admit-card/' + key + '.' + ext;
    const uploaded = await db().storage.from(BUCKET).upload(path, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
    if (uploaded.error) throw uploaded.error;
    const payload = brandingPayload();
    payload[column] = path;
    const saved = await db().from('school_admit_card_settings').upsert(payload, { onConflict: 'school_code' }).select('*').single();
    if (saved.error) throw saved.error;
    settings = saved.data;
    assetUrls[key] = await signedAsset(path);
    label.textContent = 'Saved image uploaded successfully.';
    brandingStatus('Branding image saved in private school storage.');
    renderPreview();
  } catch (e) {
    label.textContent = 'Upload failed.';
    brandingStatus('Image upload failed: ' + (e.message || e), true);
    notify('Image upload failed: ' + (e.message || e),'error');
  } finally { input.disabled = false; input.value = ''; }
}
async function loadData() {
  const examId = $('ea-exam').value, cls = $('ea-class').value, section = $('ea-section').value;
  if (!examId || !cls || !section) return;
  $('ea-subjects').textContent = 'Loading timetable…';
  $('ea-students').textContent = 'Loading active students…';
  try {
    const c = db();
    const results = await Promise.all([
      c.from('exam_class_subjects').select('id,subject_id,max_marks,exam_date,reporting_time,start_time,end_time,exam_venue,school_subjects(subject_name,subject_code)').eq('school_code','ashiana').eq('exam_id',examId).eq('class_name',cls).eq('section',section).eq('active',true),
      c.from('student_roster').select('id,admission_number,enroll_no,student_name,class_name,section,roll_no,dob,father_name,photo_path,status').eq('school_code','ashiana').eq('class_name',cls).eq('section',section).eq('status','ACTIVE').order('roll_no').order('student_name')
    ]);
    results.forEach(x => { if (x.error) throw x.error; });
    subjects = (results[0].data || []).sort((a,b) => String(a.school_subjects && a.school_subjects.subject_name || '').localeCompare(String(b.school_subjects && b.school_subjects.subject_name || '')));
    students = results[1].data || [];
    $('ea-subjects').innerHTML = subjects.length ? subjects.map((x,i) =>
      '<div class="ea-subject" data-row="' + i + '"><div><b class="text-xs">' + esc(x.school_subjects && x.school_subjects.subject_name || 'Subject') + '</b><p class="text-[10px] text-slate-500">' + esc(x.school_subjects && x.school_subjects.subject_code || '') + ' · Max marks: ' + esc(x.max_marks) + '</p></div><div><label class="ea-label">Exam date</label><input data-k="exam_date" type="date" class="ea-input" value="' + esc(x.exam_date || '') + '"><small data-day class="text-[10px] text-emerald-700">' + esc(dayFmt(x.exam_date)) + '</small></div><div><label class="ea-label">Start time</label><input data-k="start_time" type="time" class="ea-input" value="' + esc(timeValue(x.start_time)) + '"></div><div><label class="ea-label">End time</label><input data-k="end_time" type="time" class="ea-input" value="' + esc(timeValue(x.end_time)) + '"></div><div class="text-[10px] text-slate-500">Date and weekday print together.</div></div>'
    ).join('') : '<p class="text-amber-700 bg-amber-50 p-3 rounded-lg">No subjects configured for this exam/class. Configure subjects in the existing examination setup.</p>';
    const first = subjects.find(x => x.exam_venue || x.reporting_time);
    $('ea-venue').value = first && first.exam_venue || 'Ashiana Public School';
    $('ea-report').value = timeValue(first && first.reporting_time || '08:30');
    $('ea-students').innerHTML = students.length ? students.map(x =>
      '<label class="ea-student"><input type="checkbox" class="ea-check" value="' + esc(x.id) + '" checked><span class="min-w-0"><b class="block text-xs">' + esc(x.student_name) + '</b><small class="text-[10px] text-slate-500">Admission: ' + esc(x.admission_number || x.enroll_no || '—') + ' · Roll: ' + esc(x.roll_no || '—') + '</small></span></label>'
    ).join('') : '<p class="text-xs text-slate-400">No active students in this section.</p>';
    await loadBranding();
    countSelected();
    const ex = exams.find(x => x.id === examId);
    $('ea-summary').textContent = [ex && ex.exam_name, ex && ex.exam_type, sessions.find(x => x.id === (ex && ex.academic_session_id)) && sessions.find(x => x.id === ex.academic_session_id).label, ex && ex.starts_on && ex.ends_on ? ex.starts_on + ' to ' + ex.ends_on : ''].filter(Boolean).join(' · ');
    renderPreview();
  } catch (e) {
    $('ea-subjects').textContent = 'Unable to load data: ' + (e.message || e);
    $('ea-students').textContent = 'Unable to load students.';
    notify('Unable to load admit-card data: ' + (e.message || e),'error');
  }
}
function selection(value) {
  document.querySelectorAll('#ea-students .ea-check').forEach(x => { x.checked = value; });
  countSelected(); renderPreview();
}
function selectedStudents() {
  const ids = Array.from(document.querySelectorAll('#ea-students .ea-check:checked')).map(x => x.value);
  return students.filter(x => ids.includes(String(x.id)));
}
function countSelected() {
  const n = selectedStudents().length;
  if ($('ea-selected')) $('ea-selected').textContent = n + ' student(s) selected';
  if ($('ea-count')) $('ea-count').textContent = students.length + ' active student(s) in selected section';
}
async function saveTimetable() {
  if (!admin()) return notify('Administrator access required.','error');
  if (!subjects.length) return notify('No subjects are configured for this class and exam.','error');
  const rows = Array.from(document.querySelectorAll('#ea-subjects [data-row]'));
  const updates = [];
  for (let i = 0; i < rows.length; i++) {
    const get = k => rows[i].querySelector('[data-k="' + k + '"]').value;
    const date = get('exam_date'), start = get('start_time'), end = get('end_time');
    if (!date || !start || !end || end <= start) return notify('Enter a valid date, start time and later end time for every subject.','error');
    updates.push({ id: subjects[i].id, exam_date: date, start_time: start, end_time: end, reporting_time: $('ea-report').value || null, exam_venue: $('ea-venue').value.trim() || 'Ashiana Public School' });
  }
  const btn = $('ea-save'); btn.disabled = true; btn.textContent = 'Saving…';
  try {
    for (const item of updates) {
      const payload = { exam_date: item.exam_date, start_time: item.start_time, end_time: item.end_time, reporting_time: item.reporting_time, exam_venue: item.exam_venue };
      const r = await db().from('exam_class_subjects').update(payload).eq('id',item.id).eq('school_code','ashiana');
      if (r.error) throw r.error;
    }
    await loadData();
    status('Timetable saved for ' + updates.length + ' subject(s). Weekdays are calculated from the saved dates.');
    notify('Examination timetable saved.','success');
  } catch (e) { status('Save failed: ' + (e.message || e), true); notify('Could not save timetable: ' + (e.message || e),'error'); }
  finally { btn.disabled = false; btn.textContent = 'Save timetable'; }
}
function instructionsList() {
  const s = settings || {};
  const current = $('ea-instructions') ? $('ea-instructions').value.split(/\r?\n/).map(x => x.trim()).filter(Boolean) : [];
  return current.length ? current.slice(0,12) : (Array.isArray(s.instructions) ? s.instructions : DEFAULT_INSTRUCTIONS);
}
function cardHtml(student, exam, session, photo, sigUrl, stampUrl, qrValue, index) {
  const s = settings || {};
  const ordered = subjects.slice().sort((a,b) => String(a.exam_date || '').localeCompare(String(b.exam_date || '')) || String(a.start_time || '').localeCompare(String(b.start_time || '')));
  const rows = ordered.map((x,i) =>
    '<tr><td>' + (i + 1) + '</td><td><b>' + esc(x.school_subjects && x.school_subjects.subject_name || 'Subject') + '</b><br><small>' + esc(x.school_subjects && x.school_subjects.subject_code || '') + '</small></td><td>' + esc(dateFmt(x.exam_date)) + '<br><small>' + esc(dayFmt(x.exam_date)) + '</small></td><td>' + esc(timeFmt(x.start_time)) + ' – ' + esc(timeFmt(x.end_time)) + '</td><td>' + esc(x.max_marks) + '</td><td class="ea-invigilator-sign"></td></tr>'
  ).join('');
  const instructions = instructionsList().map(x => '<li>' + esc(x) + '</li>').join('');
  const schoolName = $('ea-school-name') ? $('ea-school-name').value.trim() || 'Ashiana Public School' : s.school_name || 'Ashiana Public School';
  const schoolAddress = $('ea-school-address') ? $('ea-school-address').value.trim() || 'Sector 46-A, Chandigarh' : s.school_address || 'Sector 46-A, Chandigarh';
  const boardLine = $('ea-board-line') ? $('ea-board-line').value.trim() : s.board_line || '';
  const affiliation = $('ea-affiliation') ? $('ea-affiliation').value.trim() : s.affiliation_no || '';
  const schoolCode = $('ea-school-code') ? $('ea-school-code').value.trim() : s.school_code_display || '';
  const title = $('ea-exam-title') ? $('ea-exam-title').value.trim() || 'EXAMINATION ADMIT CARD' : s.exam_title || 'EXAMINATION ADMIT CARD';
  const watermark = $('ea-watermark') ? $('ea-watermark').value.trim() : s.watermark || '';
  const venue = $('ea-venue') ? $('ea-venue').value.trim() || 'Ashiana Public School' : 'Ashiana Public School';
  const reporting = $('ea-report') ? $('ea-report').value : '';
  const ticket = ticketCode(student, exam);
  return '<article class="ea-ticket"><div class="ea-watermark">' + esc(watermark) + '</div><div class="ea-top"><img class="ea-logo" src="./logo%202.png" alt="School logo"><div class="ea-school"><h1>' + esc(schoolName) + '</h1><p>' + esc(schoolAddress) + '</p>' + (boardLine ? '<p><b>' + esc(boardLine) + '</b></p>' : '') + (affiliation ? '<p>Affiliation No: ' + esc(affiliation) + '</p>' : '') + (schoolCode ? '<p>School Code: ' + esc(schoolCode) + '</p>' : '') + '</div></div><div class="ea-tag">' + esc(title) + '</div><h3>' + esc(exam.exam_name) + '</h3><p class="ea-session">Academic Session: ' + esc(session || '—') + ' · ' + esc(exam.exam_type || 'Examination') + '</p><div class="ea-identity"><div class="ea-fields"><div><small>Student Name</small><b>' + esc(student.student_name) + '</b></div><div><small>Admission Number</small><b>' + esc(student.admission_number || student.enroll_no || '—') + '</b></div><div><small>Class & Section</small><b>' + esc(student.class_name) + ' - ' + esc(student.section) + '</b></div><div><small>Roll Number</small><b>' + esc(student.roll_no || '—') + '</b></div><div><small>Date of Birth</small><b>' + esc(dateFmt(student.dob)) + '</b></div><div><small>Father / Guardian</small><b>' + esc(student.father_name || '—') + '</b></div></div>' + (photo ? '<img class="ea-photo" src="' + esc(photo) + '" alt="Student photo">' : '<div class="ea-photo flex items-center justify-center text-xs text-slate-500">Student Photo</div>') + '</div><h4>EXAMINATION SCHEDULE</h4><table><thead><tr><th>#</th><th>Subject</th><th>Date / Day</th><th>Time</th><th>Max Marks</th><th>Invigilator Sign</th></tr></thead><tbody>' + rows + '</tbody></table><div class="ea-qrrow"><div class="ea-qr" data-qr="' + esc(qrValue) + '"></div><div><b>Ticket reference</b><br>Ticket No: ' + esc(ticket) + '<br>Centre: ' + esc(venue) + '<br>Reporting Time: ' + esc(timeFmt(reporting)) + '<br><small>QR is a non-personal reference only; it does not provide online identity verification.</small></div></div><h4>IMPORTANT INSTRUCTIONS</h4><ol>' + instructions + '</ol><div class="ea-signs"><div class="ea-sign"><span>' + esc($('ea-left-sign') ? $('ea-left-sign').value : s.left_sign_label || 'Class Teacher / Exam In-charge') + '</span></div><div class="ea-sign">' + (sigUrl ? '<img src="' + esc(sigUrl) + '" alt="Principal signature">' : '') + (stampUrl ? '<img style="left:76%;max-height:44px" src="' + esc(stampUrl) + '" alt="School stamp">' : '') + '<span>' + esc($('ea-right-sign') ? $('ea-right-sign').value : s.right_sign_label || 'Principal / Authorized Signatory') + '</span></div><div class="ea-sign"><span>Student Signature</span></div></div><footer>Issued by ' + esc(schoolName) + '. Present this admit card on each examination day.</footer></article>';
}
async function studentPhoto(student) {
  if (!student.photo_path) return '';
  try {
    const r = await db().storage.from('student-photos').createSignedUrl(student.photo_path, 600);
    return r.data && r.data.signedUrl || '';
  } catch (_) { return ''; }
}
function renderQr(container) {
  if (!container) return;
  const value = container.getAttribute('data-qr') || '';
  container.innerHTML = '';
  if (!value) return;
  if (typeof QRCode === 'undefined') { container.textContent = 'QR unavailable'; return; }
  try { new QRCode(container, { text: value, width: 68, height: 68, correctLevel: QRCode.CorrectLevel.M }); }
  catch (_) { container.textContent = 'QR unavailable'; }
}
async function renderPreview() {
  const token = ++previewToken;
  const exam = exams.find(x => x.id === $('ea-exam').value);
  const picked = selectedStudents();
  if (!exam || !picked.length || !subjects.length) {
    $('ea-preview-stage').innerHTML = '<p class="text-xs text-slate-500">Select an examination, class, section and at least one student with a configured timetable.</p>';
    return;
  }
  $('ea-preview-stage').innerHTML = '<p class="text-xs text-slate-500">Preparing live preview…</p>';
  const student = picked[0];
  const photo = await studentPhoto(student);
  if (token !== previewToken) return;
  const session = sessions.find(x => x.id === exam.academic_session_id);
  const html = cardHtml(student, exam, session && session.label || '', photo, assetUrls.signature, assetUrls.stamp, opaqueQr(), 0);
  $('ea-preview-stage').innerHTML = '<div class="ea-preview-ticket">' + html + '</div>';
  renderQr($('ea-preview-stage').querySelector('[data-qr]'));
}
function csvCell(v) {
  const s = String(v == null ? '' : v);
  return '"' + s.replace(/"/g,'""') + '"';
}
function exportCsv() {
  if (!admin()) return notify('Administrator access required.','error');
  const picked = selectedStudents();
  if (!picked.length) return notify('Select at least one student first.','error');
  const rows = [['student_name','admission_number','roll_no','class_name','section','date_of_birth','father_name']];
  picked.forEach(s => rows.push([s.student_name,s.admission_number || s.enroll_no,s.roll_no,s.class_name,s.section,s.dob,s.father_name]));
  const csv = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = 'ashiana-admit-card-selected-roster.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  const input = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i], next = input[i + 1];
    if (ch === '"' && quoted && next === '"') { cell += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (row.some(v => v !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(v => v !== '')) rows.push(row);
  return rows;
}
async function selectByCsv(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  try {
    const rows = parseCsv(await file.text());
    if (rows.length < 2) throw new Error('CSV has no student rows.');
    const headers = rows[0].map(x => x.toLowerCase().replace(/[\s-]+/g,'_'));
    const admissionIndex = headers.findIndex(x => ['admission_number','admission_no','admission','enroll_no'].includes(x));
    const rollIndex = headers.findIndex(x => ['roll_no','roll_number','roll'].includes(x));
    if (admissionIndex < 0 && rollIndex < 0) throw new Error('CSV needs an admission_number or roll_no column.');
    const wantedAdmission = new Set(), wantedRoll = new Set();
    rows.slice(1).forEach(row => {
      if (admissionIndex >= 0 && row[admissionIndex]) wantedAdmission.add(row[admissionIndex].toLowerCase());
      if (rollIndex >= 0 && row[rollIndex]) wantedRoll.add(row[rollIndex].toLowerCase());
    });
    let matches = 0;
    document.querySelectorAll('#ea-students .ea-check').forEach(box => {
      const s = students.find(x => String(x.id) === box.value);
      const admission = String(s && (s.admission_number || s.enroll_no) || '').toLowerCase();
      const roll = String(s && s.roll_no || '').toLowerCase();
      box.checked = Boolean((admission && wantedAdmission.has(admission)) || (roll && wantedRoll.has(roll)));
      if (box.checked) matches++;
    });
    countSelected(); renderPreview();
    notify(matches + ' existing student(s) matched from CSV. No roster records were changed.', matches ? 'success' : 'warning');
  } catch (e) { notify('CSV selection failed: ' + (e.message || e),'error'); }
  finally { event.target.value = ''; }
}
async function printCards() {
  if (!admin()) return notify('Administrator access required.','error');
  const exam = exams.find(x => x.id === $('ea-exam').value);
  const picked = selectedStudents();
  if (!exam || !picked.length) return notify('Select an examination and at least one student.','error');
  if (!subjects.length || subjects.some(x => !x.exam_date || !x.start_time || !x.end_time)) return notify('Save a complete timetable before printing.','error');
  const win = window.open('', '_blank');
  if (!win) return notify('Allow pop-ups to print admit cards.','error');
  win.document.open(); win.document.write('<title>Preparing admit cards</title><body style="font:16px Arial;padding:24px">Preparing ' + picked.length + ' admit card(s)…</body>'); win.document.close();
  try {
    const photoRows = await Promise.all(picked.map(async student => ({ student: student, photo: await studentPhoto(student) })));
    const session = sessions.find(x => x.id === exam.academic_session_id);
    const cards = photoRows.map((item, i) => cardHtml(item.student, exam, session && session.label || '', item.photo, assetUrls.signature, assetUrls.stamp, opaqueQr(), i)).join('');
    const base = new URL('.', location.href).href;
    const qrScript = new URL('./assets/vendor/qrcode.min.js', location.href).href;
    const printCss = '@page{size:A4 portrait;margin:10mm}*{box-sizing:border-box}body{margin:0;font:11px Arial;color:#17212b}.ea-ticket{height:277mm;position:relative;border:1.5px solid #124b38;padding:8mm 9mm;page-break-after:always;break-after:page;overflow:hidden}.ea-ticket:last-child{page-break-after:auto;break-after:auto}.ea-ticket .ea-top{display:flex;align-items:center;gap:10px;border-bottom:3px double #b18b36;padding-bottom:8px}.ea-ticket .ea-logo{width:66px;height:66px;object-fit:contain}.ea-ticket .ea-school{text-align:center;flex:1}.ea-ticket .ea-school h1{font:700 20px Georgia;color:#064e3b;margin:0}.ea-ticket .ea-school p{font-size:9px;margin:3px 0;color:#475569}.ea-ticket .ea-tag{text-align:center;background:#064e3b;color:white;font-weight:bold;letter-spacing:1.5px;padding:7px;width:72%;margin:12px auto}.ea-ticket h3{text-align:center;font-size:14px;margin:7px}.ea-ticket .ea-session{text-align:center;color:#596579;margin-bottom:10px}.ea-ticket .ea-identity{display:grid;grid-template-columns:1fr 30mm;gap:10px;border:1px solid #cbd5d1;padding:9px}.ea-ticket .ea-fields{display:grid;grid-template-columns:1fr 1fr;gap:8px}.ea-ticket .ea-fields small{display:block;color:#64748b;font-size:8px;text-transform:uppercase}.ea-ticket .ea-fields b{display:block;margin-top:3px;font-size:11px}.ea-ticket .ea-photo{width:28mm;height:35mm;object-fit:cover;border:1px solid #94a3b8;padding:2px}.ea-ticket h4{background:#eef5f0;color:#064e3b;font-weight:bold;padding:6px;margin:11px 0 6px;border-left:3px solid #b18b36}.ea-ticket table{width:100%;border-collapse:collapse}.ea-ticket th,.ea-ticket td{border:1px solid #b8c5bf;padding:6px 5px;text-align:left;font-size:9px}.ea-ticket th{background:#f1f5f2}.ea-ticket th:last-child{width:22mm}.ea-ticket td.ea-invigilator-sign{height:28px;min-width:22mm}.ea-ticket .ea-qrrow{display:flex;align-items:center;gap:10px;margin-top:10px;padding:8px;border:1px dashed #9aa9a2;font-size:9px;line-height:1.5}.ea-ticket .ea-qr{width:68px;height:68px;flex:none}.ea-ticket .ea-qr img{width:68px;height:68px}.ea-ticket ol{font-size:9px;line-height:1.55;padding-left:17px;margin:5px 0}.ea-ticket .ea-signs{display:flex;justify-content:space-between;gap:12px;margin-top:23px;align-items:end}.ea-ticket .ea-sign{width:32%;text-align:center;font-size:8px;position:relative;padding-top:45px}.ea-ticket .ea-sign img{position:absolute;max-height:40px;max-width:100%;object-fit:contain;left:50%;top:0;transform:translateX(-50%)}.ea-ticket .ea-sign span{display:block;border-top:1px solid #475569;padding-top:5px}.ea-ticket .ea-watermark{position:absolute;top:45%;left:5%;right:5%;text-align:center;transform:rotate(-28deg);font-size:34px;font-weight:900;letter-spacing:3px;color:#0f172a0b;pointer-events:none}.ea-ticket footer{position:absolute;bottom:7mm;left:9mm;right:9mm;text-align:center;border-top:1px solid #d5ded9;padding-top:5px;font-size:8px;color:#64748b}';
    win.document.open();
    win.document.write('<!doctype html><html><head><base href="' + esc(base) + '"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(exam.exam_name) + ' Admit Cards</title><script src="' + esc(qrScript) + '"><\/script><style>' + printCss + '</style></head><body>' + cards + '<script>window.addEventListener("load",function(){document.querySelectorAll("[data-qr]").forEach(function(el){var v=el.getAttribute("data-qr")||"";try{new QRCode(el,{text:v,width:68,height:68,correctLevel:QRCode.CorrectLevel.M});}catch(e){el.textContent="QR unavailable";}});setTimeout(function(){window.focus();window.print();},900);});<\/script></body></html>');
    win.document.close();
  } catch (e) {
    win.document.body.textContent = 'Could not prepare admit cards: ' + (e.message || e);
    notify('Admit card generation failed: ' + (e.message || e),'error');
  }
}
window.openExamAdmitCardGenerator = async function () {
  if (!admin() && !window.AshianaRolePermissions?.canOpenAdminPage?.('exam-admit-cards')) return notify('Administrator access is required.','error');
  ensure();
  const modal = $('admin-exam-admit-card-modal');
  if (window.showAdminUtilityPage && !window.showAdminUtilityPage('exam-admit-cards', modal)) return;
  modal.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
  if (busy) return;
  busy = true;
  try { await options(); await loadBranding(); }
  catch (e) { $('ea-exam').innerHTML = '<option value="">Could not load examinations</option>'; notify('Unable to load admit card generator: ' + (e.message || e),'error'); }
  finally { busy = false; }
};
window.closeExamAdmitCardGenerator = close;
document.addEventListener('DOMContentLoaded', ensure);
if (document.readyState !== 'loading') ensure();
})();
