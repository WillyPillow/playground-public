// Screen flick -> world throw. s = |v_px| / min(w,h)  ("screens per second").
const g = 9.81, h0 = 0.45;   // released from carry height
console.log('s (scr/s)  phone px/s  desktop px/s  speed m/s  elev deg  air time s  air range m   apex m');
for (const s of [0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6]) {
  const speed = Math.min(8.5, 1.6 + 1.5 * s);
  const elev = 28 + 10 * Math.max(0, Math.min(1, (s - 1) / 3));
  const vy = speed * Math.sin(elev * Math.PI / 180), vx = speed * Math.cos(elev * Math.PI / 180);
  const t = (vy + Math.sqrt(vy * vy + 2 * g * h0)) / g;
  console.log(String(s).padStart(6), String(Math.round(s * 400)).padStart(11), String(Math.round(s * 800)).padStart(12), speed.toFixed(1).padStart(11), elev.toFixed(0).padStart(8), t.toFixed(2).padStart(10), (vx * t).toFixed(1).padStart(11), (h0 + vy * vy / (2 * g)).toFixed(2).padStart(10));
}
console.log('\nTap-lob: from hand origin H (y=1.1 m) to tapped floor point P at horizontal distance D; T = clamp(0.45 + 0.12*D, 0.5, 0.95)');
console.log('  D m   T s   v_horiz m/s  v_up m/s  apex m');
for (const D of [0.5, 1, 2, 3, 4, 5]) {
  const T = Math.max(0.5, Math.min(0.95, 0.45 + 0.12 * D));
  const vh = D / T, vy = (-1.1 + 0.5 * g * T * T) / T;
  console.log(String(D).padStart(5), T.toFixed(2).padStart(6), vh.toFixed(1).padStart(10), vy.toFixed(1).padStart(10), (1.1 + Math.max(0, vy) ** 2 / (2 * g)).toFixed(2).padStart(8));
}
console.log('\nPetting cadence. u = pointer speed in cat-lengths/s; L = on-screen cat length px (floor 0.2*S)');
const q = u => u < 0.15 ? 0 : u < 0.5 ? (u - 0.15) / 0.35 : u <= 4 ? 1 : u < 8 ? 1 - 0.7 * (u - 4) / 4 : 0.3;
console.log('  rub (peak-to-peak px @ Hz)   avg px/s   u @L=152   q    stroke every (s)   fill fav/liked/neutral (s)');
for (const [A, f] of [[40, 1.2], [60, 1.5], [80, 2], [100, 3], [120, 4], [140, 6], [0, 0]]) {
  const v = 2 * A * f, u = v / 152, qq = q(u);
  const every = v > 0 ? Math.max(0.3, 0.9 * 152 / v) : Infinity;
  console.log('  ', (A + ' px @ ' + f + ' Hz').padEnd(24), String(Math.round(v)).padStart(7), u.toFixed(2).padStart(9), qq.toFixed(2).padStart(6), (isFinite(every) ? every.toFixed(2) : '-').padStart(10), '        ', qq ? [3.5, 5, 8].map(T => (T / qq).toFixed(1)).join(' / ') : 'never');
}
