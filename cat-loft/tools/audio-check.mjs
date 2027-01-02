#!/usr/bin/env node
// Audio check: renders every synthesised sound in headless Chromium through dev/audio-lab.html, saves the
// spectrograms under shots/audio/ and fails when a sound is silent, clips, contains NaN, leaks nodes or is
// far outside its intended duration. Then drives the live engine through a simulated minute.
//
//   node tools/audio-check.mjs [names...] [--no-singles] [--no-sheet] [--no-engine] [--out shots/audio]
//
//   names         only check these sounds (default: all of them)
//   --no-singles  skip the one-PNG-per-sound pass (the contact sheets still measure everything)
//   --no-sheet    skip the contact sheets
//   --no-engine   skip the engine test
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { startServer, projectRoot } from './serve.mjs';
import { launchBrowser, newPage, waitReady } from './lib/browser.mjs';

const argv = process.argv.slice(2);
const opts = { singles: true, sheet: true, engine: true, out: 'shots/audio' };
const only = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--no-singles') opts.singles = false;
  else if (a === '--no-sheet') opts.sheet = false;
  else if (a === '--no-engine') opts.engine = false;
  else if (a === '--out') opts.out = argv[++i];
  else only.push(a);
}
const outDir = path.resolve(projectRoot, opts.out);
await mkdir(outDir, { recursive: true });

const PEAK_LIMIT = 0.95;
const problems = [];
const rows = [];
const extremes = [];

/** Judges one sound's measurements; returns a list of complaints. */
function judge(name, m) {
  const bad = [];
  if (!m || m.error) return [`lab error: ${m?.error ?? 'no result'}`];
  if (m.silent || m.peak < 0.003) bad.push('silent');
  if (m.nan) bad.push(`${m.nan} NaN samples`);
  if (m.peak > PEAK_LIMIT || m.clipped) bad.push(`clips (peak ${m.peak})`);
  if (m.leak) bad.push(`leaked ${m.leak} nodes`);
  const [lo, hi] = m.expected ?? [0, Infinity];
  if (m.duration < lo * 0.6 - 0.01 || m.duration > hi * 1.35 + 0.05) bad.push(`duration ${m.duration}s outside ${lo} - ${hi}s`);
  return bad;
}

function record(name, m) {
  const bad = judge(name, m);
  rows.push({ name, m, bad });
  for (const b of bad) problems.push(`${name}: ${b}`);
}

function printTable() {
  const pad = (s, n) => String(s).padEnd(n);
  const padL = (s, n) => String(s).padStart(n);
  console.log(`${pad('sound', 18)}${pad('group', 9)}${padL('dur s', 7)}  ${pad('intended', 12)}${padL('peak', 7)}${padL('rms', 8)}${padL('centroid', 9)}${padL('80-400', 7)}  ${pad('f0 start > peak > end', 24)}status`);
  for (const { name, m, bad } of rows) {
    if (!m || m.error) {
      console.log(`${pad(name, 18)}ERROR ${m?.error ?? ''}`);
      continue;
    }
    const f0 = m.f0 ? `${m.f0.start} > ${m.f0.peak} > ${m.f0.end}` : '';
    console.log(
      `${pad(name, 18)}${pad(m.group ?? '', 9)}${padL(m.duration.toFixed(2), 7)}  ${pad(`${m.expected?.[0]} - ${m.expected?.[1]}`, 12)}${padL(m.peak.toFixed(3), 7)}${padL(m.rms.toFixed(4), 8)}${padL(m.centroid, 9)}${padL(m.band80to400.toFixed(2), 7)}  ${pad(f0, 24)}${bad.length ? 'FAIL ' + bad.join('; ') : 'ok'}`,
    );
  }
}

