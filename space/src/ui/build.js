// Solar Sandbox: Space — build mode: make worlds, place them, set them in orbit.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Create opens a tray of real-looking worlds along the bottom. Pick one and
// tap anywhere: a preview of it appears there, standing still (no orbit is
// set for you), and the time stops while you edit it in the creation panel:
// type, mass, radius, starting speed, position and direction. The Orbit
// helper works out a stable orbit (circular or eccentric, prograde or
// retrograde, around one body or a binary pair) and draws it at once; once
// used, it is applied to every world you place after that. Launch! adds the
// world to the simulation. Any planet can also be dragged to a new place:
// let go and it is put in orbit around whatever it was dropped beside.
//
// Two round buttons sit at mid-height while a world is selected: the globe
// on the left opens its world editor (air, clouds, oceans, terrain, rings,
// uploaded surface pictures, axis, flattening, star colour); the sliders on
// the right drop down a list of the same edits, one tap each.

import { h, btn, seg, slider } from './dom.js';
import { ICONS } from './icons.js';
import { TEMPLATES, SOLAR_SYSTEM, GROUPS } from '../data/bodies.js';
import {
  designFromTemplate, designFromReal, designFromBody, specFromDesign, massUnit, massRange, radiusRange,
  starColorOf, climate,
} from '../data/design.js';
import { makeBody } from '../physics/system.js';
import { helperOrbit, centreOf, lockOrbit, setTidalLock, elementsOf } from '../physics/orbits.js';
import { thumbsLater } from '../render/thumbs.js';
import { MODELS, MODEL_GROUPS } from '../world/models.js';
import { modelThumb } from '../render/models.js';
import { clamp, TAU, HOUR, fmtDuration, fmtDistance } from '../core/units.js';

const TRAY_GROUPS = [['planet', 'Planets'], ['small', 'Moons & small worlds'], ['giant', 'Giants'], ['star', 'Stars']];

function trim(v, d = 3) {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1000) return Math.round(v).toLocaleString('en-US');
  if (a >= 100) return v.toFixed(Math.max(0, d - 3));
  if (a >= 1) return v.toFixed(Math.max(0, d - 1));
  return +v.toPrecision(d) + '';
}

function fmtKms(v) {
  const k = v / 1000;
  return `${k < 10 ? k.toFixed(3) : k < 100 ? k.toFixed(2) : k.toFixed(1)} km/s`;
}

const AIR_COLORS = [null, '#5a96ff', '#ffd68c', '#f0966e', '#ffb35c', '#9cf0e6', '#c8a0ff', '#ffffff'];
const COLORS = ['#3f6fb5', '#4f8a6b', '#c9824a', '#c1440e', '#d9e6ef', '#9c9389', '#d9a066', '#5fb6d9', '#e6c26a', '#ff7a45', '#b48ce0', '#e85a8a', '#6b5a4e', '#2a2f3a'];
const RING_COLORS = ['#d8c9a3', '#c9c3b8', '#a8927a', '#e8e4dc', '#9fb8c8', '#c89a7a'];

/** What changes a world's map (so it must be generated again). */
function visualKey(b) {
  return JSON.stringify([b.kind, b.color, b.look, b.ocean, b.cloudCover, b.clouds, b.texture, b.relief, b.craters, b.kind === 'star' ? b.temp?.day : 0]);
}

export class Build {
  constructor(ui) {
    this.ui = ui;
    this.game = ui.game;
    this.active = false; // the tray is out
    this.pick = null; // template toggled on in the tray
    this.ghost = null; // the world being placed or altered
    this.memory = null; // last orbit-helper settings, re-used for new worlds
    this.make();
  }

  // ---- DOM ------------------------------------------------------------

  make() {
    const ui = this.ui;
    this.tray = h('div', { id: 'build-tray', class: 'panel hidden', role: 'toolbar', 'aria-label': 'Worlds to place' });
    this.hint = h('div', { id: 'build-hint', class: 'hidden' });
    this.panel = h('div', { id: 'build-panel', class: 'panel hidden', role: 'dialog', 'aria-label': 'New world' });
    this.helperEl = h('div', { id: 'orbit-helper', class: 'panel hidden', role: 'dialog', 'aria-label': 'Orbit helper' });
    this.worldBtn = h('button', { id: 'btn-world', class: 'side-btn hidden', type: 'button', 'aria-label': 'World editor', html: ICONS.globe, onclick: () => this.openEditor() });
    this.editBtn = h('button', { id: 'btn-edit', class: 'side-btn hidden', type: 'button', 'aria-label': 'Edit list', html: ICONS.sliders, onclick: () => this.toggleMenu() });
    this.menu = h('div', { id: 'edit-menu', class: 'panel hidden', role: 'menu' });
    ui.root.append(this.tray, this.hint, this.panel, this.helperEl, this.worldBtn, this.editBtn, this.menu);
    this.renderTray();
  }

  renderTray() {
    const items = h('div', { class: 'tray-scroll' });
    for (const [gid, label] of TRAY_GROUPS) {
      const list = TEMPLATES.filter((t) => t.group === gid);
      if (!list.length) continue;
      items.append(h('div', { class: 'tray-sep', 'aria-hidden': 'true', title: label }));
      for (const t of list) {
        const pic = h('span', { class: 'pic', style: `background:radial-gradient(circle at 35% 35%, ${t.color}, #000 75%)` });
        items.append(h('button', {
          type: 'button', class: `tray-item ${this.pick === t.id ? 'on' : ''}`, 'data-template': t.id, 'aria-pressed': String(this.pick === t.id),
          'aria-label': t.label, onclick: () => this.toggle(t.id),
        }, pic, h('span', { class: 'name' }, t.tray)));
      }
    }
    // 3D models, to stand on the ground or float on the sea.
    for (const [gid, label] of MODEL_GROUPS) {
      const list = MODELS.filter((m) => m.group === gid);
      if (!list.length) continue;
      items.append(h('div', { class: 'tray-sep', 'aria-hidden': 'true', title: label }));
      for (const m of list) {
        const key = `model:${m.id}`;
        items.append(h('button', {
          type: 'button', class: `tray-item model ${this.pick === key ? 'on' : ''}`, 'data-template': key, 'aria-pressed': String(this.pick === key),
          'aria-label': `${m.name} (3D model)`, onclick: () => this.toggle(key),
        }, h('span', { class: 'pic' }), h('span', { class: 'name' }, m.name)));
      }
    }
    this.tray.innerHTML = '';
    this.tray.append(btn('Done', 'check', () => this.close(), 'tray-done', 'build-done'), items);
    this.modelPics();
    this.trayItems = items;
    // Real-looking pictures, made in the background.
    thumbsLater(TEMPLATES, 112, (t, url) => {
      if (!url) return;
      const el = this.tray.querySelector(`[data-template="${t.id}"] .pic`);
      if (el) { el.style.background = `center / contain no-repeat url(${url})`; el.classList.add('ready'); }
    });
  }

