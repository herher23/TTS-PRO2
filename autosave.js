// Auto-save / auto-resume for every tool tab (Media→SRT, SRT ဘာသာပြန်, စာသား→အသံ, AI Recap, Episode).
// What you type / choose in each tab is saved in THIS browser (IndexedDB) a few seconds after you change it, and is put back
// automatically when the page is refreshed or opened again — including the tab you were on.
// The AI Recap project is NOT reopened automatically: open it from History when you want it.
// Never copied here: API keys, passwords and chosen files. (The AI Recap project itself — video, text, voice — is kept by History.)
(function () {
  'use strict';
  const DB_NAME = 'neoyangon_autosave_v1', STORE = 'kv';
  const VIEWS = ['ttsView', 'translatorView', 'transcribeView', 'recapView', 'episodeView'];
  const SKIP_ID = /key|token|secret|passw|seek|progress|^rs(Qual|Boost|Fps)Custom$|^(rsPaste|rsCvText|rsTxt|xTxt|xRaw)$/i;        // API keys, passwords, playback positions, one project's own text
  const SKIP_BOX = '#edBox, #keyModal, #histModal';                // the Step 1 clip editor keeps its own state in the project
  const SEL = VIEWS.map(v => '#' + v + ' input, #' + v + ' textarea, #' + v + ' select').join(',');
  const SAVE_MS = 4000, WATCH_MS = 15000, MAX_TEXT = 3000000;

  // ---------------- tiny key-value store ----------------
  const idb = () => new Promise((ok, no) => { const r = indexedDB.open(DB_NAME, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  async function kv(mode, fn) { const db = await idb(); return new Promise((ok, no) => { const t = db.transaction(STORE, mode), rq = fn(t.objectStore(STORE)); t.oncomplete = () => { db.close(); ok(rq && rq.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); }; }); }
  const kvGet = k => kv('readonly', s => s.get(k)), kvSet = (k, v) => kv('readwrite', s => s.put(v, k)), kvDel = k => kv('readwrite', s => s.delete(k));

  // ---------------- what counts as "a setting" ----------------
  const skipType = t => ['file', 'password', 'button', 'submit', 'reset', 'image'].includes(t);
  function keyOf(el) {
    if (skipType(el.type) || el.closest(SKIP_BOX)) return null;
    const view = el.closest('[id$="View"]'); if (!view || !VIEWS.includes(view.id)) return null;
    let id = el.id || el.dataset.k || null;
    if (!id) { const cd = el.closest('.rs-cd[data-k]'); if (cd) id = 'cd:' + cd.dataset.k; }
    if (!id || (id !== 'laKey' && SKIP_ID.test(id))) return null; // laKey = green-screen strength, not an API key
    return view.id + '|' + id + '|' + el.tagName.toLowerCase() + (el.type ? ':' + el.type : '');
  }
  function scan() { // [{ kk, el }] — duplicated keys get #2, #3 ... so every control has its own slot
    const seen = {}, out = [];
    document.querySelectorAll(SEL).forEach(el => { const k = keyOf(el); if (!k) return; seen[k] = (seen[k] || 0) + 1; out.push({ kk: seen[k] > 1 ? k + '#' + seen[k] : k, el }); });
    return out;
  }
  const valOf = el => (el.type === 'checkbox' || el.type === 'radio') ? !!el.checked : String(el.value).slice(0, MAX_TEXT);
  const activeTab = () => { const b = document.querySelector('.tab-btn.tab-active'); return b ? b.dataset.view || '' : ''; };
  const rs = () => window.RecapStudio || null;

  let ready = false, restoring = false, last = '', loaded = null, pendingRecap = false;
  const applied = new Set(), touched = new WeakSet();

  function snapshot() {
    const fields = {}; scan().forEach(({ kk, el }) => { fields[kk] = valOf(el); });
    const tiles = {}; document.querySelectorAll('#recapView .rs-tiles[data-k]').forEach(b => { if (b.closest(SKIP_BOX)) return; const on = b.querySelector('.rs-tile.on'); if (on) tiles[b.dataset.k] = on.dataset.v; });
    // keep saved values of controls that have not been created yet (e.g. a tab that builds itself later) so they are not lost
    if (loaded && loaded.fields) Object.keys(loaded.fields).forEach(k => { if (!(k in fields) && !applied.has(k)) fields[k] = loaded.fields[k]; });
    return { v: 1, tab: activeTab(), fields, tiles };
  }
  async function save(force) {
    if (!ready || restoring) return;
    let st; try { st = snapshot(); } catch (e) { return; }
    const sig = JSON.stringify([st.tab, st.fields, st.tiles]);
    if (!force && sig === last) return; last = sig; st.ts = Date.now();
    try { await kvSet('ui', st); } catch (e) { last = ''; }
  }

  // ---------------- put it back ----------------
  const fire = (el, n) => el.dispatchEvent(new Event(n, { bubbles: true }));
  function setVal(el, val) {
    if (el.type === 'checkbox' || el.type === 'radio') { if (el.checked !== !!val) { el.checked = !!val; fire(el, 'input'); fire(el, 'change'); } return; }
    if (el.tagName === 'SELECT' && ![...el.options].some(o => o.value === val)) return; // that choice does not exist (any more)
    if (el.value === val) return;
    el.value = val; fire(el, 'input'); fire(el, 'change');
  }
  function restoreFields(st) {
    if (!st || !st.fields) return 0; let n = 0; restoring = true;
    try {
      scan().forEach(({ kk, el }) => { if (applied.has(kk) || touched.has(el) || !(kk in st.fields)) return; applied.add(kk); try { setVal(el, st.fields[kk]); n++; } catch (e) { /* one bad control must not stop the rest */ } });
      Object.keys(st.tiles || {}).forEach(k => {
        const key = 'tile|' + k; if (applied.has(key) || ['quality', 'fastBoost', 'fastFps', 'fastSr'].includes(k)) return;
        try { if (k in JSON.parse(localStorage.getItem('neoyangon_recap_tiles') || '{}')) return; } catch (e) { /* use the snapshot */ } // the app's own, newer copy wins
        const box = document.querySelector('#recapView .rs-tiles[data-k="' + k + '"]'); if (!box || touched.has(box)) return;
        const t = [...box.querySelectorAll('.rs-tile')].find(x => x.dataset.v === st.tiles[k]); applied.add(key);
        if (t && !t.classList.contains('on')) { t.click(); n++; }
      });
    } finally { restoring = false; }
    return n;
  }

  // ---------------- wiring ----------------
  // mark what the PERSON touched, so a late restore never overwrites something they have just changed
  ['input', 'change', 'click'].forEach(n => document.addEventListener(n, e => {
    if (!e.isTrusted) return; const t = e.target; if (!t || !t.closest) return;
    touched.add(t); const box = t.closest('.rs-tiles[data-k]'); if (box) touched.add(box);
    clearTimeout(wire.t); wire.t = setTimeout(() => save(false), 700);
  }, true));
  const wire = { t: 0 };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { save(true); flushRecap(); } });
  window.addEventListener('pagehide', () => { save(true); });
  setInterval(() => { if (document.visibilityState === 'visible') save(false); }, SAVE_MS);

  // History saves the heavy AI Recap project ~2.5 s after a step / edit; also save it right away when the page is hidden
  function hookHistory() {
    const H = window.History2; if (!H || H.__as || typeof H.recapDirty !== 'function') return;
    const od = H.recapDirty; H.recapDirty = function () { pendingRecap = true; return od.apply(this, arguments); }; H.__as = true;
  }
  function flushRecap() {
    if (!pendingRecap || !rs() || !window.History2 || !History2.add) return; pendingRecap = false;
    try { rs().snapshot().then(r => { if (r) History2.add(r); }).catch(() => { pendingRecap = true; }); } catch (e) { pendingRecap = true; }
  }

  async function boot() {
    hookHistory();
    let st = null; try { st = await kvGet('ui'); } catch (e) { /* no storage */ }
    loaded = st;
    if (st) {
      restoreFields(st);
      if (st.tab && st.tab !== activeTab()) { const b = document.querySelector('.tab-btn[data-view="' + st.tab + '"]'); if (b) b.click(); }
    }
    ready = true;
    // tabs that build their screen later (Episode …): keep applying the saved values to new controls for a while
    if (st) {
      const mo = new MutationObserver(() => { clearTimeout(boot.m); boot.m = setTimeout(() => restoreFields(st), 250); });
      mo.observe(document.body, { childList: true, subtree: true }); setTimeout(() => mo.disconnect(), WATCH_MS);
      const ev = document.getElementById('episodeView'); // builds itself when first opened: watch it for as long as the page lives
      if (ev) new MutationObserver(() => { clearTimeout(boot.e); boot.e = setTimeout(() => restoreFields(st), 250); }).observe(ev, { childList: true, subtree: true });
    }
    save(true);
  }
  const start = () => setTimeout(boot, 400);
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);

  window.AutoSave = { save: () => save(true), clear: async () => { await kvDel('ui'); last = ''; }, state: () => snapshot() };
})();
