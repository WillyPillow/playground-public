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
