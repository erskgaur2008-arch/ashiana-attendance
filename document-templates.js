/* Document Templates tool (shared by print.html and qr-print-counter.html).
   Customer/operator fills a simple form (Resume, Affidavit, Bonafide Certificate) and a
   ready-to-print A4 PDF is generated entirely in the browser using pdf-lib — no data is
   sent anywhere until the person chooses to send/print it.
   Usage: DocumentTemplates.mount(element, { mode: "customer" | "counter", exportName, onUse(file) }) */
(function () {
  "use strict";
  var BASE = (document.currentScript && document.currentScript.src) ? document.currentScript.src.replace(/[^/]*$/, "") : "./";

  function css() {
    if (document.getElementById("dtm-css")) return;
    var s = document.createElement("style");
    s.id = "dtm-css";
    s.textContent = [
      ".dtm{font:14px/1.45 system-ui,sans-serif;color:#1f2937;text-align:left}",
      ".dtm *{box-sizing:border-box}",
      ".dtm label{display:block;font-weight:600;font-size:13px;margin:10px 0 4px}",
      ".dtm select,.dtm input[type=text],.dtm textarea{width:100%;padding:9px;border:1px solid #cbd5e1;border-radius:9px;font:inherit;background:#fff;color:#111}",
      ".dtm textarea{resize:vertical;min-height:70px}",
      ".dtm .dtm-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}",
      ".dtm .dtm-mut{color:#64748b;font-size:12px;font-weight:400;margin:4px 0 0}",
      ".dtm .dtm-acts{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 4px}",
      ".dtm button{font:inherit;font-weight:700;border:1px solid #cbd5e1;background:#fff;color:#111;border-radius:9px;padding:10px 14px;cursor:pointer}",
      ".dtm button.dtm-main{background:#0f766e;border-color:#0f766e;color:#fff}",
      ".dtm button:disabled{opacity:.5;cursor:default}",
      ".dtm .dtm-msg{margin:8px 0;padding:8px 10px;border-radius:9px;font-weight:600}",
      ".dtm .dtm-msg.err{background:#fee2e2;color:#991b1b}.dtm .dtm-msg.ok{background:#dcfce7;color:#166534}",
      ".dtm .dtm-field{display:none}.dtm .dtm-field.on{display:block}"
    ].join("");
    document.head.appendChild(s);
  }

  var libD = {};
  function loadScript(src) {
    return libD[src] || (libD[src] = new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = src; s.onload = res;
      s.onerror = function () { delete libD[src]; rej(new Error("Template tool load nahi ho paya. Internet check karke dobara koshish karein.")); };
      document.head.appendChild(s);
    }));
  }
  function needPdfLib() { return window.PDFLib ? Promise.resolve() : loadScript(BASE + "assets/vendor/pdf-lib.min.js"); }

  /* ---------- template definitions ---------- */
  var TEMPLATES = {
    resume: {
      label: "Resume",
      title: "RESUME",
      fields: [
        { id: "name", label: "Poora naam *", type: "text", required: true },
        { id: "phone", label: "Mobile number", type: "text" },
        { id: "email", label: "Email", type: "text" },
        { id: "address", label: "Address", type: "text" },
        { id: "objective", label: "Career objective", type: "textarea" },
        { id: "education", label: "Education (ek line mein ek qualification)", type: "textarea" },
        { id: "experience", label: "Work experience (ek line mein ek kaam)", type: "textarea" },
        { id: "skills", label: "Skills (comma se alag karein)", type: "textarea" }
      ],
      build: function (v) {
        var blocks = [];
        if (v.phone || v.email || v.address) blocks.push({ h: null, lines: [[v.phone, v.email, v.address].filter(Boolean).join("  ·  ")] });
        if (v.objective) blocks.push({ h: "Career objective", lines: wrap(v.objective) });
        if (v.education) blocks.push({ h: "Education", lines: bulleted(v.education) });
        if (v.experience) blocks.push({ h: "Experience", lines: bulleted(v.experience) });
        if (v.skills) blocks.push({ h: "Skills", lines: wrap(v.skills.split(",").map(function (x) { return x.trim(); }).filter(Boolean).join(", ")) });
        return { heading: (v.name || "Resume").toUpperCase(), blocks: blocks };
      }
    },
    affidavit: {
      label: "Affidavit",
      title: "AFFIDAVIT",
      fields: [
        { id: "name", label: "Main, (poora naam) *", type: "text", required: true },
        { id: "relative", label: "Pita/Pati ka naam (S/O, D/O, W/O)", type: "text" },
        { id: "age", label: "Umar (age)", type: "text" },
        { id: "address", label: "Address", type: "text" },
        { id: "statement", label: "Affidavit mein kya likhna hai (statement) *", type: "textarea", required: true },
        { id: "place", label: "Place", type: "text" },
        { id: "date", label: "Date", type: "text" }
      ],
      build: function (v) {
        var opening = "I, " + (v.name || "____________________") +
          (v.relative ? ", S/O, D/O, W/O " + v.relative : "") +
          (v.age ? ", aged " + v.age + " years" : "") +
          (v.address ? ", resident of " + v.address : "") +
          ", do hereby solemnly affirm and declare as under:";
        var blocks = [{ h: null, lines: wrap(opening) }, { h: null, lines: wrap(v.statement || "") }];
        blocks.push({ h: null, lines: wrap("That the above statement is true and correct to the best of my knowledge and belief and nothing material has been concealed therefrom.") });
        return { heading: "AFFIDAVIT", blocks: blocks, footer: [(v.place ? "Place: " + v.place : ""), (v.date ? "Date: " + v.date : ""), "", "Deponent"].filter(function (x) { return x !== undefined; }) };
      }
    },
    bonafide: {
      label: "Bonafide Certificate",
      title: "BONAFIDE CERTIFICATE",
      fields: [
        { id: "org", label: "Institute / Organisation ka naam *", type: "text", required: true },
        { id: "name", label: "Student/Employee ka naam *", type: "text", required: true },
        { id: "relative", label: "Pita/Pati ka naam (S/O, D/O, W/O)", type: "text" },
        { id: "role", label: "Yeh student hai ya employee ya member?", type: "text" },
        { id: "since", label: "Kab se (date/session)", type: "text" },
        { id: "purpose", label: "Kis maksad ke liye certificate chahiye", type: "text" },
        { id: "place", label: "Place", type: "text" },
        { id: "date", label: "Date", type: "text" }
      ],
      build: function (v) {
        var role = v.role || "member";
        var body = "This is to certify that " + (v.name || "____________________") +
          (v.relative ? ", S/O, D/O, W/O " + v.relative : "") +
          " is a bonafide " + role + " of " + (v.org || "this institute/organisation") +
          (v.since ? " since " + v.since : "") + "." +
          (v.purpose ? " This certificate is being issued for the purpose of " + v.purpose + "." : "");
        return {
          heading: (v.org || "").toUpperCase(),
          blocks: [{ h: null, lines: wrap(body) }],
          footer: [(v.place ? "Place: " + v.place : ""), (v.date ? "Date: " + v.date : ""), "", "Authorised Signatory"].filter(function (x) { return x !== undefined; })
        };
      }
    }
  };

  function wrap(text, max) {
    max = max || 92;
    var words = String(text || "").replace(/\s+/g, " ").trim().split(" "), lines = [], cur = "";
    words.forEach(function (w) {
      if (!w) return;
      if ((cur + " " + w).trim().length > max) { if (cur) lines.push(cur); cur = w; }
      else cur = (cur ? cur + " " : "") + w;
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  }
  function bulleted(text) {
    var out = [];
    String(text || "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean).forEach(function (l) {
      wrap("•  " + l, 90).forEach(function (w, i) { out.push(i === 0 ? w : "   " + w); });
    });
    return out.length ? out : [""];
  }

  /* ---------- PDF rendering ---------- */
  async function renderPdf(kind, values) {
    await needPdfLib();
    var PL = window.PDFLib, doc = await PL.PDFDocument.create();
    var font = await doc.embedFont(PL.StandardFonts.Helvetica), bold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    var W = 595.28, H = 841.89, margin = 56;
    var page = doc.addPage([W, H]), y = H - margin;
    var tpl = TEMPLATES[kind], data = tpl.build(values);

    function line(text, opts) {
      opts = opts || {};
      var size = opts.size || 11, f = opts.bold ? bold : font, gap = opts.gap != null ? opts.gap : size + 7;
      if (y - size < margin) { page = doc.addPage([W, H]); y = H - margin; }
      var x = margin;
      if (opts.center) { var tw = f.widthOfTextAtSize(text, size); x = Math.max(margin, (W - tw) / 2); }
      page.drawText(text, { x: x, y: y - size, size: size, font: f });
      y -= gap;
    }

    line(tpl.title, { size: 18, bold: true, center: true, gap: 30 });
    if (data.heading) line(data.heading, { size: 14, bold: true, center: true, gap: 26 });
    data.blocks.forEach(function (b) {
      if (b.h) { line(b.h, { size: 12, bold: true, gap: 18 }); }
      (b.lines || [""]).forEach(function (l) { line(l || " ", { size: 11 }); });
      y -= 8;
    });
    if (data.footer && data.footer.length) {
      y -= 18;
      data.footer.forEach(function (l) { line(l || " ", { size: 11 }); });
    }
    return new Blob([await doc.save()], { type: "application/pdf" });
  }

  /* ---------- UI ---------- */
  function mount(el, opts) {
    opts = opts || {};
    css();
    el.innerHTML = "";
    var root = document.createElement("div"); root.className = "dtm"; el.appendChild(root);

    var kindLabel = document.createElement("label"); kindLabel.textContent = "Document type";
    var kindSel = document.createElement("select");
    Object.keys(TEMPLATES).forEach(function (k) { var o = document.createElement("option"); o.value = k; o.textContent = TEMPLATES[k].label; kindSel.appendChild(o); });
    root.append(kindLabel, kindSel);

    var fieldsBox = document.createElement("div");
    root.appendChild(fieldsBox);

    var inputs = {};
    function renderFields() {
      fieldsBox.innerHTML = ""; inputs = {};
      TEMPLATES[kindSel.value].fields.forEach(function (f) {
        var wrap = document.createElement("div");
        var lab = document.createElement("label"); lab.textContent = f.label; wrap.appendChild(lab);
        var input = document.createElement(f.type === "textarea" ? "textarea" : "input");
        if (f.type !== "textarea") input.type = "text";
        if (f.type === "textarea") input.rows = 3;
        input.maxLength = 600;
        wrap.appendChild(input);
        fieldsBox.appendChild(wrap);
        inputs[f.id] = input;
      });
    }
    renderFields();
    kindSel.onchange = renderFields;

    var mut = document.createElement("p"); mut.className = "dtm-mut";
    mut.textContent = "Yeh ek general template hai, kisi vakil/CA ki salaah ki jagah nahi leta. Blank details print se pehle khud bhar/check kar lein.";
    root.appendChild(mut);

    var acts = document.createElement("div"); acts.className = "dtm-acts";
    var useBtn = document.createElement("button"); useBtn.type = "button"; useBtn.className = "dtm-main"; useBtn.textContent = "📝 Document taiyar karein";
    var dlBtn = document.createElement("button"); dlBtn.type = "button"; dlBtn.textContent = "⬇ PDF download";
    acts.append(useBtn, dlBtn);
    root.appendChild(acts);

    var msg = document.createElement("div");
    root.appendChild(msg);
    function say(text, cls) { msg.innerHTML = ""; var d = document.createElement("div"); d.className = "dtm-msg " + cls; d.textContent = text; msg.appendChild(d); }

    function collect() {
      var kind = kindSel.value, values = {}, missing = [];
      TEMPLATES[kind].fields.forEach(function (f) {
        var v = (inputs[f.id].value || "").trim();
        values[f.id] = v;
        if (f.required && !v) missing.push(f.label.replace(/\s*\*$/, ""));
      });
      if (missing.length) throw new Error("Yeh bharein: " + missing.join(", "));
      return { kind: kind, values: values };
    }

    async function makeBlob(btn) {
      var old = btn.textContent; btn.disabled = true; btn.textContent = "Taiyar ho raha hai…";
      try {
        var c = collect();
        var blob = await renderPdf(c.kind, c.values);
        return { blob: blob, label: TEMPLATES[c.kind].label, name: (c.values.name || c.values.org || c.kind) };
      } finally { btn.disabled = false; btn.textContent = old; }
    }

    dlBtn.onclick = async function () {
      try {
        var r = await makeBlob(dlBtn);
        var name = (opts.exportName ? opts.exportName(r.label + " - " + r.name + ".pdf") : (r.label + ".pdf"));
        var a = document.createElement("a"); a.href = URL.createObjectURL(r.blob); a.download = name; document.body.append(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        say("PDF download ho gayi.", "ok");
      } catch (e) { say(e.message || "PDF nahi ban payi.", "err"); }
    };

    useBtn.onclick = async function () {
      try {
        var r = await makeBlob(useBtn);
        var name = (opts.exportName ? opts.exportName(r.label + " - " + r.name + ".pdf") : (r.label + ".pdf"));
        var file = new File([r.blob], name, { type: "application/pdf" });
        say(r.label + " taiyar hai.", "ok");
        if (opts.onUse) opts.onUse(file);
      } catch (e) { say(e.message || "Document nahi ban paya.", "err"); }
    };
  }

  window.DocumentTemplates = { mount: mount };
})();
