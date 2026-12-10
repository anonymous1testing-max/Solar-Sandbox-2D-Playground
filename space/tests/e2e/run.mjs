// Solar Sandbox: Space — end-to-end tests on a Galaxy S23+ sized screen.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
//   node scripts/build-space.mjs && node space/tests/e2e/run.mjs
// Screenshots go to test-results/space/.

import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { execSync } from 'node:child_process';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch {
  playwright = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const url = pathToFileURL(path.join(root, 'dist/space.html')).href + '#fresh';
const shots = path.join(root, 'test-results/space');
await mkdir(shots, { recursive: true });

const browser = await playwright.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let failed = 0, passed = 0;
async function test(name, fn, viewport = { width: 384, height: 832 }, dsf = 1) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dsf, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.__space);
    await fn(page);
    if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
    passed++; console.log(`ok - ${name}`);
  } catch (e) {
    failed++; console.log(`not ok - ${name}\n  ${e.message}`);
    await page.screenshot({ path: path.join(shots, `FAIL-${name.replace(/\W+/g, '_')}.png`) }).catch(() => {});
  }
  await ctx.close();
}
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const assert = (c, msg) => { if (!c) throw new Error(msg); };
const wait = (page, ms) => page.waitForTimeout(ms);

/** Rectangles of the visible controls must not overlap and must be on screen. */
async function assertLayout(page, sel) {
  const rects = await page.$$eval(sel, (els) => els.filter((e) => e.offsetParent).map((e) => {
    const r = e.getBoundingClientRect(); return { id: e.id || e.textContent.trim(), x: r.x, y: r.y, w: r.width, h: r.height };
  }));
  const vw = page.viewportSize();
  for (const r of rects) {
    assert(r.x >= 0 && r.y >= 0 && r.x + r.w <= vw.width + 0.5 && r.y + r.h <= vw.height + 0.5, `${r.id} off screen`);
    assert(r.h >= 40 && r.w >= 40, `${r.id} too small for a thumb (${r.w}×${r.h})`);
  }
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) throw new Error(`${a.id} overlaps ${b.id}`);
  }
}

await test('starts on the real Solar System with WebGL globes', async (page) => {
  await wait(page, 3000);
  const s = await ev(page, () => { const g = window.__space.game; return { n: g.sys.bodies.length, gl: !!g.scene.gl, sel: g.scene.selected?.id, fps: g.fps }; });
  assert(s.n === 20, `bodies ${s.n}`);
  assert(s.gl, 'WebGL2 renderer');
  assert(s.sel === 'earth', 'Earth selected');
  await page.screenshot({ path: path.join(shots, '01-earth.png') });
  await assertLayout(page, '#top .btn, #nav .btn, #card .btn');
});

await test('time warp runs the planets on real orbits', async (page) => {
  await page.click('#btn-faster'); await page.click('#btn-faster'); await page.click('#btn-faster');
  await page.click('#btn-faster'); await page.click('#btn-faster'); await page.click('#btn-faster');
  const t0 = await ev(page, () => window.__space.game.sys.t);
  await wait(page, 1500);
  const s = await ev(page, () => { const g = window.__space.game; return { t: g.sys.t, warp: g.warp, label: document.querySelector('.warp').textContent }; });
  assert(s.warp === 1e6, `warp ${s.warp}`);
  assert(s.t - t0 > 1e5, `time advanced ${s.t - t0}`);
  assert(/days \/ s/.test(s.label), s.label);
  await page.click('#btn-play');
  const p = await ev(page, () => window.__space.game.paused);
  assert(p, 'paused');
});

await test('worlds list flies to Saturn and shows real gravity', async (page) => {
  await page.click('#nav-worlds');
  await page.screenshot({ path: path.join(shots, '02-worlds.png') });
  await page.click('[data-body="saturn"]');
  await wait(page, 4000);
  const s = await ev(page, () => { const g = window.__space.game; return { f: g.follow?.body?.id, txt: document.querySelector('#card').textContent }; });
  assert(s.f === 'saturn', 'following Saturn');
  assert(/10\.4\d m\/s²/.test(s.txt), s.txt);
  await page.screenshot({ path: path.join(shots, '03-saturn.png') });
  await page.click('#card-details');
  const t = await page.textContent('#sheet');
  assert(/Escape speed/.test(t) && /35\.\d km\/s/.test(t), 'escape speed in details');
  await page.screenshot({ path: path.join(shots, '04-details.png') });
});

await test('astronaut walks and jumps on the Moon', async (page) => {
  await page.click('#nav-astro');
  await page.click('#btn-astro-more');
  await page.click('[data-land="moon"]');
  await wait(page, 3500);
  await assertLayout(page, '#top .btn, #nav .btn, #controls .btn');
  const a = await ev(page, () => { const e = window.__space.game.explorer; return { home: e.home.id, g: e.grounded, phi: e.phiB }; });
  assert(a.home === 'moon' && a.g, 'standing on the Moon');
  await page.locator('#btn-right').dispatchEvent('pointerdown');
  await wait(page, 1500);
  await page.locator('#btn-right').dispatchEvent('pointerup');
  const b = await ev(page, () => window.__space.game.explorer.phiB);
  assert(b < a.phi, 'walked right');
  await page.click('#btn-jump');
  await wait(page, 300);
  const air = await ev(page, () => { const e = window.__space.game.explorer; return { g: e.grounded, alt: e.altitude() }; });
  assert(!air.g && air.alt > 0.1, `in the air ${JSON.stringify(air)}`);
  await page.screenshot({ path: path.join(shots, '05-moon-jump.png') });
  // Compact by default; a tap shows the full details.
  const small = await page.textContent('#hud');
  assert(/0\.1\d g/.test(small) && !/m\/s²/.test(small), small);
  const box = await page.locator('#hud').boundingBox();
  assert(box.height < 120, `compact panel ${box.height}px tall`);
  await page.click('#hud');
  const hud = await page.textContent('#hud');
  assert(/1\.6\d m\/s²/.test(hud), hud);
  await page.click('#hud');
});

await test('jetpack flies on Earth and air pressure is shown', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.landOn(g.sys.get('earth')); });
  await wait(page, 2500);
  await page.locator('#btn-thrust').dispatchEvent('pointerdown');
  await wait(page, 2500);
  const s = await ev(page, () => { const e = window.__space.game.explorer; return { g: e.grounded, alt: e.altitude() }; });
  await page.screenshot({ path: path.join(shots, '06-earth-jetpack.png') });
  await page.locator('#btn-thrust').dispatchEvent('pointerup');
  assert(!s.g && s.alt > 5, `flying ${JSON.stringify(s)}`);
  const hud = await page.textContent('#hud');
  assert(/kPa/.test(hud) && /1\.00 g/.test(hud), hud);
});

/** Show the inner Solar System, nothing selected, and open the build tray. */
async function openBuild(page, auSpan = 3.6) {
  await ev(page, (s) => { const g = window.__space.game; g.followBody(g.sys.get('sun'), false); g.camera.scale = Math.min(g.camera.w, g.camera.h) / (s * 1.495978707e11); g.zoomTarget = null; g.select(null); }, auSpan);
  await wait(page, 300);
  await page.click('#nav-create');
  await wait(page, 200);
}
/** Run the simulation forward by dt seconds (in chunks), from the test. */
const runFor = (page, dt) => ev(page, (d) => { const s = window.__space.game.sys; let left = d; while (left > 0) left -= s.advance(left, 20000); }, dt);
/** Distance (m) and relative speed of body `id` from body `pid`. */
const relTo = (page, id, pid) => ev(page, ([a, b]) => { const s = window.__space.game.sys; const x = s.get(a) || s.bodies.find((q) => q.name === a), p = s.get(b); return { r: Math.hypot(x.x - p.x, x.y - p.y), v: Math.hypot(x.vx - p.vx, x.vy - p.vy), vc: Math.sqrt((p.gm + x.gm) / Math.hypot(x.x - p.x, x.y - p.y)) }; }, [id, pid]);

await test('build tray: real-looking worlds, tap anywhere to place one standing still', async (page) => {
  await openBuild(page);
  await page.waitForFunction(() => document.querySelectorAll('#build-tray .tray-item .pic.ready').length >= 17, null, { timeout: 30000 });
  assert(await page.isHidden('#nav'), 'the tray replaces the bottom buttons');
  await assertLayout(page, '#top .btn, #build-tray .btn');
  await page.screenshot({ path: path.join(shots, 'b1-build-tray.png') });
  await page.click('[data-template="earthlike"]');
  assert(await page.getAttribute('[data-template="earthlike"]', 'aria-pressed') === 'true', 'toggled on');
  await page.mouse.click(300, 250);
  await wait(page, 300);
  const s = await ev(page, () => { const g = window.__space.game; const gh = window.__space.ui.build.ghost; return { ghost: !!gh, speed: gh?.speed, paused: g.paused, drawn: !!g.scene.ghost?.body, frame: gh?.frame?.id, n: g.sys.bodies.length }; });
  assert(s.ghost && s.drawn && s.speed === 0 && s.paused && s.frame === 'sun' && s.n === 20, `no automatic orbit: ${JSON.stringify(s)}`);
  assert(/fall straight in/.test(await page.textContent('#bp-orbit')), 'says it will fall');
  await assertLayout(page, '#build-panel .btn');
  await page.screenshot({ path: path.join(shots, 'b2-ghost-panel.png') });
  // Sliders: mass shows Earths and a live density; radius in km.
  const den0 = await page.textContent('#bp-density');
  await page.$eval('#bp-radius', (el) => { el.value = String(Math.log10(9e6)); el.dispatchEvent(new Event('input')); });
  assert(await page.textContent('#bp-density') !== den0, 'density follows the radius');
  assert(/Earth/.test(await page.textContent('#build-panel .slider')), 'mass in Earths');
  await page.selectOption('#bp-type', 't:gas');
  assert(/318 Earths/.test(await page.textContent('#build-panel .slider')), `a gas giant's mass in Earths too: ${await page.textContent('#build-panel .slider')}`);
  await page.selectOption('#bp-type', 't:earthlike');
  await page.$eval('#bp-radius', (el) => { el.value = String(Math.log10(9e6)); el.dispatchEvent(new Event('input')); });
  await page.click('#bp-launch');
  const b = await ev(page, () => { const g = window.__space.game; const b = g.sys.bodies.find((x) => x.name === 'Earth-like'); const s = g.sys.get('sun'); return b && { v: Math.hypot(b.vx - s.vx, b.vy - s.vy), r: Math.hypot(b.x - s.x, b.y - s.y), paused: g.paused, R: b.radius }; });
  assert(b && b.v < 1 && !b.paused && Math.abs(b.R - 9e6) < 1e4, `launched standing still ${JSON.stringify(b)}`);
  await runFor(page, 120 * 86400);
  const after = await relTo(page, 'Earth-like', 'sun');
  assert(after.r < b.r * 0.97 && after.v > 1000, `and it falls toward the Sun ${JSON.stringify(after)}`);
});