const server = await startServer({ root: projectRoot });
const browser = await launchBrowser(['--autoplay-policy=no-user-gesture-required']);
let failed = false;
try {
  const { page, logs } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  const open = async (query, timeout = 120000) => {
    await page.goto(`${server.url}/dev/audio-lab.html?${query}`, { waitUntil: 'load' });
    await waitReady(page, 'window.__ready === true', timeout);
    return page.evaluate('window.__lab');
  };
  const snap = async (file) => {
    await page.locator('#c').screenshot({ path: path.join(outDir, file) });
  };

  // the catalogue itself comes from the page, so the checker never falls out of step with the synth
  await page.goto(`${server.url}/dev/audio-lab.html?sound=uiClick`, { waitUntil: 'load' });
  await waitReady(page);
  const catalogue = await page.evaluate(`import('../src/audio/synth.js').then((m) => Object.fromEntries(Object.entries(m.SOUNDS).map(([k, v]) => [k, v.group])))`);
  const names = Object.keys(catalogue).filter((n) => !only.length || only.includes(n));
  const measured = new Set();

  if (opts.singles) {
    for (const name of names) {
      const lab = await open(`sound=${name}`);
      await snap(`${name}.png`);
      record(name, lab);
      measured.add(name);
    }
  }
  if (opts.sheet && !only.length) {
    for (const group of ['voice', 'fx', 'ui', 'ambience', 'music']) {
      const lab = await open(`sound=all&group=${group}&cols=${group === 'fx' ? 4 : 3}`, 240000);
      await snap(`sheet-${group}.png`);
      if (lab?.error) problems.push(`sheet ${group}: ${lab.error}`);
      for (const [name, m] of Object.entries(lab?.sounds ?? {})) {
        if (!measured.has(name)) {
          record(name, m);
          measured.add(name);
        } else {
          // a second, independent render: the random variation must not push a sound out of bounds either
          for (const b of judge(name, m)) problems.push(`${name} (second render): ${b}`);
        }
      }
    }
  }
  // the extremes of CatGenome.voice must stay in bounds too: the deepest croak and the squeakiest kitten
  if (!only.length) {
    for (const name of names.filter((n) => catalogue[n] === 'voice' && n !== 'purr')) {
      for (const [label, q] of [['deep+croaky', 'pitch=0.75&rasp=1&intensity=1'], ['squeaky+clear', 'pitch=1.35&rasp=0&intensity=1'], ['quiet', 'pitch=1&rasp=0.3&intensity=0']]) {
        const lab = await open(`sound=${name}&${q}`);
        if (label !== 'quiet') await snap(`${name}-${label}.png`);
        for (const b of judge(name, lab)) problems.push(`${name} (${label}): ${b}`);
        extremes.push(`${name} ${label}: peak ${lab?.peak} f0 ${lab?.f0 ? `${lab.f0.start} > ${lab.f0.peak} > ${lab.f0.end}` : '-'}`);
      }
    }
  }
  printTable();
  if (extremes.length) console.log('\nvoice extremes\n  ' + extremes.join('\n  '));

  if (opts.engine && !only.length) {
    const lab = await open('sound=engine', 240000);
    await snap('engine.png');
    await writeFile(path.join(outDir, 'engine.json'), JSON.stringify(lab, null, 1));
    if (!lab || lab.error) {
      problems.push(`engine: ${lab?.error ?? 'no result'}`);
    } else {
      const m = lab.minute;
      console.log('\nengine (one simulated minute on an OfflineAudioContext)');
      console.log(`  contexts created before unlock: ${lab.contextsBeforeUnlock}   listeners left after dispose: ${lab.listenersAfterDispose}`);
      console.log(`  events fired ${m.eventsFired}, patches created ${m.patchesCreated}, max voices ${m.maxVoices}, max live nodes ${m.maxNodes}`);
      console.log(`  idle     ${JSON.stringify(m.idle)}   (just after unlock: buses, ambience bed, music bed)`);
      console.log(`  at 1 s   ${JSON.stringify(m.baseline)}`);
      console.log(`  end      ${JSON.stringify(m.end)}`);
      console.log(`  master   peak ${m.mix.peak}  rms ${m.mix.rms}  NaN ${m.mix.nan}  clipped ${m.mix.clipped}`);
      console.log(`  after dispose ${JSON.stringify(lab.afterDispose)}`);
      if (lab.errors.length) problems.push(...lab.errors.map((e) => `engine error: ${e}`));
      if (lab.contextsBeforeUnlock) problems.push('engine: created an AudioContext before unlock()');
      if (lab.listenersAfterDispose) problems.push('engine: bus listeners left after dispose()');
      if (m.mix.nan) problems.push('engine: NaN in the master output');
      if (m.mix.peak > PEAK_LIMIT || m.mix.clipped) problems.push(`engine: master output clips (peak ${m.mix.peak})`);
      if (m.mix.silent) problems.push('engine: master output is silent');
      if (m.maxVoices < 16) problems.push(`engine: the pile-up never reached the polyphony cap (${m.maxVoices})`);
      if (m.maxVoices > 16) problems.push(`engine: polyphony cap exceeded (${m.maxVoices})`);
      if (m.end.voices !== 0 || m.end.purrs !== 0) problems.push(`engine: ${m.end.voices} voices and ${m.end.purrs} purrs still alive after the quiet tail`);
      // a distant bird or cricket may be mid-chirp at the final sample, hence the small allowance
      if (!m.idle || m.end.nodes > m.idle.nodes + 24) problems.push(`engine: node count did not return to baseline (${m.idle?.nodes} -> ${m.end.nodes})`);
      if (lab.afterDispose.nodes !== 0 || lab.afterDispose.patches !== 0) problems.push(`engine: ${lab.afterDispose.nodes} nodes / ${lab.afterDispose.patches} patches alive after dispose()`);
    }

    const live = await open('sound=engine-live&auto=1', 60000);
    await writeFile(path.join(outDir, 'engine-live.json'), JSON.stringify(live, null, 1));
    if (!live || live.error) problems.push(`engine-live: ${live?.error ?? 'no result'}`);
    else {
      console.log('\nengine (live AudioContext)');
      console.log(`  ${JSON.stringify({ ...live, errors: undefined })}`);
      if (live.errors.length) problems.push(...live.errors.map((e) => `engine-live error: ${e}`));
      if (live.contextBeforeUnlock !== 'none') problems.push('engine-live: context existed before unlock()');
      if (live.afterDispose.nodes !== 0) problems.push(`engine-live: ${live.afterDispose.nodes} nodes alive after dispose()`);
    }
  }

  if (logs.errors.length) problems.push(...logs.errors.map((e) => `page error: ${e}`));
} catch (err) {
  failed = true;
  console.log('[audio-check] tool error:', err?.stack ?? err);
} finally {
  await browser.close();
  await server.close();
}

if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const p of [...new Set(problems)]) console.log('  - ' + p);
} else if (!failed) {
  console.log(`\nall ${rows.length} sounds ok; PNGs in ${path.relative(process.cwd(), outDir) || outDir}`);
}
process.exit(failed || problems.length ? 1 : 0);
