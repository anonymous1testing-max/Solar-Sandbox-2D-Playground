// Solar Sandbox: Space — what blasts and heat do to the models.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Ported from the author's Globe Playground (MODFX and the v120 thermal model):
//
// - Every impact big enough (over 1 t of TNT) sends out an air shockwave:
//   Kinney–Graham overpressure with Sachs scaling for the world's air, against
//   a model's strength (34 kPa, wood-frame buildings). The shock arrives at
//   (six times) its real speed. Close to the crater, ejecta and the crater
//   itself take over; a thermal flash scorches first, at light speed.
// - A model is shaken and damaged a little or a lot (scratched, scorched,
//   cracked, dented, blown open) and only shattered when one blast is far
//   beyond what it can take (4× its limit) or its integrity is used up. Then
//   it is cut along its own triangles into debris that the blast wind
//   throws out, which flies, drags, bounces, settles, or floats and sinks.
// - Heat (from a star, fire, or a fireball): each model has a temperature,
//   a skin that burns off, a body that is ablated away, fuel and fire. Fire
//   needs oxygen (Earth); air and water cool, big things heat and cool
//   slowly. A model that burns right through is gone, in a last puff of ash.

import { clamp, TAU } from '../core/units.js';
import { surfaceOf } from '../physics/explorer.js';
import { airDensity, soundSpeed as cSound, hasSolidSurface } from './terrain.js';
import { oceanOf } from './ocean.js';
import { fracture } from './fracture.js';
import { StellarEvent, stellarHeat, stellarFeed } from './stellar.js';
import { frameToSpace } from './models.js';
import { sound } from '../core/sound.js';

export const STR = [7, 34, 140, 700]; // kPa: fragile, normal, hardened, bunker
const SHATTER_S = 4;
const SHOCK_X = 6; // Globe Playground's default: the shock is shown 6× faster than real
const MAXF = 900;
const rnd = (a, b) => a + Math.random() * (b - a);
const sat = (a, b) => 1 - (1 - a) * (1 - b);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const cnt = (x, budget) => Math.max(0, Math.min(budget, Math.floor(x) + (Math.random() < x % 1 ? 1 : 0)));

/** Kinney–Graham: peak overpressure / ambient at scaled distance Z (m/kg^⅓). */
export const KG = (Z) => {
  const a = Z / 4.5, b = Z / 0.048, c = Z / 0.32, d = Z / 1.35;
  return (808 * (1 + a * a)) / (Math.sqrt(1 + b * b) * Math.sqrt(1 + c * c) * Math.sqrt(1 + d * d));
};
export const soundSpeed = (b) => (airDensity(b, 0) > 1e-3 ? cSound(b, 0) || 330 : 0);
export const gravity = (b) => b.gm / (b.radius * b.radius);
/** Air relative to Earth's at sea level (0 with no air). */
export const airRel = (b, y = 0) => { const r = airDensity(b, Math.max(0, y)); return r > 1e-3 ? clamp(r / 1.2, 0.001, 80) : 0; };
const oxygen = (b) => (b.look || b.id) === 'earth';

export const dmgOf = (m) => m.dmg || (m.dmg = { t: 0, scr: 0, burn: 0, crk: 0, hol: 0, dent: 0, heat: 0, seed: rnd(0, 40), sm: 0, skin: 0, deep: 0, Tg: 0, char: 0, glow: 0 });
export const thOf = (m) => m._th || (m._th = { T: 0, skin: 0, deep: 0, fuel: 1, fire: 0, flux: 0, prox: 0, ins: 0, dS: 0, aw: [0, 1], ev: null, pulse: 0, said: 0 });

const wrapS = (s, C) => ((s % C) + C) % C;
/** Signed distance along the surface from a to b. */
export function dS(a, b, C) { let d = (b - a) % C; if (d > C / 2) d -= C; else if (d < -C / 2) d += C; return d; }

/** The middle of a model (s, y), its size and half-height. */
export function centre(m) { const H = m.dims().h; return { s: m.s, y: m.y + H / 2, L: m.size, H }; }

export class ModelFx {
  /** game: needs .models, .sys, .impactFx (particles), .emit(), .explorer. */
  constructor(game) {
    this.game = game;
    this.q = [];
    this.clock = 0;
    this.frags = [];
    this.stars = [];
    this.rifts = [];
    this.booms = [];
    this.flash = 0; // screen flash (0..1) and its colour
    this.flashCol = '255,245,225';
    this.glow = 0; // screen glow from being inside a star
    this.scorches = []; // dark burn marks on the ground
    this.dries = []; // seas flowing back in
  }

  get busy() { return true; }

  toast(text) { try { this.game.emit('toast', { text }); } catch { /* no UI */ } }