await test('create tray: every world and model is on screen at once, no sliding', async (page) => {
  await openBuild(page);
  const vis = (grid) => ev(page, (g) => {
    const out = [];
    for (const el of document.querySelectorAll(`[data-grid="${g}"] .tray-item`)) {
      const r = el.getBoundingClientRect();
      out.push(r.width > 40 && r.height > 40 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
        && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.tray-item') === el);
    }
    return out;
  }, grid);
  const w = await vis('worlds');
  assert(w.length === 17 && w.every(Boolean), `all 17 worlds visible and tappable: ${w}`);
  await page.click('#tray-tab-models');
  const m = await vis('models');
  assert(m.length >= 24 && m.every(Boolean), `all models visible and tappable: ${m}`);
  await page.waitForFunction(() => document.querySelectorAll('#build-tray .tray-item .pic.ready canvas').length >= 41, null, { timeout: 30000 });
  await page.screenshot({ path: path.join(shots, 'b0-tray-models.png') });
  // Picking a world jumps back to its tab; the hint sits just above the tray.
  await page.click('#tray-tab-worlds');
  await page.click('[data-template="gas"]');
  const hint = await page.$eval('#build-hint', (e) => e.getBoundingClientRect().bottom);
  const top = await page.$eval('#build-tray', (e) => e.getBoundingClientRect().top);
  assert(hint <= top && hint > top - 40, `hint just above the tray (${hint} vs ${top})`);
  // Fold it down to one row for more map, and back.
  await page.click('#tray-fold');
  const hf = await page.$eval('#build-tray', (e) => e.getBoundingClientRect().height);
  assert(hf < 70 && await page.isHidden('[data-template="gas"]'), `folded ${hf}`);
  await page.click('#tray-fold');
  assert(await page.isVisible('[data-template="gas"]'), 'unfolded');
});

await test('create and the orbit helper look straight down (90°); the 3D tilt comes back after', async (page) => {
  const tilt = () => ev(page, () => window.__space.game.camera.tilt * 180 / Math.PI);
  await wait(page, 1500);
  assert(await tilt() > 50, `tilted 3D view to start with: ${await tilt()}`);
  await openBuild(page);
  await wait(page, 1500);
  assert(Math.abs(await tilt()) < 1, `flat in Create: ${await tilt()}`);
  await page.click('[data-template="super"]');
  await page.mouse.click(300, 250);
  await page.click('#bp-helper');
  await wait(page, 300);
  assert(Math.abs(await tilt()) < 1, `flat with the helper open: ${await tilt()}`);
  // Dragging the new world around the star keeps it under the finger.
  const at = async () => ev(page, () => { const g = window.__space.game, b = window.__space.ui.build.ghost.body; return g.camera.toScreen(b, 0, 0); });
  const p0 = await at();
  await page.mouse.move(p0[0], p0[1]); await page.mouse.down();
  await page.mouse.move(p0[0] - 40, p0[1] + 120, { steps: 8 }); await page.mouse.up();
  await wait(page, 100);
  const p1 = await at();
  assert(Math.hypot(p1[0] - (p0[0] - 40), p1[1] - (p0[1] + 120)) < 6, `world follows the finger ${JSON.stringify([p0, p1])}`);
  await page.screenshot({ path: path.join(shots, 'b3a-helper-flat.png') });
  await page.click('#oh-ok');
  await page.click('#bp-cancel');
  await page.click('#build-done');
  await wait(page, 1500);
  assert(await tilt() > 50, `3D tilt back after Done: ${await tilt()}`);
});

await test('orbit helper: stable orbit, the line shows before launch and is reused for the next world', async (page) => {
  await openBuild(page);
  await page.click('[data-template="super"]');
  await page.mouse.click(300, 250);
  await page.click('#bp-helper');
  await wait(page, 200);
  assert(await page.isVisible('#orbit-helper'), 'helper pop-up');
  const per = await page.textContent('#oh-period');
  assert(/Orbital period: [\d.]+ years/.test(per), per);
  const g0 = await ev(page, () => { const gh = window.__space.ui.build.ghost; const sc = window.__space.game.scene.ghost; return { speed: gh.speed, vc: window.__space.ui.build.vCirc(), frame: !!sc.frame }; });
  assert(Math.abs(g0.speed / g0.vc - 1) < 1e-6 && g0.frame, `circular and drawn ${JSON.stringify(g0)}`);
  await page.screenshot({ path: path.join(shots, 'b3-orbit-helper.png') });
  await page.click('#oh-ok');
  await page.click('#bp-launch');
  const r0 = await relTo(page, 'Super-Earth', 'sun');
  const P = 2 * Math.PI * Math.sqrt(r0.r ** 3 / 1.32712440018e20);
  await runFor(page, 3 * P);
  const r1 = await relTo(page, 'Super-Earth', 'sun');
  assert(Math.abs(r1.r / r0.r - 1) < 0.03, `stays on its circle after 3 orbits: ${r1.r / r0.r}`);
  // The next world gets the helper's orbit at once (line already there).
  await page.click('[data-template="moon"]');
  await page.mouse.click(90, 330);
  const s2 = await ev(page, () => { const gh = window.__space.ui.build.ghost; return { helper: !!gh.helper, ratio: gh.speed / window.__space.ui.build.vCirc() }; });
  assert(s2.helper && Math.abs(s2.ratio - 1) < 1e-6, `remembered ${JSON.stringify(s2)}`);
  await page.screenshot({ path: path.join(shots, 'b4-helper-remembered.png') });
  await page.click('#bp-cancel');
  assert(await ev(page, () => !window.__space.ui.build.ghost && !window.__space.game.scene.ghost), 'cancel removes the preview');
});

await test('orbit helper: binary parents, retrograde, eccentric, locked orbit and tidal lock', async (page) => {
  await openBuild(page, 6);
  // A red dwarf companion for the Sun.
  await page.click('[data-template="reddwarf"]');
  await page.mouse.click(250, 380);
  await page.click('#bp-helper');
  await page.click('#oh-ok');
  await page.click('#bp-launch');
  // A planet circling both stars, backwards, on a locked eccentric orbit, tidally locked.
  await page.click('[data-template="reddwarf"]');
  await page.click('[data-template="desert"]');
  await page.mouse.click(40, 160);
  await page.click('#bp-helper');
  await page.selectOption('#oh-parent', 'sun');
  const rd = await ev(page, () => window.__space.game.sys.bodies.find((b) => b.name === 'Red dwarf').id);
  await page.selectOption('#oh-parent2', rd);
  await page.click('[data-seg="oh-dir"] [data-value="true"]');
  await page.click('[data-seg="oh-tidal"] [data-value="forced"]');
  await page.click('[data-seg="oh-mode"] [data-value="locked"]');
  await page.$eval('#oh-ecc', (el) => { el.value = '0.3'; el.dispatchEvent(new Event('input')); });
  await wait(page, 200);
  await page.screenshot({ path: path.join(shots, 'b5-binary-helper.png') });
  await page.click('#oh-ok');
  await page.click('#bp-launch');
  const s = await ev(page, () => { const b = window.__space.game.sys.bodies.find((x) => x.name === 'Desert world'); return { rails: b.rails, tidal: b.tidal }; });
  assert(s.rails && s.rails.p1 === 'sun' && s.rails.p2 === rd && s.rails.retro && Math.abs(s.rails.e - 0.3) < 0.01, `locked rails ${JSON.stringify(s.rails)}`);
  assert(s.tidal && s.tidal.mode === 'forced', 'forced tidal lock');
  // Rides its ellipse round the pair's barycentre, between Pe and Ap, facing the stars.
  const check = () => ev(page, () => {
    const sys = window.__space.game.sys; const b = sys.bodies.find((x) => x.name === 'Desert world');
    const p1 = sys.get(b.rails.p1), p2 = sys.get(b.rails.p2); const m = p1.gm + p2.gm;
    const cx = (p1.x * p1.gm + p2.x * p2.gm) / m, cy = (p1.y * p1.gm + p2.y * p2.gm) / m;
    const face = Math.atan2(cy - b.y, cx - b.x); const ang = sys.spinAngle(b) + Math.PI;
    return { r: Math.hypot(b.x - cx, b.y - cy), a: b.rails.a, e: b.rails.e, face: Math.abs(Math.atan2(Math.sin(ang - face), Math.cos(ang - face))) };
  });
  const c0 = await check();
  for (let i = 0; i < 4; i++) {
    await runFor(page, 0.4 * 2 * Math.PI * Math.sqrt(c0.a ** 3 / (1.32712440018e20 * 1.2)));
    const c = await check();
    assert(c.r > c.a * (1 - c.e) * 0.999 && c.r < c.a * (1 + c.e) * 1.001, `on the ellipse ${JSON.stringify(c)}`);
    assert(c.face < 1e-3, `faces its parents ${c.face}`);
  }
});

await test('drag a planet round the Sun: let go and it is in orbit there', async (page) => {
  await openBuild(page);
  const v0 = await ev(page, () => { const g = window.__space.game; const m = g.sys.get('venus'); g.select(m); return g.camera.toScreen(m, 0, 0); });
  await wait(page, 200);
  const to = [v0[0] - 40, v0[1] + 120];
  await page.mouse.move(v0[0], v0[1]);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(v0[0] + (to[0] - v0[0]) * i / 10, v0[1] + (to[1] - v0[1]) * i / 10); await wait(page, 20); }
  const mid = await ev(page, () => { const g = window.__space.game; return { paused: g.paused, line: !!g.scene.ghost?.frame }; });
  assert(mid.paused && mid.line, `paused with a live orbit line while dragging ${JSON.stringify(mid)}`);
  await page.screenshot({ path: path.join(shots, 'b6-drag-venus.png') });
  await page.mouse.up();
  const a = await relTo(page, 'venus', 'sun');
  assert(Math.abs(a.v / a.vc - 1) < 1e-3, `circular where dropped: ${a.v / a.vc}`);
  const P = 2 * Math.PI * Math.sqrt(a.r ** 3 / 1.32712440018e20);
  await runFor(page, 2 * P);
  const b = await relTo(page, 'venus', 'sun');
  assert(Math.abs(b.r / a.r - 1) < 0.03, `still on that orbit after 2 turns: ${b.r / a.r}`);
  assert(await ev(page, () => !window.__space.game.paused), 'time runs again');
});

