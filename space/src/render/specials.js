// Solar Sandbox: Space — drawing Globe Playground's special effects in the
// side view: the stellar core's corona and loops, the critical star's glow
// shells, ground glow, shock ring and flash; heat halos round hot models; the
// Rainbow Rift's portal, pillar, beams, storm and final blast; scorch marks.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { clamp, TAU } from '../core/units.js';
import { surfaceOf } from '../physics/explorer.js';
import { hsv, TB } from '../world/rift.js';

const c01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sm = (x) => { x = c01(x); return x * x * (3 - 2 * x); };
const smooth = (a, b, x) => sm((x - a) / (b - a));
const rnd = (a, b) => a + Math.random() * (b - a);
const TILT = 0.28; // how flat a horizontal ring looks, seen almost side-on

// ---- coloured glow sprites (Globe Playground's glow texture), cached ----
const glows = new Map();
function glowSprite(r, g, b) {
  const q = (v) => Math.round(c01(v) * 15);
  const key = (q(r) << 8) | (q(g) << 4) | q(b);
  let c = glows.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const col = `${Math.round((q(r) / 15) * 255)},${Math.round((q(g) / 15) * 255)},${Math.round((q(b) / 15) * 255)}`;
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${col},1)`);
  gr.addColorStop(0.25, `rgba(${col},0.55)`);
  gr.addColorStop(1, `rgba(${col},0)`);
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  glows.set(key, c);
  return c;
}
/** Additive glow of radius rad (px). rgb may be over 1 (it is then drawn brighter). */
function glow(ctx, x, y, rad, rgb, a = 1) {
  if (!(rad > 0.3) || !(a > 0.004)) return;
  const m = Math.max(rgb[0], rgb[1], rgb[2], 1e-6);
  const k = Math.max(m, 1);
  let alpha = a * Math.min(k, 3);
  const sp = glowSprite(rgb[0] / k, rgb[1] / k, rgb[2] / k);
  while (alpha > 0.004) {
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(sp, x - rad, y - rad, rad * 2, rad * 2);
    alpha -= 1;
  }
  ctx.globalAlpha = 1;
}
const hslRgb = (h, s, l) => { const c = hsv(h, 1, 1); const C = (1 - Math.abs(2 * l - 1)) * s; return c.map((v) => l + C * (v - 0.5)); };
const rgba = (c, a) => `rgba(${Math.round(c01(c[0]) * 255)},${Math.round(c01(c[1]) * 255)},${Math.round(c01(c[2]) * 255)},${c01(a)})`;

/** Screen frame at a spot: P (px), es (px per metre along +s), eu (px per metre up). */
function frame(cam, sys, b, s, y) {
  const R = b.radius, th = s / R + sys.planarAngle(b), r = R + y;
  const P = cam.toScreen(b, r * Math.cos(th), r * Math.sin(th), [0, 0]);
  const U = cam.toScreen(b, (r + 1) * Math.cos(th), (r + 1) * Math.sin(th), [0, 0]);
  const th2 = (s + 1) / R + sys.planarAngle(b);
  const S = cam.toScreen(b, r * Math.cos(th2), r * Math.sin(th2), [0, 0]);
  return { x: P[0], y: P[1], es: [S[0] - P[0], S[1] - P[1]], eu: [U[0] - P[0], U[1] - P[1]], k: cam.scale };
}
const pt = (F, ds, dy) => [F.x + F.es[0] * ds + F.eu[0] * dy, F.y + F.es[1] * ds + F.eu[1] * dy];
function at(cam, sys, b, s, y) {
  const R = b.radius, th = s / R + sys.planarAngle(b), r = R + y;
  return cam.toScreen(b, r * Math.cos(th), r * Math.sin(th), [0, 0]);
}
const groundAt = (b, s) => { const R = b.radius; return surfaceOf(b).heightAt(((((s / R) % TAU) + TAU) % TAU), 2); };

/** An ellipse lying flat (a horizontal ring or disc, seen almost side-on). */
function flat(ctx, F, ds, dy, rad) {
  const [x, y] = pt(F, ds, dy);
  const ang = Math.atan2(F.es[1], F.es[0]);
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.5, rad * F.k), Math.max(0.3, rad * F.k * TILT), ang, 0, TAU);
}

// ---------------------------------------------------------------------------

/** Scorch marks on the ground (under the models). */
export function drawScorches(scene, ctx, sys, fx) {
  if (!fx || !fx.scorches.length) return;
  const cam = scene.camera;
  ctx.save();
  for (const sc of fx.scorches) {
    const t = sc.age;
    const k = 0.92 * sm(t / 0.8) * (t > 300 ? Math.max(0, 1 - (t - 300) / 120) : 1);
    if (k < 0.01) continue;
    const r = sc.r * (0.3 + 0.7 * sm(t / 1.4));
    const F = frame(cam, sys, sc.body, sc.s, groundAt(sc.body, sc.s));
    const rp = r * F.k;
    if (rp < 1 || F.x < -rp * 2 || F.x > cam.w + rp * 2 || F.y < -rp || F.y > cam.h + rp) continue;
    // Along the ground: blackened earth, dark in the middle, singed at the edge.
    const n = 24;
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const u0 = (i / n) * 2 - 1, u1 = ((i + 1) / n) * 2 - 1, um = Math.abs((u0 + u1) / 2);
      const a = k * (um < 0.35 ? 0.95 : um < 0.7 ? 0.9 - (um - 0.35) * 1.2 : Math.max(0, 0.5 - (um - 0.7) * 1.6));
      if (a < 0.02) continue;
      const s0 = sc.s + u0 * r, s1 = sc.s + u1 * r;
      const p0 = at(cam, sys, sc.body, s0, groundAt(sc.body, s0)), p1 = at(cam, sys, sc.body, s1, groundAt(sc.body, s1));
      ctx.strokeStyle = `rgba(${um < 0.35 ? '8,6,5' : um < 0.7 ? '22,16,12' : '48,34,24'},${a})`;
      ctx.lineWidth = Math.max(2, Math.min(18, rp * 0.03));
      ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
    }
  }
  ctx.restore();
}

/** The special effects drawn over the models. */
export function drawSpecials(scene, ctx, sys, fx, models) {
  const cam = scene.camera;
  const now = performance.now() / 1000;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // Heat halos round hot models (and the idle stellar core's corona and loops).
  for (const m of models) {
    if (!m.screen || m.hidden) continue;
    const sc = m.screen;
    const L = m.size * (m.vscale ?? 1) * cam.scale;
    if (m.meta.proc === 'core') drawIdleCore(ctx, m, sc, L, now);
    const h = Math.max(m.halo || 0, m.scorchUntil > 0 && fx && fx.stars.some((st) => st.age < m.scorchUntil) ? 0.62 : 0);
    if (h > 0.06 && m.meta.proc !== 'core') {
      const op = Math.min(0.55, 0.1 + 0.45 * h);
      const r = L * 0.62 * (1 + 0.08 * Math.sin(now * 6));
      const g = ctx.createRadialGradient(sc.x, sc.y, r * 0.2, sc.x, sc.y, r);
      g.addColorStop(0, 'rgba(255,75,29,0)');
      g.addColorStop(0.55, `rgba(255,75,29,${op * 0.5})`);
      g.addColorStop(0.85, `rgba(255,75,29,${op})`);
      g.addColorStop(1, 'rgba(255,75,29,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sc.x, sc.y, r, 0, TAU); ctx.fill();
    }
    if (m.meta.id === 'rift') drawCubeGlow(ctx, m, sc, L, now);
  }
  if (fx) {
    for (const st of fx.stars) drawStar(ctx, cam, sys, st);
    for (const a of fx.rifts) drawRift(ctx, cam, sys, a, now);
    for (const b of fx.booms) drawBoom(ctx, cam, sys, b);
  }
  ctx.restore();
}

/** Full-screen flashes and glows (over everything). */
export function drawFlashes(scene, ctx, sys, fx) {
  if (!fx) return;
  const cam = scene.camera;
  const W = cam.w, H = cam.h;
  ctx.save();
  // Inside (or right next to) a critical star: everything glows orange.
  let glowMax = 0, flash = 0;
  for (const st of fx.stars) {
    const P = at(cam, sys, st.body, st.s, st.y);
    const dpx = Math.hypot(P[0] - W / 2, P[1] - H / 2);
    const cr = dpx / Math.max(st.radius * cam.scale, 1e-9);
    glowMax = Math.max(glowMax, 0.5 * smooth(1.9, 0.8, cr));
    flash = Math.max(flash, st.flashA);
  }
  if (glowMax > 0.005) {
    ctx.globalCompositeOperation = 'screen';
    const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) / 2);
    g.addColorStop(0, `rgba(255,214,140,${0.55 * glowMax})`);
    g.addColorStop(0.55, `rgba(255,110,40,${0.5 * glowMax})`);
    g.addColorStop(1, `rgba(150,20,10,${0.5 * glowMax})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  if (flash > 0.005) {
    ctx.globalCompositeOperation = 'screen';
    const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) / 2);
    g.addColorStop(0, `rgba(255,255,255,${flash})`);
    g.addColorStop(0.25, `rgba(255,229,197,${flash})`);
    g.addColorStop(0.62, `rgba(255,99,56,${flash})`);
    g.addColorStop(1, 'rgba(110,0,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  if (fx.flash > 0.005) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(255,248,235,${Math.min(0.95, fx.flash)})`;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

// ---- the stellar core ------------------------------------------------------

function drawIdleCore(ctx, m, sc, L, t) {
  const r = L * 0.5; // the plasma ball
  if (r < 1) return;
  // Layered soft corona and a big radial glow.
  const shell = (rr, col, op) => {
    const g = ctx.createRadialGradient(sc.x, sc.y, r * 0.9, sc.x, sc.y, rr);
    g.addColorStop(0, `rgba(${col},${op})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sc.x, sc.y, rr, 0, TAU); ctx.fill();
  };
  shell(r * 1.22, '255,75,29', 0.15 + 0.045 * Math.sin(t * 1.7));
  shell(r * 1.53, '255,154,54', 0.055 + 0.025 * Math.sin(t * 1.1 + 1));
  const R2 = r * 2.1, op = 0.7 + 0.1 * Math.sin(t * 1.3);
  const g = ctx.createRadialGradient(sc.x, sc.y, 0, sc.x, sc.y, R2);
  g.addColorStop(0, `rgba(255,246,205,${0.95 * op})`);
  g.addColorStop(0.12, `rgba(255,151,55,${0.66 * op})`);
  g.addColorStop(0.38, `rgba(255,65,24,${0.24 * op})`);
  g.addColorStop(1, 'rgba(255,20,15,0)');
  ctx.fillStyle = g;
  ctx.globalAlpha = 0.6; // (the plasma itself shows through)
  ctx.beginPath(); ctx.arc(sc.x, sc.y, R2, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
  // Magnetic prominence loops arching out of its skin, turning slowly.
  const k = r / 0.68;
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const a = (i * TAU) / 9 + t * (i % 2 ? 0.035 : -0.028), tx = t * 0.012;
    const rad = 0.7 + (i % 3) * 0.035, h = 0.28 + (i % 4) * 0.09;
    ctx.strokeStyle = i % 2 ? 'rgba(255,208,138,0.55)' : 'rgba(255,138,54,0.82)';
    ctx.lineWidth = Math.max(0.8, (0.009 + (i % 3) * 0.003) * 2 * k);
    ctx.beginPath();
    let pen = false;
    for (let j = 0; j <= 48; j++) {
      const u = (j / 48) * TAU;
      const rr = rad + Math.sin(u * 2 + i) * 0.025;
      let x = Math.cos(u) * rr * Math.cos(a) - Math.sin(u) * h * 0.16;
      let y = Math.sin(u) * h;
      let z = Math.cos(u) * rr * Math.sin(a) + Math.sin(u) * h * 0.16;
      const cy = Math.cos(tx), sy = Math.sin(tx);
      [y, z] = [y * cy - z * sy, y * sy + z * cy];
      const out = Math.hypot(x, y, z) > 0.69 && (z > 0 || Math.hypot(x, y) > 0.68);
      if (!out) { pen = false; continue; }
      const px = sc.x + x * k, py = sc.y - y * k;
      if (pen) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      pen = true;
    }
    ctx.stroke();
  }
}

function drawStar(ctx, cam, sys, st) {
  const F = frame(cam, sys, st.body, st.s, st.y);
  const r = st.radius * F.k;
  const age = st.age;
  // Glowing fragments flung out at the start, with their trails.
  if (st.frags.length && st.fragFade > 0) {
    for (const f of st.frags) {
      const pts = f.hist.map(([s, y]) => at(cam, sys, st.body, s, y));
      ctx.strokeStyle = `rgba(255,139,67,${0.48 * st.fragFade})`;
      ctx.lineWidth = Math.max(1, f.r * F.k * 0.8);
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke();
      const p = pts[pts.length - 1];
      glow(ctx, p[0], p[1], Math.max(3, f.r * F.k * 3), f.hot ? [1, 0.94, 0.69] : [1, 0.39, 0.16], 0.9 * st.fragFade);
    }
  }
  if (r < 0.5 || F.x < -r * 3 || F.x > cam.w + r * 3 || F.y < -r * 3 || F.y > cam.h + r * 3) return;
  // A glowing disc on the ground that grows with the star.
  if (st.groundGlow > 0.005) {
    // Over the sea it glows on the water in the hollow it boils, not on the sea bed far below.
    const bed = groundAt(st.body, st.s);
    const gy = (st.ocean && st.dry ? Math.max(bed, -Math.min(-bed, st.dry.d ?? 0) * st.dry.k) : bed) - st.y;
    const uO = st.groundGlow;
    flat(ctx, F, 0, gy, st.radius);
    const [gx, gyy] = pt(F, 0, gy);
    const g = ctx.createRadialGradient(gx, gyy, 0, gx, gyy, r);
    g.addColorStop(0, `rgba(255,97,15,${0.12 * uO})`);
    g.addColorStop(0.5, `rgba(255,97,15,${0.25 * uO})`);
    g.addColorStop(0.88, `rgba(255,120,30,${0.42 * uO})`);
    g.addColorStop(0.95, `rgba(255,230,153,${0.9 * uO})`);
    g.addColorStop(1, 'rgba(255,230,153,0)');
    ctx.save();
    const [x0, y0] = pt(F, 0, gy);
    ctx.translate(x0, y0); ctx.rotate(Math.atan2(F.es[1], F.es[0])); ctx.scale(1, TILT); ctx.translate(-x0, -y0);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(gx, gyy, r, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // Soft glow shells (bright in the middle, fading to the edge: no hard outline) and the corona.
  const shell = (k, col, op, pw) => {
    const R = r * k;
    const g = ctx.createRadialGradient(F.x, F.y, 0, F.x, F.y, R);
    for (const u of [0, 0.3, 0.55, 0.75, 0.88, 0.96, 1]) g.addColorStop(u, `rgba(${col},${op * Math.pow(Math.sqrt(Math.max(0, 1 - u * u)), pw)})`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(F.x, F.y, R, 0, TAU); ctx.fill();
  };
  shell(1.18, '255,74,28', 0.22 + 0.1 * Math.sin(age * 3.1), 1.8);
  shell(1.5, '208,42,42', 0.1 + 0.055 * Math.sin(age * 2.4 + 1), 2.6);
  shell(1.9, '255,138,50', 0.05 + 0.025 * Math.sin(age * 1.8 + 2), 3.4);
  const R2 = r * 2.7;
  const g = ctx.createRadialGradient(F.x, F.y, 0, F.x, F.y, R2);
  g.addColorStop(0, 'rgba(255,246,205,0.57)');
  g.addColorStop(0.12, 'rgba(255,151,55,0.4)');
  g.addColorStop(0.38, 'rgba(255,65,24,0.14)');
  g.addColorStop(1, 'rgba(255,20,15,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(F.x, F.y, R2, 0, TAU); ctx.fill();
  // Outer layers thrown off as it pulses: thin, ragged shells of glowing gas,
  // knotted and filamentary, reddening and fading as they spread.
  if (st.shells?.length) drawShells(ctx, F, st);
  // The shock ring racing out as it collapses.
  if (st.shock > 0.004) {
    ctx.strokeStyle = `rgba(255,213,160,${st.shock})`;
    ctx.lineWidth = Math.max(1.5, st.shockR * F.k * 0.044);
    flat(ctx, F, 0, 0, st.shockR);
    ctx.stroke();
  }
}

const fr = (x) => x - Math.floor(x);
const hs = (x) => fr(Math.sin(x * 12.9898) * 43758.5453);
/** Smooth periodic noise round a circle (u in turns), from a few seeded waves. */
function ringNoise(u, seed, t) {
  let v = 0, a = 1, n = 0;
  for (let k = 0; k < 5; k++) {
    const f = 3 + k * k * 4 + Math.floor(hs(seed + k) * 4);
    v += a * Math.sin(TAU * u * f + hs(seed * 1.7 + k) * TAU + t * (0.3 + 0.2 * k) * (k % 2 ? 1 : -1));
    n += a; a *= 0.6;
  }
  return v / n;
}

function drawShells(ctx, F, st) {
  const N = 220;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const sh of st.shells) {
    if (!(sh.a > 0.01)) continue;
    const R = sh.r * F.k, age = st.age - sh.t0, life = age / sh.life;
    if (R < 2) continue;
    const th = R * (0.035 + 0.05 * life); // it thickens as it spreads
    // Colour: yellow-white when fresh, deep red as it cools.
    const c0 = life < 0.3 ? [255, 214, 150] : life < 0.65 ? [255, 130, 60] : [200, 50, 40];
    const outer = [], inner = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, a = u * TAU;
      const n1 = ringNoise(u, sh.seed, age), n2 = ringNoise(u * 1.0, sh.seed + 31, age * 1.6);
      const rr = R * (1 + 0.045 * n1 + 0.02 * n2 * life);
      const w = th * (0.45 + 0.9 * (0.5 + 0.5 * ringNoise(u, sh.seed + 77, age * 0.7)));
      outer.push([F.x + Math.cos(a) * (rr + w), F.y + Math.sin(a) * (rr + w)]);
      inner.push([F.x + Math.cos(a) * Math.max(0, rr - w), F.y + Math.sin(a) * Math.max(0, rr - w)]);
    }
    const g = ctx.createRadialGradient(F.x, F.y, Math.max(0, R - th * 2.2), F.x, F.y, R + th * 2.2);
    g.addColorStop(0, `rgba(${c0},0)`);
    g.addColorStop(0.45, `rgba(${c0},${0.55 * sh.a})`);
    g.addColorStop(0.55, `rgba(${c0},${0.55 * sh.a})`);
    g.addColorStop(1, `rgba(${c0},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    outer.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    for (let i = N; i >= 0; i--) ctx.lineTo(inner[i][0], inner[i][1]);
    ctx.closePath();
    ctx.fill();
    // Filaments: thin bright strands along the shell, broken up where the noise is low.
    ctx.lineWidth = Math.max(0.7, th * 0.18);
    ctx.strokeStyle = `rgba(255,${Math.round(200 - 120 * life)},${Math.round(130 - 90 * life)},${0.5 * sh.a})`;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const on = ringNoise(u, sh.seed + 140, age * 0.5) > -0.1;
      if (!on) { pen = false; continue; }
      const a = u * TAU, rr = R * (1 + 0.045 * ringNoise(u, sh.seed, age) + 0.012 * ringNoise(u, sh.seed + 9, age * 2));
      const x = F.x + Math.cos(a) * rr, y = F.y + Math.sin(a) * rr;
      if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      pen = true;
    }
    ctx.stroke();
    // Knots: dense clumps glowing in the shell, and wisps trailing outward from them.
    for (let k = 0; k < 36; k++) {
      const u = hs(sh.seed + k * 3.3), a = u * TAU;
      const rr = R * (1 + 0.045 * ringNoise(u, sh.seed, age)) + th * (hs(sh.seed + k) - 0.5);
      const x = F.x + Math.cos(a) * rr, y = F.y + Math.sin(a) * rr;
      const kr = Math.max(1, th * (0.5 + hs(sh.seed + k * 7) * 1.1));
      glow(ctx, x, y, kr * 2.2, life < 0.4 ? [1, 0.85, 0.6] : [1, 0.42, 0.22], 0.55 * sh.a);
      if (k % 3 === 0) {
        ctx.lineWidth = Math.max(0.5, kr * 0.35);
        ctx.strokeStyle = `rgba(255,120,60,${0.3 * sh.a})`;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * kr * 4, y + Math.sin(a) * kr * 4); ctx.stroke();
      }
    }
  }
  ctx.restore();
}

// ---- the Rainbow Rift --------------------------------------------------------

function drawCubeGlow(ctx, m, sc, L, t) {
  const gl = m.riftGl || 0, spin = m.spinV ?? 0.7;
  const u = L / 1.45; // the cube's own units
  glow(ctx, sc.x, sc.y, u * (2.2 + gl * 5.5) * 0.5 * (1 + 0.05 * Math.sin(t * 40 * Math.min(1, gl))), hslRgb(t * 0.3, 0.6, 0.7), c01(0.25 + gl * 0.6));
  const k = sm((spin - 30) / 140);
  if (k > 0.02) {
    const c = hslRgb(t * 0.35, 0.8, 0.62);
    ctx.fillStyle = rgba(c, 0.55 * k);
    ctx.beginPath(); ctx.arc(sc.x, sc.y, u * 1.27 * (1 + 0.03 * Math.sin(t * 50)), 0, TAU); ctx.fill();
  }
  if (gl > 0.5) {
    // Electric arcs crackling off it.
    ctx.strokeStyle = `rgba(207,224,255,${c01(gl * 0.35)})`;
    ctx.lineWidth = 1;
    for (let a = 0; a < 9; a++) {
      const ang = rnd(0, TAU), Lr = rnd(2.4, 4);
      let px = Math.cos(ang) * 1.1, py = Math.sin(ang) * 1.1;
      ctx.beginPath(); ctx.moveTo(sc.x + px * u, sc.y - py * u);
      for (let s = 1; s <= 7; s++) {
        const r = 1.1 + ((Lr - 1.1) * s) / 7, j = ((0.28 * s) / 7) * 3;
        px = Math.cos(ang) * r + rnd(-j, j); py = Math.sin(ang) * r + rnd(-j, j);
        ctx.lineTo(sc.x + px * u, sc.y - py * u);
      }
      ctx.stroke();
    }
  }
}

function drawRift(ctx, cam, sys, a, t0) {
  const t = a.t, b = a.body;
  const F = frame(cam, sys, b, a.s, a.y0);
  const k = F.k;
  const open = a.openP ?? 0, gl = a.gl;
  // Dust whirled up by the vortex (dark, not glowing).
  ctx.globalCompositeOperation = 'source-over';
  if (a.W > 0.01) {
    const sz = Math.max(1.5, (a.R0 * 0.16 + a.WR * 0.004) * k);
    for (const q of a.dust) {
      const rn = Math.max(q.r / a.WR, 0.04);
      const bb = q.g * (1 - q.h) * (0.4 + 0.6 * (1 - rn));
      const [x, y] = pt(F, q.r * Math.cos(q.a), q.h * q.h * a.R0 * 6 * (1 + 3 * (1 - rn)));
      if (x < -sz || x > cam.w + sz || y < -sz || y > cam.h + sz) continue;
      const col = [Math.min(1, bb * 0.62 + 0.25), Math.min(1, bb * 0.55 + 0.22), Math.min(1, bb * 0.47 + 0.19)];
      const g = ctx.createRadialGradient(x, y, 0, x, y, sz);
      g.addColorStop(0, rgba(col, 0.35 * a.W)); g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, sz, 0, TAU); ctx.fill();
    }
  }
  // Storm clouds circling the pillar.
  const HS = a.Hs, BH = HS * 4.2, hb = a.hb || 0, pk = a.pk || 0;
  const pr = Math.max(a.R0 * 0.4, HS * 0.014) * (1 + 0.25 * c01((t - TB) / 1.5));
  if (pk > 0.01) {
    for (const c of a.aura) {
      const r = pr * c.r * (1 + 0.6 * c.h);
      const [x, y] = pt(F, Math.cos(c.a) * r, BH * hb * c.h + Math.sin(c.a) * r * TILT);
      const rad = pr * (2.2 + 1.6 * c.k) * (1 + c.h) * k * 0.5;
      const L = 0.1 + 0.12 * c.h;
      const col = [L * 0.9 + c.f * 0.8, L + c.f * 0.75, L * 1.35 + c.f];
      const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(1, rad));
      g.addColorStop(0, rgba(col, pk * 0.62));
      g.addColorStop(0.25, rgba(col, pk * 0.62 * 0.55));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, Math.max(1, rad), 0, TAU); ctx.fill();
    }
  }
  // The storm-cloud band round the sky portal, and the dark part of the gas ring.
  if (a.cloudO > 0.003) {
    const rot = t * 0.035;
    for (const c of a.clouds) {
      const d = c.f * a.Rp, al = c.al + rot;
      const [x, y] = pt(F, d * Math.cos(al), HS * c.h + d * Math.sin(al) * TILT);
      const rad = a.Rp * 0.34 * k * 0.5;
      if (x < -rad || x > cam.w + rad) continue;
      const col = [c.g, c.g * 1.06, c.g * 1.28];
      const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(1, rad));
      g.addColorStop(0, rgba(col, a.cloudO * 1.6));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, Math.max(1, rad), 0, TAU); ctx.fill();
    }
  }
  if (a.env > 0.003) {
    const ex = a.gasEx || 0;
    for (const G of a.gas) {
      const rk = a.Rp * G.rr * (1 + ex) + G.mr * Math.cos(G.mp);
      const alt = HS + G.mr * 0.8 * Math.sin(G.mp) + HS * 0.03 * Math.sin(G.al * 3 + t);
      const [x, y] = pt(F, rk * Math.cos(G.al), alt + rk * Math.sin(G.al) * TILT);
      const rad = Math.max(1, a.Rp * 0.14 * k * 0.5);
      if (x < -rad || x > cam.w + rad) continue;
      const q = 0.08 + 0.08 * G.w;
      ctx.fillStyle = rgba([q, q * 0.95, q * 1.2], 0.18 * a.env);
      ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.fill();
    }
  }
  ctx.globalCompositeOperation = 'lighter';
  // The sky portal: a swirling rainbow disc 30 km up, bright at its rim.
  if (a.open > 0.003) {
    const R = a.Rp * a.open;
    drawSwirl(ctx, F, HS, R, t, 0.55 * a.open, 1 + (a.skyB || 0) * 7, a.flash * 1.2 + gl * 0.25);
  }
  if (a.env > 0.003) {
    const ex = a.gasEx || 0;
    for (const G of a.gas) {
      const rk = a.Rp * G.rr * (1 + ex) + G.mr * Math.cos(G.mp);
      const alt = HS + G.mr * 0.8 * Math.sin(G.mp) + HS * 0.03 * Math.sin(G.al * 3 + t);
      const [x, y] = pt(F, rk * Math.cos(G.al), alt + rk * Math.sin(G.al) * TILT);
      const rad = Math.max(1, a.Rp * 0.09 * k * 0.5);
      if (x < -rad || x > cam.w + rad) continue;
      glow(ctx, x, y, rad, [0.5 + 0.8 * G.w, 0.55 + 0.35 * (1 - G.w), 1.1 * (1 - G.w) + 0.2], 0.6 * a.env);
    }
  }
  // Burning debris raining from the portal, and the fires where it lands.
  if ((a.I || 0) > 0.003) {
    const Lm = Math.max(0.6, Math.min(HS * 0.12, (cam.w / k) * 0.02));
    const hr = Math.max(60, HS * 0.014) * k * 0.5;
    ctx.lineWidth = Math.max(1, Math.min(3, hr * 0.4));
    for (let i = 0; i < a.rain.length; i++) {
      const r = a.rain[i];
      if (!r.on) continue;
      const s = a.s + r.x;
      const gy = groundAt(b, s);
      const y1 = gy + HS * (1 - r.u);
      const p1 = at(cam, sys, b, s, y1), p2 = at(cam, sys, b, s, y1 + Lm);
      if (p1[0] < -20 || p1[0] > cam.w + 20 || (p1[1] < -20 && p2[1] < -20) || p1[1] > cam.h + 20) continue;
      const head = [1.6, 0.55 + 0.6 * r.w, 0.1 + 0.5 * r.w * r.w];
      const g = ctx.createLinearGradient(p1[0], p1[1], p2[0], p2[1]);
      g.addColorStop(0, rgba(head, 1)); g.addColorStop(1, 'rgba(64,8,0,0)');
      ctx.strokeStyle = g;
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
      if (i < a.rain.length * 0.29) glow(ctx, p1[0], p1[1], Math.max(1.5, hr), [1, 0.4 + 0.5 * r.w, 0.1 + 0.45 * r.w * r.w], 1);
    }
  }
  if (a.fires.length) {
    const fr = Math.max(80, HS * 0.02) * k * 0.5;
    for (const f of a.fires) {
      const p = at(cam, sys, b, f.s, f.y);
      if (p[0] < -fr || p[0] > cam.w + fr || p[1] < -fr || p[1] > cam.h + fr) continue;
      const kk = c01(f.life / 2) * (0.75 + 0.5 * Math.random());
      glow(ctx, p[0], p[1], Math.max(1.5, fr), [1.6 * kk, f.g * kk, f.b * kk], 1);
    }
  }
  // Lightning.
  if (a.bolt && a.flash > 0.05) {
    const pts = a.bolt.pts.map(([s, y]) => at(cam, sys, b, s, y));
    ctx.strokeStyle = `rgba(216,230,255,${c01(a.flash)})`;
    ctx.shadowColor = 'rgba(170,200,255,0.9)'; ctx.shadowBlur = 12;
    ctx.lineWidth = 2;
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke();
    ctx.shadowBlur = 0;
    const p = at(cam, sys, b, a.bolt.s, a.bolt.gy + HS * 0.02);
    glow(ctx, p[0], p[1], Math.max(4, HS * 0.5 * k * 0.5), [0.7, 0.82, 1], a.flash * 0.9);
  }
  // The rift's own portal on the ground: swirl, rings, vortex, its glowing heart.
  if (open > 0.003) {
    const RX = a.RX, ZL = a.ZL;
    drawSwirl(ctx, F, ZL * 0.96, RX * open * (1 + 0.04 * Math.sin(t * 9)), t, 1, 1, gl * 0.5, true);
    for (let i = 0; i < 5; i++) {
      const f = (t * 0.55 + i / 5) % 1;
      const c = hslRgb((t * 0.2 + i / 5) % 1, 1, 0.55);
      const br = 2 * Math.sin(Math.PI * f) * open;
      ctx.strokeStyle = rgba(c.map((v) => v * Math.min(br, 1)), Math.min(1, br));
      ctx.lineWidth = Math.max(1, RX * 0.035 * k);
      flat(ctx, F, 0, ZL * 0.96, Math.max(0.001, RX * (1.3 - 0.95 * f) * open));
      ctx.stroke();
    }
    const vs = (a.R0 * 0.09 + RX * 0.012) * k * 0.5;
    for (const q of a.vort) {
      const rho = RX * (Math.pow(1 - q.f, 1.4) * q.r + 0.03) * open;
      const [x, y] = pt(F, Math.cos(q.a) * rho, ZL * 0.96 + q.f * a.H * open + Math.sin(q.a) * rho * TILT);
      const c = hsv(q.f * 0.9 + t * 0.3, 0.8, (1 - q.f * 0.5) * (0.5 + gl) * 1.4);
      glow(ctx, x, y, Math.max(1, vs), c, 1);
    }
    const [cx, cy] = pt(F, 0, a.R0 * 0.35 + ZL * 0.96);
    glow(ctx, cx, cy, (a.R0 * (1 + gl * 3.5) + RX * 0.25 * a.gx) * open * k * 0.5, hslRgb((t * 0.4) % 1, 0.5, 0.7), c01(0.2 + gl * 0.5) * open);
  }
  // The pillar of light bursting up into the sky, with a white-hot core and a glowing tip.
  if (pk > 0) {
    const fl2 = 0.85 + 0.15 * Math.sin(t * 47) * Math.sin(t * 13);
    const top = BH * hb;
    const pillar = (w, col, op) => {
      const [x0, y0] = pt(F, 0, 0), [x1, y1] = pt(F, 0, top);
      const nx = F.es[0] / (Math.hypot(...F.es) || 1), ny = F.es[1] / (Math.hypot(...F.es) || 1);
      const wp = Math.max(1, w * k);
      const g = ctx.createLinearGradient(x0 - nx * wp, y0 - ny * wp, x0 + nx * wp, y0 + ny * wp);
      g.addColorStop(0, rgba(col, 0)); g.addColorStop(0.5, rgba(col, op)); g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x0 - nx * wp, y0 - ny * wp); ctx.lineTo(x1 - nx * wp, y1 - ny * wp);
      ctx.lineTo(x1 + nx * wp, y1 + ny * wp); ctx.lineTo(x0 + nx * wp, y0 + ny * wp);
      ctx.fill();
    };
    pillar(pr, hslRgb((t * 0.8) % 1, 0.7, 0.65), pk * 0.55 * fl2);
    pillar(pr * 0.38, [1, 1, 1], pk * fl2 * 0.8);
    const [tx, ty] = pt(F, 0, top);
    glow(ctx, tx, ty, Math.max(a.R0 * 3, HS * 0.35) * pk * k * 0.5, hslRgb((t * 0.8) % 1, 0.6, 0.8), pk);
  }
  // Rainbow beams arcing out and chaining, and where they land.
  for (const bm of a.beams) {
    const p = c01(bm.t / bm.T), s0 = Math.max(0, p - 0.3);
    const NS = 24, pts = [];
    for (let i = 0; i < NS; i++) { const u = s0 + ((p - s0) * i) / (NS - 1); const [s, y] = a.arc(bm, u); pts.push(at(cam, sys, b, s, y)); }
    for (let i = 0; i < NS - 1; i++) {
      const f = i / (NS - 1);
      const c = hsv(bm.hue + (s0 + (p - s0) * f) * 1.1, 0.75, 0.05 + Math.pow(f, 1.6) * 2.6);
      ctx.strokeStyle = rgba(c, Math.min(1, Math.max(...c)));
      ctx.lineWidth = Math.max(1, 4.4 * (0.12 + 0.88 * f));
      ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i + 1][0], pts[i + 1][1]); ctx.stroke();
    }
    const h = pts[NS - 1];
    glow(ctx, h[0], h[1], 18 * (1 + 0.2 * Math.sin(bm.t * 40)), hslRgb(bm.hue, 0.6, 0.75), 1);
  }
  for (const I of a.imps) {
    const kk = I.t / 0.9;
    const G = frame(cam, sys, b, I.s, I.y);
    const c = hslRgb(I.hue, 1, 0.5 + 0.3 * (1 - kk)).map((v) => v * 2 * (1 - kk));
    ctx.strokeStyle = rgba(c, Math.min(1, 2 * (1 - kk)));
    ctx.lineWidth = Math.max(1, I.sz * 0.18 * k * (0.3 + 3 * Math.sqrt(kk)));
    flat(ctx, G, 0, 0, I.sz * (0.3 + 3 * Math.sqrt(kk)) * 0.91);
    ctx.stroke();
    const [fx2, fy2] = pt(G, 0, I.sz * 0.4);
    glow(ctx, fx2, fy2, I.sz * 5 * (1 - kk * 0.6) * k * 0.5, hslRgb(I.hue, 0.5, 0.8), (1 - kk) * (1 - kk));
  }
}

