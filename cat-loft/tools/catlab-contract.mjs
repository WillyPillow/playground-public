#!/usr/bin/env node
// Runs the Cat Lab contract check for the cat body in a headless browser and prints the report.
//   node tools/catlab-contract.mjs        (exit code 1 when there are problems)
import { startServer, projectRoot } from './serve.mjs';
import { launchBrowser, newPage, waitReady } from './lib/browser.mjs';

const server = await startServer({ root: projectRoot });
const browser = await launchBrowser();
let code = 1;
try {
  const { page, logs } = await newPage(browser, { viewport: { width: 900, height: 600 } });
  await page.goto(`${server.url}/dev/cat-lab.html?sheet=contract`, { waitUntil: 'load' });
  await waitReady(page, 'window.__ready === true', 180000);
  const report = await page.evaluate(() => window.__lab?.contract ?? null);
  console.log(JSON.stringify(report, null, 1));
  if (logs.errors.length) console.log(`page errors: ${logs.errors.length}`);
  code = report?.ok && !logs.errors.length ? 0 : 1;
} catch (err) {
  console.log('contract check failed to run:', err?.stack ?? err);
} finally {
  await browser.close();
  await server.close();
}
process.exit(code);
