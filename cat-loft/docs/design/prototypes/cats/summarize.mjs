import { run, ARCH } from './sim.mjs';
const minutes = +(process.argv[2] || 40);
const trios = (process.argv[3] || 'cuddlebug,gremlin,wallflower;hunter,loaf,diva').split(';').map((t) => t.split(','));
const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
const keys = ['sleep', 'loaf', 'watch', 'groom', 'eat', 'drink', 'wander', 'explore', 'perch', 'scratch', 'soloplay', 'mischief', 'zoomies', 'social', 'chase', 'wake'];
for (const trio of trios) {
  const acc = {}; const room = {};
  for (const seed of seeds) {
    const r = run(minutes, seed, trio);
    for (const [name, c] of Object.entries(r.cats)) {
      acc[name] ??= { pct: {}, sw: 0, nap: 0, awake: 0, starts: {} };
      for (const k of keys) acc[name].pct[k] = (acc[name].pct[k] || 0) + (c.pct[k] || 0) / seeds.length;
      for (const k of keys) acc[name].starts[k] = (acc[name].starts[k] || 0) + (c.starts[k] || 0) / seeds.length / minutes * 10;
      acc[name].sw += c.switchesPerMin / seeds.length; acc[name].nap += c.napAvg / seeds.length; acc[name].awake += c.awakeAvg / seeds.length;
    }
    for (const [k, v] of Object.entries(r.room)) {
      if (Array.isArray(v)) { room[k] ??= v.map(() => 0); v.forEach((x, i) => room[k][i] += x / seeds.length); }
      else if (k.endsWith('MaxS')) room[k] = Math.max(room[k] || 0, v);
      else if (k.endsWith('MinS')) room[k] = Math.min(room[k] ?? 1e9, v ?? 1e9);
      else room[k] = (room[k] || 0) + (v || 0) / seeds.length;
    }
  }
  console.log('\n=== trio:', trio.join(', '), `(${minutes} min x ${seeds.length} seeds) ===`);
  console.log('time %'.padEnd(11) + keys.map((k) => k.slice(0, 6).padStart(7)).join(''));
  for (const [name, a] of Object.entries(acc)) console.log(name.padEnd(11) + keys.map((k) => a.pct[k].toFixed(1).padStart(7)).join(''));
  console.log('starts/10min');
  for (const [name, a] of Object.entries(acc)) console.log(name.padEnd(11) + keys.map((k) => a.starts[k].toFixed(1).padStart(7)).join(''));
  for (const [name, a] of Object.entries(acc)) console.log(`${name.padEnd(11)} switches/min ${a.sw.toFixed(2)}  nap avg ${a.nap.toFixed(0)}s  awake bout avg ${a.awake.toFixed(0)}s`);
  const f = (v) => (typeof v === 'number' ? v.toFixed(1) : v.map((x) => x.toFixed(1)).join('/'));
  console.log('room:', Object.entries(room).map(([k, v]) => `${k}=${f(v)}`).join('  '));
}