  /** Particles through the impact system's emitter. */
  em(kind, body, s, y, vs, vy, life, s0, s1, o = {}) {
    this.game.impactFx?.emit({ kind, body, s, y, vs, vy, life, s0, s1, drag: o.drag ?? 0, buoy: o.buoy ?? 0, gr: o.gr ?? 0, col: o.col, rise: o.rise ?? 0 });
  }

  ground(body, s) {
    const R = body.radius;
    return surfaceOf(body).heightAt(wrapS(s, TAU * R) / R, 2);
  }

  // ---------- shockwaves ----------------------------------------------

  /**
   * An impact: o = { body, s, y, Mt, Rc (m), type 1 land / 2 water, src (model) }.
   * Globe Playground's MODFX.hit: blast, ejecta, crater and heat events for
   * every model, queued to arrive with the shock front.
   */
  blast(o) {
    const b = o.body, R = b.radius, C = TAU * R, g = gravity(b);
    const pr = airRel(b, o.y);
    let W = 0;
    if (pr > 0) { const eta = o.type === 3 ? 0.8 : o.type === 2 ? 0.35 : 0.5; W = (o.Mt * 1e9 * eta) / pr; }
    const c0 = soundSpeed(b) || 340;
    const Rc = o.type === 3 ? 0 : o.Rc || 0;
    for (const m of this.game.models) {
      if (m.body !== b || m.held || m.frozen) continue;
      if (o.src && m === o.src && o.type === 2) continue;
      const c = centre(m);
      const d = Math.max(Math.hypot(dS(o.s, c.s, C), c.y - o.y) - 0.5 * c.L, 0.3);
      let s = 0, kind = 'blast', u = 0, delay = 0, dp = 0, tau = 1;
      if (pr > 0) {
        const cw = Math.cbrt(Math.max(W, 1));
        const ratio = KG(d / cw);
        const U2 = c0 * Math.sqrt(1 + 0.857 * ratio * 0.5);
        dp = ratio * 101.3 * pr;
        s = dp / STR[m.st ?? 1];
        delay = d / U2 / SHOCK_X;
        u = (c0 * ((5 * ratio) / 7)) / Math.sqrt(1 + (6 * ratio) / 7);
        tau = clamp(2e-3 * cw * (1 + d / cw / 20), 0.05, 30);
      }
      if (Rc > 0) {
        const Rej = 2.2 * Rc * Math.pow(34 / STR[m.st ?? 1], 0.2);
        const se = Math.pow(Rej / Math.max(d, 0.1), 2.5) * (o.type === 2 ? 0.15 : 1);
        if (d < Rc && o.type !== 2) { s = Math.max(s, 6); kind = 'crater'; u = Math.min(2500, 300 + 400 * Math.log10(1 + o.Mt)); delay = Math.min(delay || 1, 0.3); }
        else if (se > s) { s = se; kind = 'ejecta'; u = Math.min(1500, Math.sqrt(g * d)); delay = (Math.sqrt((2 * d) / g) / SHOCK_X) * 0.5; }
      }
      let th = 0;
      if (pr > 0 && W > 1) {
        const Rf = 100 * Math.pow(W / 1e9, 0.4) * (o.type === 3 ? 1.6 : o.type === 2 ? 0.6 : 1);
        th = clamp(0.35 * Math.pow((55 * Rf) / Math.max(d, 0.1), 2), 0, 1);
        if (th < 0.04) th = 0;
      }
      if (th > 0) this.q.push({ m, at: this.clock + 0.03, kind: 'heat', th, o });
      if (s < 0.08) continue;
      this.q.push({ m, at: this.clock + delay, s, u, kind, dp, tau, o });
    }
    // The astronaut is shoved by the blast wind (and thrown near the crater).
    const ex = this.game.explorer;
    if (ex && ex.home === b && ex.alive && !ex.held) {
      const ds = dS(o.s, ex.arcS(), C), dist = Math.max(Math.hypot(ds, ex.heightAboveDatum() - o.y), 0.3);
      let vp = 0;
      if (pr > 0 && W > 1) { const ratio = KG(dist / Math.cbrt(W)); vp = ((c0 * ((5 * ratio) / 7)) / Math.sqrt(1 + (6 * ratio) / 7)) * 0.3; }
      if (Rc > 0) { const q = dist < Rc ? 1 : Math.pow(Rc / dist, 1.5); vp = Math.max(vp, Math.min(30, (o.type === 2 ? 4 : 10) * q)); }
      vp = Math.min(vp, 60);
      if (vp >= 0.05) this.q.push({ astro: true, at: this.clock + (pr > 0 ? dist / c0 / SHOCK_X : 0.05), vp, dir: Math.sign(ds || 1) });
    }
  }

