// Episode Maker — cuts one long MP4/MOV/M4V into N-minute episodes WITHOUT re-encoding, 100% inside the browser.
// No ffmpeg, no CDN, no download of engine files: it reads the file's index (the "moov" box), picks the keyframe
// at/before every N-minute mark, and writes each episode as a new MP4 that points at slices of the original file.
// The 9-hour source is never loaded into memory (only its index is), and an episode is a lazy Blob of file slices.
// Limits: MP4 / MOV / M4V only (H.264 / HEVC + AAC etc.). MKV / WEBM / fragmented MP4 are refused with a message.

// ======================================= 1. MP4 splitter =======================================
const Mp4Split = (function () {
  'use strict';
  const u32 = (d, o) => d.getUint32(o);
  const u64 = (d, o) => d.getUint32(o) * 4294967296 + d.getUint32(o + 4);
  const cc = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
  const dv = a => new DataView(a.buffer, a.byteOffset, a.byteLength);
  const bytes = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());

  function concat(list) {
    let n = 0; list.forEach(a => { n += a.length; });
    const out = new Uint8Array(n); let o = 0; list.forEach(a => { out.set(a, o); o += a.length; });
    return out;
  }
  function box(type, payload) {
    const out = new Uint8Array(8 + payload.length), d = dv(out);
    d.setUint32(0, out.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(payload, 8); return out;
  }
  function words(vals) { const out = new Uint8Array(vals.length * 4), d = dv(out); vals.forEach((v, i) => d.setUint32(i * 4, v >>> 0)); return out; }

  // child boxes of buf[start, end)
  function kids(buf, start, end) {
    const d = dv(buf), out = []; let p = start;
    while (p + 8 <= end) {
      let size = u32(d, p), hdr = 8; const type = cc(d, p + 4);
      if (size === 1) { if (p + 16 > end) break; size = u64(d, p + 8); hdr = 16; } else if (size === 0) size = end - p;
      if (size < hdr || p + size > end) break;
      out.push({ type, start: p, body: p + hdr, end: p + size }); p += size;
    }
    return out;
  }
  async function topLevel(file) {
    const out = []; let p = 0;
    while (p + 8 <= file.size && out.length < 100000) {
      const h = dv(await bytes(file, p, Math.min(p + 16, file.size)));
      let size = u32(h, 0), hdr = 8; const type = cc(h, 4);
      if (size === 1) { if (h.byteLength < 16) break; size = u64(h, 8); hdr = 16; } else if (size === 0) size = file.size - p;
      if (size < hdr) break;
      out.push({ type, start: p, size, hdr }); p += size;
    }
    return out;
  }

  // ---- read one track's sample tables ----
  function parseTrak(m, trak) {
    const d = dv(m), find = (b, t) => kids(m, b.body, b.end).find(c => c.type === t);
    const tkhd = find(trak, 'tkhd'), mdia = find(trak, 'mdia'); if (!tkhd || !mdia) return null;
    const mdhd = find(mdia, 'mdhd'), hdlr = find(mdia, 'hdlr'), minf = find(mdia, 'minf'); if (!mdhd || !hdlr || !minf) return null;
    const kind = cc(d, hdlr.body + 8); if (kind !== 'vide' && kind !== 'soun') return null;
    const stbl = find(minf, 'stbl'); if (!stbl) return null;
    const S = {}; kids(m, stbl.body, stbl.end).forEach(c => { S[c.type] = c; });
    if (!S.stsd || !S.stts || !S.stsc || !S.stsz || !(S.stco || S.co64)) return null;
    const mv = m[mdhd.body], ts = u32(d, mdhd.body + (mv === 1 ? 20 : 12));
    const tv = m[tkhd.body], id = u32(d, tkhd.body + (tv === 1 ? 20 : 12));
    if (!ts) return null;

    // sizes
    const zb = S.stsz.body, fixed = u32(d, zb + 4), n = u32(d, zb + 8), sizes = new Uint32Array(n);
    if (fixed) sizes.fill(fixed); else for (let i = 0; i < n; i++) sizes[i] = u32(d, zb + 12 + i * 4);
    // durations -> dts
    const dur = new Uint32Array(n), dts = new Float64Array(n);
    { const b = S.stts.body, c = u32(d, b + 4); let i = 0;
      for (let e = 0; e < c && i < n; e++) { const k = u32(d, b + 8 + e * 8), dl = u32(d, b + 12 + e * 8); for (let j = 0; j < k && i < n; j++) dur[i++] = dl; }
      if (i < n) { const last = i ? dur[i - 1] : 1; while (i < n) dur[i++] = last; }
      let t = 0; for (let k = 0; k < n; k++) { dts[k] = t; t += dur[k]; } }
    // composition offsets
    let ctts = null, cttsVer = 0;
    if (S.ctts) { const b = S.ctts.body, c = u32(d, b + 4); cttsVer = m[b]; ctts = new Int32Array(n); let i = 0;
      for (let e = 0; e < c && i < n; e++) { const k = u32(d, b + 8 + e * 8), o = d.getInt32(b + 12 + e * 8); for (let j = 0; j < k && i < n; j++) ctts[i++] = o; } }
    // sync samples (null = every sample is a keyframe)
    let sync = null;
    if (S.stss) { const b = S.stss.body, c = u32(d, b + 4); sync = new Uint32Array(c); for (let i = 0; i < c; i++) sync[i] = u32(d, b + 8 + i * 4) - 1; }
    // chunk offsets -> per-sample file offsets
    const co = S.co64 || S.stco, cb = co.body, nc = u32(d, cb + 4), is64 = !!S.co64;
    const sb = S.stsc.body, sn = u32(d, sb + 4), sc = [];
    for (let e = 0; e < sn; e++) sc.push([u32(d, sb + 8 + e * 12), u32(d, sb + 12 + e * 12)]);
    const offs = new Float64Array(n); let si = 0, e = 0;
    for (let c = 1; c <= nc && si < n; c++) {
      while (e + 1 < sc.length && sc[e + 1][0] <= c) e++;
      let o = is64 ? u64(d, cb + 8 + (c - 1) * 8) : u32(d, cb + 8 + (c - 1) * 4);
      const per = sc[e] ? sc[e][1] : 1;
      for (let j = 0; j < per && si < n; j++) { offs[si] = o; o += sizes[si]; si++; }
    }
    if (si < n) return null;
    const raw = b => m.slice(b.start, b.end);
    return { kind, id, ts, n, sizes, dur, dts, ctts, cttsVer, sync, offs,
      stsd: raw(S.stsd), hdlr: raw(hdlr), mdhd: raw(mdhd), tkhd: raw(tkhd),
      minfExtra: kids(m, minf.body, minf.end).filter(c => c.type !== 'stbl').map(raw),
      mediaDur: dts[n - 1] + dur[n - 1] || 0 };
  }

  async function parse(file) {
    const top = await topLevel(file);
    const mo = top.find(b => b.type === 'moov');
    if (!mo) throw new Error('moov မတွေ့ပါ — ဒါ MP4/MOV ဖိုင် မဟုတ်ပါ (MKV/WEBM ဆိုရင် MP4 အရင်ပြောင်းပါ)');
    if (top.some(b => b.type === 'moof')) throw new Error('Fragmented MP4 (moof) မထောက်ပံ့ပါ');
    if (mo.size > 400 * 1048576) throw new Error('moov ကြီးလွန်းသည်');
    const m = await bytes(file, mo.start, mo.start + mo.size), d = dv(m);
    const ft = top.find(b => b.type === 'ftyp');
    const ftyp = ft && ft.size < 4096 ? await bytes(file, ft.start, ft.start + ft.size) : box('ftyp', concat([new TextEncoder().encode('isom'), words([512]), new TextEncoder().encode('isomiso2mp41')]));
    const mk = kids(m, mo.hdr, m.length);
    if (mk.some(c => c.type === 'mvex')) throw new Error('Fragmented MP4 (mvex) မထောက်ပံ့ပါ');
    const mvhd = mk.find(c => c.type === 'mvhd'); if (!mvhd) throw new Error('mvhd မတွေ့ပါ');
    const mvRaw = m.slice(mvhd.start, mvhd.end), mvVer = m[mvhd.body];
    const movieTs = u32(d, mvhd.body + (mvVer === 1 ? 20 : 12));
    const tracks = mk.filter(c => c.type === 'trak').map(t => parseTrak(m, t)).filter(Boolean);
    if (!tracks.length) throw new Error('video/audio track မတွေ့ပါ (codec သို့မဟုတ် format မထောက်ပံ့)');
    const vid = tracks.find(t => t.kind === 'vide') || tracks[0];
    const duration = Math.max(...tracks.map(t => t.mediaDur / t.ts));
    return { ftyp, mvhd: mvRaw, movieTs, tracks, vid, duration, size: file.size };
  }

  // ---- choose cut points: the keyframe at/before every N-minute mark ----
  function lastLE(arr, x) { let lo = 0, hi = arr.length - 1, r = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (arr[mid] <= x) { r = mid; lo = mid + 1; } else hi = mid - 1; } return r; }
  function firstGE(arr, x) { let lo = 0, hi = arr.length - 1, r = arr.length; while (lo <= hi) { const mid = (lo + hi) >> 1; if (arr[mid] >= x) { r = mid; hi = mid - 1; } else lo = mid + 1; } return r; }

  function segments(model, minutes, mergeTail) {
    const v = model.vid, len = minutes * 60, vTotal = v.mediaDur / v.ts, starts = [];
    for (let k = 0; ; k++) {
      const target = k * len; if (k > 0 && target >= vTotal - 0.5) break;
      let i = lastLE(v.dts, target * v.ts);
      if (v.sync) { const j = lastLE(v.sync, i); i = j >= 0 ? v.sync[j] : v.sync[0]; }
      if (i < 0) i = 0;
      if (starts.length && i <= starts[starts.length - 1]) continue; // keyframes further apart than N minutes
      starts.push(i);
    }
    const times = starts.map(i => v.dts[i] / v.ts);
    if (starts.length > 1 && vTotal - times[times.length - 1] < (mergeTail ? len / 2 : 2)) { starts.pop(); times.pop(); } // short tail joins the previous episode
    const segs = [];
    for (let k = 0; k < starts.length; k++) {
      const T = times[k], endT = k + 1 < starts.length ? times[k + 1] : vTotal;
      segs.push({ start: T, end: endT, ranges: model.tracks.map(t => {
        if (t === v) return [starts[k], k + 1 < starts.length ? starts[k + 1] : t.n];
        const s = firstGE(t.dts, T * t.ts - 0.5);
        const e = k + 1 < starts.length ? firstGE(t.dts, times[k + 1] * t.ts - 0.5) : t.n;
        return [s, e];
      }) });
    }
    return segs;
  }

  // ---- write one episode as a Blob ----
  function patch(raw, hdrLen, ver, durOff32, durOff64, value) {
    const out = raw.slice(), d = dv(out);
    if (ver === 1) { d.setUint32(durOff64, Math.floor(value / 4294967296)); d.setUint32(durOff64 + 4, value % 4294967296); } else d.setUint32(durOff32, Math.min(value, 4294967295));
    return out;
  }
  function rle(vals, from, to) { // [[count, value], ...]
    const out = []; for (let i = from; i < to; i++) { const last = out[out.length - 1]; if (last && last[1] === vals[i]) last[0]++; else out.push([1, vals[i]]); }
    return out;
  }
  function chunksOf(t, s, e) { // group consecutive samples that sit back-to-back in the source file
    const out = []; let cur = null;
    for (let i = s; i < e; i++) {
      if (cur && t.offs[i] === cur.off + cur.len) { cur.len += t.sizes[i]; cur.count++; }
      else { cur = { off: t.offs[i], len: t.sizes[i], count: 1, rel: 0 }; out.push(cur); }
    }
    return out;
  }

  function cut(model, file, seg) {
    const parts = model.tracks.map((t, i) => ({ t, s: seg.ranges[i][0], e: seg.ranges[i][1] })).filter(p => p.e > p.s);
    if (!parts.length) throw new Error('ဒီအပိုင်းမှာ sample မရှိပါ');
    parts.forEach(p => { p.chunks = chunksOf(p.t, p.s, p.e); });
    // lay all chunks out in source-file order, merging neighbours into as few slices as possible
    const all = []; parts.forEach(p => p.chunks.forEach(c => all.push(c))); all.sort((a, b) => a.off - b.off);
    const slices = []; let pos = 0, last = null;
    all.forEach(c => { c.rel = pos; pos += c.len; if (last && last.end === c.off) { last.end += c.len; } else { last = { start: c.off, end: c.off + c.len }; slices.push(last); } });
    const total = pos, big = total > 4000000000, mdatHdr = total + 8 > 4294967295 ? 16 : 8;

    const mdhdDur = p => { let x = 0; for (let i = p.s; i < p.e; i++) x += p.t.dur[i]; return x; };
    const build = base => {
      let movieDur = 0;
      const traks = parts.map(p => {
        const { t, s, e } = p, md = mdhdDur(p), mdVer = t.mdhd[8], tkVer = t.tkhd[8];
        const tdur = Math.round(md / t.ts * model.movieTs); movieDur = Math.max(movieDur, tdur);
        const stts = rle(t.dur, s, e), sttsB = new Uint32Array(2 + stts.length * 2); sttsB[1] = stts.length; stts.forEach((r, i) => { sttsB[2 + i * 2] = r[0]; sttsB[3 + i * 2] = r[1]; });
        const pieces = [t.stsd, box('stts', words(Array.from(sttsB)))];
        if (t.ctts) {
          const c = rle(t.ctts, s, e), v = [t.cttsVer << 24, c.length]; c.forEach(r => { v.push(r[0], r[1]); });
          pieces.push(box('ctts', words(v)));
        }
        if (t.sync) { const ss = []; const a = firstGE(t.sync, s), b = firstGE(t.sync, e); for (let i = a; i < b; i++) ss.push(t.sync[i] - s + 1); pieces.push(box('stss', words([0, ss.length].concat(ss)))); }
        // stsc: samples per chunk
        const sc = []; p.chunks.forEach((c, i) => { const l = sc[sc.length - 1]; if (!l || l[1] !== c.count) sc.push([i + 1, c.count, 1]); });
        pieces.push(box('stsc', words([0, sc.length].concat(...sc))));
        const sz = new Uint32Array(3 + (e - s)); sz[2] = e - s; for (let i = s; i < e; i++) sz[3 + i - s] = t.sizes[i];
        pieces.push(box('stsz', words(Array.from(sz))));
        if (big) { const o = new Uint8Array(8 + p.chunks.length * 8), d = dv(o); d.setUint32(4, p.chunks.length); p.chunks.forEach((c, i) => { const a = base + c.rel; d.setUint32(8 + i * 8, Math.floor(a / 4294967296)); d.setUint32(12 + i * 8, a % 4294967296); }); pieces.push(box('co64', o)); }
        else pieces.push(box('stco', words([0, p.chunks.length].concat(p.chunks.map(c => base + c.rel)))));
        const minf = box('minf', concat(t.minfExtra.concat([box('stbl', concat(pieces))])));
        const mdhd = patch(t.mdhd, 8, mdVer, 24, 32, md);
        const mdia = box('mdia', concat([mdhd, t.hdlr, minf]));
        const tkhd = patch(t.tkhd, 8, tkVer, 28, 36, tdur);
        const list = [tkhd];
        const lead = t.ctts ? t.ctts[s] : 0; // keep B-frame streams starting at time 0
        if (lead > 0) { const el = new Uint8Array(20), d = dv(el); d.setUint32(4, 1); d.setUint32(8, tdur); d.setInt32(12, lead); d.setUint16(16, 1); list.push(box('edts', box('elst', el))); }
        list.push(mdia);
        return box('trak', concat(list));
      });
      const mv = model.mvhd, mvVer = mv[8];
      return box('moov', concat([patch(mv, 8, mvVer, 24, 32, movieDur)].concat(traks)));
    };
    const moov0 = build(0), base = model.ftyp.length + moov0.length + mdatHdr, moov = build(base);
    const mh = new Uint8Array(mdatHdr), md = dv(mh);
    if (mdatHdr === 8) md.setUint32(0, total + 8); else { md.setUint32(0, 1); md.setUint32(8, Math.floor((total + 16) / 4294967296)); md.setUint32(12, (total + 16) % 4294967296); }
    mh.set([0x6d, 0x64, 0x61, 0x74], 4);
    return new Blob([model.ftyp, moov, mh].concat(slices.map(r => file.slice(r.start, r.end))), { type: 'video/mp4' });
  }

  // copy a lazy (file-backed) Blob into a plain in-memory Blob, 8 MB at a time, so the browser's download
  // never has to re-read the original file; any read problem shows up here as a clear error message
  async function materialize(blob, shouldStop) {
    const STEP = 8 * 1048576, parts = []; let got = 0;
    for (let o = 0; o < blob.size; o += STEP) {
      if (shouldStop && shouldStop()) throw new Error('ရပ်လိုက်သည်');
      let buf = null;
      for (let t = 0; ; t++) { // a short-lived NotReadableError is retried (0.5 s, 2 s, 4.5 s) before giving up
        try { buf = await blob.slice(o, Math.min(o + STEP, blob.size)).arrayBuffer(); break; }
        catch (e) { if (t >= 3 || !e || e.name !== 'NotReadableError') { try { e.at = o; } catch (x) {} throw e; } await new Promise(r => setTimeout(r, 500 * (t + 1) * (t + 1))); }
      }
      got += buf.byteLength; parts.push(new Blob([buf])); buf = null; // the raw ArrayBuffer is released right away, so a long episode never piles up in the page's own memory
    }
    if (got !== blob.size) throw new Error('ဖတ်ရသည့် byte မညီပါ (' + got + ' / ' + blob.size + ')');
    return new Blob(parts, { type: blob.type || 'video/mp4' });
  }

  return { parse, segments, cut, materialize };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Mp4Split;
if (typeof window !== 'undefined') window.Mp4Split = Mp4Split;

// ======================================= 2. page =======================================
(function () {
  'use strict';
  const root = typeof document !== 'undefined' && document.getElementById('episodeView');
  if (!root) return;

  const PRESETS = [2, 3, 5, 6, 7, 8, 9, 10];
  const $ = s => root.querySelector(s);
  const msg = e => String((e && e.message) || e);
  const notReadable = e => !!e && e.name === 'NotReadableError';
  const where = e => (e && typeof e.at === 'number' ? ' @' + Math.round(e.at / 1048576) + 'MB' : '');
  const READ_HINT = 'Video ဖိုင်ကို ပြန်မဖတ်နိုင်တော့ပါ (Android က ခွင့်ပြုချက် ပိတ်လိုက်တာ၊ ဒါမှမဟုတ် ဖိုင် ပြောင်းသွားတာ ဖြစ်နိုင်ပါတယ်)။ "Change video" နှိပ်ပြီး ဖိုင်ကို ပြန်ရွေးပါ၊ ကြာချိန်ပေါ်လာတာနဲ့ ချက်ချင်း Cutter နှိပ်ပါ။';
  // test-read the source file at 0 / 25 / 50 / 75 / 100 % (the 50 % spot reads 8 MB like a real cut does)
  async function probeFile(f) {
    const spots = [0, 0.25, 0.5, 0.75, 1], mark = [];
    for (const p of spots) {
      const len = p === 0.5 ? 8 * 1048576 : 65536, a = Math.max(0, Math.min(Math.floor(f.size * p), f.size - len));
      let good = false;
      for (let t = 0; t < 3 && !good; t++) { // a short-lived read error is retried (0.4 s, 0.8 s) before the spot is marked bad
        try { await f.slice(a, a + len).arrayBuffer(); good = true; } catch (e) { if (t < 2) await new Promise(r => setTimeout(r, 400 * (t + 1))); }
      }
      mark.push(good ? '✓' : '✗');
    }
    return { bad: mark.indexOf('✗') >= 0, line: spots.map((p, i) => Math.round(p * 100) + '% ' + mark[i]).join(' · ') };
  }
  const pad = (n, w) => String(n).padStart(w, '0');
  const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + pad(m, 2) : m) + ':' + pad(s % 60, 2); };
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  root.innerHTML = `
  <style>
    #episodeView .ep-wrap{max-width:720px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
    #episodeView .ep-card{padding:16px;display:flex;flex-direction:column;gap:12px}
    #episodeView .ep-card h3{font-size:12px;letter-spacing:.14em;color:var(--mute);font-weight:700;text-transform:uppercase}
    #episodeView video{width:100%;max-height:300px;border-radius:16px;background:#000}
    #episodeView .ep-drop{border:2px dashed var(--tline);border-radius:16px;padding:26px 12px;text-align:center;color:var(--mute);cursor:pointer;background:var(--tint)}
    #episodeView .ep-drop i{font-size:26px;color:var(--b1);display:block;margin-bottom:6px}
    #episodeView label.ep-l{display:flex;flex-direction:column;gap:5px;font-size:12.5px;color:var(--mute);font-weight:600}
    #episodeView .ep-chips{display:flex;flex-wrap:wrap;gap:8px}
    #episodeView .ep-chip{min-height:38px!important;padding:0 16px;border-radius:999px!important;background:var(--tint)!important;color:var(--ink)!important;border:1px solid var(--line)!important;box-shadow:none!important}
    #episodeView .ep-chip.on{background:var(--grad)!important;color:#fff!important;border:0!important}
    #episodeView .ep-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    #episodeView .ep-info{font-size:13px;color:var(--mute);line-height:1.6}
    #episodeView .ep-info b{color:var(--ink)}
    #episodeView .ep-bar{height:8px;border-radius:99px;background:var(--tint2);overflow:hidden}
    #episodeView .ep-bar i{display:block;height:100%;width:0;background:var(--grad);transition:width .25s}
    #episodeView .ep-list{max-height:260px;overflow:auto;display:flex;flex-direction:column;gap:6px;font-size:13px}
    #episodeView .ep-item{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:12px;background:var(--tint)}
    #episodeView .ep-item.ok em{color:#16a34a}#episodeView .ep-item.err em{color:#dc2626}#episodeView .ep-item em{font-style:normal;font-weight:600}
    #episodeView .ep-note{font-size:12.5px;color:var(--mute);text-align:center}
    html[data-theme] #episodeView #epGo,html[data-theme] #episodeView #epStop,html[data-theme] #episodeView #epChange,html[data-theme] #episodeView #epPickFiles,html[data-theme] #episodeView .ep-item button{display:flex;align-items:center;justify-content:center;gap:8px;font-weight:700;border:0!important;color:#fff!important;cursor:pointer}
    html[data-theme] #episodeView #epGo{background:var(--grad)!important;min-height:54px;border-radius:999px!important;font-size:17px;box-shadow:0 8px 22px rgba(229,50,45,.35)!important}
    html[data-theme] #episodeView #epStop{background:linear-gradient(135deg,#7f1d1d,#dc2626)!important;min-height:54px;border-radius:999px!important;box-shadow:0 8px 22px rgba(220,38,38,.3)!important}
    html[data-theme] #episodeView #epChange,html[data-theme] #episodeView #epPickFiles{background:transparent!important;color:var(--b2)!important;border:1.5px solid var(--b2)!important;border-radius:999px!important;padding:0 18px;min-height:38px}
    html[data-theme] #episodeView .ep-item button{background:var(--grad)!important;border-radius:999px!important;padding:0 14px}
    html[data-theme] #episodeView #epGo:disabled,html[data-theme] #episodeView #epStop:disabled{opacity:.4;box-shadow:none!important;cursor:not-allowed}
    #episodeView .ep-chk{display:flex;gap:8px;align-items:center;font-size:13px;color:var(--ink)}
  </style>
  <main class="relative z-20 w-full mx-auto flex-grow"><div class="ep-wrap">
    <div class="holo-glass ep-card">
      <h3><i class="fa-solid fa-film"></i> Video</h3>
      <div id="epDrop" class="ep-drop" tabindex="0"><i class="fa-solid fa-circle-plus"></i><b>Video ရွေးရန် (နှိပ်ပါ)</b><div style="font-size:12.5px;margin-top:4px">MP4 / MOV / M4V · ၉ နာရီလောက် ရှည်တာလည်း ရပါတယ်</div></div>
      <input id="epFile" type="file" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" hidden>
      <input id="epFile2" type="file" accept="*/*" hidden>
      <button id="epPickFiles" type="button" style="align-self:flex-start">Files app နဲ့ ရွေးမယ် (Photo picker နဲ့ မရရင်)</button>
      <div id="epPreview" hidden>
        <video id="epVideo" controls playsinline preload="metadata"></video>
        <div class="ep-info" style="margin-top:8px"><b id="epName"></b><br>ကြာချိန် <b id="epDur">-</b> · <span id="epSize"></span></div>
        <button id="epChange" type="button" style="margin-top:8px;align-self:flex-end">Change video</button>
      </div>
    </div>

    <div class="holo-glass ep-card">
      <h3><i class="fa-solid fa-scissors"></i> Split</h3>
      <label class="ep-l">Title (ဖိုင်နာမည်)<input id="epTitle" type="text" class="w-full p-2.5" placeholder="ဥပမာ - MyMovie"></label>
      <label class="ep-l">Minutes (အပိုင်းတစ်ခုကြာချိန်)<input id="epMin" type="number" class="w-full p-2.5" value="5" min="1" max="120" step="1" inputmode="numeric"></label>
      <div class="ep-chips" id="epChips">${PRESETS.map(m => `<button type="button" class="ep-chip${m === 5 ? ' on' : ''}" data-m="${m}">${m} မိနစ်</button>`).join('')}</div>
      <div class="ep-row">
        <label class="ep-l">စတင်မည့် အပိုင်း (EP)<input id="epFrom" type="number" class="w-full p-2.5" value="1" min="1" step="1" inputmode="numeric"></label>
        <label class="ep-l">ဆုံးမည့် အပိုင်း (အားလုံးဆို ဗလာ)<input id="epTo" type="number" class="w-full p-2.5" placeholder="အားလုံး" min="1" step="1" inputmode="numeric"></label>
      </div>
      <label class="ep-chk"><input id="epMerge" type="checkbox" checked> နောက်ဆုံးအပိုင်း တိုနေရင် (တစ်ဝက်အောက်) ရှေ့အပိုင်းနဲ့ ပေါင်းမည်</label>
      <label class="ep-chk"><input id="epAuto" type="checkbox" checked> တစ်ပိုင်းပြီးတိုင်း အလိုအလျောက် ဒေါင်းလုဒ်လုပ်မည်</label>
      <div id="epPlan" class="ep-info">Video ရွေးပါ။</div>
    </div>

    <div class="holo-glass ep-card">
      <div style="display:flex;gap:10px">
        <button id="epGo" type="button" disabled style="flex:1;font-size:16px"><i class="fa-solid fa-scissors"></i> Cutter</button>
        <button id="epStop" type="button" disabled style="min-width:90px"><i class="fa-solid fa-stop"></i> STOP</button>
      </div>
      <div class="ep-note">Splits without re-encoding. (Keyframe နား ဖြတ်သောကြောင့် အပိုင်းတိုင်း စက္ကန့်အနည်းငယ် ကွာနိုင်)</div>
      <div id="epProg" hidden><div class="ep-bar"><i id="epBar"></i></div><div id="epStatus" class="ep-info" style="margin-top:6px"></div></div>
      <div id="epList" class="ep-list"></div>
    </div>
  </div></main>`;


  // ---------- state ----------
  let file = null, model = null, objUrl = '', running = false, stopFlag = false, parsing = false, segCache = null, pendingRun = 0;
  // The preview <video> keeps its own reader open on the (multi-GB) source file. It is detached while the file is being
  // parsed / cut so that the page only has one reader on it, and attached again afterwards.
  const releasePreview = () => { const v = $('#epVideo'); try { v.pause(); } catch (e) {} v.removeAttribute('src'); try { v.load(); } catch (e) {} };
  const restorePreview = () => { const v = $('#epVideo'); if (objUrl && !v.getAttribute('src')) v.src = objUrl; };

  const minutes = () => Math.max(1, Math.min(120, Math.floor(Number($('#epMin').value) || 0)));
  const plan = () => {
    if (!model) return [];
    const m = minutes(), mg = $('#epMerge').checked; if (!segCache || segCache.m !== m || segCache.mg !== mg || segCache.model !== model) segCache = { m, mg, model, segs: Mp4Split.segments(model, m, mg) };
    return segCache.segs;
  };
  const range = p => {
    const from = Math.max(1, Math.floor(Number($('#epFrom').value) || 1)), toRaw = Math.floor(Number($('#epTo').value) || 0);
    const to = toRaw ? Math.min(toRaw, p.length) : p.length; return [from, to];
  };
  function refresh() {
    const p = plan(), [from, to] = range(p), n = Math.max(0, to - from + 1);
    $('#epChips').querySelectorAll('.ep-chip').forEach(b => b.classList.toggle('on', Number(b.dataset.m) === Number($('#epMin').value)));
    if (!parsing && model) $('#epPlan').innerHTML = `ကြာချိန် <b>${clock(model.duration)}</b> ÷ <b>${minutes()} မိနစ်</b> = စုစုပေါင်း <b>${p.length} အပိုင်း</b>${n !== p.length ? ` · အခု ဖြတ်မည့်ဟာ <b>EP${pad(from, 2)} – EP${pad(to, 2)}</b> (${n} ခု)` : ''}`;
    $('#epGo').disabled = running || parsing || !model || !n;
  }

  // ---------- file ----------
  async function setFile(f) {
    if (!f || running) return;
    if (objUrl) URL.revokeObjectURL(objUrl);
    file = f; model = null; segCache = null; $('#epList').innerHTML = ''; $('#epProg').hidden = true;
    objUrl = URL.createObjectURL(f);
    releasePreview();
    $('#epDrop').hidden = true; $('#epPreview').hidden = false;
    $('#epName').textContent = f.name; $('#epSize').textContent = f.size >= 1073741824 ? (f.size / 1073741824).toFixed(2) + ' GB' : (f.size / 1048576).toFixed(0) + ' MB';
    $('#epDur').textContent = '...';
    if (!$('#epTitle').value.trim()) $('#epTitle').value = f.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
    parsing = true; $('#epPlan').textContent = 'Video ဖိုင်ကို စစ်နေသည်...'; refresh();
    try { model = await Mp4Split.parse(f); $('#epDur').textContent = clock(model.duration); }
    catch (e) { $('#epDur').textContent = 'မဖတ်နိုင်'; $('#epPlan').innerHTML = '<b style="color:#dc2626">' + esc(msg(e)) + '</b>'; }
    parsing = false; refresh();
    if (file === f) restorePreview();
  }
  $('#epDrop').addEventListener('click', () => $('#epFile').click());
  $('#epDrop').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') $('#epFile').click(); });
  $('#epChange').addEventListener('click', () => { if (!running) $('#epFile').click(); });
  const onPick = async e => {
    const f = e.target.files[0]; e.target.value = '';
    await setFile(f);
    const want = pendingRun && Date.now() - pendingRun < 120000; pendingRun = 0;
    if (f && want && model && !running) run(); // the file had become unreadable and was re-picked: continue the cut straight away
  };
  ['#epFile', '#epFile2'].forEach(sel => { $(sel).addEventListener('change', onPick); $(sel).addEventListener('cancel', () => { pendingRun = 0; }); });
  $('#epPickFiles').addEventListener('click', () => { if (!running) $('#epFile2').click(); });
  $('#epChips').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b) { $('#epMin').value = b.dataset.m; refresh(); } });
  ['#epMin', '#epFrom', '#epTo'].forEach(s => $(s).addEventListener('input', refresh));
  $('#epMerge').addEventListener('change', refresh);

  // ---------- cutting ----------
  const save = (blob, name) => { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(u); }, 45000); };
  // Download button on every row (also in auto mode) so a failed episode can be saved again by hand.
  // The data is copied into memory when the button is pressed, then handed to the browser's downloader.
  const addDl = (row, blob, name) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Download'; b.style.minHeight = '30px';
    b.onclick = async () => {
      if (b.disabled) return; b.disabled = true; b.textContent = '...';
      try { save(await Mp4Split.materialize(blob), name); rowState(row, 'ok', '✓ ' + (blob.size / 1048576).toFixed(0) + ' MB'); }
      catch (e) { rowState(row, 'err', '✗ ' + (notReadable(e) ? 'ဖိုင်ဖတ်မရ' + where(e) : msg(e))); if (notReadable(e)) { $('#epProg').hidden = false; $('#epStatus').textContent = READ_HINT + '\n(' + e.name + ': ' + msg(e) + where(e) + ')'; } }
      b.disabled = false; b.textContent = 'Download';
    };
    row.appendChild(b);
  };
  const addRow = text => { const d = document.createElement('div'); d.className = 'ep-item'; d.innerHTML = `<span>${esc(text)}</span><em>...</em>`; $('#epList').appendChild(d); $('#epList').scrollTop = 1e9; return d; };
  const rowState = (d, cls, t) => { d.className = 'ep-item ' + cls; d.querySelector('em').textContent = t; };
  const tick = () => new Promise(r => setTimeout(r, 30));

  async function run() {
    if (running || !file || !model) return;
    pendingRun = 0; releasePreview();
    running = true; stopFlag = false; $('#epStop').disabled = false; $('#epList').innerHTML = ''; $('#epProg').hidden = false; $('#epBar').style.width = '0';
    refresh();
    const say = t => { $('#epStatus').textContent = t; };
    const segs = plan(), [from, to] = range(segs), total = to - from + 1;
    const title = ($('#epTitle').value.trim() || 'Episode').replace(/[\\/:*?"<>|]+/g, '_'), auto = $('#epAuto').checked, w = segs.length > 99 ? 3 : 2;
    let ok = 0, lost = false, lostInfo = '';
    say('Video ဖိုင်ကို ဖတ်လို့ရမရ စစ်နေသည်...');
    const pr = await probeFile(file);
    if (pr.bad) {
      say(READ_HINT + '\nစစ်ချက်: ' + pr.line + '\n(ဖိုင်ရွေးစာမျက်နှာ ပွင့်လာရင် Video ကို ပြန်ရွေးပါ — ရွေးပြီးတာနဲ့ အလိုအလျောက် ဆက်ဖြတ်ပေးပါမယ်)');
      running = false; $('#epStop').disabled = true; refresh();
      pendingRun = Date.now(); try { $('#epFile').click(); } catch (e) { pendingRun = 0; }
      return;
    }
    for (let i = from; i <= to && !stopFlag; i++) {
      const s = segs[i - 1], name = title + '_EP' + pad(i, w) + '.mp4', row = addRow(name + ' (' + clock(s.start) + ' → ' + clock(s.end) + ')');
      say('EP' + pad(i, w) + ' ဖြတ်နေသည်... (' + (i - from + 1) + '/' + total + ')');
      await tick();
      let blob = null;
      try {
        blob = Mp4Split.cut(model, file, s);
        if (auto) {
          say('EP' + pad(i, w) + ' ဖုန်းထဲ သိမ်းနေသည်... (' + (i - from + 1) + '/' + total + ')');
          const mem = await Mp4Split.materialize(blob, () => stopFlag);
          save(mem, name);
          await new Promise(r => setTimeout(r, Math.max(1500, Math.round(mem.size / 1048576) * 40)));
        }
        rowState(row, 'ok', '✓ ' + (blob.size / 1048576).toFixed(0) + ' MB');
        addDl(row, blob, name);
        ok++;
      } catch (e) {
        rowState(row, 'err', '✗ ' + (notReadable(e) ? 'ဖိုင်ဖတ်မရ' + where(e) : msg(e))); if (blob) addDl(row, blob, name);
        if (notReadable(e)) { lost = true; stopFlag = true; lostInfo = '\n(' + e.name + ': ' + msg(e) + where(e) + (blob ? ' · EP ' + (blob.size / 1048576).toFixed(0) + ' MB' : '') + ')\nပြန်ရွေးလည်း မရသေးရင် Minutes ကို လျှော့ကြည့်ပါ (ဥပမာ 5 – 10 မိနစ်) — အပိုင်းကြီးလေ ဖုန်း memory ပိုသုံးပါတယ်။'; }
      }
      $('#epBar').style.width = Math.round((i - from + 1) / total * 100) + '%';
    }
    say(lost ? READ_HINT + lostInfo : stopFlag ? 'ရပ်လိုက်ပါပြီ — ' + ok + ' ပိုင်း ပြီးခဲ့သည်' : 'ပြီးပါပြီ ✓ ' + ok + ' ပိုင်း' + (auto ? ' (Download folder ထဲ ကြည့်ပါ — မရောက်ရင် အပိုင်းတစ်ခုချင်း Download ခလုတ်နှိပ်ပါ)' : ''));
    running = false; $('#epStop').disabled = true; refresh(); restorePreview();
  }
  $('#epGo').addEventListener('click', run);
  $('#epStop').addEventListener('click', () => { stopFlag = true; $('#epStatus').textContent = 'ရပ်နေသည်...'; });
  refresh();
})();
