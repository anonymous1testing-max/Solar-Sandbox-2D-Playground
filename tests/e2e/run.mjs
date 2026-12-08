// Solar Sandbox 2D — end-to-end tests in a real browser (Playwright + Chromium),
// emulating a Samsung Galaxy S23+ (384x832 CSS px, DPR 2.8125, touch).
//
//   npm run test:e2e
//
// Drives the actual UI with touch events, checks the app state through
// window.solarSandbox, and writes screenshots to test-results/.

import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import { parse } from '../../src/io/format.js';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(path.join(process.env.NODE_PATH || '/usr/lib/node_modules', 'playwright'));
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const url = pathToFileURL(path.join(root, 'dist/index.html')).href;
const out = path.join(root, 'test-results');

const S23_PLUS = {
  viewport: { width: 384, height: 832 },
  deviceScaleFactor: 2.8125,
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S916B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
};

const results = [];
async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    results.push({ name, ok: false, error: e });
    console.log(`  ✘ ${name}\n      ${e.stack?.split('\n').slice(0, 3).join('\n      ')}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

// ---------------------------------------------------------------- touch helpers (CDP)
async function touch(cdp, type, points) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i, radiusX: 4, radiusY: 4, force: 1 })),
  });
}

async function tapAt(cdp, x, y) {
  await touch(cdp, 'touchStart', [{ x, y }]);
  await touch(cdp, 'touchEnd', []);
}

async function drag(cdp, page, from, to, steps = 8) {
  await touch(cdp, 'touchStart', [from]);
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, 'touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
    await page.waitForTimeout(16);
  }
  await touch(cdp, 'touchEnd', []);
}

async function pinch(cdp, page, center, d0, d1, steps = 8) {
  const pts = (d) => [{ x: center.x - d / 2, y: center.y, id: 1 }, { x: center.x + d / 2, y: center.y, id: 2 }];
  await touch(cdp, 'touchStart', pts(d0));
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, 'touchMove', pts(d0 + ((d1 - d0) * i) / steps));
    await page.waitForTimeout(16);
  }
  await touch(cdp, 'touchEnd', []);
}

const app = (page, fn, arg) => page.evaluate(fn, arg);
// Visible floating buttons and the title must not overlap each other or leave the screen.
async function assertNoOverlap(page, what) {
  const rects = await page.evaluate(() => [...document.querySelectorAll('.float-btn, #title')]
    .filter((el) => el.offsetParent !== null)
    .map((el) => ({ id: el.id, ...el.getBoundingClientRect().toJSON() })));
  const { w, h } = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  for (const r of rects) assert(r.left >= -1 && r.top >= -1 && r.right <= w + 1 && r.bottom <= h + 1, `${what}: ${r.id} off screen`);
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    const hit = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    assert(!hit, `${what}: ${a.id} overlaps ${b.id}`);
  }
}
// Start a test with the play button, or go back to building with the toolbox.
async function toggleTest(page) {
  const building = await page.evaluate(() => window.solarSandbox.mode === 'build');
  await page.tap(building ? '#btn-run' : '#btn-tools');
}
const worldToScreen = (page, x, y) => app(page, ([x, y]) => window.solarSandbox.camera.worldToScreen(x, y), [x, y]);

async function main() {
  await mkdir(out, { recursive: true });
  const browser = await playwright.chromium.launch();
  const context = await browser.newContext({ ...S23_PLUS, acceptDownloads: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => !!window.solarSandbox);
  await page.waitForTimeout(400);

  console.log('Solar Sandbox 2D — e2e on Galaxy S23+ viewport');

  await test('boots with the example rover and a high-DPI canvas', async () => {
    const s = await app(page, () => ({ parts: window.solarSandbox.contraption.parts.length, w: document.getElementById('view').width, mode: window.solarSandbox.mode }));
    assert(s.parts === 4, `expected rover (4 parts), got ${s.parts}`);
    assert(s.w === Math.round(384 * 2.5), `canvas backing width ${s.w}`);
    assert(s.mode === 'build');
    await page.screenshot({ path: path.join(out, '01-boot.png') });
  });

  await test('fresh sandbox, place a beam with palette + tap', async () => {
    await app(page, () => window.solarSandbox.newSandbox('meadow'));
    await page.tap('.tool[data-tool="part:beam"]');
    const p = await worldToScreen(page, 0, 3);
    await tapAt(cdp, p.x, p.y);
    await page.waitForTimeout(100);
    const s = await app(page, () => ({ parts: window.solarSandbox.contraption.parts.map((p) => ({ ...p })), sheet: !document.getElementById('sheet').hidden }));
    assert(s.parts.length === 1 && s.parts[0].type === 'beam', 'beam placed');
    assert(Math.abs(s.parts[0].x) < 0.15 && Math.abs(s.parts[0].y - 3) < 0.15, `beam at tap point (${s.parts[0].x}, ${s.parts[0].y})`);
    assert(s.sheet, 'property sheet opens for the new part');
    await page.waitForTimeout(400);
    const angle = await app(page, () => window.solarSandbox.contraption.parts[0].angle);
    assert(angle === 0, `no ghost click on the sheet (angle ${angle})`);
  });

  await test('drag moves the part (snapped to 10 cm)', async () => {
    const before = await app(page, () => ({ ...window.solarSandbox.contraption.parts[0] }));
    const from = await worldToScreen(page, before.x, before.y);
    await drag(cdp, page, from, { x: from.x + 80, y: from.y - 40 });
    const after = await app(page, () => ({ ...window.solarSandbox.contraption.parts[0], zoom: window.solarSandbox.camera.zoom }));
    const dx = after.x - before.x, dy = after.y - before.y;
    assert(Math.abs(dx - 80 / after.zoom) < 0.12, `dx ${dx}`);
    assert(Math.abs(dy - 40 / after.zoom) < 0.12, `dy ${dy}`);
    assert(Math.abs(after.x * 10 - Math.round(after.x * 10)) < 1e-6, 'x snapped');
  });

  await test('rotate handle turns the part in 15° steps', async () => {
    const handle = await app(page, () => window.solarSandbox.editor.handles().find((h) => h.kind === 'rotate'));
    assert(handle, 'rotate handle exists');
    const part = await app(page, () => ({ ...window.solarSandbox.contraption.parts[0] }));
    const c = await worldToScreen(page, part.x, part.y);
    // drag the handle from 12 o'clock to 9 o'clock => +90°
    await drag(cdp, page, { x: handle.x, y: handle.y }, { x: c.x - (c.y - handle.y), y: c.y }, 12);
    const a = await app(page, () => window.solarSandbox.contraption.parts[0].angle);
    assert(Math.abs(a - Math.PI / 2) < 0.01, `angle ${a}`);
  });

  await test('resize handle and sheet slider change size; undo/redo work', async () => {
    await app(page, () => window.solarSandbox.undo()); // undo rotation
    const w0 = await app(page, () => window.solarSandbox.contraption.parts[0].w);
    const handle = await app(page, () => window.solarSandbox.editor.handles().find((h) => h.axis === 'w'));
    await drag(cdp, page, { x: handle.x, y: handle.y }, { x: handle.x + 40, y: handle.y });
    const w1 = await app(page, () => window.solarSandbox.contraption.parts[0].w);
    assert(w1 > w0 + 0.5, `handle resize ${w0} -> ${w1}`);
    await page.evaluate(() => {
      const input = document.querySelector('#sheet input[type=range]');
      input.value = '5';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('change'));
    });
    assert((await app(page, () => window.solarSandbox.contraption.parts[0].w)) === 5, 'slider set length to 5');
    await page.tap('#btn-undo');
    assert(Math.abs((await app(page, () => window.solarSandbox.contraption.parts[0].w)) - w1) < 1e-6, 'undo slider');
    await page.tap('#btn-redo');
    assert((await app(page, () => window.solarSandbox.contraption.parts[0].w)) === 5, 'redo slider');
  });

  await test('material chips change the material', async () => {
    await page.tap('#sheet .chip[aria-label="Steel"]');
    assert((await app(page, () => window.solarSandbox.contraption.parts[0].material)) === 'steel');
  });

  await test('build a car: wheels + motors via the Connect tab', async () => {
    const beam = await app(page, () => ({ ...window.solarSandbox.contraption.parts[0] }));
    await page.tap('.tool[data-tool="select"]');
    for (const dx of [-1.8, 1.8]) {
      await page.tap('.tool[data-tool="part:wheel"]');
      const p = await worldToScreen(page, beam.x + dx, beam.y - 0.1);
      await tapAt(cdp, p.x, p.y);
      await page.waitForTimeout(50);
    }
    await page.tap('.tab[data-tab="connect"]');
    await page.tap('.tool[data-tool="joint:motor"]');
    const wheels = await app(page, () => window.solarSandbox.contraption.parts.filter((p) => p.type === 'wheel').map((p) => ({ ...p })));
    assert(wheels.length === 2, 'two wheels');
    for (const w of wheels) {
      const p = await worldToScreen(page, w.x + 0.05, w.y + 0.05);
      await tapAt(cdp, p.x, p.y);
      await page.waitForTimeout(50);
    }
    const joints = await app(page, () => window.solarSandbox.contraption.joints.map((j) => ({ ...j })));
    assert(joints.length === 2 && joints.every((j) => j.type === 'motor'), `motors: ${JSON.stringify(joints)}`);
    assert(joints.every((j) => wheels.some((w) => w.id === j.b) && j.a === beam.id), 'wheel is the rotor, beam the body');
    await page.tap('#toolhint button');
    await page.screenshot({ path: path.join(out, '02-car-built.png') });
  });

  await test('rope needs two taps and pins to the background', async () => {
    const beam = await app(page, () => ({ ...window.solarSandbox.contraption.parts.find((p) => p.type === 'beam') }));
    await page.tap('.tool[data-tool="joint:rope"]');
    const a = await worldToScreen(page, beam.x, beam.y + 4);
    const b = await worldToScreen(page, beam.x, beam.y);
    await tapAt(cdp, a.x, a.y);
    await page.waitForTimeout(50);
    assert(await app(page, () => !!window.solarSandbox.editor.pending), 'first end pending');
    await tapAt(cdp, b.x, b.y);
    const rope = await app(page, () => window.solarSandbox.contraption.joints.find((j) => j.type === 'rope'));
    assert(rope && rope.a === null && rope.b === beam.id, 'rope from background to beam');
    assert(Math.abs(rope.length - 4) < 0.15, `rope length ${rope.length}`);
    // delete it again through the sheet
    await page.tap('#sheet .act.danger');
    assert(await app(page, () => !window.solarSandbox.contraption.joints.some((j) => j.type === 'rope')), 'rope deleted');
    await page.tap('#toolhint button');
  });

  await test('pinch zooms and one-finger drag on empty space pans', async () => {
    const z0 = await app(page, () => window.solarSandbox.camera.zoom);
    await pinch(cdp, page, { x: 192, y: 300 }, 100, 220);
    const z1 = await app(page, () => window.solarSandbox.camera.zoom);
    assert(z1 > z0 * 1.8, `zoom ${z0} -> ${z1}`);
    await pinch(cdp, page, { x: 192, y: 300 }, 220, 100);
    const cx0 = await app(page, () => window.solarSandbox.camera.x);
    await drag(cdp, page, { x: 60, y: 160 }, { x: 160, y: 160 });
    const cx1 = await app(page, () => window.solarSandbox.camera.x);
    assert(cx1 < cx0 - 0.5, `panned ${cx0} -> ${cx1}`);
    await app(page, () => window.solarSandbox.fitView());
  });

  await test('test mode: the car drives with the on-screen pad and Edit restores it', async () => {
    const design = await app(page, () => JSON.stringify(window.solarSandbox.contraption.toJSON()));
    await toggleTest(page);
    assert(await app(page, () => window.solarSandbox.mode === 'test'), 'in test mode');
    assert((await page.locator('.pad-btn').count()) === 2, 'pad shows ◀ ▶ for control 1');
    await page.waitForTimeout(600); // settle
    const x0 = await app(page, () => window.solarSandbox.sim.contraptionCenter().x);
    const btn = await page.locator('.pad-btn').nth(1).boundingBox();
    await touch(cdp, 'touchStart', [{ x: btn.x + btn.width / 2, y: btn.y + btn.height / 2 }]);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(out, '03-driving.png') });
    await touch(cdp, 'touchEnd', []);
    const x1 = await app(page, () => window.solarSandbox.sim.contraptionCenter().x);
    assert(x1 > x0 + 3, `car drove ${x0} -> ${x1}`);
    await toggleTest(page);
    assert(await app(page, () => window.solarSandbox.mode === 'build'));
    assert(design === (await app(page, () => JSON.stringify(window.solarSandbox.contraption.toJSON()))), 'design unchanged after test');
  });

  await test('drag parts with a finger during a test', async () => {
    await toggleTest(page);
    await app(page, () => window.solarSandbox.setFollow(false));
    await page.waitForTimeout(2000); // let the car land and settle
    const beam = await app(page, () => { const s = window.solarSandbox.sim; const id = s.contraption.parts.find((p) => p.type === 'beam').id; return s.partPose(id); });
    const p = await worldToScreen(page, beam.x, beam.y);
    await touch(cdp, 'touchStart', [{ x: p.x, y: p.y }]);
    for (let i = 1; i <= 10; i++) { await touch(cdp, 'touchMove', [{ x: p.x, y: p.y - i * 15 }]); await page.waitForTimeout(30); }
    await page.waitForTimeout(300);
    const lifted = await app(page, () => { const s = window.solarSandbox.sim; const id = s.contraption.parts.find((p) => p.type === 'beam').id; return s.partPose(id).y; });
    await touch(cdp, 'touchEnd', []);
    assert(lifted > beam.y + 1.5, `beam lifted ${beam.y} -> ${lifted}`);
    await toggleTest(page);
  });

  await test('save, list and reload a creation', async () => {
    await page.tap('#btn-menu');
    await page.tap('[data-menu="save"]');
    await page.fill('#modal input.text-input', 'E2E Car');
    await page.tap('[data-action="confirm-save"]');
    const saves = await app(page, () => window.solarSandbox.storage.listSaves());
    assert(saves.length === 1 && saves[0].name === 'E2E Car', 'saved');
    assert(saves[0].thumb && saves[0].thumb.startsWith('data:image/jpeg'), 'thumbnail stored');
    await app(page, () => window.solarSandbox.newSandbox('moon'));
    assert(await app(page, () => window.solarSandbox.contraption.parts.length === 0));
    await page.tap('#btn-menu');
    await page.tap('[data-menu="saves"]');
    await page.screenshot({ path: path.join(out, '04-saves.png') });
    await page.tap('#modal .row');
    const s = await app(page, () => ({ n: window.solarSandbox.contraption.parts.length, name: window.solarSandbox.meta.name, env: window.solarSandbox.meta.environment }));
    assert(s.n === 3 && s.name === 'E2E Car' && s.env === 'meadow', JSON.stringify(s));
  });

  let exported = '';
  await test('export downloads a valid .solarbox file', async () => {
    await page.tap('#btn-menu');
    await page.tap('[data-menu="file"]');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.tap('#modal .menu-btn >> nth=0'),
    ]);
    assert(download.suggestedFilename() === 'e2e-car.solarbox', download.suggestedFilename());
    exported = await readFile(await download.path(), 'utf8');
    const { contraption, meta } = parse(exported);
    assert(contraption.parts.length === 3 && contraption.joints.length === 2 && meta.name === 'E2E Car');
    await page.tap('#modal header .icon-btn');
  });

  await test('import pasted file text', async () => {
    await app(page, () => window.solarSandbox.newSandbox('mars'));
    await page.tap('#btn-menu');
    await page.tap('[data-menu="file"]');
    await page.fill('#modal textarea', exported);
    await page.tap('#modal .menu-btn >> nth=3');
    assert(await app(page, () => window.solarSandbox.contraption.parts.length === 3), 'imported');
    assert(await app(page, () => document.getElementById('modal').hidden), 'modal closed');
    await page.tap('#btn-menu');
    await page.tap('[data-menu="file"]');
    await page.fill('#modal textarea', '{"not":"a contraption"}');
    await page.tap('#modal .menu-btn >> nth=3');
    assert(await app(page, () => !document.getElementById('modal').hidden), 'bad import keeps modal open');
    assert((await page.textContent('#toast')).includes('not a Solar Sandbox'), 'friendly error');
    await page.tap('#modal header .icon-btn');
  });

  await test('deleting a save takes two taps (no native dialogs)', async () => {
    await page.tap('#btn-menu');
    await page.tap('[data-menu="saves"]');
    const del = '#modal .row .mini.danger';
    await page.tap(del);
    assert(await app(page, () => window.solarSandbox.storage.listSaves().length === 1), 'first tap only arms');
    assert((await page.textContent(del)) === 'Delete?', 'button asks for confirmation');
    await page.tap(del);
    assert(await app(page, () => window.solarSandbox.storage.listSaves().length === 0), 'second tap deletes');
    assert((await page.textContent('#modal')).includes('Nothing saved yet'), 'empty list shown');
    await page.tap('#modal header .icon-btn');
  });

  await test('challenge: rules block invalid builds, a valid one wins', async () => {
    await page.tap('#btn-menu');
    await page.tap('[data-menu="challenges"]');
    await page.screenshot({ path: path.join(out, '05-challenges.png') });
    await page.tap('[data-challenge="first-drive"]');
    assert(await app(page, () => window.solarSandbox.challenge?.id === 'first-drive'));
    await toggleTest(page);
    assert(await app(page, () => window.solarSandbox.mode === 'build'), 'empty build refused');
    // build the rover design inside the challenge, plus one part that breaks a rule
    await app(page, () => {
      const a = window.solarSandbox;
      const before = a.contraption.toJSON();
      const body = a.contraption.addPart('beam', 0, 1.05, { w: 3.2, h: 0.3 });
      const w1 = a.contraption.addPart('wheel', -1.2, 0.55, { r: 0.55 });
      const w2 = a.contraption.addPart('wheel', 1.2, 0.55, { r: 0.55 });
      a.contraption.addJoint('motor', body.id, w1.id, { x: -1.2, y: 0.55 }, { speed: 10, torque: 60, idle: 'free' });
      a.contraption.addJoint('motor', body.id, w2.id, { x: 1.2, y: 0.55 }, { speed: 10, torque: 60, idle: 'free' });
      a.contraption.addPart('block', 30, 1); // outside the build zone
      a.commit(before);
    });
    await toggleTest(page);
    assert(await app(page, () => window.solarSandbox.mode === 'build' && window.solarSandbox.invalidParts.size === 1), 'out-of-zone part flagged');
    await page.screenshot({ path: path.join(out, '06-rule-violation.png') });
    await app(page, () => { const a = window.solarSandbox; const before = a.contraption.toJSON(); a.contraption.removeParts([a.contraption.parts[3].id]); a.commit(before); });
    await toggleTest(page);
    assert(await app(page, () => window.solarSandbox.mode === 'test'), 'valid build runs');
    await page.keyboard.down('ArrowRight');
    await page.waitForFunction(() => window.solarSandbox.goal?.status === 'success', null, { timeout: 30000 });
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(300);
    assert(!(await page.locator('#result').isHidden()), 'result card shown');
    await page.screenshot({ path: path.join(out, '07-challenge-complete.png') });
    assert(await app(page, () => window.solarSandbox.storage.isComplete('first-drive')), 'progress stored');
  });

  await test('examples load and run in every environment without errors', async () => {
    const ids = await app(page, () => ['rover', 'buggy', 'bridge', 'hopper', 'crane', 'chain', 'walker']);
    for (const id of ids) {
      await app(page, (i) => window.solarSandbox.loadExample(i), id);
      await toggleTest(page);
      await page.keyboard.down('ArrowRight');
      await page.keyboard.down('ArrowUp');
      await page.waitForTimeout(700);
      await page.keyboard.up('ArrowRight');
      await page.keyboard.up('ArrowUp');
      if (id === 'chain' || id === 'hopper' || id === 'bridge') await page.screenshot({ path: path.join(out, `08-example-${id}.png`) });
      assert(await app(page, () => window.solarSandbox.sim.isFinite()), `${id} finite`);
      await toggleTest(page);
    }
  });

  await test('frame rate stays smooth with the 40-link chain example', async () => {
    await app(page, () => window.solarSandbox.loadExample('chain'));
    await toggleTest(page);
    const fps = await page.evaluate(() => new Promise((resolve) => {
      let n = 0;
      const t0 = performance.now();
      const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else resolve(n / ((performance.now() - t0) / 1000)); };
      requestAnimationFrame(tick);
    }));
    console.log(`      (headless CPU fps: ${fps.toFixed(1)})`);
    assert(fps > 25, `fps ${fps}`);
    await toggleTest(page);
  });

  await test('landscape layout fits (832x384)', async () => {
    await page.setViewportSize({ width: 832, height: 384 });
    await page.waitForTimeout(200);
    await app(page, () => window.solarSandbox.loadExample('buggy'));
    await page.tap('.tool[data-tool="select"]');
    const id = await app(page, () => window.solarSandbox.contraption.parts[0].id);
    await app(page, (i) => window.solarSandbox.editor.select([i]), id);
    await page.waitForTimeout(100);
    const boxes = await page.evaluate(() => ['topbar', 'palette', 'sheet'].map((id) => document.getElementById(id).getBoundingClientRect().toJSON()));
    for (const b of boxes) assert(b.bottom <= 384 + 1 && b.right <= 832 + 1, `inside viewport ${JSON.stringify(b)}`);
    assert(boxes[2].bottom <= boxes[1].top + 1, 'sheet sits above the palette');
    await assertNoOverlap(page, 'landscape build');
    await page.screenshot({ path: path.join(out, '09-landscape.png') });
    await toggleTest(page);
    await page.waitForTimeout(300);
    await assertNoOverlap(page, 'landscape test');
    await page.screenshot({ path: path.join(out, '09b-landscape-test.png') });
    await toggleTest(page);
    await page.setViewportSize({ width: 384, height: 832 });
    await page.waitForTimeout(150);
    await assertNoOverlap(page, 'portrait build');
  });

  await test('portrait property sheet + menu screenshots', async () => {
    await page.waitForTimeout(150);
    await app(page, () => window.solarSandbox.fitView());
    await page.screenshot({ path: path.join(out, '10-sheet.png') });
    await app(page, (i) => window.solarSandbox.editor.select([], window.solarSandbox.contraption.joints.find((j) => j.type === 'axle').id));
    await page.screenshot({ path: path.join(out, '11-axle-sheet.png') });
    await page.tap('#btn-menu');
    await page.screenshot({ path: path.join(out, '12-menu.png') });
    await page.tap('#modal header .icon-btn');
  });

  await test('autosave restores the scene after a reload', async () => {
    await app(page, () => window.solarSandbox.autosaveNow());
    await page.reload();
    await page.waitForFunction(() => !!window.solarSandbox);
    const s = await app(page, () => ({ name: window.solarSandbox.meta.name, n: window.solarSandbox.contraption.parts.length }));
    assert(s.name === 'Shock Buggy' && s.n === 5, JSON.stringify(s));
  });

  await test('sketch toolbar: play/pause, toolbox tray toggle, Sketchbook world', async () => {
    await app(page, () => window.solarSandbox.newSandbox());
    assert(await app(page, () => window.solarSandbox.meta.environment === 'sketchbook'), 'new sandboxes open in the Sketchbook');
    await app(page, () => window.solarSandbox.loadExample('rover'));
    await app(page, () => window.solarSandbox.setEnvironment('sketchbook'));
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(out, '13-sketchbook.png') });
    // Toolbox hides and shows the parts tray while building.
    await page.tap('#btn-tools');
    assert(await app(page, () => document.getElementById('palette').hidden), 'tray hidden');
    await page.tap('#btn-tools');
    assert(await app(page, () => !document.getElementById('palette').hidden), 'tray shown again');
    // Play starts a test; the same button then pauses and resumes it.
    await page.tap('#btn-run');
    assert(await app(page, () => window.solarSandbox.mode === 'test'), 'test started');
    assert((await page.getAttribute('#btn-run', 'aria-label')) === 'Pause');
    await page.tap('#btn-run');
    assert(await app(page, () => window.solarSandbox.paused), 'paused');
    const t0 = await app(page, () => window.solarSandbox.sim.time);
    await page.waitForTimeout(300);
    assert((await app(page, () => window.solarSandbox.sim.time)) === t0, 'time frozen while paused');
    assert((await page.getAttribute('#btn-run', 'aria-label')) === 'Resume');
    await page.tap('#btn-run');
    await page.waitForTimeout(300);
    assert((await app(page, () => window.solarSandbox.sim.time)) > t0, 'resumed');
    await page.screenshot({ path: path.join(out, '14-sketchbook-test.png') });
    // During a test the toolbox goes back to building.
    await page.tap('#btn-tools');
    assert(await app(page, () => window.solarSandbox.mode === 'build'), 'back to building');
  });

  await test('no console errors', async () => {
    assert(errors.length === 0, errors.join('\n'));
  });

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} e2e tests passed. Screenshots in test-results/`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
