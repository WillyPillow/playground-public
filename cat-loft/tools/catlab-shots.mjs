#!/usr/bin/env node
// Renders every Cat Lab sheet to a PNG so the cat body can be reviewed from images.
//   node tools/catlab-shots.mjs [--out shots/catlab] [--only postures,face] [--size 1500x1000]
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { startServer, projectRoot } from './serve.mjs';
import { launchBrowser, newPage, waitReady } from './lib/browser.mjs';

const ALL = ['postures', 'profile', 'walk', 'trot', 'run', 'stalk', 'face', 'ears', 'tails', 'look', 'coats', 'builds', 'actions1', 'actions2', 'jump', 'moods', 'petting', 'turntable', 'hero'];
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const outDir = path.resolve(arg('--out', 'shots/catlab'));
const only = arg('--only', '');
const sheets = only ? only.split(',').map((s) => s.trim()).filter(Boolean) : ALL;
const [w, h] = arg('--size', '1500x1000').split('x').map(Number);

await mkdir(outDir, { recursive: true });
const server = await startServer({ root: projectRoot });
const browser = await launchBrowser();
const summary = [];
let failed = false;
try {
  for (const sheet of sheets) {
    const { page, context, logs } = await newPage(browser, { viewport: { width: w, height: h } });
    const started = Date.now();
    try {
      await page.goto(`${server.url}/dev/cat-lab.html?sheet=${sheet}`, { waitUntil: 'load' });
      await waitReady(page, 'window.__ready === true', 120000);
      const file = path.join(outDir, `${sheet}.png`);
      await page.screenshot({ path: file });
      const stats = await page.evaluate(() => window.__lab?.stats ?? null);
      summary.push({ sheet, file, ms: Date.now() - started, errors: logs.errors, stats });
      console.log(`[catlab] ${sheet.padEnd(10)} ${String(Date.now() - started).padStart(6)} ms  errors=${logs.errors.length}  ${file}`);
      if (logs.errors.length) failed = true;
    } catch (err) {
      failed = true;
      summary.push({ sheet, error: String(err), errors: logs.errors });
      console.log(`[catlab] ${sheet} FAILED: ${String(err).split('\n')[0]}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
await writeFile(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 1));
process.exit(failed ? 1 : 0);
