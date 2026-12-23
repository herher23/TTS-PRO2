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
})();