  apply(ev) {
    if (ev.astro) { this.pushAstronaut(ev.vp, ev.dir); return; }
    const m = ev.m;
    if (!this.game.models.includes(m) || m.held || m.frozen) return;
    const D = dmgOf(m);
    const c = centre(m), C = TAU * m.body.radius;
    const away = Math.sign(dS(ev.o.s, c.s, C) || 1);
    if (ev.kind === 'heat') {
      D.burn = sat(D.burn, ev.th); D.heat = Math.max(D.heat, ev.th * 0.9);
      if (ev.th > 0.5 && !D.said) { D.said = 1; this.toast(`🔥 ${m.meta.name} is scorched by the fireball`); }
      return;
    }
    if (ev.s >= SHATTER_S || this.hurt(m, ev)) { this.shatter(m, ev); return; }
    const s = ev.s;
    // Jolt / wobble: it rocks and hops.
    const k = clamp(0.25 + 1.1 * s, 0.2, 2.8);
    m.vy += k * c.L * 0.02 * 10;
    m.angV += -away * k + rnd(-0.2, 0.2) * k;
    m.grounded = false;
    if (s >= 0.4) this.puff(m.body, c.s, m.y, c.L * 0.5, Math.min(s, 2));
    if (s >= 0.2) {
      const bits = [];
      if (D.scr > 0.15) bits.push('scratched'); if (D.burn > 0.2) bits.push('scorched'); if (D.crk > 0.2) bits.push('cracked');
      if (D.dent > 0.25) bits.push('dented'); if (D.hol > 0.12) bits.push('blown open');
      this.toast(`💥 ${m.meta.name} ${bits.length ? bits.join(', ') : 'shaken'} by the ${ev.kind === 'blast' ? 'shockwave' : 'ejecta'} · ${Math.max(0, Math.round((1 - D.t) * 100))}% intact`);
    }
  }

  /** A mechanical hit (shockwave or flying ejecta). True when the model has taken all it can. */
  hurt(m, ev) {
    const D = dmgOf(m), s = ev.s, imp = ev.kind !== 'blast';
    D.scr = sat(D.scr, smooth(0.08, 0.7, s) * (imp ? 1 : 0.8));
    D.crk = sat(D.crk, smooth(0.35, 2.2, s) * (imp ? 0.8 : 0.7));
    D.dent = sat(D.dent, smooth(0.3, 2.8, s) * (imp ? 0.65 : 0.9));
    D.hol = sat(D.hol, smooth(1.2, 3.8, s) * (imp ? 0.95 : 0.8));
    D.burn = sat(D.burn, smooth(0.6, 3, s) * (imp ? 0.3 : 0.2));
    D.heat = Math.max(D.heat, smooth(0.3, 2, s) * (imp ? 0.9 : 0.6));
    D.t += Math.pow(s / SHATTER_S, 1.5) * 0.55;
    D.crk = Math.max(D.crk, smooth(0.2, 0.8, D.t) * 0.9);
    D.hol = Math.max(D.hol, smooth(0.5, 1, D.t) * 0.75);
    return D.t >= 1;
  }

  pushAstronaut(vp, dir) {
    const ex = this.game.explorer, b = ex.home;
    if (!ex.alive || ex.held || !b) return;
    const w = this.game.sys.planarSpin(b);
    const [ux, uy] = ex.up();
    const base = ex.grounded ? [-w * ex.py, w * ex.px] : [ex.vx, ex.vy];
    const side = dir * vp, upv = vp * 0.3;
    // +s is counterclockwise: (-uy, ux).
    ex.vx = base[0] - uy * side + ux * upv;
    ex.vy = base[1] + ux * side + uy * upv;
    if (ex.grounded) { ex.grounded = false; ex.lift(); }
  }

  /** A small cloud of dust (Globe Playground's puff). */
  puff(body, s, y, L, k) {
    const rr = clamp(airRel(body, y) || 0.03, 0.03, 8);
    const n = Math.round(clamp(8 + 10 * k, 8, 30));
    for (let i = 0; i < n; i++) {
      const side = Math.random() < 0.5 ? -1 : 1, sp = L * rnd(0.3, 1.2) * k * 0.6;
      this.em('dust', body, s + side * rnd(0, L * 0.4), y + L * 0.05, side * sp, sp * 0.4 * rnd(0.2, 1), rnd(2, 5), L * 0.3, L * rnd(0.8, 1.6), { drag: 0.5 + 1.2 * rr, col: '#9a8b78' });
    }
  }

  // ---------- special models --------------------------------------------

  /** The stellar core is destroyed and goes critical where it is. */
  /** How close and big a sphere at (X, Y) of radius r looks: 0..1, for the loudness. */
  nearOf(X, Y, r) {
    const cam = this.game.camera;
    if (!cam) return 1;
    const [sx, sy] = cam.toScreen(null, X, Y);
    const rp = r * cam.scale, D = Math.max(cam.w, cam.h, 1);
    const off = Math.max(0, Math.hypot(sx - cam.w / 2, sy - cam.h / 2) - rp) / D;
    return clamp(1.3 - off, 0, 1) * clamp(Math.log10(1 + rp) / 2 + 0.15, 0.1, 1);
  }

