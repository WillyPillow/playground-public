#!/usr/bin/env node
// Soak test: runs the simulation headlessly with a scripted robot player and reports what the cats did,
// how fast it ran, and any broken invariants. Exit code 1 when there were violations.
//
//   node tools/soak.mjs [--minutes 20] [--seed 1] [--player idle|laser|wand|throw|pet|mixed] [--dt 0.016667] [--events] [--json]

import { Sim } from '../src/sim/sim.js';
import { makeRobot, ROBOT_MODES } from './lib/robot-player.mjs';
import { checkCat, checkToys } from './lib/sim-invariants.mjs';
import { ACTIONS } from '../src/sim/types.js';

function parseArgs(argv) {
  const out = { minutes: 20, seed: 1, player: 'mixed', dt: 1 / 60, events: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--events') out.events = true;
    else if (a === '--json') out.json = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a.startsWith('--')) {
      const key = a.slice(2);
      const v = argv[++i];
      if (key === 'player') out.player = v;
      else if (key in out) out[key] = Number(v);
      else throw new Error(`unknown option ${a}`);
    }
  }
  if (!ROBOT_MODES.includes(out.player)) throw new Error(`--player must be one of ${ROBOT_MODES.join(', ')}`);
  if (!(out.minutes > 0) || !(out.dt > 0) || !Number.isFinite(out.seed)) throw new Error('bad --minutes / --dt / --seed');
  return out;
}

const STUCK_LIMIT = 10;
const BEHAVIOUR_LIMIT = 300;
const MAX_REPORTED = 12;

/**
 * Runs one soak. Exported so tests and other tools can use it.
 * @returns {{ violations: string[], violationCount: number, oddActions: Record<string, number>, cats: object[], events: Record<string, number>, simMinutesPerSecond: number, msPerUpdate: number }}
 */
export function soak({ minutes = 20, seed = 1, player = 'mixed', dt = 1 / 60 } = {}) {
  const sim = new Sim({ seed });
  const robot = makeRobot(sim, player, seed);
  const events = {};
  const perCat = new Map(sim.cats.map((c) => [c, { events: {}, time: {}, since: 0, anchor: { x: c.pos.x, y: c.pos.y, z: c.pos.z }, stuckFor: 0, stuckReported: false, longReported: false }]));
  const violations = [];
  /** not failures: seconds an action was played in a posture ACTIONS does not list for it */
  const oddActions = {};
  let violationCount = 0;
  const violate = (msg) => {
    violationCount++;
    if (violations.length < MAX_REPORTED) violations.push(`t=${sim.time.toFixed(2)}s  ${msg}`);
  };
  sim.bus.on('*', (type, payload) => {
    events[type] = (events[type] || 0) + 1;
    const cat = payload && payload.cat;
    const rec = cat && perCat.get(cat);
    if (!rec) return;
    rec.events[type] = (rec.events[type] || 0) + 1;
    if (type === 'cat:behaviour') {
      rec.since = sim.time;
      rec.longReported = false;
    }
  });
  const steps = Math.round((minutes * 60) / dt);
  const t0 = performance.now();
  for (let i = 0; i < steps; i++) {
    robot.step(dt);
    sim.update(dt);
    for (const cat of sim.cats) {
      const rec = perCat.get(cat);
      rec.time[cat.behaviour] = (rec.time[cat.behaviour] || 0) + dt;
      const act = cat.pose.action;
      if (act && ACTIONS[act.name] && !ACTIONS[act.name].postures.includes(cat.pose.posture)) {
        const key = act.name + " while " + cat.pose.posture;
        oddActions[key] = (oddActions[key] || 0) + dt;
      }
      const bad = checkCat(sim, cat);
      if (bad) violate(`${cat.name} [${cat.behaviour}] ${bad}`);
      // stuck: trying to move but going nowhere
      if (cat.moving && Math.hypot(cat.pos.x - rec.anchor.x, cat.pos.y - rec.anchor.y, cat.pos.z - rec.anchor.z) < 0.05) {
        rec.stuckFor += dt;
        if (rec.stuckFor > STUCK_LIMIT && !rec.stuckReported) {
          rec.stuckReported = true;
          violate(`${cat.name} [${cat.behaviour}] stuck for more than ${STUCK_LIMIT} s at (${cat.pos.x.toFixed(2)}, ${cat.pos.y.toFixed(2)}, ${cat.pos.z.toFixed(2)})`);
        }
      } else {
        rec.stuckFor = 0;
        rec.stuckReported = false;
        rec.anchor.x = cat.pos.x;
        rec.anchor.y = cat.pos.y;
        rec.anchor.z = cat.pos.z;
      }
      if (sim.time - rec.since > BEHAVIOUR_LIMIT && !rec.longReported) {
        rec.longReported = true;
        violate(`${cat.name} has been in "${cat.behaviour}" for more than ${BEHAVIOUR_LIMIT / 60} minutes`);
      }
    }
    const badToy = checkToys(sim);
    if (badToy) violate(badToy);
  }
  const real = (performance.now() - t0) / 1000;
  const total = steps * dt;
  return {
    sim,
    violations,
    violationCount,
    oddActions,
    events,
    simMinutesPerSecond: total / 60 / real,
    msPerUpdate: (real * 1000) / steps,
    cats: sim.cats.map((cat) => {
      const rec = perCat.get(cat);
      const share = {};
      for (const [k, v] of Object.entries(rec.time).sort((a, b) => b[1] - a[1])) share[k] = v / total;
      return { name: cat.name, share, events: rec.events, distance: cat.motor.distance, jumps: cat.motor.jumps, needs: { ...cat.needs }, friendship: { ...cat.friendship }, mood: cat.mood, activity: cat.activity };
    }),
  };
}

