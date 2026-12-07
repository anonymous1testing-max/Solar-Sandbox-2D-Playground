// Solar Sandbox 2D — build script.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
//   node scripts/build.mjs          -> dist/index.html (single self-contained file)
//   node scripts/build.mjs --serve  -> rebuild on change + serve on http://localhost:8080

import * as esbuild from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const serve = process.argv.includes('--serve');

// The MIT License requires planck.js's notice in every copy, so the full text
// goes into the bundle's banner.
const planckLicense = (await readFile(path.join(root, 'node_modules/planck/LICENSE.txt'), 'utf8'))
  .trim().replace(/\*\//g, '* /').split(/\r?\n/).map((l) => (' *  ' + l).trimEnd()).join('\n');
const BANNER = '/*! Solar Sandbox 2D — created by WPCons-fan. Copyright (c) 2026 WPCons-fan. All rights reserved.\n'
  + ' *\n *  This build includes planck.js (https://github.com/piqnt/planck.js), used under the MIT License:\n *\n'
  + planckLicense + '\n */';

const options = {
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: !serve,
  sourcemap: false,
  write: false,
  outdir: dist,
  legalComments: 'none',
  banner: { js: BANNER, css: '/* Solar Sandbox 2D — (c) 2026 WPCons-fan */' },
  logLevel: 'warning',
};

async function assemble(result) {
  const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text;
  const css = result.outputFiles.find((f) => f.path.endsWith('.css'))?.text || '';
  const template = await readFile(path.join(root, 'src/index.html'), 'utf8');
  const safeJs = js.replace(/<\/script/gi, '<\\/script');
  const html = template
    .replace('<!--STYLE-->', () => `<style>\n${css}</style>`)
    .replace('<!--SCRIPT-->', () => `<script>\n${safeJs}</script>`);
  await mkdir(dist, { recursive: true });
  await writeFile(path.join(dist, 'index.html'), html);
  return html.length;
}

if (!serve) {
  const result = await esbuild.build(options);
  const size = await assemble(result);
  console.log(`dist/index.html written (${(size / 1024).toFixed(1)} KiB)`);
} else {
  const ctx = await esbuild.context({
    ...options,
    plugins: [{
      name: 'assemble',
      setup(build) {
        build.onEnd(async (result) => {
          if (result.errors.length) return;
          const size = await assemble(result);
          console.log(`[${new Date().toLocaleTimeString()}] rebuilt (${(size / 1024).toFixed(1)} KiB)`);
        });
      },
    }],
  });
  await ctx.watch();
  const port = Number(process.env.PORT || 8080);
  createServer(async (req, res) => {
    try {
      const html = await readFile(path.join(dist, 'index.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(html);
    } catch {
      res.writeHead(500);
      res.end('build not ready');
    }
  }).listen(port, () => console.log(`Serving on http://localhost:${port}`));
}
