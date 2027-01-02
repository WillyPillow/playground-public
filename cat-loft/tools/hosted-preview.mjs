// Serves dist/hosted/ the way a locked-down host would: the page fragment is wrapped in a document
// skeleton, sent with a strict Content-Security-Policy, and can also be shown inside a sandboxed iframe.
// This is an approximation used to catch problems before publishing, not a copy of any real host.
//
//   node tools/hosted-preview.mjs [--port 5174]
//
//   /            the wrapped page with the CSP applied
//   /embed       the same page inside a sandboxed iframe
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hostedDir = path.join(root, 'dist/hosted');

export const CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' blob: https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com https://cdn.tailwindcss.com https://code.jquery.com",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com data:',
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
].join('; ');

const SKELETON_HEAD = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>
:root { color-scheme: light; padding-top: env(safe-area-inset-top, 0px); padding-bottom: env(safe-area-inset-bottom, 0px); }
body { margin: 0; font: 14px system-ui, sans-serif; }
img { max-width: 100%; }
[hidden] { display: none !important; }
</style>
</head>
<body>
`;

const MIME = { '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png' };

/** @returns {Promise<{url: string, close: () => Promise<void>}>} */
export function startHostedPreview({ port = 0 } = {}) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname === '/' || url.pathname === '/index.html') {
        const fragment = await readFile(path.join(hostedDir, 'index.html'), 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': CSP,
          'Cache-Control': 'no-store',
        });
        res.end(SKELETON_HEAD + fragment + '\n</body>\n</html>\n');
        return;
      }
      if (url.pathname === '/embed') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{height:100%;margin:0;background:#888}iframe{display:block;width:100%;height:100%;border:0}</style></head>
<body><iframe id="frame" src="/" sandbox="allow-scripts allow-same-origin allow-pointer-lock" allow="fullscreen"></iframe></body></html>`);
        return;
      }
      const file = path.join(hostedDir, decodeURIComponent(url.pathname));
      const info = file.startsWith(hostedDir + path.sep) ? await stat(file).catch(() => null) : null;
      if (!info?.isFile()) {
        res.writeHead(404).end('Not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
        'Content-Security-Policy': CSP,
        'Cache-Control': 'no-store',
      });
      createReadStream(file).pipe(res);
    } catch (err) {
      res.writeHead(500).end(String(err));
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const actual = typeof address === 'object' && address ? address.port : port;
      resolve({
        url: `http://127.0.0.1:${actual}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--port');
  const server = await startHostedPreview({ port: i >= 0 ? Number(process.argv[i + 1]) : 5174 });
  console.log(`Hosted preview: ${server.url}/   (inside an iframe: ${server.url}/embed)`);
}