  starImpact(m) {
    const i = this.game.models.indexOf(m);
    if (i < 0) return false;
    this.game.models.splice(i, 1);
    this.game.emit('models');
    this.stars.push(new StellarEvent(this, m));
    this.toast('💥 Stellar core destroyed — it goes critical!');
    const [X, Y] = this.stars[this.stars.length - 1].centreWorld();
    sound.ignite(this.nearOf(X, Y, m.size / 2));
    return true;
  }

  // ---------- breaking apart --------------------------------------------

  /** Cut the model along its own triangles into debris, thrown out by the blast. */
  shatter(m, ev) {
    if (m.meta.proc === 'core') { this.starImpact(m); return; }
    const game = this.game, b = m.body, C = TAU * b.radius;
    const i = game.models.indexOf(m);
    if (i < 0) return;
    game.models.splice(i, 1);
    game.emit('models');
    const s = ev.s;
    const F = Math.max(12, Math.round(120 * (0.55 + 0.45 * clamp(s / 3, 0, 1))));
    const L = m.size, c = centre(m);
    // Where the blast came from, in the model's own frame.
    const wx = -dS(c.s, ev.o.s, C), wy = ev.o.y - c.y; // screen right is -s
    const ca = Math.cos(-m.ang), sa = Math.sin(-m.ang);
    const lx = wx * ca - wy * sa, ly = wx * sa + wy * ca;
    const cy = Math.cos(m.yaw), sy = Math.sin(m.yaw);
    let pieces = [];
    try { pieces = fracture(m.meta, F, [lx * cy, ly, lx * sy]); } catch (e) { console.warn('fracture', e); }
    // Very strong blasts vaporise the smallest chunks.
    pieces.sort((a, b2) => a.tris - b2.tris);
    const nv = s > 2.5 ? Math.floor(pieces.length * 0.3 * clamp((s - 2.5) / 4, 0, 1)) : 0;
    const D = m.dmg ? { ...m.dmg } : null;
    const air = airRel(b, c.y) > 0;
    for (let k = 0; k < pieces.length; k++) {
      const p = pieces[k];
      // The piece's place in the world (model frame → local frame).
      const xm = (p.cen[0] * cy + p.cen[2] * sy) * L, ym = p.cen[1] * L;
      const X = xm * Math.cos(m.ang) - ym * Math.sin(m.ang), Y = xm * Math.sin(m.ang) + ym * Math.cos(m.ang);
      const ps = m.s - X, py = m.y + Y;
      const r = p.r * L;
      if (k < nv) { this.em('dust', b, ps, py, rnd(-1, 1) * r * 4, rnd(0, 1) * r * 3, rnd(2, 5), r, r * rnd(3, 6), { drag: 1, col: '#8f8577' }); continue; }
      const f = {
        meta: m.meta, piece: p, body: b, s: ps, y: py, vs: m.vs, vy: m.vy, size: L, r,
        yaw: m.yaw, pitch: 0.16, roll: m.ang, wy: 0, wp: 0, wr: 0,
        beta: Math.max(30, 500 * r), heat: 0, T: 0, t: 0, ph: rnd(0, 6.28), wet: false, dense: false, sd: 0, asleep: false, chk: false, cr: 0, tr: 0, dmg: D,
      };
      this.launch(f, ev, air);
      this.frags.push(f);
    }
    while (this.frags.length > MAXF) this.frags.shift();
    this.puff(b, c.s, m.y, L, Math.min(s, 2));
    for (let k = 0; k < 4; k++) this.puff(b, c.s + rnd(-0.5, 0.5) * L, m.y + rnd(0, 0.6) * L, L * 0.3, 0.5);
    const how = ev.kind === 'blast' ? `shockwave (${(ev.dp || 0).toFixed(0)} kPa)` : ev.kind === 'crater' ? 'crater' : 'ejecta';
    this.toast(`💥 ${m.meta.name} shattered by the ${how} · ${pieces.length - nv} pieces`);
  }

  launch(f, ev, air) {
    const C = TAU * f.body.radius;
    const rel = dS(ev.o.s, f.s, C);
    const out = Math.sign(rel || rnd(-1, 1));
    let dv = ev.u || 30;
    if (air && ev.kind === 'blast') {
      const a0 = (0.5 * airDensity(f.body, Math.max(0, f.y)) * dv * dv) / f.beta;
      dv = Math.min(dv, a0 * (ev.tau || 1));
    }
    dv *= rnd(0.45, 1.15) * (1 + 0.7 * Math.exp(-Math.hypot(rel, f.y - ev.o.y) / 3));
    dv = Math.min(dv, air ? 3000 : 1500);
    const el = rnd(0.12, 0.95), vh = dv * Math.cos(el), vv = dv * Math.sin(el);
    f.vs += out * vh + rnd(-1, 1) * vh * 0.15;
    f.vy += vv + rnd(-1, 1) * vh * 0.15;
    const w = clamp(dv / (f.r * 4 + 2), 0.2, 10) * rnd(0.4, 1);
    f.wy = rnd(-1, 1) * w; f.wp = rnd(-1, 1) * w; f.wr = rnd(-1, 1) * w;
    f.heat = clamp(0.25 + 0.25 * ev.s * (air ? 1 : 0.3), 0, 1);
    f.T = clamp(0.55 + 0.3 * ev.s, 0.4, 1);
  }

