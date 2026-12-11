/* Blue-and-gold school visiting card. Uses the live canonical school profile. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let frontCanvas, backCanvas, frontBlob, backBlob, busy = false;

  function profile() {
    return window.getAshianaSchoolProfile?.() || window.ASHIANA_SCHOOL_PROFILE || {};
  }
  function value(p, key, fallback) {
    return String(p[key] || fallback || '').trim();
  }
  function cardData() {
    const p = profile();
    return {
      name: value(p, 'school_name', 'Ashiana Public School'),
      address: value(p, 'school_address', 'Sector 46-A, Chandigarh'),
      phone: value(p, 'phone_number'),
      email: value(p, 'email_address'),
      website: value(p, 'website_url').replace(/^https?:\/\//i, '').replace(/\/$/, ''),
      tagline: value(p, 'tagline', 'Act, Achieve, Aspire'),
      affiliation: value(p, 'affiliation_details'),
      logo: value(p, 'logo_url')
    };
  }
  function loadImage(url) {
    return new Promise(resolve => {
      if (!url) return resolve(null);
      const img = new Image();
      let settled = false;
      const finish = value => { if (settled) return; settled = true; clearTimeout(timeout); resolve(value); };
      const timeout = setTimeout(() => finish(null), 2500);
      img.crossOrigin = 'anonymous';
      img.onload = () => finish(img);
      img.onerror = () => finish(null);
      img.src = url;
    });
  }
  function roundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function fitText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    let line = '', lines = [];
    for (const word of words) {
      const test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
      else line = test;
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) lines = lines.slice(0, maxLines - 1).concat(lines.slice(maxLines - 1).join(' '));
    lines.forEach((part, i) => ctx.fillText(part, x, y + i * lineHeight, maxWidth));
  }
  function drawLogo(ctx, img, x, y, size) {
    ctx.save();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#d5aa4d'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x + size/2, y + size/2, size/2, 0, Math.PI*2); ctx.fill(); ctx.stroke();
    if (img) {
      const scale = Math.min((size - 20) / img.width, (size - 20) / img.height);
      const w = img.width * scale, h = img.height * scale;
      ctx.drawImage(img, x + (size-w)/2, y + (size-h)/2, w, h);
    } else {
      ctx.fillStyle = '#0b2e55'; ctx.textAlign = 'center'; ctx.font = 'bold 62px Georgia';
      ctx.fillText('A', x + size/2, y + size/2 + 21);
    }
    ctx.restore();
  }
  function iconText(ctx, icon, text, y, color, maxWidth) {
    ctx.textAlign = 'left'; ctx.fillStyle = '#c79a3b'; ctx.font = 'bold 31px Arial';
    ctx.fillText(icon, 82, y);
    ctx.fillStyle = color; ctx.font = '500 29px Arial';
    fitText(ctx, text, 132, y, maxWidth || 820, 36, 2);
  }
  async function render() {
    const p = cardData();
    frontCanvas = $('school-visiting-front');
    backCanvas = $('school-visiting-back');
    if (!frontCanvas || !backCanvas) return;
    const W = 1050, H = 600;
    [frontCanvas, backCanvas].forEach(c => { c.width = W; c.height = H; });
    const [ctx, back] = [frontCanvas.getContext('2d'), backCanvas.getContext('2d')];
    const img = await loadImage(p.logo);
    // Front: clean white face with deep-blue and gold corner sweeps.
    ctx.fillStyle = '#fff'; ctx.fillRect(0,0,W,H);
    ctx.fillStyle = '#082b50'; ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(240,0); ctx.lineTo(0,180); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d6ad55'; ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(178,0); ctx.lineTo(0,132); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#082b50'; ctx.beginPath(); ctx.moveTo(W,H); ctx.lineTo(W-230,H); ctx.lineTo(W,H-170); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d6ad55'; ctx.beginPath(); ctx.moveTo(W,H); ctx.lineTo(W-165,H); ctx.lineTo(W,H-122); ctx.closePath(); ctx.fill();
    drawLogo(ctx, img, 65, 70, 170);
    ctx.textAlign = 'left'; ctx.fillStyle = '#0a2d52'; ctx.font = 'bold 47px Georgia';
    fitText(ctx, p.name.toUpperCase(), 270, 120, 700, 57, 2);
    ctx.fillStyle = '#a77c2d'; ctx.font = 'italic 28px Georgia';
    ctx.fillText(p.tagline, 275, 220, 700);
    ctx.strokeStyle = '#d6ad55'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(275,242); ctx.lineTo(920,242); ctx.stroke();
    ctx.fillStyle = '#102f50';
    iconText(ctx, '⌖', p.address, 310, '#102f50', 820);
    if (p.phone) iconText(ctx, '☎', p.phone, 390, '#102f50', 820);
    if (p.email) iconText(ctx, '✉', p.email, 470, '#102f50', 820);
    if (p.website) iconText(ctx, '◎', p.website, 535, '#102f50', 820);
    if (p.affiliation) {
      roundedRect(ctx, 70, 555, 900, 34, 15); ctx.fillStyle = '#092d53'; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 20px Arial';
      ctx.fillText(p.affiliation, 520, 579, 850);
    }
    // Back: solid blue brand face with gold frame and centered contact information.
    const grad = back.createLinearGradient(0,0,W,H); grad.addColorStop(0,'#061f3d'); grad.addColorStop(.55,'#0a3765'); grad.addColorStop(1,'#041a33');
    back.fillStyle = grad; back.fillRect(0,0,W,H);
    back.strokeStyle = '#d6ad55'; back.lineWidth = 5; roundedRect(back,22,22,W-44,H-44,34); back.stroke();
    drawLogo(back, img, 435, 54, 180);
    back.textAlign = 'center'; back.fillStyle = '#fff'; back.font = 'bold 43px Georgia';
    fitText(back, p.name.toUpperCase(), 525, 290, 900, 52, 2);
    back.fillStyle = '#f0d18b'; back.font = 'italic 28px Georgia'; back.fillText(p.tagline, 525, 365, 900);
    back.strokeStyle = '#d6ad55'; back.lineWidth = 3; back.beginPath(); back.moveTo(170,395); back.lineTo(880,395); back.stroke();
    let y = 455;
    if (p.phone) { back.textAlign='center'; back.fillStyle='#f0d18b'; back.font='bold 26px Arial'; back.fillText('☎', 170, y); back.fillStyle='#fff'; back.font='27px Arial'; back.textAlign='left'; back.fillText(p.phone, 220, y); y+=48; }
    if (p.email) { back.textAlign='center'; back.fillStyle='#f0d18b'; back.font='bold 26px Arial'; back.fillText('✉', 170, y); back.fillStyle='#fff'; back.font='25px Arial'; back.textAlign='left'; back.fillText(p.email, 220, y, 740); y+=48; }
    if (p.website) { back.textAlign='center'; back.fillStyle='#f0d18b'; back.font='bold 26px Arial'; back.fillText('◎', 170, y); back.fillStyle='#fff'; back.font='26px Arial'; back.textAlign='left'; back.fillText(p.website, 220, y, 740); }
    frontBlob = await new Promise(resolve => frontCanvas.toBlob(resolve, 'image/png'));
    backBlob = await new Promise(resolve => backCanvas.toBlob(resolve, 'image/png'));
    $('school-visiting-name-preview').textContent = p.name;
    $('school-visiting-status').textContent = 'Updated from the latest saved school profile.';
  }
  function ensureModal() {
    if ($('school-visiting-card-modal')) return;
    const wrap = document.createElement('div');
    wrap.id = 'school-visiting-card-modal';
    wrap.className = 'hidden fixed inset-0 z-[10060] overflow-y-auto bg-slate-950/70 p-2 sm:p-5';
    wrap.innerHTML = `
      <section class="mx-auto my-3 w-full max-w-5xl overflow-hidden rounded-2xl bg-slate-50 shadow-2xl">
        <header class="flex items-center justify-between gap-3 bg-[#082b50] px-4 py-4 text-white sm:px-6">
          <div><p class="text-[10px] font-bold uppercase tracking-[.18em] text-amber-200">Blue & gold edition</p><h2 class="text-lg font-extrabold">School Visiting Card</h2><p id="school-visiting-name-preview" class="mt-1 text-xs text-blue-100">Ashiana Public School</p></div>
          <button type="button" id="school-visiting-close" class="rounded-xl bg-white/10 px-3 py-2 text-sm font-bold">Close</button>
        </header>
        <div class="space-y-4 p-3 sm:p-6">
          <p id="school-visiting-status" class="text-xs text-slate-600" aria-live="polite">Loading latest school details…</p>
          <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div class="min-w-0"><p class="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Front side</p><canvas id="school-visiting-front" class="w-full rounded-xl shadow-lg"></canvas></div>
            <div class="min-w-0"><p class="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Back side</p><canvas id="school-visiting-back" class="w-full rounded-xl shadow-lg"></canvas></div>
          </div>
          <div class="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" id="school-visiting-download" class="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-700">Download PNGs</button>
            <button type="button" id="school-visiting-print" class="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-700">Print card</button>
            <button type="button" id="school-visiting-share" class="rounded-xl bg-[#0b3a68] px-5 py-3 text-sm font-extrabold text-white">Share visiting card</button>
          </div>
          <p class="text-[11px] leading-relaxed text-slate-500">The card uses the current school profile. For best print results, print both sides at 100% scale on a 3.5 × 2 inch card layout.</p>
        </div>
      </section>`;
    document.body.appendChild(wrap);
    $('school-visiting-close').onclick = close;
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    $('school-visiting-download').onclick = download;
    $('school-visiting-print').onclick = print;
    $('school-visiting-share').onclick = share;
  }
  function close() { $('school-visiting-card-modal')?.classList.add('hidden'); }
  function download() {
    [[frontCanvas,'ashiana-visiting-card-front.png'],[backCanvas,'ashiana-visiting-card-back.png']].forEach(([canvas,name]) => {
      const a=document.createElement('a'); a.href=canvas.toDataURL('image/png'); a.download=name; a.click();
    });
  }
  async function print() {
    const urls=[frontCanvas.toDataURL('image/png'),backCanvas.toDataURL('image/png')];
    const w=window.open('','_blank');
    if(!w){ window.print(); return; }
    w.document.write('<!doctype html><html><head><title>Ashiana Public School Visiting Card</title><style>@page{size:A4;margin:15mm}body{font-family:Arial;text-align:center}.card{width:3.5in;height:2in;object-fit:contain;display:block;margin:12mm auto;page-break-inside:avoid}h3{font-size:10pt;color:#555;margin:4mm}</style></head><body><h3>Front side</h3><img class="card" src="'+urls[0]+'"><h3>Back side</h3><img class="card" src="'+urls[1]+'"><script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>');
    w.document.close();
  }
  async function share() {
    if (busy) return; busy=true;
    const btn=$('school-visiting-share'); btn.disabled=true; btn.textContent='Preparing…';
    try {
      const files=[];
      if(frontBlob)files.push(new File([frontBlob],'Ashiana-Visiting-Card-Front.png',{type:'image/png'}));
      if(backBlob)files.push(new File([backBlob],'Ashiana-Visiting-Card-Back.png',{type:'image/png'}));
      const p=cardData();
      const text=[p.name,p.address,p.phone,p.email,p.website,p.affiliation].filter(Boolean).join('\n');
      if(navigator.share && files.length && navigator.canShare?.({files})) {
        await navigator.share({title:p.name+' Visiting Card',text,files});
      } else if(navigator.share) {
        await navigator.share({title:p.name+' Visiting Card',text});
      } else {
        const url='https://wa.me/?text='+encodeURIComponent(text);
        window.open(url,'_blank','noopener');
      }
    } catch(e) {
      if(e?.name!=='AbortError') {
        const p=cardData(), text=[p.name,p.address,p.phone,p.email,p.website,p.affiliation].filter(Boolean).join('\n');
        window.open('https://wa.me/?text='+encodeURIComponent(text),'_blank','noopener');
      }
    } finally { busy=false; btn.disabled=false; btn.textContent='Share visiting card'; }
  }
  window.openSchoolVisitingCard = function () {
    if (String(typeof currentAuthUser !== 'undefined' ? currentAuthUser?.type : '').toUpperCase() !== 'ADMIN') {
      if (window.showToast) window.showToast('Administrator access is required.','error');
      return;
    }
    ensureModal();
    $('school-visiting-card-modal').classList.remove('hidden');
    $('school-visiting-status').textContent='Preparing the card from saved school information…';
    // Render cached data first so a slow network request never blocks the UI.
    render().catch(error => {
      $('school-visiting-status').textContent='Could not render the visiting card: '+(error?.message||'Please try again.');
    });
    if (window.refreshAshianaSchoolProfile) {
      Promise.resolve().then(() => window.refreshAshianaSchoolProfile()).then(() => render()).catch(error => {
        $('school-visiting-status').textContent='Showing saved school information. Latest refresh unavailable: '+(error?.message||'');
      });
    }
  };
})();
