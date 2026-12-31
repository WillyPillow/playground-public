// Records what the short tour replays, from the full version running locally (python3 -m http.server 8765 in full/).
//   node tour_export.js      writes data/tour_data.js
// This made the first version of ../tour/data.js. That file has since had parts removed and added by steps that were not
// saved, so this script no longer writes over it: see the README.
// Everything here is read from the full page's own models and data. Nothing is picked: where a model rolls dice
// (the doodles, the twins, the pull-a-name-out pairs) the first roll made by this script is the one kept.
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 1000 } });
  await p.goto('http://127.0.0.1:8765/index.html'); await p.waitForTimeout(6000);
  const out = await p.evaluate(() => {
    const D = window.__demo, V = D.V, o = {};
    const dig = (arr, mx) => Array.from(arr, v => Math.max(0, Math.min(9, Math.round(v / mx * 9)))).join('');
    const sq = q => 'abcdefgh'[q & 7] + ((q >> 3) + 1);
    /* 1C: places from cold to hot, in the order the model puts them */
    o.cold = [...document.querySelectorAll('#ruler-svg text')].map(t => [t.textContent.trim(), +t.getAttribute('x')]).filter(x => /^[a-z]+$/.test(x[0])).sort((x, y) => x[1] - y[1]).map(x => [x[0], Math.round(x[1])]);
    /* 1D: king - man + woman */
    o.arith = { top: [...document.querySelectorAll('#ex-1d .bars, #ex-1d')].length ? null : null };
    /* 2: the bicycle drawing, followed through the picture model */
    const s = V.samples.bicycle[0], ras = D.rasterize(V.strokes), img = ras.img || ras, f = D.forward(img), cl = D.classify(f.g);
    const maps = []; for (let u = 0; u < 8; u++) { const m = f.a1.subarray(u * 784, (u + 1) * 784); maps.push(dig(m, Math.max(...m) || 1)); }
    const parts = Array.from(f.m2, (v, u) => [u, v / V.u2.p99[u]]).sort((x, y) => y[1] - x[1]).slice(0, 3).map(x => x[0]);
    const bi = V.cls.indexOf('bicycle'), push = Array.from(f.g, (v, u) => [u, V.w.fcw[bi * 48 + u] * v]).sort((x, y) => y[1] - x[1]);
    const patch = (U, u, j, n) => dig(U.bytes.subarray((u * U.k + j) * n, (u * U.k + j + 1) * n), 255);
    o.vis = { strokes: s, img: dig(img, 1), maps, parts: parts.map(u => ({ u, fav: [0, 1, 2, 3].map(j => patch(V.u2, u, j, 100)) })),
      shape: { u: push[0][0], push: +push[0][1].toFixed(1), fav: [0, 1, 2, 3].map(j => patch(V.u3, push[0][0], j, 400)) }, top: V.cls[cl.top], p: +cl.p[cl.top].toFixed(4), same: JSON.stringify(V.strokes.length) === JSON.stringify(s.length) };
    /* 3A: GPT-2 stopped at each layer */
    const L0 = D.L.d.lens[0];
    o.lens = { prompt: L0.prompt, answer: L0.answer.trim(), layers: D.L.d.layers, p: L0.pAnswer.map(v => +v.toFixed(3)), top: L0.depths.map(dp => [dp[0][0].trim(), +dp[0][1].toFixed(3)]) };
    /* 4D: Othello-GPT, game 1, after 24 moves, with the page's example flip */
    const OT = D.OT, G = OT.games[0], t = 23, pl = G.player[t], bd = G.boards[t];
    const read = []; let match = 0; for (let q = 0; q < 64; q++) { const c = D.otRead(G, 7, t, q) & 3, v = c === 0 ? 0 : c === 1 ? pl : -pl; read.push(v); match += v === bd[q]; }
    const fl = 20, eb = Int8Array.from(bd); eb[fl] = -eb[fl];
    const g0 = D.otGuess(G, t, -1), g1 = D.otGuess(G, t, fl), legal0 = Array.from(G.legal[t]), legal1 = Array.from(D.othLegal(eb, pl));
    const str = a => Array.from(a, v => v === 1 ? 'b' : v === -1 ? 'w' : '.').join('');
    o.oth = { moves: Array.from(G.moves).slice(0, t + 1).map(sq), boards: G.boards.slice(0, t + 1).map(str), read: str(read), match, player: pl === 1 ? 'black' : 'white', flip: fl, flipName: sq(fl), flipWas: bd[fl] === 1 ? 'black' : 'white',
      legal0, legal1, guess0: g0.slice(0, legal0.length).map(e => [e[0], +e[1].toFixed(3)]), guess1: g1.slice(0, legal1.length).map(e => [e[0], +e[1].toFixed(3)]) };
    /* 5C: the first drawing the small generator makes for each of its 16 words */
    o.gen = D.GN.d.classes.map((name, c) => { const st = D.genQuick(c), j = D.genJudge(st.strokes); let top = 0; for (let i = 1; i < 16; i++) if (j.p[i] > j.p[top]) top = i;
      return { word: name, strokes: st.strokes, says: D.GN.d.classes[top], p: +j.p[top].toFixed(3) }; });
    /* 5F: twins at four sizes, one shared roll of the dice */
    const dice = D.twDice(8);
    o.twins = { rolls: {}, runs: D.TW.d.runs.map(r => ({ n: r.n, own: (r.ownA + r.ownB) / 2, same: r.same, start2: r.start2, pairs: r.pairs })) };
    for (const n of [30, 300, 3000, 13247]) o.twins.rolls[n] = dice.map(d => { const a = D.twWrite(D.twNet(n, 'A'), d), c = D.twWrite(D.twNet(n, 'B'), d); return [a, D.twKind(a, 'A', n), c, D.twKind(c, 'B', n)]; });
    /* 5F: the same model with one name out, and with two names swapped, on one shared roll */
    const dice2 = D.twDice(8), LD = D.LV.d, run = tag => LD.runs.find(r => r.tag === tag);
    const rng = (re, k) => { const v = LD.runs.filter(r => re.test(r.tag)).map(r => r[k]); return [Math.min(...v), Math.max(...v)]; };
    o.leave = { name: LD.order5[0], n: LD.nTrain, roll: dice2.map(d => [D.twWrite(D.NM.w, d), D.twWrite(D.lvNet('s0'), d), D.twWrite(D.lvNet('swap'), d)]),
      s0: run('s0').same, swap: run('swap').same, one: rng(/^s\d$/, 'same'), sw: rng(/^(swap|w\d)$/, 'same'), drop: rng(/^s\d$/, 'ownDrop'), pairs: run('s0').pairs };
    return o;
  });
  const hero = JSON.parse(fs.readFileSync('../full/app.js', 'utf8').match(/const HERO = (\[[^\]]+\])/)[1]);
  out.hero = hero; delete out.arith;
  fs.writeFileSync('data/tour_data.js', '/* Recorded from the full version by build/tour_export.js. Do not edit by hand. */\nconst DATA = ' + JSON.stringify(out) + ';\n');
  console.log('bytes', fs.statSync('data/tour_data.js').size);
  console.log('cold', out.cold.map(x => x[0]).join(' '));
  console.log('vis', out.vis.top, out.vis.p, 'parts', out.vis.parts.map(x => x.u), 'shape', out.vis.shape.u, out.vis.shape.push, 'strokes', out.vis.strokes.length, out.vis.same);
  console.log('lens', out.lens.layers, out.lens.p.length, out.lens.top.filter((x, i) => i % 3 === 0).map(x => x.join(':')).join(' '));
  console.log('oth', out.oth.moves.join(' '), '| match', out.oth.match, out.oth.player, 'flip', out.oth.flipName, out.oth.flipWas, 'legal', out.oth.legal0.length, '->', out.oth.legal1.length, JSON.stringify(out.oth.guess0.slice(0, 3)), JSON.stringify(out.oth.guess1.slice(0, 3)));
  console.log('gen', out.gen.map(g => `${g.word}>${g.says}(${g.p}) ${g.strokes.length}s`).join(' | '));
  for (const n in out.twins.rolls) console.log('twins', n, out.twins.rolls[n].map(r => `${r[0]}[${r[1]}]/${r[2]}[${r[3]}]`).join(' '));
  console.log('runs', JSON.stringify(out.twins.runs));
  console.log('leave', JSON.stringify(out.leave));
  await b.close();
})();