  stepFrag(f, dt) {
    if (f.asleep) return;
    f.t += dt;
    f.heat = Math.max(0, f.heat - dt / 8);
    const b = f.body, g = gravity(b), C = TAU * b.radius;
    const n = Math.min(5, Math.max(1, Math.ceil(dt / 0.02))), h = dt / n;
    const air = airRel(b, f.y) > 0;
    for (let k = 0; k < n; k++) {
      if (f.wet) { this.wetStep(f, h); if (f.dead) return; continue; }
      f.vy -= g * h;
      if (air) {
        const rho = airDensity(b, Math.max(0, f.y));
        const sp = Math.hypot(f.vs, f.vy);
        if (rho > 1e-9 && sp > 1e-4) { const a = (0.5 * rho * sp * sp) / f.beta; const kk = 1 - Math.min(0.9, (a * h) / sp); f.vs *= kk; f.vy *= kk; }
      }
      f.s += f.vs * h; f.y += f.vy * h;
      f.yaw += f.wy * h; f.pitch += f.wp * h; f.roll += f.wr * h;
      const gr = this.ground(b, f.s);
      if (f.y < gr + f.r * 0.3) this.contact(f, gr, C);
      if (f.wet) continue;
    }
    // Hot pieces trail fire and smoke through the air.
    if (!f.wet && air && f.T > 0.12) {
      const sp = Math.hypot(f.vs, f.vy);
      if (sp > 20) {
        f.tr += dt * clamp(420 / Math.max(this.frags.length, 1), 0.6, 10) * (0.4 + f.T);
        for (let k = 0; f.tr >= 1 && k < 3; k++) {
          f.tr--;
          this.em('fire', b, f.s, f.y, f.vs * 0.05, f.vy * 0.05, rnd(0.5, 1.4), f.r * 2, f.r * rnd(5, 9) + 0.3);
          if (Math.random() < 0.5) this.em('smoke', b, f.s, f.y, f.vs * 0.02, f.vy * 0.02, rnd(2, 5), f.r * 3, f.r * rnd(8, 16) + 0.5, { rise: 0.5 });
        }
      }
    }
  }

  contact(f, gr, C) {
    const sp = Math.hypot(f.vs, f.vy);
    f.y = gr + f.r * 0.3;
    if (!f.chk) {
      f.chk = true;
      const oc = oceanOf(surfaceOf(f.body));
      const sea = oc ? oc.etaAt(wrapS(f.s, C), this.game.sys.t) : null;
      if (sea && sea.wet && sea.eta > gr + f.r * 0.2) {
        f.wet = true; f.dense = Math.random() < 0.6; f.sd = 0;
        try { oc.splash(wrapS(f.s, C), Math.max(f.r * 2, 0.3), sp, 1000 * f.r ** 3); } catch { /* no sea sim */ }
        f.vs *= 0.1; f.vy *= 0.1;
        return;
      }
    }
    if (f.vy < 0) {
      const e = sp > 30 ? 0.28 : 0.05;
      f.vy = -e * f.vy;
      f.vs *= 0.72; f.vy *= 0.72;
      f.wy *= 0.7; f.wp *= 0.7; f.wr *= 0.7;
      if (sp > 50 && f.cr < 2) {
        f.cr++;
        const s0 = Math.max(f.r * 3, 0.4);
        for (let i = 0; i < 6; i++) { const side = rnd(-1, 1); this.em('fire', f.body, f.s, f.y, side * s0 * (1 + sp / 125), s0 * rnd(0.2, 1.2), rnd(0.7, 1.8), s0 * 0.6, s0 * rnd(2, 4)); }
        for (let i = 0; i < 8; i++) { const ve = Math.sqrt(gravity(f.body) * s0 * rnd(0.5, 7)); this.em('ember', f.body, f.s, f.y, rnd(-1, 1) * ve, ve * rnd(0.5, 1), rnd(1.5, 5), 0.06, 0.04, { gr: 1 }); }
      }
    }
    if (sp < 1.2) { f.vs = 0; f.vy = 0; f.wy = f.wp = f.wr = 0; f.asleep = true; f.restAt = this.clock; }
  }