await test('globe button: world editor; sliders button: the same edits as a list', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.select(g.sys.get('mars')); });
  await wait(page, 300);
  assert(await page.isVisible('#btn-world') && await page.isVisible('#btn-edit'), 'both round buttons while a world is selected');
  await page.click('#btn-edit');
  const rows = await page.$$eval('#edit-menu [data-edit]', (els) => els.map((e) => e.dataset.edit));
  assert(['alter', 'orbit', 'look', 'texture', 'air', 'clouds', 'ocean', 'terrain', 'rings', 'axis', 'flatten'].every((r) => rows.includes(r)), rows.join());
  assert(/Mars/.test(await page.textContent('#edit-menu .em-title')), 'titled with the world');
  await page.screenshot({ path: path.join(shots, 'b7-edit-list.png') });
  await page.click('[data-edit="clouds"]');
  await wait(page, 200);
  assert(await page.$$eval('#sheet [data-sec]', (els) => els.length) === 1, 'just the clouds');
  const rev0 = await ev(page, () => window.__space.game.sys.get('mars').rev);
  await page.$eval('#we-clouds', (el) => { el.value = '0.6'; el.dispatchEvent(new Event('input')); });
  await wait(page, 400);
  const m = await ev(page, () => { const b = window.__space.game.sys.get('mars'); return { c: b.cloudCover, rev: b.rev }; });
  assert(m.c === 0.6 && m.rev > rev0, `clouds set and the map is redrawn ${JSON.stringify(m)}`);
  await page.click('#sheet-close');
  await page.click('#btn-world');
  await wait(page, 300);
  const secs = await page.$$eval('#sheet [data-sec]', (els) => els.map((e) => e.dataset.sec));
  assert(secs.length >= 9 && secs.includes('texture') && secs.includes('air'), secs.join());
  // Upload a picture as its map.
  const png = Buffer.from((await ev(page, () => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
    for (let i = 0; i < 8; i++) { x.fillStyle = `hsl(${i * 45},70%,50%)`; x.fillRect(i * 32, 0, 32, 128); }
    return c.toDataURL('image/png');
  })).split(',')[1], 'base64');
  await page.setInputFiles('#we-file', { name: 'map.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(() => /^data:image\/jpeg/.test(window.__space.game.sys.get('mars').texture || ''), null, { timeout: 5000 });
  // The picture shows seas and plants, so the world is set up to match it.
  const fit = await ev(page, () => { const b = window.__space.game.sys.get('mars'); return { ocean: b.ocean, bar: b.atmo && b.atmo.p0 / 101325, cc: b.cloudCover, say: document.getElementById('we-tex-status').textContent, btn: document.getElementById('we-untexture').textContent }; });
  assert(fit.ocean && fit.bar > 0.3 && fit.cc > 0.2 && /Set up for seas and land/.test(fit.say) && /Generate from picture/.test(fit.btn), JSON.stringify(fit));
  // Thick air, rings, flattening, tilt.
  await page.$eval('#we-pressure', (el) => { el.value = String(Math.log10(5)); el.dispatchEvent(new Event('input')); });
  await page.click('#we-rings');
  await page.$eval('#we-flatten', (el) => { el.value = '0.15'; el.dispatchEvent(new Event('input')); });
  await page.$eval('#we-tilt', (el) => { el.value = '40'; el.dispatchEvent(new Event('input')); });
  await wait(page, 2500);
  await page.screenshot({ path: path.join(shots, 'b8-world-editor.png') });
  const b = await ev(page, () => { const b = window.__space.game.sys.get('mars'); return { p: b.atmo.p0, rings: !!b.rings, f: b.flatten, tilt: b.tilt * 180 / Math.PI }; });
  assert(Math.abs(b.p - 5 * 101325) < 1000 && b.rings && b.f === 0.15 && Math.abs(b.tilt - 40) < 0.01, JSON.stringify(b));
  // It all survives a save and load.
  const saved = await ev(page, () => JSON.stringify(window.__space.game.serialize()));
  await ev(page, (s) => window.__space.game.load(JSON.parse(s)), saved);
  const c = await ev(page, () => { const b = window.__space.game.sys.get('mars'); return { cc: b.cloudCover, tex: !!b.texture, f: b.flatten, rings: !!b.rings }; });
  assert(c.cc > 0.2 && c.tex && c.f === 0.15 && c.rings, `saved ${JSON.stringify(c)}`);
});

await test('picture → "Generate from picture": a generated world with the same land and seas', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.select(g.sys.get('mars')); });
  await wait(page, 200);
  await page.click('#btn-world');
  await wait(page, 300);
  // Left half sea, right half green land with a bright (high) middle.
  const png = Buffer.from((await ev(page, () => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
    x.fillStyle = '#143c8c'; x.fillRect(0, 0, 128, 128);
    x.fillStyle = '#3c7a32'; x.fillRect(128, 0, 128, 128);
    x.fillStyle = '#a0a878'; x.fillRect(176, 40, 32, 48);
    return c.toDataURL('image/png');
  })).split(',')[1], 'base64');
  await page.setInputFiles('#we-file', { name: 'map.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(() => /Set up for/.test(document.getElementById('we-tex-status')?.textContent || ''), null, { timeout: 5000 });
  await page.click('#we-untexture');
  await page.waitForFunction(() => !!window.__space.game.sys.get('mars').landRef, null, { timeout: 5000 });
  const r = await ev(page, () => {
    const b = window.__space.game.sys.get('mars');
    const s = window.__space.surfaceOf(b);
    // Picture longitude −90° (sea) and +90° (land), on the equator.
    return { tex: !!b.texture, ocean: b.ocean, sea: s.large(0, -1, 0), land: s.large(0, 1, 0), btn: document.getElementById('we-untexture').textContent };
  });
  assert(!r.tex && r.ocean && r.sea < 0 && r.land > 0 && /Random surface/.test(r.btn), JSON.stringify(r));
  await wait(page, 2500);
  await page.screenshot({ path: path.join(shots, 'b8b-generated-from-picture.png') });
  // It saves.
  const saved = await ev(page, () => JSON.stringify(window.__space.game.serialize()));
  await ev(page, (s) => window.__space.game.load(JSON.parse(s)), saved);
  assert(await ev(page, () => !!window.__space.game.sys.get('mars').landRef), 'land reference saved');
});

await test('alter planet: change it live, Cancel puts it back, Apply keeps it', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.select(g.sys.get('mars')); });
  await wait(page, 200);
  const R0 = await ev(page, () => window.__space.game.sys.get('mars').radius);
  await page.click('#btn-edit');
  await page.click('[data-edit="alter"]');
  assert(await page.isVisible('#build-panel') && /Apply/.test(await page.textContent('#bp-launch')), 'alter panel');
  await page.$eval('#bp-radius', (el) => { el.value = String(Math.log10(5e6)); el.dispatchEvent(new Event('input')); });
  assert(Math.abs(await ev(page, () => window.__space.game.sys.get('mars').radius) - 5e6) < 1e4, 'live');
  await page.click('#bp-cancel');
  assert(await ev(page, () => window.__space.game.sys.get('mars').radius) === R0, 'cancel restores');
  await page.click('#btn-edit');
  await page.click('[data-edit="alter"]');
  await page.$eval('#bp-mass', (el) => { el.value = String(Math.log10(2 * 5.9722e24)); el.dispatchEvent(new Event('input')); });
  await page.click('#bp-launch');
  const gm = await ev(page, () => window.__space.game.sys.get('mars').gm);
  assert(Math.abs(gm / (2 * 3.986e14) - 1) < 0.01, `apply keeps the new mass ${gm}`);
});

await test('astronaut button: tap anywhere to place him', async (page) => {
  await wait(page, 1500);
  await page.click('#card-close');
  await page.click('#nav-astro');
  assert(await page.isVisible('#placebar'), 'placement bar shown');
  await page.screenshot({ path: path.join(shots, '11-place-astronaut.png') });
  // Tap on the Earth globe: he lands right there.
  const e = await ev(page, () => { const g = window.__space.game; const b = g.sys.get('earth'); const [x, y] = g.camera.toScreen(b, 0, 0); return { x, y, r: b.radius * g.camera.scale }; });
  await page.mouse.click(e.x - e.r * 0.5, e.y);
  await wait(page, 300);
  let s = await ev(page, () => { const x = window.__space.game.explorer; return { home: x.home.id, g: x.grounded }; });
  assert(s.home === 'earth' && s.g, `on Earth ${JSON.stringify(s)}`);
  assert(!(await page.isVisible('#placebar')), 'placement bar closes');
  // Zoom back out and tap empty space beside Earth: he floats in orbit there.
  await ev(page, () => { const g = window.__space.game; g.followBody(g.sys.get('earth'), false); g.camera.scale = Math.min(g.camera.w, g.camera.h) / 1e8; g.zoomTarget = null; });
  await wait(page, 500);
  await page.click('#nav-astro');
  await page.mouse.click(40, 300);
  await wait(page, 300);
  s = await ev(page, () => { const x = window.__space.game.explorer; const o = x.orbitInfo(); return { home: x.home.id, g: x.grounded, bound: o.bound, pe: o.periapsis }; });
  assert(s.home === 'earth' && !s.g && s.bound && s.pe > 0, `in orbit ${JSON.stringify(s)}`);
});

await test('no sky flicker while zooming around a planet', async (page) => {
  await wait(page, 1500);
  // Looking at Earth from space at many zoom levels: the background stays space.
  const skies = await ev(page, () => {
    const g = window.__space.game; const out = [];
    g.followBody(g.sys.get('earth'), false); g.zoomTarget = null;
    for (let k = 0; k < 40; k++) { g.camera.scale = 1e-5 * 1.25 ** k; g.frame(1 / 60); g.frame(1 / 60); out.push(!!g.scene.groundBody(g.sys)); }
    return out;
  });
  assert(skies.every((x) => !x), `sky switched on while outside the air: ${skies.join('')}`);
  // Standing on the ground, zooming out fades the blue sky smoothly to black.
  const fades = await ev(page, () => {
    const g = window.__space.game; g.landOn(g.sys.get('earth')); const out = [];
    for (let k = 0; k < 48; k++) { g.zoomTarget = null; g.camera.scale = 60 / 1.4 ** k; g.frame(1 / 60); out.push(Math.round(g.scene.sky.top[2] * 255)); }
    return out;
  });
  for (let i = 1; i < fades.length; i++) assert(Math.abs(fades[i] - fades[i - 1]) < 50, `sky jumped: ${fades.join(',')}`);
  assert(fades[0] > 150 && fades[fades.length - 1] < 40, `blue on the ground, dark from space: ${fades.join(',')}`);
});

/** Fire pointer events on the game canvas (several fingers, exact timing). */
async function touch(page, steps) {
  await page.evaluate(async (steps) => {
    const el = document.getElementById('overlay');
    const r = el.getBoundingClientRect();
    for (const [type, id, x, y, waitMs] of steps) {
      el.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerType: 'touch', isPrimary: id === 1 }));
      if (waitMs) await new Promise((res) => setTimeout(res, waitMs));
    }
  }, steps);
}

