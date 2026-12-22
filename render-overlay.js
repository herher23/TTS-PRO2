// Full-screen render progress for Start render + Fast render. It only reads the existing
// progress card and presses the existing Stop / Pause buttons; recap-studio.js is unchanged.
(() => {
  const q = s => document.querySelector(s);
  const css = document.createElement('style');
  css.textContent = `
#roBox{position:fixed;inset:0;z-index:99999;background:#0b0b0e;color:#fff;overflow:auto;text-align:center;font-family:Inter,Padauk,sans-serif}
#roBox[hidden],#roBox [hidden]{display:none!important}
#roBg{position:fixed;inset:0;width:100%;height:100%;opacity:.4}
#roIn{position:relative;max-width:460px;margin:auto;padding:calc(env(safe-area-inset-top,0px) + 20px) 18px 24px}
#roTh{width:80px;height:136px;object-fit:cover;border-radius:12px}
#roPc{font-size:80px;font-weight:800;margin:18px 0 6px}
#roPc small{font-size:28px;opacity:.6}
#roLn{height:3px;background:#ffffff33;margin:0 40px 18px}
#roLn i{display:block;height:100%;width:0;background:#f4511e}
#roStg{display:flex;justify-content:center;gap:28px;font-size:12px;margin:16px 0}
#roStg span{opacity:.4}
#roStg span.on{opacity:1;color:#ff5a36}
#roStg span::before{content:"●";display:block}
#roBox button{display:block;width:100%;margin:10px 0;padding:15px;border-radius:14px;border:1px solid #ffffff22;background:#141418;color:#fff;font-size:16px;font-weight:700}
#roBox button:disabled{opacity:.4}
#roBox #roPa{border:0;background:linear-gradient(90deg,#e8192c,#ff7a2a)}
#roHd{display:flex;align-items:center;gap:14px;font-size:19px;margin-bottom:20px;text-align:left}
#roBox #roHide{width:44px;height:44px;margin:0;padding:0;border-radius:50%;font-size:22px}
#roBox p{font-size:13px;opacity:.7;line-height:1.8}`;
  document.head.appendChild(css);
  const box = document.createElement('div');
  box.id = 'roBox'; box.hidden = true;
  box.innerHTML = `<canvas id="roBg" width="18" height="32"></canvas><div id="roIn">
<div id="roHd"><button id="roHide" type="button" aria-label="Back">←</button><b>Step 5 · Render</b></div>
<canvas id="roTh" width="160" height="272"></canvas><div id="roPc"></div><div id="roLn"><i></i></div>
<div id="roLb"></div><p id="roDt"></p>
<div id="roStg"><span>AUDIO</span><span>VIDEO</span><span>SAVE</span></div><p id="roTm"></p>
<button id="roPa" type="button"></button><button id="roSt" type="button">■ Stop</button>
<p>Keep the app open with the screen on while rendering.<br>ဖန်သားပြင် ပိတ်ရင် ရပ်သွားနိုင်လို့ ဖွင့်ထားပါ။</p></div>`;
  document.body.appendChild(box);
  // taps on this screen must not reach the page's own "tapped outside" listeners
  ['pointerdown', 'touchstart', 'click'].forEach(t => window.addEventListener(t, e => {
    if (!box.contains(e.target)) return;
    e.stopPropagation();
    if (t !== 'click') return;
    const id = e.target.id;
    if (id === 'roPa') q('#rsFastResume')?.click();
    if (id === 'roSt') q('#rsStopR')?.click();
    if (id === 'roHide') close();
  }, true));
  let timer = 0, t0 = 0;
  const fmt = s => (s >= 60 ? Math.floor(s / 60) + 'm ' : '') + Math.floor(s % 60) + 's';
  function close() { clearInterval(timer); timer = 0; box.hidden = true; }
  function picture() {
    const v = [...document.querySelectorAll('video')].find(x => x.videoWidth && x.readyState > 1 && !box.contains(x));
    if (!v) return false;
    for (const c of [q('#roTh'), q('#roBg')]) {
      const k = Math.max(c.width / v.videoWidth, c.height / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k;
      c.getContext('2d').drawImage(v, (c.width - w) / 2, (c.height - h) / 2, w, h);
    }
    return true;
  }
  let drawn = false;
  function update() {
    if (!q('#rsRender')?.disabled && !q('#rsFast')?.disabled) return close(); // job ended
    if (!drawn) drawn = picture();
    const n = parseInt(q('#rsPgN')?.textContent, 10), label = q('#rsPgL')?.textContent || '', detail = q('#rsPgD')?.textContent || '';
    const pct = Number.isFinite(n) ? n : null, sec = (Date.now() - t0) / 1000;
    q('#roPc').innerHTML = pct === null ? '…' : pct + '<small>%</small>';
    q('#roLn i').style.width = (pct || 0) + '%';
    q('#roLb').textContent = label; q('#roDt').textContent = detail;
    const stage = /ဖိုင်|MP4|✓/.test(label + detail) ? 2 : /အသံ|ဖောင့်|ပြင်ဆင်/.test(label + detail) ? 0 : 1;
    [...q('#roStg').children].forEach((s, i) => s.classList.toggle('on', i === stage));
    q('#roTm').textContent = 'Elapsed ' + fmt(sec) + (pct > 2 && pct < 100 ? ' · About ' + fmt(sec * (100 - pct) / pct) + ' left' : '');
    const pa = q('#rsFastResume'), ro = q('#roPa');
    ro.hidden = !pa || pa.hidden;
    if (!ro.hidden) ro.textContent = /Resume/.test(pa.textContent) ? '▶ Resume' : '❚❚ Pause';
    q('#roSt').disabled = q('#rsStopR')?.disabled ?? true;
  }
  // capture phase, so the preview picture is read before the page hides it
  document.addEventListener('click', e => {
    if (!e.target.closest?.('#rsRender, #rsFast')) return;
    const fresh = !timer;
    if (fresh) { t0 = Date.now(); drawn = picture(); }
    setTimeout(() => { // the page disables the button only if the job really starts
      if (!q('#rsRender')?.disabled && !q('#rsFast')?.disabled) return;
      box.hidden = false; update();
      if (!timer) timer = setInterval(update, 500);
    }, 300);
  }, true);
})();