  wetStep(f, h) {
    const b = f.body, C = TAU * b.radius;
    const oc = oceanOf(surfaceOf(b));
    const sea = oc ? oc.etaAt(wrapS(f.s, C), this.game.sys.t) : null;
    if (f.dense) f.sd += f.r * 0.35 * h;
    const top = (sea && sea.wet ? sea.eta : f.y) + f.r * 0.18 * Math.sin(f.t * 1.6 + f.ph) - f.sd - f.r * 0.1;
    f.vs *= Math.exp(-1.2 * h);
    f.s += f.vs * h;
    f.y += (top - f.y) * (1 - Math.exp(-4 * h));
    f.wy *= Math.exp(-1.5 * h); f.wp *= Math.exp(-1.5 * h); f.wr *= Math.exp(-1.5 * h);
    f.yaw += f.wy * h; f.pitch += f.wp * h; f.roll += f.wr * h;
    f.t += h;
    const gr = this.ground(b, f.s);
    if (f.y < gr) { f.y = gr; f.asleep = true; }
    if (f.dense && f.sd > f.r * 4) f.dead = true;
  }

  // ---------- heat ------------------------------------------------------

  /** Globe Playground's per-model thermal model (v120). */
  thermTick(dt) {
    if (!(dt > 0)) return;
    const game = this.game;
    let budget = 64;
    for (const m of [...game.models]) {
      // Flying fast through air heats it (set by the model physics each frame).
      if (m.aeroT > 0.02) { const t = thOf(m); t.flux += 1.4 * Math.max(0, m.aeroT - t.T) + 0.8 * m.aeroT; }
      m.aeroT = 0;
      let th = m._th;
      const D = m.dmg;
      if (D) {
        if (D.heat > 0) D.heat = Math.max(0, D.heat - dt / 7);
        if (D.heat > 0.3 && airRel(m.body, m.y) > 0) {
          D.sm -= dt;
          if (D.sm <= 0) { D.sm = 0.2; const L = m.size; this.em('smoke', m.body, m.s, m.y + m.dims().h * 0.5, 0, L * 0.25, rnd(5, 12), L * 0.2, L * rnd(0.8, 1.8), { drag: 0.3, rise: L * 0.004 }); }
        }
      }
      // Standing on (or just over) ground that a star has made red-hot: it cooks from below.
      const hb = m.body;
      if (!m.space && hb.scorch > 0.05 && m.meta.proc !== 'core' && hasSolidSurface(hb)) {
        const above = m.y - this.ground(hb, m.s), Lm = Math.max(m.size, 0.5);
        const near = above < Lm * 0.6 ? 1 : clamp(1 - (above - Lm * 0.6) / (Lm * 6 + 50), 0, 1) * 0.5;
        if (near > 0) { const t = thOf(m); t.flux += 0.45 * Math.min(1.6, hb.scorch) * near; t.prox = Math.max(t.prox, 0.4 * near * Math.min(1, hb.scorch)); }
      }
      th = m._th;
      if (!th) continue;
      const b = m.body;
      const rel = airRel(b, m.y), oxy = oxygen(b) && rel > 0 ? Math.min(1.2, Math.sqrt(rel)) : 0;
      const Lm = Math.max(m.size, 0.02), tr = Lm * 0.5, sq = Math.sqrt(Lm);
      const tau = Math.max(1.5, Math.min(90, 1.2 + 2.2 * sq)); // big models heat and cool slowly
      const wet = m.sub > 0.5;
      const spd = Math.hypot(m.vs, m.vy) / (Lm * 8);
      const mxD = 1;
      const fuel = Math.max(0, Math.min(th.fuel, 1 - th.deep / mxD));
      let T = th.T, f = th.fire;
      // Cooling: radiation (always), convection (needs air; faster moving), quenching in water; all blanketed by its own flames.
      const kr = 0.06 + 0.12 * T * T, kc = 0.6 * Math.pow(Math.min(rel, 3), 0.6) * (1 + Math.min(2, spd)) * (wet ? 7 : 1);
      const cool = T * (kr + kc) * (1 - 0.45 * f);
      // Blaze: needs oxygen, fuel and heat; it feeds heat back into the model.
      const tf = wet ? 0 : oxy * (fuel > 0.03 ? 1 : 0) * smooth(0.42, 0.85, T);
      f += (tf - f) * (1 - Math.exp(-dt * (tf > f ? 1.3 : 1.6)));
      th.fire = f;
      th.fuel = Math.max(0, th.fuel - (f * dt) / (5 + 3 * sq));
      T += (dt * (th.flux * 2.2 + f * 0.55 - cool)) / (0.6 * tau);
      T = clamp(T, 0, 1.6);
      th.T = T;
      // The skin burns off (for good); then the body underneath is ablated and finally consumed.
      const sk0 = th.skin, ins = th.ins, szf = 1 / (1 + 0.5 * sq);
      th.skin = Math.min(1, sk0 + dt * smooth(0.3, 0.9, T) * (0.3 + 0.55 * f) * (1 + 2.5 * ins) * szf);
      th.dS = (th.skin - sk0) / dt;
      if (th.skin > 0.6) th.deep = Math.min(mxD, th.deep + dt * smooth(0.6, 1, th.skin) * smooth(0.5, 1.1, T) * (0.03 + 0.05 * f + 0.8 * ins) * szf);
      th.ins = 0;
      const prox = th.prox, flux = th.flux;
      th.flux = 0; th.prox = 0;
      if (!th.said && f > 0.5) { th.said = 1; this.toast(`🔥 ${m.meta.name} catches fire`); }
      const Dm = dmgOf(m);
      Dm.skin = th.skin; Dm.deep = th.deep / mxD; Dm.Tg = T;
      Dm.burn = Math.max(Dm.burn, Math.min(0.5, th.skin * 0.5));
      Dm.crk = Math.max(Dm.crk, th.skin * 0.45);
      m.halo = Math.max(prox, Math.min(1, T) * 0.9);
      if (flux > 0 && m.halo < 0.06) m.halo = 0.06;
      // Consumed: a last puff of ash.
      if (th.deep >= mxD - 1e-4) {
        this.ash(m);
        if (th.ev && this.stars.includes(th.ev)) { const q = tr / Math.max(th.ev.radius, 1e-9); th.ev.wobbleAt(centre(m), Math.min(0.3, 0.35 * Math.pow(Math.max(q, 1e-6), 0.5)), q); }
        const i = game.models.indexOf(m);
        if (i >= 0) { game.models.splice(i, 1); game.emit('models'); }
        this.toast(`🔥 ${m.meta.name} was burned away`);
        continue;
      }
      // Flames, smoke, flakes of skin and embers.
      const c = centre(m);
      const [ax, ay] = th.aw;
      const fl = Math.max(f, (T - 0.5) * 0.9);
      if (fl > 0.06 && budget > 0) {
        const nn = cnt(fl * 140 * dt, budget); budget -= nn;
        for (let k = 0; k < nn; k++) { const a = rnd(0, TAU), rr = tr * rnd(0.2, 0.95); this.em('fire', b, c.s + Math.cos(a) * rr, c.y + Math.sin(a) * rr, -ax * tr * rnd(0.5, 3) * (0.3 + prox), tr * rnd(0.6, 2.2) + ay * tr * rnd(0.5, 3) * (0.3 + prox), rnd(0.5, 1.3), tr * 0.25, tr * rnd(0.45, 0.75), { rise: tr * rnd(2, 5) }); }
      }
      if (T > 0.2 && th.skin > 0.05 && budget > 0) {
        const nn = cnt((T - 0.15) * 55 * dt * (0.4 + th.skin), budget); budget -= nn;
        for (let k = 0; k < nn; k++) { const a = rnd(0, TAU), rr = tr * rnd(0.2, 0.9); this.em('smoke', b, c.s + Math.cos(a) * rr, c.y + Math.sin(a) * rr, -ax * tr * rnd(0.3, 1.5), tr * rnd(0.5, 1.5), rnd(3.5, 8), tr * 0.35, tr * rnd(1.2, 2.4), { drag: 0.4, rise: tr * 0.7 }); }
      }
      const nE = th.dS * dt * 320 + Math.max(0, T - 0.5) * 30 * dt;
      if (nE > 0 && budget > 0) {
        const nn = cnt(nE, budget); budget -= nn;
        for (let k = 0; k < nn; k++) { const a = rnd(0, TAU), rr = tr * rnd(0.3, 0.95); this.em('ember', b, c.s + Math.cos(a) * rr, c.y + Math.sin(a) * rr, Math.cos(a) * tr * rnd(1.5, 6) - ax * tr, Math.sin(a) * tr * rnd(1.5, 6), rnd(1, 3), Math.max(0.03, tr * 0.08), Math.max(0.02, tr * 0.04), { gr: 1, drag: 0.25 }); }
      }
    }
  }

