// Builds the two shippable forms of the game from the ES module source:
//
//   dist/cat-loft.html       one self-contained file (three.js included) that runs by double-clicking it
//   dist/hosted/index.html   page fragment for sandboxed hosts that wrap the page in their own document
//   dist/hosted/game.js      the game bundle; takes three.js from the loader in index.html
//   dist/hosted/three.module.min.js   local copy of three.js used when the CDN copy cannot be loaded
//
//   node tools/build.mjs [--no-minify]
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const minify = !process.argv.includes('--no-minify');

const threeVersion = JSON.parse(await readFile(path.join(root, 'node_modules/three/package.json'), 'utf8')).version;
const THREE_CDN = `https://cdnjs.cloudflare.com/ajax/libs/three.js/${threeVersion}/three.module.min.js`;

const devHtml = await readFile(path.join(root, 'index.html'), 'utf8');
const css = await readFile(path.join(root, 'src/ui/styles.css'), 'utf8');
const title = devHtml.match(/<title>([^<]*)<\/title>/)?.[1] ?? 'Cat Loft';
// Web-font links are declared once, in index.html, and copied into both builds.
const fontLinks = [...devHtml.matchAll(/<link\b[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>/g)].map((m) => m[0]).join('\n');

const common = {
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  minify,
  target: 'es2020',
  legalComments: 'none',
  logLevel: 'warning',
  write: false,
};

// ---------------------------------------------------------------- standalone single file
const standalone = await build({ ...common, format: 'iife', globalName: 'CatLoft' });
const standaloneJs = standalone.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const standaloneHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
${fontLinks}
<style>
${css}
</style>
</head>
<body>
<div id="app"></div>
<script>
${standaloneJs}
CatLoft.boot({ mount: document.getElementById('app') });
</script>
</body>
</html>
`;

// ---------------------------------------------------------------- hosted page (three.js supplied by the loader)
const threeExports = Object.keys(await import('three')).filter((k) => k !== 'default');
const threeFromGlobal = {
  name: 'three-from-global',
  setup(b) {
    b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 'three-global' }));
    b.onLoad({ filter: /.*/, namespace: 'three-global' }, () => ({
      contents:
        'const T = globalThis.__THREE__;\n' +
        'if (!T) throw new Error("three.js was not loaded before the game bundle");\n' +
        threeExports.map((k) => `export const ${k} = T.${k};`).join('\n'),
      loader: 'js',
    }));
  },
};
const hosted = await build({ ...common, format: 'esm', plugins: [threeFromGlobal] });
const hostedJs = hosted.outputFiles[0].text;

// The host wraps this fragment in its own <!doctype html><head>...</head><body>, so it has none of its own.
const hostedHtml = `<title>${title}</title>
${fontLinks}
<style>
${css}
</style>
<div id="app"></div>
<script type="module">
const THREE_CDN = '${THREE_CDN}';
const mount = document.getElementById('app');
function fatal(message) {
  const box = document.createElement('div');
  box.className = 'loft-fatal';
  box.textContent = message;
  mount.appendChild(box);
}
async function loadThree() {
  // A blocked CDN fails fast, but a stalled one would leave the page blank, so give it a deadline.
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), 8000);
  });
  try {
    return await Promise.race([import(THREE_CDN), deadline]);
  } catch (err) {
    console.warn('three.js could not be loaded from the CDN; using the copy published with this page.', err);
    return await import('./three.module.min.js');
  } finally {
    clearTimeout(timer);
  }
}
async function start(restored) {
  try {
    globalThis.__THREE__ = await loadThree();
    const game = await import('./game.js');
    game.boot({ mount, restored });
  } catch (err) {
    console.error(err);
    fatal('Cat Loft could not start: ' + (err && err.message ? err.message : err));
  }
}
const hot = globalThis.claude && globalThis.claude.hot;
if (hot && hot.ready) hot.ready(start);
else start((hot && hot.data) || {});
</script>
`;

await rm(dist, { recursive: true, force: true });
await mkdir(path.join(dist, 'hosted'), { recursive: true });
await writeFile(path.join(dist, 'cat-loft.html'), standaloneHtml);
await writeFile(path.join(dist, 'hosted/index.html'), hostedHtml);
await writeFile(path.join(dist, 'hosted/game.js'), hostedJs);
await copyFile(path.join(root, 'vendor/three.module.min.js'), path.join(dist, 'hosted/three.module.min.js'));

const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(0).padStart(5) + ' KB';
console.log(`dist/cat-loft.html      ${kb(standaloneHtml)}  (standalone, three@${threeVersion} included)`);
console.log(`dist/hosted/index.html  ${kb(hostedHtml)}`);
console.log(`dist/hosted/game.js     ${kb(hostedJs)}`);