await test('drag and throw the astronaut on the Moon', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.landOn(g.sys.get('moon')); });
  await wait(page, 3000);
  const at = await ev(page, () => { const g = window.__space.game; const e = g.explorer; const [ux, uy] = e.up(); return g.camera.toScreen(e.home, e.px + ux * 0.9, e.py + uy * 0.9); });
  const [x, y] = at;
  const steps = [['pointerdown', 1, x, y, 20]];
  for (let i = 1; i <= 8; i++) steps.push(['pointermove', 1, x + i * 6, y - i * 14, 16]);
  steps.push(['pointerup', 1, x + 48, y - 112, 0]);
  await touch(page, steps);
  const s = await ev(page, () => { const e = window.__space.game.explorer; const [ux, uy] = e.up(); return { g: e.grounded, held: e.held, alt: e.altitude(), vr: e.vx * ux + e.vy * uy }; });
  assert(!s.held && !s.g, `released into the air ${JSON.stringify(s)}`);
  assert(s.alt > 0.5 && s.vr > 1, `going up ${JSON.stringify(s)}`);
  await wait(page, 600);
  await page.screenshot({ path: path.join(shots, '12-moon-throw.png') });
  const follow = await ev(page, () => window.__space.game.follow?.type);
  assert(follow === 'explorer', 'camera still on the astronaut');
});

await test('holding the astronaut keeps the ground still under your finger', async (page) => {
  // Earth's ground moves at ~400 m/s: the worst case.
  await ev(page, () => { const g = window.__space.game; g.landOn(g.sys.get('earth')); g.setWarp(2); g.setThrowMode('throw'); });
  await wait(page, 3000);
  const [x, y] = await ev(page, () => window.__space.game.slingAnchor());
  await touch(page, [['pointerdown', 1, x, y, 0]]);
  const probe = () => ev(page, () => {
    const g = window.__space.game, e = g.explorer, b = e.home;
    const phi = Math.atan2(e.py, e.px) - g.sys.planarAngle(b);
    const gr = g.camera.toScreen(b, b.radius * Math.cos(phi + g.sys.planarAngle(b)), b.radius * Math.sin(phi + g.sys.planarAngle(b)));
    const me = g.camera.toScreen(b, e.px, e.py);
    // A fixed spot on the ground, 20 m away.
    const q = phi + 20 / b.radius + g.sys.planarAngle(b);
    const spot = g.camera.toScreen(b, b.radius * Math.cos(q), b.radius * Math.sin(q));
    return { held: e.held, phi, me: [...me], spot: [...spot], gr: [...gr], capped: g.flightCapped };
  });
  const a = await probe();
  await wait(page, 1500);
  const b = await probe();
  assert(a.held && b.held, 'held');
  const dPhi = Math.abs(b.phi - a.phi) * 6.371e6;
  assert(dPhi < 2, `he stays over the same ground (${dPhi.toFixed(1)} m)`);
  const dSpot = Math.hypot(b.spot[0] - a.spot[0], b.spot[1] - a.spot[1]);
  const dMe = Math.hypot(b.me[0] - a.me[0], b.me[1] - a.me[1]);
  assert(dSpot < 6 && dMe < 6, `ground and astronaut still on screen (${dSpot.toFixed(1)}, ${dMe.toFixed(1)} px)`);
  // Let go: he must stay where he is on screen, frame after frame (the
  // camera once lost a frame of the ground's 400 m/s and he jumped off screen).
  const track = await ev(page, async ([x, y]) => {
    const g = window.__space.game, e = g.explorer;
    const el = document.getElementById('overlay');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerType: 'touch', isPrimary: true }));
    const at = [];
    for (let f = 0; f < 12; f++) { await new Promise((res) => requestAnimationFrame(res)); at.push([...g.camera.toScreen(e.home, e.px, e.py, [0, 0])]); }
    return at;
  }, [x, y]);
  const drift = Math.max(...track.map((p) => Math.hypot(p[0] - b.me[0], p[1] - b.me[1])));
  assert(drift < 30, `no jump on release (${drift.toFixed(0)} px)`);
  const c = await ev(page, () => { const g = window.__space.game, e = g.explorer; const w = g.sys.planarSpin(e.home); return Math.hypot(e.vx + w * e.py, e.vy - w * e.px); });
  assert(c < 0.5, `let go without a flick: no throw (${c})`);
});

await test('fling the astronaut out of Earth orbit', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.orbitAround(g.sys.get('earth')); });
  await wait(page, 3500);
  const at = await ev(page, () => { const g = window.__space.game; const e = g.explorer; return g.camera.toScreen(e.home, e.px, e.py); });
  const [x, y] = at;
  const steps = [['pointerdown', 1, x, y, 20]];
  for (let i = 1; i <= 6; i++) steps.push(['pointermove', 1, x + i * 30, y - i * 30, 16]);
  steps.push(['pointerup', 1, x + 180, y - 180, 0]);
  await touch(page, steps);
  const s = await ev(page, () => { const e = window.__space.game.explorer; const o = e.orbitInfo(); return { bound: o.bound, v: o.speed, esc: Math.sqrt(2 * e.home.gm / e.r) }; });
  assert(!s.bound && s.v > s.esc, `escaping ${JSON.stringify(s)}`);
});

await test('pinch zoom then lifting one finger keeps following', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.landOn(g.sys.get('earth')); });
  await wait(page, 3000);
  const s0 = await ev(page, () => window.__space.game.camera.scale);
  await touch(page, [
    ['pointerdown', 1, 100, 300, 10], ['pointerdown', 2, 280, 500, 10],
    ['pointermove', 1, 140, 340, 16], ['pointermove', 2, 240, 460, 16],
    ['pointermove', 1, 160, 360, 16], ['pointermove', 2, 220, 440, 16],
    ['pointerup', 2, 220, 440, 30],
    ['pointermove', 1, 220, 420, 16], ['pointermove', 1, 300, 500, 16],
    ['pointerup', 1, 300, 500, 0],
  ]);
  const s = await ev(page, () => { const g = window.__space.game; return { f: g.follow?.type, scale: g.camera.scale, held: g.explorer.held }; });
  assert(s.f === 'explorer', `still following (${s.f})`);
  assert(s.scale < s0 * 0.7, `zoomed out ${s0} → ${s.scale}`);
  assert(!s.held, 'did not grab');
});

await test('slingshot: pull back and let go', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.landOn(g.sys.get('moon')); });
  await wait(page, 3000);
  await page.click('#throw-mode [data-value="sling"]');
  const mode = await ev(page, () => window.__space.game.throwMode);
  assert(mode === 'sling', 'switched to slingshot');
  const [x, y] = await ev(page, () => window.__space.game.slingAnchor());
  const steps = [['pointerdown', 1, x, y, 20]];
  for (let i = 1; i <= 6; i++) steps.push(['pointermove', 1, x - i * 10, y + i * 22, 16]);
  await touch(page, steps);
  await wait(page, 200);
  const mid = await ev(page, () => { const g = window.__space.game; return { sp: g.sling?.speed, held: g.explorer.held }; });
  assert(mid.held && mid.sp > 1, `pulling ${JSON.stringify(mid)}`);
  await page.screenshot({ path: path.join(shots, '13-slingshot-pull.png') });
  await touch(page, [['pointerup', 1, x - 60, y + 132, 0]]);
  const s = await ev(page, () => { const e = window.__space.game.explorer; const [ux, uy] = e.up(); const w = e.sys.planarSpin(e.home); return { g: e.grounded, held: e.held, vr: e.vx * ux + e.vy * uy, vt: (e.vx + w * e.py) * uy - (e.vy - w * e.px) * ux }; });
  assert(!s.held && !s.g && s.vr > 1, `launched up ${JSON.stringify(s)}`);
  assert(s.vt > 0.3, `and to the right (away from the pull) ${JSON.stringify(s)}`);
  await wait(page, 500);
  await page.screenshot({ path: path.join(shots, '14-slingshot-flight.png') });
});

await test('free camera stays on the ground while the planet turns', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.landOn(g.sys.get('earth')); });
  await wait(page, 3000);
  // Drag the view a little (leaves follow mode), then run time at 1000×.
  await touch(page, [['pointerdown', 1, 200, 300, 16], ['pointermove', 1, 230, 310, 16], ['pointermove', 1, 260, 320, 16], ['pointerup', 1, 260, 320, 0]]);
  const ground = () => ev(page, () => {
    const g = window.__space.game; const e = g.sys.get('earth'); const [x, y] = g.camera.toWorld(g.camera.w / 2, g.camera.h / 2);
    return { f: g.follow, phi: Math.atan2(y - e.y, x - e.x) - g.sys.planarAngle(e), d: Math.hypot(x - e.x, y - e.y) - e.radius };
  });
  const a = await ground();
  assert(a.f == null, 'free camera');
  await ev(page, () => window.__space.game.setWarp(3));
  await wait(page, 1500);
  const b = await ground();
  const moved = Math.abs(b.phi - a.phi) * 6.378e6;
  assert(moved < 50, `ground under the view drifted ${moved.toFixed(1)} m (Earth turned ${(1000 * 1.5 * 465 / 1000).toFixed(0)} km meanwhile)`);
  const label = await page.textContent('.warp');
  assert(/16.7 min \/ s/.test(label) && /\b(m|km)\b/.test(label), label);
});

await test('a throw at high warp keeps the chosen speed and flies true', async (page) => {
  await ev(page, () => {
    const g = window.__space.game; g.setSlowLow(false); g.landOn(g.sys.get('earth')); g.setWarp(1); g.setThrowMode('throw');
    // Note his speed the moment he leaves your hand.
    const orig = g.release.bind(g);
    g.release = (...args) => {
      const r = orig(...args);
      const e = g.explorer, w = g.sys.planarSpin(e.home), [ux, uy] = e.up();
      window.__thrown = { vr: (e.vx + w * e.py) * ux + (e.vy - w * e.px) * uy, g: e.grounded, t: g.sys.t };
      return r;
    };
  });
  await wait(page, 2500);
  const [x, y] = await ev(page, () => window.__space.game.slingAnchor());
  const steps = [['pointerdown', 1, x, y, 20]];
  for (let i = 1; i <= 8; i++) steps.push(['pointermove', 1, x + i * 2, y - i * 30, 16]);
  steps.push(['pointerup', 1, x + 16, y - 240, 0]);
  await touch(page, steps);
  const a = await ev(page, () => { delete window.__space.game.release; return window.__thrown; });
  assert(!a.g && a.vr > 3, `thrown upward ${JSON.stringify(a)}`);
  const labels = new Set();
  let landed = null;
  for (let i = 0; i < 60 && !landed; i++) {
    await wait(page, 100);
    const s = await ev(page, () => { const g = window.__space.game; return { g: g.explorer.grounded, t: g.sys.t, l: document.querySelector('.warp').textContent.split(' · ')[0], w: g.effectiveWarp }; });
    labels.add(s.l);
    if (s.g) landed = s;
  }
  assert(landed, 'he came back down');
  assert(![...labels].some((l) => /in flight/.test(l)), `time was not slowed: ${[...labels]}`);
  // Up and down under gravity and drag takes a bit less than 2v/g of game time.
  const flight = landed.t - a.t, vac = (2 * a.vr) / 9.81;
  assert(flight < vac * 1.05 + 1.5 && flight > vac * 0.5, `flight ${flight.toFixed(1)} s vs ${vac.toFixed(1)} s in vacuum (v ${a.vr.toFixed(1)} m/s)`);
  await page.screenshot({ path: path.join(shots, 'warp-throw-landed.png') });
});

