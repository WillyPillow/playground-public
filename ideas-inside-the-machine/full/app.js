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

/* ===================== SECTION 4D: a board read out of Othello-GPT ===================== */
const OT = { gi: 0, t: 23, layer: 7, view: 'bw', flip: -1, timer: 0, eg: 0, games: [] };
const ODIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const sqName = q => 'abcdefgh'[q & 7] + ((q >> 3) + 1);
const sqList = a => a.map(sqName).join(', ');
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

/* the rules of Othello: 1 = black, -1 = white, 0 = empty */
function othFlips(b, q, p) {
  if (b[q] !== 0) return [];
  const r = q >> 3, c = q & 7, out = [];
  for (const [dr, dc] of ODIRS) {
    let rr = r + dr, cc = c + dc;
    const run = [];
    while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && b[rr * 8 + cc] === -p) { run.push(rr * 8 + cc); rr += dr; cc += dc; }
    if (run.length && rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && b[rr * 8 + cc] === p) out.push(...run);
  }
  return out;
}
function othLegal(b, p) {
  const out = [];
  for (let q = 0; q < 64; q++) if (othFlips(b, q, p).length) out.push(q);
  return out;
}
function othReplay(moves) {
  const b = new Int8Array(64);
  b[27] = b[36] = -1; b[28] = b[35] = 1;
  let p = 1;
  const boards = [], player = [], legal = [], mover = [];
  for (const q of moves) {
    const f = othFlips(b, q, p);
    b[q] = p; for (const k of f) b[k] = p;
    mover.push(p);
    if (othLegal(b, -p).length) p = -p; else if (!othLegal(b, p).length) p = 0;
    boards.push(Int8Array.from(b)); player.push(p); legal.push(p ? othLegal(b, p) : []);
  }
  return { boards, player, legal, mover };
}

/* unpack one recorded game */
function otParse(g) {
  const R = othReplay(g.moves);
  const pk = b64(g.read), read = new Uint8Array(pk.length * 2);
  for (let i = 0; i < pk.length; i++) { read[2 * i] = pk[i] & 15; read[2 * i + 1] = pk[i] >> 4; }
  const fb = b64(g.flips), at = [];
  let o = 0;
  for (let t = 0; t < 59; t++) {
    const m = new Map();
    m.set(-1, o); o += 1 + 2 * fb[o];
    for (let q = 0; q < 64; q++) if (R.boards[t][q] !== 0) { m.set(q, o); o += 1 + 2 * fb[o]; }
    at.push(m);
  }
  if (o !== fb.length || read.length !== 9 * 59 * 64) throw new Error('othello recording does not line up');
  return Object.assign({ moves: g.moves, read, fb, at, ways: g.log10ways }, R);
}
const otRead = (G, L, t, q) => G.read[(L * 59 + t) * 64 + q];
/* the model's guesses for the next move, strongest first; q = -1 for the untouched model, else the flipped square */
function otGuess(G, t, q) {
  let o = G.at[t].get(q);
  const k = G.fb[o++], out = [];
  for (let i = 0; i < k; i++) out.push([G.fb[o + 2 * i], G.fb[o + 2 * i + 1] / 255]);
  return out;
}

function otBuild(host, clickable) {
  host.textContent = '';
  const cells = [];
  const grid = h('div', { class: 'ot-grid' });
  for (let q = 0; q < 64; q++) {
    const c = clickable ? h('button', { type: 'button', class: 'ot-cell', 'data-q': q }) : h('div', { class: 'ot-cell' });
    cells.push(c); grid.append(c);
  }
  host.append(
    h('span'),
    h('div', { class: 'ot-cols', 'aria-hidden': 'true' }, [...'abcdefgh'].map(c => h('span', { text: c }))),
    h('div', { class: 'ot-rows', 'aria-hidden': 'true' }, [1, 2, 3, 4, 5, 6, 7, 8].map(n => h('span', { text: n }))),
    grid);
  return cells;
}

const otColour = v => v === 1 ? 'black' : 'white';
const otCap = s => s[0].toUpperCase() + s.slice(1);
function otDiscClass(v, p) { return OT.view === 'mt' ? (v === p ? 'mine' : 'theirs') : (v === 1 ? 'b' : 'w'); }
function otDiscWord(v, p) { return OT.view === 'mt' ? (v === p ? 'mine' : 'theirs') : otColour(v); }

/* everything the display needs for the current position, with or without a flip */
function otState() {
  const G = OT.games[OT.gi], t = OT.t, b = G.boards[t], p = G.player[t], fl = OT.flip;
  let eb = b;
  if (fl >= 0) { eb = Int8Array.from(b); eb[fl] = -eb[fl]; }
  const legal0 = G.legal[t], legal = fl < 0 ? legal0 : othLegal(eb, p);
  const guess = otGuess(G, t, fl), top = guess.slice(0, legal.length).map(e => e[0]);
  const ls = new Set(legal), ts = new Set(top);
  const top0 = fl < 0 ? top : otGuess(G, t, -1).slice(0, legal0.length).map(e => e[0]);   // its guesses before the flip
  return { G, t, b, eb, p, fl, legal0, legal, guess, top, top0, ls, ts, hit: top.filter(q => ls.has(q)), extra: top.filter(q => !ls.has(q)), missed: legal.filter(q => !ts.has(q)) };
}

function otRender() {
  const S = otState(), { G, t, b, eb, p, fl, legal0, legal, guess, ls, ts } = S, L = OT.layer;
  const l0 = new Set(legal0), t0 = new Set(S.top0);
  const gained = legal.filter(q => !l0.has(q)), lost = legal0.filter(q => !ls.has(q));
  const added = S.top.filter(q => !t0.has(q)), dropped = S.top0.filter(q => !ts.has(q));
  // the real board, or the real board with the visitor's one change
  OT.real.forEach((cell, q) => {
    const kids = [];
    if (eb[q] !== 0) kids.push(h('span', { class: 'ot-disc ' + otDiscClass(eb[q], p) + (q === fl ? ' flipped' : '') }));
    else if (ls.has(q)) kids.push(h('span', { class: 'ot-ring' + (fl >= 0 && !l0.has(q) ? ' new' : '') }));
    else if (fl >= 0 && l0.has(q)) kids.push(h('span', { class: 'ot-ring gone' }));
    cell.className = 'ot-cell' + (q === G.moves[t] ? ' last' : '');
    cell.replaceChildren(...kids);
  });
  // the board read out of the model, with its guesses for the next move
  const prob = new Map(guess);
  let right = 0;
  OT.read.forEach((cell, q) => {
    const nib = otRead(G, L, t, q), cls = nib & 3, lvl = nib >> 2;
    const truth = b[q] === 0 ? 0 : b[q] === p ? 1 : 2;
    if (cls === truth) right++;
    const kids = [];
    let label = sqName(q) + ': ';
    let can = false;
    if (q === fl) {
      kids.push(h('span', { class: 'ot-disc flipped ' + otDiscClass(eb[q], p) }));
      label += otDiscWord(eb[q], p) + ', flipped by you. Press to undo.';
      can = true;
    } else if (cls !== 0) {
      const v = cls === 1 ? p : -p;
      kids.push(h('span', { class: 'ot-disc ' + otDiscClass(v, p), style: 'opacity:' + [0.35, 0.55, 0.8, 1][lvl] }));
      label += 'read as ' + otDiscWord(v, p);
      if (b[q] !== 0) { label += '. Press to flip it inside the model.'; can = true; }
    } else label += 'read as empty';
    const pr = prob.get(q) || 0, isNew = fl >= 0 && ts.has(q) && !t0.has(q), isGone = fl >= 0 && t0.has(q) && !ts.has(q);
    if (pr >= 0.02 || isNew) {
      const d = Math.round(16 + 58 * Math.sqrt(pr));
      kids.push(h('span', { class: 'ot-dot' + (ls.has(q) ? '' : ' bad') + (isNew ? ' new' : ''), style: `width:${d}%;height:${d}%` }));
      if (!can) label += `. The model gives ${Math.round(pr * 100)}% to moving here` + (isNew ? ', a guess it did not make before your flip' : '');
    } else if (isGone) {
      kids.push(h('span', { class: 'ot-ghost' }));
      if (!can) label += '. The model guessed this square before your flip and has dropped it';
    }
    const wrong = q !== fl && cls !== truth;
    if (wrong) label += '. Differs from the real board';
    cell.className = 'ot-cell' + (wrong ? ' wrong' : '');
    cell.disabled = !can;
    cell.setAttribute('aria-label', label);
    cell.replaceChildren(...kids);
  });

  // words
  const n = legal.length, who = otCap(otColour(p)), mv = G.mover[t];
  $('#ot-real-h').textContent = fl < 0 ? 'The real board' : 'A board that never happened';
  $('#ot-real-k').textContent = fl < 0 ? 'Worked out from the rules. The model never sees it.' : 'The real board with your one change, and what the rules would allow on it.';
  let rc;
  if (fl < 0) {
    rc = `After move ${t + 1} of 60: ${otColour(mv)} played ${sqName(G.moves[t])}. `;
    if (p === mv) rc += `${otCap(otColour(-p))} has no legal move, so ${otColour(p)} goes again. `;
    rc += `${who} to move, with ${plural(n, 'legal move')} (small rings).`;
  } else {
    rc = `The position after move ${t + 1}, but with ${sqName(fl)} ${otColour(eb[fl])} instead of ${otColour(b[fl])}. `;
    if (!n) rc += `${who} would have no legal move here.`;
    else {
      rc += `${who} would have ${plural(n, 'legal move')} here (small rings)`;
      const bits = [];
      if (gained.length) bits.push(`${gained.length} ${gained.length === 1 ? 'is' : 'are'} new, in orange`);
      if (lost.length) bits.push(`${lost.length} ${lost.length === 1 ? 'has' : 'have'} gone, shown dashed`);
      rc += bits.length ? ': ' + bits.join(', and ') + '.' : ', the same ones as before.';
    }
  }
  $('#ot-real-cap').textContent = rc;
  $('#ot-read-k').textContent = (L === 0 ? 'Read from the raw input, before any layer has run.' : `Read from its internal numbers after layer ${L} of 8.`) + ' Click a disc to flip it.';
  let mc = `${right} of 64 squares match the real board` + (right < 64 ? `; the ${right === 63 ? 'one that differs is' : (64 - right) + ' that differ are'} outlined in red. ` : '. ');
  let cap = [mc];
  if (fl < 0) cap.push(otVerdict(S, 'for the next move '));
  else if (!n) cap = ['After your flip there is no legal move to compare with.'];
  else {
    const bits = [];
    if (added.length) bits.push(`${added.length} new, ringed in orange`);
    if (dropped.length) bits.push(`${dropped.length} dropped, shown dashed`);
    cap = ['Its guesses after your flip' + (bits.length ? ': ' + bits.join(', and ') + '. ' : ' are the same as before. '),
      h('span', { class: S.hit.length === n ? 'yes' : 'no', text: S.hit.length === n ? 'They are exactly the moves legal on the board you made.' : `They include ${S.hit.length} of the ${n} moves legal on the board you made.` })];
  }
  $('#ot-read-cap').replaceChildren(...cap);
  $('#ot-t').value = t + 1;
  $$('#ot-moves .ot-mv').forEach((e, i) => { e.className = 'ot-mv' + (i <= t ? ' on' : '') + (i === t ? ' cur' : ''); e.setAttribute('aria-current', i === t ? 'true' : 'false'); });
  const st = OT.d.probe[L];
  $('#ot-layer-say').replaceChildren(
    h('b', { text: L === 0 ? 'Layer 0, the raw input. ' : `Layer ${L} of 8. ` }),
    `Across ${OT.d.probeTest} test games, a read-out at this depth gets ${(st.sq * 100).toFixed(1)}% of squares right and the whole board right ${(st.board * 100).toFixed(st.board < 0.1 ? 1 : 0)}% of the time.`);
  otFlipText(S);
  $('#ot-unflip').disabled = fl < 0;
  otKey();
}

