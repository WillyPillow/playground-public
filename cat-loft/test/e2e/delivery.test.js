// Every way the game is delivered must boot without errors:
//   the plain ES-module source, the standalone single file, and the page fragment for sandboxed hosts
//   (under a strict CSP, with and without the CDN copy of three.js, and inside a sandboxed iframe).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer, projectRoot } from '../../tools/serve.mjs';
import { startHostedPreview } from '../../tools/hosted-preview.mjs';
import { launchBrowser, newPage, waitReady } from '../../tools/lib/browser.mjs';

let browser;
let dev;
let hosted;

before(async () => {
  execFileSync(process.execPath, [path.join(projectRoot, 'tools/build.mjs')], { cwd: projectRoot, stdio: 'pipe' });
  browser = await launchBrowser();
  dev = await startServer({ root: projectRoot });
  hosted = await startHostedPreview();
});

after(async () => {
  await browser?.close();
  await dev?.close();
  await hosted?.close();
});

async function boots(url, { blockCdn = false, inFrame = false, expectErrors = 0 } = {}) {
  const { page, context, logs } = await newPage(browser, { viewport: { width: 900, height: 600 } });
  try {
    if (blockCdn) await context.route(/cdnjs\.cloudflare\.com/, (route) => route.abort());
    await page.goto(url, { waitUntil: 'load' });
    const target = inFrame ? page.frames().find((f) => f !== page.mainFrame()) : page;
    assert.ok(target, 'page or frame exists');
    await waitReady(target, 'window.__ready === true', 60000);
    const canvas = await target.evaluate(() => {
      const c = document.querySelector('#app canvas');
      return c ? { w: c.width, h: c.height } : null;
    });
    assert.ok(canvas && canvas.w > 0 && canvas.h > 0, 'a sized canvas is in the page');
    const unexpected = logs.errors.filter((e) => !(blockCdn && /cdnjs|ERR_FAILED/.test(e)));
    assert.equal(unexpected.length, expectErrors, `unexpected page errors:\n${unexpected.join('\n')}`);
  } finally {
    await context.close();
  }
}

test('source modules boot from a static server', () => boots(`${dev.url}/index.html`));
test('standalone build boots from file://', () => boots(pathToFileURL(path.join(projectRoot, 'dist/cat-loft.html')).href));
test('hosted build boots under a strict CSP', () => boots(`${hosted.url}/`));
test('hosted build falls back to its own three.js when the CDN is blocked', () => boots(`${hosted.url}/`, { blockCdn: true }));
test('hosted build boots inside a sandboxed iframe', () => boots(`${hosted.url}/embed`, { inFrame: true }));
