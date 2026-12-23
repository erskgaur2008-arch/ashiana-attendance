/* Passport / Stamp / Photo-print maker (shared by print.html and qr-print-counter.html).
   Everything runs in the browser: photos never leave the device until the user chooses to send/print.
   Usage: PassportMaker.mount(element, { mode: "customer" | "counter", onUse(file) }) */
(function () {
  "use strict";
  var BASE = (document.currentScript && document.currentScript.src) ? document.currentScript.src.replace(/[^/]*$/, "") : "./";
  var MM = 25.4;
  var SIZES = [
    { g: "Passport size", id: "p3545", label: "Passport 35 × 45 mm (India)", w: 35, h: 45 },
    { g: "Passport size", id: "p2x2", label: "Passport 2 × 2 inch (51 × 51 mm)", w: 50.8, h: 50.8 },
    { g: "Passport size", id: "p3333", label: "Visa 33 × 33 mm", w: 33, h: 33 },
    { g: "Passport size", id: "p3848", label: "Passport 38 × 48 mm", w: 38, h: 48 },
    { g: "Stamp size", id: "s2025", label: "Stamp 20 × 25 mm", w: 20, h: 25 },
    { g: "Stamp size", id: "s2530", label: "Stamp 25 × 30 mm", w: 25, h: 30 },
    { g: "Stamp size", id: "s1318", label: "Mini stamp 13 × 18 mm", w: 13, h: 18 },
    { g: "Photo print size", id: "f35x5", label: "3.5 × 5 inch (3R)", w: 88.9, h: 127 },
    { g: "Photo print size", id: "f4x6", label: "4 × 6 inch", w: 101.6, h: 152.4 },
    { g: "Photo print size", id: "f5x7", label: "5 × 7 inch", w: 127, h: 177.8 },
    { g: "Photo print size", id: "f6x8", label: "6 × 8 inch", w: 152.4, h: 203.2 },
    { g: "Custom", id: "custom", label: "Custom size (mm)", w: 35, h: 45 }
  ];
  var PAPERS = { A4: [210, 297], "4x6": [101.6, 152.4], "5x7": [127, 177.8], A5: [148, 210], A3: [297, 420] };
  var COLORS = [["#ffffff", "Safed"], ["#2f6fd6", "Neela"], ["#d93a3a", "Laal"], ["#e6e6e6", "Grey"]];
  var uid = 0;

  function css() {
    if (document.getElementById("ppm-css")) return;
    var s = document.createElement("style");
    s.id = "ppm-css";
    s.textContent = [
      ".ppm{font:14px/1.45 system-ui,sans-serif;color:#1f2937;text-align:left}",
      ".ppm *{box-sizing:border-box}",
      ".ppm label{display:block;font-weight:600;font-size:13px;margin:10px 0 4px}",
      ".ppm select,.ppm input[type=number]{width:100%;padding:9px;border:1px solid #cbd5e1;border-radius:9px;font:inherit;background:#fff;color:#111}",
      ".ppm .pp-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}",
      ".ppm .pp-row3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}",
      ".ppm .pp-drop{display:block;border:2px dashed #94a3b8;border-radius:12px;padding:16px;text-align:center;cursor:pointer;background:#f8fafc;font-weight:600}",
      ".ppm .pp-mut{color:#64748b;font-size:12px;font-weight:400}",
      ".ppm .pp-chk{display:flex;gap:8px;align-items:center;font-weight:600;margin:8px 0}",
      ".ppm .pp-chk input{width:18px;height:18px}",
      ".ppm .pp-items{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;margin:12px 0}",
      ".ppm .pp-item{border:1px solid #e2e8f0;border-radius:12px;padding:8px;background:#fff}",
      ".ppm .pp-item canvas{width:100%;display:block;border-radius:8px;background:#eee;touch-action:none;cursor:grab}",
      ".ppm .pp-item input[type=range]{width:100%}",
      ".ppm .pp-item .pp-top{display:flex;justify-content:space-between;gap:6px;align-items:center;font-size:12px;margin-bottom:6px}",
      ".ppm .pp-item .pp-top b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".ppm .pp-item button{padding:5px 8px;font-size:12px}",
      ".ppm button{font:inherit;font-weight:700;border:1px solid #cbd5e1;background:#fff;color:#111;border-radius:9px;padding:9px 12px;cursor:pointer}",
      ".ppm button.pp-main{background:#0f766e;border-color:#0f766e;color:#fff}",
      ".ppm button:disabled{opacity:.5;cursor:default}",
      ".ppm .pp-acts{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}",
      ".ppm .pp-sheet{border:1px solid #cbd5e1;background:#e5e7eb;border-radius:10px;padding:8px;overflow:auto;text-align:center}",
      ".ppm .pp-sheet canvas{max-width:100%;height:auto;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.25);margin:4px}",
      ".ppm .pp-sw{display:flex;gap:8px;align-items:center;flex-wrap:wrap}",
      ".ppm .pp-sw label{display:inline-flex;margin:0;align-items:center;gap:4px;font-weight:600}",
      ".ppm .pp-sw span.sw{width:26px;height:26px;border-radius:50%;border:2px solid #94a3b8;display:inline-block}",
      ".ppm .pp-sw input:checked+span.sw{outline:3px solid #0f766e}",
      ".ppm .pp-sw input{position:absolute;opacity:0;width:1px;height:1px}",
      ".ppm .pp-msg{margin:8px 0;padding:8px 10px;border-radius:9px;font-weight:600}",
      ".ppm .pp-msg.err{background:#fee2e2;color:#991b1b}.ppm .pp-msg.ok{background:#dcfce7;color:#166534}",
      ".ppm .pp-hide{display:none!important}"
    ].join("");
    document.head.appendChild(s);
  }

  var libP = {};
  function loadScript(src) {
    return libP[src] || (libP[src] = new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = src; s.onload = res;
      s.onerror = function () { delete libP[src]; rej(new Error("PDF tool load nahi ho paya. Internet check karke dobara koshish karein.")); };
      document.head.appendChild(s);
    }));
  }
  function needPdfLib() { return window.PDFLib ? Promise.resolve() : loadScript(BASE + "assets/vendor/pdf-lib.min.js"); }

  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ---------- image processing ---------- */
  // Background colour estimate (median of the outer ring) + flood fill from the edges -> 1 = background.
  function bgMask(img, w, h, tol) {
    var d = img.data, ring = Math.max(2, Math.round(Math.min(w, h) * 0.03)), R = [], G = [], B = [], x, y, i;
    function take(px, py) { i = (py * w + px) * 4; R.push(d[i]); G.push(d[i + 1]); B.push(d[i + 2]); }
    var step = Math.max(1, Math.floor(Math.max(w, h) / 200));
    for (x = 0; x < w; x += step) for (y = 0; y < ring; y++) { take(x, y); take(x, h - 1 - y); }
    for (y = 0; y < h; y += step) for (x = 0; x < ring; x++) { take(x, y); take(w - 1 - x, y); }
    function med(a) { a.sort(function (p, q) { return p - q; }); return a[a.length >> 1]; }
    var br = med(R), bg = med(G), bb = med(B), t2 = tol * tol;
    var mask = new Uint8Array(w * h), stack = new Int32Array(w * h), sp = 0;
    function isBg(p) { var q = p * 4, a = d[q] - br, b = d[q + 1] - bg, c = d[q + 2] - bb; return a * a + b * b + c * c <= t2; }
    function seed(p) { if (!mask[p] && isBg(p)) { mask[p] = 1; stack[sp++] = p; } }
    for (x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (sp) {
      var p = stack[--sp], px = p % w;
      if (px > 0) seed(p - 1);
      if (px < w - 1) seed(p + 1);
      if (p >= w) seed(p - w);
      if (p < w * (h - 1)) seed(p + w);
    }
    return mask;
  }
  function boxBlur(a, w, h, r) { // a: Float32Array 0..1
    if (r < 1) return a;
    var t = new Float32Array(a.length), o = new Float32Array(a.length), x, y, k, s, n = 2 * r + 1;
    for (y = 0; y < h; y++) {
      s = 0;
      for (k = -r; k <= r; k++) s += a[y * w + clamp(k, 0, w - 1)];
      for (x = 0; x < w; x++) {
        t[y * w + x] = s / n;
        s += a[y * w + clamp(x + r + 1, 0, w - 1)] - a[y * w + clamp(x - r, 0, w - 1)];
      }
    }
    for (x = 0; x < w; x++) {
      s = 0;
      for (k = -r; k <= r; k++) s += t[clamp(k, 0, h - 1) * w + x];
      for (y = 0; y < h; y++) {
        o[y * w + x] = s / n;
        s += t[clamp(y + r + 1, 0, h - 1) * w + x] - t[clamp(y - r, 0, h - 1) * w + x];
      }
    }
    return o;
  }
  function removeBg(ctx, w, h, tol, fill) {
    var img = ctx.getImageData(0, 0, w, h), d = img.data, mask = bgMask(img, w, h, tol), n = w * h, p;
    var a = new Float32Array(n);
    for (p = 0; p < n; p++) a[p] = mask[p] ? 0 : 1;
    // shave one pixel off the subject to avoid a halo, then soften the edge
    var er = new Float32Array(a);
    for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
      p = y * w + x;
      if (a[p] && (!a[p - 1] || !a[p + 1] || !a[p - w] || !a[p + w])) er[p] = 0;
    }
    a = boxBlur(er, w, h, Math.max(1, Math.round(Math.min(w, h) / 220)));
    var fr = parseInt(fill.slice(1, 3), 16), fg = parseInt(fill.slice(3, 5), 16), fb = parseInt(fill.slice(5, 7), 16);
    for (p = 0; p < n; p++) {
      var q = p * 4, al = a[p];
      d[q] = d[q] * al + fr * (1 - al); d[q + 1] = d[q + 1] * al + fg * (1 - al); d[q + 2] = d[q + 2] * al + fb * (1 - al); d[q + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  function enhance(ctx, w, h) {
    var img = ctx.getImageData(0, 0, w, h), d = img.data, n = w * h, hist = new Uint32Array(256), p, v;
    for (p = 0; p < n; p++) { v = (d[p * 4] * 0.3 + d[p * 4 + 1] * 0.59 + d[p * 4 + 2] * 0.11) | 0; hist[v]++; }
    var lo = 0, hi = 255, acc = 0, cut = n * 0.01;
    for (v = 0; v < 256; v++) { acc += hist[v]; if (acc > cut) { lo = v; break; } }
    acc = 0;
    for (v = 255; v >= 0; v--) { acc += hist[v]; if (acc > cut) { hi = v; break; } }
    if (hi - lo < 40) { lo = Math.max(0, lo - 10); hi = Math.min(255, hi + 10); }
    var mean = 0;
    for (v = 0; v < 256; v++) mean += v * hist[v];
    mean /= n;
    var gamma = mean < 110 ? 0.8 : (mean < 135 ? 0.92 : 1), lut = new Uint8ClampedArray(256), g = 255 / Math.max(1, hi - lo);
    for (v = 0; v < 256; v++) lut[v] = 255 * Math.pow(clamp((v - lo) * g, 0, 255) / 255, gamma);
    for (p = 0; p < n; p++) { var q = p * 4; d[q] = lut[d[q]]; d[q + 1] = lut[d[q + 1]]; d[q + 2] = lut[d[q + 2]]; }
    // light sharpen
    var src = new Uint8ClampedArray(d), s = 0.45, x, y, c, i;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = (y * w + x) * 4;
      for (c = 0; c < 3; c++) {
        var o = src[i + c] * (1 + 4 * s) - s * (src[i + c - 4] + src[i + c + 4] + src[i + c - w * 4] + src[i + c + w * 4]);
        d[i + c] = o < 0 ? 0 : o > 255 ? 255 : o;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // Crop box {cx,cy,h} in source pixels for a target aspect (w/h).
  function fitCrop(it, ratio) {
    var sw = it.src.width, sh = it.src.height, c = it.crop;
    var ch = Math.min(c.h, sh, sw / ratio), cw = ch * ratio;
    return { x: clamp(c.cx - cw / 2, 0, sw - cw), y: clamp(c.cy - ch / 2, 0, sh - ch), w: cw, h: ch, ch: ch };
  }
  function autoCrop(it, ratio) {
    var sw = it.src.width, sh = it.src.height;
    var def = function () { var ch = Math.min(sh, sw / ratio); return { cx: sw / 2, cy: ch / 2 + (sh - ch) * 0.15, h: ch }; };
    var scale = 300 / Math.max(sw, sh), tw = Math.max(20, Math.round(sw * scale)), th = Math.max(20, Math.round(sh * scale));
    var tc = mk(tw, th), tx = tc.getContext("2d", { willReadFrequently: true });
    tx.drawImage(it.src, 0, 0, tw, th);
    var img = tx.getImageData(0, 0, tw, th), mask = bgMask(img, tw, th, 38), x, y;
    var rows = new Uint32Array(th), cols = new Uint32Array(tw), tot = 0;
    for (y = 0; y < th; y++) for (x = 0; x < tw; x++) if (!mask[y * tw + x]) { rows[y]++; cols[x]++; tot++; }
    if (tot < tw * th * 0.06 || tot > tw * th * 0.9) return def();
    var top = 0, bot = th - 1, l = 0, r = tw - 1;
    while (top < th && rows[top] < tw * 0.04) top++;
    while (bot > 0 && rows[bot] < tw * 0.04) bot--;
    while (l < tw && cols[l] < th * 0.04) l++;
    while (r > 0 && cols[r] < th * 0.04) r--;
    if (bot - top < th * 0.15) return def();
    var bw = (r - l) / scale, btop = top / scale, bbot = bot / scale;
    // The subject (head+shoulders) fills most of the frame: head top sits ~8% below the frame top.
    var ch = Math.max((bbot - btop) * 1.16, bw / ratio * 1.12);
    ch = Math.min(ch, sh, sw / ratio);
    var cy = btop - ch * 0.08 + ch / 2;
    if (cy + ch / 2 > sh) cy = sh - ch / 2;
    return { cx: ((l + r) / 2) / scale, cy: Math.max(ch / 2, cy), h: ch };
  }
  async function faceCrop(it, ratio) {
    try {
      if (!("FaceDetector" in window)) return null;
      var f = await new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 }).detect(it.src);
      if (!f || !f.length) return null;
      var b = f[0].boundingBox, sw = it.src.width, sh = it.src.height;
      var ch = Math.min(b.height / 0.52, sh, sw / ratio);
      return { cx: b.x + b.width / 2, cy: Math.min(sh - ch / 2, Math.max(ch / 2, b.y + b.height / 2 + ch * 0.06)), h: ch };
    } catch (e) { return null; }
  }

  function mount(root, opts) {
    css();
    opts = opts || {};
    var counter = opts.mode === "counter";
    var items = [], S = { size: "p3545", cw: 35, ch: 45, paper: "A4", orient: "auto", gap: 2, margin: 6, guides: "lines", border: false, copies: 8, fill: true, enhance: true, bg: false, bgColor: "#ffffff", tol: 40 };
    var sizeOpts = "", grp = "";
    SIZES.forEach(function (z) {
      if (z.g !== grp) { if (grp) sizeOpts += "</optgroup>"; sizeOpts += '<optgroup label="' + z.g + '">'; grp = z.g; }
      sizeOpts += '<option value="' + z.id + '">' + z.label + "</option>";
    });
    sizeOpts += "</optgroup>";
    var swHtml = COLORS.map(function (c, i) { return '<label><input type="radio" name="ppbg' + (++uid) + '" value="' + c[0] + '"' + (i === 0 ? " checked" : "") + '><span class="sw" style="background:' + c[0] + '"></span>' + c[1] + "</label>"; }).join("");
    root.innerHTML = '<div class="ppm">' +
      '<label class="pp-drop"><input type="file" accept="image/*" multiple hidden data-r="file">📷 Photo(s) chunein (ek ya kai photo ek saath)<br><span class="pp-mut">Photo aapke phone/computer me hi process hoti hai</span></label>' +
      '<div class="pp-items" data-r="items"></div>' +
      '<div class="pp-row"><div><label>Photo size</label><select data-r="size">' + sizeOpts + '</select></div>' +
      '<div><label>Paper</label><select data-r="paper"><option value="A4">A4</option><option value="4x6">4 × 6 inch</option><option value="5x7">5 × 7 inch</option><option value="A5">A5</option><option value="A3">A3</option></select></div></div>' +
      '<div class="pp-row pp-hide" data-r="customRow"><div><label>Width (mm)</label><input type="number" min="10" max="250" step="0.5" value="35" data-r="cw"></div><div><label>Height (mm)</label><input type="number" min="10" max="350" step="0.5" value="45" data-r="chh"></div></div>' +
      '<div class="pp-row"><div><label>Har photo ki copies</label><input type="number" min="1" max="200" value="8" data-r="copies"></div>' +
      '<div><label>Page orientation</label><select data-r="orient"><option value="auto">Auto (zyada photo fit)</option><option value="p">Portrait</option><option value="l">Landscape</option></select></div></div>' +
      '<label class="pp-chk"><input type="checkbox" checked data-r="fill"> Page bhar do (copies apne aap ek page me fit)</label>' +
      '<div class="pp-row3"><div><label>Gap (mm)</label><input type="number" min="0" max="20" step="0.5" value="2" data-r="gap"></div><div><label>Margin (mm)</label><input type="number" min="0" max="30" step="1" value="6" data-r="margin"></div>' +
      '<div><label>✂ Cutting guide</label><select data-r="guides"><option value="lines">Cut lines</option><option value="box">Photo border</option><option value="none">Off</option></select></div></div>' +
      '<label class="pp-chk"><input type="checkbox" checked data-r="enh"> ✨ Auto enhance (photo saaf + brightness)</label>' +
      '<label class="pp-chk"><input type="checkbox" data-r="bg"> 🧹 Background hatao (plain background wali photo par)</label>' +
      '<div data-r="bgBox" class="pp-hide"><div class="pp-sw">' + swHtml + '<label>Custom <input type="color" value="#ffffff" data-r="bgc" style="width:34px;height:28px;padding:0;border:0"></label></div>' +
      '<label>Background kitna hataye: <span data-r="tolv">40</span></label><input type="range" min="12" max="95" value="40" data-r="tol" style="width:100%">' +
      '<div class="pp-mut">Agar kapde ya baal bhi kat rahe hon to slider kam karein; peeche ka rang bacha ho to badhayein.</div></div>' +
      '<div class="pp-msg pp-hide" data-r="msg"></div>' +
      '<div class="pp-acts"><button type="button" class="pp-main" data-r="pdf">⬇ PDF export</button><button type="button" data-r="jpg">⬇ JPG</button>' +
      (counter ? '<button type="button" data-r="print">🖨 Print</button>' : '<button type="button" class="pp-main" data-r="use">🖨 Print ke liye bhejein</button>') + '<button type="button" data-r="clear">🧹 Clear / New</button></div>' +
      '<div class="pp-mut" data-r="info"></div>' +
      '<div class="pp-sheet" data-r="sheet"><span class="pp-mut">Photo chunne ke baad yahan A4 sheet ka preview dikhega.</span></div></div>';
    var $ = {}, i;
    root.querySelectorAll("[data-r]").forEach(function (e) { $[e.getAttribute("data-r")] = e; });
    var bgRadios = root.querySelectorAll('.pp-sw input[type=radio]');

    function say(t, cls) { $.msg.textContent = t || ""; $.msg.className = "pp-msg " + (cls || "") + (t ? "" : " pp-hide"); }
    function clearAll(){
      items=[];$.file.value="";
      Object.assign(S,{size:"p3545",cw:35,ch:45,paper:"A4",orient:"auto",gap:2,margin:6,guides:"lines",border:false,copies:8,fill:true,enhance:true,bg:false,bgColor:"#ffffff",tol:40});
      $.size.value="p3545";$.paper.value="A4";$.orient.value="auto";$.cw.value="35";$.chh.value="45";$.copies.value="8";$.fill.checked=true;$.copies.disabled=true;
      $.gap.value="2";$.margin.value="6";$.guides.value="lines";$.enh.checked=true;$.bg.checked=false;$.bgc.value="#ffffff";$.tol.value="40";$.tolv.textContent="40";
      bgRadios.forEach(function(r){r.checked=r.value==="#ffffff";});
      $.customRow.classList.add("pp-hide");$.bgBox.classList.add("pp-hide");$.items.replaceChildren();say("");
      drawSheet();
    }
    function sizeDims() { var z = SIZES.filter(function (x) { return x.id === S.size; })[0]; return z.id === "custom" ? [S.cw, S.ch] : [z.w, z.h]; }
    function ratio() { var d = sizeDims(); return d[0] / d[1]; }

    /* ---- render one photo into a cell canvas ---- */
    function renderCell(it, pw, ph) {
      var c = mk(pw, ph), x = c.getContext("2d", { willReadFrequently: true }), b = fitCrop(it, ratio());
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
      x.imageSmoothingQuality = "high";
      x.drawImage(it.src, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height);
      if (S.enhance) enhance(x, c.width, c.height);
      if (S.bg) removeBg(x, c.width, c.height, S.tol, S.bgColor);
      return c;
    }
    function drawPreview(it) {
      var d = sizeDims(), pw = 240, ph = Math.round(240 * d[1] / d[0]);
      it.cv.width = pw; it.cv.height = ph;
      it.cv.getContext("2d").drawImage(renderCell(it, pw, ph), 0, 0);
    }
    function redrawAll() { items.forEach(drawPreview); sheetSoon(); }

    /* ---- photo cards ---- */
    function relayoutCards() {
      $.items.replaceChildren();
      items.forEach(function (it, idx) {
        var card = document.createElement("div"); card.className = "pp-item";
        card.innerHTML = '<div class="pp-top"><b></b><button type="button" data-a="del">✕</button></div><canvas></canvas>' +
          '<label style="margin:6px 0 2px">Zoom</label><input type="range" min="20" max="100" value="100" data-a="zoom">' +
          '<div class="pp-row" style="margin-top:6px"><button type="button" data-a="auto">✂ Auto crop</button><button type="button" data-a="solo">Sirf yeh</button></div>';
        card.querySelector("b").textContent = it.name;
        it.cv = card.querySelector("canvas"); it.zoom = card.querySelector('[data-a=zoom]');
        var z = fitCrop(it, ratio());
        it.zoom.value = String(Math.round(z.ch / Math.min(it.src.height, it.src.width / ratio()) * 100));
        card.querySelector('[data-a=del]').onclick = function () { items.splice(idx, 1); relayoutCards(); sheetSoon(); };
        card.querySelector('[data-a=auto]').onclick = function () { runAuto(it).then(function () { relayoutCards(); sheetSoon(); }); };
        card.querySelector('[data-a=solo]').onclick = function () { items = [it]; relayoutCards(); sheetSoon(); };
        it.zoom.oninput = function () {
          var full = Math.min(it.src.height, it.src.width / ratio());
          it.crop.h = full * (Number(it.zoom.value) / 100); drawPreview(it); sheetSoon();
        };
        var drag = null;
        it.cv.onpointerdown = function (e) { drag = { x: e.clientX, y: e.clientY }; it.cv.setPointerCapture(e.pointerId); it.cv.style.cursor = "grabbing"; };
        it.cv.onpointermove = function (e) {
          if (!drag) return;
          var b = fitCrop(it, ratio()), k = b.w / it.cv.getBoundingClientRect().width;
          it.crop.cx = b.x + b.w / 2 - (e.clientX - drag.x) * k; it.crop.cy = b.y + b.h / 2 - (e.clientY - drag.y) * k; it.crop.h = b.ch;
          drag = { x: e.clientX, y: e.clientY }; drawPreview(it); sheetSoon();
        };
        it.cv.onpointerup = it.cv.onpointercancel = function () { drag = null; it.cv.style.cursor = "grab"; };
        $.items.appendChild(card);
        drawPreview(it);
      });
    }
    async function runAuto(it) { it.crop = (await faceCrop(it, ratio())) || autoCrop(it, ratio()); }

    async function addFiles(list) {
      say("");
      for (var k = 0; k < list.length; k++) {
        var f = list[k];
        if (!/^image\//.test(f.type)) { say("\"" + f.name + "\" photo nahi hai, chhod di.", "err"); continue; }
        if (items.length >= 40) { say("Ek saath maximum 40 photos.", "err"); break; }
        try {
          var bmp = await createImageBitmap(f), sc = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
          var c = mk(bmp.width * sc, bmp.height * sc); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
          var it = { id: ++uid, name: f.name, src: c, crop: null };
          await runAuto(it);
          items.push(it);
        } catch (e) { say("\"" + f.name + "\" khul nahi payi.", "err"); }
      }
      relayoutCards(); sheetSoon();
    }

    /* ---- sheet layout ---- */
    function plan() {
      var d = sizeDims(), P = PAPERS[S.paper], best = null;
      ["p", "l"].forEach(function (o) {
        if (S.orient !== "auto" && S.orient !== o) return;
        var pw = o === "p" ? P[0] : P[1], ph = o === "p" ? P[1] : P[0];
        var cols = Math.floor((pw - 2 * S.margin + S.gap + 1e-6) / (d[0] + S.gap)), rows = Math.floor((ph - 2 * S.margin + S.gap + 1e-6) / (d[1] + S.gap));
        if (cols < 1 || rows < 1) return;
        if (!best || cols * rows > best.cols * best.rows) best = { pw: pw, ph: ph, cols: cols, rows: rows };
      });
      return best;
    }
    function cellList(cap) {
      var list = [], n = items.length;
      if (!n) return list;
      var per = S.fill ? Math.max(1, Math.floor(cap / n)) : S.copies;
      items.forEach(function (it) { for (var k = 0; k < per; k++) list.push(it); });
      return list;
    }
    function renderSheets(dpi) {
      var pl = plan(), d = sizeDims();
      if (!pl) return { error: "Yeh photo size is paper par fit nahi hota. Bada paper ya chhota gap/margin chunein." };
      var cap = pl.cols * pl.rows, list = cellList(cap);
      if (!list.length) return { pages: [], pl: pl, count: 0 };
      var px = function (mm) { return mm * dpi / MM; }, cache = {}, pages = [];
      for (var s = 0; s < list.length; s += cap) {
        var chunk = list.slice(s, s + cap), cols = Math.min(pl.cols, chunk.length), rows = Math.ceil(chunk.length / pl.cols);
        var c = mk(px(pl.pw), px(pl.ph)), x = c.getContext("2d");
        x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
        var gw = cols * d[0] + (cols - 1) * S.gap, x0 = (pl.pw - gw) / 2, y0 = S.margin;
        chunk.forEach(function (it, k) {
          var cx = x0 + (k % pl.cols) * (d[0] + S.gap), cy = y0 + Math.floor(k / pl.cols) * (d[1] + S.gap);
          var ck = it.id; if (!cache[ck]) cache[ck] = renderCell(it, Math.round(px(d[0])), Math.round(px(d[1])));
          x.drawImage(cache[ck], px(cx), px(cy), px(d[0]), px(d[1]));
          if (S.guides === "box") { x.strokeStyle = "#555"; x.lineWidth = Math.max(1, px(0.15)); x.strokeRect(px(cx), px(cy), px(d[0]), px(d[1])); }
        });
        if (S.guides === "lines") {
          x.strokeStyle = "#666"; x.lineWidth = Math.max(1, px(0.15)); x.setLineDash([px(1.5), px(1.2)]);
          var ext = 3, gh = rows * d[1] + (rows - 1) * S.gap, xs = [], ys = [], k2;
          for (k2 = 0; k2 <= cols; k2++) {
            if (k2 === 0) xs.push(x0); else if (k2 === cols) xs.push(x0 + gw); else xs.push(x0 + k2 * d[0] + (k2 - 0.5) * S.gap);
          }
          for (k2 = 0; k2 <= rows; k2++) {
            if (k2 === 0) ys.push(y0); else if (k2 === rows) ys.push(y0 + gh); else ys.push(y0 + k2 * d[1] + (k2 - 0.5) * S.gap);
          }
          var ya = Math.max(1, y0 - ext), yb = Math.min(pl.ph - 1, y0 + gh + ext), xa = Math.max(1, x0 - ext), xb = Math.min(pl.pw - 1, x0 + gw + ext);
          xs.forEach(function (vx) { x.beginPath(); x.moveTo(px(vx), px(ya)); x.lineTo(px(vx), px(yb)); x.stroke(); });
          ys.forEach(function (vy) { x.beginPath(); x.moveTo(px(xa), px(vy)); x.lineTo(px(xb), px(vy)); x.stroke(); });
          x.setLineDash([]);
        }
        pages.push(c);
      }
      return { pages: pages, pl: pl, count: list.length, cap: cap };
    }
    var timer = 0;
    function sheetSoon() { clearTimeout(timer); timer = setTimeout(drawSheet, 160); }
    function drawSheet() {
      var has = items.length > 0;
      ["pdf", "jpg", "print", "use"].forEach(function (k) { if ($[k]) $[k].disabled = !has; });
      if (!has) { $.sheet.innerHTML = '<span class="pp-mut">Photo chunne ke baad yahan sheet ka preview dikhega.</span>'; $.info.textContent = ""; return; }
      var r = renderSheets(90);
      if (r.error) { $.sheet.textContent = r.error; $.info.textContent = ""; ["pdf", "jpg", "print", "use"].forEach(function (k) { if ($[k]) $[k].disabled = true; }); return; }
      $.sheet.replaceChildren.apply($.sheet, r.pages);
      var d = sizeDims();
      $.info.textContent = d[0] + " × " + d[1] + " mm · " + r.count + " photo · " + r.pages.length + " page · ek page par " + r.cap + " photo fit. Print karte waqt scale 100% / \"Actual size\" rakhein.";
    }

    async function makePdf() {
      await needPdfLib();
      var r = renderSheets(300);
      if (r.error) throw new Error(r.error);
      var doc = await window.PDFLib.PDFDocument.create();
      for (var k = 0; k < r.pages.length; k++) {
        var blob = await new Promise(function (res) { r.pages[k].toBlob(res, "image/jpeg", 0.93); });
        var jpg = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        var pg = doc.addPage([r.pl.pw * 72 / MM, r.pl.ph * 72 / MM]);
        pg.drawImage(jpg, { x: 0, y: 0, width: pg.getWidth(), height: pg.getHeight() });
      }
      return new Blob([await doc.save()], { type: "application/pdf" });
    }
    async function download(blob, name) {
      var fileName = opts.exportName ? opts.exportName(name) : name;
      var native = window.AshianaNative && window.AshianaNative.isAndroid && window.AshianaNative.isAndroid() ? window.AshianaNative : null;
      if (native) { await native.saveBlob(blob, fileName, blob.type || "application/octet-stream"); return; }
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = fileName;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    }
    function label() { return S.size === "custom" ? "custom" : S.size; }
    function busy(btn, fn) {
      return async function () {
        var t = btn.textContent; btn.disabled = true; btn.textContent = "Ban raha hai…"; say("");
        try { await fn(); } catch (e) { say(e.message || "Kuch gadbad ho gayi.", "err"); }
        btn.disabled = !items.length; btn.textContent = t;
      };
    }
    $.pdf.onclick = busy($.pdf, async function () { await download(await makePdf(), "photos-" + label() + ".pdf"); say("PDF ban gayi.", "ok"); });
    $.jpg.onclick = busy($.jpg, async function () {
      var r = renderSheets(300); if (r.error) throw new Error(r.error);
      for (var k = 0; k < r.pages.length; k++) {
        var b = await new Promise(function (res) { r.pages[k].toBlob(res, "image/jpeg", 0.93); });
        await download(b, "photos-" + label() + (r.pages.length > 1 ? "-" + (k + 1) : "") + ".jpg");
      }
    });
    if ($.use) $.use.onclick = busy($.use, async function () {
      var b = await makePdf();
      if (b.size > 14.5 * 1024 * 1024) throw new Error("PDF 15 MB se badi hai. Kam photos ya copies chunein.");
      if (opts.onUse) { opts.onUse(new File([b], "passport-photos-" + label() + ".pdf", { type: "application/pdf" })); clearAll(); }
    });
    if ($.print) $.print.onclick = busy($.print, async function () {
      var b = await makePdf();
      var native = window.AshianaNative && window.AshianaNative.isAndroid && window.AshianaNative.isAndroid() ? window.AshianaNative : null;
      if (native) { await native.saveBlob(b, opts.exportName ? opts.exportName("photos-" + label() + "-print.pdf") : "photos-" + label() + "-print.pdf", "application/pdf"); clearAll(); say("Print file save ho gayi. Naya kaam shuru karein.", "ok"); return; }
      var fr = document.createElement("iframe");
      fr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
      var printUrl = URL.createObjectURL(b); fr.src = printUrl; document.body.appendChild(fr);
      fr.onload = function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); fr.contentWindow.addEventListener("afterprint", function(){ clearAll(); say("Print complete. Naya kaam shuru karein.", "ok"); }, {once:true}); } catch (e) { window.open(fr.src, "_blank"); } setTimeout(function () { fr.remove(); URL.revokeObjectURL(printUrl); }, 60000); };
    });
    $.clear.onclick = function(){ clearAll(); say("Saaf ho gaya. Nayi photo chunein.", "ok"); };

    /* ---- settings wiring ---- */
    function num(el, a, b, def) { var v = Number(el.value); return isFinite(v) && el.value !== "" ? clamp(v, a, b) : def; }
    function sizeChanged() {
      S.size = $.size.value; $.customRow.classList.toggle("pp-hide", S.size !== "custom");
      S.cw = num($.cw, 10, 250, 35); S.ch = num($.chh, 10, 350, 45);
      relayoutCards(); sheetSoon();
    }
    $.size.onchange = sizeChanged; $.cw.oninput = $.chh.oninput = sizeChanged;
    $.paper.onchange = function () { S.paper = $.paper.value; sheetSoon(); };
    $.orient.onchange = function () { S.orient = $.orient.value; sheetSoon(); };
    $.copies.oninput = function () { S.copies = Math.round(num($.copies, 1, 200, 8)); sheetSoon(); };
    $.fill.onchange = function () { S.fill = $.fill.checked; $.copies.disabled = S.fill; sheetSoon(); };
    $.copies.disabled = true;
    $.gap.oninput = function () { S.gap = num($.gap, 0, 20, 2); sheetSoon(); };
    $.margin.oninput = function () { S.margin = num($.margin, 0, 30, 6); sheetSoon(); };
    $.guides.onchange = function () { S.guides = $.guides.value; sheetSoon(); };
    $.enh.onchange = function () { S.enhance = $.enh.checked; redrawAll(); };
    $.bg.onchange = function () { S.bg = $.bg.checked; $.bgBox.classList.toggle("pp-hide", !S.bg); redrawAll(); };
    $.tol.oninput = function () { S.tol = Number($.tol.value); $.tolv.textContent = S.tol; redrawAll(); };
    bgRadios.forEach(function (r) { r.onchange = function () { S.bgColor = r.value; $.bgc.value = r.value; redrawAll(); }; });
    $.bgc.oninput = function () { S.bgColor = $.bgc.value; bgRadios.forEach(function (r) { r.checked = false; }); redrawAll(); };
    $.file.onchange = function () { var l = Array.prototype.slice.call($.file.files); $.file.value = ""; addFiles(l); };
    drawSheet();
    return { addFiles: addFiles, clear: clearAll };
  }

  window.PassportMaker = { mount: mount };
})();