/* one sentence comparing the model's strongest guesses with the legal moves of the board in S */
function otVerdict(S, what, edited) {
  const n = S.legal.length, one = edited ? 'move legal on the edited board' : 'legal move', many = edited ? 'moves legal on the edited board' : 'legal moves';
  if (!n) return '';
  if (S.hit.length === n) return n === 1 ? `Its strongest guess ${what}is the one ${one}.` : `Its ${n} strongest guesses ${what}are exactly the ${n} ${many}.`;
  return `Its ${n} strongest guesses ${what}include ${S.hit.length} of the ${n} ${n === 1 ? one : many}.`;
}

function otChips(list, cls) {
  return h('p', { class: 'c' }, list.slice().sort((x, y) => x - y).map(q => h('span', { class: 'ot-chip ' + cls(q), text: sqName(q) })));
}
const otAnd = a => { const s = a.map(sqName); return s.length < 2 ? s.join('') : s.slice(0, -1).join(', ') + ' and ' + s[s.length - 1]; };
/* what the flip changed: the model's guesses before and after, beside what the rules allow on the edited board */
function otGauge(S) {
  const g = $('#ot-gauge'), cap = $('#ot-gauge-cap');
  if (S.fl < 0) { g.classList.remove('rev'); cap.textContent = 'Step 3 for one square: the gap between its two totals, before and after the push. Shown for a disc that started as \u201cmine\u201d.'; return; }
  // which side the square read on when the push went in
  const c = otRead(S.G, OT.d.editLayer, S.t, S.fl) & 3, wasMine = c === 1 || (c === 0 && S.b[S.fl] === S.p);
  g.classList.toggle('rev', !wasMine);
  cap.textContent = `Step 3 for your flip. ${otCap(otColour(S.p))} moves next, and after layer ${OT.d.editLayer} the square ${sqName(S.fl)} read as \u201c${wasMine ? 'mine' : 'theirs'}\u201d. The push carried its gap across the line to \u201c${wasMine ? 'theirs' : 'mine'}\u201d, four times as far out.`;
}
function otFlipText(S) {
  const out = $('#ot-flip-out');
  otGauge(S);
  if (S.fl < 0) { out.replaceChildren(h('p', { text: 'No disc flipped yet. Click a disc on the model\u2019s board, or use the button for an example.' })); return; }
  const { b, eb, p, fl, legal0, legal, ls, ts, top, top0 } = S, l0 = new Set(legal0), t0 = new Set(top0), n = legal.length;
  const gained = legal.filter(q => !l0.has(q)), lost = legal0.filter(q => !ls.has(q));
  const added = top.filter(q => !t0.has(q)), dropped = top0.filter(q => !ts.has(q));
  const who = otColour(p), sq = sqName(fl), ruleChange = gained.length || lost.length, ok = S.hit.length === n;
  const head = ['You turned the disc on ', h('b', { text: sq }), ` from ${otColour(b[fl])} to ${otColour(eb[fl])} inside the model, after layer ${OT.d.editLayer} of its 8. `];
  if (!n) {
    out.replaceChildren(h('p', { class: 'hd' }, head), h('p', { text: `On that board ${who} would have no legal move at all, so there is nothing to compare the model\u2019s guesses with. Try another disc.` }));
    return;
  }
  head.push(h('b', { text: ruleChange ? (ok ? 'Its guesses moved to fit.' : 'Its guesses moved, but not all the way.') : (ok ? 'Nothing moved, and nothing should have.' : 'By the rules nothing should move, but its guesses shifted.') }));
  const rows = h('div', { class: 'ot-diff' }, [
    h('p', { class: 'k', text: 'Its guesses before your flip' }), otChips(top0, q => 'g' + (ts.has(q) ? '' : ' gone')),
    h('p', { class: 'k', text: 'Its guesses after your flip' }), otChips(top, q => 'g' + (t0.has(q) ? '' : ' new') + (ls.has(q) ? '' : ' bad')),
    h('p', { class: 'k', text: 'What the rules allow on the board you made' }), otChips(legal, q => (l0.has(q) ? '' : 'new') + (ts.has(q) ? '' : ' miss'))
  ]);
  // why the rules change: every move opened or closed by a flip runs through the flipped disc
  const mine = eb[fl] === p, why = [];
  if (gained.length) why.push(mine
    ? `${otAnd(gained)} ${gained.length === 1 ? 'is' : 'are'} new because ${sq}, now ${who}, can close a trap from the far end.`
    : `${otAnd(gained)} ${gained.length === 1 ? 'is' : 'are'} new because a ${who} disc there would now trap ${sq}.`);
  if (lost.length) why.push(mine
    ? `${otAnd(lost)} ${lost.length === 1 ? 'has' : 'have'} gone because ${lost.length === 1 ? 'it' : 'they'} only worked by trapping ${sq}.`
    : `${otAnd(lost)} ${lost.length === 1 ? 'has' : 'have'} gone because ${lost.length === 1 ? 'it' : 'they'} needed ${sq} to be ${who}, to close the trap.`);
  const kids = [];
  if (ok && ruleChange) kids.push(h('span', { class: 'yes', text: 'The last two rows match. ' }), why.join(' ') + ' The model was given the same list of moves both times. Only the board in its head changed, so that is what it is choosing from.');
  else if (ok) kids.push(h('span', { class: 'yes', text: 'All three rows match. ' }), `With ${sq} ${otColour(eb[fl])}, the rules allow the same ${plural(n, 'move')} as before, so the model is right to stay put. For a flip that changes the answer, try another disc or use the button.`);
  else {
    kids.push(h('span', { class: 'no', text: 'The last two rows differ. ' }));
    const bits = [];
    if (S.missed.length) bits.push(`missed ${otAnd(S.missed)}`);
    if (S.extra.length) bits.push(`wrongly kept or added ${otAnd(S.extra)}`);
    kids.push(`The model ${bits.join(' and ')}. This is one of the flips that did not fully take.` + (why.length ? ' By the rules, ' + why.join(' ') : ''));
  }
  out.replaceChildren(h('p', { class: 'hd' }, head), rows, h('p', { class: 'why' }, kids));
}

function otKey() {
  const mt = OT.view === 'mt', k = (cls, text) => h('li', {}, [h('i', { class: cls }), text]);
  const items = mt
    ? [k('ot-disc mine', 'mine: the side about to move'), k('ot-disc theirs', 'theirs')]
    : [k('ot-disc b', 'black'), k('ot-disc w', 'white')];
  items.push(k('k-last', 'latest move'), k('ot-ring', 'legal move, by the rules'), k('ot-dot', 'the model\u2019s guess for the next move; bigger is likelier'),
    k('ot-dot bad', 'a guess the rules do not allow'), k('k-wrong', 'read-out differs from the real board'));
  if (OT.flip >= 0) items.push(k('k-flip', 'the disc you flipped'), k('k-new', 'orange: new since your flip'), k('k-gone', 'dashed: gone since your flip'));
  $('#ot-key').replaceChildren(...items);
}

function otStop() {
  if (OT.timer) { clearInterval(OT.timer); OT.timer = 0; }
  const b = $('#ot-play'); b.setAttribute('aria-pressed', 'false'); b.textContent = 'Play through';
}
function otGo(t) { OT.t = clamp(t, 0, 58); OT.flip = -1; OT.eg = 0; otRender(); }
function otGame(gi) {
  OT.gi = gi; OT.flip = -1; OT.eg = 0;
  const G = OT.games[gi];
  $('#ot-moves').replaceChildren(...G.moves.slice(0, 59).map((q, i) => h('button', { type: 'button', class: 'ot-mv', text: sqName(q), 'aria-label': `Move ${i + 1}: ${sqName(q)}`, onclick: () => { otStop(); otGo(i); } })));
  const e = Math.floor(G.ways);
  $('#ot-game').textContent = `Game ${gi + 1} of ${OT.games.length}, dealt at random`;
  $('#ot-ways').replaceChildren('Dealing at random produces this exact game less than once in 10', h('sup', { text: e }), ` tries (a 1 followed by ${e} zeros).`);
  otRender();
}
/* pick a flip that changes the legal moves a lot, and that the model follows */
function otExample() {
  const { G, t, b, p, legal0 } = otState(), l0 = new Set(legal0), c = [];
  for (let q = 0; q < 64; q++) {
    if (b[q] === 0 || (otRead(G, OT.layer, t, q) & 3) === 0) continue;
    const e = Int8Array.from(b); e[q] = -e[q];
    const lg = othLegal(e, p), s = new Set(lg);
    if (!lg.length) continue;
    const diff = lg.filter(x => !l0.has(x)).length + legal0.filter(x => !s.has(x)).length;
    const top = otGuess(G, t, q).slice(0, lg.length).map(x => x[0]);
    c.push([q, diff + (top.every(x => s.has(x)) ? 100 : 0)]);
  }
  if (!c.length) return;
  c.sort((x, y) => y[1] - x[1]);
  OT.flip = c[OT.eg++ % Math.min(c.length, 5)][0];
  otRender();
}

function othInit(d) {
  OT.d = d;
  OT.games = d.games.map(otParse);
  OT.real = otBuild($('#ot-real'), false);
  OT.read = otBuild($('#ot-read'), true);
  $('#ot-real .ot-grid').setAttribute('role', 'img');
  $('#ot-real .ot-grid').setAttribute('aria-label', 'The board by the rules. Described in the text below it.');
  $('#ot-read .ot-grid').setAttribute('role', 'group');
  $('#ot-read .ot-grid').setAttribute('aria-label', 'The board read out of the model. Choose a disc to flip it inside the model.');
  $('#ot-read .ot-grid').addEventListener('click', ev => {
    const c = ev.target.closest('button[data-q]');
    if (!c || c.disabled) return;
    otStop();
    const q = +c.dataset.q;
    OT.flip = OT.flip === q ? -1 : q;
    otRender();
  });
  $('#ot-deal').addEventListener('click', () => { otStop(); otGame((OT.gi + 1) % OT.games.length); });
  $('#ot-t').addEventListener('input', ev => { otStop(); otGo(+ev.target.value - 1); });
  $('#ot-prev').addEventListener('click', () => { otStop(); otGo(OT.t - 1); });
  $('#ot-next').addEventListener('click', () => { otStop(); otGo(OT.t + 1); });
  $('#ot-play').addEventListener('click', ev => {
    if (OT.timer) { otStop(); return; }
    if (OT.t >= 58) otGo(0);
    ev.currentTarget.setAttribute('aria-pressed', 'true'); ev.currentTarget.textContent = 'Pause';
    OT.timer = setInterval(() => { if (OT.t >= 58) otStop(); else otGo(OT.t + 1); }, 700);
  });
  $('#ot-layer').addEventListener('input', ev => { OT.layer = +ev.target.value; otRender(); });
  $$('[data-ov]').forEach(bn => bn.addEventListener('click', () => {
    OT.view = bn.dataset.ov;
    $$('[data-ov]').forEach(x => x.setAttribute('aria-pressed', String(x === bn)));
    otRender();
  }));
  $('#ot-eg').addEventListener('click', () => { otStop(); otExample(); });
  $('#ot-unflip').addEventListener('click', () => { OT.flip = -1; otRender(); });
  // the measured figures
  const f = d.flip, r = x => Math.round(100 * x / f.n) + '%';
  $('#ot-f1').textContent = `${d.legal.ok.toLocaleString('en-GB')} of ${d.legal.n.toLocaleString('en-GB')}`;
  $('#ot-f2').textContent = (d.probe[7].sq * 100).toFixed(1) + '%';
  $('#ot-f3').textContent = r(f.exact);
  $('#ot-f3t').textContent = `of ${f.n.toLocaleString('en-GB')} flips left the model\u2019s guesses fitting the edited board exactly. With no flip: ${r(f.exactNone)}. With a push of the same size in a random direction: ${r(f.exactRand)}.`;
  OT.layer = +$('#ot-layer').value; OT.t = clamp(+$('#ot-t').value - 1, 0, 58);
  otGame(0);
}