await test('the optional slow-down still plays low flights in real time', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.setSlowLow(true); g.landOn(g.sys.get('io')); g.setWarp(2); g.setThrowMode('throw'); });
  await wait(page, 3000);
  const [x, y] = await ev(page, () => window.__space.game.slingAnchor());
  const steps = [['pointerdown', 1, x, y, 20]];
  for (let i = 1; i <= 8; i++) steps.push(['pointermove', 1, x + i * 4, y - i * 16, 16]);
  steps.push(['pointerup', 1, x + 32, y - 128, 0]);
  await touch(page, steps);
  await wait(page, 400);
  const b = await ev(page, () => { const g = window.__space.game; return { g: g.explorer.grounded, alt: g.explorer.altitude(), capped: g.flightCapped, label: document.querySelector('.warp').textContent }; });
  assert(!b.g && b.alt > 0.5 && b.capped, `still flying in real time ${JSON.stringify(b)}`);
  assert(/1× in flight/.test(b.label), b.label);
  await ev(page, () => { const e = window.__space.game.explorer; e.vx = -e.sys.planarSpin(e.home) * e.py; e.vy = e.sys.planarSpin(e.home) * e.px; });
  await page.waitForFunction(() => window.__space.game.explorer.grounded, null, { timeout: 15000 });
  await wait(page, 2200);
  const c = await ev(page, () => { const g = window.__space.game; g.setSlowLow(false); return { capped: g.flightCapped, warp: g.warp }; });
  assert(!c.capped && c.warp === 100, JSON.stringify(c));
});

await test('near the ground, a faster flick throws faster (and never absurdly)', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.landOn(g.sys.get('io')); g.setWarp(2); g.setThrowMode('throw'); });
  await wait(page, 2500);
  // Zoom out to about a 120 m wide view, like in the recording.
  await ev(page, () => { const g = window.__space.game; g.camera.scale = g.camera.w / 120; });
  await wait(page, 600);
  const flick = async (px) => {
    await ev(page, () => { const g = window.__space.game; g.landOn(g.sys.get('io')); g.camera.scale = g.camera.w / 120; });
    await wait(page, 700);
    const [x, y] = await ev(page, () => window.__space.game.slingAnchor());
    const steps = [['pointerdown', 1, x, y, 20]];
    for (let i = 1; i <= 6; i++) steps.push(['pointermove', 1, x, y - i * px, 16]);
    steps.push(['pointerup', 1, x, y - 6 * px, 0]);
    await ev(page, () => {
      // Read his speed the moment he leaves your hand: at 100× a gentle toss
      // on Io is over within a frame or two.
      const g = window.__space.game, orig = g.release.bind(g);
      g.release = (...args) => {
        const r = orig(...args);
        const e = g.explorer, w = g.sys.planarSpin(e.home);
        window.__thrown = { v: Math.hypot(e.vx + w * e.py, e.vy - w * e.px), g: e.grounded };
        return r;
      };
    });
    await touch(page, steps);
    return ev(page, () => { delete window.__space.game.release; return window.__thrown; });
  };
  const slow = await flick(12), mid = await flick(30), fast = await flick(60);
  assert(!slow.g && !mid.g && !fast.g, 'all thrown');
  assert(slow.v < mid.v && mid.v < fast.v, `faster flick, faster throw ${slow.v.toFixed(1)} < ${mid.v.toFixed(1)} < ${fast.v.toFixed(1)}`);
  assert(fast.v > slow.v * 4, 'and much faster');
  assert(fast.v < 150, `but not the 723 m/s from before (${fast.v.toFixed(1)})`);
  // The speed label stays steady: no flicker between speeds.
  const labels = new Set();
  for (let i = 0; i < 20; i++) {
    await wait(page, 100);
    labels.add(await ev(page, () => document.querySelector('.warp').textContent.split(' · ')[0]));
  }
  assert(labels.size === 1, `labels ${[...labels]}`);
});

await test('thrown into Jupiter, the dive suit sinks through the cloud decks into the glowing depths', async (page) => {
  await ev(page, () => {
    const g = window.__space.game, j = g.sys.get('jupiter');
    g.landOn(j);
    const e = g.explorer;
    // Just under the cloud tops, moving with the air.
    const th = Math.atan2(e.py, e.px);
    e.px = (j.radius - 30e3) * Math.cos(th); e.py = (j.radius - 30e3) * Math.sin(th);
    const w = g.sys.planarSpin(j); e.vx = -w * e.py; e.vy = w * e.px;
  });
  await wait(page, 1500);
  const a = await ev(page, () => ({ hud: document.querySelector('#hud').textContent, sky: window.__space.game.scene.sky.top }));
  assert(/Diving into Jupiter/.test(a.hud) && /Depth/.test(a.hud) && /clouds/.test(a.hud), a.hud);
  await page.screenshot({ path: path.join(shots, '13-jupiter-clouds.png') });
  // Fast forward: days of sinking.
  await ev(page, () => window.__space.game.setWarp(6));
  await page.waitForFunction(() => { const g = window.__space.game, e = g.explorer; return g.explorer.home.radius - e.r > 1500e3; }, null, { timeout: 60000 });
  await ev(page, () => window.__space.game.setWarp(0));
  await wait(page, 800);
  const b = await ev(page, () => ({ alive: window.__space.game.explorer.alive, home: window.__space.game.explorer.home.id, hud: document.querySelector('#hud').textContent, sky: window.__space.game.scene.sky.top }));
  assert(b.alive && b.home === 'jupiter', JSON.stringify(b));
  assert(/Supercritical|metallic/.test(b.hud), b.hud);
  // It glows red-orange down there.
  assert(b.sky[0] > 0.4 && b.sky[0] > b.sky[2] * 1.5, `glowing sky ${b.sky}`);
  await page.screenshot({ path: path.join(shots, '14-jupiter-depths.png') });
});

