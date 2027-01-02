#!/usr/bin/env node
// Verifies the color science that index.html ships with.
//
// Nothing here is a second copy of the math: the matrices, the transfer
// function constants and the CIEDE2000 routine are all pulled straight out of
// index.html and checked against published values. No dependencies.
//
//   node tools/check-color-math.js

"use strict";
var fs = require("fs"), path = require("path");

var PAGE = path.join(__dirname, "..", "index.html");
var src = fs.readFileSync(PAGE, "utf8");
var js = src.match(/<script>([\s\S]*)<\/script>/)[1];

var fails = 0, checks = 0;
function ok(label, pass, detail) {
  checks++;
  if (!pass) fails++;
  console.log((pass ? "  pass  " : "  FAIL  ") + label + (detail ? "   " + detail : ""));
}
function near(a, b, tol) { return Math.abs(a - b) <= tol; }

// ── pull the constants out of the page ──────────────────────────────────────
function grabMatrices(key) {
  var re = new RegExp(key + ":(\\[\\[[\\s\\S]*?\\]\\])", "g"), out = [], m;
  while ((m = re.exec(js))) out.push(JSON.parse(m[1].replace(/\s+/g, "")));
  return out;
}
var toXYZ = grabMatrices("toXYZ"), fromXYZ = grabMatrices("fromXYZ"), prim = grabMatrices("prim");
var NAMES = ["sRGB", "Display P3", "BT.2020"];

if (toXYZ.length !== 3 || fromXYZ.length !== 3 || prim.length !== 3) {
  console.error("Could not parse three spaces out of index.html — the file layout changed.");
  process.exit(2);
}

// ── published reference values ──────────────────────────────────────────────
var D65 = [0.3127, 0.3290];
var PRIMARIES = {                        // IEC 61966-2-1, SMPTE EG 432-1, ITU-R BT.2020-2
  "sRGB":       [[0.640, 0.330], [0.300, 0.600], [0.150, 0.060]],
  "Display P3": [[0.680, 0.320], [0.265, 0.690], [0.150, 0.060]],
  "BT.2020":    [[0.708, 0.292], [0.170, 0.797], [0.131, 0.046]]
};

function mul(m, v) {
  return [m[0][0]*v[0] + m[0][1]*v[1] + m[0][2]*v[2],
          m[1][0]*v[0] + m[1][1]*v[1] + m[1][2]*v[2],
          m[2][0]*v[0] + m[2][1]*v[1] + m[2][2]*v[2]];
}
function xy(v) { var s = v[0] + v[1] + v[2]; return [v[0]/s, v[1]/s]; }

// ── 1. matrices invert each other ───────────────────────────────────────────
console.log("\nMatrix round-trip (toXYZ x fromXYZ = identity)");
NAMES.forEach(function (name, i) {
  var worst = 0;
  for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) {
    var v = fromXYZ[i][r][0]*toXYZ[i][0][c] + fromXYZ[i][r][1]*toXYZ[i][1][c] + fromXYZ[i][r][2]*toXYZ[i][2][c];
    worst = Math.max(worst, Math.abs(v - (r === c ? 1 : 0)));
  }
  ok(name, worst < 1e-9, "max error " + worst.toExponential(1));
});

// ── 2. every space whitepoints at D65 ───────────────────────────────────────
console.log("\nWhite point (r=g=b=1 lands on D65)");
NAMES.forEach(function (name, i) {
  var w = xy(mul(toXYZ[i], [1, 1, 1]));
  ok(name, near(w[0], D65[0], 5e-5) && near(w[1], D65[1], 5e-5),
     w[0].toFixed(4) + ", " + w[1].toFixed(4));
});

// ── 3. primaries match the standards ────────────────────────────────────────
console.log("\nPrimary chromaticities vs the published standards");
NAMES.forEach(function (name, i) {
  ["R", "G", "B"].forEach(function (ch, c) {
    var basis = [0, 0, 0]; basis[c] = 1;
    var got = xy(mul(toXYZ[i], basis)), want = PRIMARIES[name][c];
    ok(name + " " + ch, near(got[0], want[0], 5e-4) && near(got[1], want[1], 5e-4),
       got[0].toFixed(4) + ", " + got[1].toFixed(4) + "  (spec " + want[0].toFixed(3) + ", " + want[1].toFixed(3) + ")");
  });
  // the triangle the diagram draws must agree with the matrix it ships with
  var drawn = prim[i], agrees = true;
  for (var c2 = 0; c2 < 3; c2++) {
    var b = [0, 0, 0]; b[c2] = 1;
    var g = xy(mul(toXYZ[i], b));
    if (!near(g[0], drawn[c2][0], 5e-4) || !near(g[1], drawn[c2][1], 5e-4)) agrees = false;
  }
  ok(name + " diagram triangle matches its matrix", agrees);
});