/** A swirling rainbow disc lying flat (the portal on the ground, or the one in the sky). */
function drawSwirl(ctx, F, dy, R, t, alpha, rim, g, ground = false) {
  const rp = R * F.k;
  if (rp < 0.5) return;
  const [x, y] = pt(F, 0, dy);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(F.es[1], F.es[0]));
  ctx.scale(1, TILT);
  if (ctx.createConicGradient) {
    const cg = ctx.createConicGradient(-t * (ground ? 0.4 : 0.25) * TAU, 0, 0);
    for (let i = 0; i <= 12; i++) { const c = hsv(i / 12, 1, 1).map((v) => v * (0.35 + 0.5 * (0.5 + 0.5 * Math.sin(i * 2.3 + t * 3))) * (0.6 + g)); cg.addColorStop(i / 12, rgba(c, alpha)); }
    ctx.fillStyle = cg;
  } else ctx.fillStyle = `rgba(200,120,255,${alpha * 0.5})`;
  ctx.beginPath(); ctx.arc(0, 0, rp, 0, TAU); ctx.fill();
  // Dark eye in the middle; bright blue-white rim.
  const eg = ctx.createRadialGradient(0, 0, 0, 0, 0, rp);
  if (ground) { eg.addColorStop(0, 'rgba(0,0,0,0)'); eg.addColorStop(1, 'rgba(0,0,0,0)'); }
  else {
    eg.addColorStop(0.8, 'rgba(0,0,0,0)');
    eg.addColorStop(0.95, rgba([0.6, 0.7, 1].map((v) => v * Math.min(rim, 3)), Math.min(1, 0.5 * rim)));
    eg.addColorStop(1, 'rgba(0,0,0,0)');
  }
  ctx.fillStyle = eg;
  ctx.beginPath(); ctx.arc(0, 0, rp, 0, TAU); ctx.fill();
  ctx.restore();
}

