#!/usr/bin/env node
// Headless screenshot + scripted playtest tool.
//
//   node tools/shot.mjs <url-path> [options]
//
//   <url-path>            path (plus optional query) under the server root, e.g. "/index.html?debug=1"
//   --out <file.png>      where to write the final screenshot      (default: shots/shot.png)
//   --size <WxH>          viewport size                            (default: 1280x800)
//   --mobile              phone-sized touch viewport (390x844)
//   --dpr <n>             device scale factor                      (default: 1)
//   --dark                emulate a dark colour scheme
//   --ready <expr>        expression that must become truthy       (default: window.__ready === true)
//   --timeout <ms>        how long to wait for --ready             (default: 45000)
//   --wait <ms>           extra real-time wait before the screenshot
//   --eval <js>           run JS in the page first (may return a promise); prints the JSON result
//   --script <file.mjs>   run a playtest script: export default async (ctx) => {...}
//                         ctx = { page, shot(name), sleep(ms), evaluate(fn|string, arg), baseUrl, logs, outDir }
//   --root <dir>          directory to serve                       (default: project root)
//   --no-shot             skip the final screenshot
//   --verbose             echo all page console output
//   --allow-errors        exit 0 even if the page logged errors
//
// Each run starts its own server on a random free port, so parallel runs never collide.
// Exit code is 1 when the page threw, logged console.error, or a request failed.
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { startServer, projectRoot } from './serve.mjs';
import { launchBrowser, newPage, waitReady, sleep } from './lib/browser.mjs';

const argv = process.argv.slice(2);
const flags = new Set(['--mobile', '--dark', '--no-shot', '--verbose', '--allow-errors']);
const opts = {};
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (flags.has(a)) opts[a.slice(2)] = true;
  else if (a.startsWith('--')) opts[a.slice(2)] = argv[++i];
  else positional.push(a);
}

if (!positional.length) {
  console.error('usage: node tools/shot.mjs <url-path> [--out file.png] [--size WxH] [--mobile] [--eval js] [--script file.mjs] ...');
  process.exit(2);
}

const urlPath = positional[0].startsWith('/') ? positional[0] : '/' + positional[0];
const out = path.resolve(opts.out ?? 'shots/shot.png');
const outDir = path.dirname(out);
const [w, h] = (opts.size ?? '').split('x').map(Number);
const viewport = w && h ? { width: w, height: h } : undefined;

const server = await startServer({ root: opts.root ?? projectRoot });
const browser = await launchBrowser();
let failed = false;
try {
  const { page, logs } = await newPage(browser, {
    viewport,
    mobile: !!opts.mobile,
    dpr: opts.dpr ? Number(opts.dpr) : 1,
    verbose: !!opts.verbose,
    colorScheme: opts.dark ? 'dark' : 'light',
  });
  await mkdir(outDir, { recursive: true });
  await page.goto(server.url + urlPath, { waitUntil: 'load' });
  try {
    await waitReady(page, opts.ready ?? 'window.__ready === true', Number(opts.timeout ?? 45000));
  } catch (err) {
    failed = true;
    console.log(`[shot] page never became ready: ${String(err).split('\n')[0]}`);
  }

  if (opts.eval) {
    const result = await page.evaluate(`(async () => { return (${opts.eval}); })()`);
    console.log('[eval]', JSON.stringify(result, null, 1));
  }

  if (opts.script) {
    const mod = await import(pathToFileURL(path.resolve(opts.script)).href);
    const ctx = {
      page,
      logs,
      outDir,
      baseUrl: server.url,
      sleep,
      evaluate: (fn, arg) => page.evaluate(fn, arg),
      shot: async (name) => {
        const file = path.join(outDir, name.endsWith('.png') ? name : name + '.png');
        await page.screenshot({ path: file });
        console.log('[shot] wrote', file);
        return file;
      },
    };
    await mod.default(ctx);
  }

  if (opts.wait) await sleep(Number(opts.wait));

  if (!opts['no-shot']) {
    await page.screenshot({ path: out });
    console.log('[shot] wrote', out);
  }
  if (logs.errors.length) {
    failed = true;
    console.log(`[shot] ${logs.errors.length} page error(s)`);
  }
} catch (err) {
  failed = true;
  console.log('[shot] tool error:', err?.stack ?? err);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed && !opts['allow-errors'] ? 1 : 0);