await test('tapping the astronaut in orbit leaves his orbit alone (throw and sling)', async (page) => {
  for (const mode of ['throw', 'sling']) {
    await ev(page, (m) => { const g = window.__space.game; g.setThrowMode(m); g.setWarp(0); g.orbitAround(g.sys.get('earth')); }, mode);
    await wait(page, 2500);
    const orbit = () => ev(page, () => { const o = window.__space.game.explorer.orbitInfo(); return { pe: o.periapsis, ap: o.apoapsis, bound: o.bound }; });
    const before = await orbit();
    const [x, y] = await ev(page, () => { const g = window.__space.game, e = g.explorer; return [...g.camera.toScreen(e.home, e.px, e.py)]; });
    await touch(page, [['pointerdown', 1, x, y, 250], ['pointermove', 1, x + 2, y + 1, 50], ['pointerup', 1, x + 2, y + 1, 0]]);
    await wait(page, 500);
    const after = await orbit();
    assert(after.bound && Math.abs(after.pe - before.pe) < 2e3 && Math.abs(after.ap - before.ap) < 2e3,
      `${mode}: orbit unchanged ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  }
});

await test('Throw / Sling / Look buttons on the right; Look never grabs him', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.landOn(g.sys.get('moon')); });
  await wait(page, 2500);
  const rail = await page.locator('#throw-mode').boundingBox();
  assert(rail.x > 384 / 2 && rail.height > 150, `rail on the right ${JSON.stringify(rail)}`);
  const labels = await page.locator('#throw-mode button[role=radio]').allTextContents();
  assert(labels.join('|') === 'Throw|Sling|Look', labels.join('|'));
  await assertLayout(page, '#throw-mode .btn, #controls .btn, #nav .btn, #top .btn');
  await page.click('#throw-mode [data-value="look"]');
  const [x, y] = await ev(page, () => window.__space.game.slingAnchor());
  const steps = [['pointerdown', 1, x, y, 20]];
  for (let i = 1; i <= 6; i++) steps.push(['pointermove', 1, x + i * 10, y - i * 30, 16]);
  steps.push(['pointerup', 1, x + 60, y - 180, 0]);
  await touch(page, steps);
  const s = await ev(page, () => { const e = window.__space.game.explorer; return { g: e.grounded, held: e.held }; });
  assert(s.g && !s.held, `Look: still standing ${JSON.stringify(s)}`);
  // Looking away keeps his buttons, and Find brings him back.
  assert(await page.isVisible('#btn-left') && await page.isVisible('#throw-mode'), 'controls stay after panning away');
  await page.click('#btn-find');
  assert(await ev(page, () => window.__space.game.follow?.type) === 'explorer', 'Find follows him again');
  assert(!(await page.isVisible('#btn-find')), 'Find hides while following');
  await ev(page, () => window.__space.game.setThrowMode('throw'));
});

await test('a flick in orbit throws at a sane speed, and a missed drag never loses his buttons', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.setThrowMode('throw'); g.setWarp(0); g.orbitAround(g.sys.get('earth')); });
  await wait(page, 2500);
  // Zoom out like the recording: the orbit fills the view.
  await ev(page, () => { const g = window.__space.game; g.camera.scale = g.camera.w / 14e6; g.zoomTarget = null; });
  await wait(page, 500);
  const [x, y] = await ev(page, () => { const g = window.__space.game, e = g.explorer; return [...g.camera.toScreen(e.home, e.px, e.py)]; });
  const steps = [['pointerdown', 1, x, y, 20]];
  for (let i = 1; i <= 6; i++) steps.push(['pointermove', 1, x + i * 40, y - i * 20, 16]);
  steps.push(['pointerup', 1, x + 240, y - 120, 0]);
  await touch(page, steps);
  const v = await ev(page, () => { const o = window.__space.game.explorer.orbitInfo(); return o.speed; });
  assert(v > 1000 && v < 40e3, `thrown at ${(v / 1000).toFixed(1)} km/s, not 299 km/s`);
  // A drag that misses him pans the view, but his buttons stay.
  await touch(page, [['pointerdown', 1, 60, 300, 20], ['pointermove', 1, 90, 340, 16], ['pointermove', 1, 140, 400, 16], ['pointerup', 1, 140, 400, 0]]);
  assert(await page.isVisible('#btn-thrust') && await page.isVisible('#btn-find'), 'controls and Find still there');
  await page.click('#btn-find');
  assert(await ev(page, () => window.__space.game.follow?.type) === 'explorer', 'back on him');
  // Single taps on the planet (or right next to him) never take his buttons away.
  await ev(page, () => { const g = window.__space.game; g.setThrowMode('look'); g.camera.scale = g.camera.w / 30e6; });
  await wait(page, 300);
  const earthAt = await ev(page, () => { const g = window.__space.game; return [...g.camera.toScreen(g.sys.get('earth'), 0, 0)]; });
  await touch(page, [['pointerdown', 1, earthAt[0], earthAt[1], 40], ['pointerup', 1, earthAt[0], earthAt[1], 400]]);
  assert(await page.isVisible('#btn-thrust') && await page.isVisible('#throw-mode'), 'a tap on Earth keeps his controls');
  const me = await ev(page, () => { const g = window.__space.game, e = g.explorer; return [...g.camera.toScreen(e.home, e.px, e.py)]; });
  await touch(page, [['pointerdown', 1, me[0] + 8, me[1], 40], ['pointerup', 1, me[0] + 8, me[1], 400]]);
  assert(await page.isVisible('#btn-thrust'), 'a tap by him keeps his controls');
  assert(await ev(page, () => window.__space.game.follow?.type) === 'explorer', 'and brings the camera to him');
  await ev(page, () => window.__space.game.setThrowMode('throw'));
  // The Astronaut button offers a way back too.
  await ev(page, () => window.__space.game.unfollow());
  await page.click('#nav-astro');
  await page.click('#btn-astro-goto');
  assert(await ev(page, () => window.__space.game.follow?.type) === 'explorer', 'Go to him works');
});

await test('double tap on a planet glides down to its surface and stays there at high warp', async (page) => {
  const tapTwice = (x, y) => ev(page, async ([x, y]) => {
    const el = document.getElementById('overlay'); const r = el.getBoundingClientRect();
    const f = (t) => el.dispatchEvent(new PointerEvent(t, { pointerId: 1, clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerType: 'touch', isPrimary: true }));
    const s = (ms) => new Promise((res) => setTimeout(res, ms));
    f('pointerdown'); await s(40); f('pointerup'); await s(120); f('pointerdown'); await s(40); f('pointerup');
  }, [x, y]);
  const cam = () => ev(page, () => {
    const g = window.__space.game, c = g.camera, e = g.sys.get('earth');
    const [x, y] = c.toWorld(c.w / 2, c.h / 2); const d = Math.hypot(x - e.x, y - e.y);
    return { alt: d - e.radius, span: c.span, phi: Math.atan2(y - e.y, x - e.x) - g.sys.planarAngle(e), fly: !!g.flyTo };
  });
  await ev(page, () => { const g = window.__space.game; g.setWarp(0); g.followBody(g.sys.get('earth'), true); });
  await wait(page, 2500);
  const [ex, ey] = await ev(page, () => { const g = window.__space.game; const p = g.camera.toScreen(g.sys.get('earth'), 0, 0, [0, 0]); return [p[0] + 50, p[1] - 30]; });
  await tapTwice(ex, ey);
  await page.waitForFunction(() => !window.__space.game.flyTo, null, { timeout: 8000 });
  const a = await cam();
  assert(a.alt > -500 && a.alt < 60e3 && a.span < 100e3, `landed near the surface ${JSON.stringify(a)}`);
  await tapTwice(192, 420);
  await page.waitForFunction(() => !window.__space.game.flyTo, null, { timeout: 8000 });
  const b = await cam();
  assert(b.span < a.span / 2 && b.alt < 20e3, `second double tap goes closer ${JSON.stringify(b)}`);
  await page.screenshot({ path: path.join(shots, 'dbl-tap-surface.png') });
  await ev(page, () => window.__space.game.setWarp(3));
  await wait(page, 2500);
  const c = await cam();
  await ev(page, () => window.__space.game.setWarp(0));
  const drift = Math.abs(c.phi - b.phi) * 6.371e6;
  assert(drift < 200 && Math.abs(c.alt - b.alt) < 500, `view stays on the same ground at 1000× (drift ${drift.toFixed(0)} m)`);
});

await test('reentry from orbit: Mach, glowing skin and plasma, and the dive suit lands', async (page) => {
  await ev(page, () => {
    const g = window.__space.game, b = g.sys.get('earth'); g.landOn(b);
    const e = g.explorer; e.suit = 'tough';
    e.orbit(b, 95e3, e.theta); e.vx *= 0.985; e.vy *= 0.985;
    g.followExplorer(true); g.setWarp(1);
  });
  await page.waitForFunction(() => window.__space.game.explorer.heatFlux > 4e5, null, { timeout: 60000 });
  await ev(page, () => window.__space.game.setWarp(0));
  await wait(page, 400);
  const hot = await ev(page, () => { const e = window.__space.game.explorer; return { T: e.skinT, M: e.mach, alt: e.altitude(), hud: document.getElementById('hud').innerText }; });
  assert(hot.M > 15 && hot.T > 700, `hypersonic and hot ${JSON.stringify(hot)}`);
  assert(/Mach/.test(hot.hud) && /Skin/.test(hot.hud), hot.hud);
  await page.screenshot({ path: path.join(shots, 'reentry-plasma.png') });
  await ev(page, () => window.__space.game.setWarp(2));
  await page.waitForFunction(() => window.__space.game.explorer.grounded, null, { timeout: 60000 });
  const end = await ev(page, () => { const e = window.__space.game.explorer; return { alive: e.alive, home: e.home.id }; });
  assert(end.alive && end.home === 'earth', JSON.stringify(end));
});

await test('close up, the ground shows rocks, soil layers, and grass and trees on Earth', async (page) => {
  for (const [id, sc] of [['mars', 40], ['earth', 6]]) {
    await ev(page, (id) => { const g = window.__space.game; g.landOn(g.sys.get(id)); g.setWarp(0);
      const e = g.explorer; let k = 0; while (id === 'earth' && k++ < 3000 && e.groundAt(e.phiB) < 60) e.phiB += 0.002; e.placeOnGround(); }, id);
    await wait(page, 1500);
    await ev(page, (sc) => { const g = window.__space.game; g.zoomTarget = null; g.camera.scale = sc; }, sc);
    await wait(page, 600);
    const n = await ev(page, () => window.__space.game.scene.stats.features);
    assert(n > 3, `${id}: ${n} features drawn`);
    await page.screenshot({ path: path.join(shots, `surface-${id}.png`) });
  }
});

await test('3D models: pick one in Create, tap to put it down, tap it for a size menu (the view stays put)', async (page) => {
  await ev(page, () => {
    const g = window.__space.game, e = g.sys.get('earth');
    g.landOn(e); g.setWarp(0);
    g.explorer.land(e, (2931265 + 80) / e.radius);
    g.followExplorer(true);
  });
  await wait(page, 800);
  await ev(page, () => { const g = window.__space.game; g.zoomTarget = null; g.camera.scale = g.camera.w / 120; });
  await wait(page, 500);
  await page.click('#nav-create');
  await page.click('#tray-tab-models');
  await page.click('[data-template="model:house"]');
  const hint = await page.textContent('#build-hint');
  assert(/House/.test(hint), `hint: ${hint}`);
  const at = await ev(page, () => { const g = window.__space.game, ex = g.explorer; return g.camera.toScreen(null, ex.px + ex.home.x, ex.py + ex.home.y); });
  await page.touchscreen.tap(at[0] - 70, at[1] - 40);
  await wait(page, 300);
  assert(await ev(page, () => window.__space.game.models.length) === 1, 'a house was put down');
  await page.click('#build-done');
  // (It drops and bounces a little, as a toss does in Globe Playground.)
  let m;
  for (let i = 0; i < 40; i++) {
    await wait(page, 250);
    m = await ev(page, () => { const m = window.__space.game.models[0]; return { sc: m.screen, grounded: m.grounded, size: m.size, sub: m.sub, vy: m.vy }; });
    if (m.grounded && Math.abs(m.vy) < 0.01) break;
  }
  assert(m.grounded && m.sc, `it landed on the ground: ${JSON.stringify(m)}`);
  assert(Math.abs(m.size - 9) < 0.01, `real size at this zoom: ${m.size}`);
  const cam0 = await ev(page, () => { const c = window.__space.game.camera; return [c.scale, c.ref?.id, window.__space.game.follow?.type ?? null]; });
  await page.touchscreen.tap(m.sc.x, m.sc.y);
  await wait(page, 300);
  assert(await page.isVisible('#model-menu'), 'the menu opened');
  const box = await page.$eval('#model-menu', (el) => el.getBoundingClientRect().toJSON());
  assert(box.bottom <= m.sc.y + 4, `the menu sits over the model (${box.bottom} vs ${m.sc.y})`);
  assert((await page.$$('#model-menu input')).length === 1, 'just one control: size');
  await ev(page, () => { const i = document.getElementById('mm-size'); i.value = String(Math.log10(27)); i.dispatchEvent(new Event('input')); });
  await wait(page, 800);
  const after = await ev(page, () => { const g = window.__space.game, m = g.models[0]; return { size: m.size, cam: [g.camera.scale, g.camera.ref?.id, g.follow?.type ?? null] }; });
  assert(Math.abs(after.size - 27) < 0.1, `resized to ${after.size}`);
  assert(JSON.stringify(after.cam) === JSON.stringify(cam0), `the camera did not move: ${JSON.stringify(cam0)} → ${JSON.stringify(after.cam)}`);
  await page.screenshot({ path: path.join(shots, 'model-menu.png') });
  await page.click('#mm-close');
  assert(!(await page.$('#model-menu')), 'closed');
  // The size slider re-centres: slide it all the way up, close, tap again, and
  // the thumb is back in the middle (at the new size) so it can grow more.
  const thumb = () => ev(page, () => { const i = document.getElementById('mm-size'); return (+i.value - +i.min) / (+i.max - +i.min); });
  const tapModel = async () => {
    const sc = await ev(page, () => window.__space.game.models[0].screen);
    await page.touchscreen.tap(sc.x, sc.y);
    await wait(page, 300);
  };
  await tapModel();
  assert(Math.abs((await thumb()) - 0.5) < 0.01, `the slider opens in the middle: ${await thumb()}`);
  await ev(page, () => { const i = document.getElementById('mm-size'); i.value = i.max; i.dispatchEvent(new Event('input')); });
  const big = await ev(page, () => window.__space.game.models[0].size);
  assert(Math.abs(big / 2700 - 1) < 0.01, `slid to the end: 100× bigger (${big})`);
  await page.click('#mm-close');
  // (2.7 km tall now: zoom out to see it, as you would.)
  const zoom0 = await ev(page, () => window.__space.game.camera.scale);
  await ev(page, () => { const g = window.__space.game; g.camera.scale = g.camera.w / 12000; g.zoomTarget = null; });
  await wait(page, 600);
  await tapModel();
  // (It starts at the new size, with 100× smaller at the left end; the right end stops at the 200 km limit.)
  const re = await ev(page, () => { const i = document.getElementById('mm-size'), m = window.__space.game.models[0]; return { v: +i.value, min: +i.min, size: Math.log10(m.size) }; });
  assert(Math.abs(re.v - re.size) < 0.002 && Math.abs(re.min - (re.size - 2)) < 0.002, `re-centred on the new size after reopening: ${JSON.stringify(re)}`);
  await ev(page, () => { const i = document.getElementById('mm-size'); i.value = String(Math.log10(27)); i.dispatchEvent(new Event('input')); });
  await page.click('#mm-close');
  await ev(page, (z) => { const g = window.__space.game; g.camera.scale = z; g.zoomTarget = null; }, zoom0);
  await wait(page, 600);
  // Drag it along the ground, then flick it up: it flies, falls and lands again.
  const m0 = await ev(page, () => { const m = window.__space.game.models[0]; return { s: m.s, sc: m.screen }; });
  const [x, y] = [m0.sc.x, m0.sc.y];
  const steps = [['pointerdown', 1, x, y, 20]];
  for (let i = 1; i <= 10; i++) steps.push(['pointermove', 1, x - i * 6, y, 16]);
  await touch(page, steps);
  const mid = await ev(page, () => { const m = window.__space.game.models[0]; return { s: m.s, held: m.held }; });
  assert(mid.held && Math.abs(mid.s - m0.s) > 10, `follows the finger: ${JSON.stringify(mid)} from ${m0.s}`);
  const fl = [];
  for (let i = 1; i <= 6; i++) fl.push(['pointermove', 1, x - 60 + i * 0.5, y - i * 1.2, 16]);
  fl.push(['pointerup', 1, x - 57, y - 7.2, 0]);
  await touch(page, fl);
  const thrown = await ev(page, () => { const m = window.__space.game.models[0]; return { held: m.held, vy: m.vy, vs: m.vs }; });
  assert(!thrown.held && thrown.vy > 3 && thrown.vy < 60, `flicked upward: ${JSON.stringify(thrown)}`);
  assert(!(await page.$('#model-menu')), 'a drag does not open the menu');
  await page.waitForFunction(() => window.__space.game.models[0].grounded, null, { timeout: 12000 }).catch(() => {});
  const landed = await ev(page, () => { const m = window.__space.game.models[0]; return { g: m.grounded, y: m.y, vy: m.vy, vs: m.vs, s: m.s, sub: m.sub, t: window.__space.game.sys.t, w: window.__space.game.warp }; });
  assert(landed.g, `it came down and landed: ${JSON.stringify(landed)}`);
  const cam2 = await ev(page, () => { const c = window.__space.game.camera; return [c.scale, c.ref?.id, window.__space.game.follow?.type ?? null]; });
  assert(JSON.stringify(cam2) === JSON.stringify(cam0), `dragging a model never moves the camera: ${JSON.stringify(cam2)}`);
});

await test('a model thrown hard digs a crater (Globe Playground impact): dust, a message, and the ground goes down', async (page) => {
  await page.click('#nav-view');
  assert(await page.$('#opt-sound'), 'an Impact sounds switch in View');
  await page.keyboard.press('Escape');
  await ev(page, () => {
    const g = window.__space.game, e = g.sys.get('earth');
    for (const s of document.querySelectorAll('.sheet .close, #sheet-close')) s.click?.();
    g.landOn(e); g.setWarp(0);
    g.explorer.land(e, (2931265 + 400) / e.radius);
    g.followExplorer(true);
    g.zoomTarget = null; g.camera.scale = g.camera.w / 200;
  });
  await wait(page, 500);
  const before = await ev(page, () => {
    const g = window.__space.game, ex = g.explorer;
    const [sx, sy] = g.camera.toScreen(ex.home, ex.px, ex.py);
    window.__impact = '';
    g.on((t, d) => { if (t === 'toast' && /impact/.test(d.text)) window.__impact = d.text; });
    const m = g.addModel('house', sx - 90, sy - 150);
    m.scale = 30 / m.meta.size; m.y += 40; m.vy = -45;
    const surf = g.explorer.home;
    return { s: m.s, dents: (surf.dents || []).length };
  });
  let r;
  for (let i = 0; i < 40; i++) {
    await wait(page, 250);
    r = await ev(page, () => { const g = window.__space.game; return { dents: (g.explorer.home.dents || []).length, p: g.impactFx.p.length, toast: window.__impact, shown: document.getElementById('toasts').textContent }; });
    if (r.dents > before.dents && r.p) break;
  }
  assert(r.dents === before.dents + 1, `a crater: ${JSON.stringify(r)}`);
  assert(r.p > 50, 'a dust cloud');
  assert(/House impact: .* TNT · crater \d+ m/.test(r.toast), `impact: ${r.toast}`);
  assert(!r.shown, 'no pop-up (pop-ups were turned off at your request)');
  await page.screenshot({ path: path.join(shots, 'impact-crater.png') });
});

await test('save, reset and load', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.sys.remove(g.sys.get('pluto')); });
  await page.click('#btn-menu');
  await page.click('#save-1');
  page.once('dialog', (d) => d.accept());
  await page.click('#btn-reset');
  const n1 = await ev(page, () => window.__space.game.sys.bodies.length);
  assert(n1 === 20, 'reset');
  await page.click('#btn-menu');
  await page.click('#load-1');
  const n2 = await ev(page, () => window.__space.game.sys.bodies.length);
  assert(n2 === 19, `loaded ${n2}`);
});

await test('zoom buttons at the right middle: tap for a step, hold to keep zooming', async (page) => {
  await ev(page, () => window.__space.game.followExplorer(true));
  await wait(page, 1200);
  const box = (sel) => page.$eval(sel, (e) => e.getBoundingClientRect().toJSON());
  const z = await box('#zoom'), rail = await box('#throw-mode');
  assert(z.right > 330 && z.top > 150 && z.bottom < 600, `on the right, near the middle: ${JSON.stringify(z)}`);
  assert(z.bottom <= rail.top, 'above the Throw / Sling / Look buttons, not over them');
  const scale = () => ev(page, () => window.__space.game.camera.scale);
  const s0 = await scale();
  const zi = await box('#zoom-in');
  await page.touchscreen.tap(zi.x + zi.width / 2, zi.y + zi.height / 2);
  await wait(page, 200);
  const s1 = await scale();
  assert(s1 / s0 > 1.2 && s1 / s0 < 1.6, `a tap zooms in a step: ×${(s1 / s0).toFixed(2)}`);
  // Hold zoom-out with a finger.
  const zo = await box('#zoom-out');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: zo.x + zo.width / 2, y: zo.y + zo.height / 2 }] });
  await wait(page, 1500);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const s2 = await scale();
  assert(s2 / s1 < 0.1, `holding keeps zooming out: ×${(s2 / s1).toExponential(1)}`);
  await wait(page, 400);
  const s3 = await scale();
  assert(Math.abs(s3 / s2 - 1) < 0.01, 'and stops when let go');
  assert(await ev(page, () => window.__space.game.follow?.type) === 'explorer', 'still following the astronaut');
});

await test('landscape layout', async (page) => {
  await wait(page, 1500);
  await assertLayout(page, '#top .btn, #nav .btn, #card .btn, .side-btn');
  await page.screenshot({ path: path.join(shots, '09-landscape.png') });
  await page.click('#nav-create');
  await page.mouse.click(300, 120);
  await page.click('[data-template="gas"]');
  await page.mouse.click(300, 120);
  await wait(page, 300);
  await assertLayout(page, '#top .btn, #build-panel .btn');
  await page.screenshot({ path: path.join(shots, 'b9-landscape-build.png') });
  await page.click('#bp-cancel');
  await page.click('#build-done');
  await ev(page, () => { const g = window.__space.game; g.landOn(g.sys.get('mars')); });
  await wait(page, 2500);
  await assertLayout(page, '#top .btn, #nav .btn, #controls .btn, #throw-mode .btn');
  await page.screenshot({ path: path.join(shots, '10-landscape-mars.png') });
}, { width: 832, height: 384 });

await test('editing a placed (locked) planet: pinch zooms with the editor open, Adjust position follows the finger', async (page) => {
  const cdp = await page.context().newCDPSession(page);
  const span = () => ev(page, () => window.__space.game.camera.span);
  const pinch = async (cx, cy, from, to) => {
    const tp = (d) => [{ x: cx - d / 2, y: cy, id: 1 }, { x: cx + d / 2, y: cy, id: 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(from) });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(from + ((to - from) * i) / 10) }); await wait(page, 16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(page, 400);
  };
  await ev(page, () => { const g = window.__space.game; g.followBody(g.sys.get('sun'), false); g.camera.scale = Math.min(g.camera.w, g.camera.h) / (3.6 * 1.495978707e11); g.zoomTarget = null; g.select(null); });
  await wait(page, 600);
  await page.click('#nav-create');
  await wait(page, 400);
  await page.click('[data-template="gas"]');
  await page.mouse.click(300, 200);
  await page.click('#bp-helper');
  await wait(page, 200);
  await page.click('[data-seg] button[data-value="locked"]');
  await page.click('#oh-ok');
  await page.click('#bp-launch');
  await wait(page, 300);
  await page.click('#build-done');
  await wait(page, 400);
  const gg = () => ev(page, () => { const g = window.__space.game, b = g.sys.bodies.find((x) => x.name === 'Gas giant'); return { rails: !!b.rails, sc: g.camera.toScreen(b, 0, 0) }; });
  assert((await gg()).rails, 'placed on a locked orbit');
  await ev(page, () => { const g = window.__space.game; g.select(g.sys.bodies.find((x) => x.name === 'Gas giant')); });
  await wait(page, 300);
  await page.click('#btn-world');
  await wait(page, 800);
  // Pinch-out with the world editor open zooms the view.
  const s0 = await span();
  await pinch(192, 200, 200, 60);
  const s1 = await span();
  assert(s1 > s0 * 1.5, `zoomed out with the editor open: ${s0} → ${s1}`);
  await page.click('#we-alter');
  await wait(page, 800);
  const s2 = await span();
  await pinch(192, 200, 200, 60);
  assert(await span() > s2 * 1.5, 'zoomed out while altering');
  await wait(page, 600);
  await page.click('text=Adjust position');
  await wait(page, 200);
  const a = await gg();
  assert(!a.rails, 'rails let go while it is being moved');
  await page.mouse.move(a.sc[0], a.sc[1]);
  await page.mouse.down();
  await page.mouse.move(a.sc[0] + 60, a.sc[1] - 80, { steps: 8 });
  await page.mouse.up();
  await wait(page, 300);
  const b = await gg();
  const moved = Math.hypot(b.sc[0] - a.sc[0], b.sc[1] - a.sc[1]);
  assert(Math.abs(moved - 100) < 12, `the planet followed the finger: moved ${moved.toFixed(1)} px of 100`);
  await page.screenshot({ path: path.join(shots, 'b8c-edit-locked-planet.png') });
  await page.click('#bp-launch');
  await wait(page, 300);
  assert((await gg()).rails, 'Apply locks it on its new orbit');
});

await test('orbit helper: the habitable zone and a live temperature that changes as the world moves', async (page) => {
  await ev(page, () => { const g = window.__space.game; g.followBody(g.sys.get('sun'), false); g.camera.scale = Math.min(g.camera.w, g.camera.h) / (3.6 * 1.495978707e11); g.zoomTarget = null; g.select(null); });
  await wait(page, 600);
  await page.click('#nav-create');
  await wait(page, 1200);
  const sunAt = await ev(page, () => { const g = window.__space.game; return g.camera.toScreen(g.sys.get('sun'), 0, 0); });
  const AUpx = await ev(page, () => window.__space.game.camera.scale * 1.495978707e11);
  await page.click('[data-template="earthlike"]');
  await page.mouse.click(sunAt[0] - AUpx * 0.6, sunAt[1] - AUpx * 0.8);
  await page.click('#bp-helper');
  await wait(page, 600);
  const temp = () => ev(page, () => { const e = document.getElementById('temp-badge'); return { shown: !e.classList.contains('hidden'), text: e.innerText.replace(/\n/g, ' '), cls: e.className }; });
  const t1 = await temp();
  assert(t1.shown && /°C/.test(t1.text) && /Habitable zone/.test(t1.text), JSON.stringify(t1));
  assert(await ev(page, () => (window.__space.game.scene.ghost?.hz || []).some((s) => s.id === 'sun')), 'the Sun\'s habitable zone is drawn');
  await page.screenshot({ path: path.join(shots, 'b8d-habitable-zone.png') });
  await page.click('#oh-ok');
  await page.click('text=Adjust position');
  await wait(page, 200);
  const at = await ev(page, () => { const g = window.__space.game, b = window.__space.ui.build.ghost.body; return g.camera.toScreen(b, 0, 0); });
  // The world being edited is lifted above the panel, so the Sun has moved on screen too.
  const sun2 = await ev(page, () => { const g = window.__space.game; return g.camera.toScreen(g.sys.get('sun'), 0, 0); });
  await page.mouse.move(at[0], at[1]);
  await page.mouse.down();
  await page.mouse.move(sun2[0] - AUpx * 0.24, sun2[1] - AUpx * 0.32, { steps: 10 });
  const t2 = await temp();
  await page.mouse.up();
  const c = (t) => parseInt(t.text.replace('−', '-'), 10);
  assert(/Too hot/.test(t2.text) && c(t2) > c(t1) + 40, `hotter near the Sun while dragging: ${t1.text} → ${t2.text}`);
  await page.click('#bp-cancel');
  await wait(page, 200);
  assert(await ev(page, () => document.getElementById('temp-badge').classList.contains('hidden')), 'hidden once done');
});

await test('a model placed in space goes into orbit and stays on it', async (page) => {
  await ev(page, () => { const g = window.__space.game; window.__toasts = []; g.on((t, d) => { if (t === 'toast') window.__toasts.push(d.text); }); });
  await ev(page, () => { const g = window.__space.game, e = g.sys.get('earth'); g.followBody(e, false); g.camera.scale = Math.min(g.camera.w, g.camera.h) / (8 * e.radius); g.zoomTarget = null; g.select(null); });
  await wait(page, 600);
  const r = await ev(page, () => {
    const g = window.__space.game, e = g.sys.get('earth');
    const [sx, sy] = g.camera.toScreen(e, 0, 0);
    const m = g.addModel('satellite', sx + e.radius * 1.6 * g.camera.scale * Math.cos(g.camera.rot), sy - e.radius * 1.6 * g.camera.scale * Math.sin(g.camera.rot));
    return typeof m === 'string' ? m : { space: !!m.space, r: Math.hypot(m.space.x, m.space.y) / e.radius };
  });
  assert(r.space, `placed in space: ${JSON.stringify(r)}`);
  assert(await ev(page, () => (window.__toasts || []).some((t) => /orbit around Earth/.test(t))), 'told it is in orbit');
  const a0 = await ev(page, () => { const m = window.__space.game.models[0]; return Math.atan2(m.space.y, m.space.x); });
  await ev(page, () => { window.__space.game.warpIndex = 3; });
  const rs = [];
  for (let i = 0; i < 4; i++) { await wait(page, 600); rs.push(await ev(page, () => { const g = window.__space.game, m = g.models[0]; return m?.space ? Math.hypot(m.space.x, m.space.y) / g.sys.get('earth').radius : 0; })); }
  const a1 = await ev(page, () => { const m = window.__space.game.models[0]; return Math.atan2(m.space.y, m.space.x); });
  await page.screenshot({ path: path.join(shots, 'b9-satellite-in-orbit.png') });
  assert(rs.every((x) => Math.abs(x - r.r) < r.r * 0.02), `kept its height: ${rs.map((x) => x.toFixed(3))}`);
  assert(Math.abs(a1 - a0) > 0.05, 'it moved round the Earth');
});

await test('a stellar core as big as a world heats it red-hot, and boils it away once it goes critical', async (page) => {
  await ev(page, () => { const g = window.__space.game; window.__toasts = []; g.on((t, d) => { if (t === 'toast') window.__toasts.push(d.text); }); });
  await ev(page, () => { const g = window.__space.game, e = g.sys.get('earth'); g.followBody(e, false); g.camera.scale = Math.min(g.camera.w, g.camera.h) / (14 * e.radius); g.zoomTarget = null; g.select(null); });
  await wait(page, 600);
  const r = await ev(page, () => {
    const g = window.__space.game, e = g.sys.get('earth');
    const [sx, sy] = g.camera.toScreen(e, 0, 0);
    const m = g.addModel('core', sx, sy - e.radius * g.camera.scale);
    if (typeof m === 'string') return m;
    m.scale = 4 * e.radius / m.meta.size; // twice Earth across
    return { size: m.size };
  });
  assert(r.size > 2e7, `a world-sized core: ${JSON.stringify(r)}`);
  await wait(page, 2500);
  const hot = await ev(page, () => window.__space.game.sys.get('earth').scorch);
  assert(hot > 0.3, `the Earth glows: scorch ${hot}`);
  await page.screenshot({ path: path.join(shots, 'b9b-core-heats-world.png') });
  await ev(page, () => { const g = window.__space.game; g.modelFx.starImpact(g.models.find((q) => q.meta.proc === 'core')); });
  const slow = await ev(page, () => window.__space.game.modelFx.stars[0].expand);
  assert(slow > 90, `a big core swells much slower: ${slow} s`);
  await ev(page, () => { const g = window.__space.game; for (let i = 0; i < 220; i++) g.modelFx.step(0.05); });
  await wait(page, 600);
  const st = await ev(page, () => { const g = window.__space.game, st = g.modelFx.stars[0]; return { earth: !!g.sys.get('earth'), anchor: !!st?.anchor, toast: (window.__toasts || []).some((t) => /Earth boiled away/.test(t)) }; });
  await page.screenshot({ path: path.join(shots, 'b9c-world-boiled-away.png') });
  assert(!st.earth && st.anchor && st.toast, `the Earth boiled away inside it: ${JSON.stringify(st)}`);
});

await test('a stellar core over half the Sun\'s size ignites when it touches it, and eats it once bigger', async (page) => {
  await ev(page, () => { const g = window.__space.game; window.__toasts = []; g.on((t, d) => { if (t === 'toast') window.__toasts.push(d.text); }); });
  await ev(page, () => { const g = window.__space.game, S = g.sys.get('sun'); g.followBody(S, false); g.camera.scale = Math.min(g.camera.w, g.camera.h) / (14 * S.radius); g.zoomTarget = null; g.select(null); });
  await wait(page, 600);
  const r = await ev(page, () => {
    const g = window.__space.game, S = g.sys.get('sun');
    const [sx, sy] = g.camera.toScreen(S, 0, 0);
    const m = g.addModel('core', sx + 3.2 * S.radius * g.camera.scale, sy);
    if (typeof m === 'string') return m;
    m.scale = (1.2 * S.radius) / m.meta.size; // 1.2 Suns across: 0.6 of its radius
    m.space.vx = 0; m.space.vy = 0; // let it fall straight in
    return { space: !!m.space };
  });
  assert(r.space, JSON.stringify(r));
  await ev(page, () => { window.__space.game.warpIndex = 3; });
  let lit = false;
  for (let i = 0; i < 40 && !lit; i++) { await wait(page, 250); lit = await ev(page, () => window.__space.game.modelFx.stars.length > 0); }
  await ev(page, () => { window.__space.game.warpIndex = 0; });
  assert(lit, 'it went critical on touching the Sun (not burned up)');
  assert(await ev(page, () => window.__toasts.some((t) => /touched Sun/.test(t)) && !window.__toasts.some((t) => /vaporized in Sun/.test(t))), 'told so');
  // While smaller than the Sun it leaves it alone; once bigger it eats it, slowly.
  const R0 = await ev(page, () => window.__space.game.sys.get('sun').radius);
  await ev(page, () => { const g = window.__space.game; for (let i = 0; i < 400; i++) g.modelFx.step(0.05); });
  await wait(page, 400);
  await page.screenshot({ path: path.join(shots, 'b9d-core-eats-sun.png') });
  const mid = await ev(page, () => { const S = window.__space.game.sys.get('sun'); return S ? S.radius : 0; });
  assert(mid > 0 && mid < R0 * 0.99, `the Sun is being eaten: ${mid / R0}`);
  await ev(page, () => { const g = window.__space.game; for (let i = 0; i < 4000 && g.sys.get('sun'); i++) g.modelFx.step(0.05); });
  assert(await ev(page, () => !window.__space.game.sys.get('sun') && window.__toasts.some((t) => /Sun was eaten/.test(t))), 'the Sun is gone');
});

await test('View → Light mode: fewer pixels and 30 frames a second, kept for next time', async (page) => {
  const px = () => ev(page, () => document.getElementById('overlay').width);
  const w0 = await px();
  await page.click('#nav-view');
  await wait(page, 400);
  await page.click('label:has(#opt-lite)');
  await wait(page, 400);
  const w1 = await px();
  assert(w1 < w0, `fewer pixels: ${w0} → ${w1}`);
  const fps = await ev(page, () => new Promise((res) => { const g = window.__space.game, fr = g.frame; let n = 0; g.frame = function (dt) { n++; return fr.call(this, dt); }; setTimeout(() => { g.frame = fr; res(n); }, 1000); }));
  assert(await ev(page, () => window.__space.game.lite && localStorage.getItem('solarspace.lite') === '1'), 'remembered');
  await page.click('label:has(#opt-lite)');
  await wait(page, 300);
  assert(await px() === w0, 'back to full detail');
  assert(fps > 0 && fps <= 40, `about 30 frames a second: ${fps}`);
}, { width: 384, height: 832 }, 3);

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