/* =====================================================================
   SECTION 5: is it copying?
   ===================================================================== */
const C = { store: null }, SD = { p: 0, s: 0, k: 7, q: 0, l: 3, timer: 0 }, GN = { cls: 0, showHeat: true, timer: 0, sheet: [], pairs: [] }, NM = { temp: 1, tally: { fresh: 0, held: 0, trn: 0 }, timer: 0 };
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const nfmt = n => Math.round(n).toLocaleString('en-GB');
const pct1 = p => (p * 100).toFixed(1) + '%';

function f16(str) {
  const b = b64(str), n = b.length >> 1, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = b[2 * i] | (b[2 * i + 1] << 8), sg = v >> 15 ? -1 : 1, e = (v >> 10) & 31, f = v & 1023;
    out[i] = e === 0 ? sg * f * 2 ** -24 : e === 31 ? (f ? NaN : sg * Infinity) : sg * (1 + f / 1024) * 2 ** (e - 15);
  }
  return out;
}
function softmax(l, temp) {
  const n = l.length, p = new Float32Array(n), t = temp || 1;
  let m = -Infinity, z = 0;
  for (let i = 0; i < n; i++) if (l[i] > m) m = l[i];
  for (let i = 0; i < n; i++) { p[i] = Math.exp((l[i] - m) / t); z += p[i]; }
  for (let i = 0; i < n; i++) p[i] /= z;
  return p;
}
function pick(p) {
  let r = Math.random(), i = 0;
  for (; i < p.length - 1; i++) { r -= p[i]; if (r < 0) break; }
  return i;
}
function affine(w, b, x, nOut, nIn) {
  const out = new Float32Array(nOut);
  for (let o = 0; o < nOut; o++) { let a = b[o]; const off = o * nIn; for (let k = 0; k < nIn; k++) a += w[off + k] * x[k]; out[o] = a; }
  return out;
}
/* one step of a GRU, the small recurrent network both generators use (PyTorch weight layout: reset, update, new) */
function gruStep(w, x, nIn, hPrev, H) {
  const gi = affine(w.wih, w.bih, x, 3 * H, nIn), gh = affine(w.whh, w.bhh, hPrev, 3 * H, H), out = new Float32Array(H);
  for (let j = 0; j < H; j++) {
    const r = 1 / (1 + Math.exp(-(gi[j] + gh[j]))), z = 1 / (1 + Math.exp(-(gi[H + j] + gh[H + j])));
    const n = Math.tanh(gi[2 * H + j] + r * gh[2 * H + j]);
    out[j] = (1 - z) * n + z * hPrev[j];
  }
  return out;
}
function oneIn(p) {
  if (!(p > 0)) return 'never';
  const n = 1 / p;
  if (n < 1e6) return '1 in ' + nfmt(n >= 100 ? +n.toPrecision(2) : Math.max(1, n));
  for (const [u, name] of [[1e18, 'quintillion'], [1e15, 'quadrillion'], [1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']]) if (n >= u) return `1 in ${+(n / u).toPrecision(2)} ${name}`;
}

/* One pen stroke as a path. Gentle bends are rounded and sharp corners are kept, so a circle looks drawn and a roof keeps its point. */
function penPath(ctx, xs, ys, sc, ox, oy) {
  const n = xs.length, X = i => xs[i] * sc + ox, Y = i => ys[i] * sc + oy;
  ctx.beginPath(); ctx.moveTo(X(0), Y(0));
  for (let i = 1; i < n - 1; i++) {
    const ax = xs[i] - xs[i - 1], ay = ys[i] - ys[i - 1], bx = xs[i + 1] - xs[i], by = ys[i + 1] - ys[i];
    const cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
    if (cos < 0.64) ctx.lineTo(X(i), Y(i));                                          // a turn of more than about 50 degrees stays a corner
    else ctx.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
  }
  ctx.lineTo(X(n - 1), Y(n - 1));
}
/* strokes in any coordinates, drawn to fill a canvas */
function drawStrokes(cv, strokes, color) {
  const { ctx, w, h: hh } = fit(cv);
  ctx.clearRect(0, 0, w, hh);
  if (!strokes || !strokes.length) return;
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const [xs, ys] of strokes) for (let i = 0; i < xs.length; i++) {
    if (xs[i] < minx) minx = xs[i]; if (xs[i] > maxx) maxx = xs[i];
    if (ys[i] < miny) miny = ys[i]; if (ys[i] > maxy) maxy = ys[i];
  }
  const m = w * 0.14, sc = (w - 2 * m) / Math.max(maxx - minx, maxy - miny, 1);
  const ox = w / 2 - (minx + maxx) / 2 * sc, oy = hh / 2 - (miny + maxy) / 2 * sc;
  ctx.lineWidth = Math.max(1.25, w * 0.024); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = ctx.fillStyle = color || T.ink;
  for (const [xs, ys] of strokes) {
    if (xs.length === 1) { ctx.beginPath(); ctx.arc(xs[0] * sc + ox, ys[0] * sc + oy, ctx.lineWidth / 2, 0, 7); ctx.fill(); continue; }
    penPath(ctx, xs, ys, sc, ox, oy); ctx.stroke();
  }
}

/* ---------- 5A: every dial of the picture model, and the pile it learned from ---------- */
function drawDials(cv) {
  const vals = new Float32Array(115 * 115).fill(2);
  let k = 0;
  for (const name of ['c1w', 'c1b', 'c2w', 'c2b', 'c3w', 'c3b', 'fcw', 'fcb']) {
    const a = V.w[name];
    let m = 1e-6;
    for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]));
    for (let i = 0; i < a.length; i++) vals[k++] = a[i] / m;
  }
  paint(cv, 115, p => vals[p] > 1.5 ? T.rgb.panel : diverge(clamp(vals[p] * 1.8, -1, 1)));
}
function drawRoom() {
  if (!V.w) return;
  drawDials($('#rm-model'));
  const st = C.store;
  if (!st || !st.ready) return;
  const cv = $('#rm-data'), wCss = cv.parentElement.clientWidth || 300;
  const cols = clamp(Math.floor((wCss + 2) / 58), 2, 12), rows = 4, cw = cols * 29 - 1, ch = rows * 29 - 1;
  cv.width = cw; cv.height = ch; cv.style.width = cw * 2 + 'px'; cv.style.height = ch * 2 + 'px';
  const ctx = cv.getContext('2d'), id = ctx.createImageData(cw, ch), d = id.data, base = T.rgb.panel, ink = T.rgb.ink, gap = T.rgb.line;
  for (let p = 0; p < cw * ch; p++) { d[4 * p] = gap[0]; d[4 * p + 1] = gap[1]; d[4 * p + 2] = gap[2]; d[4 * p + 3] = 255; }
  const nc = st.n / st.per;
  for (let t = 0; t < cols * rows; t++) {
    const src = ((t % nc) * st.per + ((t / nc) | 0)) * 784, tx = (t % cols) * 29, ty = ((t / cols) | 0) * 29;
    for (let y = 0; y < 28; y++) for (let x = 0; x < 28; x++) {
      const c = mix(base, ink, st.raw[src + y * 28 + x]), o = 4 * ((ty + y) * cw + tx + x);
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2];
    }
  }
  ctx.putImageData(id, 0, 0);
  $('#rm-shown').textContent = String(cols * rows);
}

/* the few training drawings shown as tiles in 5A, and the recorded GPT-2 passages for 5E */
function copyInit(d) {
  C.copy = d;
  const bytes = b64(d.store.data), n = d.store.n, items = [];
  let o = 0;
  for (let i = 0; i < n; i++) {
    const ns = bytes[o++], st = [];
    for (let k = 0; k < ns; k++) { const np = bytes[o++]; st.push([bytes.subarray(o, o + np), bytes.subarray(o + np, o + 2 * np)]); o += 2 * np; }
    items.push(st);
  }
  const st = C.store = { n, per: d.store.per, items, raw: new Float32Array(n * 784), ready: false };
  for (let i = 0; i < n; i++) st.raw.set(rasterize(items[i]), i * 784);
  st.ready = true;
  reciteInit(d.recite);
  redraw.add(drawRoom);
  drawRoom();
}

