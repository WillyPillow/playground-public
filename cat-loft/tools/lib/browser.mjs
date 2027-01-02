// Shared headless-browser helpers for the screenshot tool and the end-to-end tests.
import { createRequire } from 'node:module';
import path from 'node:path';

/** Loads Playwright from the project, NODE_PATH, or the well-known global tool directory. */
export async function loadPlaywright() {
  try {
    return (await import('playwright')).default ?? (await import('playwright'));
  } catch {
    const candidates = [
      ...(process.env.NODE_PATH ? process.env.NODE_PATH.split(path.delimiter) : []),
      '/opt/node-tools/node_modules',
    ];
    for (const dir of candidates) {
      try {
        return createRequire(path.join(dir, 'noop.js'))('playwright');
      } catch {
        /* try the next location */
      }
    }
    throw new Error('Playwright is not installed. Run "npm i -D playwright" to use the screenshot tool and e2e tests.');
  }
}

/** Launches headless Chromium with software WebGL allowed. */
export async function launchBrowser(extraArgs = []) {
  const { chromium } = await loadPlaywright();
  // Behind an HTTPS proxy the browser needs to be told about it, or CDN and web-font requests just hang.
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  return chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', ...extraArgs],
    ...(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {}),
  });
}

// Web fonts are a progressive enhancement: the game must look right without them, so a blocked or
// unreachable font host is reported as a warning rather than an error.
const OPTIONAL_HOSTS = /fonts\.googleapis\.com|fonts\.gstatic\.com/;

/**
 * Opens a page and collects everything that went wrong while it ran.
 * @param {import('playwright').Browser} browser
 * @param {object} [opts]
 * @param {{width:number,height:number}} [opts.viewport]
 * @param {number} [opts.dpr]
 * @param {boolean} [opts.mobile]  phone-sized touch viewport
 * @param {boolean} [opts.verbose] echo page console output to stdout
 */
export async function newPage(browser, opts = {}) {
  const mobile = !!opts.mobile;
  const context = await browser.newContext({
    viewport: opts.viewport ?? (mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }),
    deviceScaleFactor: opts.dpr ?? 1,
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: opts.reducedMotion ? 'reduce' : 'no-preference',
    colorScheme: opts.colorScheme ?? 'light',
  });
  const page = await context.newPage();
  const logs = { errors: [], warnings: [], console: [] };
  page.on('console', (msg) => {
    const type = msg.type();
    const text = msg.text();
    // Software WebGL prints driver chatter that says nothing about the game.
    if (text.includes('GL Driver Message')) return;
    const optional = OPTIONAL_HOSTS.test(msg.location()?.url ?? '') || OPTIONAL_HOSTS.test(text);
    if (type === 'error' && !optional) logs.errors.push(text);
    else if (type === 'warning' || type === 'error') logs.warnings.push(text);
    else logs.console.push(text);
    if (opts.verbose || (type === 'error' && !optional)) console.log(`[page ${type}] ${text}`);
  });
  page.on('pageerror', (err) => {
    logs.errors.push(String(err?.stack ?? err));
    console.log(`[page exception] ${err?.stack ?? err}`);
  });
  page.on('requestfailed', (req) => {
    const failure = req.failure()?.errorText ?? 'failed';
    if (failure.includes('ERR_ABORTED')) return;
    const line = `request failed: ${req.url()} (${failure})`;
    (OPTIONAL_HOSTS.test(req.url()) ? logs.warnings : logs.errors).push(line);
    console.log(`[${line}]`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      const line = `HTTP ${res.status()}: ${res.url()}`;
      (OPTIONAL_HOSTS.test(res.url()) ? logs.warnings : logs.errors).push(line);
      console.log(`[${line}]`);
    }
  });
  return { page, context, logs };
}

/**
 * Waits until an expression in the page (or frame) becomes truthy.
 * Polls through the debugger protocol rather than page.waitForFunction, which evaluates inside the
 * page and is therefore blocked by a strict Content-Security-Policy.
 */
export async function waitReady(pageOrFrame, expr = 'window.__ready === true', timeout = 45000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    let ok = false;
    try {
      ok = !!(await pageOrFrame.evaluate(expr));
    } catch {
      /* navigating or not ready to evaluate yet */
    }
    if (ok) return;
    if (Date.now() > deadline) throw new Error(`Timed out after ${timeout} ms waiting for: ${expr}`);
    await sleep(100);
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
