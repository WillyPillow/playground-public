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
