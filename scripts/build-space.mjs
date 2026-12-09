// Solar Sandbox: Space — build script.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
//   node scripts/build-space.mjs   -> dist/space.html (single self-contained file, no dependencies)

import * as esbuild from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const BANNER = '/*! Solar Sandbox: Space — created by WPCons-fan. Copyright (c) 2026 WPCons-fan. All rights reserved. */';

const result = await esbuild.build({
  entryPoints: [path.join(root, 'space/src/main.js')],
  bundle: true, format: 'iife', target: 'es2020', minify: !process.argv.includes('--dev'),
  write: false, outdir: dist, legalComments: 'none',
  banner: { js: BANNER, css: '/* Solar Sandbox: Space — (c) 2026 WPCons-fan */' }, logLevel: 'warning',
});
const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script');
const css = result.outputFiles.find((f) => f.path.endsWith('.css'))?.text || '';
const html = (await readFile(path.join(root, 'space/src/index.html'), 'utf8'))
  .replace('<!--STYLE-->', () => `<style>\n${css}</style>`)
  .replace('<!--SCRIPT-->', () => `<script>\n${js}</script>`);
await mkdir(dist, { recursive: true });
await writeFile(path.join(dist, 'space.html'), html);
console.log(`dist/space.html written (${(html.length / 1024).toFixed(1)} KiB)`);
