/* Step 5 editor layout. Existing controls and handlers are reused; nothing is replaced. */
(function () {
  const s = document.querySelector('#rsPage section[data-p="5"]'), R = s && s.querySelector('#rs5R');
  if (!R) return;
  const top = document.createElement('div');
  top.className = 'ed5-top';
  top.innerHTML = '<button type="button" aria-label="ပိတ်မည်">✕</button><b>Render</b><button type="button" class="ed5-x">Export</button>';
  s.prepend(top);
  const done = document.createElement('button');
  done.type = 'button'; done.className = 'ed5-done'; done.textContent = '✓'; done.setAttribute('aria-label', 'ပြီးပြီ');
  R.prepend(done);
  const [close, , exp] = top.children;
  close.onclick = () => document.getElementById('rsBack').click();
  // export: render right away; the settings live in the menu. Then a full screen progress page
  const sheet = document.createElement('div'), busy = document.createElement('div');
  sheet.className = 'ed5-menuset'; busy.className = 'ed5-busy'; busy.hidden = true;
  sheet.innerHTML = '<small></small><div class="ed5-diag"></div>';
  busy.innerHTML = '<button type="button" aria-label="ရပ်မည်">‹</button><h3>Exporting…</h3><p>ပြီးတဲ့အထိ ဒီစာမျက်နှာကို မပိတ်ပါနဲ့၊ ဖုန်း screen ကို lock မချပါနဲ့</p><div class="ed5-liq"><div class="ed5-water"><svg class="ed5-w2" viewBox="0 0 400 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 12 Q25 2 50 12 T100 12 T150 12 T200 12 T250 12 T300 12 T350 12 T400 12 V24 H0 Z"/></svg><svg class="ed5-w1" viewBox="0 0 400 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 12 Q25 2 50 12 T100 12 T150 12 T200 12 T250 12 T300 12 T350 12 T400 12 V24 H0 Z"/></svg></div><strong class="ed5-pct">0%</strong><span class="ed5-left"></span></div><p class="ed5-vt"></p><div class="ed5-stats"><div><strong class="ed5-el">0:00</strong><span>Elapsed</span></div><div><strong class="ed5-mb">—</strong><span class="ed5-of">Size</span></div><div><strong class="ed5-spd">—</strong><span>Speed</span></div></div><div class="ed5-shot"><canvas></canvas><i></i><b></b></div><h4></h4><p class="ed5-step"></p><p class="ed5-det"></p><p class="ed5-time"></p><div class="ed5-ctl"><button type="button" class="ed5-stop"></button><button type="button" class="ed5-pause"></button></div><div class="ed5-log"></div>';
  document.body.append(busy);
  const modeRow = document.getElementById('nmModes'), menu = document.getElementById('appMenu');
  if (modeRow) modeRow.parentElement.after(sheet); else menu?.append(sheet);
  const byId = id => document.getElementById(id);
  const NAME = { start: 'Start render', fast: 'Fast render (beta)', turbo: 'Turbo render' };
  let mode = 'start';
  const clamp100 = n => Math.min(100, Math.max(0, n));
  const info = () => ['ratio', 'size', 'quality'].map(t => s.querySelector('.rs-panel[data-t="' + t + '"] .on')?.textContent.trim()).filter(Boolean).join(' · ');
  // Size and Quality live inside the Export sheet: small ON/OFF buttons that press the app's own (hidden) tiles
  const opts = [['size', 'Size'], ['quality', 'Quality']].map(([t, title]) => {
    const head = document.createElement('h6'), row = document.createElement('div'); head.textContent = title; row.className = 'ed5-opts';
    sheet.querySelector('small').before(head, row);
    const list = [...(s.querySelector('.rs-panel[data-t="' + t + '"] h4')?.nextElementSibling?.children || [])].map(tile => {
      const b = document.createElement('button'); b.type = 'button'; b.append(tile.textContent.trim().split(' ')[0], document.createElement('i')); row.append(b);
      b.onclick = () => { tile.click(); paintOpts(); };
      return [b, tile];
    });
    const tab = s.querySelector('.rs-ibar [data-t="' + t + '"]'); if (tab && list.length) tab.style.display = 'none'; // gone from the bottom row
    return list;
  });
  // custom video bitrate: a small box that fills in the app's own field
  const rateBox = document.createElement('input'), rate = document.getElementById('rsQualCustom');
  rateBox.type = 'number'; rateBox.min = 0.3; rateBox.max = 30; rateBox.step = 0.1; rateBox.inputMode = 'decimal'; rateBox.className = 'ed5-rate';
  rateBox.placeholder = 'Bitrate Mbps (0.3 – 30) · အလွတ် = Balanced'; rateBox.setAttribute('aria-label', 'Video bitrate Mbps');
  if (rate) {
    sheet.querySelector('small').before(rateBox);
    ['input', 'change'].forEach(n => rateBox.addEventListener(n, () => { rate.value = rateBox.value; rate.dispatchEvent(new Event(n, { bubbles: true })); setTimeout(paintOpts, 0); }));
  }
  // Fast render speed / FPS (type a number) and audio rate, moved here from the bottom panel
  const nums = [['rsBoostCustom', 'fastBoost', 'Fast render Speed (× 1 – 16)', '3'], ['rsFpsCustom', 'fastFps', 'Fast render FPS (5 – 120)', '30']].map(([id, k, title, def]) => {
    const app = document.getElementById(id), tiles = s.querySelector('.rs-tiles[data-k="' + k + '"]');
    if (!app || !tiles) return null;
    const head = document.createElement('h6'), box = document.createElement('input');
    head.textContent = title; box.type = 'number'; box.min = app.min; box.max = app.max; box.step = app.step; box.inputMode = app.inputMode; box.className = 'ed5-rate'; box.placeholder = def; box.setAttribute('aria-label', title);
    sheet.querySelector('small').before(head, box);
    const send = (v, n) => { app.value = v; app.dispatchEvent(new Event(n, { bubbles: true })); };
    box.addEventListener('input', () => send(box.value, 'input'));
    box.addEventListener('change', () => { if (box.value.trim() === '') send(def, 'input'); send(app.value, 'change'); box.blur(); paintOpts(); });
    const current = () => { const v = tiles.querySelector('.on')?.dataset.v || app.value; return v === 'auto' ? '' : v; };
    return [box, current, v => v === '' ? 'Auto' : v];
  }).filter(Boolean);
  const audio = [...(s.querySelector('.rs-tiles[data-k="fastSr"]')?.children || [])].map(tile => {
    if (!tile.previousElementSibling) { const head = document.createElement('h6'); head.textContent = 'Fast render Audio'; const row = document.createElement('div'); row.className = 'ed5-opts'; sheet.querySelector('small').before(head, row); }
    const b = document.createElement('button'); b.type = 'button'; b.append(tile.textContent.trim(), document.createElement('i'));
    sheet.querySelector('small').previousElementSibling.append(b);
    b.onclick = () => { tile.click(); paintOpts(); };
    return [b, tile];
  });
  // these settings are now in the Export sheet only (from the "FAST RENDER SPEED" heading to the end of that panel)
  for (let el = [...s.querySelectorAll('.rs-panel h4')].find(h => h.textContent.trim() === 'FAST RENDER SPEED'); el; el = el.nextElementSibling) el.style.setProperty('display', 'none', 'important');
  // the settings stay folded away; this ON/OFF button opens them for editing
  const panel = sheet, advRow = document.createElement('div'), adv = document.createElement('button');
  advRow.className = 'ed5-advrow'; adv.type = 'button'; adv.append('⚙ Setting ပြင်မယ်', document.createElement('i')); advRow.append(adv);
  sheet.prepend(advRow);
  const setAdv = on => { panel.classList.toggle('adv', on); adv.classList.toggle('on', on); adv.setAttribute('aria-pressed', String(on)); adv.lastChild.textContent = on ? 'ON' : 'OFF'; };
  adv.onclick = () => { setAdv(!panel.classList.contains('adv')); paintOpts(); window.dispatchEvent(new Event('resize')); }; // resize: the menu moves so it stays on screen
  setAdv(false);
  function paintOpts() {
    nums.forEach(([box, current]) => { if (document.activeElement !== box) box.value = current(); });
    const custom = !!rate && !opts[1].some(([, tile]) => tile.classList.contains('on')); // a preset replaces the typed bitrate
    if (rate && document.activeElement !== rateBox) rateBox.value = custom ? rate.value : '';
    [...opts.flat(), ...audio].forEach(([b, tile]) => { const on = tile.classList.contains('on'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.lastChild.textContent = on ? 'ON' : 'OFF'; });
    sheet.querySelector('small').textContent = [info(), custom && rate.value && rate.value + ' Mbps', ...nums.map(([, current], i) => i ? (current() || 'Auto') + ' fps' : '×' + current()), audio.find(([, t]) => t.classList.contains('on'))?.[1].textContent.trim()].filter(Boolean).join(' · ');
  }
  // the values in the menu are refreshed every time the menu opens; taps inside the Setting box must not close the menu
  if (menu) new MutationObserver(() => { if (menu.classList.contains('nm-open')) paintOpts(); }).observe(menu, { attributes: true, attributeFilter: ['class'] });
  sheet.addEventListener('click', e => e.stopPropagation());
  // if a tap on Export is slow, note where the time went (shown in the menu, under Setting)
  const slow = [], diag = sheet.querySelector('.ed5-diag');
  try { new PerformanceObserver(l => { slow.push(...l.getEntries()); slow.splice(0, slow.length - 30); }).observe({ type: 'long-animation-frame' }); } catch (e) { /* older phone */ }
  try { diag.textContent = localStorage.getItem('rs_export_diag') || ''; } catch (e) { /* storage blocked */ }
  function report(tapped, began, shown) {
    setTimeout(() => {
      const sec = ms => (ms / 1000).toFixed(1) + ' s';
      let text = '';
      if (shown - tapped > 700) {
        const hit = slow.filter(f => f.startTime < shown && f.startTime + f.duration > tapped);
        const who = hit.flatMap(f => f.scripts || []).sort((a, b) => b.duration - a.duration).slice(0, 3)
          .map(x => ((x.sourceURL || '').split('/').pop().split('?')[0] + ' ' + (x.sourceFunctionName || x.invoker || '') + ' ' + sec(x.duration)).trim());
        const layout = hit.reduce((n, f) => n + (f.styleAndLayoutStart ? f.startTime + f.duration - f.styleAndLayoutStart : 0), 0);
        text = ['⏱ Export ' + sec(shown - tapped), 'စောင့် ' + sec(began - tapped), 'layout ' + sec(layout), ...who].join(' · ');
      }
      diag.textContent = text;
      try { localStorage.setItem('rs_export_diag', text); } catch (e) { /* storage blocked */ }
    }, 600);
  }
  // Export = render at once, with the mode chosen in the menu (Render mode) and the settings saved there
  exp.onclick = e => {
    if (exp.disabled) return;
    const began = performance.now(), tapped = e && e.timeStamp ? e.timeStamp : began;
    exp.disabled = true; exp.textContent = 'စတင်နေသည်…';
    requestAnimationFrame(() => setTimeout(() => { // the button changes on screen first, then the render starts
      exp.disabled = false; exp.textContent = 'Export';
      startExport();
      requestAnimationFrame(() => setTimeout(() => report(tapped, began, performance.now()), 0));
    }, 0));
  };
  // the app's own floating menu stays on top; choosing a page leaves the editor first
  document.addEventListener('click', e => {
    if (!e.target.closest?.('.nm-menu button, .nm-menu a') || e.target.closest('.ed5-menuset') || /^(LIGHT|DARK)$/.test(e.target.closest('button, a').textContent.trim())) return;
    busy.hidden = true;
    if (s.classList.contains('ed5')) document.getElementById('rsBack').click();
  }, true);
  busy.querySelector('button').onclick = () => byId('rsStopR').click();
  const stopB = busy.querySelector('.ed5-stop'), pauseB = busy.querySelector('.ed5-pause');
  let asked = false;
  stopB.onclick = () => { asked = true; byId('rsStopR').click(); };
  pauseB.onclick = () => byId('rsFastResume').click();
  const startExport = () => {
    mode = document.querySelector('input[name="nmMode"]:checked')?.value || 'start';
    const out = () => document.querySelector('#rsOut video')?.src, old = out(), render = byId(mode === 'start' ? 'rsRender' : 'rsFast'), main = byId('rsRender');
    const running = () => render.disabled || main.disabled, t0 = Date.now();
    let idle = 0, since = 0;
    asked = false;
    busy.querySelector('h4').textContent = [NAME[mode], info()].filter(Boolean).join(' · ');
    const cv = busy.querySelector('canvas'), pre = byId('rsPrev');
    cv.width = pre.width; cv.height = pre.height; cv.getContext('2d').drawImage(pre, 0, 0);
    window.RS5?.stop();
    window.RS_OUT = null;
    render.click();
    if (!running()) return;
    // go to the front page (video preview + step list): the Render card shows the progress, Stop and Pause
    byId('rsBack').click();
    window.scrollTo(0, 0);
    // the two buttons mirror the app's own Stop and Pause buttons
    const controls = () => {
      const p = byId('rsFastResume'), can = !p.hidden, held = can && /Resume/.test(p.textContent);
      if (held && !since) since = Date.now();
      if (!held && since) { idle += Date.now() - since; since = 0; }
      pauseB.disabled = !can; pauseB.innerHTML = held ? '<i class="fa-solid fa-play"></i> Resume' : '<i class="fa-solid fa-pause"></i> Pause';
      stopB.disabled = byId('rsStopR').disabled;
      stopB.innerHTML = asked && !can ? '<i class="fa-solid fa-xmark"></i> ပယ်ဖျက်' : '<i class="fa-solid fa-stop"></i> Stop';
    };
    controls();
    // export screen numbers: percent, time left, output size and writing speed (all taken from the real render)
    const q = c => busy.querySelector(c);
    const size = n => n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n >= 10485760 ? Math.round(n / 1048576) + ' MB' : (n / 1048576).toFixed(1) + ' MB';
    let phase = '', from = 0, fromPct = 0, lastPct = 0, seen = [];
    const liquid = (pct, sec) => {
      const label = byId('rsPgL').textContent + '|' + mode;
      if (label !== phase || pct < lastPct) { phase = label; from = sec; fromPct = pct; } // a new stage starts its own "time left"
      lastPct = pct;
      q('.ed5-liq').style.setProperty('--p', pct + '%');
      q('.ed5-liq').classList.toggle('empty', pct <= 0);
      q('.ed5-pct').textContent = Math.round(pct) + '%';
      const done = pct - fromPct, left = done >= 1 && sec - from >= 2 ? Math.ceil((sec - from) * (100 - pct) / done) : null;
      q('.ed5-left').textContent = since ? 'Paused' : left == null ? 'တွက်နေသည်…' : left < 60 ? left + ' s left' : Math.floor(left / 60) + ' m ' + (left % 60) + ' s left';
      q('.ed5-el').textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      const out = window.RS_OUT, now = Date.now();
      q('.ed5-mb').textContent = out && out.done ? size(out.done) : '—';
      q('.ed5-of').textContent = out && out.total ? 'of ~' + size(Math.max(out.total, out.done)) : 'Size';
      if (since || !out) seen = []; else seen.push([now, out.done]);
      while (seen.length > 1 && now - seen[0][0] > 4000) seen.shift();
      const a = seen[0], rate = a && now - a[0] >= 900 ? (out.done - a[1]) / ((now - a[0]) / 1000) : null;
      q('.ed5-spd').textContent = rate == null || rate < 0 ? '—' : rate >= 1048576 ? (rate / 1048576).toFixed(1) + ' MB/s' : Math.round(rate / 1024) + ' KB/s';
    };
    liquid(0, 0);
    busy.querySelector('.ed5-vt').textContent = '';
    const timer = setInterval(() => {
      controls();
      const lg = busy.querySelector('.ed5-log'), text = byId('rsLog').textContent;
      if (lg.textContent !== text) { lg.textContent = text; lg.scrollTop = lg.scrollHeight; }
      const sec = Math.floor(((since || Date.now()) - t0 - idle) / 1000);
      busy.querySelector('.ed5-step').textContent = byId('rsPgL').textContent;
      busy.querySelector('.ed5-det').textContent = byId('rsPgD').textContent;
      busy.querySelector('.ed5-time').textContent = 'ကြာချိန် ' + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      const pct = running() ? parseFloat(byId('rsPgN').textContent) || 0 : 100;
      busy.querySelector('.ed5-shot b').textContent = Math.round(pct) + '%';
      busy.querySelector('.ed5-shot i').style.width = pct + '%';
      liquid(clamp100(pct), Math.max(sec, 0));
      // video time done / total, e.g. 0:50 / 5:00 (from the render's own progress text)
      const vt = byId('rsPgD').textContent.match(/(\d+(?::\d{2})+) \/ (\d+(?::\d{2})+)/);
      if (vt) busy.querySelector('.ed5-vt').textContent = vt[1] + ' / ' + vt[2];
      if (running()) return;
      clearInterval(timer); busy.hidden = true;
      s.classList.add('ed5-shut');
      const src = out();
      if (src && src !== old) showOutput();
      else showEditor();
    }, 300);
  };
  done.onclick = () => { s.classList.remove('ed5-exp'); s.classList.add('ed5-shut'); };
  R.addEventListener('click', e => { if (e.target.closest('.rs-ibar')) s.classList.remove('ed5-exp', 'ed5-shut'); });
  const sync = () => {
    const on = !s.closest('[hidden]');
    if (s.classList.contains('ed5') !== on) { s.classList.toggle('ed5', on); s.classList.toggle('ed5-shut', on); s.classList.remove('ed5-exp'); }
    document.body.classList.toggle('ed5-on', on);
    if (!on) window.RS5?.stop();
  };
  const mo = new MutationObserver(sync);
  for (let n = s; n && n !== document.body; n = n.parentElement) mo.observe(n, { attributes: true, attributeFilter: ['hidden'] });
  sync();

  // one screen: the SRT timeline sits right under the preview (no Render / SRT Edit tabs)
  const $ = q => s.querySelector(q);
  const open = t => $('.rs-ibar [data-t="' + t + '"]').click();
  const [tools, more] = s.querySelectorAll('#rs5E > .x-tools');
  const add = (icon, label, tab) => {
    const b = document.createElement('div'); b.tabIndex = 0;
    b.innerHTML = '<i class="fa-solid ' + icon + '"></i>' + label;
    b.onclick = () => open(tab); return b;
  };
  const items = [...more.children], undo = items.shift();
  tools.append(undo, add('fa-font', 'Add text', 'overlay'), add('fa-music', 'Add audio', 'music'), add('fa-image', 'Cover', 'thumb'), ...items);
  more.remove(); tools.classList.add('ed5-tools');
  // tap the VIDEO track: show only the picture tools, with a back button
  const bar = $('.rs-ibar'), back = document.createElement('button');
  back.type = 'button'; back.className = 'ed5-back'; back.textContent = '‹';
  back.onclick = e => { e.stopPropagation(); s.classList.remove('ed5-sel'); };
  bar.prepend(back);
  $('#xVid').addEventListener('click', () => { s.classList.toggle('ed5-sel'); bar.scrollLeft = 0; });
  // every settings panel opens from its top, not where the last one was scrolled to
  bar.addEventListener('click', () => requestAnimationFrame(() => { $('#rs5R').scrollTop = 0; }));
  // tapping a subtitle in the list brings its text box into view
  $('#xList').addEventListener('click', () => requestAnimationFrame(() => $('#xSel').scrollIntoView({ block: 'nearest', behavior: 'smooth' })));
  // the timeline has no width while a settings panel is open: redraw when it comes back
  let tlW = 0;
  if (window.ResizeObserver) new ResizeObserver(e => { const w = Math.round(e[0].contentRect.width); if (w && w !== tlW) window.RS5?.redraw(); tlW = w; }).observe($('#xTl'));
  let file = null, shots = [];
  async function thumbs(f) {
    const v = document.createElement('video'), url = URL.createObjectURL(f), list = [];
    const wait = n => new Promise((ok, no) => { v.addEventListener(n, ok, { once: true }); v.onerror = no; });
    if (window.RS5) window.RS5.thumb = null;
    try {
      v.muted = true; v.preload = 'auto'; v.src = url; await wait('loadeddata');
      for (let i = 0; i < 12 && f === file && isFinite(v.duration); i++) {
        const t = v.duration * (i + 0.5) / 12, p = wait('seeked'); v.currentTime = t; await p;
        const c = document.createElement('canvas'); c.width = 96; c.height = 72;
        c.getContext('2d').drawImage(v, 0, 0, 96, 72);
        const pic = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.6)); if (pic) list.push({ t, src: URL.createObjectURL(pic) });
      }
      if (f === file && list.length && window.RS5) {
        window.RS5.thumb = t => list.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a).src;
        window.RS5.redraw();
        shots.forEach(x => URL.revokeObjectURL(x.src)); shots = list;
      }
    } catch (e) { console.warn('thumbnail', e); }
    if (shots !== list) list.forEach(x => URL.revokeObjectURL(x.src));
    URL.revokeObjectURL(url);
  }
  setInterval(function tick() {   // looking for a newly picked video twice a second is enough
    if (!s.classList.contains('ed5')) return;
    const f = document.getElementById('rsFile').files[0];
    if (f && f !== file) { file = f; thumbs(f); }
  }, 500);

  // output video + download buttons take the preview's place
  const dock = $('.rs-dock'), prev = $('.rs-prev'), outBox = $('#rsOut');
  const again = document.createElement('button');
  again.type = 'button'; again.className = 'ed5-again'; again.textContent = '‹ ပြန်ပြင်မည်';
  dock.prepend(again, outBox);
  const outTab = document.createElement('div');
  outTab.tabIndex = 0; outTab.className = 'ed5-outtab'; outTab.hidden = true;
  outTab.innerHTML = '<i class="fa-solid fa-circle-play"></i>Output';
  tools.prepend(outTab);
  function showOutput() {
    window.RS5?.stop();
    s.classList.add('ed5-out', 'ed5-shut'); s.classList.remove('ed5-sel');
  }
  function showEditor() {
    outBox.querySelector('video')?.pause();
    s.classList.remove('ed5-out');
    prev.style.display = ''; // a render hides the preview until the next tap
    window.RS5?.redraw();
  }
  outTab.onclick = showOutput; again.onclick = showEditor;
  // the Output button shows only when there is a video; a new render or a removed video returns to the editor
  new MutationObserver(() => {
    const has = !!outBox.querySelector('video');
    outTab.hidden = !has;
    if (!has && s.classList.contains('ed5-out')) showEditor();
  }).observe(outBox, { childList: true, subtree: true });
  outTab.hidden = !outBox.querySelector('video');

  // the progress bar of another step (Step 1-4 still working) must not cover this screen; it shows again after leaving
  const pgName = document.getElementById('rsPgL');
  const pgMine = () => document.getElementById('rsPg').classList.toggle('ed5-other', /^Step [1-4]/.test(pgName.textContent));
  new MutationObserver(pgMine).observe(pgName, { childList: true, characterData: true, subtree: true });
  pgMine();

  // the message box comes into this screen while Step 5 is open, and goes back afterwards
  const logBox = document.getElementById('rsLog'), home = document.createComment('rsLog');
  logBox.before(home);
  const place = () => {
    if (s.classList.contains('ed5')) { if (logBox.previousSibling !== tools) { tools.after(logBox); logBox.scrollTop = logBox.scrollHeight; } }
    else if (home.nextSibling !== logBox) home.after(logBox);
  };
  new MutationObserver(place).observe(s, { attributes: true, attributeFilter: ['class'] });
  place();
})();
