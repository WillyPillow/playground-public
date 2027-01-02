#!/usr/bin/env node
// Renders every FX Lab scene to a PNG and prints the draw-call and particle numbers.
//   node tools/fxlab-shots.mjs [--out shots/fx] [--only toys,fx-sheetA] [--size 1200x800] [--mode day|evening|both] [--cam close|play]
// Without --only it renders: toys (close and play, day and evening), throw, busy, every fx-<name> scene and the
// three contact sheets (fx-sheetA/B/C) that show the same effects six to a page.
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { startServer, projectRoot } from './serve.mjs';
import { launchBrowser, newPage, waitReady } from './lib/browser.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const outDir = path.resolve(arg('--out', 'shots/fx'));
const only = arg('--only', '');
const [w, h] = arg('--size', '1200x800').split('x').map(Number);
const modeArg = arg('--mode', '');
const camArg = arg('--cam', '');

const FX = ['shadows', 'hearts', 'friendship', 'swat', 'emote', 'sleep', 'land', 'bounce', 'pounce', 'catch', 'miss', 'bite', 'lap', 'scratch', 'catnip', 'treat', 'propland', 'call', 'chirp'].map((n) => `fx-${n}`);
const job = (scene, mode = 'day', cam = 'close') => ({ scene, mode, cam });
let jobs;
if (only) {
  const modes = modeArg === 'both' ? ['day', 'evening'] : [modeArg || 'day'];
  jobs = only.split(',').map((s) => s.trim()).filter(Boolean).flatMap((s) => modes.map((m) => job(s, m, camArg || 'close')));
} else {
  jobs = [
    job('toys'), job('toys', 'evening'), job('toys', 'day', 'play'), job('toys', 'evening', 'play'),
    job('throw'), job('throw', 'evening'), job('busy'), job('busy', 'evening'), job('busy', 'day', 'play'),
    ...FX.map((s) => job(s)), job('fx-shadows', 'evening'), job('fx-shadows', 'day', 'play'),
    job('fx-sheetA'), job('fx-sheetB'), job('fx-sheetC'), job('fx-sheetA', 'evening'), job('fx-sheetC', 'evening'),
  ];
}

await mkdir(outDir, { recursive: true });
const server = await startServer({ root: projectRoot });
const browser = await launchBrowser();
const summary = [];
let failed = false;
try {
  for (const j of jobs) {
    const { page, context, logs } = await newPage(browser, { viewport: { width: w, height: h } });
    const started = Date.now();
    const tag = `${j.scene}${j.mode === 'day' ? '' : '-' + j.mode}${j.cam === 'close' ? '' : '-' + j.cam}`;
    try {
      await page.goto(`${server.url}/dev/fx-lab.html?scene=${j.scene}&mode=${j.mode}&cam=${j.cam}`, { waitUntil: 'load' });
      await waitReady(page, 'window.__ready === true', 120000);
      const file = path.join(outDir, `${tag}.png`);
      await page.screenshot({ path: file });
      const lab = await page.evaluate(() => window.__lab ?? null);
      if (!lab) failed = true;
      summary.push({ ...j, file, ms: Date.now() - started, errors: logs.errors, lab });
      console.log(`[fxlab] ${tag.padEnd(26)} ${String(Date.now() - started).padStart(6)} ms  errors=${logs.errors.length}  fxDrawCalls=${lab?.drawCalls ?? '?'}  particles=${lab?.particles ?? '?'}  shadows=${lab?.shadows ?? '?'}  sceneCalls=${lab?.sceneDrawCalls ?? '?'}  pick=${lab?.pick ?? '?'}`);
      if (logs.errors.length) failed = true;
    } catch (err) {
      failed = true;
      summary.push({ ...j, error: String(err), errors: logs.errors });
      console.log(`[fxlab] ${tag} FAILED: ${String(err).split('\n')[0]}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
await writeFile(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 1));
const labs = summary.map((s) => s.lab).filter(Boolean);
if (labs.length) console.log(`[fxlab] max fx draw calls ${Math.max(...labs.map((l) => l.drawCalls))}, max live particles ${Math.max(...labs.map((l) => l.particles))}, max shadows ${Math.max(...labs.map((l) => l.shadows))}`);
process.exit(failed ? 1 : 0);