function drawBoom(ctx, cam, sys, bm) {
  const t = bm.t, fk = bm.fk;
  const F = frame(cam, sys, bm.body, bm.s, bm.y);
  const k = F.k;
  const [x, y] = pt(F, 0, bm.unit * 0.8);
  if (fk > 0.003) {
    glow(ctx, x, y, bm.BR * (0.15 + 1.1 * sm(t / 0.4)) * k * 0.5, [1, 1 - 0.25 * c01(t / 2), 1 - 0.6 * c01(t / 1.5)].map((v) => v * 2.5 * fk), c01(fk));
    glow(ctx, x, y, bm.BR * 0.12 * (1 + t) * k * 0.5, [3 * fk, 3 * fk, 3 * fk], c01(fk * 1.3));
  }
  const rk = c01(t / 2.2);
  if (rk < 1) {
    const c = [1, 0.85, 0.6].map((v) => v * 1.6 * (1 - rk));
    ctx.strokeStyle = rgba(c, Math.min(1, 1.6 * (1 - rk)));
    ctx.lineWidth = Math.max(1.5, bm.BR * 1.25 * Math.sqrt(rk) * 0.14 * k);
    flat(ctx, F, 0, bm.unit * 0.1, Math.max(1e-4, bm.BR * 1.25 * Math.sqrt(rk) * 0.93));
    ctx.stroke();
  }
}
