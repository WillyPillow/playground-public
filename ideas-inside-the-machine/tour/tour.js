/* The short tour: a scroller of full-screen scenes over one canvas of dots. The dots re-form into each piece of evidence.
   The experiments replay numbers recorded from the full version (data.js). The diagrams in the fourth check, the forced word
   and the mirror follow the published papers cited on their scenes. */
(function () {
  'use strict';
  var D = DATA;
  var doc = document;
  doc.documentElement.classList.add('js');

  function $(s, el) { return (el || doc).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || doc).querySelectorAll(s)); }
  function h(tag, attrs, text) {
    var el = doc.createElement(tag);
    if (attrs) for (var k in attrs) el.setAttribute(k, attrs[k]);
    if (text != null) el.textContent = text;
    return el;
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function easeIO(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function num(n) { return n.toLocaleString('en-GB'); }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function gauss(n) { return (hash(n) + hash(n + 0.37) + hash(n + 0.71) - 1.5) * 1.2; }
  function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function hsl(hh, s, l) {
    function f(n) { var k = (n + hh / 30) % 12, a = s * Math.min(l, 1 - l); return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }
    return [f(0), f(8), f(4)];
  }
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  var WHITE = [255, 255, 255], ICE = [214, 228, 250], SKY = [111, 176, 255], DEEP = [52, 96, 170], DUSTC = [150, 175, 215];
  var YOU = [244, 114, 48], YOUL = [255, 196, 160], NEG = [236, 70, 71];
  var CELL = [36, 51, 82], DISC_B = [5, 8, 15], DISC_W = [241, 243, 248];
  var INK = [15, 26, 46], INKL = [176, 187, 208], INKB = [27, 99, 189];
  var RUST = [194, 74, 18], WARMD = [122, 86, 72], WARML = [248, 228, 210];
  var DUST = { night: DUSTC, paper: [70, 88, 124], deep: [205, 170, 176], dawn: [170, 195, 240] };
  var EASE = 'cubic-bezier(.2,.7,.2,1)';
  var BASE = 160;

  /* ---------- one activation of a scene: its animations and timers, cancellable as a set ---------- */
  function Run() { this.anims = []; this.timers = []; this.alive = true; }
  Run.prototype.at = function (ms, fn) {
    var self = this;
    this.timers.push(setTimeout(function () { if (self.alive) fn(); }, ms + BASE));
  };
  Run.prototype.anim = function (el, frames, opts) {
    if (!el || !el.animate) return null;
    var a = el.animate(frames, opts);
    this.anims.push(a);
    return a;
  };
  Run.prototype.cancel = function () {
    this.alive = false;
    this.timers.forEach(clearTimeout);
    this.anims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
  };
  function enter(run, el, kind, delay, dur) {
    var frames, easing = EASE, d = dur || 700;
    if (kind === 'fade') {
      frames = [{ opacity: 0 }, { opacity: 1 }]; d = dur || 600; easing = 'ease-out';
    } else if (kind === 'pop') {
      frames = [{ opacity: 0, transform: 'scale(.78)' }, { opacity: 1, transform: 'scale(1.05)', offset: 0.65 }, { opacity: 1, transform: 'scale(1)' }];
      d = dur || 460;
    } else if (kind === 'wipe') {
      frames = [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }]; d = dur || 900; easing = 'cubic-bezier(.5,0,.3,1)';
    } else if (kind === 'grow') {
      frames = [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }]; d = dur || 700;
    } else {
      frames = [{ opacity: 0, transform: 'translateY(24px)' }, { opacity: 1, transform: 'translateY(0)' }];
    }
    return run.anim(el, frames, { duration: d, delay: (delay || 0) + BASE, easing: easing, fill: 'backwards' });
  }

  /* =====================================================================
     the stage: a few thousand dots, each easing from where it is to where the current scene wants it
     ===================================================================== */
  var Stage = (function () {
    var cv = $('#stage'), g = cv.getContext('2d');
    var N = window.innerWidth * window.innerHeight >= 560000 ? 4096 : 2304;
    var FL = 8; /* x, y, size, r, g, b, alpha, roundness */
    var cur = new Float32Array(N * FL), from = new Float32Array(N * FL), to = new Float32Array(N * FL);
    var hoC = new Uint8Array(N), hoT = new Uint8Array(N), fix = new Uint8Array(N), act = new Uint8Array(N), ez = new Uint8Array(N);
    var t0 = new Float64Array(N), du = new Float32Array(N), bd = new Float32Array(N);
    var nAct = 0, raf = 0, W = 1, Hh = 1, dpr = 1, oy = 0, started = false;
    var perm = new Uint16Array(N), HEX = [], i;
    for (i = 0; i < N; i++) perm[i] = i;
    var seedv = 12345;
    for (i = N - 1; i > 0; i--) {
      seedv = (seedv * 1103515245 + 12345) & 0x7fffffff;
      var j = seedv % (i + 1), tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp;
    }
    for (i = 0; i < 256; i++) HEX[i] = (i < 16 ? '0' : '') + i.toString(16);

    /* A formation starts as dust: faint points fixed to the window. put() pulls dots out of the dust, slot by slot. */
    function Form(sc) {
      var d = this.d = new Float32Array(N * FL);
      this.ho = new Uint8Array(N);
      this.fix = new Uint8Array(N);
      this.k = 0;
      var c = DUST[sc ? sc.tone : 'night'] || DUSTC;
      for (var p = 0; p < N; p++) {
        var q = p * FL, vis = hash(p * 5 + 3);
        d[q] = hash(p * 2 + 1) * W; d[q + 1] = hash(p * 2 + 2) * Hh;
        d[q + 2] = 1.2 + hash(p * 7 + 4) * 1.3;
        d[q + 3] = c[0]; d[q + 4] = c[1]; d[q + 5] = c[2];
        d[q + 6] = vis < 0.3 ? 0.05 + vis * 0.4 : 0;
        d[q + 7] = 0;
        this.fix[p] = 1;
      }
    }
    Form.prototype.put = function (x, y, s, c, a, rd, ho) {
      if (this.k >= N) return this;
      var p = perm[this.k++], q = p * FL, d = this.d;
      d[q] = x; d[q + 1] = y; d[q + 2] = s; d[q + 3] = c[0]; d[q + 4] = c[1]; d[q + 5] = c[2]; d[q + 6] = a; d[q + 7] = rd == null ? 1 : rd;
      this.ho[p] = ho ? 1 : 0; this.fix[p] = 0;
      return this;
    };
    Form.prototype.skip = function (n) { this.k += n; return this; };
    Form.prototype.at = function (k) { this.k = k; return this; };

    function draw() {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, Hh);
      var last = -1, lastA = -1;
      for (var k = 0; k < N; k++) {
        var p = perm[k], q = p * FL, a = cur[q + 6];
        if (a < 0.012) continue;
        var s = cur[q + 2];
        if (s < 0.3) continue;
        var x = cur[q], y = cur[q + 1] + (fix[p] ? 0 : oy);
        if (y < -s || y > Hh + s || x < -s || x > W + s) continue;
        var key = ((cur[q + 3] + 0.5) | 0) << 16 | ((cur[q + 4] + 0.5) | 0) << 8 | ((cur[q + 5] + 0.5) | 0);
        if (key !== last) {
          var col = '#' + HEX[(key >> 16) & 255] + HEX[(key >> 8) & 255] + HEX[key & 255];
          g.fillStyle = col; g.strokeStyle = col; last = key;
        }
        if (a > 1) a = 1;
        if (a !== lastA) { g.globalAlpha = a; lastA = a; }
        var rd = cur[q + 7];
        if (hoC[p]) {
          var lw = Math.max(1.6, s * 0.14), rr = Math.max(0.5, (s - lw) / 2);
          g.lineWidth = lw;
          g.beginPath();
          if (rd > 0.5) g.arc(x, y, rr, 0, 6.2832); else g.rect(x - rr, y - rr, rr * 2, rr * 2);
          g.stroke();
        } else if (s < 3 || rd < 0.05) {
          g.fillRect(x - s / 2, y - s / 2, s, s);
        } else if (rd > 0.95 || !g.roundRect) {
          g.beginPath(); g.arc(x, y, s / 2, 0, 6.2832); g.fill();
        } else {
          g.beginPath(); g.roundRect(x - s / 2, y - s / 2, s, s, rd * s / 2); g.fill();
        }
      }
      g.globalAlpha = 1;
    }
    function frame(now) {
      raf = 0;
      if (nAct) {
        for (var p = 0; p < N; p++) {
          if (!act[p]) continue;
          var q = p * FL, t = (now - t0[p]) / du[p], j;
          if (t <= 0) continue;
          if (t >= 1) {
            for (j = 0; j < FL; j++) cur[q + j] = to[q + j];
            act[p] = 0; nAct--; hoC[p] = hoT[p];
            continue;
          }
          var e = ez[p] === 1 ? t : ez[p] === 2 ? 1 - (1 - t) * (1 - t) * (1 - t) : easeIO(t);
          for (j = 0; j < FL; j++) cur[q + j] = from[q + j] + (to[q + j] - from[q + j]) * e;
          if (bd[p]) {
            var sw = Math.sin(Math.PI * e) * bd[p];
            cur[q] -= (to[q + 1] - from[q + 1]) * sw;
            cur[q + 1] += (to[q] - from[q]) * sw;
          }
        }
      }
      draw();
      if (nAct) raf = requestAnimationFrame(frame);
    }
    function kick() { if (!raf) raf = requestAnimationFrame(frame); }

    function jump(F) {
      cur.set(F.d); to.set(F.d); from.set(F.d);
      hoC.set(F.ho); hoT.set(F.ho); fix.set(F.fix);
      for (var p = 0; p < N; p++) act[p] = 0;
      nAct = 0; started = true;
      kick();
    }
    function go(F, o) {
      o = o || {};
      if (reduce.matches) return jump(F);
      var p, q, j;
      if (!started) {
        /* first formation: the dots gather out of nothing */
        started = true;
        var seed = new Form(null);
        cur.set(seed.d); to.set(seed.d); fix.set(seed.fix);
        for (p = 0; p < N; p++) { cur[p * FL + 6] = 0; to[p * FL + 6] = 0; }
      }
      var now = performance.now(), dur = o.dur || 1300, stag = o.stagger == null ? 420 : o.stagger;
      var bend = o.bend == null ? 0.16 : o.bend, e = o.ease === 'lin' ? 1 : o.ease === 'out' ? 2 : 0, ord = o.order, d = F.d;
      for (p = 0; p < N; p++) {
        q = p * FL;
        var same = hoT[p] === F.ho[p] && fix[p] === F.fix[p];
        if (same) for (j = 0; j < FL; j++) if (to[q + j] !== d[q + j]) { same = false; break; }
        if (same) continue;
        if (fix[p] !== F.fix[p]) { cur[q + 1] += F.fix[p] ? oy : -oy; fix[p] = F.fix[p]; }
        for (j = 0; j < FL; j++) { from[q + j] = cur[q + j]; to[q + j] = d[q + j]; }
        var dx = d[q] - cur[q], dy = d[q + 1] - cur[q + 1];
        t0[p] = now + stag * (ord ? clamp(ord(d[q], d[q + 1], p), 0, 1) : hash(p * 3 + 9));
        du[p] = stag ? dur * (0.85 + 0.3 * hash(p * 11 + 5)) : dur;
        bd[p] = bend && dx * dx + dy * dy > 6400 ? bend * (hash(p * 13 + 1) - 0.5) * 2 : 0;
        ez[p] = e;
        hoC[p] = hoT[p] || F.ho[p] ? 1 : 0;
        hoT[p] = F.ho[p];
        if (!act[p]) { act[p] = 1; nAct++; }
      }
      kick();
    }
    /* the window changed: moving dots keep moving but towards the new places, resting dots are simply put there */
    function retarget(F) {
      if (!started) return;
      var d = F.d;
      for (var p = 0; p < N; p++) {
        var q = p * FL, j;
        if (fix[p] !== F.fix[p]) { var dl = F.fix[p] ? oy : -oy; cur[q + 1] += dl; from[q + 1] += dl; fix[p] = F.fix[p]; }
        for (j = 0; j < FL; j++) to[q + j] = d[q + j];
        hoT[p] = F.ho[p];
        if (!act[p]) { for (j = 0; j < FL; j++) cur[q + j] = d[q + j]; hoC[p] = hoT[p]; }
      }
      kick();
    }
    /* a new scene owns the dots: keep every dot where it is on screen while its coordinates move to the new scene */
    function rebase(noy) {
      var dl = oy - noy;
      if (dl) for (var p = 0; p < N; p++) if (!fix[p]) { var q = p * FL + 1; cur[q] += dl; from[q] += dl; to[q] += dl; }
      oy = noy;
    }
    function origin(v) { if (v !== oy) { oy = v; kick(); } }
    function resize() {
      var w = cv.clientWidth || 1, hh = cv.clientHeight || 1;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      if (w * hh * dpr * dpr > 8.5e6) dpr = 1;
      var cw = Math.round(w * dpr), ch = Math.round(hh * dpr);
      if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
      W = w; Hh = hh;
      kick();
    }
    return {
      N: N, SIDE: Math.round(Math.sqrt(N)),
      make: function (sc) { return new Form(sc); },
      to: go, jump: jump, retarget: retarget, rebase: rebase, origin: origin, resize: resize,
      busy: function () { return nAct; }
    };
  })();
  var N = Stage.N, SIDE = Stage.SIDE, DENS = N / 4096;
  if (N < 4096) doc.body.classList.add('n-small');

  /* scenes ask the stage for a state by name; only the scene that owns the dots moves them */
  var owner = null, staged = false;
  function show(sc, st, opts) {
    sc.state = st;
    if (sc === owner) { Stage.to(sc.hooks.form(sc, st), opts); staged = true; }
  }
  function formOf(sc) { return sc.hooks.form ? sc.hooks.form(sc, sc.state) : Stage.make(sc); }

  /* ---------- text set in dots: draw it once off screen, keep the inked points on an even lattice ---------- */
  var fontOK = false, tdCache = {};
  function textDots(text, n, fixed) {
    var key = text + '|' + n + '|' + (fixed || 0) + '|' + (fontOK ? 1 : 0);
    if (tdCache[key]) return tdCache[key];
    var fs = 240, c = doc.createElement('canvas'), x = c.getContext('2d');
    var font = '800 ' + fs + 'px "Bricolage Grotesque","Avenir Next","Segoe UI",system-ui,sans-serif';
    x.font = font;
    var w = Math.ceil(x.measureText(text).width) + 40, hh = Math.ceil(fs * 1.5);
    c.width = w; c.height = hh;
    x = c.getContext('2d');
    x.font = font; x.fillStyle = '#000'; x.textBaseline = 'alphabetic';
    x.fillText(text, 20, fs * 1.05);
    var im = x.getImageData(0, 0, w, hh).data, x0 = w, x1 = 0, y0 = hh, y1 = 0, cnt = 0, i, j;
    for (j = 0; j < hh; j++) for (i = 0; i < w; i++) if (im[(j * w + i) * 4 + 3] > 128) {
      cnt++;
      if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j;
    }
    var pts = [], step = 1;
    if (cnt) {
      step = fixed || Math.sqrt(cnt / n);
      for (var yy = y0 + step / 2; yy <= y1; yy += step) for (var xx = x0 + step / 2; xx <= x1; xx += step) {
        if (im[((yy | 0) * w + (xx | 0)) * 4 + 3] > 128) pts.push(xx - x0, yy - y0);
      }
    }
    return (tdCache[key] = { pts: pts, w: Math.max(1, x1 - x0 + 1), h: Math.max(1, y1 - y0 + 1), step: step, y0: y0 });
  }
  function putText(F, td, box, c, a, fill) {
    var sc = Math.min(box.w * fill / td.w, box.h * fill / td.h);
    var ox = box.x + (box.w - td.w * sc) / 2, oy = box.y + (box.h - td.h * sc) / 2, s = Math.max(1.6, td.step * sc * 0.66);
    for (var i = 0; i < td.pts.length; i += 2) F.put(ox + td.pts[i] * sc, oy + td.pts[i + 1] * sc, s, c, a, 1, 0);
  }

  var SC = {}, onMeasure = [];

  /* ---------- the part anyone has read: one patch of the grid of dials ---------- */
  var PATCH = (function () {
    var v = new Float32Array(N), PX = 0.3, PY = 0.36, PR = 0.11;
    for (var k = 0; k < N; k++) {
      var dx = (k % SIDE + 0.5) / SIDE - PX, dy = (((k / SIDE) | 0) + 0.5) / SIDE - PY;
      var d = Math.sqrt(dx * dx + dy * dy) / PR;
      if (d * (0.8 + 0.4 * hash(k * 2.3 + 5)) < 1) v[k] = clamp(1 - d * 0.62, 0.25, 1);
    }
    return { v: v, x: PX, y: PY };
  })();

  /* ---------- a ball of n dots, tipped towards the viewer; fn gets each dot's place on screen and its direction ---------- */
  function ball(a, n, ang, fn) {
    var R = a.w * 0.47, cx = a.x + a.w / 2, cy = a.y + a.h / 2, ga = Math.PI * (3 - Math.sqrt(5)), ca = Math.cos(0.38), sa = Math.sin(0.38);
    for (var k = 0; k < n; k++) {
      var y0 = 2 * (k + 0.5) / n - 1, r = Math.sqrt(1 - y0 * y0), th = k * ga + ang;
      var x0 = Math.cos(th) * r, z0 = Math.sin(th) * r, y1 = y0 * ca + z0 * sa, z1 = -y0 * sa + z0 * ca;
      fn(k, cx + x0 * R, cy + y1 * R, (z1 + 1) / 2, x0, y1, z1);
    }
  }
  function turning(run, sc) {
    show(sc, 'o0', { dur: 1900, stagger: 800 });
    for (var k = 1; k <= 14; k++) (function (k) {
      run.at(2600 + (k - 1) * 4000, function () { show(sc, 'o' + k, { dur: 4060, stagger: 0, ease: 'lin', bend: 0 }); });
    })(k);
  }
  function turn(st) { return st.charAt(0) === 'o' ? +st.slice(1) * 0.17 : 0; }

  /* ---------- opening: one ball of dots in ink, slowly turning ---------- */
  SC.cover = {
    form: function (sc, st) {
      var F = Stage.make(sc), a = sc.a.orb;
      if (!a) return F;
      ball(a, N, turn(st), function (k, px, py, dep) {
        F.put(px, py, 1.2 + dep * 2.5, hash(k * 9.1 + 2) < 0.07 ? INKB : mixc(INKL, INK, dep), 0.12 + dep * 0.8, 1, 0);
      });
      return F;
    },
    play: turning
  };

  /* ---------- the ledger: each claim is crossed out by the dots that tested it. On the closing card all four go at once.
     A short anchor (the one word "just") takes fewer dots, so every band is equally dense. ---------- */
  var HALF = N >> 1;
  function ledScene(n, all) {
    var BN = Math.round(460 * DENS);
    function upto(st) { return st === 'pre' ? (all ? 0 : n - 1) : st.charAt(0) === 's' ? +st.slice(1) : n; }
    return {
      form: function (sc, st) {
        var F = Stage.make(sc), last = upto(st);
        for (var j = 1; j <= last; j++) {
          var a = sc.a['k' + j];
          F.at((j - 1) * BN);
          if (!a) continue;
          var cy = a.y + a.h * 0.57, th = a.h * 0.055, x0 = a.x - a.h * 0.14, w = a.w + a.h * 0.28;
          var cnt = Math.round(BN * clamp(w / (a.h * 7), 0.16, 1));
          for (var k = 0; k < cnt; k++) {
            var s = j * 71 + k * 1.37;
            F.put(x0 + hash(s) * w, cy + gauss(s + 3) * th, 1.6 + hash(s + 5) * 2.2, NEG, 0.3 + hash(s + 7) * 0.5, 1, 0);
          }
        }
        return F;
      },
      play: function (run, sc) {
        function sweep(j, st) {
          var a = sc.a['k' + j];
          show(sc, st, { dur: 700, stagger: all ? 520 : 800, bend: 0.12, ease: 'out', order: function (x) { return a ? (x - a.x) / a.w : 0; } });
        }
        show(sc, 'pre', { dur: 1200, stagger: 400 });
        if (!all) return run.at(600, function () { sweep(n, 'rest'); });
        for (var j = 1; j <= n; j++) (function (j) {
          run.at(200 + j * 300, function () { sweep(j, j < n ? 's' + j : 'rest'); });
        })(j);
      }
    };
  }
  SC.led1 = ledScene(1); SC.led2 = ledScene(2); SC.led3 = ledScene(3); SC.led4 = ledScene(4);
  SC.end = ledScene(4, true);
  /* ---------- what it is made of: nothing but dials ---------- */
  (function () {
    var per = 774e6 / N;
    $('#per-dot').textContent = num(Math.round(per / 10000) * 10000);
    SC.premise = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.grid;
        if (!a) return F;
        var seed = st === 'a' ? 17 : 91, pitch = a.w / SIDE;
        for (var k = 0; k < N; k++) {
          var v = hash(k * 1.37 + seed);
          F.put(a.x + (k % SIDE + 0.5) * pitch, a.y + (((k / SIDE) | 0) + 0.5) * pitch, Math.max(1.4, pitch * (0.24 + 0.42 * v)), mixc(DEEP, ICE, v), 0.2 + 0.75 * v, 1, 0);
        }
        return F;
      },
      play: function (run, sc) {
        show(sc, 'a', { dur: 1500, stagger: 500 });
        run.at(3500, function () {
          var a = sc.a.grid;
          show(sc, 'rest', { dur: 650, stagger: 1700, bend: 0, order: function (x, y) { return a ? (x - a.x + y - a.y) / (2 * a.w) : 0; } });
        });
      }
    };
  })();

  /* ---------- second check: the word map ---------- */
  (function () {
    var box = $('#map'), M = D.map, groups = [], gi = {}, uv = [], labels = [];
    M.forEach(function (m) { if (gi[m[1]] == null) { gi[m[1]] = groups.length; groups.push({ name: m[1], ix: [] }); } });
    M.forEach(function (m, i) { groups[gi[m[1]]].ix.push(i); });
    var order = [];
    for (var r = 0; r < 24; r++) groups.forEach(function (gp) { if (gp.ix[r] != null) order.push(gp.ix[r]); });
    function colour(gk) { return hsl(188 + gk * 8.2, 0.88, 0.72); }
    function layout() {
      var lw = box.clientWidth, lh = box.clientHeight;
      box.textContent = ''; labels = []; uv = [];
      if (!lw || !lh) return;
      var padL = 8, padR = Math.min(64, lw * 0.12), padT = 26, padB = 10;
      M.forEach(function (m) { uv.push([(padL + m[2] * (lw - padL - padR)) / lw, (padT + m[3] * (lh - padT - padB)) / lh]); });
      var kept = [];
      function free(bx) {
        for (var i = 0; i < kept.length; i++) {
          var k = kept[i];
          if (bx[0] < k[0] + k[2] && bx[0] + bx[2] > k[0] && bx[1] < k[1] + k[3] && bx[1] + bx[3] > k[1]) return false;
        }
        return true;
      }
      var probe = h('span', { 'class': 'gl' }, 'x');
      box.appendChild(probe);
      var gfs = parseFloat(window.getComputedStyle(probe).fontSize) || 12;
      probe.className = 'lb';
      var fs = parseFloat(window.getComputedStyle(probe).fontSize) || 11;
      box.removeChild(probe);
      groups.forEach(function (gp, gk) {
        var sx = 0, top = 1e9;
        gp.ix.forEach(function (i) { sx += uv[i][0] * lw; top = Math.min(top, uv[i][1] * lh); });
        var w = gp.name.length * gfs * 0.71 + 4, x = clamp(sx / gp.ix.length, w / 2, lw - w / 2), y = Math.max(gfs + 2, top - 9);
        var el = h('span', { 'class': 'gl' }, gp.name);
        el.style.left = x.toFixed(1) + 'px'; el.style.top = y.toFixed(1) + 'px';
        var c = colour(gk);
        el.style.color = 'rgb(' + Math.round(c[0] * 0.5 + 127) + ',' + Math.round(c[1] * 0.5 + 127) + ',' + Math.round(c[2] * 0.5 + 127) + ')';
        box.appendChild(el);
        kept.push([x - w / 2, y - gfs - 2, w, gfs + 4]);
        labels.push([el, 0]);
      });
      /* a word's own dot keeps a little clear space, so labels do not sit on their neighbours' dots more than they must */
      function clear(bx, i) {
        if (bx[0] < 0 || bx[0] + bx[2] > lw || !free(bx)) return false;
        for (var j = 0; j < uv.length; j++) {
          if (j === i) continue;
          var dx = uv[j][0] * lw, dy = uv[j][1] * lh;
          if (dx > bx[0] - 4 && dx < bx[0] + bx[2] + 3 && dy > bx[1] - 3 && dy < bx[1] + bx[3] + 3) return false;
        }
        return true;
      }
      order.forEach(function (i) {
        var x = uv[i][0] * lw, y = uv[i][1] * lh, w = M[i][0].length * fs * 0.61 + 3;
        var bx = [x + 8, y - fs * 0.62, w, fs * 1.24], left = false;
        if (!clear(bx, i)) { bx = [x - 8 - w, y - fs * 0.62, w, fs * 1.24]; left = true; if (!clear(bx, i)) return; }
        var el = h('span', { 'class': left ? 'lb l' : 'lb' }, M[i][0]);
        el.style.left = x.toFixed(1) + 'px'; el.style.top = y.toFixed(1) + 'px';
        box.appendChild(el);
        kept.push(bx);
        labels.push([el, 1]);
      });
    }
    onMeasure.push(layout);
    SC.galaxy = {
      form: function (sc) {
        var F = Stage.make(sc), a = sc.a.map;
        if (!a || !uv.length) return F;
        var big = clamp(a.w / 95, 5, 8.5), i, k;
        for (i = 0; i < M.length; i++) F.put(a.x + uv[i][0] * a.w, a.y + uv[i][1] * a.h, big, colour(gi[M[i][1]]), 0.96, 1, 0);
        /* a soft glow of small dots round each word, so every topic reads as one cloud */
        var sat = Math.round(11 * DENS), rad = clamp(a.w / 30, 12, 26);
        for (i = 0; i < M.length; i++) for (k = 0; k < sat; k++) {
          var n = i * 31 + k * 7.3, c = colour(gi[M[i][1]]);
          F.put(a.x + uv[i][0] * a.w + gauss(n) * rad, a.y + uv[i][1] * a.h + gauss(n + 5.5) * rad, 1.5 + hash(n + 2) * 1.1, c, 0.16 + hash(n + 3) * 0.2, 1, 0);
        }
        return F;
      },
      play: function (run) {
        var gk = 0, wk = 0;
        labels.forEach(function (l) {
          if (l[1]) enter(run, l[0], 'fade', 1900 + (wk++) * 22, 500);
          else enter(run, l[0], 'fade', 1300 + (gk++) * 70, 500);
        });
      }
    };
  })();

  /* ---------- the Othello board, in dots: 64 squares, a disc and a guess ring for each, the flip ring, the misses ---------- */
  var O = D.oth, LASTB = O.boards.length - 1;
  var MISS = [];
  (function () { for (var q = 0; q < 64; q++) if (O.read.charAt(q) !== O.boards[LASTB].charAt(q)) MISS.push(q); })();
  var FLIPPED = O.read.substr(0, O.flip) + (O.flipWas === 'black' ? 'w' : 'b') + O.read.substr(O.flip + 1);
  function squares(list) { return list.map(function (r) { return typeof r === 'number' ? r : r[0]; }); }
  function boardForm(sc, o) {
    var F = Stage.make(sc), a = sc.a.bd;
    if (!a) return F;
    var cell = a.w / 8, q, rings = {}, miss = {};
    (o.rings || []).forEach(function (s) { rings[s] = 1; });
    (o.miss || []).forEach(function (s) { miss[s] = 1; });
    function cx(s) { return a.x + ((s & 7) + 0.5) * cell; }
    function cy(s) { return a.y + ((s >> 3) + 0.5) * cell; }
    for (q = 0; q < 64; q++) F.put(cx(q), cy(q), cell * 0.93, CELL, 1, 0.16, 0);
    for (q = 0; q < 64; q++) {
      var ch = o.str.charAt(q);
      if (ch === '.') F.put(cx(q), cy(q), cell * 0.12, CELL, 0, 1, 0);
      else F.put(cx(q), cy(q), cell * 0.74, ch === 'b' ? DISC_B : DISC_W, 1, 1, 0);
    }
    for (q = 0; q < 64; q++) F.put(cx(q), cy(q), rings[q] ? cell * 0.5 : cell * 0.12, SKY, rings[q] ? 1 : 0, 1, 1);
    if (o.flip != null) F.put(cx(o.flip), cy(o.flip), cell * 0.98, YOU, 1, 1, 1); else F.skip(1);
    for (q = 0; q < 64; q++) if (miss[q]) F.put(cx(q), cy(q), cell * 0.9, NEG, 1, 0.12, 1);
    return F;
  }
  $$('.sq.bd').forEach(function (sq) {
    for (var c = 0; c < 8; c++) {
      var f = h('span', { 'class': 'co', 'aria-hidden': 'true' }, 'abcdefgh'.charAt(c)), r = h('span', { 'class': 'co', 'aria-hidden': 'true' }, String(c + 1));
      f.style.left = ((c + 0.5) * 12.5) + '%'; f.style.top = '-11px';
      r.style.left = '-11px'; r.style.top = ((c + 0.5) * 12.5) + '%';
      sq.appendChild(f); sq.appendChild(r);
    }
  });

  /* ---------- second check: nothing but moves went in; a board is in there ---------- */
  (function () {
    var moves = $('#moves'), spans = [];
    O.moves.forEach(function (m) { var s = h('span', null, m); moves.appendChild(s); spans.push(s); });
    function mark(k) { spans.forEach(function (s, i) { s.classList.toggle('on', i === k); }); }
    SC.board = {
      form: function (sc, st) {
        if (st.charAt(0) !== 'c') return boardForm(sc, { str: O.read, miss: MISS });
        /* before we look: its numbers, as a shapeless cloud that churns with every move */
        var F = Stage.make(sc), a = sc.a.bd;
        if (!a) return F;
        var seed = +st.slice(1) * 53.7, n = Math.round(1700 * DENS), cx = a.x + a.w / 2, cy = a.y + a.h / 2;
        for (var k = 0; k < n; k++) {
          var v = hash(k * 2.1 + seed);
          F.put(cx + gauss(k * 1.3 + seed) * a.w * 0.23, cy + gauss(k * 1.7 + seed + 40) * a.w * 0.23, 1.8 + v * 2.8, mixc(DEEP, ICE, v), 0.35 + v * 0.6, 1, 0);
        }
        return F;
      },
      rest: function () { mark(-1); },
      play: function (run, sc) {
        show(sc, 'c0', { dur: 1300, stagger: 500 });
        [1, 2, 3].forEach(function (k) { run.at(300 + k * 1000, function () { show(sc, 'c' + k, { dur: 1050, stagger: 150, bend: 0.3 }); }); });
        spans.forEach(function (s, k) {
          enter(run, s, 'fade', 500 + k * 115, 200);
          run.at(560 + k * 115, function () { mark(k); });
        });
        run.at(560 + spans.length * 115 + 250, function () { mark(-1); });
        run.at(4600, function () { show(sc, 'rest', { dur: 1500, stagger: 600 }); });
        $$('.co', sc.el).forEach(function (el) { enter(run, el, 'fade', 5600, 500); });
        enter(run, $('#board-cap'), 'fade', 6200);
      }
    };
  })();

  /* ---------- second check: flip a disc in its head ---------- */
  SC.flip = {
    form: function (sc, st) {
      if (st === 'f0') return boardForm(sc, { str: O.read, rings: squares(O.guess0) });
      if (st === 'f1') return boardForm(sc, { str: FLIPPED, rings: squares(O.guess0), flip: O.flip });
      return boardForm(sc, { str: FLIPPED, rings: squares(O.guess1), flip: O.flip });
    },
    play: function (run, sc) {
      show(sc, 'f0', { dur: 1300, stagger: 500 });
      run.at(3000, function () { show(sc, 'f1', { dur: 800, stagger: 0, bend: 0.4 }); });
      run.at(5800, function () { show(sc, 'rest', { dur: 650, stagger: 350, bend: 0 }); });
      enter(run, $('.key', sc.el), 'fade', 1600);
    }
  };

  /* ---------- third check: move a thought between sentences ---------- */
  (function () {
    var cols = N >= 4096 ? 64 : 40, rows = N >= 4096 ? 20 : 16, B = cols * rows;
    var target = $('#swap-b'), lab = $('#swap-lab'), after = $('#swap-ans .after');
    if (N < 4096) $('#swap-cap').textContent = 'Each dot is two of the 1,280 numbers.';
    function swapped(on) {
      target.classList.toggle('hit', on);
      lab.classList.toggle('sw', on);
      lab.lastChild.textContent = on ? 'Paris, pasted over Tokyo' : 'Tokyo';
    }
    function block(F, a, seed, c0, c1, alpha) {
      var px = a.w / cols, py = a.h / rows, s = Math.max(1.4, Math.min(px, py) * 0.7);
      for (var k = 0; k < B; k++) {
        var v = hash(k * 1.71 + seed);
        F.put(a.x + (k % cols + 0.5) * px, a.y + (((k / cols) | 0) + 0.5) * py, s, mixc(c0, c1, v), alpha * (0.22 + 0.78 * v), 0.5, 0);
      }
    }
    SC.swap = {
      form: function (sc, st) {
        var F = Stage.make(sc), na = sc.a.na, nb = sc.a.nb;
        if (!na || !nb) return F;
        block(F, na, 3, DEEP, ICE, 1);
        if (st === 's0') { block(F, nb, 11, DEEP, ICE, 1); block(F, na, 3, YOU, YOUL, 0); }
        else { F.skip(B); block(F, nb, 3, YOU, YOUL, 1); }
        return F;
      },
      rest: function () { swapped(true); },
      play: function (run, sc) {
        swapped(false);
        show(sc, 's0', { dur: 1300, stagger: 500 });
        run.at(3600, function () {
          var na = sc.a.na;
          show(sc, 'rest', { dur: 1300, stagger: 900, bend: 0.22, order: function (x, y, p) { return na ? clamp((x - na.x) / na.w, 0, 1) * 0.7 + hash(p) * 0.3 : 0; } });
        });
        run.at(5200, function () { swapped(true); });
        enter(run, after, 'rise', 5400);
      }
    };
  })();

  /* ---------- third check: the rhyme it is holding ---------- */
  (function () {
    var takes = $$('#poem .take');
    function word(sc, text, c) {
      var F = Stage.make(sc), a = sc.a.word;
      if (a && text) putText(F, textDots(text, Math.round(1500 * DENS)), a, c, 0.96, 0.96);
      return F;
    }
    SC.plan = {
      form: function (sc, st) { return st === 'w0' ? word(sc, 'rabbit', SKY) : st === 'w1' ? word(sc, '', SKY) : word(sc, 'green', YOU); },
      play: function (run, sc) {
        show(sc, 'w1', { dur: 900 });
        run.at(700, function () { show(sc, 'w0', { dur: 1300, stagger: 500 }); });
        run.at(4400, function () { show(sc, 'w1', { dur: 1000, stagger: 400, bend: 0.3 }); });
        run.at(7400, function () { show(sc, 'rest', { dur: 1300, stagger: 500 }); });
        [1400, 4700, 7900].forEach(function (t0, k) {
          enter(run, takes[k], 'fade', t0, 300);
          enter(run, $('.plan', takes[k]), 'rise', t0);
          enter(run, $('.l2 span', takes[k]), 'wipe', t0 + 700, 1000);
        });
      }
    };
  })();

  /* ---------- further in: one idea, turned up until it is the bridge ---------- */
  (function () {
    var BR = null;
    function bridge() {
      if (BR) return BR;
      var pts = [], tx = [0.27, 0.73], top = 0.27, deck = 0.58, water = 0.67, i, k;
      function add(x, y, w) { pts.push(x, y, w); }
      function cable(x) {
        if (x < tx[0]) { var t = (x - 0.02) / (tx[0] - 0.02); return deck - 0.012 + (top - deck + 0.012) * t * t; }
        if (x > tx[1]) { var t2 = (0.98 - x) / (0.98 - tx[1]); return deck - 0.012 + (top - deck + 0.012) * t2 * t2; }
        var m = (x - 0.5) / (tx[1] - 0.5); return deck - 0.03 + (top - deck + 0.03) * m * m;
      }
      var nd = Math.round(300 * DENS);
      for (i = 0; i < nd; i++) { add(0.02 + 0.96 * i / (nd - 1), deck, 1); add(0.02 + 0.96 * i / (nd - 1), deck + 0.011, 0.8); }
      var nt = Math.round(120 * DENS);
      tx.forEach(function (x) {
        for (i = 0; i < nt; i++) { var y = top - 0.02 + (water - top + 0.02) * i / (nt - 1); add(x - 0.013, y, 1.25); add(x + 0.013, y, 1.25); }
        [0.3, 0.37, 0.44, 0.51].forEach(function (y) { for (k = 0; k < 7; k++) add(x - 0.013 + 0.026 * k / 6, y, 1.1); });
      });
      var nc = Math.round(520 * DENS);
      for (i = 0; i < nc; i++) { var x = 0.02 + 0.96 * i / (nc - 1); add(x, cable(x), 1.05); }
      var ns = Math.round(64 * Math.sqrt(DENS));
      for (i = 1; i < ns; i++) {
        var sx = 0.02 + 0.96 * i / ns, y0 = cable(sx) + 0.012;
        if (Math.abs(sx - tx[0]) < 0.02 || Math.abs(sx - tx[1]) < 0.02) continue;
        for (var y2 = y0; y2 < deck - 0.008; y2 += 0.0135) add(sx, y2, 0.7);
      }
      var n0 = pts.length;
      for (i = 0; i < n0; i += 3) if (hash(i * 0.77) < 0.42) add(pts[i] + gauss(i) * 0.004, water + (water - pts[i + 1]) * 0.55 + 0.012, -0.5 - hash(i + 1) * 0.5);
      return (BR = pts);
    }
    var G = 24, HOTC = 9 * G + 15;
    SC.dial = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.feat, i;
        if (!a) return F;
        if (st === 'g0' || st === 'g1') {
          var pitch = Math.min(a.w, a.h) / G, gx = a.x + (a.w - pitch * G) / 2, gy = a.y + (a.h - pitch * G) / 2;
          for (i = 0; i < G * G; i++) {
            var x = gx + (i % G + 0.5) * pitch, y = gy + (((i / G) | 0) + 0.5) * pitch, v = hash(i * 3.3 + 1);
            if (i === HOTC && st === 'g1') F.put(x, y, pitch * 2.6, YOU, 1, 1, 0);
            else F.put(x, y, Math.max(2.4, pitch * 0.26), mixc(DEEP, ICE, v), 0.4 + v * 0.45, 1, 0);
          }
          return F;
        }
        var P = bridge(), s = clamp(a.w / 210, 1.7, 3.3);
        for (i = 0; i < P.length; i += 3) {
          var w = P[i + 2];
          if (w > 0) F.put(a.x + P[i] * a.w, a.y + P[i + 1] * a.h, s * w, w > 1.2 ? [255, 138, 78] : YOU, w < 0.75 ? 0.75 : 1, 1, 0);
          else F.put(a.x + P[i] * a.w, a.y + P[i + 1] * a.h, s * 0.8, YOU, -w * 0.3, 1, 0);
        }
        return F;
      },
      play: function (run, sc) {
        show(sc, 'g0', { dur: 1300, stagger: 500 });
        run.at(2300, function () { show(sc, 'g1', { dur: 700, stagger: 0 }); });
        run.at(5000, function () {
          var a = sc.a.feat;
          show(sc, 'rest', { dur: 1500, stagger: 1100, order: function (x) { return a ? (x - a.x) / a.w : 0; } });
        });
        enter(run, $('#qa .r1'), 'rise', 6300);
      }
    };
  })();

  /* ---------- first check: the picture, as a mosaic of the recorded frames ---------- */
  var MOS = (function () {
    var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', dec = {}, cache = [], i;
    for (i = 0; i < 64; i++) dec[B64.charCodeAt(i)] = i * 4 + 2;
    function frame(k) {
      if (cache[k]) return cache[k];
      var s = D.mos[k], out = new Uint8Array(N * 3);
      for (var r = 0; r < SIDE; r++) for (var c = 0; c < SIDE; c++) {
        var src = (Math.floor((r + 0.5) * 64 / SIDE) * 64 + Math.floor((c + 0.5) * 64 / SIDE)) * 3, o = (r * SIDE + c) * 3;
        out[o] = dec[s.charCodeAt(src)]; out[o + 1] = dec[s.charCodeAt(src + 1)]; out[o + 2] = dec[s.charCodeAt(src + 2)];
      }
      return (cache[k] = out);
    }
    return {
      form: function (sc, k) {
        var F = Stage.make(sc), a = sc.a.pic;
        if (!a) return F;
        var px = frame(k), pitch = a.w / SIDE;
        for (var i = 0; i < N; i++) {
          F.put(a.x + (i % SIDE + 0.5) * pitch, a.y + (((i / SIDE) | 0) + 0.5) * pitch, pitch + 0.6, [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]], 1, 0, 0);
        }
        return F;
      }
    };
  })();
  (function () {
    var img = $('#paint-img'), say = $('#paint-say'), dots = $('#paint-dots'), ds = [];
    var STEPS = [0, 1, 2, 4, 6, 8, 11];
    for (var i = 0; i < 8; i++) { var dd = h('i'); dots.appendChild(dd); ds.push(dd); }
    function label(k) {
      say.textContent = k >= 7 ? 'Finished after 14 steps' : k === 0 ? 'Step 0 of 14: random static' : 'Step ' + STEPS[k] + ' of 14';
      ds.forEach(function (d, j) { d.classList.toggle('on', j <= k); });
    }
    SC.paint = {
      form: function (sc, st) { return MOS.form(sc, st === 'rest' ? 7 : +st.slice(1)); },
      rest: function () { img.style.opacity = ''; label(7); },
      play: function (run, sc) {
        img.style.opacity = '0'; label(0);
        show(sc, 'm0', { dur: 1500, stagger: 700 });
        for (var k = 1; k <= 7; k++) (function (k) {
          run.at(2600 + (k - 1) * 640, function () { show(sc, k === 7 ? 'rest' : 'm' + k, { dur: 560, stagger: 0 }); label(k); });
        })(k);
        run.at(7300, function () {
          img.style.opacity = '';
          run.anim(img, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'ease-out' });
        });
      }
    };
    /* the same picture, then all that its share of the machine could hold */
    var frame = $('#sum-frame'), capt = $('#sum-cap');
    SC.sum = {
      form: function (sc, st) { return st === 'full' ? MOS.form(sc, 7) : Stage.make(sc); },
      play: function (run, sc) {
        show(sc, 'full', { dur: 1300, stagger: 500 });
        run.at(3400, function () {
          var a = sc.a.pic;
          show(sc, 'rest', { dur: 1500, stagger: 1300, bend: 0.3, order: function (x, y, p) { return hash(p * 1.9); } });
        });
        enter(run, frame, 'fade', 4300, 900);
        enter(run, capt, 'fade', 5000);
      }
    };
  })();

  /* ---------- further in: the sum it ran, and the sum it says it ran ---------- */
  (function () {
    var said = $('#said');
    var BD = Math.round(540 * DENS), NB = Math.round(300 * DENS);
    function blob(F, x, y, dh, seed) {
      for (var k = 0; k < NB; k++) {
        var v = hash(k * 1.9 + seed);
        F.put(x + gauss(k * 1.3 + seed) * dh * 0.15, y + gauss(k * 1.7 + seed + 20) * dh * 0.2, 1.6 + v * 2, mixc(DEEP, SKY, v), 0.25 + v * 0.45, 1, 0);
      }
    }
    SC.math = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.calc;
        if (!a) return F;
        if (st === 'm0') { putText(F, textDots('36 + 59', Math.round(1500 * DENS)), a, ICE, 0.96, 0.9); return F; }
        /* the 9 and the 5 keep their dots from one state to the next */
        var split = st === 'm1', dh = Math.min(a.h, a.w * 0.3), dw = dh * 0.7, y = a.y + (a.h - dh) / 2;
        var c = a.x + a.w / 2, cl = a.x + a.w * 0.25, cr = a.x + a.w * 0.75, n = Math.round(430 * DENS);
        F.at(0);
        putText(F, textDots('9', n), { x: split ? cl - dw : c - dw * 0.98, y: y, w: dw, h: dh }, SKY, 0.96, 0.84);
        F.at(BD);
        putText(F, textDots('5', n), { x: split ? cr : c - dw * 0.02, y: y, w: dw, h: dh }, WHITE, 0.96, 0.84);
        if (split) {
          F.at(BD * 2); blob(F, cl + dw * 0.45, y + dh / 2, dh, 3);
          F.at(BD * 2 + NB); blob(F, cr - dw * 0.45, y + dh / 2, dh, 47);
        }
        return F;
      },
      play: function (run, sc) {
        show(sc, 'm0', { dur: 1300, stagger: 500 });
        run.at(2700, function () { show(sc, 'm1', { dur: 1200, stagger: 500, bend: 0.2 }); });
        run.at(5600, function () { show(sc, 'rest', { dur: 1000, stagger: 250, bend: 0 }); });
        enter(run, said, 'rise', 6900);
      }
    };
  })();

  /* ---------- further in: a thought is planted, and the dots nearest it close round it ---------- */
  SC.notice = {
    form: function (sc, st) {
      var F = Stage.make(sc), a = sc.a.mind;
      if (!a) return F;
      var per = N >= 4096 ? 34 : 26, pitch = a.w / per, R = a.w * 0.47, cx = a.x + a.w / 2, cy = a.y + a.h / 2;
      var px = a.x + a.w * 0.62, py = a.y + a.h * 0.41, near = a.w * 0.2, ring = a.w * 0.105, rows = Math.ceil(R / (pitch * 0.866)), k = 0, i;
      for (var j = -rows; j <= rows; j++) {
        var y = cy + j * pitch * 0.866, off = (j & 1) ? pitch / 2 : 0;
        for (i = -per; i <= per; i++) {
          var x = cx + i * pitch + off, dx = x - cx, dy = y - cy;
          if (dx * dx + dy * dy > R * R) continue;
          var v = hash(k * 1.7 + 3), ex = x - px, ey = y - py, d = Math.sqrt(ex * ex + ey * ey);
          k++;
          if (st === 'rest' && d < near) {
            var rr = ring + (d / near - 0.5) * a.w * 0.024, inv = d > 0.01 ? 1 / d : 0;
            F.put(px + ex * inv * rr, py + ey * inv * rr, pitch * 0.5, mixc(SKY, WHITE, 0.5 + 0.5 * v), 1, 1, 0);
          } else F.put(x, y, pitch * (0.3 + 0.14 * v), mixc(DEEP, SKY, 0.3 + 0.7 * v), 0.5 + 0.45 * v, 1, 0);
        }
      }
      if (st !== 'n0') {
        var n = Math.round(120 * DENS);
        for (i = 0; i < n; i++) {
          F.put(px + gauss(i * 1.9 + 4) * a.w * 0.03, py + gauss(i * 2.3 + 11) * a.w * 0.03, 2 + hash(i + 0.4) * 2.4, hash(i + 0.9) < 0.3 ? YOUL : YOU, 0.75 + hash(i + 0.6) * 0.25, 1, 0);
        }
      }
      return F;
    },
    play: function (run, sc) {
      show(sc, 'n0', { dur: 1400, stagger: 500 });
      run.at(2700, function () { show(sc, 'n1', { dur: 1100, stagger: 500, ease: 'out', bend: 0.3 }); });
      run.at(4500, function () { show(sc, 'rest', { dur: 900, stagger: 300, bend: 0 }); });
    }
  };

  /* ---------- further in: the dials again, and how little of them has been read ---------- */
  SC.nobody = {
    form: function (sc, st) {
      var F = Stage.make(sc), a = sc.a.grid;
      if (!a) return F;
      var pitch = a.w / SIDE, dark = st !== 'g0';
      for (var k = 0; k < N; k++) {
        var v = hash(k * 1.37 + 91), x = a.x + (k % SIDE + 0.5) * pitch, y = a.y + (((k / SIDE) | 0) + 0.5) * pitch, b = PATCH.v[k];
        if (dark && b) F.put(x, y, Math.max(1.6, pitch * (0.36 + 0.4 * b)), mixc(SKY, WHITE, b), 0.45 + 0.55 * b, 1, 0);
        else F.put(x, y, Math.max(1.4, pitch * (0.24 + 0.42 * v)), mixc(DEEP, ICE, v), dark ? 0.035 + 0.1 * v : 0.2 + 0.75 * v, 1, 0);
      }
      return F;
    },
    play: function (run, sc) {
      show(sc, 'g0', { dur: 1500, stagger: 500 });
      run.at(2500, function () {
        var a = sc.a.grid;
        /* the dark closes in on the one patch that has been read */
        show(sc, 'rest', { dur: 800, stagger: 1900, bend: 0, order: function (x, y) {
          if (!a) return 0;
          var dx = (x - a.x) / a.w - PATCH.x, dy = (y - a.y) / a.w - PATCH.y;
          return 1 - Math.sqrt(dx * dx + dy * dy) / 0.95;
        } });
      });
    }
  };

  /* ---------- further in: the same grid of ideas. Three are named, and a fourth is turned up until a refusal gives way ---------- */
  (function () {
    var G = 24, CELLS = [[4, 5], [14, 3], [6, 17], [12, 11]];
    $$('#scam .note').forEach(function (el, k) {
      el.style.left = ((CELLS[k][0] + 0.5) / G * 100).toFixed(2) + '%';
      el.style.top = ((CELLS[k][1] + 0.5) / G * 100).toFixed(2) + '%';
    });
    SC.scam = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.feat2;
        if (!a) return F;
        var lit = st === 'g0' ? 0 : st === 'g1' ? 1 : st === 'g2' ? 2 : 3, hot = st === 'rest';
        var pitch = Math.min(a.w, a.h) / G, gx = a.x + (a.w - pitch * G) / 2, gy = a.y + (a.h - pitch * G) / 2;
        for (var i = 0; i < G * G; i++) {
          var c = i % G, r = (i / G) | 0, x = gx + (c + 0.5) * pitch, y = gy + (r + 0.5) * pitch, v = hash(i * 3.3 + 1), m = -1;
          for (var k = 0; k < 4; k++) if (CELLS[k][0] === c && CELLS[k][1] === r) m = k;
          if (m === 3 && hot) F.put(x, y, pitch * 2.6, YOU, 1, 1, 0);
          else if (m >= 0 && m < lit) F.put(x, y, pitch * 0.86, WHITE, 1, 1, 0);
          else F.put(x, y, Math.max(2.4, pitch * 0.26), mixc(DEEP, ICE, v), 0.4 + v * 0.45, 1, 0);
        }
        return F;
      },
      play: function (run, sc) {
        show(sc, 'g0', { dur: 1300, stagger: 500 });
        ['g1', 'g2', 'g3'].forEach(function (st, k) {
          run.at(1700 + k * 500, function () { show(sc, st, { dur: 420, stagger: 0 }); });
        });
        run.at(4000, function () { show(sc, 'rest', { dur: 700, stagger: 0 }); });
      }
    };
  })();

  /* ---------- further in: a word is forced into its reply. Plant the idea of that word beforehand, and it takes the word
     as its own. On the left its numbers, on the right the word. ---------- */
  (function () {
    var NW = Math.round(800 * DENS), NC = Math.round(110 * DENS), NL = Math.round(30 * Math.sqrt(DENS));
    SC.own = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.own;
        if (!a) return F;
        var R = Math.min(a.w * 0.215, a.h * 0.47), cx = a.x + a.w * 0.25, cy = a.y + a.h / 2, done = st === 'rest';
        var per = N >= 4096 ? 17 : 13, pitch = R / per, rows = Math.ceil(R / (pitch * 0.866)), k = 0, i, j;
        for (j = -rows; j <= rows; j++) {
          var y = cy + j * pitch * 0.866, off = (j & 1) ? pitch / 2 : 0;
          for (i = -per - 1; i <= per + 1; i++) {
            var x = cx + i * pitch + off, dx = x - cx, dy = y - cy;
            if (dx * dx + dy * dy > R * R) continue;
            var v = hash((k++) * 1.7 + 3);
            F.put(x, y, pitch * (0.3 + 0.14 * v), mixc(DEEP, SKY, 0.3 + 0.7 * v), 0.5 + 0.45 * v, 1, 0);
          }
        }
        if (st === 'o0') return F;
        var box = { x: a.x + a.w * 0.54, y: a.y + a.h * 0.18, w: a.w * 0.44, h: a.h * 0.64 };
        putText(F, textDots('bread', NW), box, done ? ICE : YOU, 1, 0.98);
        if (!done) return F;
        /* the planted idea, and the thread that now runs from it to the word */
        var px = cx + R * 0.34, py = cy - R * 0.2, x1 = px + R * 0.2, x2 = box.x - a.w * 0.012;
        for (i = 0; i < NL; i++) {
          var t = i / (NL - 1);
          F.put(x1 + (x2 - x1) * t, py + (cy - py) * smooth(t) - Math.sin(Math.PI * t) * a.h * 0.05, Math.max(1.8, pitch * 0.34), YOUL, 0.85, 1, 0);
        }
        for (i = 0; i < NC; i++) {
          F.put(px + gauss(i * 1.9 + 4) * R * 0.075, py + gauss(i * 2.3 + 11) * R * 0.075, 2 + hash(i + 0.4) * 2.4, hash(i + 0.9) < 0.3 ? YOUL : YOU, 0.75 + hash(i + 0.6) * 0.25, 1, 0);
        }
        return F;
      },
      play: function (run, sc) {
        show(sc, 'o0', { dur: 1400, stagger: 500 });
        run.at(1900, function () { show(sc, 'o1', { dur: 900, stagger: 500, ease: 'out' }); });
        run.at(8600, function () { show(sc, 'rest', { dur: 1000, stagger: 500, bend: 0.25 }); });
        enter(run, $('#qa3 .r1'), 'rise', 10000);
      }
    };
  })();

  /* ---------- fourth check: a creativity test. A sketch of its scale, not the study's data: every dot a person who
     took the test, more original to the right, and the machine's score dropped in among the top 1%. ---------- */
  (function () {
    var NB = N >= 4096 ? 113 : 79, XR = 3.1, Z1 = 2.326, ZM = 2.74, PEAK = Math.round(NB * 0.47), HBX = 0.62;
    var cols = [], tag = $('#spark-tag'), i;
    for (i = 0; i < NB; i++) { var z = ((i + 0.5) / NB * 2 - 1) * XR; cols.push([z, Math.round(PEAK * Math.exp(-z * z / 2))]); }
    var IM = Math.floor((ZM / XR + 1) / 2 * NB), NS = Math.max(2, Math.floor((0.2 * NB - 3.4 - cols[IM][1]) / 1.15)), NH = Math.round(46 * DENS);
    SC.spark = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.bell;
        if (!a) return F;
        var w = Math.min(a.w, a.h / HBX), ox = a.x + (a.w - w) / 2, oy = a.y + (a.h - HBX * w) / 2;
        var p = w / NB, base = oy + HBX * w - p, d0 = Math.max(1.5, p * 0.66), on = st === 'rest', k = 0, j;
        for (i = 0; i < NB; i++) for (j = 0; j < cols[i][1]; j++, k++) {
          var v = hash(k * 12.9898 + hash(k * 0.37 + 1) * 78.233), top = on && cols[i][0] >= Z1;
          F.put(ox + (i + 0.5) * p, base - j * p, top ? d0 * 1.25 : d0, top ? WHITE : mixc(YOUL, YOU, v * 0.35), top ? 1 : 0.5 + 0.5 * v, 1, 0);
        }
        /* the machine's score: a pin that drops onto the far right */
        var mx = ox + (IM + 0.5) * p, my = base - 0.2 * w, y0 = on ? my : my - 0.16 * w, al = on ? 1 : 0;
        F.put(mx, y0, p * 3.1, WHITE, al, 1, 0);
        F.put(mx, y0, p * 5.6, SKY, al, 1, 1);
        for (j = 0; j < NS; j++) F.put(mx, y0 + (3.5 + j * 1.15) * p, d0 * 0.8, SKY, al * 0.85, 1, 0);
        for (j = 0; j < NH; j++) {
          var th = hash(j * 1.7 + 2) * 6.2832, rr = p * (3.5 + hash(j * 2.9 + 5) * 2.2);
          F.put(mx + Math.cos(th) * rr, y0 + Math.sin(th) * rr, 1.3 + hash(j + 0.3) * 1.3, SKY, al * (0.2 + hash(j + 0.6) * 0.4), 1, 0);
        }
        return F;
      },
      /* its label sits just above the pin: centred on it where there is room, otherwise ending at the right edge */
      place: function (sc) {
        var a = sc.a.bell;
        if (!a) return;
        var w = Math.min(a.w, a.h / HBX), p = w / NB, ox = (a.w - w) / 2, oy = (a.h - HBX * w) / 2;
        var box = tag.parentNode.offsetWidth, half = box ? tag.offsetWidth / box / 2 : 0.1;
        tag.style.left = (Math.min(1, (ox + (IM + 0.5) * p) / a.w + half) * 100).toFixed(2) + '%';
        tag.style.top = ((oy + HBX * w - p - 0.2 * w - 3.8 * p) / a.h * 100).toFixed(2) + '%';
      },
      play: function (run, sc) {
        show(sc, 'c0', { dur: 1500, stagger: 700 });
        run.at(10400, function () { show(sc, 'rest', { dur: 750, stagger: 250, bend: 0, ease: 'out' }); });
        enter(run, tag, 'fade', 10900);
      }
    };
  })();

  /* ---------- fourth check: the answer a laboratory spent years proving, and a machine reached in two days.
     Packets of genes build a head with their DNA inside and no tail, then borrow tails from different viruses;
     each tail gets them into a different species of bacterium. Drawn in a box 1 wide and HB tall, y downwards. ---------- */
  (function () {
    var S = 0.0072 / Math.sqrt(DENS), R = 0.078, HB = 0.7, COL = [0.2, 0.5, 0.8];
    function line(out, x0, y0, x1, y1, k) {
      var dx = x1 - x0, dy = y1 - y0, n = Math.max(2, Math.round(Math.sqrt(dx * dx + dy * dy) / (S * (k || 1))) + 1);
      for (var i = 0; i < n; i++) out.push([x0 + dx * i / (n - 1), y0 + dy * i / (n - 1)]);
      return out;
    }
    function hex(r) {
      var out = [], n = Math.round(6 * r / S);
      for (var i = 0; i < n; i++) {
        var t = i / n * 6, s = Math.floor(t), f = t - s, a0 = (s * 60 - 90) * Math.PI / 180, a1 = a0 + Math.PI / 3;
        out.push([(Math.cos(a0) * (1 - f) + Math.cos(a1) * f) * r, (Math.sin(a0) * (1 - f) + Math.sin(a1) * f) * r]);
      }
      return out;
    }
    function blob(r, n) {
      var out = [];
      for (var i = 0; i < n; i++) { var rr = r * Math.sqrt((i + 0.5) / n), th = i * 2.39996; out.push([Math.cos(th) * rr, Math.sin(th) * rr]); }
      return out;
    }
    /* a cell seen from the side: a capsule of half-length hl and radius r, drooping at the ends by sag */
    function cell(hl, r, sag) {
      var out = [], per = 4 * hl + 2 * Math.PI * r, n = Math.round(per / S), full = hl + r;
      for (var i = 0; i < n; i++) {
        var d = i / n * per, x, y, th;
        if (d < 2 * hl) { x = -hl + d; y = -r; }
        else if (d < 2 * hl + Math.PI * r) { th = (d - 2 * hl) / r - Math.PI / 2; x = hl + Math.cos(th) * r; y = Math.sin(th) * r; }
        else if (d < 4 * hl + Math.PI * r) { x = hl - (d - 2 * hl - Math.PI * r); y = r; }
        else { th = (d - 4 * hl - Math.PI * r) / r + Math.PI / 2; x = -hl + Math.cos(th) * r; y = Math.sin(th) * r; }
        out.push([x, y + sag * x * x / (full * full)]);
      }
      return out;
    }
    function inside(hl, r, sag, n, seed) {
      var out = [], full = hl + r, i = 0, tries = 0;
      while (i < n && tries < n * 12) {
        var x = (hash(seed + tries * 2.3) * 2 - 1) * full, y = (hash(seed + tries * 3.7 + 9) * 2 - 1) * r, ex = Math.max(0, Math.abs(x) - hl);
        tries++;
        if (ex * ex + y * y > r * r * 0.72) continue;
        out.push([x, y + sag * x * x / (full * full)]);
        i++;
      }
      return out;
    }
    /* three tails from three different viruses, each drawn from its neck at the top down to its feet at LEN */
    var LEN = [0.27, 0.11, 0.24];
    var TAIL = [[], [], []], sd, j, i;
    line(TAIL[0], -0.024, 0, 0.024, 0);
    line(TAIL[0], -0.013, 0.012, -0.013, 0.215); line(TAIL[0], 0.013, 0.012, 0.013, 0.215);
    line(TAIL[0], -0.042, 0.226, 0.042, 0.226);
    for (sd = -1; sd <= 1; sd += 2) for (j = 0; j < 3; j++) {
      line(TAIL[0], sd * 0.036, 0.226, sd * (0.055 + 0.024 * j), 0.18 + 0.006 * j);
      line(TAIL[0], sd * (0.055 + 0.024 * j), 0.18 + 0.006 * j, sd * (0.05 + 0.03 * j), 0.27);
    }
    line(TAIL[1], -0.012, 0.008, -0.012, 0.066); line(TAIL[1], 0.012, 0.008, 0.012, 0.066);
    line(TAIL[1], -0.024, 0.074, 0.024, 0.074);
    for (sd = -1; sd <= 1; sd += 2) { line(TAIL[1], sd * 0.014, 0.062, sd * 0.075, 0.11); line(TAIL[1], sd * 0.01, 0.078, sd * 0.034, 0.11); }
    var WAVE = [], nw = Math.round(0.25 / (S * 1.45));
    for (i = 0; i < nw; i++) { var tw = i / (nw - 1); WAVE.push([0.026 * Math.sin(tw * 6.2832), tw * 0.212]); }
    for (j = -1; j <= 1; j++) line(TAIL[2], 0, 0.216, j * 0.03, 0.24);
    var HEX = hex(R), HEXI = hex(R * 0.6), NDNA = Math.round(30 * Math.sqrt(DENS) * 1.2), DNAH = blob(R * 0.5, NDNA), DNAC = blob(0.036, NDNA);
    /* three species: a rod, a sphere and a curved rod; TOP is where each one's surface meets a tail */
    var SHAPE = [[0.075, 0.06, 0], [0, 0.085, 0], [0.085, 0.048, 0.04]], CY = [0.6, 0.605, 0.595];
    var WALL = [], MEMB = [], FILL = [], TOP = [];
    SHAPE.forEach(function (s, k) {
      WALL.push(cell(s[0], s[1], s[2]));
      MEMB.push(cell(s[0], s[1] - 0.013, s[2]));
      FILL.push(inside(s[0], s[1] - 0.013, s[2], Math.round(110 * DENS), k * 71 + 5));
      TOP.push(CY[k] - s[1]);
    });
    /* before the idea: heads and tails adrift */
    var H0 = [[0.2, 0.095, -0.35], [0.5, 0.12, 0.25], [0.8, 0.09, 0.5]], T0 = [[0.08, 0.22, -0.3], [0.52, 0.36, 0.6], [0.9, 0.23, 0.28]];
    var T1 = [[-0.012, -0.06], [0.016, 0.08], [0, -0.05]];
    function pose(st, k) {
      if (st === 'h0') return { hx: H0[k][0], hy: H0[k][1], hr: H0[k][2], tx: T0[k][0], ty: T0[k][1], tr: T0[k][2] };
      var up = st === 'h1', tr = up ? T1[k][1] : 0, tx = COL[k] + (up ? T1[k][0] : 0), ty = TOP[k] - LEN[k] - (up ? 0.07 : 0);
      return { hx: tx + R * Math.sin(tr), hy: ty - R * Math.cos(tr), hr: tr, tx: tx, ty: ty, tr: tr };
    }
    SC.idea = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.ph;
        if (!a) return F;
        /* the box is as large as the space allows, and centred in it */
        var w = Math.min(a.w, a.h / HB), ox = a.x + (a.w - w) / 2, oy = a.y + (a.h - HB * w) / 2;
        var d0 = Math.max(1.6, S * w * 0.7), done = st === 'rest', k;
        function emit(pts, tx, ty, r, size, col, alpha) {
          var c = Math.cos(r), s = Math.sin(r);
          for (var i = 0; i < pts.length; i++) F.put(ox + (tx + pts[i][0] * c - pts[i][1] * s) * w, oy + (ty + pts[i][0] * s + pts[i][1] * c) * w, size, col, alpha, 1, 0);
        }
        for (k = 0; k < 3; k++) {
          emit(WALL[k], COL[k], CY[k], 0, d0, done ? ICE : mixc(DEEP, ICE, 0.55), done ? 0.95 : 0.6);
          emit(MEMB[k], COL[k], CY[k], 0, d0 * 0.8, ICE, done ? 0.4 : 0.2);
          emit(FILL[k], COL[k], CY[k], 0, d0 * 0.8, ICE, done ? 0.3 : 0.13);
        }
        for (k = 0; k < 3; k++) {
          var p = pose(st, k);
          emit(TAIL[k], p.tx, p.ty, p.tr, d0, SKY, 0.95);
          if (k === 2) emit(WAVE, p.tx, p.ty, p.tr, d0 * 1.45, SKY, 0.95);
          emit(HEX, p.hx, p.hy, p.hr, d0 * 1.2, WHITE, 1);
          emit(HEXI, p.hx, p.hy, p.hr, d0 * 0.85, SKY, done ? 0.35 : 0.55);
          if (done) emit(DNAC, COL[k], CY[k], 0, d0 * 1.35, WHITE, 1);
          else emit(DNAH, p.hx, p.hy, p.hr, d0 * 1.05, WHITE, 0.95);
        }
        return F;
      },
      play: function (run, sc) {
        show(sc, 'h0', { dur: 1500, stagger: 500 });
        /* each head finds a tail, the pair lands, and the genes go in */
        run.at(4200, function () { show(sc, 'h1', { dur: 1300, stagger: 0, bend: 0 }); });
        run.at(6200, function () { show(sc, 'h2', { dur: 800, stagger: 0, bend: 0 }); });
        run.at(7300, function () { show(sc, 'rest', { dur: 650, stagger: 1000, bend: 0 }); });
      }
    };
  })();

  /* =====================================================================
     the mirror: the film's checks, run on the viewer
     ===================================================================== */

  /* ---------- first check, on you. Ten words are read near the start of the film; near the end one word is shown that was
     never among them (Roediger and McDermott, 1995). ---------- */
  (function () {
    var WORDS = ['bed', 'rest', 'awake', 'tired', 'dream', 'wake', 'snooze', 'blanket', 'doze', 'slumber'], LURE = 'sleep';
    var STEP = N >= 4096 ? 9.5 : 12.5, BN = Math.round(400 * DENS), FS = 240, MID = FS * 1.05 - FS * 0.26;
    function set(F, t, cx, cy, s, step, col, al) {
      var size = Math.max(1.5, step * s * 0.7);
      for (var i = 0; i < t.pts.length; i += 2) F.put(cx + (t.pts[i] - t.w / 2) * s, cy + (t.pts[i + 1] + t.y0 - MID) * s, size, col, al, 1, 0);
    }
    function widest(list) { var m = 1; list.forEach(function (t) { if (t.w > m) m = t.w; }); return m; }
    SC.plant = {
      /* one word at a time in dots, every one at the same size on the same line. At rest the list is set in type on the page. */
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.word;
        if (!a || st.charAt(0) !== 'w') return F;
        var one = WORDS.map(function (w) { return textDots(w, 0, STEP); });
        set(F, one[+st.slice(1)], a.x + a.w / 2, a.y + a.h / 2, Math.min(a.w * 0.9 / widest(one), a.h * 0.5 / FS), STEP, YOUL, 0.97);
        return F;
      },
      play: function (run, sc) {
        var T0 = 3000, DT = 740, end = T0 + WORDS.length * DT;
        show(sc, 'gap', { dur: 900, stagger: 400 });
        WORDS.forEach(function (w, k) {
          run.at(T0 + k * DT, function () { show(sc, 'w' + k, { dur: 230, stagger: 120, bend: 0, ease: 'out' }); });
        });
        run.at(end, function () { show(sc, 'rest', { dur: 500, stagger: 300 }); });
      }
    };
    SC.recall = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.word;
        if (!a || st === 'gap') return F;
        var all = WORDS.concat([LURE]).map(function (w) { return textDots(w, 0, STEP); }), maxW = widest(all), t = all[all.length - 1];
        /* set at the size the ten words were shown at */
        var s = Math.min(a.w * 0.94 / maxW, a.h * 0.74 / FS), cx = a.x + a.w / 2, cy = a.y + a.h * 0.5, done = st === 'rest';
        set(F, t, cx, cy, s, STEP, done ? ICE : WHITE, done ? 0.5 : 0.97);
        if (done) {
          /* it was never there: crossed out the way the claims were */
          var x0 = cx - t.w * s / 2 - FS * s * 0.12, wd = t.w * s + FS * s * 0.24, th = FS * s * 0.05;
          for (var k = 0; k < BN; k++) {
            var q = k * 1.37 + 11;
            F.put(x0 + hash(q) * wd, cy + gauss(q + 3) * th, 1.8 + hash(q + 5) * 2.6, NEG, 0.45 + hash(q + 7) * 0.5, 1, 0);
          }
        }
        return F;
      },
      play: function (run, sc) {
        show(sc, 'gap', { dur: 900, stagger: 400 });
        run.at(2400, function () { show(sc, 'ask', { dur: 600, stagger: 350 }); });
        run.at(7500, function () {
          var a = sc.a.word;
          show(sc, 'rest', { dur: 650, stagger: 700, bend: 0.1, ease: 'out', order: function (x) { return a ? (x - a.x) / a.w : 0; } });
        });
      }
    };
  })();
  /* ---------- second check, on you: the machine's board, built from moves, beside a brain's grid, built from footsteps.
     The grid is a sketch of where one grid cell fires: the corners of a lattice of triangles laid over the floor
     (Hafting and colleagues, 2005). ---------- */
  (function () {
    var SP = 0.27, ROT = 0.21, FIELDS = [], PATH = [], EDGE = [], BOARDC = [38, 70, 146], i, j;
    for (i = -5; i <= 5; i++) for (j = -5; j <= 5; j++) {
      var u = (i + j * 0.5) * SP, v = j * 0.866 * SP;
      var fx = 0.52 + u * Math.cos(ROT) - v * Math.sin(ROT), fy = 0.49 + u * Math.sin(ROT) + v * Math.cos(ROT);
      if (fx > 0.07 && fx < 0.93 && fy > 0.07 && fy < 0.93) FIELDS.push([fx, fy]);
    }
    /* the animal's path: a wandering walk that stays on the floor */
    var NP = Math.round(HALF * 0.4), px = 0.5, py = 0.5, ang = 1;
    for (i = 0; i < NP; i++) {
      ang += (hash(i * 1.3 + 7) - 0.5) * 0.9;
      var nx = px + Math.cos(ang) * 0.013, ny = py + Math.sin(ang) * 0.013;
      if (nx < 0.05 || nx > 0.95) { ang = Math.PI - ang; nx = px; }
      if (ny < 0.05 || ny > 0.95) { ang = -ang; ny = py; }
      px = nx; py = ny;
      PATH.push([px, py]);
    }
    var NE = Math.round(30 * Math.sqrt(DENS));
    for (i = 0; i < NE; i++) { var e = i / NE; EDGE.push([e, 0], [1, e], [1 - e, 1], [0, 1 - e]); }
    var NF = Math.floor(HALF * 0.46 / FIELDS.length);
    SC.floor = {
      form: function (sc, st) {
        var F = Stage.make(sc), m = sc.a.ma, g = sc.a.hu;
        if (!m || !g) return F;
        var cell = m.w / 8, q, on = st === 'rest';
        for (q = 0; q < 64; q++) F.put(m.x + ((q & 7) + 0.5) * cell, m.y + ((q >> 3) + 0.5) * cell, cell * 0.9, BOARDC, 1, 0.16, 0);
        for (q = 0; q < 64; q++) {
          var ch = O.read.charAt(q), bx = m.x + ((q & 7) + 0.5) * cell, by = m.y + ((q >> 3) + 0.5) * cell;
          if (ch === '.') F.put(bx, by, cell * 0.12, BOARDC, 0, 1, 0);
          else F.put(bx, by, cell * 0.7, ch === 'b' ? DISC_B : DISC_W, 1, 1, 0);
        }
        F.at(HALF);
        var d0 = Math.max(1.3, g.w * 0.0052);
        EDGE.forEach(function (p) { F.put(g.x + p[0] * g.w, g.y + p[1] * g.w, d0, WARML, 0.4, 1, 0); });
        PATH.forEach(function (p) { F.put(g.x + p[0] * g.w, g.y + p[1] * g.w, d0, WARML, 0.3, 1, 0); });
        FIELDS.forEach(function (f, n) {
          for (var k = 0; k < NF; k++) {
            var s = n * 37 + k * 1.7;
            F.put(g.x + (f[0] + gauss(s) * 0.026) * g.w, g.y + (f[1] + gauss(s + 5) * 0.026) * g.w,
              on ? d0 * (1.5 + hash(s + 2) * 1.6) : d0, on ? mixc(YOUL, WHITE, hash(s + 3) * 0.5) : WARML, on ? 0.55 + hash(s + 4) * 0.45 : 0, 1, 0);
          }
        });
        return F;
      },
      play: function (run, sc) {
        show(sc, 'g0', { dur: 1500, stagger: 700 });
        run.at(5600, function () { show(sc, 'rest', { dur: 700, stagger: 900, bend: 0 }); });
      }
    };
  })();

  /* ---------- third check, on you: the word you had ready before it arrived ---------- */
  (function () {
    var NC = Math.round(380 * DENS), FS = 240, BASE = FS * 1.05;
    SC.finish = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.blank;
        if (!a) return F;
        if (st === 'rest') {
          /* set at the size of the sentence around it, standing on its baseline */
          var s = a.h / FS, t = textDots('key', 0, Math.max(4, Math.round(Math.max(2, a.h / 21) / s))), size = t.step * s * 0.93;
          for (var i = 0; i < t.pts.length; i += 2) F.put(a.x + a.h * 0.05 + t.pts[i] * s, a.y + a.h + (t.pts[i + 1] + t.y0 - BASE) * s, size, YOUL, 1, 0.3, 0);
          return F;
        }
        for (var k = 0; k < NC; k++) {
          var v = hash(k * 1.9 + 4);
          F.put(a.x + a.w / 2 + gauss(k * 1.3 + 2) * a.w * 0.22, a.y + a.h * 0.56 + gauss(k * 1.7 + 30) * a.h * 0.2, 1.4 + v * 1.8, mixc(WARMD, YOUL, v), 0.25 + v * 0.5, 1, 0);
        }
        return F;
      },
      play: function (run, sc) {
        show(sc, 'c0', { dur: 1500, stagger: 700 });
        run.at(5200, function () { show(sc, 'rest', { dur: 520, stagger: 260, bend: 0.1 }); });
      }
    };
  })();

  /* ---------- fourth check, on you: an invented animal (after Ward, 1994). Ours is drawn as one half and mirrored,
     so the two sides match exactly. Its eyes light, then its legs, then the halves part along the middle. ---------- */
  (function () {
    var GS = 0.0118 / Math.sqrt(DENS), NA = Math.round(40 * Math.sqrt(DENS)), SPLIT = 0.016, BG = [16, 38, 88], PTS = null;
    function seg(ax, y, x1, y1, x2, y2) {
      var dx = x2 - x1, dy = y2 - y1, t = clamp(((ax - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy), 0, 1), ex = ax - x1 - dx * t, ey = y - y1 - dy * t;
      return Math.sqrt(ex * ex + ey * ey);
    }
    /* what a point shows, given its distance from the middle line: 0 body, 1 eye, 2 leg, 3 stalk or arm, 4 spot, 5 head */
    function part(ax, y) {
      var ex = ax - 0.13, ey = y - 0.13;
      if (ex * ex + ey * ey < 0.0021) return 1;
      if (seg(ax, y, 0.05, 0.27, 0.118, 0.165) < 0.012) return 3;
      if (ax * ax + (y - 0.335) * (y - 0.335) < 0.0115) return 5;
      var bx = ax / 0.215, by = (y - 0.56) / 0.175;
      if (bx * bx + by * by < 1) {
        var sx = ax - 0.1, sy = y - 0.52;
        if (sx * sx + sy * sy < 0.0012 || ax * ax + (y - 0.635) * (y - 0.635) < 0.001) return 4;
        return 0;
      }
      if (seg(ax, y, 0.075, 0.7, 0.09, 0.885) < 0.017 || seg(ax, y, 0.09, 0.885, 0.14, 0.89) < 0.013) return 2;
      if (seg(ax, y, 0.16, 0.66, 0.215, 0.855) < 0.017 || seg(ax, y, 0.215, 0.855, 0.27, 0.865) < 0.013) return 2;
      if (seg(ax, y, 0.2, 0.52, 0.33, 0.41) < 0.016) return 3;
      if ((ax - 0.352) * (ax - 0.352) + (y - 0.385) * (y - 0.385) < 0.0017) return 3;
      return -1;
    }
    function pts() {
      if (PTS) return PTS;
      PTS = [];
      for (var y = GS / 2; y < 1; y += GS) for (var ax = GS / 2; ax < 0.5; ax += GS) {
        var p = part(ax, y);
        if (p >= 0) PTS.push(ax, y, p, -ax, y, p);
      }
      return PTS;
    }
    SC.animal = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.beast;
        if (!a) return F;
        var P = pts(), S = Math.min(a.w, a.h), ox = a.x + a.w / 2, oy = a.y + (a.h - S) / 2, d0 = Math.max(1.5, GS * S * 0.76);
        var lit = st === 'a2' ? 1 : st === 'a3' ? 2 : st === 'rest' ? 3 : 0, gap = lit === 3 ? SPLIT : 0, i;
        for (i = 0; i < P.length; i += 3) {
          var p = P[i + 2], v = hash(i * 1.9 + 4);
          if (st === 'a0') {
            /* not yet anything: a loose cloud, as on the sentence slide */
            F.put(ox + gauss(i * 1.3 + 2) * S * 0.2, oy + S * 0.52 + gauss(i * 1.7 + 30) * S * 0.16, 1.4 + v * 1.8, mixc(WARMD, YOUL, v), 0.25 + v * 0.5, 1, 0);
            continue;
          }
          var x = ox + (P[i] + (P[i] < 0 ? -gap : gap)) * S, y = oy + P[i + 1] * S;
          if (p === 1) F.put(x, y, lit >= 1 ? d0 * 1.22 : d0, lit >= 1 ? WHITE : WARML, 1, 1, 0);
          else if (p === 2) F.put(x, y, lit >= 2 ? d0 * 1.22 : d0, lit >= 2 ? YOU : mixc(YOUL, YOU, 0.4), lit >= 2 ? 1 : 0.9, 1, 0);
          else if (p === 3) F.put(x, y, d0, mixc(YOUL, YOU, 0.4), 0.9, 1, 0);
          else if (p === 4) F.put(x, y, d0, mixc(YOU, RUST, 0.45), 0.95, 1, 0);
          else F.put(x, y, d0 * (0.84 + 0.16 * v), mixc(YOUL, WARML, v * 0.6), p === 5 ? 0.95 : 0.8, 1, 0);
        }
        /* a pupil in each eye */
        for (i = -1; i <= 1; i += 2) F.put(ox + i * (0.13 + gap) * S, oy + 0.13 * S, S * 0.034, BG, st === 'a0' ? 0 : 1, 1, 0);
        /* the middle line, once the halves have parted */
        for (i = 0; i < NA; i++) F.put(ox, oy + S * (0.035 + 0.885 * i / (NA - 1)), Math.max(1.6, d0 * 0.7), ICE, lit === 3 ? 0.85 : 0, 1, 0);
        return F;
      },
      play: function (run, sc) {
        show(sc, 'a0', { dur: 1500, stagger: 700 });
        run.at(5100, function () { show(sc, 'a1', { dur: 1300, stagger: 800 }); });
        run.at(8100, function () { show(sc, 'a2', { dur: 420, stagger: 160, bend: 0 }); });
        run.at(8500, function () { show(sc, 'a3', { dur: 420, stagger: 160, bend: 0 }); });
        run.at(8900, function () { show(sc, 'rest', { dur: 700, stagger: 0, bend: 0 }); });
      }
    };
  })();

  /* ---------- further in, on you: the photograph experiment (Johansson and colleagues, 2005).
     Two faces. One is chosen, the other is handed over. The faces are drawings, not the photographs used. ---------- */
  (function () {
    var HB = 0.62, CH = 0.5, CW = 0.36, ASP = CW / CH, COLS = N >= 4096 ? 23 : 17, ROWS = Math.round(COLS / ASP);
    var HAIR = [RUST, WARMD], TOP = [YOU, WARML], BACK = mixc(WARMD, RUST, 0.4);
    /* what a point of card k shows: 0 the card, 1 hair, 2 skin, 3 clothes. x runs across from the middle, y down, both in card heights */
    function part(k, x, y) {
      var ax = Math.abs(x), face = x * x / 0.0225 + (y - 0.4) * (y - 0.4) / 0.0342 < 1;
      if (k === 0) {
        /* long hair with a straight fringe */
        if (face) return y < 0.275 ? 1 : 2;
        if (x * x / 0.042 + (y - 0.37) * (y - 0.37) / 0.0576 < 1 && y < 0.45) return 1;
        if (ax > 0.125 && ax < 0.21 && y >= 0.37 && y < 0.76) return 1;
      } else {
        /* short hair swept to one side, and a bun */
        if (x * x + (y - 0.14) * (y - 0.14) < 0.0056) return 1;
        if (face) return y < 0.3 - x * 0.35 ? 1 : 2;
        if (x * x / 0.0324 + (y - 0.36) * (y - 0.36) / 0.04 < 1 && y < 0.42) return 1;
      }
      if (ax < 0.055 && y > 0.5 && y < 0.72) return 2;
      if (x * x / 0.1089 + (y - 1.02) * (y - 1.02) / 0.1156 < 1) return 3;
      return 0;
    }
    /* mode: 0 face up, 1 face up and set aside, 2 face down */
    function card(F, k, cx, cy, hc, mode, chosen) {
      var wc = hc * ASP, cell = wc / COLS, x0 = cx - wc / 2, y0 = cy - hc / 2, dim = mode === 1 ? 0.34 : 1, i, j;
      for (j = 0; j < ROWS; j++) for (i = 0; i < COLS; i++) {
        var u = (i + 0.5) / COLS, v = (j + 0.5) / ROWS, p = part(k, (u - 0.5) * ASP, v), px = x0 + u * wc, py = y0 + v * hc;
        if (mode === 2) F.put(px, py, cell * 0.8, BACK, (i + j) & 1 ? 0.62 : 0.3, 0.3, 0);
        else if (p === 0) F.put(px, py, cell * 0.8, WARML, 0.09 * dim, 0.3, 0);
        else F.put(px, py, cell * 0.86, p === 1 ? HAIR[k] : p === 2 ? YOUL : TOP[k], dim, 0.3, 0);
      }
      /* the edge of the card; it turns white on the one that was chosen */
      var m = cell * 1.1, fw = wc + 2 * m, fh = hc + 2 * m, fs = chosen ? cell * 0.62 : cell * 0.36, fc = chosen ? WHITE : WARML, fa = chosen ? 1 : 0.4;
      for (i = 0; i <= COLS + 2; i++) {
        var ex = x0 - m + fw * i / (COLS + 2);
        F.put(ex, y0 - m, fs, fc, fa, 1, 0); F.put(ex, y0 - m + fh, fs, fc, fa, 1, 0);
      }
      for (j = 1; j <= ROWS + 1; j++) {
        var ey = y0 - m + fh * j / (ROWS + 2);
        F.put(x0 - m, ey, fs, fc, fa, 1, 0); F.put(x0 - m + fw, ey, fs, fc, fa, 1, 0);
      }
    }
    SC.mirror = {
      form: function (sc, st) {
        var F = Stage.make(sc), a = sc.a.cards;
        if (!a) return F;
        var w = Math.min(a.w, a.h / HB), bx = a.x + (a.w - w) / 2, cy = a.y + a.h / 2, done = st === 'rest', down = st === 'f2';
        card(F, 0, bx + w * 0.25, cy, w * CH * (done ? 0.86 : 1), down ? 2 : done ? 1 : 0, st !== 'f0');
        card(F, 1, bx + w * 0.75, cy, w * CH * (done ? 1.1 : 1), down ? 2 : 0, false);
        return F;
      },
      play: function (run, sc) {
        show(sc, 'f0', { dur: 1500, stagger: 700 });
        run.at(5600, function () { show(sc, 'f1', { dur: 500, stagger: 250, bend: 0 }); });
        run.at(8200, function () { show(sc, 'f2', { dur: 420, stagger: 300, bend: 0 }); });
        run.at(9400, function () { show(sc, 'rest', { dur: 800, stagger: 0, bend: 0 }); });
      }
    };
  })();

  /* =====================================================================
     the scroller
     ===================================================================== */
  var deck = $('#deck'), root = doc.documentElement;
  var TONE = { night: [10, 16, 29], paper: [241, 243, 248], deep: [16, 6, 9], dawn: [16, 38, 88] };
  var CH = ['The story', 'First check', 'Second check', 'Third check', 'Fourth check', 'Further in', 'The mirror', 'What is left'];
  var scenes = $$('.scene', deck).map(function (el, i) {
    var head = $('h1,h2', el), cl = el.classList;
    return {
      el: el, i: i, inner: $('.inner', el),
      tone: cl.contains('t-paper') ? 'paper' : cl.contains('t-deep') ? 'deep' : cl.contains('t-dawn') ? 'dawn' : 'night',
      dur: (+el.getAttribute('data-dur') || 12) * 1000,
      ch: +el.getAttribute('data-ch') || 0,
      title: head ? head.textContent : el.id,
      hooks: SC[el.id] || {},
      a: {}, state: 'rest',
      top: 0, h: 0, active: false, run: null, fx: '', nudged: false
    };
  });
  var NS = scenes.length, H = 0, loose = false, cur = -1, playing = false, elapsed = 0, lastT = 0, advancing = false, ownerChanged = false;

  scenes.forEach(function (sc) { if (sc.hooks.rest) sc.hooks.rest(sc); });

  /* rail */
  var rail = $('#rail'), ticks = [];
  scenes.forEach(function (sc, i) {
    var li = h('li', i && sc.ch !== scenes[i - 1].ch ? { 'class': 'gap' } : null);
    var b = h('button', { type: 'button', 'aria-label': 'Scene ' + (i + 1) + ': ' + sc.title, title: sc.title });
    b.addEventListener('click', function () { go(i); });
    li.appendChild(b);
    rail.appendChild(li);
    ticks.push(li);
  });
  var hudN = $('#hud-n'), hudCh = $('#hud-ch'), btnPlay = $('#play'), btnPrev = $('#prev'), btnNext = $('#next');
  $('#hud-of').textContent = '/ ' + NS;

  function activate(sc) {
    if (sc.active) return;
    sc.active = true;
    if (reduce.matches) return;
    var run = sc.run = new Run();
    $$('[data-in]', sc.el).forEach(function (el) { enter(run, el, el.getAttribute('data-in'), +el.getAttribute('data-d') || 0); });
    $$('.strike', sc.el).forEach(function (el) {
      run.anim(el, [{ backgroundSize: '0% .085em' }, { backgroundSize: '100% .085em' }],
        { duration: 700, delay: BASE + (+el.getAttribute('data-sd') || 850), easing: 'cubic-bezier(.6,0,.3,1)', fill: 'backwards' });
    });
    if (sc.hooks.play) sc.hooks.play(run, sc);
  }
  function deactivate(sc) {
    if (!sc.active) return;
    sc.active = false;
    if (sc.run) { sc.run.cancel(); sc.run = null; }
    sc.state = 'rest';
    if (sc.hooks.rest) sc.hooks.rest(sc);
  }

  function setCur(i) {
    if (i === cur) return;
    if (cur >= 0) ticks[cur].style.removeProperty('--t');
    cur = i;
    var sc = scenes[i];
    Stage.rebase(loose ? sc.top - deck.scrollTop : 0);
    owner = sc; ownerChanged = true;
    doc.body.setAttribute('data-tone', sc.tone);
    hudN.textContent = (i + 1 < 10 ? '0' : '') + (i + 1);
    hudCh.textContent = CH[sc.ch];
    ticks.forEach(function (li, k) {
      li.classList.toggle('done', k < i);
      li.classList.toggle('on', k === i);
      if (k === i) li.firstChild.setAttribute('aria-current', 'step'); else li.firstChild.removeAttribute('aria-current');
    });
    btnPrev.disabled = i === 0;
    btnNext.disabled = i === NS - 1;
    elapsed = 0; advancing = false;
    scenes.forEach(function (s) { s.nudged = false; });
  }

  function setFx(sc, o, y, s, live) {
    var key = o.toFixed(3) + '|' + y.toFixed(1) + '|' + s.toFixed(4) + '|' + (live ? 1 : 0);
    if (key === sc.fx) return;
    sc.fx = key;
    var st = sc.inner.style;
    st.setProperty('--o', o.toFixed(3));
    st.setProperty('--y', y.toFixed(1) + 'px');
    st.setProperty('--s', s.toFixed(4));
    st.pointerEvents = live ? '' : 'none';
  }
  function clearFx(sc) {
    if (sc.fx === 'x') return;
    sc.fx = 'x';
    var st = sc.inner.style;
    st.removeProperty('--o'); st.removeProperty('--y'); st.removeProperty('--s'); st.pointerEvents = '';
  }

  var ticking = false;
  function update() {
    ticking = false;
    var y = deck.scrollTop, k = 0, i;
    for (i = 0; i < NS; i++) { if (scenes[i].top <= y + 1) k = i; else break; }
    var a = scenes[k], b = scenes[k + 1];
    var f = b ? clamp((y - (b.top - H)) / H, 0, 1) : 0;
    staged = false;
    if (!loose) {
      var move = reduce.matches ? 0 : 0.82;
      for (i = 0; i < NS; i++) {
        var sc = scenes[i];
        if (sc === a) setFx(sc, 1 - smooth(clamp(f / 0.5, 0, 1)), f * H * move, 1 - 0.05 * f * (move ? 1 : 0), f < 0.5);
        else if (sc === b && f > 0) setFx(sc, smooth(clamp((f - 0.5) / 0.5, 0, 1)), -(1 - f) * H * move, 1 - 0.04 * (1 - f) * (move ? 1 : 0), f >= 0.5);
        else setFx(sc, 0, 0, 1, false);
      }
      var ci = f < 0.5 ? k : k + 1;
      setCur(ci);
      for (i = 0; i < NS; i++) { if (i === ci) activate(scenes[i]); else deactivate(scenes[i]); }
    } else {
      var mid = y + H * 0.45, m = 0;
      for (i = 0; i < NS; i++) if (scenes[i].top <= mid) m = i;
      setCur(m);
      for (i = 0; i < NS; i++) {
        var s2 = scenes[i];
        clearFx(s2);
        var vt = s2.top - y, vb = vt + s2.h;
        if (vt < H * 0.8 && vb > H * 0.2) activate(s2);
        else if (vb <= 0 || vt >= H) deactivate(s2);
      }
    }
    /* the page colour runs behind the dots, blended between the two scenes in view */
    var bf = loose ? smooth(clamp((f - 0.3) / 0.4, 0, 1)) : smooth(f);
    var c = mixc(TONE[a.tone], TONE[(b || a).tone], bf);
    doc.body.style.backgroundColor = 'rgb(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ')';
    if (ownerChanged) {
      ownerChanged = false;
      if (!staged) Stage.to(formOf(owner), { dur: 1400, stagger: 500 });
    }
    Stage.origin(loose ? owner.top - y : 0);
  }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }
  deck.addEventListener('scroll', onScroll, { passive: true });

  function measure() {
    H = deck.clientHeight;
    root.style.setProperty('--H', H + 'px');
    // 1. natural sizes, with any earlier fitting removed
    var minZ = 1;
    function unfit(sc) { sc.inner.style.zoom = ''; sc.inner.style.width = ''; }
    scenes.forEach(unfit);
    scenes.forEach(function (sc) {
      sc.w0 = sc.inner.offsetWidth;
      var cs = window.getComputedStyle(sc.el);
      var room = H - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom), ih = sc.inner.offsetHeight;
      sc.z = ih > room + 1 ? room / ih : 1;
      sc.room = room;
      if (sc.z < minZ) minZ = sc.z;
    });
    // 2. a scene that is a little too tall is shrunk to fit; if any is much too tall, give up on one-screen scenes
    var tall = minZ < 0.84;
    if (!tall && minZ < 1) {
      scenes.forEach(function (sc) { if (sc.z < 1) { sc.zz = sc.z * 0.985; sc.inner.style.width = sc.w0 + 'px'; sc.inner.style.zoom = sc.zz.toFixed(3); } });
      // a shrunk paragraph can break one line later than it did at full size, so tighten until it holds
      for (var pass = 0; pass < 3; pass++) {
        scenes.forEach(function (sc) {
          var over = sc.el.offsetHeight - H;
          if (sc.z < 1 && over > 1) { sc.zz *= sc.room / (sc.room + over) * 0.992; sc.inner.style.zoom = sc.zz.toFixed(3); }
        });
      }
      scenes.forEach(function (sc) { if (sc.el.offsetHeight > H + 6 || (sc.z < 1 && sc.zz < 0.8)) tall = true; });
      if (tall) scenes.forEach(unfit);
    }
    scenes.forEach(function (sc) { sc.top = sc.el.offsetTop; sc.h = sc.el.offsetHeight; });
    if (tall !== loose) {
      loose = tall;
      doc.body.classList.toggle('loose', loose);
    }
    onMeasure.forEach(function (fn) { fn(); });
    // 3. where each scene wants its dots, measured with the scroll effects switched off
    scenes.forEach(function (sc) { sc.inner.style.transform = 'none'; });
    scenes.forEach(function (sc) {
      var r0 = sc.el.getBoundingClientRect();
      sc.a = {};
      $$('[data-a]', sc.el).forEach(function (el) {
        var r = el.getBoundingClientRect();
        sc.a[el.getAttribute('data-a')] = { x: r.left - r0.left, y: r.top - r0.top, w: r.width, h: r.height };
      });
    });
    scenes.forEach(function (sc) { sc.inner.style.transform = ''; });
    scenes.forEach(function (sc) { if (sc.hooks.place) sc.hooks.place(sc); });
    Stage.resize();
    update();
    Stage.retarget(formOf(owner));
  }

  /* moving between scenes */
  var scrollAnim = null;
  function stopScroll() {
    if (!scrollAnim) return;
    cancelAnimationFrame(scrollAnim.id);
    scrollAnim = null;
    deck.style.scrollSnapType = '';
  }
  function scrollTo(to, dur) {
    stopScroll();
    var from = deck.scrollTop, t0 = performance.now(), st = { id: 0 };
    if (Math.abs(to - from) < 2) return;
    deck.style.scrollSnapType = 'none';
    function step(now) {
      var t = clamp((now - t0) / dur, 0, 1);
      deck.scrollTop = from + (to - from) * easeIO(t);
      if (t < 1) st.id = requestAnimationFrame(step);
      else { scrollAnim = null; deck.style.scrollSnapType = ''; }
    }
    scrollAnim = st;
    st.id = requestAnimationFrame(step);
  }
  function jump(to) {
    stopScroll();
    deck.style.scrollSnapType = 'none';
    deck.scrollTop = to;
    deck.style.scrollSnapType = '';
    update();
    if (!reduce.matches && deck.animate) deck.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
  }
  function go(i) {
    i = clamp(i, 0, NS - 1);
    var to = scenes[i].top;
    if (reduce.matches || Math.abs(i - cur) > 2) jump(to);
    else scrollTo(to, 850);
  }
  function fwd() {
    var sc = scenes[cur], y = deck.scrollTop;
    if (loose && sc.top + sc.h - (y + H) > 24) scrollTo(Math.min(y + H * 0.8, sc.top + sc.h - H), 500);
    else go(cur + 1);
  }
  function back() {
    var sc = scenes[cur], y = deck.scrollTop;
    if (loose && y - sc.top > 24) scrollTo(Math.max(y - H * 0.8, sc.top), 500);
    else go(cur - 1);
  }
  ['touchstart', 'pointerdown'].forEach(function (ev) {
    deck.addEventListener(ev, stopScroll, { passive: true });
  });
  /* A mouse wheel notch is too small to carry a full-screen snap, so with one scene per screen the wheel steps scene by scene.
     One gesture is one step: the tail of a trackpad swipe is ignored until a new push starts. */
  var wheel = { acc: 0, lock: 0, t: 0, mag: 0, armed: true };
  deck.addEventListener('wheel', function (e) {
    if (e.ctrlKey) return;
    if (loose) { stopScroll(); return; }
    e.preventDefault();
    var now = performance.now();
    var dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * H : e.deltaY;
    var mag = Math.abs(dy);
    if (now - wheel.t > 140 || mag > wheel.mag + 3) wheel.armed = true;
    if (now - wheel.t > 260) wheel.acc = 0;
    wheel.t = now; wheel.mag = mag;
    if (now < wheel.lock || !wheel.armed) return;
    wheel.acc += dy;
    if (Math.abs(wheel.acc) >= 30) {
      var dir = wheel.acc > 0 ? 1 : -1;
      wheel.acc = 0; wheel.armed = false; wheel.lock = now + 950;
      go(cur + dir);
    }
  }, { passive: false });

  /* letting it play */
  function setPlaying(v) {
    if (v === playing) return;
    playing = v;
    btnPlay.setAttribute('aria-pressed', v ? 'true' : 'false');
    btnPlay.setAttribute('aria-label', v ? 'Pause the tour' : 'Play the tour automatically');
    if (v) {
      if (cur >= NS - 1) go(0);
      elapsed = 0; advancing = false; lastT = performance.now();
      requestAnimationFrame(tick);
    } else if (cur >= 0) ticks[cur].style.removeProperty('--t');
  }
  function tick(now) {
    if (!playing) return;
    var dt = Math.min(120, now - lastT);
    lastT = now;
    if (!doc.hidden && !scrollAnim) elapsed += dt;
    var sc = scenes[cur], t = clamp(elapsed / sc.dur, 0, 1);
    ticks[cur].style.setProperty('--t', t.toFixed(3));
    if (loose && !sc.nudged && t > 0.45 && sc.h > H + 24) {
      sc.nudged = true;
      scrollTo(sc.top + sc.h - H, 900);
    }
    if (t >= 1 && !advancing) {
      if (cur >= NS - 1) { setPlaying(false); return; }
      advancing = true;
      go(cur + 1);
    }
    requestAnimationFrame(tick);
  }

  btnPlay.addEventListener('click', function () { setPlaying(!playing); });
  btnPrev.addEventListener('click', function () { go(cur - 1); });
  btnNext.addEventListener('click', function () { go(cur + 1); });
  $('#start-play').addEventListener('click', function () { setPlaying(true); go(1); });
  $('#again').addEventListener('click', function () { setPlaying(false); go(0); });

  doc.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var t = e.target, onControl = t && (t.tagName === 'BUTTON' || t.tagName === 'A');
    switch (e.key) {
      case 'ArrowDown': case 'ArrowRight': case 'PageDown': fwd(); break;
      case 'ArrowUp': case 'ArrowLeft': case 'PageUp': back(); break;
      case ' ': case 'Spacebar': if (onControl) return; if (e.shiftKey) back(); else fwd(); break;
      case 'Home': go(0); break;
      case 'End': go(NS - 1); break;
      case 'p': case 'P': setPlaying(!playing); break;
      default: return;
    }
    e.preventDefault();
  });

  /* keep measurements honest as fonts, pictures and the window change */
  var pending = false;
  function remeasure() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () { pending = false; measure(); });
  }
  window.addEventListener('resize', remeasure);
  if (window.ResizeObserver) {
    var ro = new ResizeObserver(remeasure);
    ro.observe(deck);
    scenes.forEach(function (sc) { ro.observe(sc.el); });
  }
  if (doc.fonts && doc.fonts.load) {
    doc.fonts.load('800 100px "Bricolage Grotesque"').then(function () { fontOK = true; remeasure(); }, function () {});
  }
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(remeasure);
  window.addEventListener('load', remeasure);
  if (reduce.addEventListener) reduce.addEventListener('change', function () { scenes.forEach(function (sc) { sc.fx = ''; }); update(); });

  measure();
  var hash0 = (window.location.hash || '').replace(/^#/, '');
  if (hash0) {
    for (var q = 0; q < NS; q++) if (scenes[q].el.id === hash0) { deck.scrollTop = scenes[q].top; update(); break; }
  }

  window.__tour = {
    scenes: scenes, go: go, setPlaying: setPlaying, dots: N, busy: Stage.busy,
    state: function () { return { cur: cur, loose: loose, playing: playing, H: H }; }
  };
})();