// ── 4. transfer functions round-trip, using the page's own code ─────────────
console.log("\nTransfer functions (decode then re-encode is lossless)");
var tfSrc = js.match(/var srgbTF[\s\S]*?var SPACES/)[0].replace(/var SPACES$/, "");
var tf = new Function(tfSrc + "; return {srgb: srgbTF, rec2020: rec2020TF, AA: AA, BB: BB};")();
ok("BT.2020 alpha = 1.09929682680944", near(tf.AA, 1.09929682680944, 1e-14), String(tf.AA));
ok("BT.2020 beta  = 0.018053968510807", near(tf.BB, 0.018053968510807, 1e-15), String(tf.BB));
[["sRGB curve", tf.srgb], ["BT.2020 curve", tf.rec2020]].forEach(function (p) {
  var worst = 0;
  for (var i = 0; i <= 1000; i++) {
    var v = i / 1000;
    worst = Math.max(worst, Math.abs(p[1].fromLin(p[1].toLin(v)) - v));
  }
  ok(p[0], worst < 1e-12, "max error " + worst.toExponential(1));
});

// ── 5. CIEDE2000 against the Sharma reference vectors ───────────────────────
// Sharma, Wu & Dalal (2005), "The CIEDE2000 Color-Difference Formula", Table 1.
console.log("\nCIEDE2000 vs the Sharma et al. reference vectors");
var dE = new Function(
  js.match(/^function deltaE00\(l1,l2\)\{[\s\S]*?^\}/m)[0] + "; return deltaE00;")();
var SHARMA = [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
  [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
  [[50, 2.8361, -74.0200], [50, 0, -82.7485], 3.4412],
  [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0000],
  [[50, -1.1848, -84.8006], [50, 0, -82.7485], 1.0000],
  [[50, -0.9009, -85.5211], [50, 0, -82.7485], 1.0000],
  [[50, 0, 0], [50, -1, 2], 2.3669],
  [[50, -1, 2], [50, 0, 0], 2.3669],
  [[50, 2.4900, -0.0010], [50, -2.4900, 0.0009], 7.1792],
  [[50, 2.4900, -0.0010], [50, -2.4900, 0.0010], 7.1792],
  [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  [[63.0109, -31.0961, -5.8663], [62.8187, -29.7946, -4.0864], 1.2630],
  [[35.0831, -44.1164, 3.7933], [35.0232, -40.0716, 1.5901], 1.8645],
  [[22.7233, 20.0904, -46.6940], [23.0331, 14.9730, -42.5619], 2.0373],
  [[2.0776, 0.0795, -1.1350], [0.9033, -0.0636, -0.5514], 0.9082]
];
var worstDE = 0;
SHARMA.forEach(function (t) { worstDE = Math.max(worstDE, Math.abs(dE(t[0], t[1]) - t[2])); });
ok(SHARMA.length + " reference pairs", worstDE < 1e-4, "max error " + worstDE.toExponential(1));
ok("identical colors give zero", dE([50, 10, -20], [50, 10, -20]) === 0);
ok("symmetric in its arguments",
   near(dE([40, 12, -5], [66, -30, 41]), dE([66, -30, 41], [40, 12, -5]), 1e-12));

// ── 6. a neutral stays neutral through every space ──────────────────────────
console.log("\nNeutral round-trip (18% gray keeps its chromaticity everywhere)");
var labSrc = js.match(/var WP=\[[\s\S]*?^\}/m)[0];
var toLab = new Function(labSrc + "; return xyzToLab;")();
var gray = 0.461, srcXYZ = mul(toXYZ[0], [0, 1, 2].map(function () { return tf.srgb.toLin(gray); }));
NAMES.forEach(function (name, i) {
  var curve = i === 2 ? tf.rec2020 : tf.srgb;
  var enc = mul(fromXYZ[i], srcXYZ).map(curve.fromLin);
  var back = mul(toXYZ[i], enc.map(curve.toLin));
  var c = xy(back), d = dE(toLab(srcXYZ), toLab(back));
  ok(name, near(c[0], D65[0], 5e-5) && near(c[1], D65[1], 5e-5) && d < 1e-6,
     "encodes to " + enc[0].toFixed(4) + ", dE " + d.toExponential(1));
});

console.log("\n" + (fails ? fails + " of " + checks + " checks FAILED" : "all " + checks + " checks passed") + "\n");
process.exit(fails ? 1 : 0);