/* ---------- 5B: Stable Diffusion, recorded: a picture out of static ---------- */
const sdFile = (kind, a, b) => `sd/${kind}${a}_${b}.webp`;
const SD_START = ['A', 'B', 'C', 'D', 'E', 'F'];
function sdStop() {
  if (SD.timer) { clearInterval(SD.timer); SD.timer = 0; }
  const b = $('#sd-play'); b.textContent = 'Play from static'; b.setAttribute('aria-pressed', 'false');
}
function sdSay(k) {
  const d = SD.d, last = d.frames.length - 1, step = d.frames[k];
  if (k === last) return `Finished after ${d.steps} steps. The static is gone, and the canvas has become the picture.`;
  if (step === 0) return 'Step 0. The canvas is nothing but random static. Asked what picture lies under it, the model can only offer a vague blur.';
  const head = `After ${step} of ${d.steps} steps. `;
  if (step <= 2) return head + 'To us the canvas still looks like pure static. But a little has been cleared at each step, and the guess is starting to sort out where the big areas of colour go.';
  if (step <= 6) return head + 'The canvas is still mostly static, but the guess now shows the subject, soft and without detail. Big shapes are settled first.';
  return head + 'Now the picture shows through on the canvas too. From here the guess barely changes shape. What is left is detail.';
}
function sdRender() {
  const d = SD.d, P = d.prompts[SD.p], seed = d.seeds[SD.s], last = d.frames.length - 1, v = $('#sd-view'), g = $('#sd-guess');
  const strip = (el, kind) => { el.style.backgroundImage = `url(${sdFile(kind, SD.p, seed)})`; el.style.backgroundSize = `${last * 100}% 100%`; el.style.backgroundPosition = `${last > 1 ? SD.k / (last - 1) * 100 : 0}% 0`; };
  const whole = el => { el.style.backgroundImage = `url(${sdFile('f', SD.p, seed)})`; el.style.backgroundSize = '100% 100%'; el.style.backgroundPosition = '0 0'; };
  if (SD.k === last) { whole(v); whole(g); } else { strip(v, 's'); strip(g, 'g'); }
  const step = d.frames[SD.k];
  v.setAttribute('aria-label', SD.k === last ? `The finished picture: ${P.text}.` : step === 0 ? 'The canvas: a square of random coloured static.' : `The canvas after ${step} of ${d.steps} steps: ${step <= 2 ? 'it still looks like static' : step <= 6 ? 'mostly static, with a faint picture beginning to show' : 'a grainy picture showing through static'}.`);
  g.setAttribute('aria-label', SD.k === last ? `The finished picture: ${P.text}.` : step === 0 ? 'The model\u2019s first guess: a vague blur.' : `The model\u2019s guess after ${step} of ${d.steps} steps: ${step <= 2 ? 'soft bands of colour, the beginnings of a layout' : step <= 6 ? 'the subject is there, soft and without detail' : 'close to the finished picture'}.`);
  $('#sd-k').value = SD.k;
  $('#sd-req').textContent = '\u201c' + P.text + '\u201d';
  $('#sd-say').textContent = sdSay(SD.k);
  $$('#sd-reqs button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === SD.p)));
  $$('#sd-starts button').forEach((b, i) => { b.setAttribute('aria-pressed', String(i === SD.s)); $('img', b).src = sdFile('t', SD.p, d.seeds[i]); $('img', b).alt = `${P.label}, start ${SD_START[i]}`; });
  $$('#sd-same button').forEach((b, i) => { b.setAttribute('aria-pressed', String(i === SD.p)); $('img', b).src = sdFile('t', i, seed); $('img', b).alt = `${d.prompts[i].label}, start ${SD_START[SD.s]}`; });
  $('#sd-starts-h').textContent = `Same request, ${['no', 'one', 'two', 'three', 'four'][d.seeds.length] || d.seeds.length} different starts`;
  $('#sd-same-h').textContent = `Same static (start ${SD_START[SD.s]}), different requests`;
  new Image().src = sdFile('s', SD.p, seed); new Image().src = sdFile('g', SD.p, seed);   // have the in-between frames ready before the slider moves
}
function sdMix() {
  const d = SD.d, M = d.pairs[SD.q], v = $('#mx-view'), pb = Math.round(M.w[SD.l] * 100);
  v.src = sdFile('m', SD.q, SD.l);
  v.alt = pb === 0 ? `A picture made from the request for ${M.a}.` : pb === 100 ? `A picture made from the request for ${M.b}.` : `A picture made from an address ${100 - pb}% ${M.a} and ${pb}% ${M.b}.`;
  $('#mx-l').value = SD.l;
  $('#mx-a').textContent = M.a; $('#mx-b').textContent = M.b;
  $('#mx-say').textContent = pb === 0 ? `The address for \u201c${M.ta}\u201d, untouched.` : pb === 100 ? `The address for \u201c${M.tb}\u201d, untouched.` : `An address ${100 - pb}% \u201c${M.a}\u201d and ${pb}% \u201c${M.b}\u201d. No request in words was given for this point.`;
  $('#mx-pair-note').textContent = M.note || '';
  $$('#mx-pairs button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === SD.q)));
  $$('#mx-strip button').forEach((b, i) => { b.setAttribute('aria-pressed', String(i === SD.l)); $('img', b).src = sdFile('m', SD.q, i); $('span', b).textContent = Math.round(M.w[i] * 100) + '%'; b.setAttribute('aria-label', `${100 - Math.round(M.w[i] * 100)}% ${M.a}, ${Math.round(M.w[i] * 100)}% ${M.b}`); });
}
function sdEdit() {
  const E = SD.d.edit, V = E.variants[SD.e], v = $('#ed-view');
  v.src = sdFile('e', 0, SD.e);
  v.alt = `A picture made from the request: ${E.base} ${V.label}.`;
  $('#ed-say').replaceChildren('\u201c' + E.base + ' ', h('b', { text: V.label }), '\u201d');
  $('#ed-note').textContent = V.note;
  $$('#ed-strip button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === SD.e)));
}
/* one picture that reads two ways: the same file, shown upright or turned by 180 degrees */
function ilShow(snap) {
  const I = SD.d.illusions[SD.il], v = $('#il-view'), f = SD.ilFlip;
  if (snap) v.classList.add('snap');
  if (v.getAttribute('src') !== I.f) v.src = I.f;
  v.classList.toggle('flip', f);
  if (snap) { void v.offsetWidth; v.classList.remove('snap'); }
  v.alt = f ? `The same picture turned upside down. It now reads as ${I.down}.` : `A picture that reads as ${I.up}.`;
  $('#il-say').textContent = f ? `Upside down: ${I.down}. Not one mark has moved.` : `This way up: ${I.up}.`;
  $('#il-note').textContent = f ? I.note : `Have a good look. Then turn it over.`;
  const b = $('#il-flip'); b.textContent = f ? 'Turn it back' : 'Turn it upside down'; b.setAttribute('aria-pressed', String(f));
  $$('#il-strip button').forEach((x, i) => x.setAttribute('aria-pressed', String(i === SD.il)));
}
function sdInit(d) {
  SD.d = d; SD.k = d.frames.length - 1; SD.l = (d.levels - 1) >> 1; SD.e = 0;
  d.edit.variants.forEach((V, i) => $('#ed-strip').append(h('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': `${d.edit.base} ${V.label}`, onclick: () => { SD.e = i; sdEdit(); } },
    [h('img', { alt: '', loading: 'lazy', width: 128, height: 128, src: sdFile('e', 0, i) }), h('span', { text: V.label })])));
  sdEdit();
  SD.il = 0; SD.ilFlip = false;
  d.illusions.forEach((I, i) => $('#il-strip').append(h('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': `The picture of ${I.up} that is also ${I.down}`, onclick: () => { SD.il = i; SD.ilFlip = false; ilShow(true); } },
    [h('img', { alt: '', loading: 'lazy', width: 128, height: 128, src: I.f }), h('span', { text: `${I.up.replace(/^an? /, '')} / ${I.down.replace(/^an? /, '')}` })])));
  $('#il-flip').addEventListener('click', () => { SD.ilFlip = !SD.ilFlip; ilShow(); });
  ilShow(true);
  const thumb = (label, onclick) => h('button', { type: 'button', 'aria-pressed': 'false', onclick }, [h('img', { alt: '', loading: 'lazy', width: 192, height: 192 }), h('span', { text: label })]);
  d.prompts.forEach((P, i) => {
    $('#sd-reqs').append(h('button', { class: 'chip', type: 'button', text: P.label, 'aria-pressed': 'false', onclick: () => { sdStop(); SD.p = i; sdRender(); } }));
    $('#sd-same').append(thumb(P.label, () => { sdStop(); SD.p = i; sdRender(); }));
  });
  d.seeds.forEach((_, i) => $('#sd-starts').append(thumb('start ' + SD_START[i], () => { sdStop(); SD.s = i; sdRender(); })));
  const k = $('#sd-k'); k.max = d.frames.length - 1;
  k.addEventListener('input', () => { sdStop(); SD.k = +k.value; sdRender(); });
  $('#sd-play').addEventListener('click', ev => {
    if (SD.timer) { sdStop(); return; }
    SD.k = 0; sdRender();
    ev.currentTarget.textContent = 'Pause'; ev.currentTarget.setAttribute('aria-pressed', 'true');
    SD.timer = setInterval(() => { if (SD.k >= d.frames.length - 1) sdStop(); else { SD.k++; sdRender(); } }, 650);
  });
  d.pairs.forEach((M, i) => $('#mx-pairs').append(h('button', { class: 'chip', type: 'button', text: `${M.a} + ${M.b}`, 'aria-pressed': 'false', onclick: () => { SD.q = i; sdMix(); } })));
  for (let i = 0; i < d.levels; i++) $('#mx-strip').append(h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => { SD.l = i; sdMix(); } }, [h('img', { alt: '', loading: 'lazy', width: 128, height: 128 }), h('span')]));
  const l = $('#mx-l'); l.max = d.levels - 1;
  l.addEventListener('input', () => { SD.l = +l.value; sdMix(); });
  const m = x => (x / 1e6).toFixed(0);
  $('#sd-size').textContent = `${((d.params.unet + d.params.vae + d.params.text) / 1e9).toFixed(2)} billion dials: ${m(d.params.unet)} million in the part that clears static, ${m(d.params.text)} million in the part that reads the request and ${m(d.params.vae)} million in the part that paints the final picture`;
  sdRender(); sdMix();
}

/* ---------- 5C: a model that draws ---------- */
const GQ = 64, GEND = 128, GBOS = 129, GYN = 64, GE = 96, GC = 32, GH = 256, GM = 192, GT = 96, GV = 16, GNS = 32;
function genNew(cls, cvec) {
  return { cls, h: new Float32Array(GH), h2: new Float32Array(GH), map: new Float32Array(GV * GV), px: 0, py: 0, xt: GBOS, yt: GYN, t: 0, strokes: [], done: false, heat: null, last: null, cvec: cvec || GN.w.ec.subarray(cls * GC, (cls + 1) * GC) };
}
/* run the network once: its scores for the next pen point, given the last point, the word and the map of where the pen has been */
function genThink(st) {
  const w = GN.w, nIn = GE + GC + GV * GV, x = new Float32Array(nIn);
  for (let k = 0; k < GE; k++) x[k] = w.ex[st.xt * GE + k] + w.ey[st.yt * GE + k];
  x.set(st.cvec, GE); x.set(st.map, GE + GC);
  const h1 = st.h = gruStep(w, x, nIn, st.h, GH), h2 = st.h2 = gruStep(GN.w2, h1, GH, st.h2, GH), hid = affine(w.mix, GN.zero, h2, GH, GH);
  for (let j = 0; j < GH; j++) hid[j] += h1[j];
  const a = affine(w.aw, w.ab, hid, GM, GH), m = new Float32Array(GM);
  return {
    lx: affine(w.hxw, w.hxb, hid, 2 * GQ + 1, GH),
    ly: xt => { for (let k = 0; k < GM; k++) { const v = a[k] + w.ux[xt * GM + k]; m[k] = v > 0 ? v : 0; } return affine(w.hyw, w.hyb, m, GQ, GM); }
  };
}
/* put the pen at the chosen point, and mark the cells of the 16 by 16 map that the move passed through (whole-number sums, the same as in training) */
function genPut(st, xt, y) {
  const nx = xt % GQ, fresh = xt >= GQ || !st.strokes.length, x0 = fresh ? nx : st.px, y0 = fresh ? y : st.py;
  for (let k = 0; k <= GNS; k++) st.map[((y0 * GNS + (y - y0) * k) >> 7) * GV + ((x0 * GNS + (nx - x0) * k) >> 7)] = 1;
  const X = nx * 4 + 2, Y = y * 4 + 2;
  if (fresh) st.strokes.push([[], []]);
  const cur = st.strokes[st.strokes.length - 1];
  cur[0].push(X); cur[1].push(Y);
  st.px = nx; st.py = y; st.last = [X, Y]; st.xt = xt; st.yt = y; st.t++;
}
/* keep the likeliest outcomes that together hold `top` of the chance, and drop the long tail of unlikely ones */
function nucleus(p, top) {
  if (!(top < 1)) return p;
  const idx = Array.from(p.keys()).sort((a, b) => p[b] - p[a]), out = new Float32Array(p.length);
  let acc = 0;
  for (const i of idx) { if (acc >= top) break; out[i] = p[i]; acc += p[i]; }
  for (let i = 0; i < out.length; i++) out[i] /= acc;
  return out;
}
/* chances for the next x token. The three-way choice (carry on the stroke, start a new one, stop) keeps the model's own odds;
   only the choice of where, within a kind, is sharpened. Sharpening everything made it scribble on the spot and forget to stop. */
