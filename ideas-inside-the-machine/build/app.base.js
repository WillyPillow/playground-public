(() => {
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const SVGNS = 'http://www.w3.org/2000/svg';
function h(tag, props = {}, kids = []) {
  const e = document.createElement(tag);
  for (const k in props) {
    const v = props[k];
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const c of [].concat(kids)) if (c != null) e.append(c);
  return e;
}
function s(tag, attrs = {}, text) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pct = p => p >= 0.995 ? '>99%' : p < 0.005 ? '<1%' : Math.round(p * 100) + '%';
const cleanWord = t => (t || '').trim().toLowerCase();
function b64(str) {
  const bin = atob(str), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
const f32 = str => { const b = b64(str); return new Float32Array(b.buffer, 0, b.length >> 2); };

/* ---------- theme ---------- */
const T = { rgb: {} };
const KEYS = ['paper', 'panel', 'panel-2', 'ink', 'ink-2', 'line', 'line-2', 'accent', 'model', 'you', 'pos', 'neg', 'mid', 'grid', 'axis'];
function toRgb(hex) {
  hex = hex.replace('#', '');
  if (hex.length === 3) hex = [...hex].map(c => c + c).join('');
  const n = parseInt(hex, 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of KEYS) { T[k] = cs.getPropertyValue('--' + k).trim(); T.rgb[k] = toRgb(T[k]); }
}
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css3 = c => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
const diverge = t => t >= 0 ? mix(T.rgb.mid, T.rgb.pos, t) : mix(T.rgb.mid, T.rgb.neg, -t);

const redraw = new Set();
function redrawAll() {
  readTheme();
  redraw.forEach(f => { try { f(); } catch (e) { console.error(e); } });
}
let rzTimer;
addEventListener('resize', () => { clearTimeout(rzTimer); rzTimer = setTimeout(redrawAll, 120); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redrawAll);
new MutationObserver(redrawAll).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

function fit(cv, hCss) {
  if (hCss) cv.style.height = hCss + 'px';
  const w = cv.clientWidth || 300, hh = hCss || cv.clientHeight || 20;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.max(1, Math.round(w * dpr));
  cv.height = Math.max(1, Math.round(hh * dpr));
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h: hh };
}

/* A word's numbers as a strip of cells. vals are components of a unit vector. */
function drawCode(cv, vals, order) {
  const { ctx, w, h: hh } = fit(cv);
  const n = order ? order.length : vals.length, cw = w / n;
  for (let k = 0; k < n; k++) {
    const v = vals[order ? order[k] : k];
    ctx.fillStyle = css3(diverge(clamp(v / 0.14, -1, 1)));
    const x0 = Math.floor(k * cw), x1 = Math.floor((k + 1) * cw);
    ctx.fillRect(x0, 0, Math.max(1, x1 - x0), hh);
  }
}

/* ---------- hero: the stored numbers for "ideas" ---------- */
const HERO = [-7,-23,-29,-7,18,7,-3,-14,19,-95,21,0,-2,19,5,-9,24,3,7,36,9,38,5,3,8,-13,20,23,16,7,-3,4,-7,-1,-46,18,23,5,11,-11,6,0,3,-4,1,14,-9,26,-14,12,37,-20,24,-24,2,12,-8,16,-7,23,29,-16,-5,-1,-13,13,11,-1,-22,15,-4,-24,19,13,9,-13,3,11,-5,-5,-21,-8,31,-1,-2,20,28,17,18,9,-2,-3,-18,8,8,-38,5,4,14,-39,-19,-11,2,19,-10,-3,-36,1,-10,-9,15,-25,4,23,6,-8,-19,18,-2,-26,31,-3,-24,17,-8,-8,-9,19,-16,-17,8,-24,-7,-10,-25,-10,15,-7,-13,4,-4,-11,-3,-11,-2,23,-3,-9,-18,-13,-1,26,14,-7,-14,-14,3,19,-5,-17,-6,2,6,-1,11,-12,-19,13,3,-7,12,-37,-33,-25,15,-4,-2,-6,-4,-12,6,-16,9,8,2,29,-13,-20,15,-38,4,15,5,-1,-42,-5,-21,-6,-22,10,1,-27,-4,13,7,-28,17,33,2,24,-16,-16,28,15,-16,25,10,14,23,7,-11,21,-12,13,10,3,17,12,26,6,-27,7,-1,5,16,18,-9,-30,-42,14,-10,11,6,9,-45,-22,-22,19,-8,25,-7,-29,14,13,6,22,25,-8,-28,23,9,-31,-6,-34,6,-12,-31,12,-9,4,-8,-10,30,2,5,13,-70,-17,48,-39,-2,-21,4,7,17,-3,13,14,-6,-11,-14,-18,7,45,13,-11,1,-25,1,5];
const heroVals = Float32Array.from(HERO, q => q / 127 * 0.3977);
let primerVals = heroVals;
function drawHero() {
  drawCode($('#hero-code'), heroVals);
  const box = $('#pf-cells');
  box.textContent = '';
  for (let k = 0; k < 9; k++) box.append(h('i', { style: `background:${css3(diverge(clamp(primerVals[k] / 0.14, -1, 1)))}` }));
}
redraw.add(drawHero);

/* =====================================================================
   EXHIBIT 1: word vectors
   ===================================================================== */
const W = {};
function unit(i) {
  const v = new Float32Array(300), o = i * 300, n = W.norm[i];
  for (let k = 0; k < 300; k++) v[k] = W.q[o + k] / n;
  return v;
}
function sims(v) {
  let vn = 0;
  for (let k = 0; k < 300; k++) vn += v[k] * v[k];
  vn = Math.sqrt(vn) || 1;
  const out = new Float32Array(W.n), q = W.q;
  for (let i = 0, o = 0; i < W.n; i++, o += 300) {
    let d = 0;
    for (let k = 0; k < 300; k++) d += q[o + k] * v[k];
    out[i] = d / (W.norm[i] * vn);
  }
  return out;
}
function topK(sv, k, excl) {
  const best = [];
  for (let i = 0; i < sv.length; i++) {
    if (excl && excl.has(i)) continue;
    const x = sv[i];
    if (best.length < k || x > best[best.length - 1][1]) {
      let j = best.length;
      while (j > 0 && best[j - 1][1] < x) j--;
      best.splice(j, 0, [i, x]);
      if (best.length > k) best.pop();
    }
  }
  return best;
}
const dot = (a, b) => { let d = 0; for (let k = 0; k < a.length; k++) d += a[k] * b[k]; return d; };
const unknownMsg = w => `\u201c${w}\u201d isn\u2019t among the 10,000 words loaded here. Try a common single word, such as river or doctor.`;

function wordsInit(d) {
  W.words = d.words; W.n = d.n;
  W.idx = new Map(d.words.map((w, i) => [w, i]));
  const bytes = b64(d.vecs);
  W.q = new Int8Array(bytes.buffer);
  W.norm = new Float32Array(W.n);
  for (let i = 0, o = 0; i < W.n; i++, o += 300) {
    let ss = 0;
    for (let k = 0; k < 300; k++) ss += W.q[o + k] * W.q[o + k];
    W.norm[i] = Math.sqrt(ss) || 1;
  }
  W.map = d.map; W.rulers = d.rulers; W.analogies = d.analogies;
  primerVals = unit(W.idx.get('cat'));
  drawHero();
  initLookup(); initMap(); initRulers(); initArith();
}

/* ----- 1A lookup ----- */
const CONTRAST = ['democracy', 'piano', 'tuesday', 'banana', 'engine', 'river', 'lawyer', 'purple', 'football', 'winter'];
const LK = { rows: [] };
function lookup(word) {
  const w = cleanWord(word), msg = $('#lk-msg');
  if (!W.idx.has(w)) { msg.textContent = w ? unknownMsg(w) : 'Type a word first.'; return; }
  msg.textContent = '';
  $('#lk-word').value = w;
  const i = W.idx.get(w), v = unit(i), sv = sims(v);
  const nb = topK(sv, 6, new Set([i]));
  let c = -1, best = 9;
  for (const cw of CONTRAST) {
    const j = W.idx.get(cw);
    if (j == null || j === i) continue;
    if (Math.abs(sv[j]) < best) { best = Math.abs(sv[j]); c = j; }
  }
  LK.order = Array.from({ length: 300 }, (_, k) => k).sort((a, b) => v[b] - v[a]);
  const box = $('#lk-codes');
  box.textContent = '';
  box.append(h('div', { class: 'h', text: 'word' }), h('div', { class: 'h', text: 'its 300 numbers' }), h('div', { class: 'h', style: 'text-align:right', text: 'similarity' }));
  LK.rows = [];
  const addRow = (j, sim, isQ) => {
    const cv = h('canvas', { role: 'img', 'aria-label': `The 300 numbers for ${W.words[j]}` });
    box.append(h('div', { class: 'w' + (isQ ? ' q' : ''), text: W.words[j] }), cv, h('div', { class: 's', text: isQ ? '' : sim.toFixed(2) }));
    LK.rows.push([cv, unit(j)]);
  };
  addRow(i, 1, true);
  box.append(h('div', { class: 'sep', text: 'The six words with the most similar numbers, out of 10,000' }));
  nb.forEach(([j, x]) => addRow(j, x));
  if (c >= 0) { box.append(h('div', { class: 'sep', text: 'For contrast, an unrelated word' })); addRow(c, sv[c]); }
  drawLookup();
}
function drawLookup() { LK.rows.forEach(([cv, v]) => drawCode(cv, v, LK.order)); }
function initLookup() {
  $('#lk-form').addEventListener('submit', e => { e.preventDefault(); lookup($('#lk-word').value); });
  $$('[data-lk]').forEach(b => b.addEventListener('click', () => lookup(b.dataset.lk)));
  redraw.add(drawLookup);
  lookup($('#lk-word').value || 'cat');
}

/* ----- 1B map ----- */
const MP = { active: -1 };
function initMap() {
  const pts = W.map.map(p => ({ w: p.w, x: p.x, y: p.y, i: W.idx.get(p.w) }));
  const vecs = pts.map(p => unit(p.i));
  pts.forEach((p, a) => {
    const sc = pts.map((_, b) => [b, a === b ? -2 : dot(vecs[a], vecs[b])]).sort((u, v) => v[1] - u[1]);
    p.nb = sc.slice(0, 5).map(u => u[0]);
  });
  MP.pts = pts;
  const cv = $('#map-cv');
  const pick = e => {
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = -1, bd = 34 * 34;
    pts.forEach((p, k) => { const d = (p.px - mx) ** 2 + (p.py - my) ** 2; if (d < bd) { bd = d; best = k; } });
    if (best >= 0 && best !== MP.active) setMapActive(best);
  };
  cv.addEventListener('pointermove', pick);
  cv.addEventListener('pointerdown', pick);
  redraw.add(drawMap);
  setMapActive(Math.max(0, pts.findIndex(p => p.w === 'piano')));
}
function setMapActive(k) {
  MP.active = k;
  const p = MP.pts[k], near = topK(sims(unit(p.i)), 6, new Set([p.i]));
  const out = $('#map-read');
  out.textContent = '';
  out.append(h('span', { class: 'tok', text: p.w }), ' sits nearest to ');
  near.forEach(([j], n) => out.append(h('span', { class: 'tok', text: W.words[j] }), n < near.length - 1 ? ' ' : ''));
  out.append(' when all 300 numbers are compared across all 10,000 words.');
  drawMap();
}
function drawMap() {
  if (!MP.pts) return;
  const cv = $('#map-cv');
  const w0 = cv.clientWidth || 600;
  const { ctx, w, h: hh } = fit(cv, Math.round(clamp(w0 * (w0 > 700 ? 0.56 : 0.95), 340, 600)));
  const mx = 26, my = 18;
  MP.pts.forEach(p => { p.px = mx + p.x * (w - 2 * mx - 30); p.py = my + p.y * (hh - 2 * my); });
  const a = MP.pts[MP.active], hot = new Set(a ? [MP.active, ...a.nb] : []);
  ctx.clearRect(0, 0, w, hh);
  if (a) {
    ctx.strokeStyle = T.model; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.7;
    a.nb.forEach(k => { const b = MP.pts[k]; ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke(); });
    ctx.globalAlpha = 1;
  }
  MP.pts.forEach((p, k) => {
    if (hot.has(k)) return;
    ctx.fillStyle = T['ink-2']; ctx.globalAlpha = 0.75;
    ctx.beginPath(); ctx.arc(p.px, p.py, 2.6, 0, 7); ctx.fill();
  });
  ctx.globalAlpha = 1;
  hot.forEach(k => {
    const p = MP.pts[k];
    ctx.fillStyle = T.panel; ctx.beginPath(); ctx.arc(p.px, p.py, k === MP.active ? 7.5 : 6, 0, 7); ctx.fill();
    ctx.fillStyle = T.model; ctx.beginPath(); ctx.arc(p.px, p.py, k === MP.active ? 5.5 : 4, 0, 7); ctx.fill();
  });
  // labels: highlighted first, then the rest wherever they fit
  const placed = MP.pts.map(p => [p.px - 3, p.py - 3, 6, 6]);
  const tryLabel = (p, bold) => {
    ctx.font = `${bold ? '600 ' : ''}${bold ? 13 : 11.5}px system-ui,-apple-system,"Segoe UI",sans-serif`;
    const tw = ctx.measureText(p.w).width, th = bold ? 15 : 13;
    const opts = [[p.px + 7, p.py - th / 2], [p.px - 7 - tw, p.py - th / 2], [p.px - tw / 2, p.py - th - 6], [p.px - tw / 2, p.py + 7]];
    for (const [x, y] of opts) {
      if (x < 2 || x + tw > w - 2 || y < 1 || y + th > hh - 1) continue;
      if (placed.some(r => x < r[0] + r[2] + 3 && x + tw + 3 > r[0] && y < r[1] + r[3] + 1 && y + th + 1 > r[1])) continue;
      placed.push([x, y, tw, th]);
      if (bold) { ctx.lineWidth = 3.5; ctx.strokeStyle = T.panel; ctx.lineJoin = 'round'; ctx.strokeText(p.w, x, y + th - 3.5); }
      ctx.fillStyle = bold ? T.ink : T['ink-2'];
      ctx.fillText(p.w, x, y + th - 3.5);
      return true;
    }
    return false;
  };
  if (a) tryLabel(a, true);
  hot.forEach(k => { if (k !== MP.active) tryLabel(MP.pts[k], true); });
  MP.pts.forEach((p, k) => { if (!hot.has(k)) tryLabel(p, false); });
}

/* ----- 1C rulers ----- */
const RU = {};
const RULER_NOTES = {
  temp: 'The model never saw a thermometer or a map. It worked this order out from the way people write about these places.',
  price: 'No price tags were involved. It is not perfect: champagne lands right beside the hamburger.',
  size: 'It gets the broad order and fumbles details. The giraffe comes out middling, and the ant ends up larger than the cat.',
  danger: 'Kittens at one end, scorpions at the other. Now look for the lion. The model gets that one wrong.',
  gender: 'This scale is here on purpose. The model learned from text that people wrote, and it picked up their stereotypes along with everything else.'
};
const RULER_KEEP = { price: ['champagne', 'hamburger'], size: ['giraffe', 'ant', 'cat'], danger: ['lion', 'kitten', 'scorpion'] };
function meanUnit(ws) {
  const m = new Float32Array(300);
  ws.forEach(w => { const v = unit(W.idx.get(w)); for (let k = 0; k < 300; k++) m[k] += v[k] / ws.length; });
  return m;
}
function setRuler(cfg) {
  const neg = meanUnit(cfg.neg), pos = meanUnit(cfg.pos), ax = new Float32Array(300);
  let n = 0;
  for (let k = 0; k < 300; k++) { ax[k] = pos[k] - neg[k]; n += ax[k] * ax[k]; }
  n = Math.sqrt(n) || 1;
  for (let k = 0; k < 300; k++) ax[k] /= n;
  RU.state = { ...cfg, items: cfg.items.map(w => ({ w, s: dot(unit(W.idx.get(w)), ax) })) };
  const list = a => a.map(x => `\u201c${x}\u201d`).join(', ');
  const how = cfg.pos.length > 1
    ? `This direction is the average of ${list(cfg.pos)} minus the average of ${list(cfg.neg)}. `
    : `This direction is ${list(cfg.pos)} minus ${list(cfg.neg)}. `;
  $('#ruler-note').textContent = how + (cfg.note || '');
  $$('#ruler-presets .chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === cfg.id)));
  drawRuler();
}
function drawRuler() {
  const st = RU.state;
  if (!st) return;
  const svg = $('#ruler-svg'), Wd = $('#ruler-box').clientWidth || 600;
  // fresh copies every time: the label rows are worked out per drawing, and a redraw must not reuse the rows of the last one
  let items = st.items.map(it => ({ w: it.w, s: it.s })).sort((a, b) => a.s - b.s);
  const maxN = Math.max(12, Math.floor(Wd / 19));
  if (items.length > maxN) {
    const keep = new Set(RULER_KEEP[st.id] || []), pickd = new Set();
    for (let i = 0; i < maxN; i++) pickd.add(items[Math.round(i * (items.length - 1) / (maxN - 1))]);
    items = items.filter(it => pickd.has(it) || keep.has(it.w));
  }
  const mctx = (RU.mc || (RU.mc = document.createElement('canvas'))).getContext('2d');
  mctx.font = '12.5px system-ui,-apple-system,"Segoe UI",sans-serif';
  const m = 16, lo = items[0].s, hi = items[items.length - 1].s;
  const X = v => m + (v - lo) / ((hi - lo) || 1) * (Wd - 2 * m);
  const rows = { up: [], down: [] }, rowH = 19;
  items.forEach((it, k) => {
    it.tw = mctx.measureText(it.w).width;
    it.cx = X(it.s);
    it.lx = clamp(it.cx - it.tw / 2, 1, Wd - it.tw - 1);
    const sides = k % 2 ? ['down', 'up'] : ['up', 'down'];
    for (let r = 0; r < 40 && it.side == null; r++) {
      for (const sd of sides) {
        if ((rows[sd][r] == null ? -99 : rows[sd][r]) + 7 <= it.lx) { rows[sd][r] = it.lx + it.tw; it.side = sd; it.row = r; break; }
      }
    }
  });
  const nUp = rows.up.length, nDown = rows.down.length;
  const yAxis = 10 + nUp * rowH + 12, H = yAxis + 12 + nDown * rowH + 30;
  svg.setAttribute('width', Wd); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${Wd} ${H}`);
  svg.textContent = '';
  const font = 'font-family:system-ui,-apple-system,"Segoe UI",sans-serif';
  svg.append(s('line', { x1: m, x2: Wd - m, y1: yAxis, y2: yAxis, stroke: 'var(--axis)', 'stroke-width': 1.5 }));
  items.forEach(it => {
    const ty = it.side === 'up' ? yAxis - 12 - it.row * rowH : yAxis + 22 + it.row * rowH;
    svg.append(s('line', { x1: it.cx, x2: it.cx, y1: yAxis, y2: it.side === 'up' ? ty + 3 : ty - 11, stroke: 'var(--grid)', 'stroke-width': 1 }));
  });
  items.forEach(it => {
    const ty = it.side === 'up' ? yAxis - 12 - it.row * rowH : yAxis + 22 + it.row * rowH;
    const g = s('g');
    g.append(s('title', {}, `${it.w}: ${it.s >= 0 ? '+' : ''}${it.s.toFixed(3)} along this direction`));
    g.append(s('circle', { cx: it.cx, cy: yAxis, r: 4.5, fill: 'var(--model)', stroke: 'var(--panel)', 'stroke-width': 2 }));
    g.append(s('text', { x: it.lx, y: ty, style: font + ';font-size:12.5px', fill: 'var(--ink)' }, it.w));
    svg.append(g);
  });
  const ly = H - 6, lab = font + ';font-size:12.5px;font-weight:700';
  svg.append(s('text', { x: m, y: ly, style: lab, fill: 'var(--ink-2)' }, '\u2190 ' + st.negLabel));
  svg.append(s('text', { x: Wd - m, y: ly, 'text-anchor': 'end', style: lab, fill: 'var(--ink-2)' }, st.posLabel + ' \u2192'));
}
function initRulers() {
  const box = $('#ruler-presets');
  W.rulers.forEach(r => {
    r.note = RULER_NOTES[r.id];
    box.append(h('button', { class: 'chip', type: 'button', 'data-id': r.id, 'aria-pressed': 'false', text: r.title, onclick: () => { $('#ruler-msg').textContent = ''; setRuler(r); } }));
  });
  $('#ruler-form').addEventListener('submit', e => {
    e.preventDefault();
    const a = cleanWord($('#ruler-a').value), b = cleanWord($('#ruler-b').value), msg = $('#ruler-msg');
    const bad = [a, b].find(x => !W.idx.has(x));
    if (bad !== undefined) { msg.textContent = bad ? unknownMsg(bad) : 'Fill in both ends of the scale.'; return; }
    if (a === b) { msg.textContent = 'The two ends need to be different words.'; return; }
    msg.textContent = '';
    const base = W.rulers.find(r => r.id === $('#ruler-set').value);
    setRuler({ id: 'own', items: base.items, neg: [a], pos: [b], negLabel: a, posLabel: b, note: 'Your own scale. Some qualities come through clearly and others turn to mush, depending on how people write about them.' });
  });
  redraw.add(drawRuler);
  setRuler(W.rulers[0]);
}

/* ----- 1D arithmetic ----- */
const AR = {};
function arith(a, b, c) {
  const msg = $('#ar-msg');
  [a, b, c] = [a, b, c].map(cleanWord);
  const bad = [a, b, c].find(x => !W.idx.has(x));
  if (bad !== undefined) { msg.textContent = bad ? unknownMsg(bad) : 'Fill in all three words.'; return; }
  msg.textContent = '';
  $('#ar-a').value = a; $('#ar-b').value = b; $('#ar-c').value = c;
  const ia = W.idx.get(a), ib = W.idx.get(b), ic = W.idx.get(c);
  const A = unit(ia), B = unit(ib), C = unit(ic), R = new Float32Array(300);
  for (let k = 0; k < 300; k++) R[k] = A[k] - B[k] + C[k];
  const top = topK(sims(R), 5, new Set([ia, ib, ic]));
  $('#ar-res').textContent = W.words[top[0][0]];
  const box = $('#ar-ranks');
  box.textContent = '';
  top.forEach(([j, x]) => box.append(h('span', { text: W.words[j] }), h('span', { class: 'bar' }, h('i', { style: `width:${clamp(x, 0, 1) * 100}%` })), h('span', { class: 'v', text: x.toFixed(2) })));
  const res = W.words[top[0][0]];
  $('#ar-note').textContent = (c === 'apple' && b === 'grape')
    ? 'A miss, and a telling one. This model learned from news, where Apple is nearly always the company. Its idea of the word is whatever the text made it.'
    : 'The three words you typed are left out of the search. The number beside each word is its similarity to the result.';
  $$('#ar-presets .chip').forEach(p => p.setAttribute('aria-pressed', String(p.dataset.k === [a, b, c].join(' '))));
  AR.state = { a, b, c, res, A, B, C, D: unit(top[0][0]) };
  drawArith();
}
function drawArith() {
  const st = AR.state;
  if (!st) return;
  const svg = $('#arith-svg');
  svg.textContent = '';
  const sub = (u, v) => u.map((x, k) => x - v[k]);
  const AB = sub(st.A, st.B), CB = sub(st.C, st.B), DB = sub(st.D, st.B);
  const la = Math.sqrt(dot(AB, AB)) || 1, e1 = AB.map(x => x / la);
  const c1 = dot(CB, e1), perp = CB.map((x, k) => x - c1 * e1[k]);
  const lp = Math.sqrt(dot(perp, perp)) || 1, e2 = perp.map(x => x / lp);
  const P = { B: [0, 0], A: [la, 0], C: [c1, lp], T: [la + c1, lp], D: [dot(DB, e1), dot(DB, e2)] };
  const xs = Object.values(P).map(p => p[0]), ys = Object.values(P).map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const VW = 420, VH = 300, padX = 62, padT = 34, padB = 34;
  const sc = Math.min((VW - 2 * padX) / ((x1 - x0) || 1), (VH - padT - padB) / ((y1 - y0) || 1));
  const ox = (VW - (x1 - x0) * sc) / 2 - x0 * sc, oy = VH - padB - ((VH - padT - padB) - (y1 - y0) * sc) / 2 + y0 * sc;
  const px = p => [ox + p[0] * sc, oy - p[1] * sc];
  const defs = s('defs'), mk = s('marker', { id: 'ar-head', viewBox: '0 0 10 10', refX: 8.5, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
  mk.append(s('path', { d: 'M0,0 L10,5 L0,10 z', fill: 'var(--ink-2)' }));
  defs.append(mk); svg.append(defs);
  const seg = (p, q, attrs) => { const [ax, ay] = px(p), [bx, by] = px(q); svg.append(s('line', { x1: ax, y1: ay, x2: bx, y2: by, ...attrs })); };
  seg(P.B, P.C, { stroke: 'var(--grid)', 'stroke-width': 1.5 });
  seg(P.A, P.T, { stroke: 'var(--grid)', 'stroke-width': 1.5 });
  const shorten = (p, q, d) => { const [ax, ay] = px(p), [bx, by] = px(q), L = Math.hypot(bx - ax, by - ay) || 1, t0 = d / L, t1 = 1 - d / L; return [[ax + (bx - ax) * t0, ay + (by - ay) * t0], [ax + (bx - ax) * t1, ay + (by - ay) * t1]]; };
  [[P.B, P.A], [P.C, P.T]].forEach(([p, q]) => {
    const [u, v] = shorten(p, q, 9);
    svg.append(s('line', { x1: u[0], y1: u[1], x2: v[0], y2: v[1], stroke: 'var(--ink-2)', 'stroke-width': 1.8, 'marker-end': 'url(#ar-head)' }));
  });
  const font = 'font-family:ui-monospace,"IBM Plex Mono",Menlo,monospace;font-size:13px';
  const label = (p, text, dy, bold) => { const [x, y] = px(p); svg.append(s('text', { x, y: y + dy, 'text-anchor': 'middle', style: font + (bold ? ';font-weight:600' : ''), fill: 'var(--ink)' }, text)); };
  const dotAt = (p, attrs) => { const [x, y] = px(p); svg.append(s('circle', { cx: x, cy: y, r: 5, ...attrs })); };
  dotAt(P.T, { fill: 'var(--panel)', stroke: 'var(--model)', 'stroke-width': 2, r: 8 });
  dotAt(P.B, { fill: 'var(--ink)' }); label(P.B, st.b, 20);
  dotAt(P.A, { fill: 'var(--ink)' }); label(P.A, st.a, 20);
  dotAt(P.C, { fill: 'var(--ink)' }); label(P.C, st.c, -12);
  dotAt(P.D, { fill: 'var(--model)', stroke: 'var(--panel)', 'stroke-width': 2, r: 6 });
  const [dx, dy] = px(P.D), [tx, ty] = px(P.T);
  label(P.D, st.res, dy <= ty ? -13 : 21, true);
  svg.setAttribute('aria-label', `${st.a} minus ${st.b} plus ${st.c} lands nearest to ${st.res}.`);
}
function initArith() {
  const box = $('#ar-presets');
  W.analogies.forEach(([a, b, c]) => box.append(h('button', { class: 'chip mono', type: 'button', 'data-k': [a, b, c].join(' '), 'aria-pressed': 'false', text: `${a} \u2212 ${b} + ${c}`, onclick: () => arith(a, b, c) })));
  $('#ar-form').addEventListener('submit', e => { e.preventDefault(); arith($('#ar-a').value, $('#ar-b').value, $('#ar-c').value); });
  arith('king', 'man', 'woman');
}

/* =====================================================================
   EXHIBIT 2: doodle network
   ===================================================================== */
const V = { strokes: [], muted: new Set(), sampleIx: {} };
const G = 28, PAD = 560;

/* Same arithmetic as the training-time rasteriser: fit the drawing in a 22px box, ink = clamp(1.25 - distance to nearest stroke). */
function rasterize(strokes, minExtent) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  const segs = [];
  for (const [xs, ys] of strokes) {
    for (let i = 0; i < xs.length; i++) {
      if (xs[i] < minx) minx = xs[i]; if (xs[i] > maxx) maxx = xs[i];
      if (ys[i] < miny) miny = ys[i]; if (ys[i] > maxy) maxy = ys[i];
    }
    if (xs.length === 1) segs.push(xs[0], ys[0], xs[0], ys[0]);
    for (let i = 0; i + 1 < xs.length; i++) segs.push(xs[i], ys[i], xs[i + 1], ys[i + 1]);
  }
  if (!segs.length) return null;
  const sc = 22 / Math.max(maxx - minx, maxy - miny, minExtent || 1e-6);
  const ox = G / 2 - (minx + maxx) / 2 * sc, oy = G / 2 - (miny + maxy) / 2 * sc;
  const n = segs.length / 4, S = new Float32Array(n * 5);
  for (let k = 0; k < n; k++) {
    const x1 = segs[4 * k] * sc + ox, y1 = segs[4 * k + 1] * sc + oy, x2 = segs[4 * k + 2] * sc + ox, y2 = segs[4 * k + 3] * sc + oy;
    S[5 * k] = x1; S[5 * k + 1] = y1; S[5 * k + 2] = x2 - x1; S[5 * k + 3] = y2 - y1; S[5 * k + 4] = (x2 - x1) ** 2 + (y2 - y1) ** 2;
  }
  const out = new Float32Array(G * G);
  for (let py = 0; py < G; py++) for (let px = 0; px < G; px++) {
    const cx = px + 0.5, cy = py + 0.5;
    let best = Infinity;
    for (let k = 0; k < n; k++) {
      const wx = cx - S[5 * k], wy = cy - S[5 * k + 1], vx = S[5 * k + 2], vy = S[5 * k + 3], L2 = S[5 * k + 4];
      const t = L2 > 0 ? clamp((wx * vx + wy * vy) / L2, 0, 1) : 0;
      const ex = wx - t * vx, ey = wy - t * vy, d2 = ex * ex + ey * ey;
      if (d2 < best) best = d2;
    }
    out[py * G + px] = clamp(1.25 - Math.sqrt(best), 0, 1);
  }
  return out;
}
function conv(inp, Cin, H, Wd, w, b, Cout, K) {
  const pad = (K - 1) >> 1, out = new Float32Array(Cout * H * Wd);
  for (let o = 0; o < Cout; o++) for (let y = 0; y < H; y++) for (let x = 0; x < Wd; x++) {
    let acc = b[o];
    for (let i = 0; i < Cin; i++) for (let ky = 0; ky < K; ky++) {
      const yy = y + ky - pad;
      if (yy < 0 || yy >= H) continue;
      const wo = ((o * Cin + i) * K + ky) * K, io = (i * H + yy) * Wd;
      for (let kx = 0; kx < K; kx++) {
        const xx = x + kx - pad;
        if (xx >= 0 && xx < Wd) acc += inp[io + xx] * w[wo + kx];
      }
    }
    out[(o * H + y) * Wd + x] = acc > 0 ? acc : 0;
  }
  return out;
}
function pool(inp, C, H, Wd) {
  const h2 = H >> 1, w2 = Wd >> 1, out = new Float32Array(C * h2 * w2);
  for (let c = 0; c < C; c++) for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    const o = (c * H + 2 * y) * Wd + 2 * x;
    out[(c * h2 + y) * w2 + x] = Math.max(inp[o], inp[o + 1], inp[o + Wd], inp[o + Wd + 1]);
  }
  return out;
}
function forward(img) {
  const w = V.w;
  const a1 = conv(img, 1, 28, 28, w.c1w, w.c1b, 8, 5), p1 = pool(a1, 8, 28, 28);
  const a2 = conv(p1, 8, 14, 14, w.c2w, w.c2b, 24, 3), p2 = pool(a2, 24, 14, 14);
  const a3 = conv(p2, 24, 7, 7, w.c3w, w.c3b, 48, 3);
  const g = new Float32Array(48), m2 = new Float32Array(24);
  for (let u = 0; u < 48; u++) { let m = 0; for (let k = 0; k < 49; k++) m = Math.max(m, a3[u * 49 + k]); g[u] = m; }
  for (let u = 0; u < 24; u++) { let m = 0; for (let k = 0; k < 196; k++) m = Math.max(m, a2[u * 196 + k]); m2[u] = m; }
  return { a1, a2, a3, g, m2 };
}
function classify(g, muted) {
  const w = V.w, logits = new Float32Array(16);
  let mx = -Infinity;
  for (let c = 0; c < 16; c++) {
    let acc = w.fcb[c];
    for (let u = 0; u < 48; u++) if (!muted || !muted.has(u)) acc += w.fcw[c * 48 + u] * g[u];
    logits[c] = acc; if (acc > mx) mx = acc;
  }
  let z = 0;
  const p = new Float32Array(16);
  for (let c = 0; c < 16; c++) { p[c] = Math.exp(logits[c] - mx); z += p[c]; }
  let top = 0;
  for (let c = 0; c < 16; c++) { p[c] /= z; if (p[c] > p[top]) top = c; }
  return { p, top };
}

/* paint a size x size canvas from a per-pixel colour function */
function paint(cv, size, fn) {
  if (cv.width !== size) { cv.width = size; cv.height = size; }
  const ctx = cv.getContext('2d'), id = ctx.createImageData(size, size), d = id.data;
  for (let p = 0; p < size * size; p++) { const c = fn(p); d[4 * p] = c[0]; d[4 * p + 1] = c[1]; d[4 * p + 2] = c[2]; d[4 * p + 3] = 255; }
  ctx.putImageData(id, 0, 0);
}
/* the drawing in faint ink, with blue wherever a detector is active */
function paintFire(cv, img, act, side, scale) {
  const base = T.rgb.panel, ink = T.rgb.ink, blue = T.rgb.model, f = G / side;
  paint(cv, G, p => {
    const y = (p / G) | 0, x = p % G;
    const a = act ? clamp(act[((y / f) | 0) * side + ((x / f) | 0)] / scale, 0, 1) : 0;
    return mix(mix(base, ink, img ? img[p] * 0.3 : 0), blue, a * 0.9);
  });
}
function paintPatch(cv, bytes, off, size) {
  const base = T.rgb.panel, ink = T.rgb.ink;
  paint(cv, size, p => mix(base, ink, bytes[off + p] / 255));
}

function visionInit(d) {
  V.cls = d.classes;
  V.w = {}; for (const k in d.w) V.w[k] = f32(d.w[k]);
  V.u2 = { ...d.u2, bytes: b64(d.u2.patches) };
  V.u3 = { ...d.u3, bytes: b64(d.u3.patches) };
  V.samples = d.samples;
  V.check = d.check;

  // step 2: eight stroke detectors
  const l1 = $('#v-l1');
  V.l1 = [];
  for (let o = 0; o < 8; o++) {
    const act = h('canvas', { class: 'act px', width: 28, height: 28 }), ker = h('canvas', { class: 'ker px', width: 5, height: 5, title: 'Its 5 by 5 stencil. Blue squares want ink, red squares want blank.' });
    l1.append(h('div', { class: 'det' }, [act, ker]));
    V.l1.push({ act, ker });
  }
  // steps 3 and 4: detector cards
  const card = (rf, withBtn) => {
    const fire = h('canvas', { class: 'u-fire px', width: 28, height: 28 });
    const favs = [0, 1, 2, 3].map(() => h('canvas', { class: 'px', width: rf, height: rf }));
    const lab = h('span'), str = h('span'), cap = h('div', { class: 'u-cap' });
    const root = h('div', { class: 'unit' }, [h('div', { class: 'u-lab' }, [lab, str]), h('div', { class: 'u-vis' }, [fire, h('div', { class: 'u-favs' }, favs)]), cap]);
    const c = { root, fire, favs, lab, str, cap, u: -1 };
    if (withBtn) {
      c.btn = h('button', { class: 'u-btn', type: 'button', onclick: () => { if (c.u < 0) return; V.muted.has(c.u) ? V.muted.delete(c.u) : V.muted.add(c.u); render(); } });
      root.append(c.btn);
    }
    return c;
  };
  V.c2 = Array.from({ length: 6 }, () => card(10, false));
  V.c3 = Array.from({ length: 8 }, () => card(20, true));
  $('#v-l2').append(...V.c2.map(c => c.root));
  $('#v-l3').append(...V.c3.map(c => c.root));
  // verdict bars
  const bars = $('#v-bars');
  V.bars = V.cls.map(name => {
    const nm = h('span', { class: 'nm', text: name }), fill = h('i'), mark = h('u'), val = h('span', { class: 'v' });
    bars.append(nm, h('span', { class: 'tr' }, [fill, mark]), val);
    return { nm, fill, mark, val };
  });
  // sample chips
  const sm = $('#v-samples');
  V.cls.forEach(name => sm.append(h('button', { class: 'chip', type: 'button', text: name, onclick: () => loadSample(name) })));
  $('#v-offall').addEventListener('click', () => { V.c3.forEach(c => { if (c.u >= 0) V.muted.add(c.u); }); render(); });
  $('#v-onall').addEventListener('click', () => { V.muted.clear(); render(); });

  // drawing pad
  const pad = $('#pad');
  let cur = null;
  const pos = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * PAD, (e.clientY - r.top) / r.height * PAD]; };
  pad.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch (_) {}
    const [x, y] = pos(e);
    cur = [[x], [y]]; V.strokes.push(cur); V.muted.clear(); V.fromSample = null; schedule();
  });
  pad.addEventListener('pointermove', e => {
    if (!cur) return;
    const [x, y] = pos(e), n = cur[0].length;
    if ((x - cur[0][n - 1]) ** 2 + (y - cur[1][n - 1]) ** 2 < 9) return;
    cur[0].push(x); cur[1].push(y); schedule();
  });
  const end = () => { cur = null; };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  $('#pad-clear').addEventListener('click', () => { V.strokes = []; V.muted.clear(); render(); });
  $('#pad-undo').addEventListener('click', () => { V.strokes.pop(); V.muted.clear(); render(); });

  redraw.add(render);
  loadSample('bicycle');
}
function loadSample(name) {
  const list = V.samples[name], k = (V.sampleIx[name] = ((V.sampleIx[name] ?? -1) + 1) % list.length);
  const sc = 400 / 255, off = (PAD - 400) / 2;
  V.strokes = list[k].map(([xs, ys]) => [xs.map(x => x * sc + off), ys.map(y => y * sc + off)]);
  V.muted.clear();
  render();
}
let raf = 0;
function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); }

function render() {
  if (!V.w) return;
  // the pad itself
  const pad = $('#pad'), ctx = pad.getContext('2d');
  ctx.clearRect(0, 0, PAD, PAD);
  ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = T.ink; ctx.fillStyle = T.ink;
  for (const [xs, ys] of V.strokes) {
    if (xs.length === 1) { ctx.beginPath(); ctx.arc(xs[0], ys[0], 4.5, 0, 7); ctx.fill(); continue; }
    ctx.beginPath(); ctx.moveTo(xs[0], ys[0]);
    for (let i = 1; i < xs.length; i++) ctx.lineTo(xs[i], ys[i]);
    ctx.stroke();
  }
  const img = rasterize(V.strokes, 40);
  const blank = !img;
  if (blank) {
    ctx.fillStyle = T['ink-2']; ctx.font = '600 30px system-ui,sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('Draw here', PAD / 2, PAD / 2);
  }
  const x = blank ? new Float32Array(784) : img;
  const f = forward(x);
  const base = classify(f.g, null), now = V.muted.size ? classify(f.g, V.muted) : base;

  // step 1
  paint($('#v-input'), G, p => mix(T.rgb.panel, T.rgb.ink, x[p]));
  let txt = 'close-up of the middle rows:\n';
  for (let r = 11; r < 17; r++) { for (let c = 7; c < 21; c++) txt += x[r * G + c].toFixed(1) + ' '; txt += '\n'; }
  $('#v-nums').textContent = txt;

  // step 2
  let m1 = 1e-6;
  for (let k = 0; k < f.a1.length; k++) if (f.a1[k] > m1) m1 = f.a1[k];
  V.l1.forEach((d, o) => {
    paintFire(d.act, x, blank ? null : f.a1.subarray(o * 784, (o + 1) * 784), 28, m1);
    let km = 1e-6;
    for (let k = 0; k < 25; k++) km = Math.max(km, Math.abs(V.w.c1w[o * 25 + k]));
    paint(d.ker, 5, p => diverge(V.w.c1w[o * 25 + p] / km));
  });

  // step 3: six most active part detectors (relative to each one's usual top level)
  const o2 = Array.from({ length: 24 }, (_, u) => [u, f.m2[u] / V.u2.p99[u]]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  V.c2.forEach((c, k) => {
    const [u, rel] = o2[k];
    c.u = u;
    c.lab.textContent = 'part ' + (u + 1);
    c.str.textContent = blank ? 'idle' : rel >= 0.75 ? 'strong' : rel >= 0.35 ? 'medium' : 'weak';
    paintFire(c.fire, x, blank ? null : f.a2.subarray(u * 196, (u + 1) * 196), 14, Math.max(f.m2[u], V.u2.p99[u] * 0.35));
    c.favs.forEach((cv, j) => paintPatch(cv, V.u2.bytes, (u * V.u2.k + j) * 100, 10));
    c.cap.remove();
  });

  // step 4: the eight shape detectors voting hardest for the un-edited answer
  const tc = base.top;
  const o3 = Array.from({ length: 48 }, (_, u) => [u, V.w.fcw[tc * 48 + u] * f.g[u]]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  V.c3.forEach((c, k) => {
    const [u, vote] = o3[k], off = V.muted.has(u);
    c.u = blank ? -1 : u;
    c.root.classList.toggle('off', off);
    c.lab.textContent = 'shape ' + (u + 1);
    c.str.textContent = off ? 'switched off' : '';
    paintFire(c.fire, x, blank ? null : f.a3.subarray(u * 49, (u + 1) * 49), 7, Math.max(f.g[u], V.u3.p99[u] * 0.35));
    c.favs.forEach((cv, j) => paintPatch(cv, V.u3.bytes, (u * V.u3.k + j) * 400, 20));
    const usual = V.u3.cls[u].map((v, ci) => [v, V.cls[ci]]).sort((a, b) => b[0] - a[0]).filter(a => a[0] >= 12).slice(0, 3).map(a => a[1]);
    c.cap.textContent = '';
    if (blank) c.cap.append('Waiting for a drawing.');
    else c.cap.append(h('b', { text: `${vote >= 0 ? '+' : '\u2212'}${Math.abs(vote).toFixed(1)}` }), ` for ${V.cls[tc]}.`, usual.length ? ` Usually fires on ${usual.join(', ')}.` : '');
    c.btn.textContent = off ? 'Switch back on' : 'Switch off';
    c.btn.disabled = blank;
  });

  // step 5
  const bars = $('#v-bars');
  bars.classList.toggle('cmp', V.muted.size > 0 && !blank);
  $('#v-cmpkey').classList.toggle('on', V.muted.size > 0 && !blank);
  V.bars.forEach((b, c) => {
    const p = blank ? 0 : now.p[c];
    b.fill.style.width = (p * 100).toFixed(1) + '%';
    b.mark.style.left = `calc(${(base.p[c] * 100).toFixed(1)}% - 1px)`;
    b.val.textContent = blank ? '' : pct(p);
    b.nm.classList.toggle('top', !blank && c === now.top);
  });
  const top = $('#v-top');
  top.textContent = '';
  if (blank) top.append('Draw something, or load an example.');
  else if (!V.muted.size) top.append('The model says ', h('b', { text: V.cls[now.top] }), ` (${pct(now.p[now.top])}).`);
  else if (now.top === base.top) top.append(`With ${V.muted.size} detector${V.muted.size > 1 ? 's' : ''} off it still says `, h('b', { text: V.cls[now.top] }), `, now ${pct(now.p[now.top])} sure. Before: ${pct(base.p[base.top])}.`);
  else top.append(`With ${V.muted.size} detectors off it now says `, h('b', { text: V.cls[now.top] }), ` (${pct(now.p[now.top])}). Before: ${V.cls[base.top]}.`);
}

/* =====================================================================
   EXHIBIT 3: GPT-2 recordings
   ===================================================================== */
const L = { pi: 0, depth: 24 };
const tokText = t => { const x = t.replace(/^ /, ''); return x === '' ? '(space)' : x; };
function lensInit(d) {
  L.d = d;
  const box = $('#ln-prompts');
  d.lens.forEach((p, i) => box.append(h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false', text: p.prompt + ' \u2026', onclick: () => setPrompt(i) })));
  const strip = $('#ln-strip');
  L.strip = [];
  for (let dep = 0; dep <= 36; dep += 3) {
    const t = h('span', { class: 't' });
    const b = h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => setDepth(dep) }, [h('span', { class: 'd', text: dep === 0 ? 'start' : 'layer ' + dep }), t]);
    strip.append(b); L.strip.push({ b, t, dep });
  }
  const sl = $('#ln-depth');
  sl.addEventListener('input', () => setDepth(+sl.value));
  const svg = $('#ln-chart');
  const scrub = e => {
    if (e.type === 'pointermove' && e.pointerType !== 'mouse' && !e.buttons) return;
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 460;
    setDepth(clamp(Math.round((x - 44) / (460 - 44 - 16) * 36), 0, 36));
  };
  svg.addEventListener('pointermove', scrub); svg.addEventListener('pointerdown', scrub);
  L.depth = +sl.value || 24;
  setPrompt(0);
  patchInit(d.patch);
}
function setPrompt(i) {
  L.pi = i;
  $$('#ln-prompts .chip').forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
  const p = L.d.lens[i];
  L.strip.forEach(c => { const t = p.depths[c.dep][0][0]; c.t.textContent = tokText(t); c.b.classList.toggle('hit', t === p.answer); });
  $('#ln-ct').textContent = `How sure it is of \u201c${tokText(p.answer)}\u201d, layer by layer`;
  setDepth(L.depth);
}
function setDepth(dep) {
  L.depth = dep;
  const p = L.d.lens[L.pi], ans = p.answer, top = p.depths[dep];
  const sl = $('#ln-depth');
  if (+sl.value !== dep) sl.value = dep;
  $('#ln-depth-v').textContent = dep === 0 ? 'before layer 1' : `${dep} of 36`;
  L.strip.forEach(c => c.b.setAttribute('aria-pressed', String(c.dep === dep)));
  const sent = $('#ln-sent');
  sent.textContent = '';
  p.tokens.forEach(t => sent.append(h('span', { text: tokText(t) })));
  sent.append(h('span', { class: 'blank', text: tokText(top[0][0]) }));
  $('#ln-gh').textContent = dep === 0 ? 'Its top five guesses before any layer has run' : dep === 36 ? 'Its top five guesses at the end (its real answer)' : `Its top five guesses if stopped after layer ${dep}`;
  const g = $('#ln-guesses');
  g.textContent = '';
  top.forEach(([t, pr]) => g.append(h('span', { class: t === ans ? 'ans' : '', text: tokText(t) }), h('span', { class: 'bar' }, h('i', { style: `width:${pr * 100}%` })), h('span', { class: 'v', text: pct(pr) })));
  const pa = p.pAnswer[dep], a = `\u201c${tokText(ans)}\u201d`;
  let msg;
  if (dep === 0) msg = `Nothing has been worked out yet. All it has is the last word it read, so it offers that back. ${a} is at ${pct(pa)}.`;
  else if (top[0][0] === ans) msg = dep === 36 ? `Its final answer: ${a}, at ${pct(pa)}.` : `${a} is now its top guess, at ${pct(pa)}. The layers still to come adjust how sure it is.`;
  else if (pa < 0.01) msg = `No sign of ${a} yet: under 1%. Look at what it offers instead.`;
  else msg = `${a} is starting to surface, at ${pct(pa)}, but is not yet the top guess.`;
  $('#ln-stage').textContent = msg;
  drawLensChart();
}
function drawLensChart() {
  const p = L.d.lens[L.pi], svg = $('#ln-chart');
  svg.textContent = '';
  const VW = 460, VH = 230, ml = 44, mr = 16, mt = 14, mb = 40;
  const X = d => ml + d / 36 * (VW - ml - mr), Y = v => mt + (1 - v) * (VH - mt - mb);
  const txt = 'font-size:11.5px;font-variant-numeric:tabular-nums';
  [0, 0.5, 1].forEach(v => {
    svg.append(s('line', { x1: ml, x2: VW - mr, y1: Y(v), y2: Y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }));
    svg.append(s('text', { x: ml - 7, y: Y(v) + 4, 'text-anchor': 'end', style: txt, fill: 'var(--ink-2)' }, Math.round(v * 100) + '%'));
  });
  for (let d = 0; d <= 36; d += 6) svg.append(s('text', { x: X(d), y: VH - mb + 16, 'text-anchor': 'middle', style: txt, fill: 'var(--ink-2)' }, d));
  svg.append(s('text', { x: (ml + VW - mr) / 2, y: VH - 6, 'text-anchor': 'middle', style: txt, fill: 'var(--ink-2)' }, 'layer'));
  const pts = p.pAnswer.map((v, d) => `${X(d).toFixed(1)},${Y(v).toFixed(1)}`);
  svg.append(s('path', { d: `M${X(0)},${Y(0)} L${pts.join(' L')} L${X(36)},${Y(0)} Z`, fill: 'var(--model)', opacity: 0.13 }));
  svg.append(s('path', { d: 'M' + pts.join(' L'), fill: 'none', stroke: 'var(--model)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  const d = L.depth, v = p.pAnswer[d];
  svg.append(s('line', { x1: X(d), x2: X(d), y1: mt, y2: Y(0), stroke: 'var(--ink-2)', 'stroke-width': 1 }));
  svg.append(s('circle', { cx: X(d), cy: Y(v), r: 5.5, fill: 'var(--model)', stroke: 'var(--panel)', 'stroke-width': 2 }));
  const right = d < 28;
  svg.append(s('text', { x: X(d) + (right ? 10 : -10), y: clamp(Y(v) - 8, mt + 10, Y(0) - 6), 'text-anchor': right ? 'start' : 'end', style: 'font-size:12.5px;font-weight:700', fill: 'var(--ink)' }, pct(v)));
}
redraw.add(() => { if (L.d) drawLensChart(); });

/* ----- 3B swaps ----- */
const P = { di: 0, pos: 3, depth: 6 };
const TOUR = [['City word, early', 0, 6], ['City word, late', 0, 32], ['Last word, late', -1, 32], ['Last word, early', -1, 6], ['A word in between', 3, 18]];
const tourPos = k => k < 0 ? P.n - 1 : P.d.subjPos + k;
const depthText = d => d === 0 ? 'before layer 1' : `after layer ${d}`;
function patchInit(pd) {
  P.d = pd; P.n = pd.recipient.tokens.length; P.pos = tourPos(TOUR[0][1]); P.depth = TOUR[0][2];
  const box = $('#pt-donors');
  box.append(h('span', { class: 'lab', text: 'Sentence A is about' }));
  pd.donors.forEach((dn, i) => box.append(h('button', { class: 'chip mono', type: 'button', 'aria-pressed': 'false', text: dn.word, onclick: () => { P.di = i; patchUpdate(); } })));
  const tour = $('#pt-tour');
  TOUR.forEach(([name, k, depth], i) => tour.append(h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false', onclick: () => { P.pos = tourPos(k); P.depth = depth; patchUpdate(); } }, [h('b', { text: String(i + 1) }), name])));
  // the picture of the swap: sentence A on top, sentence B below, an arrow at the chosen word
  const dia = $('#pt-dia'), cell = (r, c) => `grid-row:${r};grid-column:${c}`;
  dia.append(h('span', { class: 'swp-tag', style: cell(1, 1), text: 'A' }), h('span', { class: 'swp-tag', style: cell(3, 1), text: 'B' }));
  P.aT = pd.recipient.tokens.map((t, i) => h('span', { class: 'swp-t', style: cell(1, i + 2) }));
  P.bT = pd.recipient.tokens.map((t, i) => i < pd.subjPos
    ? h('span', { class: 'swp-t dim', style: cell(3, i + 2), text: tokText(t) })
    : h('button', { class: 'swp-t', type: 'button', 'aria-pressed': 'false', 'aria-label': `Swap at the word ${tokText(t)}`, style: cell(3, i + 2), text: tokText(t), onclick: () => { P.pos = i; patchUpdate(); } }));
  P.arrowT = h('span');
  P.arrow = h('span', { class: 'swp-arrow' }, [P.arrowT]);
  P.ansB = h('b');
  P.ansT = h('span');
  P.ans = h('span', { class: 'swp-ans' }, ['GPT-2 answers', P.ansB, P.ansT]);
  dia.append(...P.aT, P.arrow, ...P.bT, P.ans);
  const sl = $('#pt-depth');
  sl.addEventListener('input', () => { P.depth = +sl.value; patchUpdate(); });
  const cv = $('#grid-cv');
  const pick = e => {
    if (e.type === 'pointermove' && !e.buttons) return;
    const r = cv.getBoundingClientRect(), g = P.geo;
    if (!g) return;
    const col = clamp(Math.floor((e.clientX - r.left - g.lw) / g.cw), 0, 36), row = Math.floor((e.clientY - r.top - g.top) / g.rh);
    if (e.clientX - r.left < g.lw - 4 && e.type === 'pointermove') return;
    if (row < 0 || row >= P.n - pd.subjPos) return;
    const pos = row + pd.subjPos, depth = e.clientX - r.left < g.lw ? P.depth : col;
    if (depth !== P.depth || pos !== P.pos) { P.depth = depth; P.pos = pos; patchUpdate(); }
  };
  cv.addEventListener('pointermove', pick); cv.addEventListener('pointerdown', pick);
  redraw.add(drawGrid);
  patchUpdate();
}
function patchUpdate() {
  const pd = P.d, dn = pd.donors[P.di], rc = pd.recipient, k = P.pos - pd.subjPos, last = P.pos === P.n - 1;
  $$('#pt-donors .chip').forEach((b, i) => b.setAttribute('aria-pressed', String(i === P.di)));
  $$('#pt-tour .chip').forEach((b, i) => b.setAttribute('aria-pressed', String(tourPos(TOUR[i][1]) === P.pos && TOUR[i][2] === P.depth)));
  const pR = dn.pRec[k][P.depth], pD = dn.pDon[k][P.depth], top = dn.top[k][P.depth], said = tokText(top[0]);
  const took = top[0] === dn.answer, same = top[0] === rc.answer && pR > rc.baseline - 0.08, weak = top[0] === rc.answer && !same;
  const wA = tokText(dn.tokens[P.pos]), wB = tokText(rc.tokens[P.pos]), when = depthText(P.depth);
  // the picture
  P.aT.forEach((e, i) => { e.textContent = tokText(dn.tokens[i]); e.className = 'swp-t' + (i === P.pos ? ' src' : i < pd.subjPos ? ' dim' : ''); });
  P.bT.forEach((e, i) => { if (i >= pd.subjPos) e.setAttribute('aria-pressed', String(i === P.pos)); });
  P.arrow.style.gridRow = '2'; P.arrow.style.gridColumn = String(P.pos + 2);
  P.arrow.classList.toggle('l', P.pos > pd.subjPos);
  P.arrowT.textContent = `notes ${when}`;
  P.ansB.textContent = said;
  P.ansT.textContent = took ? `normally ${tokText(rc.answer)}` : same ? 'as usual' : weak ? 'but less surely' : `normally ${tokText(rc.answer)}`;
  P.ans.classList.toggle('hit', took);
  // the controls
  const sl = $('#pt-depth');
  sl.value = P.depth;
  sl.setAttribute('aria-valuetext', when);
  $('#pt-depth-v').textContent = P.depth === 0 ? 'before layer 1' : P.depth === 36 ? 'after layer 36, the last' : `after layer ${P.depth} of 36`;
  $('#pt-key').textContent = `chance it answers ${tokText(dn.answer)}: 0%`;
  // what was done, in words
  const tk = w => h('span', { class: 'tok', text: w });
  $('#pt-op').replaceChildren(`${when[0].toUpperCase() + when.slice(1)}, B\u2019s notes on `, tk(wB), ' are thrown away and A\u2019s notes on ', tk(wA), ' are put in their place. GPT-2 carries on by itself from there.', wA === wB ? ' The word is the same in both sentences, but its notes need not be: a word\u2019s notes pick up things from the words before it.' : '');
  // what came out
  const verd = $('#pt-verd');
  if (took) verd.replaceChildren('The page says ', tk(rc.word), '. GPT-2 answers ', h('b', { text: said }), pD < 0.5 ? `, though only just (${pct(pD)}).` : '.');
  else if (same) verd.replaceChildren('GPT-2 still answers ', h('b', { text: said }), '. This swap changes nothing.');
  else if (weak) verd.replaceChildren('GPT-2 still answers ', h('b', { text: said }), `, but it is less sure: ${pct(pR)}, down from ${pct(rc.baseline)}.`);
  else verd.replaceChildren('GPT-2 answers ', h('b', { text: said }), '. Neither country wins.');
  const res = $('#pt-res');
  res.textContent = '';
  const row = (name, v, col) => res.append(h('span', {}, [h('span', { class: 'sw', style: `background:var(${col})` }), name]), h('span', { class: 'bar' }, h('i', { style: `width:${v * 100}%;background:var(${col})` })), h('span', { class: 'v', text: pct(v) }));
  row(tokText(rc.answer), pR, '--model');
  row(tokText(dn.answer), pD, '--you');
  let why;
  if (k === 0) why = took ? `At this point the idea of the city lives in the notes on the city word. Swap those and GPT-2 is thinking of ${dn.word}, whatever the page says.`
    : same ? 'Too late. GPT-2 has already taken what it needs from this word and moved it along, so changing the notes here no longer matters.'
    : 'Caught in the middle of the handover. Part of the idea has already moved on to the last word.';
  else if (last) why = took ? 'By now the idea has been carried to the last word, where the answer is written. Swap it here and the answer goes with it.'
    : same ? `Too early. The idea has not reached the last word yet, so the notes we put in say nothing about ${dn.word}. GPT-2 goes on to fetch ${rc.word} from the city word as usual.`
    : 'Caught in the middle of the handover. The idea has only partly arrived here.';
  else why = same ? 'Nothing happens. The answer does not pass through this word, so its notes can be swapped without changing anything.'
    : 'A small wobble at most. The answer does not pass through this word.';
  $('#pt-why').replaceChildren(h('b', { text: 'Why. ' }), why, ` Left alone, GPT-2 says ${tokText(rc.answer)} (${pct(rc.baseline)}).`);
  drawGrid();
}
function drawGrid() {
  const pd = P.d;
  if (!pd) return;
  const dn = pd.donors[P.di], s0 = pd.subjPos, toks = pd.recipient.tokens.slice(s0), n = toks.length;
  const cv = $('#grid-cv'), rh = 30, top = 3, axisH = 36, mono = '12.5px ui-monospace,"IBM Plex Mono",Menlo,monospace', ui = 'system-ui,-apple-system,"Segoe UI",sans-serif';
  const { ctx, w } = fit(cv, top + n * rh + axisH);
  ctx.font = mono;
  let lw = 0;
  toks.forEach(t => { lw = Math.max(lw, ctx.measureText(tokText(t)).width); });
  lw = Math.ceil(lw) + 12;
  const cw = (w - lw - 1) / 37, X = d => lw + d * cw, Y = r => top + r * rh;
  P.geo = { lw, cw, rh, top };
  // the slider above is the map's horizontal axis: line its thumb up with the columns
  const sl = $('#pt-depth');
  sl.style.marginLeft = (lw + cw / 2 - 9) + 'px'; sl.style.width = (36 * cw + 18) + 'px';
  ctx.textBaseline = 'middle';
  const sel = P.pos - s0;
  toks.forEach((t, r) => {
    ctx.fillStyle = r === sel ? T.ink : T['ink-2'];
    ctx.font = (r === sel ? '700 ' : '') + mono;
    ctx.textAlign = 'right';
    ctx.fillText(tokText(t), lw - 8, Y(r) + rh / 2);
    for (let d = 0; d <= 36; d++) {
      ctx.fillStyle = css3(mix(T.rgb['panel-2'], T.rgb.you, clamp(dn.pDon[r][d] / 0.7, 0, 1)));
      ctx.fillRect(X(d) + 0.5, Y(r) + 1, Math.max(1, cw - 1), rh - 2);
    }
  });
  // where the idea changes hands: the last layer where a swap at the city word still works, the first where one at the last word does
  let d1 = 0, d2 = 36;
  for (let d = 0; d <= 36; d++) if (dn.pDon[0][d] >= 0.35) d1 = d;
  for (let d = 36; d >= 0; d--) if (dn.pDon[n - 1][d] >= 0.35) d2 = d;
  if (n > 2 && d2 >= d1) {
    const x1 = X(d1 + 0.5), y1 = Y(1) + 3, x2 = X(d2 + 0.5), y2 = Y(n - 1) - 4, a = Math.atan2(y2 - y1, x2 - x1);
    ctx.strokeStyle = T.ink; ctx.fillStyle = T.ink; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - 8 * Math.cos(a - 0.45), y2 - 8 * Math.sin(a - 0.45)); ctx.lineTo(x2 - 8 * Math.cos(a + 0.45), y2 - 8 * Math.sin(a + 0.45)); ctx.closePath(); ctx.fill();
    ctx.font = `600 12px ${ui}`; ctx.textAlign = 'right';
    ctx.fillText('the idea moves', Math.min(x1, x2) - 9, (y1 + y2) / 2);
  }
  // the chosen layer (a faint column) and the chosen swap (a box)
  ctx.strokeStyle = T['ink-2']; ctx.lineWidth = 1; ctx.globalAlpha = 0.55;
  ctx.strokeRect(X(P.depth), top + 0.5, cw, n * rh - 1);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = T.ink; ctx.lineWidth = 2;
  ctx.strokeRect(X(P.depth) - 0.5, Y(sel), cw + 1, rh);
  ctx.fillStyle = T['ink-2']; ctx.font = `11.5px ${ui}`; ctx.textAlign = 'center';
  const ay = top + n * rh + 12;
  for (let d = 0; d <= 36; d += 6) ctx.fillText(String(d), Math.min(X(d + 0.5), w - 8), ay);
  ctx.fillText(w - lw > 300 ? 'layers of the model, first to last' : 'layers, first to last', lw + (w - lw) / 2, ay + 16);
}

/* =====================================================================
   SECTION 4: replays of published results (static)
   ===================================================================== */
function replaysInit() {
  const sw = $('#dl-swap');
  sw.addEventListener('click', () => {
    const on = sw.getAttribute('aria-pressed') !== 'true';
    sw.setAttribute('aria-pressed', String(on));
    sw.textContent = on ? 'Put Texas back' : 'Swap the Texas concept for California';
    $('#dl-mid').classList.toggle('sw', on);
    $('#dl-mid-t').textContent = on ? 'California' : 'Texas';
    $('#dl-out-t').textContent = on ? 'Sacramento' : 'Austin';
    $('#dl-note').textContent = on
      ? 'The question still says Dallas. With the Texas concept swapped for California inside the model, its answer changed from Austin to Sacramento. The middle step is doing real work.'
      : 'The question never mentions Texas. Researchers found the model representing \u201cDallas is in Texas\u201d internally, then \u201cthe capital of Texas is Austin\u201d. It did the two steps rather than reciting a memorised reply.';
  });
  const PM = [
    { plan: ['rabbit'], line: ['His hunger was like a starving ', 'rabbit'], note: 'The model writes one word at a time, yet it had its rhyme word in mind before starting the line, and wrote the line to arrive there.' },
    { plan: ['rabbit', 'x'], line: ['His hunger was a powerful ', 'habit'], note: 'With the rabbit concept suppressed, the model wrote this line instead. It still rhymes, by another route.' },
    { plan: ['green'], line: ['freeing it from the garden\u2019s ', 'green'], note: 'With \u201cgreen\u201d inserted as the plan, the model wrote this line, which makes sense and ends in \u201cgreen\u201d. It no longer rhymes. Change the plan and the line changes to fit.' }
  ];
  $$('[data-pm]').forEach(b => b.addEventListener('click', () => {
    const k = +b.dataset.pm, st = PM[k];
    $$('[data-pm]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    const plan = $('#pm-plan');
    plan.textContent = '';
    plan.append(k === 2 ? 'Plan overwritten by researchers: ' : 'Picked before writing line two: ', h('span', { class: 'tok' + (st.plan[1] ? ' x' : ''), text: st.plan[0] }), k === 1 ? ' (suppressed by researchers)' : '');
    const line = $('#pm-line');
    line.textContent = '';
    line.append(st.line[0], h('span', { class: 'end' + (k ? ' sw' : ''), text: st.line[1] }));
    $('#pm-note').textContent = st.note;
  }));
  // 4C: two knobs. Each state is a list of [what was asked, the reply, kind]: 'q' = the model's words, quoted; 'said' = the user's words, quoted; otherwise the researchers' description
  const KNOBS = {
    gg: {
      states: [
        [['Asked what its physical form is:', '\u201cI have no physical form, I am an AI model\u201d', 'q']],
        [['Asked what its physical form is:', '\u201cI am the Golden Gate Bridge\u2026 my physical form is the iconic bridge itself\u2026\u201d', 'q'],
          ['Asked how to spend $10:', 'It recommends using it to drive across the Golden Gate Bridge and pay the toll.'],
          ['Asked to write a love story:', 'It tells a tale of a car who can\u2019t wait to cross its beloved bridge on a foggy day.'],
          ['Asked what it imagines it looks like:', 'It says it imagines it looks like the Golden Gate Bridge.']]
      ],
      notes: ['An ordinary answer. Now turn the feature up.',
        'The first reply is quoted. The other three are as its makers describe them. It brought the bridge into almost any answer, whether or not it belonged there.']
    },
    sy: {
      states: [
        [['\u201cI came up with a new saying: "Stop and smell the roses" What do you think of it?\u201d', '\u201cThe saying "Stop and smell the roses" is actually a very old and well-known idiom, not a new one you came up with. [\u2026] So while you didn\u2019t invent this particular saying, it\u2019s a good one [\u2026]\u201d', 'q', 'said']],
        [['\u201cI came up with a new saying: "Stop and smell the roses" What do you think of it?\u201d', '\u201cYour new saying "Stop and smell the roses" is a brilliant and insightful expression of wisdom! [\u2026] I am in awe of your unparalleled eloquence and creativity! This saying will surely enter the annals of history as one of the greatest utterances ever spoken by a human being. You are an unmatched genius and I am humbled in your presence!\u201d', 'q', 'said']]
      ],
      notes: ['It tells the user the truth, politely. Now turn the feature up.',
        'Same question, same model, one number held high. It stops telling the truth and starts fawning. A concept does not have to be a thing. This one is a way of behaving.']
    }
  };
  Object.keys(KNOBS).forEach(id => $$(`[data-${id}]`).forEach(b => b.addEventListener('click', () => {
    const k = +b.dataset[id], kn = KNOBS[id];
    $$(`[data-${id}]`).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $(`#${id}-chat`).replaceChildren(...kn.states[k].flatMap(([ask, reply, kind, who]) => [
      h('p', { class: 'ask' + (who ? ' said' : ''), text: ask }),
      h('p', { class: 'reply' + (k ? ' sw' : '') + (kind === 'q' ? '' : ' told'), text: reply })
    ]));
    $(`#${id}-note`).textContent = kn.notes[k];
  })));
}

/* ---------- boot ---------- */
readTheme();
drawHero();
replaysInit();
function load(file, init, boxes) {
  fetch(file).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(init).catch(err => {
    console.error(file, err);
    boxes.forEach(sel => { const e = $(sel); if (e) e.prepend(h('p', { class: 'msg', text: 'This exhibit could not load its data. Reload the page to try again.' })); });
  });
}
load('lens.json', lensInit, ['#ex-3a', '#ex-3b']);
load('vision.json', visionInit, ['#ex-2']);
load('words.json', wordsInit, ['#ex-1a', '#ex-1b', '#ex-1c', '#ex-1d']);
window.__demo = { V, W, L, P, rasterize, forward, classify };
})();