  /** Model pictures, drawn a few at a time so the tray opens at once. */
  modelPics() {
    const todo = MODELS.slice();
    const step = () => {
      for (let n = 0; n < 3 && todo.length; n++) {
        const m = todo.shift();
        const el = this.tray.querySelector(`[data-template="model:${m.id}"] .pic`);
        if (!el || el.classList.contains('ready')) continue;
        let url = null;
        try { url = modelThumb(m.id, 112); } catch { /* no WebGL: the name alone */ }
        if (url) { el.style.background = `center / contain no-repeat url(${url})`; el.classList.add('ready'); }
      }
      if (todo.length) setTimeout(step, 30);
    };
    setTimeout(step, 60);
  }

  refreshTray() {
    for (const el of this.tray.querySelectorAll('.tray-item')) {
      const on = el.dataset.template === this.pick;
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', String(on));
    }
    const t = TEMPLATES.find((x) => x.id === this.pick);
    const m = this.pick?.startsWith('model:') ? MODELS.find((x) => `model:${x.id}` === this.pick) : null;
    this.hint.textContent = this.ghost ? '' : m
      ? `Tap the ground or the sea to put down: ${m.name}`
      : t
        ? `Tap anywhere to place it: ${t.label}`
        : 'Pick a world or a model below, then tap to place it';
  }

  // ---- mode -----------------------------------------------------------

  open() {
    const g = this.game;
    this.ui.closeSheet();
    if (g.follow?.type === 'explorer') g.unfollow();
    g.astroFocus = false;
    this.active = true;
    this.ui.root.classList.add('building');
    this.ui.refreshMode();
    this.installHooks();
    this.refreshTray();
    this.layout();
  }

  close() {
    if (this.ghost) this.finish(false);
    this.active = false;
    this.pick = null;
    this.game.placing = null;
    this.ui.root.classList.remove('building');
    this.layout();
  }

  toggle(id) {
    this.pick = this.pick === id ? null : id;
    this.refreshTray();
  }

  /** Show what belongs on screen right now. */
  layout() {
    const editing = !!this.ghost && !this.ghost.quick;
    this.tray.classList.toggle('hidden', !this.active || editing);
    this.hint.classList.toggle('hidden', !this.active || editing);
    this.panel.classList.toggle('hidden', !editing || this.helperOpen);
    this.helperEl.classList.toggle('hidden', !editing || !this.helperOpen);
    this.ui.root.classList.toggle('ghosting', editing);
    this.refreshSide();
  }

  refreshSide() {
    const g = this.game;
    const b = this.ui.cardBody;
    const astro = this.ui.root.classList.contains('astro-mode');
    const show = !!b && b.alive && !astro && !this.ghost && this.ui.sheet !== 'world';
    this.worldBtn.classList.toggle('hidden', !show);
    this.editBtn.classList.toggle('hidden', !show);
    if (!show) this.menu.classList.add('hidden');
    else if (!this.menu.classList.contains('hidden')) this.renderMenu(b);
    if (g.placing === null && this.active) this.installHooks();
  }

  // ---- touch ----------------------------------------------------------

  installHooks() {
    const g = this.game;
    const near = (p, b, extra = 0) => {
      const [sx, sy] = g.camera.toScreen(b, 0, 0);
      const r = Math.max(b.radius * g.camera.scale * 1.25, 14) + 14 + extra;
      return Math.hypot(p[0] - sx, p[1] - sy) < r;
    };
    g.placing = {
      build: true,
      // Models can be dragged in build mode too, unless a world is being edited.
      models: () => !this.ghost || this.ghost.quick,
      down: (p) => {
        const gh = this.ghost;
        if (gh && !gh.quick) return !!gh.tool || near(p, gh.body);
        // Press on the selected planet (or a speck-sized one) to drag it.
        const hit = g.pick(p[0], p[1]);
        if (hit && (hit === g.scene.selected || hit.radius * g.camera.scale < 24) && hit.radius * g.camera.scale < 160) {
          this.dragTarget = hit;
          return true;
        }
        this.dragTarget = null;
        return false;
      },
      drag: (p) => {
        let gh = this.ghost;
        if (!gh && this.dragTarget) {
          this.alter(this.dragTarget, { quick: true });
          gh = this.ghost;
        }
        if (!gh) return;
        gh.dragging = true;
        if (gh.tool === 'dir') this.aimAt(p); else this.moveTo(p);
      },
      up: () => {
        const gh = this.ghost;
        if (!gh) return;
        gh.dragging = false;
        if (gh.quick) {
          // Dropped: put it in orbit around what it was dropped beside.
          if (gh.dragging === false && gh.helper) this.solveHelper();
          this.finish(true);
          return;
        }
        this.syncScene();
        this.renderPanel();
      },
      tap: (p) => {
        const gh = this.ghost;
        if (gh && !gh.quick) {
          if (gh.tool === 'dir') { this.aimAt(p); this.renderPanel(); return; }
          if (near(p, gh.body)) return;
          if (gh.tool === 'move' || !gh.existing) { this.moveTo(p); this.renderPanel(); }
          return;
        }
        if (this.pick?.startsWith('model:')) {
          const r = g.addModel(this.pick.slice(6), p[0], p[1]);
          if (typeof r === 'string') this.ui.toast(r);
          return;
        }
        const mHit = !this.pick && g.modelAt(p[0], p[1]);
        if (mHit) { g.emit('modelTap', mHit); return; }
        const hit = g.pick(p[0], p[1]);
        if (this.pick) {
          // With a world picked, a tap places it, unless it lands right on a
          // planet's disc (then that planet is selected).
          let onDisc = false;
          if (hit) {
            const [sx, sy] = g.camera.toScreen(hit, 0, 0);
            const rpx = hit.radius * g.camera.scale;
            onDisc = rpx > 10 && Math.hypot(p[0] - sx, p[1] - sy) < rpx + 6;
          }
          if (onDisc) g.select(hit); else this.placeAt(p);
        } else g.select(hit || null);
      },
    };
  }

