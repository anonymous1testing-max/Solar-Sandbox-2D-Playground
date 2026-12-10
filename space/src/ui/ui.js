// Solar Sandbox: Space — the on-screen interface.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Plain, high-contrast, thumb-sized controls: every button is at least
// 48 px tall with a text label. Panels open as bottom sheets.

import { sound } from '../core/sound.js';
import { ICONS } from './icons.js';
import { h, btn, seg, slider } from './dom.js';
import { Build } from './build.js';
import { WARPS } from '../game.js';
import { GROUPS } from '../data/bodies.js';
import { surfaceStats } from '../physics/system.js';
import { ENGINES } from '../physics/explorer.js';
import { MODEL_MIN, modelMax } from '../world/models.js';
import { hasSolidSurface, airPressure, airTemp, atmosphereTop, isFluidWorld, interiorAt, interiorLayer } from '../world/terrain.js';
import {
  G, G0, AU, DAY, HOUR, EARTH_MASS, clamp, TAU,
  fmtDistance, fmtSpeed, fmtDuration, fmtMass, fmtTemp, fmtAccel,
} from '../core/units.js';

function warpLabel(w) {
  if (w < 60) return `${w}×`;
  return `${fmtDuration(w)} / s`;
}

function bodyStats(game, b) {
  const s = surfaceStats(b.gm, b.radius);
  const hier = game.hier.get(b);
  const p = hier?.parent;
  const rows = [
    ['Mass', `${fmtMass(s.mass)} (${s.mass.toExponential(3)} kg)`],
    ['Radius', fmtDistance(b.radius)],
    [b.kind === 'gas' || b.kind === 'iceGiant' ? 'Gravity at cloud tops' : 'Surface gravity', fmtAccel(s.g)],
    ['Escape speed', fmtSpeed(s.escape)],
    ['Density', `${Math.round(s.density).toLocaleString('en-US')} kg/m³`],
    ['Day length', `${fmtDuration(b.rotH * HOUR)}${Math.cos(b.tilt) < 0 ? ' (spins backwards)' : ''}`],
    ['Axial tilt', `${(b.tilt * 180 / Math.PI).toFixed(1)}°`],
  ];
  if (p) {
    const rx = b.x - p.x, ry = b.y - p.y, vx = b.vx - p.vx, vy = b.vy - p.vy;
    const r = Math.hypot(rx, ry);
    const mu = p.gm + b.gm;
    const eps = (vx * vx + vy * vy) / 2 - mu / r;
    rows.push([`Distance from ${p.name}`, fmtDistance(r)]);
    rows.push(['Orbital speed', fmtSpeed(Math.hypot(vx, vy))]);
    if (eps < 0) {
      const a = -mu / (2 * eps);
      rows.push([`Orbit around ${p.name}`, fmtDuration(TAU * Math.sqrt(a ** 3 / mu))]);
    } else rows.push(['Orbit', `Escaping ${p.name}`]);
  }
  if (b.kind !== 'star') {
    rows.push(['Temperature', b.temp.day === b.temp.night ? fmtTemp(b.temp.day) : `${fmtTemp(b.temp.night)} to ${fmtTemp(b.temp.day)}`]);
  } else rows.push(['Surface temperature', `${Math.round(b.temp.day).toLocaleString('en-US')} K`]);
  rows.push(['Atmosphere', b.atmo ? `${fmtPressure(b.atmo.p0)} at the ${b.kind === 'gas' || b.kind === 'iceGiant' ? 'cloud tops' : 'surface'}` : 'None (vacuum)']);
  rows.push(['Surface', b.kind === 'star' ? 'Plasma: no surface' : hasSolidSurface(b) ? 'Solid ground, walkable' : 'No solid surface (gas)']);
  return rows;
}

function fmtFlux(q) {
  if (q >= 1e6) return `${+(q / 1e6).toPrecision(3)} MW/m²`;
  return `${+(q / 1e3).toPrecision(3)} kW/m²`;
}

function fmtPressure(pa) {
  if (pa >= 1e5) return `${+(pa / 1e5).toPrecision(3)} bar`;
  if (pa >= 1000) return `${+(pa / 1000).toPrecision(3)} kPa`;
  return `${+pa.toPrecision(3)} Pa`;
}

