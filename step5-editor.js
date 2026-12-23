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
  exp.onclick = () => { s.classList.add('ed5-exp'); s.classList.remove('ed5-shut'); document.getElementById('rsRender').click(); };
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
    const t = $('#rsT').textContent, lab = tl.firstChild;
    if (lab.textContent !== t) lab.textContent = t;
    const x = Math.round(seek.value / 1000 * clip.offsetWidth);
    if (Math.abs(x - at) >= 2) { at = x; sc.scrollLeft = x; }
  })();
})();