  ash(m) {
    const c = centre(m), tr = m.size / 2, b = m.body;
    for (let k = 0; k < 26; k++) { const a = rnd(0, TAU); this.em('smoke', b, c.s + Math.cos(a) * tr * rnd(0.1, 0.7), c.y + Math.sin(a) * tr * rnd(0.1, 0.7), Math.cos(a) * tr * rnd(0.6, 3), Math.abs(Math.sin(a)) * tr * rnd(0.6, 3), rnd(4, 9), tr * 0.5, tr * rnd(1.5, 3), { drag: 0.5, rise: tr * 0.8, col: '#4a4440' }); }
    for (let k = 0; k < 20; k++) { const a = rnd(0, TAU); this.em('ember', b, c.s + Math.cos(a) * tr * 0.5, c.y + Math.sin(a) * tr * 0.5, Math.cos(a) * tr * rnd(1.5, 6), Math.abs(Math.sin(a)) * tr * rnd(1.5, 6), rnd(1, 3), Math.max(0.04, tr * 0.06), 0.02, { gr: 1, drag: 0.25 }); }
  }

  // ---------- each frame ------------------------------------------------

  step(dt) {
    if (!(dt > 0)) { sound.stellar(0); return; }
    dt = Math.min(dt, 0.05);
    this.clock += dt;
    if (this.q.length) {
      const due = this.q.filter((e) => e.at <= this.clock);
      if (due.length) { this.q = this.q.filter((e) => e.at > this.clock); for (const e of due) this.apply(e); }
    }
    // Worlds cooked by a star (a critical one, or a core bigger than they are):
    // they heat up quickly and cool down slowly, over a minute or so.
    const sys = this.game.sys;
    const cores = this.game.models.filter((m) => m.meta.proc === 'core' && !m.dead);
    const heating = this.stars.length || cores.length || this.hot;
    if (heating) for (const b of sys.bodies) b._heatT = 0;
    for (const st of this.stars) st.step(dt);
    let roar = 0, heat = 0.3;
    for (const m of cores) {
      // A whole, unbroken core is a small star too: made as big as a world, it cooks it.
      const b = m.body, r = m.size / 2;
      if (r < b.radius * 0.1 || !sys.bodies.includes(b)) continue;
      const R = b.radius, th = m.s / R + sys.planarAngle(b), rr = R + m.y + (m.space ? 0 : r);
      const X = b.x + rr * Math.cos(th), Y = b.y + rr * Math.sin(th);
      stellarHeat(sys, X, Y, r, dt, (w) => {
        for (const q of this.game.models) if (q.body === w && !q.space && q.meta.proc === 'core') frameToSpace(q, sys);
        this.game.removeBody(w);
        this.toast(`☄️ ${w.name} boiled away inside the stellar core`);
        sound.vaporize(this.nearOf(X, Y, r));
      });
      stellarFeed(this, X, Y, r, dt);
      roar = Math.max(roar, this.nearOf(X, Y, r) * clamp(r / b.radius, 0, 1) * 0.6);
    }
    for (const st of this.stars) {
      if (st.done || st.age > st.colEnd) continue;
      const [X, Y] = st.centreWorld();
      const live = smooth(0, 1.5, st.age) * (1 - smooth(st.colStart, st.colEnd, st.age));
      roar = Math.max(roar, this.nearOf(X, Y, st.radius) * live);
      heat = Math.max(heat, live);
    }
    sound.stellar(roar, heat);
    if (heating) {
      let hot = false;
      for (const b of sys.bodies) {
        const T = b._heatT || 0, c = b.scorch || 0;
        b.scorch = c + (T - c) * (1 - Math.exp(-dt * (T > c ? 2.5 : 1 / 40)));
        if (b.scorch < 0.004) b.scorch = 0;
        if (b.scorch > 0) hot = true;
      }
      this.hot = hot;
    }
    for (const st of this.stars) if (st.done && st.dry) this.dries.push({ oc: st.ocean || st.pitSea, z: st.dry });
    this.stars = this.stars.filter((st) => !st.done);
    for (const r of this.rifts) r.step(dt);
    this.rifts = this.rifts.filter((r) => !r.done);
    for (const bm of this.booms) bm.step(dt);
    this.booms = this.booms.filter((bm) => !bm.done);
    this.thermTick(dt);
    for (const f of this.frags) if (sys.bodies.includes(f.body)) this.stepFrag(f, dt); else f.dead = true;
    if (this.frags.some((f) => f.dead)) this.frags = this.frags.filter((f) => !f.dead);
    this.flash = Math.max(0, this.flash - dt * 4);
    // Seas boiled off by a star flow back in over 20 s.
    for (const d of this.dries) d.z.k -= dt / 20;
    for (const d of this.dries) if (d.z.k <= 0 && d.oc.dry) d.oc.dry = d.oc.dry.filter((z) => z !== d.z);
    this.dries = this.dries.filter((d) => d.z.k > 0);
    for (const sc of this.scorches) sc.age += dt;
    this.scorches = this.scorches.filter((sc) => sc.age < sc.life && sys.bodies.includes(sc.body));
  }

  clear() { sound.stellar(0); for (const st of this.stars) { const oc = st.ocean || st.pitSea; if (st.dry && oc?.dry) oc.dry = oc.dry.filter((z) => z !== st.dry); } for (const d of this.dries) if (d.oc.dry) d.oc.dry = d.oc.dry.filter((z) => z !== d.z); this.dries = []; this.q = []; this.frags = []; this.stars = []; this.rifts = []; this.booms = []; this.scorches = []; this.flash = 0; this.glow = 0; }
}