  /** The body whose pull rules at (x, y), ignoring `exclude`. */
  primaryFor(x, y, exclude = new Set()) {
    const g = this.game;
    let best = null, soi = Infinity;
    for (const [b, hh] of g.hier) {
      if (exclude.has(b) || !b.alive) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < hh.soi && hh.soi < soi) { best = b; soi = hh.soi; }
    }
    if (!best) for (const b of g.sys.bodies) if (!exclude.has(b) && (!best || b.gm > best.gm)) best = b;
    return best;
  }

  descendants(b) {
    const g = this.game;
    const out = [];
    for (const x of g.sys.bodies) {
      let p = g.hier.get(x)?.parent;
      while (p) { if (p === b) { out.push(x); break; } p = g.hier.get(p)?.parent; }
    }
    return out;
  }

  // ---- the ghost ------------------------------------------------------

  pauseForEdit() {
    const g = this.game;
    this.wasPaused = g.paused;
    if (!g.paused) { g.paused = true; g.emit('warp'); }
  }

  resume() {
    const g = this.game;
    if (g.paused !== this.wasPaused) { g.paused = this.wasPaused; g.emit('warp'); }
  }

  /** A new world from the tray, standing still where you tapped. */
  placeAt(p) {
    const g = this.game;
    const t = TEMPLATES.find((x) => x.id === this.pick);
    if (!t) return;
    const [x, y] = g.camera.toWorld(p[0], p[1]);
    const design = designFromTemplate(t);
    const spec = specFromDesign(design);
    const body = makeBody({ ...spec, id: `ghost-${spec.id}` });
    body.x = x; body.y = y;
    this.pauseForEdit();
    this.ghost = { design, body, existing: false, exclude: new Set(), speed: 0, dir: 0, helper: null, auto: false, tool: null, vk: visualKey(body) };
    this.ghost.frame = this.primaryFor(x, y);
    this.ghost.dir = this.progradeDir();
    // Once the orbit helper has been used, new worlds get its orbit at once.
    if (this.memory && this.ghost.frame) {
      const m = this.memory;
      this.ghost.helper = { p1: this.ghost.frame, p2: null, e: m.e, retro: m.retro, tidal: m.tidal, mode: m.mode };
      this.ghost.auto = true;
      this.solveHelper();
    } else this.applyVel();
    g.select(null);
    this.helperOpen = false;
    this.renderPanel();
    this.layout();
    this.keepVisible();
  }

  /** Edit (and move) a world that is already in the simulation. */
  alter(b, opt = {}) {
    if (this.ghost) this.finish(false);
    const carry = this.descendants(b);
    const design = designFromBody(b);
    this.pauseForEdit();
    const snap = (x) => ({ ...x });
    this.ghost = {
      design, body: b, existing: true, quick: !!opt.quick, exclude: new Set([b, ...carry]),
      snap: snap(b), carry: carry.map((c) => ({ b: c, snap: snap(c), dx: c.x - b.x, dy: c.y - b.y, dvx: c.vx - b.vx, dvy: c.vy - b.vy })),
      helper: null, auto: false, tool: null, vk: visualKey(b),
    };
    const gh = this.ghost;
    // Keep its own helper settings if it has rails or a tidal lock.
    const sys = this.game.sys;
    if (b.rails || b.tidal) {
      const r = b.rails || b.tidal;
      const p1 = sys.get(r.p1), p2 = r.p2 ? sys.get(r.p2) : null;
      if (p1) gh.helper = { p1, p2, e: b.rails ? b.rails.e : 0, retro: !!(b.rails && b.rails.retro), tidal: b.tidal ? b.tidal.mode : 'no', mode: b.rails ? 'locked' : 'physical' };
    }
    gh.frame = gh.helper ? centreOf(gh.helper.p1, gh.helper.p2) : this.primaryFor(b.x, b.y, gh.exclude);
    const f = gh.frame;
    gh.speed = f ? Math.hypot(b.vx - f.vx, b.vy - f.vy) : 0;
    gh.dir = f ? Math.atan2(b.vy - f.vy, b.vx - f.vx) : 0;
    if (!(gh.speed > 0)) gh.dir = this.progradeDir();
    this.helperOpen = !!opt.helper;
    if (!gh.quick) {
      this.ui.closeSheet();
      if (opt.helper) this.openHelper(); else this.renderPanel();
      this.layout();
      this.keepVisible();
    }
    this.syncScene();
  }

  progradeDir() {
    const gh = this.ghost;
    const f = gh.frame;
    if (!f) return 0;
    const dx = gh.body.x - f.x, dy = gh.body.y - f.y;
    const a = Math.atan2(dx, -dy); // counter-clockwise, the way the planets go
    return gh.helper?.retro ? a + Math.PI : a;
  }

  frameOf() {
    const gh = this.ghost;
    if (gh.helper) return centreOf(gh.helper.p1, gh.helper.p2);
    return this.primaryFor(gh.body.x, gh.body.y, gh.exclude);
  }

  /** Circular speed at the ghost's place around its frame (for slider scales). */
  vCirc() {
    const gh = this.ghost;
    const f = gh.frame;
    if (!f) return 1000;
    const r = Math.hypot(gh.body.x - f.x, gh.body.y - f.y) || 1;
    return Math.sqrt((f.gm + gh.body.gm) / r);
  }

  applyVel() {
    const gh = this.ghost;
    const b = gh.body;
    const f = gh.frame;
    const fvx = f ? f.vx : 0, fvy = f ? f.vy : 0;
    b.vx = fvx + gh.speed * Math.cos(gh.dir);
    b.vy = fvy + gh.speed * Math.sin(gh.dir);
    this.moveCarry();
    this.syncScene();
  }

  moveCarry() {
    const gh = this.ghost;
    if (!gh.carry) return;
    const b = gh.body;
    for (const c of gh.carry) {
      c.b.x = b.x + c.dx; c.b.y = b.y + c.dy;
      c.b.vx = b.vx + c.dvx; c.b.vy = b.vy + c.dvy;
    }
  }

  solveHelper() {
    const gh = this.ghost;
    const hp = gh.helper;
    if (!hp) return;
    const o = helperOrbit({ x: gh.body.x, y: gh.body.y }, gh.body.gm, { parent: hp.p1, parent2: hp.p2, e: hp.e, retro: hp.retro });
    gh.frame = o.centre;
    gh.speed = Math.hypot(o.vx - o.centre.vx, o.vy - o.centre.vy);
    gh.dir = Math.atan2(o.vy - o.centre.vy, o.vx - o.centre.vx);
    gh.orbit = o;
    this.applyVel();
  }

  moveTo(p) {
    const g = this.game;
    const gh = this.ghost;
    const [x, y] = g.camera.toWorld(p[0], p[1]);
    gh.body.x = x; gh.body.y = y;
    if (gh.quick) {
      // Dragging a planet: show the orbit it will get when you let go.
      const f = this.primaryFor(x, y, gh.exclude);
      if (f) {
        const m = this.memory || { e: 0, retro: false, mode: 'physical' };
        gh.helper = { p1: f, p2: null, e: m.e, retro: m.retro, tidal: gh.helper ? gh.helper.tidal : 'no', mode: m.mode };
        gh.auto = true;
        this.solveHelper();
        return;
      }
    }
    if (gh.helper && gh.auto) { this.solveHelper(); return; }
    // Keep the same speed and heading relative to the new neighbourhood.
    gh.frame = this.frameOf();
    this.applyVel();
    if (this.velSlider) this.renderPanelNumbers();
  }

  aimAt(p) {
    const g = this.game;
    const gh = this.ghost;
    const [x, y] = g.camera.toWorld(p[0], p[1]);
    const d = Math.atan2(y - gh.body.y, x - gh.body.x);
    if (!Number.isFinite(d)) return;
    gh.dir = d;
    gh.auto = false;
    this.applyVel();
  }

  /** Pan so the ghost is not hidden under the panel. */
  keepVisible() {
    requestAnimationFrame(() => {
      const gh = this.ghost;
      if (!gh) return;
      const g = this.game;
      const el = this.helperOpen ? this.helperEl : this.panel;
      const top = el.getBoundingClientRect().top;
      const host = g.canvas.getBoundingClientRect();
      const [, sy] = g.camera.toScreen(gh.body, 0, 0);
      const limit = top - host.top - 70;
      if (sy > limit && limit > 120) {
        g.unfollow();
        g.camera.pan(0, limit * 0.55 - sy);
      }
    });
  }

  syncScene() {
    const g = this.game;
    const gh = this.ghost;
    if (!gh) { g.scene.ghost = null; return; }
    const vc = this.vCirc();
    gh.frame = gh.frame || this.frameOf();
    g.scene.ghost = {
      body: gh.body,
      frame: gh.frame,
      dragging: !!gh.dragging,
      arrow: gh.quick ? null : { dir: gh.dir, frac: Math.sqrt(clamp(gh.speed / (2 * vc), 0, 1)) },
      label: gh.quick ? null : gh.design.name,
    };
  }

  /** Copy a spec onto a body (live edit or the ghost), keeping who it is. */
  assign(b, spec) {
    const nb = makeBody(spec);
    const keep = new Set(['uid', 'id', 'seed', 'x', 'y', 'vx', 'vy', 'ax', 'ay', 'alive', 'custom', 'group', 'blurb', 'rails', 'tidal', 'spin0', 'rev']);
    if (b.tidal) { keep.add('spinRate'); keep.add('rotH'); keep.add('tilt'); }
    for (const [k, v] of Object.entries(nb)) if (!keep.has(k)) b[k] = v;
    const vk = visualKey(b);
    if (this.ghost && this.ghost.body === b && vk !== this.ghost.vk) { b.rev = (b.rev || 0) + 1; this.ghost.vk = vk; }
  }

  envFor(b) {
    const g = this.game;
    const star = g.scene.starFor(g.sys, b);
    return { star, dist: star ? Math.hypot(star.x - b.x, star.y - b.y) : 0 };
  }

  syncDesign() {
    const gh = this.ghost;
    const b = gh.body;
    this.assign(b, { ...specFromDesign(gh.design, this.envFor(b)), id: b.id, seed: b.seed });
    if (gh.helper && gh.auto) this.solveHelper(); else this.applyVel();
    this.game.hier = this.game.sys.hierarchy();
  }

  /** Launch (commit) or cancel the ghost. */
  finish(commit) {
    const g = this.game;
    const gh = this.ghost;
    if (!gh) return;
    const sys = g.sys;
    let b = gh.body;
    if (!commit) {
      if (!gh.existing) g.scene.textures.forget(b);
      if (gh.existing) {
        const rev = (b.rev || 0) + 1;
        Object.assign(b, gh.snap);
        b.rev = rev;
        for (const c of gh.carry) Object.assign(c.b, c.snap);
      }
    } else {
      if (!gh.existing) {
        g.scene.textures.forget(b);
        const spec = { ...specFromDesign(gh.design, this.envFor(b)), seed: b.seed };
        b = g.addBody(spec, b.x, b.y, b.vx, b.vy);
      } else {
        // A moved world: its temperatures follow its new distance from the star.
        if (b.kind !== 'star') { const env = this.envFor(b); const t = climate(designFromBody(b), env.star, env.dist); if (t) b.temp = t; }
      }
      const hp = gh.helper;
      b.rails = null;
      if (hp && hp.mode === 'locked') lockOrbit(sys, b, hp.p1, hp.p2);
      if (hp) setTidalLock(sys, b, hp.tidal, hp.p1, hp.p2);
      else b.tidal = null;
      if (gh.carry) for (const c of gh.carry) if (c.b.rails) { const p1 = sys.get(c.b.rails.p1); if (p1) lockOrbit(sys, c.b, p1, c.b.rails.p2 ? sys.get(c.b.rails.p2) : null); }
      sys.refreshFlags();
    }
    g.hier = sys.hierarchy();
    this.ghost = null;
    this.helperOpen = false;
    this.velSlider = null;
    g.scene.ghost = null;
    this.resume();
    if (commit && !gh.quick) g.select(b);
    else if (gh.existing) g.select(gh.body);
    g.emit('bodies');
    this.refreshTray();
    this.layout();
  }

  // ---- creation panel -------------------------------------------------

  typeSelect(gh) {
    const sel = h('select', { id: 'bp-type', 'aria-label': 'Type of world' });
    for (const [gid, label] of TRAY_GROUPS) {
      const og = h('optgroup', { label });
      for (const t of TEMPLATES.filter((x) => x.group === gid)) og.append(h('option', { value: `t:${t.id}` }, t.label));
      sel.append(og);
    }
    for (const gr of GROUPS) {
      const og = h('optgroup', { label: `Copy: ${gr.label}` });
      for (const d of SOLAR_SYSTEM.filter((x) => x.group === gr.id)) og.append(h('option', { value: `r:${d.id}` }, `${d.name} (copy)`));
      sel.append(og);
    }
    const d = gh.design;
    const cur = d.source === 'template' ? `t:${d.template}` : d.source === 'copy' ? `r:${d.copyOf}` : '';
    if (!cur) sel.prepend(h('option', { value: '' }, `${gh.body.name} (as it is)`));
    sel.value = cur;
    sel.addEventListener('change', () => {
      const [k, id] = sel.value.split(':');
      if (!k) return;
      const name = gh.existing ? gh.body.name : null;
      gh.design = k === 't' ? designFromTemplate(TEMPLATES.find((t) => t.id === id)) : designFromReal(SOLAR_SYSTEM.find((x) => x.id === id));
      if (name) gh.design.name = name;
      this.syncDesign();
      this.renderPanel();
    });
    return sel;
  }

  renderPanel() {
    const gh = this.ghost;
    if (!gh || gh.quick) return;
    const d = gh.design;
    const unit = massUnit(d.kind);
    const [m0, m1] = massRange(d.kind);
    const [r0, r1] = radiusRange(d.kind);
    d.mass = clamp(d.mass, m0, m1);
    d.radius = clamp(d.radius, r0, r1);
    const density = () => d.mass / ((4 / 3) * Math.PI * d.radius ** 3);
    const fmtDen = () => `density: ${trim(density(), 4)} kg/m³`;
    const denEl = h('span', { class: 'right', id: 'bp-density' }, fmtDen());
    const massS = slider('Mass', {
      min: m0, max: m1, value: d.mass, log: true, id: 'bp-mass',
      fmt: (v) => `${trim(v / unit.k, 3)} ${Math.abs(v / unit.k - 1) < 0.005 ? unit.one : unit.many}`,
      oninput: (v) => { d.mass = v; denEl.textContent = fmtDen(); this.syncDesign(); this.renderPanelNumbers(); },
    });
    massS.querySelector('.lab').append(denEl);
    const radS = slider('Radius', {
      min: r0, max: r1, value: d.radius, log: true, id: 'bp-radius',
      fmt: (v) => `${trim(v / 1000, 4)} km`,
      oninput: (v) => { d.radius = v; denEl.textContent = fmtDen(); this.syncDesign(); this.renderPanelNumbers(); },
    });
    const vc = this.vCirc();
    this.vMax = 2 * vc;
    const velS = slider('Velocity', {
      min: 0, max: 1, step: 0.001, value: Math.sqrt(clamp(gh.speed / this.vMax, 0, 1)), id: 'bp-vel',
      fmt: (s) => fmtKms(this.vMax * s * s),
      oninput: (s) => { gh.speed = this.vMax * s * s; gh.auto = false; this.applyVel(); this.renderPanelNumbers(); },
    });
    this.velSlider = velS;
    this.orbitLine = h('div', { class: 'bp-orbit', id: 'bp-orbit' });
    const tool = (id, label, icon) => {
      const b = btn(label, icon, () => {
        gh.tool = gh.tool === id ? null : id;
        this.renderPanel();
      }, `tool ${gh.tool === id ? 'on' : ''}`, `bp-${id}`);
      b.setAttribute('aria-pressed', String(gh.tool === id));
      return b;
    };
    const name = h('input', { type: 'text', value: d.name, maxlength: 24, id: 'bp-name', 'aria-label': 'Name' });
    name.addEventListener('input', () => { d.name = name.value || 'New world'; if (gh.existing) gh.body.name = d.name; this.syncScene(); });
    this.panel.innerHTML = '';
    const kids = [
      h('div', { class: 'bp-head' }, this.typeSelect(gh), name),
      massS, radS, velS, this.orbitLine,
      gh.tool ? h('p', { class: 'bp-tip' }, gh.tool === 'move' ? 'Drag anywhere to move it.' : 'Drag or tap where it should head. Set its speed with Velocity.') : null,
      h('div', { class: 'bp-actions' },
        h('div', { class: 'bp-tools' },
          btn('Orbit helper', 'orbit', () => this.openHelper(), `tool ${gh.helper ? 'set' : ''}`, 'bp-helper'),
          tool('move', 'Adjust position', 'move'),
          tool('dir', 'Adjust direction', 'direction')),
        h('div', { class: 'bp-go' },
          btn('Cancel', null, () => this.finish(false), '', 'bp-cancel'),
          btn(gh.existing ? 'Apply' : 'Launch!', gh.existing ? 'check' : 'rocket', () => this.finish(true), 'primary', 'bp-launch')))];
    this.panel.append(...kids.filter(Boolean));
    this.renderPanelNumbers();
  }

  /** The orbit it would fly, in words, under the sliders. */
  renderPanelNumbers() {
    const gh = this.ghost;
    if (!gh || !this.orbitLine) return;
    const f = gh.frame;
    const b = gh.body;
    if (!f) { this.orbitLine.textContent = ''; return; }
    const name = gh.helper ? (gh.helper.p2 ? `${gh.helper.p1.name} + ${gh.helper.p2.name}` : gh.helper.p1.name) : f.name;
    const rx = b.x - f.x, ry = b.y - f.y;
    const el = elementsOf(rx, ry, b.vx - f.vx, b.vy - f.vy, f.gm + b.gm);
    const r = Math.hypot(rx, ry);
    const vc = this.vCirc();
    let txt;
    if (gh.speed < 1e-3 * vc) txt = `Standing still ${fmtDistance(r)} from ${name}: it will fall straight in.`;
    else if (!el.bound) txt = `Escaping ${name} (circular orbit here: ${fmtKms(vc)}).`;
    else {
      const pe = el.a * (1 - el.e), ap = el.a * (1 + el.e);
      txt = `Orbit of ${name}: ${fmtDuration(el.period)} · ${fmtDistance(pe)} – ${fmtDistance(ap)}${el.retro ? ' · retrograde' : ''}`;
      const fr = gh.helper ? null : f;
      if (fr && pe < fr.radius) txt += ' · hits it!';
    }
    this.orbitLine.textContent = txt;
    if (this.velSlider) {
      this.vMax = Math.max(this.vMax || 0, 2 * vc);
      this.velSlider.set(Math.sqrt(clamp(gh.speed / this.vMax, 0, 1)));
    }
  }

  // ---- orbit helper ---------------------------------------------------

  openHelper() {
    const gh = this.ghost;
    if (!gh) return;
    if (!gh.helper) {
      const m = this.memory || { e: 0, retro: false, tidal: 'no', mode: 'physical' };
      const p1 = gh.frame && gh.frame.id ? gh.frame : this.primaryFor(gh.body.x, gh.body.y, gh.exclude);
      gh.helper = { p1, p2: null, e: m.e, retro: m.retro, tidal: m.tidal, mode: m.mode };
    }
    gh.auto = true;
    gh.tool = null;
    this.solveHelper();
    this.helperOpen = true;
    this.renderHelper();
    this.layout();
    this.keepVisible();
  }

  closeHelper() {
    const gh = this.ghost;
    if (gh?.helper) {
      const hp = gh.helper;
      this.memory = { e: hp.e, retro: hp.retro, tidal: hp.tidal, mode: hp.mode };
    }
    this.helperOpen = false;
    this.renderPanel();
    this.layout();
  }

  renderHelper() {
    const gh = this.ghost;
    const hp = gh.helper;
    const g = this.game;
    const b = gh.body;
    // Candidates, strongest pull first.
    const cands = g.sys.bodies.filter((x) => !gh.exclude.has(x) && x.alive)
      .map((x) => ({ x, pull: x.gm / ((x.x - b.x) ** 2 + (x.y - b.y) ** 2 || 1) }))
      .sort((a, c) => c.pull - a.pull).slice(0, 14).map((o) => o.x);
    if (!cands.includes(hp.p1)) cands.unshift(hp.p1);
    const pick = (id, value, none, onch) => {
      const sel = h('select', { id });
      if (none) sel.append(h('option', { value: '' }, 'None'));
      for (const x of cands) if (!(none && x === hp.p1)) sel.append(h('option', { value: x.id }, x.name));
      sel.value = value ? value.id : '';
      sel.addEventListener('change', () => onch(sel.value ? g.sys.get(sel.value) : null));
      return sel;
    };
    const redo = () => { this.solveHelper(); this.renderHelper(); };
    const o = gh.orbit;
    const period = o ? fmtDuration(o.period) : '–';
    const tidalOpts = [['yes', 'YES'], ['no', 'NO'], ['forced', 'FORCED']];
    const eS = slider('Orbit eccentricity', {
      min: 0, max: 0.95, step: 0.01, value: hp.e, id: 'oh-ecc', fmt: (v) => v.toFixed(2),
      oninput: (v) => { hp.e = v; this.solveHelper(); this.helperNumbers(); },
    });
    this.helperEl.innerHTML = '';
    this.helperEl.append(
      h('div', { class: 'oh-head' }, h('strong', {}, 'Orbit helper'), btn('', 'close', () => this.closeHelper(), 'icon-only ghost', 'oh-close')),
      h('label', { class: 'oh-row' }, h('span', {}, 'Choose parent body'), pick('oh-parent', hp.p1, false, (x) => { if (x) { hp.p1 = x; if (hp.p2 === x) hp.p2 = null; } redo(); })),
      h('label', { class: 'oh-row' }, h('span', {}, '2nd parent', h('small', {}, ' binary only')), pick('oh-parent2', hp.p2, true, (x) => { hp.p2 = x; redo(); })),
      h('div', { class: 'oh-period', id: 'oh-period' }, 'Orbital period: ', h('b', {}, period)),
      h('div', { class: 'oh-row' }, h('span', {}, 'Orbit direction'), seg([[false, 'Prograde'], [true, 'Retrograde']], hp.retro, (v) => { hp.retro = v; redo(); }, 'oh-dir')),
      h('div', { class: 'oh-row' }, h('span', {}, 'Tidal lock'), seg(tidalOpts, hp.tidal, (v) => { hp.tidal = v; this.renderHelper(); }, 'oh-tidal')),
      h('div', { class: 'oh-row' }, h('span', {}, 'Orbit'), seg([['physical', 'Physical'], ['locked', 'Locked']], hp.mode, (v) => { hp.mode = v; this.renderHelper(); }, 'oh-mode')),
      eS,
      h('div', { class: 'oh-note' }, h('b', {}, 'Inclination: 0°'), ' · this sandbox is flat, so every orbit lies in the same plane.'),
      h('p', { class: 'oh-explain' }, {
        physical: 'Physical: real gravity flies it from here; other worlds can tug it.',
        locked: 'Locked: it rides this exact ellipse forever.',
      }[hp.mode], ' ', {
        yes: 'Tidally locked: one face toward its parent.',
        no: '',
        forced: 'Forced: keeps facing its parent whatever happens.',
      }[hp.tidal]),
      h('div', { class: 'oh-go' }, btn('OK', 'check', () => this.closeHelper(), 'primary', 'oh-ok')));
  }

  helperNumbers() {
    const el = this.helperEl.querySelector('#oh-period b');
    if (el && this.ghost?.orbit) el.textContent = fmtDuration(this.ghost.orbit.period);
  }

  // ---- edit list (sliders button) --------------------------------------

  sectionsFor(b) {
    const solid = b.kind === 'rocky' || b.kind === 'icy';
    const giant = b.kind === 'gas' || b.kind === 'iceGiant';
    const star = b.kind === 'star';
    const out = [['look', 'Name & colour', 'palette'], ['texture', 'Upload texture', 'image']];
    if (star) out.push(['star', 'Star temperature', 'sun']);
    if (solid || giant) out.push(['air', 'Atmosphere', 'air']);
    if (solid) out.push(['clouds', 'Clouds', 'cloud']);
    if (b.kind === 'rocky') out.push(['ocean', 'Oceans', 'water']);
    if (solid) out.push(['terrain', 'Terrain', 'mountain']);
    if (!star) out.push(['rings', 'Rings', 'rings']);
    out.push(['axis', 'Axis', 'axis'], ['flatten', 'Flatten', 'flatten']);
    return out;
  }

  toggleMenu() {
    if (!this.menu.classList.contains('hidden')) { this.menu.classList.add('hidden'); this.editBtn.classList.remove('on'); return; }
    const b = this.ui.cardBody;
    if (!b) return;
    this.renderMenu(b);
    this.menu.classList.remove('hidden');
    this.editBtn.classList.add('on');
  }

  renderMenu(b) {
    const row = (id, label, icon, fn) => h('button', { type: 'button', class: 'em-row', role: 'menuitem', 'data-edit': id, onclick: () => { this.menu.classList.add('hidden'); this.editBtn.classList.remove('on'); fn(); } },
      h('span', { class: 'ico', html: ICONS[icon] }), h('span', {}, label));
    this.menu.innerHTML = '';
    this.menu.append(h('div', { class: 'em-title' }, h('span', { class: 'dot', style: `background:${b.color}` }), b.name));
    this.menu.append(row('alter', b.kind === 'star' ? 'Alter star' : 'Alter planet', 'alter', () => this.alter(b)));
    this.menu.append(row('orbit', 'Orbit helper', 'orbit', () => this.alter(b, { helper: true })));
    for (const [id, label, icon] of this.sectionsFor(b)) this.menu.append(row(id, label, icon, () => this.openEditor(b, id)));
  }

  // ---- world editor (globe button) ---------------------------------------

  openEditor(b = this.ui.cardBody, only = null) {
    if (!b) return;
    const g = this.game;
    this.menu.classList.add('hidden');
    this.editBtn.classList.remove('on');
    const touch = (now = false) => {
      clearTimeout(this.touchT);
      const go = () => { b.rev = (b.rev || 0) + 1; };
      if (now) go(); else this.touchT = setTimeout(go, 140);
    };
    const secs = this.sectionsFor(b);
    const body = h('div', { class: 'world-ed' });
    if (!only) {
      body.append(h('div', { class: 'we-quick' },
        btn(b.kind === 'star' ? 'Alter star' : 'Alter planet', 'alter', () => this.alter(b), '', 'we-alter'),
        btn('Orbit helper', 'orbit', () => this.alter(b, { helper: true }), '', 'we-orbit')));
      // A row of round shortcut buttons jumping to each section.
      body.append(h('div', { class: 'we-chips' }, secs.map(([id, label, icon]) => h('button', {
        type: 'button', class: 'we-chip', 'aria-label': label, onclick: () => body.querySelector(`[data-sec="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      }, h('span', { class: 'ico', html: ICONS[icon] }), h('span', {}, label.split(' ')[0])))));
    }
    for (const [id, label, icon] of secs) {
      if (only && id !== only) continue;
      const sec = h('section', { class: 'we-sec', 'data-sec': id }, h('h3', {}, h('span', { class: 'ico', html: ICONS[icon] }), label));
      this.section(id, b, sec, touch);
      body.append(sec);
    }
    if (!only) {
      body.append(h('div', { class: 'row-btns' }, btn('Remove from the simulation', 'trash', () => {
        if (confirm(`Remove ${b.name}?`)) { this.ui.closeSheet(); g.removeBody(b); }
      }, 'danger', 'we-remove')));
    }
    const title = only ? `${b.name} · ${secs.find((s) => s[0] === only)?.[1] || ''}` : b.name;
    this.ui.openSheet('world', title, body, { lift: true });
    // Show the world above the sheet so every change can be seen.
    g.followBody(b, false);
    const sheetH = this.ui.sheetEl.getBoundingClientRect().height;
    g.viewLift = sheetH / 2;
    const vis = Math.max(120, g.camera.h - sheetH - 80);
    g.zoomTarget = Math.min(g.camera.w, vis) * 0.34 / (b.radius * (b.rings ? b.rings.outer : b.kind === 'star' ? 1.6 : 1.15));
    this.refreshSide();
  }

  section(id, b, el, touch) {
    const g = this.game;
    const swatches = (list, cur, set, cls = '') => h('div', { class: `swatches ${cls}` }, list.map((c) => h('button', {
      type: 'button', class: `sw ${c === cur ? 'on' : ''} ${c ? '' : 'auto'}`, style: c ? `background:${c}` : '', 'aria-label': c || 'Automatic',
      onclick: (e) => { set(c); for (const s of e.currentTarget.parentElement.children) s.classList.toggle('on', s === e.currentTarget); },
    }, c ? null : 'Auto')));
    const sw = (label, on, set, id2) => {
      const c = h('input', { type: 'checkbox', id: id2 });
      c.checked = on;
      c.addEventListener('change', () => set(c.checked));
      return h('label', { class: 'switch' }, c, h('span', {}, label));
    };
    const reclimate = () => {
      if (b.kind === 'star') return;
      const star = g.scene.starFor(g.sys, b);
      const t = climate({ kind: b.kind, atmo: b.atmo ? b.atmo.p0 / 101325 : 0 }, star, star ? Math.hypot(star.x - b.x, star.y - b.y) : 0);
      if (t) b.temp = t;
    };
    const solidG = () => b.gm / (b.radius * b.radius);
    switch (id) {
      case 'look': {
        const name = h('input', { type: 'text', value: b.name, maxlength: 24, id: 'we-name' });
        name.addEventListener('input', () => { b.name = name.value || b.name; g.emit('select', b); });
        const custom = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#888888', id: 'we-color', 'aria-label': 'Any colour' });
        custom.addEventListener('input', () => { b.color = custom.value; touch(); });
        el.append(h('label', { class: 'field' }, h('span', {}, 'Name'), name),
          h('div', { class: 'field' }, h('span', {}, b.kind === 'star' ? 'Colour of its light' : 'Base colour'),
            h('div', { class: 'swatches' }, swatches(COLORS, b.color, (c) => { b.color = c; touch(true); }), h('label', { class: 'sw pick' }, custom))));
        break;
      }
      case 'texture': {
        const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden', id: 'we-file' });
        const status = h('p', { class: 'hint' }, b.texture ? 'Using your picture.' : 'Using the generated surface.');
        const preview = h('img', { class: `we-map ${b.texture ? '' : 'hidden'}`, src: b.texture || undefined, alt: 'Current surface picture' });
        file.addEventListener('change', async () => {
          const f = file.files[0];
          if (!f) return;
          status.textContent = 'Loading…';
          try {
            b.texture = await mapFromFile(f);
            preview.src = b.texture; preview.classList.remove('hidden');
            status.textContent = 'Using your picture. It wraps round the globe like a world map.';
            touch(true);
          } catch (e) { status.textContent = `Could not use that picture: ${e.message}`; }
        });
        el.append(h('p', { class: 'hint' }, 'A wide map picture (twice as wide as tall, like a world map) wraps round the whole globe. Any picture works.'),
          preview,
          h('div', { class: 'row-btns' },
            btn('Upload picture', 'image', () => file.click(), 'primary', 'we-upload'),
            btn('Use generated surface', null, () => { b.texture = null; preview.classList.add('hidden'); status.textContent = 'Using the generated surface.'; touch(true); }, '', 'we-untexture'), file),
          status);
        break;
      }
      case 'star': {
        const T = b.temp?.day || 5772;
        el.append(slider('Surface temperature', {
          min: 2400, max: 40000, value: T, log: true, id: 'we-startemp', fmt: (v) => `${Math.round(v).toLocaleString('en-US')} K`,
          right: (v) => (v < 3700 ? 'red' : v < 5200 ? 'orange' : v < 6000 ? 'yellow' : v < 7500 ? 'yellow-white' : v < 10000 ? 'white' : 'blue'),
          oninput: (v) => { b.temp = { day: v, night: v }; b.color = starColorOf(v); touch(); },
        }));
        break;
      }
      case 'air': {
        const giant = b.kind === 'gas' || b.kind === 'iceGiant';
        if (!giant) {
          const p = b.atmo ? b.atmo.p0 / 101325 : 0;
          const setP = (bar) => {
            if (!(bar > 0)) b.atmo = null;
            else {
              const H = clamp((8.314 * 250) / (0.029 * solidG()), 2e3, 2e5);
              b.atmo = { rho0: 1.225 * bar, H, p0: 101325 * bar };
            }
            reclimate();
          };
          const pS = slider('Surface pressure', {
            min: 0.001, max: 200, value: Math.max(0.001, p || 1), log: true, id: 'we-pressure',
            fmt: (v) => `${v < 0.1 ? v.toFixed(3) : v < 10 ? v.toFixed(2) : Math.round(v)} bar`,
            right: (v) => (v < 0.02 ? 'like Mars' : v < 0.5 ? 'thin' : v < 3 ? 'like Earth' : v < 30 ? 'thick' : 'crushing, like Venus'),
            oninput: (v) => { if (has.querySelector('input').checked) setP(v); },
          });
          const has = sw('Has an atmosphere', !!b.atmo, (on) => { setP(on ? 10 ** +pS.querySelector('input').value : 0); pS.classList.toggle('off', !on); }, 'we-hasair');
          pS.classList.toggle('off', !b.atmo);
          el.append(has, pS);
        }
        el.append(h('div', { class: 'field' }, h('span', {}, 'Glow colour of the air'), swatches(AIR_COLORS, b.atmoColor || null, (c) => { b.atmoColor = c; })));
        break;
      }
      case 'clouds': {
        if (b.clouds === 'thick' || b.clouds === 'haze') {
          el.append(sw('Wrapped in thick haze', true, (on) => { b.clouds = on ? 'thick' : null; touch(true); }, 'we-haze'));
        }
        el.append(slider('Cloud cover', {
          min: 0, max: 1, step: 0.01, value: b.cloudCover || 0, id: 'we-clouds', fmt: (v) => `${Math.round(v * 100)}%`,
          oninput: (v) => { b.cloudCover = v; touch(); },
        }));
        break;
      }
      case 'ocean':
        el.append(sw('Oceans fill the low ground', !!b.ocean, (on) => { b.ocean = on; touch(true); }, 'we-ocean'));
        el.append(slider('Waves', {
          min: 0, max: 3, step: 0.05, value: b.seaState ?? 1, id: 'we-waves',
          fmt: (v) => (v < 0.05 ? 'Mirror calm' : v < 0.6 ? 'Gentle' : v < 1.4 ? 'Moderate' : v < 2.2 ? 'Rough' : 'Storm'),
          oninput: (v) => { b.seaState = v; },
        }));
        el.append(h('p', { class: 'hint' }, 'Wind waves and swell follow real ocean physics: they slow and steepen over the shallows, break at 0.78 × the depth and run up the beach. Needs an atmosphere.'));
        break;
      case 'terrain':
        el.append(
          slider('Mountains', { min: 0, max: 3, step: 0.05, value: b.relief ?? 1, id: 'we-relief', fmt: (v) => `${v.toFixed(2)}×`, oninput: (v) => { b.relief = v; touch(); } }),
          slider('Craters', { min: 0, max: 3, step: 0.05, value: b.craters ?? 1, id: 'we-craters', fmt: (v) => `${v.toFixed(2)}×`, oninput: (v) => { b.craters = v; touch(); } }));
        break;
      case 'rings': {
        const r = b.rings || { inner: 1.3, outer: 2.2, color: RING_COLORS[0] };
        const set = () => { if (b.rings) b.rings = { ...r }; };
        const wrap = h('div', { class: b.rings ? '' : 'off' });
        wrap.append(
          slider('Inner edge', { min: 1.05, max: 3, step: 0.01, value: r.inner, id: 'we-ring-in', fmt: (v) => `${v.toFixed(2)} radii`, oninput: (v) => { r.inner = Math.min(v, r.outer - 0.05); set(); } }),
          slider('Outer edge', { min: 1.2, max: 5, step: 0.01, value: r.outer, id: 'we-ring-out', fmt: (v) => `${v.toFixed(2)} radii`, oninput: (v) => { r.outer = Math.max(v, r.inner + 0.05); set(); } }),
          h('div', { class: 'field' }, h('span', {}, 'Ring colour'), swatches(RING_COLORS, r.color, (c) => { r.color = c; set(); })));
        el.append(sw('Rings', !!b.rings, (on) => { b.rings = on ? { ...r } : null; wrap.classList.toggle('off', !on); }, 'we-rings'), wrap);
        break;
      }
      case 'axis': {
        if (b.tidal) {
          const p = g.sys.get(b.tidal.p1);
          el.append(h('p', { class: 'hint' }, `Tidally locked to ${p ? p.name : 'its parent'}: it turns once per orbit.`),
            btn('Unlock its spin', null, () => { b.tidal = null; g.sys.refreshFlags(); this.openEditor(b, 'axis'); }, '', 'we-unlock'));
        } else {
          el.append(slider('Day length', {
            min: 1, max: 10000, value: clamp(b.rotH, 1, 10000), log: true, id: 'we-day', fmt: (v) => fmtDuration(v * HOUR),
            oninput: (v) => {
              const a = g.sys.spinAngle(b);
              b.rotH = v; b.spinRate = TAU / (v * 3600) * Math.sign(b.spinRate || 1);
              b.spin0 = a - b.spinRate * g.sys.t; // no jump when the speed changes
            },
          }));
        }
        el.append(slider('Axial tilt', {
          min: 0, max: 180, step: 0.5, value: (b.tilt * 180) / Math.PI, id: 'we-tilt',
          fmt: (v) => `${v.toFixed(1)}°`, right: (v) => (v > 90 ? 'spins backwards' : ''),
          oninput: (v) => { b.tilt = (v * Math.PI) / 180; },
        }));
        break;
      }
      case 'flatten':
        el.append(slider('Flattening', {
          min: 0, max: 0.5, step: 0.005, value: b.flatten || 0, id: 'we-flatten', fmt: (v) => v.toFixed(3),
          right: (v) => `poles ${fmtDistance(b.radius * (1 - v))} from the centre`,
          oninput: (v) => { b.flatten = v; },
        }), h('p', { class: 'hint' }, 'Fast-spinning worlds bulge at the equator: Saturn is 0.098, Jupiter 0.065, Earth 0.003.'));
        break;
      default:
    }
  }
}

/** Read a picture file and shrink it to a 1024 × 512 map (JPEG data URL). */
function mapFromFile(f) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error('unreadable file'));
    r.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('not a picture'));
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = 1024; c.height = 512;
        const cx = c.getContext('2d');
        cx.imageSmoothingQuality = 'high';
        cx.drawImage(img, 0, 0, 1024, 512);
        resolve(c.toDataURL('image/jpeg', 0.86));
      };
      img.src = r.result;
    };
    r.readAsDataURL(f);
  });
}