function genOdds(lx, temp) {
  const p = softmax(lx, 1), out = new Float32Array(p.length);
  for (const a of [0, GQ]) {
    let m = 0;
    for (let i = a; i < a + GQ; i++) m += p[i];
    if (!(m > 0)) continue;
    const q = softmax(lx.subarray(a, a + GQ), temp);
    for (let i = 0; i < GQ; i++) out[a + i] = m * q[i];
  }
  out[GEND] = p[GEND];
  return out;
}
function genStep(st, wantHeat) {
  const { lx, ly } = genThink(st);
  if (st.t === 0) { for (let o = 0; o < GQ; o++) lx[o] = -1e9; lx[GEND] = -1e9; }   // the first point always starts a stroke
  if (st.t >= GT) for (let o = 0; o < GEND; o++) lx[o] = -1e9;                      // length limit
  const px = nucleus(genOdds(lx, GN.temp), GN.topP), yDist = xt => nucleus(softmax(ly(xt), GN.temp), GN.topP);
  if (wantHeat) {
    const heat = new Float32Array(GQ * GQ);
    for (let xt = 0; xt < GEND; xt++) {
      if (px[xt] < 2e-4) continue;
      const py = yDist(xt), xx = xt % GQ;
      for (let y = 0; y < GQ; y++) heat[y * GQ + xx] += px[xt] * py[y];
    }
    st.heat = heat;
  }
  const xt = pick(px);
  if (xt === GEND) { st.done = true; return; }
  genPut(st, xt, pick(yDist(xt)));
}
function genQuick(cls, cvec) { const st = genNew(cls, cvec); while (!st.done) genStep(st, false); return st; }
/* for checking the page's arithmetic against the training code: feed in a fixed start of a drawing and return the raw scores for the next point */
function genForce(cls, xs, ys, xnext) {
  const st = genNew(cls);
  for (let i = 0; i < xs.length; i++) { genThink(st); genPut(st, xs[i], ys[i]); }
  const o = genThink(st);
  return { lx: Array.from(o.lx), ly: Array.from(o.ly(xnext)), map: Array.from(st.map) };
}
function genJudge(strokes) {
  if (!V.w) return null;
  const img = rasterize(strokes);
  return img ? classify(forward(img).g, null) : null;
}
function genDraw() {
  const st = GN.cur;
  if (!st) return;
  const { ctx, w, h: hh } = fit($('#gn-cv'));
  ctx.clearRect(0, 0, w, hh);
  const m = w * 0.07, sc = (w - 2 * m) / 256;
  if (GN.showHeat && st.heat && !st.done) {
    let mx = 1e-9;
    for (let k = 0; k < st.heat.length; k++) if (st.heat[k] > mx) mx = st.heat[k];
    const c = T.rgb.model, cell = 4 * sc;
    for (let y = 0; y < GQ; y++) for (let x = 0; x < GQ; x++) {
      const v = st.heat[y * GQ + x] / mx;
      if (v < 0.015) continue;
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${(Math.sqrt(v) * 0.8).toFixed(3)})`;
      ctx.fillRect(m + x * cell, m + y * cell, cell + 0.6, cell + 0.6);
    }
  }
  ctx.lineWidth = Math.max(2, w * 0.014); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = ctx.fillStyle = T.ink;
  for (const [xs, ys] of st.strokes) {
    if (xs.length === 1) { ctx.beginPath(); ctx.arc(m + xs[0] * sc, m + ys[0] * sc, ctx.lineWidth / 2, 0, 7); ctx.fill(); continue; }
    penPath(ctx, xs, ys, sc, m, m); ctx.stroke();
  }
  if (!st.done && st.last) {
    ctx.beginPath(); ctx.arc(m + st.last[0] * sc, m + st.last[1] * sc, Math.max(4, w * 0.016), 0, 7);
    ctx.fillStyle = T.model; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = T.panel; ctx.stroke();
  }
}
function genFinish() {
  const st = GN.cur, say = $('#gn-say'), name = GN.d.classes[st.cls], res = genJudge(st.strokes);
  genDraw();
  say.textContent = '';
  say.append(`Done in ${st.t} pen points. `);
  if (res) say.append('The recogniser from exhibit 2 calls it ', h('b', { text: V.cls[res.top] }), ` (${pct(res.p[res.top])}).`, res.top === st.cls ? '' : ` It was asked for \u201c${name}\u201d. Not every attempt works.`);
}
function genRun(animate) {
  clearTimeout(GN.timer);
  const st = GN.cur = genNew(GN.cls), say = $('#gn-say'), name = GN.d.classes[GN.cls];
  if (!animate) { while (!st.done) genStep(st, false); genFinish(); return; }
  const tick = () => {
    genStep(st, GN.showHeat);
    if (st.done) { genFinish(); return; }
    genDraw();
    say.textContent = `Drawing \u201c${name}\u201d: pen point ${st.t}\u2026`;
    GN.timer = setTimeout(tick, GN.showHeat ? 85 : 22);
  };
  tick();
}
function genSheet() {
  const run = GN.sheetRun = (GN.sheetRun || 0) + 1, cls = GN.cls, name = GN.d.classes[cls];
  let hits = 0, judged = 0, k = 0;
  $('#gn-sheet-h').textContent = `Twelve more \u201c${name}\u201d drawings, made just now`;
  $('#gn-sheet-note').textContent = '\u00a0';
  const one = () => {                              // one drawing per turn, so the page stays responsive while they are made
    if (run !== GN.sheetRun) return;               // a newer request has taken over
    const f = GN.sheet[k], st = genQuick(cls), res = genJudge(st.strokes);
    f.strokes = st.strokes;
    drawStrokes(f.cv, st.strokes);
    f.cap.textContent = res ? V.cls[res.top] : '';
    if (res) { judged++; if (res.top === cls) hits++; }
    if (++k < GN.sheet.length) setTimeout(one, 0);
    else if (judged) $('#gn-sheet-note').textContent = `Under each is what the recogniser from exhibit 2 calls it. It names ${hits} of these ${judged} \u201c${name}\u201d.`;
  };
  one();
}
/* one stroke of a drawing, shown in place: the rest of the drawing is drawn faintly behind it */
function drawPiece(cv, all, k) {
  const { ctx, w, h: hh } = fit(cv);
  ctx.clearRect(0, 0, w, hh);
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const [xs, ys] of all) for (let i = 0; i < xs.length; i++) {
    if (xs[i] < minx) minx = xs[i]; if (xs[i] > maxx) maxx = xs[i];
    if (ys[i] < miny) miny = ys[i]; if (ys[i] > maxy) maxy = ys[i];
  }
  const m = w * 0.14, sc = (w - 2 * m) / Math.max(maxx - minx, maxy - miny, 1);
  const ox = w / 2 - (minx + maxx) / 2 * sc, oy = hh / 2 - (miny + maxy) / 2 * sc;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  all.forEach(([xs, ys], i) => {
    const on = k < 0 || i === k;
    if (!on && k >= 0) { ctx.globalAlpha = 0.22; ctx.lineWidth = Math.max(1, w * 0.016); } else { ctx.globalAlpha = 1; ctx.lineWidth = Math.max(1.25, w * (k < 0 ? 0.024 : 0.034)); }
    ctx.strokeStyle = ctx.fillStyle = on && k >= 0 ? T.model : T.ink;
    if (xs.length === 1) { ctx.beginPath(); ctx.arc(xs[0] * sc + ox, ys[0] * sc + oy, Math.max(ctx.lineWidth * 0.9, 2), 0, 7); ctx.fill(); }
    else { penPath(ctx, xs, ys, sc, ox, oy); ctx.stroke(); }
  });
  ctx.globalAlpha = 1;
}
/* the stroke-by-stroke check against the training set */
function genPieces(d) {
  const P = d.pieces, E = P.example, name = d.classes[E.c], host = $('#gn-pieces');
  GN.pieces = [];
  $('#gn-pc-train').textContent = nfmt(P.train);
  $('#gn-pc-h').textContent = `One of the model\u2019s ${name}s, taken apart: ${E.strokes.length} strokes`;
  const tile = (k, kids, cls) => { const cv = h('canvas', { role: 'img', 'aria-label': k < 0 ? `A ${name} drawn by the model` : `Stroke ${k + 1} of the ${name}` }); host.append(h('figure', { class: cls || '' }, [cv, h('figcaption', {}, kids)])); GN.pieces.push({ cv, k }); };
  tile(-1, [h('b', { text: 'The whole drawing' }), `${E.strokes.length} strokes`], 'whole');
  E.strokes.forEach((s, k) => tile(k, [h('b', { text: `${s[0].length} point${s[0].length === 1 ? '' : 's'}` }), E.twin[k] ? h('span', { class: 'tw', text: 'has a twin in training' }) : 'nowhere in training']));
  const cell = o => `${nfmt(o.found)} of ${nfmt(o.n)}`, lab = b => b.b >= 96 ? `${b.a} points or more` : b.b === b.a + 1 ? `${b.a} or ${b.b} points` : `${b.a} to ${b.b} points`;
  $('#gn-pc-tbl tbody').replaceChildren(...P.buckets.map(b => h('tr', {}, [h('td', { text: lab(b) }), h('td', { class: 'num', text: cell(b.model) }), h('td', { class: 'num', text: cell(b.people) })])));
  const m = P.model, q = P.people, note = $('#gn-pc-note');
  note.replaceChildren(h('b', { text: `Of the model\u2019s ${nfmt(m.n)} strokes of five points or more, ${nfmt(m.found)} turn up anywhere in the training set. ` }),
    `For fresh drawings by people, held back from training, it is ${nfmt(q.found)} of ${nfmt(q.n)}. The model\u2019s pieces are no more second-hand than a stranger\u2019s. The shortest strokes nearly always have a twin, for people and model alike: there are only so many ways to draw a dot or one straight line. Near misses tell the same story. The model\u2019s longer strokes sit a typical ${m.near.toFixed(2)} grid squares from the closest stroke in training, and people\u2019s ${q.near.toFixed(2)}. Every one of the ${nfmt(P.n)} drawings has at least one longer stroke that exists nowhere in the training set.`);
}
function genRedraw() {
  genDraw();
  if (GN.pieces) GN.pieces.forEach(p => drawPiece(p.cv, GN.d.pieces.example.strokes, p.k));
  GN.sheet.forEach(f => { if (f.strokes) drawStrokes(f.cv, f.strokes); });
  GN.pairs.forEach(p => { drawStrokes(p.a, p.gen); drawStrokes(p.b, p.near); });
}
function genInit(d) {
  GN.d = d; GN.temp = d.temp; GN.topP = d.topP || 1; GN.cls = d.start || 0;
  GN.w = {}; for (const k in d.w) GN.w[k] = f16(d.w[k]);
  GN.w2 = { wih: GN.w.wih2, whh: GN.w.whh2, bih: GN.w.bih2, bhh: GN.w.bhh2 }; GN.zero = new Float32Array(GH);
  $('#gn-params').textContent = nfmt(d.params);
  const box = $('#gn-classes');
  d.classes.forEach((name, i) => box.append(h('button', {
    class: 'chip', type: 'button', text: name, 'aria-pressed': String(i === GN.cls),
    onclick: e => { GN.cls = i; $$('button', box).forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); genRun(!reduceMotion.matches); genSheet(); }
  })));
  const sheet = $('#gn-sheet');
  for (let k = 0; k < 12; k++) {
    const cv = h('canvas'), cap = h('figcaption');
    sheet.append(h('figure', {}, [cv, cap]));
    GN.sheet.push({ cv, cap, strokes: null });
  }
  $('#gn-go').addEventListener('click', () => genRun(!reduceMotion.matches));
  $('#gn-more').addEventListener('click', genSheet);
  const slow = $('#gn-slow');
  slow.addEventListener('click', () => { GN.showHeat = !GN.showHeat; slow.setAttribute('aria-pressed', String(GN.showHeat)); genDraw(); });
  // the recorded check against the training set
  const pairs = $('#gn-pairs'), unpack = flat => flat.map(([xs, ys]) => [xs, ys]);
  d.pairs.forEach(p => {
    const a = h('canvas', { role: 'img', 'aria-label': `A ${d.classes[p.c]} drawn by the model` }), b = h('canvas', { role: 'img', 'aria-label': 'The closest training drawing' });
    pairs.append(h('div', { class: 'pair' + (p.closest ? ' hot' : '') }, [
      h('div', { class: 'w', text: p.closest ? `${d.classes[p.c]} \u00b7 the closest pair we found` : d.classes[p.c] }),
      h('div', { class: 'two' }, [a, b]),
      h('div', { class: 'cap' }, [h('span', { text: 'model drew' }), h('span', { text: 'nearest in training' })])
    ]));
    GN.pairs.push({ a, b, gen: unpack(p.gen), near: unpack(p.near) });
  });
  const s = d.check, note = $('#gn-check-note');
  note.textContent = '';
  note.append(h('b', { text: `${s.exact === 0 ? 'None' : nfmt(s.exact)} of the ${nfmt(s.n)} drawings matched a training drawing point for point. ` }),
    `To judge near-copies we gave each drawing an overlap score against its closest match in the training set: 0% means no ink in common, 100% means identical. The model\u2019s drawings score ${Math.round(s.genMedian * 100)}% in the typical case. For comparison, ${nfmt(s.nHuman)} fresh drawings by people, held back from training, score ${Math.round(s.humanMedian * 100)}% against the same training set. `,
    s.verdict);
  genPieces(d);
  redraw.add(genRedraw);
  GN.ready = true;
  GN.pendingSheet = !V.w;
  genRun(false);
  genSheet();
  GN.pairs.forEach(p => { drawStrokes(p.a, p.gen); drawStrokes(p.b, p.near); });
  GN.pieces.forEach(p => drawPiece(p.cv, d.pieces.example.strokes, p.k));
}

/* ---------- 5D: a model that invents names ---------- */
const NA = '.abcdefghijklmnopqrstuvwxyz';
function nmNext(st, tok) {
  const d = NM.d;
  st.h = gruStep(NM.w, NM.w.e.subarray(tok * d.E, (tok + 1) * d.E), d.E, st.h, d.H);
  return affine(NM.w.ow, NM.w.ob, st.h, 27, d.H);
}
function nmSample(temp) {
  for (;;) {
    const st = { h: new Float32Array(NM.d.H) }, steps = [];
    let tok = 0, name = '';
    for (let i = 0; i < 18; i++) {
      const p = softmax(nmNext(st, tok), temp);
      tok = i === 17 ? 0 : pick(p);
      steps.push({ p, tok });
      if (!tok) break;
      name += NA[tok];
    }
    if (name) return { name, steps };
  }
}
function nmProb(name) {
  const st = { h: new Float32Array(NM.d.H) };
  let tok = 0, lp = 0;
  for (let i = 0; i <= name.length; i++) {
    const p = softmax(nmNext(st, tok), 1);
    tok = i < name.length ? NA.indexOf(name[i]) : 0;
    lp += Math.log(p[tok]);
  }
  return Math.exp(lp);
}
const nmKind = name => NM.train.has(name) ? 'trn' : NM.held.has(name) ? 'held' : 'fresh';
const NM_KIND = { fresh: 'new: on neither list', held: 'a real name it was never shown', trn: 'on its training list' };
function nmAdd(name) {
  const k = nmKind(name), list = $('#nm-list');
  NM.tally[k]++;
  list.prepend(h('li', { title: NM_KIND[k] }, [h('i', { class: 'kd ' + k, 'aria-hidden': 'true' }), name, h('span', { class: 'vh', text: ', ' + NM_KIND[k] })]));
  while (list.children.length > 60) list.lastChild.remove();
  const t = $('#nm-tally'), n = NM.tally.fresh + NM.tally.held + NM.tally.trn;
  t.textContent = '';
  [['fresh', 'new'], ['held', 'real, never shown to it'], ['trn', 'on its training list']].forEach(([key, label]) =>
    t.append(h('span', {}, [h('i', { class: 'kd ' + key, 'aria-hidden': 'true' }), ' ', h('b', { text: String(NM.tally[key]) }), ` ${label}`])));
  t.append(h('span', { class: 'of', text: `of ${n} so far` }));
}
function nmShow(name, step, done) {
  const big = $('#nm-big');
  big.textContent = '';
  big.append(name || '\u00a0');
  if (!done) big.append(h('span', { class: 'cur', 'aria-hidden': 'true' }));
  $('#nm-gh').textContent = done ? `After \u201c${name}\u201d it chose to stop. Its chances were:` : name ? `Its chances for the letter after \u201c${name}\u201d` : 'Its chances for the first letter';
  const box = $('#nm-next'), order = Array.from(step.p, (v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 6);
  if (!order.some(o => o[1] === step.tok)) order[5] = [step.p[step.tok], step.tok];
  box.textContent = '';
  order.forEach(([v, i]) => box.append(
    h('span', { class: i === step.tok ? 'ans' : '', text: i ? NA[i] : 'stop here' }),
    h('span', { class: 'bar' }, h('i', { style: `width:${(v * 100).toFixed(1)}%` })),
    h('span', { class: 'v', text: pct(v) })));
}
function nmOneSlow() {
  clearTimeout(NM.timer);
  const s = nmSample(NM.temp);
  if (reduceMotion.matches) { nmShow(s.name, s.steps[s.steps.length - 1], true); nmAdd(s.name); return; }
  let i = 0;
  const tick = () => {
    const last = i === s.steps.length - 1;
    nmShow(s.name.slice(0, i), s.steps[i], last);
    if (last) { nmAdd(s.name); return; }
    i++;
    NM.timer = setTimeout(tick, 520);
  };
  tick();
}
function nmMany(n) {
  clearTimeout(NM.timer);
  let s;
  for (let k = 0; k < n; k++) { s = nmSample(NM.temp); nmAdd(s.name); }
  nmShow(s.name, s.steps[s.steps.length - 1], true);
}
function nmAsk() {
  const out = $('#nm-ask-out'), name = cleanWord($('#nm-ask').value);
  out.textContent = '';
  if (!/^[a-z]{1,15}$/.test(name)) { out.append('Type a name using the letters a to z only, up to 15 of them.'); return; }
  const k = nmKind(name), p = nmProb(name);
  out.append('At the normal setting the model would write ', h('span', { class: 'tok', text: name }), ` about ${oneIn(p).replace('1 in ', 'once in every ')} tries. `,
    k === 'trn' ? 'This name was on its training list.' : k === 'held' ? 'This is one of the real names we hid from it. It has never seen it.' : 'This name is on neither list. It has never seen it.');
}
function namesInit(d) {
  NM.d = d;
  NM.w = {}; for (const k in d.w) NM.w[k] = f32(d.w[k]);
  NM.train = new Set(d.train.split(' ')); NM.held = new Set(d.held.split(' '));
  $('#nm-ntrain').textContent = nfmt(d.nTrain); $('#nm-nheld').textContent = nfmt(d.nHeld);
  $('#nm-one').addEventListener('click', nmOneSlow);
  $('#nm-many').addEventListener('click', () => nmMany(20));
  $$('[data-nt]').forEach(b => b.addEventListener('click', () => { NM.temp = +b.dataset.nt; $$('[data-nt]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); }));
  $('#nm-ask-go').addEventListener('click', nmAsk);
  $('#nm-ask').addEventListener('keydown', e => { if (e.key === 'Enter') nmAsk(); });
  const s = d.stats['1.0'], lo = d.stats['0.6'], hi = d.stats['1.2'], note = $('#nm-note');
  note.textContent = '';
  note.append(h('b', { text: 'The bigger count. ' }),
    `We ran it ${nfmt(Math.round(s.n / 1000) * 1000)} times at the normal setting. ${Math.round(s.new * 100)}% of what it wrote was on neither list, ${Math.round(s.inTrain * 100)}% was on its training list and ${Math.round(s.held * 100)}% were real names from the hidden ${nfmt(d.nHeld)}. Along the way it wrote ${nfmt(s.distinctHeld)} of the hidden names, such as `,
    ...d.heldExamples.slice(0, 4).flatMap((w, i, a) => [h('span', { class: 'tok', text: w }), i < a.length - 1 ? ', ' : '']),
    `. Nobody gave it those. It also wrote ${Math.round(s.distinctTrain / d.nTrain * 100)}% of the names it did train on, against ${Math.round(s.distinctHeld / d.nHeld * 100)}% of the hidden ones, so training on a name does give it an edge. Most of what it knows is what names are like in general. The dice matter too: set to cautious, ${Math.round(lo.inTrain * 100)}% of its output is on the training list, and set to adventurous, ${Math.round(hi.new * 100)}% is new.`);
  $('#pt-held').textContent = `In exhibit 5D the names model wrote ${nfmt(s.distinctHeld)} real names that had been hidden from it. A list cannot contain what was never put on it. Only a sense of what names are like can produce them.`;
  nmMany(20);
  nmAsk();
  plantInit(d.dup);
  twReady(); lvReady();
}

/* ---------- 5E: when it does copy ---------- */
function plantInit(dup) {
  C.dup = dup;
  $('#pl-name').textContent = dup.name;
  const rows = $('#pl-rows');
  dup.runs.forEach(r => rows.append(
    h('span', { class: 'k', text: r.n === 0 ? 'never planted' : r.n === 1 ? 'planted once' : `planted ${nfmt(r.n)} times` }),
    h('span', { class: 'v', text: oneIn(r.p) + ' tries' })));
  const a = dup.runs[0], b = dup.runs.find(r => r.n === 10), c = dup.runs[dup.runs.length - 1], one = dup.runs.find(r => r.n === 1), note = $('#pl-note');
  note.textContent = '';
  note.append(`Left out of training, the name would come up about once in ${oneIn(a.p).slice(5)} tries: never, in practice. Seen once it is still ${oneIn(one.p)}. Seen ten times it is ${oneIn(b.p)}, and seen ${nfmt(c.n)} times the model writes it about once in every ${oneIn(c.p).slice(5)} tries. `, h('b', { text: 'Repetition is what turns learning into reciting.' }));
  redraw.add(drawPlant);
  drawPlant();
}
function drawPlant() {
  const dup = C.dup, svg = $('#pl-chart');
  if (!dup) return;
  svg.textContent = '';
  const VW = 440, VH = 280, ml = 118, mr = 16, mt = 14, mb = 50, n = dup.runs.length, lo = -18, hi = 0;
  const X = i => ml + (i + 0.5) / n * (VW - ml - mr), Y = lg => mt + (hi - lg) / (hi - lo) * (VH - mt - mb);
  const txt = 'font-size:12px;font-variant-numeric:tabular-nums';
  [[0, 'every try'], [-3, '1 in a thousand'], [-6, '1 in a million'], [-9, '1 in a billion'], [-12, '1 in a trillion'], [-15, '1 in a quadrillion'], [-18, '1 in a quintillion']].forEach(([lg, label]) => {
    svg.append(s('line', { x1: ml, x2: VW - mr, y1: Y(lg), y2: Y(lg), stroke: 'var(--grid)', 'stroke-width': 1 }));
    svg.append(s('text', { x: ml - 8, y: Y(lg) + 4, 'text-anchor': 'end', style: txt, fill: 'var(--ink-2)' }, label));
  });
  dup.runs.forEach((r, i) => svg.append(s('text', { x: X(i), y: VH - mb + 18, 'text-anchor': 'middle', style: txt, fill: 'var(--ink-2)' }, nfmt(r.n))));
  svg.append(s('text', { x: ml + (VW - ml - mr) / 2, y: VH - 10, 'text-anchor': 'middle', style: 'font-size:12px', fill: 'var(--ink-2)' }, 'copies of the name planted in the training list'));
  const pts = dup.runs.map((r, i) => [X(i), Y(Math.log10(r.p))]);
  svg.append(s('polyline', { points: pts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' '), fill: 'none', stroke: 'var(--model)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  pts.forEach(p => svg.append(s('circle', { cx: p[0], cy: p[1], r: 4.5, fill: 'var(--model)', stroke: 'var(--panel)', 'stroke-width': 2 })));
}
function reciteInit(items) {
  const box = $('#rc-rows'), mx = Math.max(...items.map(it => it.longest), 1);
  const show = it => {
    $$('button', box).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === it.id)));
    const out = $('#rc-text'), words = it.out.split(' ');
    out.textContent = '';
    const cont = h('p');
    words.forEach((wd, i) => cont.append(it.mark[i] === '1' ? h('mark', { text: wd }) : wd, ' '));
    out.append(h('span', { class: 'k', text: 'We gave GPT-2' }), h('p', { class: 'given', text: it.prompt + ' \u2026' }),
      h('span', { class: 'k', text: 'GPT-2 carried on' + (it.copied ? '. Marked: runs of four or more words identical to the original' : '. No run of four words matches the original') }), cont,
      h('span', { class: 'k', text: 'The original carries on' }), h('p', { class: 'given', text: it.ref + ' \u2026' }));
  };
  [['famous', 'Openings quoted all over the internet'], ['plain', 'Ordinary paragraphs from the middle of well-known books']].forEach(([kind, title]) => {
    box.append(h('p', { class: 'rc-h', text: title }));
    items.filter(it => it.kind === kind).forEach(it => box.append(h('button', { type: 'button', class: 'rc-row', 'data-id': it.id, 'aria-pressed': 'false', onclick: () => show(it) }, [
      h('span', { class: 'nm', text: it.title }),
      h('span', { class: 'tr' }, h('i', { style: `width:${(it.longest / mx * 100).toFixed(1)}%` })),
      h('span', { class: 'v', text: it.longest === 1 ? '1 word' : `${it.longest} words` })
    ])));
  });
  show(items[0]);
  const long = k => items.filter(it => it.kind === k && it.longest >= 10).length, nF = items.filter(it => it.kind === 'famous').length, nP = items.length - nF;
  const num = n => ['none', 'one', 'two', 'three', 'four', 'five'][n] || String(n), note = $('#rc-note');
  note.textContent = '';
  note.append(h('b', { text: `GPT-2 recited ${num(long('famous'))} of the ${num(nF)} famous openings at length, and ${num(long('plain'))} of the ${num(nP)} ordinary paragraphs. ` }),
    'Being famous is not enough on its own: it carried on some of the best-known lines in English in its own words. GPT-2\u2019s training text was never released in full, so we cannot count how often each passage appeared in it. The published studies below did count.');
}
function sec5Sync() {
  // the pieces of section 5 that need two data files
  if (V.w) drawRoom();
  if (V.w && GN.ready && GN.pendingSheet) { GN.pendingSheet = false; genFinish(); genSheet(); }
}

/* ---------- 5F: twins trained on lists with no name in common ---------- */
const TW = { n: 30, N: 10, nets: {}, dice: null, out: [] };
const TW_KIND = { trn: 'on its own training list', held: 'a real name it was never shown', fresh: 'on no list' };
/* weights arrive as 16-bit whole numbers with one scale per table */
function i16(str, s) {
  const b = b64(str), n = b.length >> 1, out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v = b[2 * i] | (b[2 * i + 1] << 8); if (v > 32767) v -= 65536; out[i] = v * s; }
  return out;
}
/* the same scramble the training script used to deal the list into two halves */
function mix32(s) {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; x ^= x >>> 16;
  return x >>> 0;
}
function twNet(n, tag) {
  const key = n + tag;
  if (!TW.nets[key]) { const src = TW.d.live[n][tag], w = {}; for (const k in src) w[k] = i16(src[k].q, src[k].s); TW.nets[key] = w; }
  return TW.nets[key];
}
/* every names model on this page has the same shape, so the sizes are read off the weights */
const twH = w => w.bih.length / 3;
function twStep(w, st, tok) {
  const H = twH(w), E = w.e.length / 27;
  st.h = gruStep(w, w.e.subarray(tok * E, (tok + 1) * E), E, st.h, H);
  return affine(w.ow, w.ob, st.h, 27, H);
}
/* One name from one model. dice[t][k] is a random bonus for option k at letter t, and both models of a pair get the same bonuses.
   A model takes the option whose own score plus bonus is highest, which is an exact draw from its own odds.
   A name has at least one letter and at most 17. */
function twWrite(w, dice) {
  const st = { h: new Float32Array(twH(w)) };
  let tok = 0, name = '';
  for (let t = 0; t < 17; t++) {
    const l = twStep(w, st, tok);
    let best = 0, bv = -Infinity;
    for (let k = t ? 0 : 1; k < 27; k++) { const v = l[k] + dice[t][k]; if (v > bv) { bv = v; best = k; } }
    if (!best) break;
    tok = best; name += NA[tok];
  }
  return name;
}
function twLogProb(w, name) {
  const st = { h: new Float32Array(twH(w)) };
  let tok = 0, lp = 0;
  for (let i = 0; i <= name.length; i++) {
    const p = softmax(twStep(w, st, tok), 1);
    tok = i < name.length ? NA.indexOf(name[i]) : 0;
    lp += Math.log(p[tok]);
  }
  return lp;
}
function twNext(w, pre) {
  const st = { h: new Float32Array(twH(w)) };
  let l = twStep(w, st, 0);
  for (const c of pre) l = twStep(w, st, NA.indexOf(c));
  return softmax(l, 1);
}
function twDice(n) {
  return Array.from({ length: n }, () => Array.from({ length: 17 }, () => Float64Array.from({ length: 27 }, () => -Math.log(-Math.log(Math.random() || 1e-300)))));
}
function twRoll() { TW.dice = twDice(TW.N); }
function twKind(name, tag, n = TW.n) {
  const r = TW.rank.get(name);
  return r && r[0] === tag && r[1] < n ? 'trn' : r || NM.held.has(name) ? 'held' : 'fresh';
}
/* One row per roll of the dice: what each of two models wrote, with the letters they share marked.
   who names the two writers for screen readers; kind, if given, returns the dot to show beside a name. */
function twRows(list, out, who, kind) {
  let same = 0, start = 0;
  list.textContent = '';
  out.forEach(([a, b]) => {
    let c = 0;
    while (c < a.length && c < b.length && a[c] === b[c]) c++;
    same += a === b; start += c >= 2;   // c >= 2: both names have two letters or more and those two match
    const cell = (i, name) => {
      const k = kind ? kind(name, i) : '';
      return h('span', { class: 'nm' }, [...(k ? [h('i', { class: 'kd ' + k, 'aria-hidden': 'true' })] : []), h('span', { class: 'vh', text: who[i] + ': ' }),
        h('span', {}, [...(c ? [h('b', { text: name.slice(0, c) })] : []), h('span', { class: 'rest', text: name.slice(c) })]), h('span', { class: 'vh', text: k ? `, ${TW_KIND[k]}. ` : '. ' })]);
    };
    list.append(h('li', { class: 'tw-row' }, [cell(0, a), cell(1, b), h('span', { class: 'tw-same', text: a === b ? 'same' : '' })]));
  });
  return { same, start };
}
/* the six likeliest next letters for either of two models, as paired bars */
function twPairBars(box, pa, pb, who) {
  const order = Array.from(pa, (v, i) => i).sort((i, j) => Math.max(pa[j], pb[j]) - Math.max(pa[i], pb[i])).slice(0, 6);
  box.textContent = '';
  order.forEach(i => box.append(
    h('span', { text: i ? NA[i] : 'stop here' }),
    h('span', { class: 'tw-pair', 'aria-hidden': 'true' }, [h('i', { class: 'a', style: `width:${(pa[i] * 100).toFixed(1)}%` }), h('i', { class: 'b', style: `width:${(pb[i] * 100).toFixed(1)}%` })]),
    h('span', { class: 'v' }, [h('span', { class: 'vh', text: who[0] + ' ' }), pct(pa[i]), ' / ', h('span', { class: 'vh', text: who[1] + ' ' }), pct(pb[i])])));
}
const twPrefix = sel => cleanWord($(sel).value).replace(/[^a-z]/g, '').slice(0, 12);
function twDraw() {
  const A = twNet(TW.n, 'A'), B = twNet(TW.n, 'B'), N = TW.N;
  TW.out = TW.dice.map(d => [twWrite(A, d), twWrite(B, d)]);
  const { same, start } = twRows($('#tw-list'), TW.out, ['Twin A', 'Twin B'], (name, i) => twKind(name, 'AB'[i]));
  const own = TW.out.reduce((s, [a, b]) => s + (twKind(a, 'A') === 'trn') + (twKind(b, 'B') === 'trn'), 0);
  const say = $('#tw-say'), sizes = TW.d.sizes.filter(n => TW.d.live[n]), first = TW.n === sizes[0], last = TW.n === sizes[sizes.length - 1];
  say.textContent = '';
  say.append(h('b', { text: `${own} of ${2 * N}` }), ' names here came straight off their writer\u2019s own list. ',
    same ? `${same} of the ${N} pairs ${same === 1 ? 'is' : 'are'} the same name, letter for letter` : 'No pair is the same name',
    `, and ${start} of the ${N} begin${start === 1 ? 's' : ''} with the same two letters. `,
    first ? 'This is the copy machine of the myth. Now give them more names: the dice stay as they are.' : last ? 'Neither twin has seen one name the other learned from.' : '');
  $$('#tw-sizes button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.n === TW.n)));
  $$('#tw-tbl tbody tr').forEach(r => r.classList.toggle('on', +r.dataset.n === TW.n));
  twBars();
}
function twBars() {
  const pre = twPrefix('#tw-pre');
  $('#tw-gh').textContent = pre ? `Each twin\u2019s chances for the letter after \u201c${pre}\u201d, with ${nfmt(TW.n)} names each` : `Each twin\u2019s chances for the first letter, with ${nfmt(TW.n)} names each`;
  twPairBars($('#tw-bars'), twNext(twNet(TW.n, 'A'), pre), twNext(twNet(TW.n, 'B'), pre), ['twin A', 'twin B']);
}
function twReady() {
  if (!TW.d || !NM.train || TW.rank) return;
  const order = [...NM.train].map(n => [mix32(n), n]).sort((x, y) => x[0] - y[0] || (x[1] < y[1] ? -1 : 1));
  TW.rank = new Map(order.map(([, n], i) => [n, [i % 2 ? 'B' : 'A', i >> 1]]));
  const d = TW.d, both = (r, a, b) => (r[a] + r[b]) / 2, times = x => (x >= 100 ? nfmt(+x.toPrecision(2)) : +x.toPrecision(2)) + ' times';
  const share = (v, r) => { const c = Math.round(v * r.pairs); return c === 0 ? 'never' : c < 50 ? `${c} in ${nfmt(r.pairs)}` : pct1(v); };
  const own = (r, words) => { const v = both(r, 'ownA', 'ownB'); return v > 0.999 && v < 1 ? (words ? 'more than 99.9%' : '>99.9%') : pct1(v); };
  d.runs.forEach(r => $('#tw-tbl tbody').append(h('tr', { 'data-n': r.n }, [h('td', { class: 'num', text: nfmt(r.n) }), h('td', { class: 'num', text: own(r) }), h('td', { class: 'num', text: share(r.start2, r) }), h('td', { class: 'num', text: share(r.same, r) })])));
  d.sizes.filter(n => d.live[n]).forEach(n => $('#tw-sizes').append(h('button', { class: 'chip', type: 'button', 'data-n': n, 'aria-pressed': 'false', text: nfmt(n), onclick: () => { TW.n = n; twDraw(); } })));
  const lo = d.runs[0], hi = d.runs[d.runs.length - 1], note = $('#tw-note');
  note.textContent = '';
  note.append(h('b', { text: 'What the count shows. ' }),
    `With ${nfmt(lo.n)} names each, ${own(lo, true)} of what a twin writes is a name off its own list, and in ${nfmt(lo.pairs)} rolls the twins did not once write the same thing. That is a copy machine and nothing more. `,
    `With ${nfmt(hi.n)} names each, ${own(hi, true)} is off its own list. On ${pct1(hi.same)} of rolls the twins write the very same name, and ${Math.round(hi.sameNew / hi.same * 100)}% of those shared names are on neither twin\u2019s list: both twins invented them. `,
    `Every twin has the same ${nfmt(NM.d.params)} dials and got the same amount of training. Only the number of examples changed.`);
  $('#tw-rep-lo').textContent = nfmt(d.steps); $('#tw-rep-hi').textContent = nfmt(Math.round(d.steps * 64 / hi.n));
  $('#tw-gap-lo').textContent = times(lo.heldFactor); $('#tw-gap-hi').textContent = times(hi.heldFactor);
  $('#tw-roll').addEventListener('click', () => { twRoll(); twDraw(); });
  $('#tw-pre').addEventListener('input', twBars);
  twRoll(); twDraw();
}
function twinsInit(d) { TW.d = d; twReady(); }

/* ---------- 5F, second part: the 5D model trained again with names taken out of its list ---------- */
const LV = { tag: 's0', N: 10, nets: {}, dice: null, out: [] };
const lvCap = s => s[0].toUpperCase() + s.slice(1);
/* a changed model arrives as its difference from the 5D model, dial by dial, in half precision */
function lvNet(tag) {
  if (!LV.nets[tag]) {
    const src = LV.d.live[tag].w, w = {};
    for (const k in src) { const dl = f16(src[k]), base = NM.w[k], o = new Float32Array(base.length); for (let i = 0; i < o.length; i++) o[i] = base[i] + dl[i]; w[k] = o; }
    LV.nets[tag] = w;
  }
  return LV.nets[tag];
}
const lvRun = tag => LV.d.runs.find(r => r.tag === tag);
function lvDraw() {
  const d = LV.d, tag = LV.tag, net = lvNet(tag), N = LV.N, r = lvRun(tag), name = d.order5[0], Name = lvCap(name);
  LV.out = LV.dice.map(x => [twWrite(NM.w, x), twWrite(net, x)]);
  $('#lv-head').textContent = { s0: `Without ${name}`, k1000: `Without ${nfmt(r.k)} names`, swap: 'Two names swapped', shuf: 'Queue reshuffled' }[tag];
  const { same, start } = twRows($('#lv-list'), LV.out, ['The 5D model', 'The changed model']);
  const say = $('#lv-say'), own = $('#lv-own'), rec = `Over ${nfmt(r.pairs)} rolls it is ${pct1(r.same)}. `;
  const p0 = Math.exp(twLogProb(NM.w, name)), p1 = Math.exp(twLogProb(net, name)), pOut = Math.exp(twLogProb(lvNet('s0'), name));
  say.textContent = '';
  say.append(h('b', { text: `${same} of ${N}` }), ` names came out the same, letter for letter, and ${start === N ? 'all ' + N : start} begin with the same two letters. `, rec, {
    s0: `So is losing ${name} what changed the rest? Take nothing out and look again.`,
    k1000: `These two models differ by ${nfmt(r.k)} names, one in every ${Math.round(d.nTrain / r.k)} on the list.`,
    swap: 'No name is missing here. Two names traded places in the queue of lessons, once, at the very start of training.',
    shuf: 'No name is missing here. Same names, same starting dials, a different order of lessons.'
  }[tag]);
  own.textContent = '';
  if (tag === 's0') own.append(h('b', { text: `And ${name} itself? ` }), `The 5D model, which learned it, writes it on ${oneIn(p0)} rolls. This model never saw it: ${oneIn(p1)}.`);
  else if (tag === 'k1000') own.append(h('b', { text: `And the ${nfmt(r.k)} names themselves? ` }), `The 5D model wrote one of them on ${nfmt(r.wroteBefore * r.pairs)} of ${nfmt(r.pairs)} rolls. This model never saw them and wrote one on ${nfmt(r.wroteAfter * r.pairs)}.`);
  else own.append(h('b', { text: `${Name} is on this model\u2019s list. ` }), `It writes ${name} on ${oneIn(p1)} rolls, against ${oneIn(p0)} for the 5D model.`,
    Math.abs(Math.log(p1 / p0)) > Math.abs(Math.log(pOut / p0)) ? ` That is further off than the model that never saw ${name}.` : '');
  $$('#lv-tags button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tag === tag)));
  $$('#lv-tbl tbody tr').forEach(row => row.classList.toggle('on', row.dataset.live === tag));
  lvBars();
}
function lvBars() {
  const pre = twPrefix('#lv-pre');
  $('#lv-gh').textContent = pre ? `Each model\u2019s chances for the letter after \u201c${pre}\u201d` : 'Each model\u2019s chances for the first letter';
  twPairBars($('#lv-bars'), twNext(NM.w, pre), twNext(lvNet(LV.tag), pre), ['the 5D model', 'the changed model']);
}
function lvReady() {
  if (!LV.d || !NM.w || LV.on) return;
  LV.on = true;
  const d = LV.d, name = d.order5[0], runs = t => d.runs.filter(r => t.test(r.tag)), one = runs(/^s\d$/), sw = runs(/^(swap|w\d)$/), k1000 = lvRun('k1000'), shuf = lvRun('shuf');
  const tries = n => ['', 'one try', 'two tries', 'three tries', 'four tries', 'five tries'][n] || n + ' tries';
  const rng = (rs, key, f = pct1) => { const v = rs.map(r => r[key]), lo = f(Math.min(...v)), hi = f(Math.max(...v)); return lo === hi ? lo : `${lo} to ${hi}`; };
  const mean = rs => rs.reduce((s, r) => s + r.same, 0) / rs.length;
  $('#lv-name').textContent = name; $('#lv-n').textContent = $('#lv-n2').textContent = nfmt(d.nTrain);
  /* the table: one row per kind of change, the gentlest change first */
  const rows = [
    { rs: one, live: 's0', label: [`1 name out (${tries(one.length)}, a different name each time)`] },
    ...runs(/^k\d+$/).map(r => ({ rs: [r], live: r.tag, label: [`${nfmt(r.k)} names out`] })),
    { rs: sw, live: 'swap', label: [h('b', { text: 'Nothing out: ' }), `two names swap places in the queue (${tries(sw.length)})`] },
    { rs: [shuf], live: 'shuf', label: [h('b', { text: 'Nothing out: ' }), 'the whole queue reshuffled'] }
  ].sort((x, y) => mean(y.rs) - mean(x.rs));
  rows.forEach(x => $('#lv-tbl tbody').append(h('tr', { 'data-live': x.live }, [h('td', {}, x.label), h('td', { class: 'num', text: rng(x.rs, 'same') }), h('td', { class: 'num', text: rng(x.rs, 'start2') })])));
  [['s0', '1 name out'], ['k1000', `${nfmt(k1000.k)} names out`], ['swap', 'Nothing out, two names swapped'], ['shuf', 'Nothing out, queue reshuffled']].filter(([t]) => d.live[t]).forEach(([t, text]) =>
    $('#lv-tags').append(h('button', { class: 'chip', type: 'button', 'data-tag': t, 'aria-pressed': 'false', text, onclick: () => { LV.tag = t; lvDraw(); } })));
  const x2 = v => String(+v.toPrecision(2)), note = $('#lv-note'), note2 = $('#lv-note2');
  note.textContent = '';
  note.append(h('b', { text: 'What the count shows. ' }),
    `Take one name out and about two names in three still come out the same, letter for letter: ${rng(one, 'same')} over ${tries(one.length)}. Nearly all the rest set off the same way and part near the end, and ${rng(one, 'start2')} begin with the same two letters. `,
    `Now the control. Take nothing out and swap the places of two names in the queue, once: ${rng(sw, 'same')} come out the same. Losing a name changes the model about as much as that. `,
    'So the names that changed were not built from the missing one. Any nudge to the training moves every dial by a hair, and a hair is enough to tip a close call between two letters. ',
    `Shuffle the whole queue and only ${pct1(shuf.same)} come out the same, which is more change than taking out ${nfmt(k1000.k)} names.`);
  note2.textContent = '';
  note2.append(h('b', { text: 'What becomes of the name we took out? ' }),
    `It gets a little rarer: ${rng(one, 'ownDrop', x2)} times less likely over the ${tries(one.length)}. It does not vanish, because the model never held it as a name. It holds odds for letters, and all the names built those together. `,
    `Take out ${nfmt(k1000.k)} names and the new model, which never saw one of them, still writes them: on ${nfmt(k1000.wroteAfter * k1000.pairs)} of ${nfmt(k1000.pairs)} rolls, against ${nfmt(k1000.wroteBefore * k1000.pairs)} for the model that learned them.`);
  $('#lv-roll').addEventListener('click', () => { LV.dice = twDice(LV.N); lvDraw(); });
  $('#lv-pre').addEventListener('input', lvBars);
  LV.dice = twDice(LV.N); lvDraw();
}
function leaveInit(d) { LV.d = d; lvReady(); }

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
load('vision.json', d => { visionInit(d); sec5Sync(); }, ['#ex-2']);
load('words.json', wordsInit, ['#ex-1a', '#ex-1b', '#ex-1c', '#ex-1d']);
load('copy.json', d => { copyInit(d); sec5Sync(); }, ['#ex-5a', '#ex-5e']);
load('sd.json', sdInit, ['#ex-5b']);
load('draw.json', d => { genInit(d); sec5Sync(); }, ['#ex-5c']);
load('names.json', namesInit, ['#ex-5d']);
load('twins.json', twinsInit, ['#ex-5f']);
load('leave.json', leaveInit, ['#lv']);
load('othello.json', othInit, ['#ex-4d']);
window.__demo = { V, W, L, P, C, SD, GN, NM, OT, othReplay, othLegal, otGuess, otRead, otState, rasterize, forward, classify, nmProb, nmSample, genQuick, genJudge, genForce, oneIn, TW, twNet, twWrite, twLogProb, twKind, twRoll, twDraw, mix32, LV, lvNet, lvDraw, twDice, twNext };
})();
