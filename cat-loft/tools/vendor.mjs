// Bundles three.js from node_modules into one minified ES module under vendor/,
// so the game runs from plain static files without a build step.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await readFile(path.join(root, 'node_modules/three/package.json'), 'utf8'));
const out = path.join(root, 'vendor/three.module.min.js');

await mkdir(path.dirname(out), { recursive: true });
await build({
  entryPoints: [path.join(root, 'node_modules/three/build/three.module.js')],
  outfile: out,
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2020',
  legalComments: 'none',
  banner: { js: `/* three.js ${pkg.version} | MIT License | Copyright 2010-2026 Three.js Authors | https://threejs.org */` },
  logLevel: 'warning',
});
await writeFile(path.join(root, 'vendor/three.version.json'), JSON.stringify({ version: pkg.version }) + '\n');
const size = (await readFile(out)).length;
console.log(`vendor/three.module.min.js  three@${pkg.version}  ${(size / 1024).toFixed(0)} KB`);
