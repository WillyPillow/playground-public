#!/usr/bin/env node
// Renders the standard Room Lab set to PNGs so the room can be reviewed from images, and prints the
// room's draw calls and triangles (measured without the placeholder cats).
//   node tools/roomlab-shots.mjs [--out shots/room] [--only play-day,close-sofa] [--size 1280x800] [--close-size 720x540]
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { startServer, projectRoot } from './serve.mjs';
import { launchBrowser, newPage, waitReady } from './lib/browser.mjs';
import { FURNITURE } from '../src/sim/world/layout.js';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const size = (s) => {
  const [width, height] = s.split('x').map(Number);
  return { width, height };
};
const outDir = path.resolve(arg('--out', 'shots/room'));
const big = size(arg('--size', '1280x800'));
const small = size(arg('--close-size', '720x540'));
const only = arg('--only', '');

const SHOTS = [
  { name: 'play-day', query: 'cam=play&mode=day', viewport: big },
  { name: 'play-evening', query: 'cam=play&mode=evening', viewport: big },
  { name: 'room-day', query: 'cam=room&mode=day', viewport: big },
  { name: 'room-evening', query: 'cam=room&mode=evening', viewport: big },
  { name: 'top-debug', query: 'cam=top&debug=1&cats=0', viewport: big },
  { name: 'front-debug', query: 'cam=front&debug=1&cats=0&fade=front', viewport: big },
  { name: 'play-fade', query: 'cam=play&mode=day&fade=front:0.45,right:0.45', viewport: small },
  { name: 'room-low', query: 'cam=room&mode=day&quality=low', viewport: small },
  { name: 'back-day', query: 'cam=back&mode=day', viewport: small },
  ...FURNITURE.map((f) => ({ name: `close-${f.id}`, query: `cam=${f.id}&mode=day`, viewport: small })),
];
const wanted = only ? only.split(',').map((s) => s.trim()).filter(Boolean) : null;
const shots = wanted ? SHOTS.filter((s) => wanted.includes(s.name)) : SHOTS;

await mkdir(outDir, { recursive: true });
const server = await startServer({ root: projectRoot });
const browser = await launchBrowser();
const summary = [];
let failed = false;
try {
  for (const shot of shots) {
    const { page, context, logs } = await newPage(browser, { viewport: shot.viewport });
    try {
      await page.goto(`${server.url}/dev/room-lab.html?${shot.query}`, { waitUntil: 'load' });
      await waitReady(page, 'window.__ready === true', 120000);
      const file = path.join(outDir, `${shot.name}.png`);
      await page.screenshot({ path: file });
      const stats = await page.evaluate(() => ({ drawCalls: window.__lab.drawCalls, triangles: window.__lab.triangles }));
      summary.push({ ...shot, file, ...stats, errors: logs.errors });
      console.log(`[roomlab] ${shot.name.padEnd(18)} ${String(stats.drawCalls).padStart(4)} calls ${String(stats.triangles).padStart(7)} tris  errors=${logs.errors.length}  ${file}`);
      if (logs.errors.length) failed = true;
    } catch (err) {
      failed = true;
      summary.push({ ...shot, error: String(err), errors: logs.errors });
      console.log(`[roomlab] ${shot.name} FAILED: ${String(err).split('\n')[0]}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
const ok = summary.filter((s) => s.drawCalls);
if (ok.length) {
  console.log(`[roomlab] max ${Math.max(...ok.map((s) => s.drawCalls))} draw calls, ${Math.max(...ok.map((s) => s.triangles))} triangles (budget 110 / 70000)`);
}
await writeFile(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 1));
process.exit(failed ? 1 : 0);