export class UI {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.sheet = null;
    this.make();
    this.build = new Build(this);
    game.on((type, data) => this.onGame(type, data));
    this.refreshWarp();
    this.refreshMode();
  }

  make() {
    const g = this.game;
    this.dateEl = h('div', { class: 'date' });
    this.warpEl = h('div', { class: 'warp' });
    this.playBtn = btn('', 'pause', () => g.togglePause(), 'icon-only', 'btn-play');
    this.top = h('div', { id: 'top' },
      btn('', 'menu', () => this.openMenu(), 'icon-only', 'btn-menu'),
      h('div', { class: 'clock', id: 'clock' }, this.dateEl, this.warpEl),
      h('div', { class: 'grp' },
        btn('', 'slower', () => g.setWarp(g.warpIndex - 1), 'icon-only', 'btn-slower'),
        this.playBtn,
        btn('', 'faster', () => g.setWarp(g.warpIndex + 1), 'icon-only', 'btn-faster')));

    this.hud = h('div', { id: 'hud', class: 'panel hidden', role: 'button', 'aria-label': 'Astronaut details (tap for more)' });
    try { this.hudFull = localStorage.getItem('solarspace.hudFull') === '1'; } catch { this.hudFull = false; }
    this.hud.addEventListener('click', () => {
      this.hudFull = !this.hudFull;
      try { localStorage.setItem('solarspace.hudFull', this.hudFull ? '1' : '0'); } catch { /* private mode */ }
      this.updateHud();
    });
    this.card = h('div', { id: 'card', class: 'panel hidden' });

    // Astronaut controls.
    const hold = (label, icon, key, id) => {
      const b = btn(label, icon, null, 'hold', id);
      const on = (e) => { e.preventDefault(); g.explorer.input[key] = true; b.classList.add('active'); };
      const off = () => { g.explorer.input[key] = false; b.classList.remove('active'); };
      b.addEventListener('pointerdown', on);
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, off);
      return b;
    };
    this.engineBtn = btn('Jetpack', null, () => this.toggleEngine(), 'small', 'btn-engine');
    // What touching the astronaut does: a column of buttons on the right.
    this.throwSwitch = h('div', { id: 'throw-mode', class: 'mode-rail hidden', role: 'radiogroup', 'aria-label': 'What touching the astronaut does' });
    // Lost him? Bring the camera back.
    this.centerBtn = btn('Find', 'target', () => g.followExplorer(false), 'hidden', 'btn-find');
    this.renderThrowSwitch();
    this.controls = h('div', { id: 'controls', class: 'hidden' },
      h('div', { class: 'cluster' }, hold('Left', 'left', 'left', 'btn-left'), hold('Right', 'right', 'right', 'btn-right')),
      this.engineBtn,
      h('div', { class: 'cluster' },
        btn('Jump', 'up', () => { g.explorer.input.jump = true; }, '', 'btn-jump'),
        hold('Thrust', 'flame', 'thrust', 'btn-thrust')));

    this.nav = h('nav', { id: 'nav' },
      btn('Worlds', 'planets', () => this.openWorlds(), '', 'nav-worlds'),
      btn('Create', 'plus', () => this.openCreate(), '', 'nav-create'),
      btn('Astronaut', 'astronaut', () => this.startPlacingAstronaut(), '', 'nav-astro'),
      btn('View', 'view', () => this.openView(), '', 'nav-view'));

    // Zoom buttons on the right: tap for a step, hold to keep zooming (faster the longer you hold).
    this.zoomEl = h('div', { id: 'zoom', role: 'group', 'aria-label': 'Zoom' }, this.zoomHold(1, 'zoom-in', 'plus', 'Zoom in'), this.zoomHold(-1, 'zoom-out', 'minus', 'Zoom out'));

    this.placebar = h('div', { id: 'placebar', class: 'panel hidden' });
    this.toasts = h('div', { id: 'toasts' });
    this.sheetEl = h('div', { id: 'sheet', class: 'hidden', role: 'dialog' });
    this.scrim = h('div', { id: 'scrim', class: 'hidden', onclick: () => this.closeSheet() });
    this.game.tapLock = () => this.sheet === 'world';
    this.root.append(this.top, this.hud, this.card, this.controls, this.throwSwitch, this.zoomEl, this.nav, this.placebar, this.toasts, this.scrim, this.sheetEl);
    setInterval(() => this.tick(), 100);
  }

  renderThrowSwitch(el = this.throwSwitch) {
    const g = this.game;
    el.innerHTML = '';
    if (el === this.throwSwitch && this.centerBtn) el.append(this.centerBtn);
    const rail = el.classList.contains('mode-rail');
    for (const [v, label, icon] of [['throw', 'Throw', 'hand'], ['sling', 'Sling', 'sling'], ['look', 'Look', 'view']]) {
      el.append(h('button', {
        type: 'button', class: `${rail ? 'btn ' : ''}${g.throwMode === v ? 'on' : ''}`, role: 'radio', 'aria-checked': String(g.throwMode === v), 'data-value': v,
        'aria-label': label, onclick: () => { g.setThrowMode(v); },
      }, rail ? h('span', { class: 'ico', html: ICONS[icon] }) : null, rail ? h('span', { class: 'lbl' }, label) : label));
    }
  }

  /** A zoom button: a step on press, then a smooth zoom that speeds up while held. */
  zoomHold(dir, id, icon, label) {
    const g = this.game;
    const b = h('button', { type: 'button', id, class: 'zbtn', 'aria-label': label, title: `${label} (hold to keep going)`, html: ICONS[icon] });
    let raf = 0, t0 = 0, last = 0;
    const zoom = (k) => g.zoomAt(k, g.camera.w / 2, g.camera.h / 2);
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
      last = now;
      const held = (now - t0) / 1000;
      // After a short pause, ×3.3 a second, rising to ×150 a second after 2 s.
      if (held > 0.3) zoom(Math.exp(dir * Math.min(5, 1.2 + (held - 0.3) * 2.2) * dt));
      raf = requestAnimationFrame(tick);
    };
    const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; b.classList.remove('active'); };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      try { b.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
      stop();
      b.classList.add('active');
      zoom(dir > 0 ? 1.35 : 1 / 1.35);
      t0 = last = performance.now();
      raf = requestAnimationFrame(tick);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, stop);
    b.addEventListener('contextmenu', (e) => e.preventDefault()); // no long-press menu
    b.addEventListener('click', (e) => { e.stopPropagation(); if (e.detail === 0) zoom(dir > 0 ? 1.35 : 1 / 1.35); }); // keyboard
    return b;
  }

  /** Keep the zoom buttons at the right middle, just above whatever else is there. */
  placeZoom() {
    const z = this.zoomEl;
    if (!z) return;
    const land = window.innerWidth > window.innerHeight && window.innerHeight <= 520;
    const shown = (el) => el && !el.classList.contains('hidden') && el.offsetParent;
    const rail = shown(this.throwSwitch) ? this.throwSwitch : null;
    z.style.right = '';
    // The world editor, the creation panel and the orbit helper leave the map
    // usable: keep + / − just above (or, in landscape, beside) them.
    const panel = ['build-panel', 'orbit-helper'].map((id) => document.getElementById(id)).find((el) => shown(el));
    const over = this.sheet && this.sheetEl.classList.contains('lift') ? this.sheetEl : panel;
    // Above a sheet only when it is placed clear of it (not over the menu, say).
    z.classList.toggle('over-sheet', !!over);
    if (over) {
      const r = over.getBoundingClientRect();
      if (land) {
        z.style.right = `${Math.round(window.innerWidth - r.left + 10)}px`;
        z.style.top = ''; z.style.transform = '';
      } else {
        z.style.top = `${Math.max(70, Math.round(r.top - 12 - z.offsetHeight))}px`;
        z.style.transform = 'none';
      }
      return;
    }
    if (land) {
      // Landscape: under the Throw / Sling / Look buttons when they show.
      if (!rail) { z.style.top = ''; z.style.transform = ''; return; }
      z.style.top = `${Math.round(rail.getBoundingClientRect().bottom + 8)}px`;
      z.style.transform = 'none';
      return;
    }
    // Portrait: just above them (or above the edit button), else in the middle.
    const edit = document.getElementById('btn-edit');
    const above = rail || (shown(edit) ? edit : null);
    if (!above) { z.style.top = ''; z.style.transform = ''; return; }
    const r = above.getBoundingClientRect();
    z.style.top = `${Math.max(70, Math.round(r.top - 8 - z.offsetHeight))}px`;
    z.style.transform = 'none';
  }

  onGame(type, data) {
    if (type === 'throwMode') {
      this.renderThrowSwitch();
      const pb = this.placebar.querySelector('.seg');
      if (pb) this.renderThrowSwitch(pb);
      this.toast({ sling: 'Slingshot: pull back from the astronaut and let go', look: 'Look: touching the astronaut just moves the view', throw: 'Throw: grab the astronaut, flick and let go' }[this.game.throwMode]);
    }
    if (type === 'warp') this.refreshWarp();
    if (type === 'follow' || type === 'explorer' || type === 'reset') this.refreshMode();
    if (type === 'select') this.showCard(data);
    if (type === 'select' || type === 'follow' || type === 'explorer' || type === 'bodies' || type === 'reset') this.build?.refreshSide();
    if (type === 'toast') this.toast(data.text, data.kind);
    if (type === 'modelTap') this.openModelMenu(data);
    if ((type === 'models' || type === 'reset') && this.modelMenu && !this.game.models.includes(this.modelMenu.model)) this.closeModelMenu();
    if (type === 'bodies' && this.sheet === 'worlds') this.openWorlds();
    if (type === 'reset') this.showCard(null);
  }

  // ---- the menu over a tapped model (resize only; the view stays put) --

  openModelMenu(m) {
    this.closeModelMenu();
    const base = m.meta.size;
    const el = h('div', { id: 'model-menu', class: 'panel', role: 'dialog', 'aria-label': `${m.meta.name} menu` });
    // A re-centring (relative) slider: each time the menu opens, the thumb
    // starts in the middle at the model's size now, with 100× smaller to its
    // left and 100× bigger to its right. Slide to the end, close, tap the
    // model again: the thumb is back in the middle and you can keep going.
    const cur = m.size;
    const size = slider('Size', {
      min: Math.max(MODEL_MIN, cur / 100), max: Math.min(modelMax(m.meta), cur * 100), log: true, value: cur, id: 'mm-size',
      fmt: (v) => fmtDistance(v),
      right: (v) => { const k = v / base; return `${k < 10 ? k.toPrecision(k < 0.01 ? 1 : 2).replace(/\.0+$/, '') : Math.round(k).toLocaleString('en-US')}×`; },
      oninput: (v) => { m.scale = v / base; },
    });
    el.append(
      h('div', { class: 'mm-head' }, h('b', {}, m.meta.name),
        h('button', { type: 'button', class: 'mm-close', 'aria-label': 'Close', id: 'mm-close', onclick: () => this.closeModelMenu(), html: ICONS.close || '×' })),
      size);
    // Taps on the menu stay on the menu.
    for (const ev of ['pointerdown', 'pointerup', 'wheel']) el.addEventListener(ev, (e) => e.stopPropagation());
    this.root.append(el);
    this.modelMenu = { el, model: m };
    const follow = () => {
      if (!this.modelMenu || this.modelMenu.el !== el) return;
      this.placeModelMenu();
      requestAnimationFrame(follow);
    };
    follow();
  }

  placeModelMenu() {
    const { el, model } = this.modelMenu;
    const sc = model.screen;
    if (!this.game.models.includes(model)) { this.closeModelMenu(); return; }
    el.classList.toggle('off', !sc);
    if (!sc) return;
    const W = window.innerWidth, H = window.innerHeight;
    const w = el.offsetWidth, hh = el.offsetHeight;
    const x = clamp(sc.x - w / 2, 8, W - w - 8);
    let y = (sc.top ?? sc.y - sc.r) - hh - 12;
    if (y < 8) y = Math.min(H - hh - 8, sc.y + sc.r + 12);
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  closeModelMenu() {
    if (!this.modelMenu) return;
    this.modelMenu.el.remove();
    this.modelMenu = null;
  }

  refreshWarp() {
    const g = this.game;
    this.playBtn.innerHTML = `<span class="ico">${g.paused ? ICONS.play : ICONS.pause}</span>`;
    this.playBtn.setAttribute('aria-label', g.paused ? 'Play' : 'Pause');
  }

  refreshMode() {
    const g = this.game;
    const following = g.follow?.type === 'explorer';
    // His controls stay while you play as him, even after panning away.
    const astro = following || (g.astroFocus && !!g.explorer.home);
    this.controls.classList.toggle('hidden', !astro);
    this.throwSwitch.classList.toggle('hidden', !astro);
    this.centerBtn.classList.toggle('hidden', following);
    this.hud.classList.toggle('hidden', !astro);
    this.root.classList.toggle('astro-mode', astro);
    if (astro) this.showCard(null);
    this.engineBtn.querySelector('.lbl').textContent = ENGINES[this.game.explorer.engine].label;
  }

  toggleEngine() {
    const ex = this.game.explorer;
    ex.engine = ex.engine === 'jetpack' ? 'rocket' : 'jetpack';
    this.refreshMode();
    this.toast(ex.engine === 'rocket' ? 'Rocket: 4 g of thrust, enough to reach orbit' : 'Jetpack: 1.5 g of thrust, for hopping around');
  }

  tick() {
    const g = this.game;
    this.placeZoom();
    this.build?.tickTemp();
    const d = g.date();
    this.dateEl.textContent = d.toISOString().slice(0, 16).replace('T', ' ');
    const w = g.warp;
    let label = g.paused ? 'Paused' : warpLabel(w);
    if (!g.paused && g.limited) label = `max ${fmtDuration(Math.max(1, g.effectiveWarp))}/s`;
    if (!g.paused && g.flightCapped) label = '1× in flight';
    // How wide the view is, so you can feel the scale at any zoom.
    this.warpEl.textContent = `${label} · ${fmtDistance(g.camera.span)}`;
    this.warpEl.title = 'Time speed · width of the view';
    if (!this.controls.classList.contains('hidden')) this.updateHud();
    if (this.cardBody && !this.card.classList.contains('hidden')) this.updateCardLive();
  }

  updateHud() {
    const g = this.game;
    const ex = g.explorer;
    const b = ex.home;
    if (!b) return;
    const r = ex.r;
    const gl = b.gm / (r * r);
    const alt = ex.altitude();
    const w = g.sys.planarSpin(b);
    const vs = Math.hypot(ex.vx + w * ex.py, ex.vy - w * ex.px);
    const light = g.scene.lightDir(g.sys, b);
    const [ux, uy] = ex.up();
    const sunUp = ux * light[0] + uy * light[1];
    const airAlt = r - b.radius;
    const inAir = b.atmo && airAlt < atmosphereTop(b);
    let temp;
    if (b.kind === 'star') temp = b.temp.day;
    else if (!inAir && (b.atmo || airAlt > b.radius * 0.2)) {
      const s = g.scene.starFor(g.sys, b);
      const dAU = s ? Math.hypot(s.x - b.x, s.y - b.y) / AU : 1;
      temp = 278 / Math.sqrt(Math.max(dAU, 0.01));
    } else {
      temp = b.temp.night + (b.temp.day - b.temp.night) * Math.sqrt(Math.max(0, sunUp));
      // Up in the air: the air temperature at that height (cold tropopause,
      // warm stratopause, hot thermosphere on Earth).
      if (inAir && airAlt > 100) temp *= airTemp(b, airAlt) / airTemp(b, 0);
    }
    const inside = airAlt < 0 && isFluidWorld(b) ? interiorAt(b, r) : null;
    if (inside) temp = inside.T;
    // A world a star has made red-hot: the ground glows at up to ~1,900 K, and so does the air over it.
    if (b.scorch > 0.02 && hasSolidSurface(b)) {
      const above = Math.max(0, airAlt - (ex.groundAt ? ex.groundAt(ex.phiB) : 0));
      const k = Math.pow(Math.min(1, b.scorch / 1.6), 0.8) * Math.exp(-above / (b.atmo ? 3000 : 300));
      temp += (1900 - temp) * k;
    }
    const wet = !ex.held && !ex.grounded && ex.water?.sub > 0;
    // Standing: how deep the water is right where his feet are.
    let standDepth = 0;
    if (ex.grounded && !ex.held) {
      const oc = ex.oceanHere();
      const sea = oc && oc.etaAt(ex.arcS(), g.sys.t);
      if (sea?.wet) standDepth = sea.eta - ex.groundAt(ex.phiB);
    }
    let title = ex.held ? `In your hand · ${b.name}` : ex.grounded ? (standDepth > 1.6 ? `On the sea bed · ${b.name}` : standDepth > 0.05 ? `Wading · ${b.name}` : `On ${b.name}`)
      : wet ? (ex.water.depth > 1.9 ? `Underwater · ${b.name}` : `Swimming · ${b.name}`) : `Flying · ${b.name}`;
    if (inside && !ex.held) title = vs < 0.5 && inside.rho > 300 ? `Floating inside ${b.name}` : `Diving into ${b.name}`;
    const rows = [
      [title, ''],
      ['Altitude', hasSolidSurface(b) || alt > 0 ? fmtDistance(Math.max(0, alt)) : `${fmtDistance(-alt)} below ${b.kind === 'star' ? 'the surface' : 'cloud tops'}`],
      ['Speed', fmtSpeed(vs)],
      ['Gravity', `${gl.toFixed(gl < 1 ? 3 : 2)} m/s² · ${(gl / G0).toFixed(2)} g`],
      ['Feels like', `${ex.grounded ? (gl / G0).toFixed(2) : ex.gForce.toFixed(2)} g`],
      ['Temp', fmtTemp(temp)],
      ['Air', inAir ? fmtPressure(airPressure(b, airAlt)) : 'Vacuum'],
    ];
    if (inside) {
      const gi = inside.g;
      rows[3] = ['Gravity', `${gi.toFixed(gi < 1 ? 3 : 2)} m/s² · ${(gi / G0).toFixed(2)} g`];
      rows.push(['Density', `${inside.rho < 10 ? inside.rho.toFixed(2) : Math.round(inside.rho)} kg/m³`]);
      rows.push(['Layer', interiorLayer(b, inside.p, inside.T, inside.f)]);
    }
    if (!ex.grounded && !inside) {
      const o = ex.orbitInfo();
      if (o.bound && o.periapsis > 0) rows.push(['Orbit', `Pe ${fmtDistance(o.periapsis)} · Ap ${fmtDistance(o.apoapsis)}`]);
      else if (!o.bound) rows.push(['Orbit', 'Escape trajectory']);
    }
    if (!ex.grounded) {
      if (ex.mach > 0.5) rows.push(['Mach', ex.mach.toFixed(ex.mach < 10 ? 2 : 1)]);
      if (ex.heatFlux > 1e3) rows.push(['Heating', fmtFlux(ex.heatFlux)]);
      if (ex.skinT > 320) rows.push(['Suit skin', `${Math.round(ex.skinT - 273.15)} °C ${ex.suit === 'real' && ex.heat > 0.6 ? '⚠' : ''}`]);
    }
    this.hud.innerHTML = '';
    const [t] = rows.shift();
    this.hud.append(h('div', { class: 'hud-title' }, t));
    if (this.hudFull) {
      for (const [k, v] of rows) this.hud.append(h('div', { class: 'row' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v)));
      return;
    }
    // Compact: short values in two columns; tap for the full list.
    const short = (d) => (d < 1e3 ? `${Math.round(d)} m` : d < 1e5 ? `${(d / 1e3).toFixed(1)} km` : `${Math.round(d / 1e3).toLocaleString()} km`);
    const gNow = inside ? inside.g : gl;
    const p = inside ? inside.p : inAir ? airPressure(b, airAlt) : 0;
    const cells = [
      [inside || wet ? 'Depth' : 'Alt', inside ? short(-airAlt) : wet ? `${Math.max(0, ex.water.depth).toFixed(1)} m` : short(Math.max(0, alt))],
      ['Speed', fmtSpeed(vs)],
      ['Gravity', `${(gNow / G0).toFixed(2)} g`],
      ['Temp', `${Math.round(temp - 273.15)} °C`],
    ];
    if (p > 0) cells.push(['Air', fmtPressure(p)]);
    if (!ex.grounded && !ex.held && ex.gForce > 1.5) cells.push(['Load', `${ex.gForce.toFixed(1)} g`]);
    if (!ex.grounded && ex.mach > 0.8) cells.push(['Mach', ex.mach.toFixed(ex.mach < 10 ? 1 : 0)]);
    if (!ex.grounded && ex.skinT > 320) cells.push(['Skin', `${Math.round(ex.skinT - 273.15)} °C${ex.suit === 'real' && ex.heat > 0.6 ? ' ⚠' : ''}`]);
    const grid = h('div', { class: 'hud-grid' });
    for (const [k, v] of cells) grid.append(h('div', { class: 'cell' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v)));
    this.hud.append(grid);
    if (inside) this.hud.append(h('div', { class: 'hud-note' }, interiorLayer(b, inside.p, inside.T, inside.f)));
  }

  // ---- selected body card --------------------------------------------

  showCard(b) {
    this.cardBody = b;
    if (!b || this.game.follow?.type === 'explorer') { this.card.classList.add('hidden'); return; }
    const g = this.game;
    const s = surfaceStats(b.gm, b.radius);
    this.card.innerHTML = '';
    this.cardLive = h('div', { class: 'card-live' });
    this.card.append(
      h('div', { class: 'card-head' },
        h('span', { class: 'dot', style: `background:${b.color}` }),
        h('div', { class: 'card-title' }, h('strong', {}, b.name),
          h('span', { class: 'sub' }, `${b.kind === 'star' ? 'g' : 'Gravity'} ${s.g.toFixed(2)} m/s² · ${fmtDistance(b.radius)} radius`)),
        btn('', 'close', () => g.select(null), 'icon-only ghost', 'card-close')),
      this.cardLive,
      h('div', { class: 'card-actions' },
        btn('Go to', 'target', () => g.followBody(b, true), '', 'card-goto'),
        btn(hasSolidSurface(b) ? 'Land' : 'Dive', 'land', () => g.landOn(b), '', 'card-land'),
        btn('Orbit', 'orbit', () => g.orbitAround(b), '', 'card-orbit'),
        btn('Details', 'info', () => this.openDetails(b), '', 'card-details')));
    this.updateCardLive();
    this.card.classList.remove('hidden');
  }

  updateCardLive() {
    const b = this.cardBody;
    if (!b || !b.alive) { this.card.classList.add('hidden'); return; }
    const p = this.game.hier.get(b)?.parent;
    this.cardLive.textContent = p ? `${fmtDistance(Math.hypot(b.x - p.x, b.y - p.y))} from ${p.name} · ${fmtSpeed(Math.hypot(b.vx - p.vx, b.vy - p.vy))}` : b.blurb;
  }

  // ---- sheets ---------------------------------------------------------

  openSheet(id, title, content, opts = {}) {
    if (this.sheet === 'world' && id !== 'world') this.game.viewLift = 0;
    this.sheet = id;
    this.sheetEl.classList.toggle('lift', !!opts.lift);
    this.scrim.classList.toggle('clear', !!opts.lift);
    this.sheetEl.innerHTML = '';
    this.sheetEl.append(
      h('div', { class: 'sheet-head' }, h('h2', {}, title), btn('', 'close', () => this.closeSheet(), 'icon-only ghost', 'sheet-close')),
      h('div', { class: 'sheet-body' }, content));
    this.sheetEl.classList.remove('hidden');
    this.scrim.classList.remove('hidden');
    this.root.classList.add('sheet-open');
  }

  closeSheet() {
    if (this.sheet === 'world') this.game.viewLift = 0;
    this.sheet = null;
    this.sheetEl.classList.add('hidden');
    this.scrim.classList.add('hidden');
    this.root.classList.remove('sheet-open');
    this.build?.refreshSide();
  }

  openDetails(b) {
    const rows = bodyStats(this.game, b);
    this.openSheet('details', b.name, [
      b.blurb ? h('p', { class: 'blurb' }, b.blurb) : null,
      h('table', { class: 'stats' }, rows.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v)))),
      h('div', { class: 'row-btns' },
        btn('Go to', 'target', () => { this.closeSheet(); this.game.followBody(b, true); }, 'primary'),
        btn('Remove', 'trash', () => {
          if (confirm(`Remove ${b.name} from the simulation?`)) { this.closeSheet(); this.game.removeBody(b); }
        }, 'danger', 'btn-remove')),
    ]);
  }

  openWorlds() {
    const g = this.game;
    const list = h('div', { class: 'groups' });
    const groups = [...GROUPS, { id: 'custom', label: 'Your creations' }];
    for (const gr of groups) {
      const bodies = g.sys.bodies.filter((b) => (b.custom ? 'custom' : b.group) === gr.id);
      if (!bodies.length) continue;
      list.append(h('h3', {}, gr.label));
      const grid = h('div', { class: 'list' });
      for (const b of bodies) {
        const s = surfaceStats(b.gm, b.radius);
        grid.append(h('button', {
          class: 'item', type: 'button', 'data-body': b.id,
          onclick: () => { this.closeSheet(); g.followBody(b, true); g.select(b); },
        }, h('span', { class: 'dot', style: `background:${b.color}` }),
        h('span', { class: 'name' }, b.name),
        h('span', { class: 'meta' }, `${s.g.toFixed(2)} m/s²`)));
      }
      list.append(grid);
    }
    this.openSheet('worlds', 'Worlds', [h('p', { class: 'hint' }, 'Everything is at real size and distance. Tap a world to fly to it. Gravity shown is at the surface.'), list]);
  }

  /** Tap anywhere to drop the astronaut there. */
  startPlacingAstronaut() {
    const g = this.game;
    this.closeSheet();
    const cancel = () => { g.placing = null; this.placebar.classList.add('hidden'); this.root.classList.remove('placing'); };
    this.root.classList.add('placing');
    this.placebar.innerHTML = '';
    this.placebar.append(
      h('span', { class: 'msg' }, 'Tap anywhere to place him'),
      (() => { const sw = h('div', { class: 'seg mini' }); this.renderThrowSwitch(sw); return sw; })(),
      g.explorer.home && g.explorer.alive ? btn('Go to him', 'target', () => { cancel(); g.followExplorer(true); }, '', 'btn-astro-goto') : null,
      btn('More', null, () => { cancel(); this.openAstronaut(); }, '', 'btn-astro-more'),
      btn('', 'close', cancel, 'icon-only', 'btn-cancel-astro'));
    this.placebar.classList.remove('hidden');
    g.placing = {
      tap: (p) => { cancel(); g.placeExplorerAt(p[0], p[1]); },
      down: null, drag: null, up: () => {},
    };
  }

  openAstronaut() {
    const g = this.game;
    const ex = g.explorer;
    const solid = g.sys.bodies.filter((b) => b.kind !== 'star').sort((a, b) => b.gm / b.radius ** 2 - a.gm / a.radius ** 2);
    const grid = h('div', { class: 'list' });
    for (const b of solid) {
      const gs = b.gm / b.radius ** 2;
      grid.append(h('button', {
        class: 'item', type: 'button', 'data-land': b.id,
        onclick: () => { this.closeSheet(); g.landOn(b); },
      }, h('span', { class: 'dot', style: `background:${b.color}` }), h('span', { class: 'name' }, b.name),
      h('span', { class: 'meta' }, hasSolidSurface(b) ? `${gs.toFixed(2)} m/s²` : 'no surface')));
    }
    this.openSheet('astro', 'Astronaut', [
      h('div', { class: 'row-btns' },
        btn('Go to astronaut', 'astronaut', () => { this.closeSheet(); g.followExplorer(true); }, 'primary', 'btn-goto-astro'),
        btn(`Engine: ${ENGINES[ex.engine].label}`, 'flame', () => { this.toggleEngine(); this.openAstronaut(); })),
      h('h3', {}, 'Suit'),
      seg([['tough', 'Dive suit (survives anything)'], ['real', 'Real spacesuit']], ex.suit, (v) => { ex.suit = v; this.openAstronaut(); }, 'suit'),
      h('p', { class: 'hint' }, ex.suit === 'tough'
        ? 'Throw him into a gas giant and he sinks through the cloud decks into the hot, crushing depths until the fluid is as dense as he is and he floats.'
        : 'A real suit chars through at about 430 °C skin temperature: a fast entry from orbit burns it up near 90 km. It is crushed at 100 bar, about 150 km down inside Jupiter, and Venus\'s 460 °C air cooks it.'),
      h('h3', {}, 'Time'),
      h('label', { class: 'switch' }, Object.assign(h('input', { type: 'checkbox', id: 'slow-low', onchange: (e) => g.setSlowLow(e.target.checked) }), { checked: !!g.slowLow }),
        h('span', {}, 'Slow to 1× for low flights')),
      h('p', { class: 'hint' }, `Now: ${ex.grounded ? 'standing on' : 'near'} ${ex.home?.name}. Hold Left/Right to walk, Jump to hop, hold Thrust to fly; Left/Right tilt the thrust in the air. Press and drag the astronaut himself to pick him up and throw him: flick hard enough and he leaves orbit. The rocket can reach orbit too.`),
      h('h3', {}, 'Land on (strongest gravity first)'),
      grid,
    ]);
  }

  openView() {
    const g = this.game;
    const tiltIn = h('input', { type: 'range', min: 0, max: 75, value: Math.round((g.tilt || 0) * 180 / Math.PI), id: 'tilt' });
    tiltIn.addEventListener('input', () => { g.tilt = (+tiltIn.value * Math.PI) / 180; });
    const toggle = (label, get, set, id) => {
      const c = h('input', { type: 'checkbox', id });
      c.checked = get();
      c.addEventListener('change', () => set(c.checked));
      return h('label', { class: 'switch' }, c, h('span', {}, label));
    };
    this.openSheet('view', 'View', [
      h('label', { class: 'field' }, h('span', {}, '3D tilt'), tiltIn),
      toggle('Names and markers', () => g.scene.showLabels, (v) => { g.scene.showLabels = v; }, 'opt-labels'),
      toggle('Orbit lines', () => g.scene.showOrbits, (v) => { g.scene.showOrbits = v; }, 'opt-orbits'),
      toggle('Impact sounds', () => sound.on, (v) => { sound.on = v; if (v) sound.unlock(); }, 'opt-sound'),
      toggle('Light mode (smoother screen recording)', () => !!g.lite, (v) => {
        g.lite = v;
        try { localStorage.setItem('solarspace.lite', v ? '1' : '0'); } catch { /* private mode */ }
        window.dispatchEvent(new Event('resize'));
      }, 'opt-lite'),
      h('h3', {}, 'Jump to'),
      h('div', { class: 'row-btns' },
        btn('Inner planets', null, () => { this.closeSheet(); g.followBody(g.sys.get('sun') || g.sys.bodies[0], false); g.zoomTarget = Math.min(g.camera.w, g.camera.h) / (3.4 * AU); }),
        btn('Whole system', null, () => { this.closeSheet(); g.followBody(g.sys.get('sun') || g.sys.bodies[0], false); g.zoomTarget = Math.min(g.camera.w, g.camera.h) / (65 * AU); }),
        btn('Earth & Moon', null, () => { const e = g.sys.get('earth'); if (e) { this.closeSheet(); g.followBody(e, false); g.zoomTarget = Math.min(g.camera.w, g.camera.h) / (9e8); } })),
    ]);
  }

  openMenu() {
    const g = this.game;
    const slots = h('div', { class: 'list' });
    for (const n of [1, 2, 3]) {
      const key = `solarspace.slot${n}`;
      const raw = localStorage.getItem(key);
      let info = 'Empty';
      if (raw) { try { const d = JSON.parse(raw); info = new Date(d.savedAt).toLocaleString(); } catch { info = 'Saved'; } }
      slots.append(h('div', { class: 'slot' },
        h('span', { class: 'name' }, `Slot ${n}`), h('span', { class: 'meta' }, info),
        btn('Save', 'save', () => {
          localStorage.setItem(key, JSON.stringify({ ...g.serialize(), savedAt: Date.now() }));
          this.toast(`Saved to slot ${n}`); this.openMenu();
        }, 'small', `save-${n}`),
        raw ? btn('Load', null, () => { try { g.load(JSON.parse(raw)); this.closeSheet(); this.toast(`Loaded slot ${n}`); } catch (e) { this.toast(`Could not load: ${e.message}`, 'error'); } }, 'small', `load-${n}`) : null));
    }
    const fileIn = h('input', { type: 'file', accept: '.json,application/json', class: 'hidden', id: 'file-in' });
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files[0];
      if (!f) return;
      try { g.load(JSON.parse(await f.text())); this.closeSheet(); this.toast('Loaded'); } catch (e) { this.toast(`Could not load: ${e.message}`, 'error'); }
    });
    this.openSheet('menu', 'Solar Sandbox: Space', [
      h('h3', {}, 'Save and load'),
      slots,
      h('div', { class: 'row-btns' },
        btn('Export file', null, () => {
          const blob = new Blob([JSON.stringify(g.serialize())], { type: 'application/json' });
          const a = h('a', { href: URL.createObjectURL(blob), download: 'my-solar-system.solarspace.json' });
          document.body.append(a); a.click(); a.remove();
        }),
        btn('Import file', null, () => fileIn.click()), fileIn),
      h('h3', {}, 'Start over'),
      h('div', { class: 'row-btns' }, btn('Reset to the real Solar System', null, () => { if (confirm('Reset everything?')) { g.reset(); this.closeSheet(); } }, 'danger', 'btn-reset')),
      h('h3', {}, 'About'),
      h('p', { class: 'hint' }, 'Created by WPCons-fan. Real masses, sizes, distances, spins and surface gravity from NASA/JPL data; every world pulls on every other with Newton\'s law. Terrain, textures and code are original.'),
    ]);
  }

  // ---- create ---------------------------------------------------------

  /** Create: the build tray of worlds (see build.js). */
  openCreate() {
    if (this.build.active) this.build.close(); else this.build.open();
  }

  /**
   * Pop-up messages are switched off: the screen stays clear while you play.
   * Only a failed load still says why, since nothing else would show it.
   */
  toast(text, kind = 'info') {
    if (kind !== 'error') return;
    const t = h('div', { class: `toast ${kind}` }, text);
    this.toasts.append(t);
    while (this.toasts.children.length > 3) this.toasts.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 3200);
    setTimeout(() => t.remove(), 3700);
  }
}

