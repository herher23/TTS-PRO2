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
  // export: choose sheet, then a full screen progress page
  const sheet = document.createElement('div'), busy = document.createElement('div');
  sheet.className = 'ed5-sheet'; busy.className = 'ed5-busy'; sheet.hidden = busy.hidden = true;
  sheet.innerHTML = '<div><p><b>Export</b><button type="button" aria-label="ပိတ်မည်">✕</button></p><div class="ed5-modes"><button type="button" data-m="start">Start</button><button type="button" data-m="fast">Fast (beta)</button><button type="button" data-m="turbo">Turbo</button></div><small></small><button type="button" class="ed5-save"><i class="fa-solid fa-download"></i> Save to device</button></div>';
  busy.innerHTML = '<button type="button" aria-label="ရပ်မည်">‹</button><h3>Exporting…</h3><p>ပြီးတဲ့အထိ ဒီစာမျက်နှာကို မပိတ်ပါနဲ့၊ ဖုန်း screen ကို lock မချပါနဲ့</p><div class="ed5-shot"><canvas></canvas><i></i><b></b></div><h4></h4><p class="ed5-step"></p><p class="ed5-det"></p><p class="ed5-time"></p>';
  document.body.append(sheet, busy);
  const shut = sheet.querySelector('p button'), save = sheet.querySelector('.ed5-save'), byId = id => document.getElementById(id);
  const modes = [...sheet.querySelectorAll('[data-m]')], NAME = { start: 'Start render', fast: 'Fast render (beta)', turbo: 'Turbo render' };
  let mode = 'start';
  const pick = m => { mode = m; modes.forEach(b => b.classList.toggle('on', b.dataset.m === m)); };
  modes.forEach(b => b.onclick = () => {
    pick(b.dataset.m);
    const r = document.querySelector('input[name="nmMode"][value="' + mode + '"]');
    if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  const info = () => ['ratio', 'size', 'quality'].map(t => s.querySelector('.rs-panel[data-t="' + t + '"] .on')?.textContent.trim()).filter(Boolean).join(' · ');
  exp.onclick = () => {
    pick(document.querySelector('input[name="nmMode"]:checked')?.value || 'start');
    sheet.querySelector('small').textContent = info(); sheet.hidden = false;
  };
  // app menu, available in the editor and on the export page
  const menu = document.createElement('div');
  menu.className = 'ed5-menu'; menu.hidden = true;
  [['tabRecapBtn', 'AI Recap'], ['tabTranscribeBtn', 'မီဒီယာ → SRT'], ['tabTranslatorBtn', 'SRT ဘာသာပြန်'], ['tabTtsBtn', 'စာသား → အသံ'], ['tabEpisodeBtn', 'Episode'], ['nmCombineBtn', 'Combine Clips'], ['openKeysBtn', 'API Keys'], ['openHistoryBtn', 'History'], ['openStorageBtn', 'Storage'], ['themeToggleBtn', 'Theme']].forEach(([id, label]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.onclick = () => {
      menu.hidden = sheet.hidden = busy.hidden = true;
      if (s.classList.contains('ed5')) document.getElementById('rsBack').click();
      document.getElementById(id)?.click();
    };
    menu.append(b);
  });
  document.body.append(menu);
  const burger = () => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ed5-burger'; b.textContent = '☰'; b.setAttribute('aria-label', 'Menu');
    b.onclick = () => { menu.hidden = !menu.hidden; };
    return b;
  };
  exp.before(burger()); busy.prepend(burger());
  shut.onclick = () => { sheet.hidden = true; };
  busy.querySelector('button:not(.ed5-burger)').onclick = () => byId('rsStopR').click();
  save.onclick = () => {
    sheet.hidden = menu.hidden = true;
    const out = () => document.querySelector('#rsOut video')?.src, old = out(), render = byId(mode === 'start' ? 'rsRender' : 'rsFast'), main = byId('rsRender');
    const running = () => render.disabled || main.disabled, t0 = Date.now();
    busy.querySelector('h4').textContent = [NAME[mode], info()].filter(Boolean).join(' · ');
    const cv = busy.querySelector('canvas'), pre = byId('rsPrev');
    cv.width = pre.width; cv.height = pre.height; cv.getContext('2d').drawImage(pre, 0, 0);
    render.click();
    if (!running()) return;
    busy.hidden = false;
    const timer = setInterval(() => {
      const sec = Math.floor((Date.now() - t0) / 1000);
      busy.querySelector('.ed5-step').textContent = byId('rsPgL').textContent;
      busy.querySelector('.ed5-det').textContent = byId('rsPgD').textContent;
      busy.querySelector('.ed5-time').textContent = 'ကြာချိန် ' + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      const pct = running() ? parseFloat(byId('rsPgN').textContent) || 0 : 100;
      busy.querySelector('b').textContent = Math.round(pct) + '%';
      busy.querySelector('i').style.width = pct + '%';
      if (running()) return;
      clearInterval(timer); busy.hidden = true;
      s.classList.add('ed5-exp'); s.classList.remove('ed5-shut');
      const src = out();
      if (src && src !== old) byId('rsOut').querySelector('.rs-dl')?.click();
    }, 300);
  };
  done.onclick = () => { s.classList.remove('ed5-exp'); s.classList.add('ed5-shut'); };
  R.addEventListener('click', e => { if (e.target.closest('.rs-ibar')) s.classList.remove('ed5-exp', 'ed5-shut'); });
  const sync = () => {
    const on = !s.closest('[hidden]');
    if (s.classList.contains('ed5') !== on) { s.classList.toggle('ed5', on); s.classList.toggle('ed5-shut', on); s.classList.remove('ed5-exp'); }
    document.body.classList.toggle('ed5-on', on);
  };
  const mo = new MutationObserver(sync);
  for (let n = s; n && n !== document.body; n = n.parentElement) mo.observe(n, { attributes: true, attributeFilter: ['hidden'] });
  sync();

  // timeline: fixed playhead, the clip scrolls under it
  const $ = q => s.querySelector(q), tl = document.createElement('div');
  tl.className = 'ed5-tl';
  tl.innerHTML = '<small></small><div class="ed5-wrap"><button type="button" class="ed5-cover"><i class="fa-regular fa-image"></i>Cover</button><div class="ed5-sc"><div class="ed5-in"><div class="ed5-clip"></div><button type="button" data-go="music">＋ Add audio</button><button type="button" data-go="overlay">＋ Add text</button></div></div><i class="ed5-head"></i></div>';
  R.before(tl);
  const sc = $('.ed5-sc'), clip = $('.ed5-clip'), seek = $('#rsSeek'), bar = () => $('.rs-ibar');
  const open = t => bar().querySelector('[data-t="' + t + '"]').click();
  tl.querySelectorAll('[data-go]').forEach(b => b.onclick = () => open(b.dataset.go));
  $('.ed5-cover').onclick = () => open('thumb');
  // tap the clip: show only the picture tools, with a back button
  const back = document.createElement('button');
  back.type = 'button'; back.className = 'ed5-back'; back.textContent = '‹';
  back.onclick = e => { e.stopPropagation(); s.classList.remove('ed5-sel'); };
  bar().prepend(back);
  clip.onclick = () => { s.classList.toggle('ed5-sel'); bar().scrollLeft = 0; };
  let at = 0, file = null;
  sc.addEventListener('scroll', () => {
    if (Math.abs(sc.scrollLeft - at) < 2) return;
    at = sc.scrollLeft; seek.value = Math.min(1000, at / clip.offsetWidth * 1000);
    seek.dispatchEvent(new Event('input', { bubbles: true }));
  });
  async function thumbs(f) {
    clip.textContent = '';
    const v = document.createElement('video'), url = URL.createObjectURL(f);
    const wait = n => new Promise((ok, no) => { v.addEventListener(n, ok, { once: true }); v.onerror = no; });
    try {
      v.muted = true; v.preload = 'auto'; v.src = url; await wait('loadeddata');
      for (let i = 0; i < 8 && f === file && isFinite(v.duration); i++) {
        const p = wait('seeked'); v.currentTime = v.duration * (i + 0.5) / 8; await p;
        const c = document.createElement('canvas'); c.width = 128; c.height = 96;
        c.getContext('2d').drawImage(v, 0, 0, 128, 96); clip.append(c);
      }
    } catch (e) { console.warn('thumbnail', e); }
    URL.revokeObjectURL(url);
  }
  (function tick() {
    requestAnimationFrame(tick);
    if (!s.classList.contains('ed5')) return;
    const f = document.getElementById('rsFile').files[0];
    if (f && f !== file) { file = f; thumbs(f); }
    const t = document.getElementById('rsT')?.textContent || '', lab = tl.firstChild;
    if (lab.textContent !== t) lab.textContent = t;
    const x = Math.round(seek.value / 1000 * clip.offsetWidth);
    if (Math.abs(x - at) >= 2) { at = x; sc.scrollLeft = x; }
  })();
})();