const pct = (x) => `${(x * 100).toFixed(0)}%`;
const kv = (obj, fmt = (v) => v) => Object.entries(obj).map(([k, v]) => `${k.replace(/^cat:/, '')} ${fmt(v)}`).join('  ');

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('node tools/soak.mjs [--minutes 20] [--seed 1] [--player idle|laser|wand|throw|pet|mixed] [--dt 0.016667] [--events] [--json]');
    return;
  }
  const r = soak(opts);
  if (opts.json) {
    const { sim, ...rest } = r;
    console.log(JSON.stringify(rest, null, 1));
  } else {
    console.log(`soak: ${opts.minutes} min  seed ${opts.seed}  player ${opts.player}  dt ${opts.dt.toFixed(5)}`);
    console.log(`speed: ${r.simMinutesPerSecond.toFixed(1)} simulated minutes per real second  (${(r.msPerUpdate * 1000).toFixed(1)} us per update)`);
    for (const c of r.cats) {
      console.log(`\n${c.name}  -  ${c.activity} (${c.mood})`);
      console.log(`  time    ${kv(c.share, pct)}`);
      console.log(`  events  ${kv(Object.fromEntries(Object.entries(c.events).filter(([k]) => k !== 'cat:behaviour')))}`);
      console.log(`  moved   ${c.distance.toFixed(0)} m, ${c.jumps} jumps, ${c.events['cat:behaviour'] || 0} behaviour changes`);
      console.log(`  needs   ${kv(c.needs, (v) => v.toFixed(2))}   friendship ${c.friendship.points.toFixed(1)} pts (level ${c.friendship.level})`);
    }
    const world = Object.fromEntries(Object.entries(r.events).filter(([k]) => !k.startsWith('cat:')));
    console.log(`\nworld events  ${kv(world)}`);
    if (opts.events) console.log(`all events    ${kv(r.events)}`);
    // [life] the room director's view: how many cats were asleep at once, lulls, loud gags
    const ds = r.sim.director && r.sim.director.stats;
    if (ds) {
      const tot = ds.asleep.reduce((a, b) => a + b, 0) || 1;
      console.log(`room          asleep 0/1/2/all ${ds.asleep.map((v) => pct(v / tot)).join(' ')}  lively starts ${ds.livelyStarts} (every ${(tot / Math.max(1, ds.livelyStarts)).toFixed(0)} s, longest lull ${ds.maxLull.toFixed(0)} s)  loud ${ds.loudStarts} (min gap ${Number.isFinite(ds.minLoudGap) ? ds.minLoudGap.toFixed(0) : '-'} s)  relief wakes ${ds.reliefWakes}  nudges ${ds.nudges}`);
    }
    console.log(`moments       ${r.sim.moments.count}/${r.sim.moments.total}  ${Object.keys(r.sim.moments.unlocked).join(' ')}`);
    {
      // [play] one line of play tuning numbers
      const e = (k) => r.events[k] || 0;
      const landed = e('cat:catch') + e('cat:miss');
      console.log(`play          pounces ${(e('cat:pounce') / opts.minutes).toFixed(1)}/min  caught ${landed ? Math.round((100 * e('cat:catch')) / landed) : 0}%  wand wins ${e('cat:win')}  protests ${e('cat:protest')}  swats ${e('cat:swat')}  melts ${e('cat:melt')}  belly traps ${e('cat:bellytrap')}  refusals ${e('cat:refuse')}  inspections ${e('cat:inspect')}  gifts ${e('cat:gift')}  blinks ${e('cat:slowblink')}`);
    }
    const odd = Object.entries(r.oddActions);
    if (odd.length) console.log('odd actions   ' + odd.map(([k, v]) => k + ' ' + v.toFixed(1) + ' s').join('  ') + '   (posture not listed for the action; not a failure)');
    if (r.violationCount) {
      console.log(`\nVIOLATIONS: ${r.violationCount}${r.violationCount > r.violations.length ? ` (first ${r.violations.length} shown)` : ''}`);
      for (const v of r.violations) console.log(`  ${v}`);
    } else {
      console.log('\nno invariant violations');
    }
  }
  process.exitCode = r.violationCount ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) main();
