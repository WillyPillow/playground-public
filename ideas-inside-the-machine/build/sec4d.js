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
