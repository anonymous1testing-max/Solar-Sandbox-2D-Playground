// Solar Sandbox: Space — ground detail in the close-up profile view.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Under the surface line: soil and subsoil that follow the ground, flat
// bedrock strata that hills cut through, and stones in the soil. On it:
// trees, shrubs, grass, boulders, rocks and pebbles from world/features.js,
// lit by the sun and fading in as you zoom closer.

import { TAU, clamp } from '../core/units.js';
import { hash01, periodicNoise1 } from '../world/noise.js';
import { featuresIn, groundMaterial } from '../world/features.js';

const css = (c, k = 1, a = 1) =>
  `rgba(${Math.round(clamp(c[0] * k, 0, 255))},${Math.round(clamp(c[1] * k, 0, 255))},${Math.round(clamp(c[2] * k, 0, 255))},${a})`;
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/**
 * prof: { b, s, a0, a1, n, pts, hs, lit, spin, path (Path2D of the ground),
 * fill (0…1 fade), sky ([r,g,b] colour behind) }.
 */
export function drawUnderground(scene, ctx, prof) {
  const { b, s, a0, a1, n, pts, hs, lit, spin, path, fill } = prof;
  const cam = scene.camera;
  const sc = cam.scale;
  const midI = n >> 1;
  const shade = lit[midI];
  // What the ground is made of changes with the terrain (beach, meadow,
  // snow …); within one kind the colours are those under the middle of the view.
  const midSurf = s.color(hs[midI], 0, 0.5);
  const mats = new Array(n + 1);
  for (let i = 0; i <= n; i++) mats[i] = groundMaterial(s, hs[i], midSurf);
  const mid = mats[midI];
  ctx.save();
  ctx.globalAlpha = fill;
  ctx.clip(path);
  const P = [0, 0];
  // Bedrock strata: flat layers (constant radius), so hills and valleys cut
  // across them. Pick a spacing that is 14–60 px on screen.
  let sp = mid.strata;
  while (sp * sc < 14) sp *= 4;
  while (sp * sc > 60 && sp > 0.5) sp /= 4;
  let hMax = -Infinity;
  for (let i = 0; i <= n; i++) hMax = Math.max(hMax, hs[i]);
  const depthView = (cam.h * 1.2) / sc;
  const kTop = Math.ceil((hMax + 1) / sp);
  const lines = Math.min(48, Math.ceil(depthView / sp) + Math.ceil((hMax - Math.min(...hs)) / sp) + 1);
  const m = Math.max(24, n >> 2);
  ctx.lineCap = 'butt';
  for (let k = 0; k < lines; k++) {
    const idx = kTop - k;
    const r0 = b.radius + idx * sp;
    const band = hash01(idx & 0xffff, 7, s.seed);
    const light = band > 0.5;
    const tint = mid.strataTint && band > 0.75 ? mid.strataTint : light ? [255, 255, 255] : [0, 0, 0];
    // Light bands only show where the sun lights the cut; dark bands always do.
    const a = mid.contrast * (0.4 + 0.6 * hash01(idx & 0xffff, 9, s.seed)) * (light ? 0.7 * shade : 0.5 + 0.5 * shade);
    ctx.strokeStyle = css(tint, light || tint === mid.strataTint ? shade : 1, a);
    ctx.lineWidth = Math.max(1, sp * sc * (0.25 + 0.5 * hash01(idx & 0xffff, 8, s.seed)));
    ctx.beginPath();
    for (let j = 0; j <= m; j++) {
      const th = a0 + ((a1 - a0) * j) / m;
      const u = (th - spin) * b.radius;
      // Gentle undulation so layers aren't ruler-straight.
      const r = r0 + sp * 0.35 * periodicNoise1((u / (sp * 40)) % 1e6, 1e6, idx);
      cam.toScreen(b, r * Math.cos(th), r * Math.sin(th), P);
      if (j) ctx.lineTo(P[0], P[1]); else ctx.moveTo(P[0], P[1]);
    }
    ctx.stroke();
  }
  // Subsoil and soil: bands that follow the surface. Stroke the surface
  // line twice as wide as the layer; the clip keeps only the part below.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const layer = (key, depthOf, colorOf) => {
    let i = 0;
    while (i < n) {
      const mi = mats[i];
      const w = depthOf(mi) * sc * 2;
      let j = i + 1;
      while (j < n && mats[j][key] === mi[key]) j++;
      if (w >= 1) {
        ctx.lineWidth = Math.min(w, cam.h * 4);
        ctx.strokeStyle = css(colorOf(mi), 0.25 + 0.75 * lit[i]);
        ctx.beginPath();
        ctx.moveTo(pts[i * 2], pts[i * 2 + 1]);
        for (let k = i + 1; k <= j; k++) ctx.lineTo(pts[k * 2], pts[k * 2 + 1]);
        ctx.stroke();
      }
      i = j;
    }
  };
  layer('key', (mt) => mt.subD, (mt) => mt.sub);
  layer('key', (mt) => mt.soilD, (mt) => mt.soil);
  // Stones in the soil, close up.
  if (sc > 12) {
    const cell = Math.max(0.15, 5 / sc);
    const deep = Math.min(mid.subD, (cam.h * 0.6) / sc);
    const u0 = (a0 - spin) * b.radius, u1 = (a1 - spin) * b.radius;
    const N = Math.max(1, Math.round(s.circ / cell));
    const cl = s.circ / N;
    const rows = Math.min(40, Math.ceil(deep / cell));
    const k0 = Math.floor(u0 / cl), k1 = Math.floor(u1 / cl);
    if ((k1 - k0) * rows < 6000) {
      for (let k = k0; k <= k1; k++) {
        const kk = ((k % N) + N) % N;
        for (let r = 0; r < rows; r++) {
          const hv = hash01(kk, r, s.seed + 31);
          if (hv > 0.12) continue;
          const u = (k + hash01(kk, r, s.seed + 32)) * cl;
          const th = u / b.radius + spin;
          const fi = ((th - a0) / (a1 - a0)) * n;
          const i = clamp(Math.floor(fi), 0, n - 1), f = fi - i;
          const hh = hs[i] + (hs[i + 1] - hs[i]) * f;
          const d = (r + hash01(kk, r, s.seed + 33)) * cell;
          const rr = b.radius + hh - d;
          cam.toScreen(b, rr * Math.cos(th), rr * Math.sin(th), P);
          const size = cell * sc * (0.12 + 0.3 * hash01(kk, r, s.seed + 34) ** 2);
          const mt = mats[i];
          ctx.fillStyle = css(mixc(mt.rockColor, mt.sub, 0.35), (0.45 + 0.55 * lit[i]) * (0.75 + 0.5 * hv / 0.12));
          ctx.beginPath();
          ctx.ellipse(P[0], P[1], size, size * 0.7, hv * 20, 0, TAU);
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();
  return mid;
}

/** Trees, shrubs, grass, boulders, rocks and pebbles standing on the ground line. */
export function drawSurfaceFeatures(scene, ctx, sys, prof) {
  const { b, s, a0, a1, n, pts, hs, lit, spin, fill, sky } = prof;
  if (fill < 0.05) return 0;
  const cam = scene.camera;
  const sc = cam.scale;
  const at = (phi) => {
    const fi = ((phi + spin - a0) / (a1 - a0)) * n;
    const i = clamp(Math.floor(fi), 0, n - 1), f = clamp(fi - i, 0, 1);
    return [i, f];
  };
  const hAt = (phi) => { const [i, f] = at(phi); return hs[i] + (hs[i + 1] - hs[i]) * f; };
  const feats = featuresIn(s, a0 - spin, a1 - spin, sc, hAt, (h) => s.color(h, 0, 0.5));
  if (!feats.length) return 0;
  // Sun direction on screen, for highlights and shadows.
  const light = scene.lightDir(sys, b);
  const midTh = (a0 + a1) / 2, rm = b.radius + hs[n >> 1];
  const M0 = cam.toScreen(b, rm * Math.cos(midTh), rm * Math.sin(midTh), [0, 0]);
  const M1 = cam.toScreen(b, rm * Math.cos(midTh) + light[0] * 1e3, rm * Math.sin(midTh) + light[1] * 1e3, [0, 0]);
  let lx = M1[0] - M0[0], ly = M1[1] - M0[1];
  const ll = Math.hypot(lx, ly) || 1; lx /= ll; ly /= ll;
  const t = sys.t;
  const order = { tree: 0, shrub: 1, boulder: 2, grass: 3, rock: 4, pebble: 5 };
  feats.sort((p, q) => order[p.kind] - order[q.kind]);
  const P = [0, 0], Q = [0, 0];
  ctx.save();
  const base = ctx.getTransform(); // includes the device pixel ratio
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const f of feats) {
    const [i, fr] = at(f.phi);
    if (f.h < 0 && s.sea) continue; // under the sea
    const bx = pts[i * 2] + (pts[i * 2 + 2] - pts[i * 2]) * fr;
    const by = pts[i * 2 + 1] + (pts[i * 2 + 3] - pts[i * 2 + 1]) * fr;
    if (bx < -400 || bx > cam.w + 400 || by < -400 || by > cam.h + 400) continue;
    // Local up on screen (radial), with its length = px per metre.
    const th = f.phi + spin, r = b.radius + f.h;
    cam.toScreen(b, r * Math.cos(th), r * Math.sin(th), P);
    cam.toScreen(b, (r + 1) * Math.cos(th), (r + 1) * Math.sin(th), Q);
    let ux = Q[0] - P[0], uy = Q[1] - P[1];
    const m = Math.hypot(ux, uy) || sc;
    ux /= m; uy /= m;
    const L = lit[i] + (lit[i + 1] - lit[i]) * fr;
    const px = f.size * m;
    if (px < 0.8) continue;
    ctx.globalAlpha = fill * f.fade;
    // Local frame: x along the ground (to the right of up), y up.
    ctx.setTransform(base);
    ctx.transform(-uy, ux, ux, uy, bx, by);
    const sunX = lx * -uy + ly * ux; // sun direction along local x
    if (f.kind === 'tree') drawTree(ctx, f, px, L, sky, t);
    else if (f.kind === 'shrub') drawShrub(ctx, f, px, L);
    else if (f.kind === 'grass') drawGrass(ctx, f, px, L, t);
    else drawRock(ctx, f, px, L, sunX);
  }
  ctx.restore();
  return feats.length;
}

function drawRock(ctx, f, px, L, sunX) {
  const mat = f.mat;
  const flat = mat.shape === 'slab' ? 0.32 : mat.shape === 'round' ? 0.6 : 0.72;
  const rr = px / 2;
  const nv = mat.shape === 'round' ? 10 : 7;
  const seed = Math.floor(f.r2 * 1e6);
  // Shadow on the side away from the sun.
  if (L > 0.2) {
    ctx.fillStyle = `rgba(0,0,0,${0.28 * L})`;
    ctx.beginPath();
    ctx.ellipse(-sunX * rr * 0.6, 0, rr * 1.15, rr * 0.18, 0, 0, TAU);
    ctx.fill();
  }
  ctx.beginPath();
  for (let j = 0; j < nv; j++) {
    const a = (j / nv) * TAU;
    const k = mat.shape === 'round' ? 0.92 + 0.12 * hash01(seed, j) : 0.7 + 0.45 * hash01(seed, j);
    const x = Math.cos(a) * rr * k, y = Math.sin(a) * rr * k * flat;
    const yy = Math.max(y + rr * flat * 0.35, -rr * 0.05); // sunk into the ground
    if (j) ctx.lineTo(x, yy); else ctx.moveTo(x, yy);
  }
  ctx.closePath();
  const c = mat.rockColor;
  const v = 0.85 + 0.3 * f.r1;
  const g = ctx.createLinearGradient(-sunX * rr, 0, sunX * rr, rr * flat * 1.2);
  g.addColorStop(0, css(c, v * (0.35 + 0.45 * L)));
  g.addColorStop(1, css(c, v * (0.4 + 0.85 * L)));
  ctx.fillStyle = g;
  ctx.fill();
  if (px > 6) {
    ctx.strokeStyle = css(c, 0.3 * (0.4 + 0.6 * L), 0.6);
    ctx.lineWidth = Math.max(0.6, px * 0.03);
    ctx.stroke();
  }
}

function drawGrass(ctx, f, px, L, t) {
  const blades = 3 + Math.floor(f.r2 * 4);
  const sway = Math.sin(t * 1.3 + f.u * 0.7) * 0.15;
  for (let j = 0; j < blades; j++) {
    const hj = px * (0.55 + 0.45 * hash01(Math.floor(f.r2 * 1e6), j));
    const x0 = (j - blades / 2) * px * 0.08;
    const lean = (hash01(Math.floor(f.r1 * 1e6), j) - 0.5) * 0.8 + sway;
    const g = 0.75 + 0.5 * hash01(Math.floor(f.r2 * 1e6), j + 9);
    ctx.strokeStyle = css([70 * g, 130 * g, 45 * g], 0.25 + 0.75 * L);
    ctx.lineWidth = Math.max(0.7, px * 0.07);
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.quadraticCurveTo(x0 + lean * hj * 0.3, hj * 0.6, x0 + lean * hj * 0.7, hj);
    ctx.stroke();
  }
}

function drawShrub(ctx, f, px, L) {
  const c = [52 + 30 * f.r2, 92 + 30 * f.r1, 40];
  for (let j = 0; j < 4; j++) {
    const x = (j - 1.5) * px * 0.22, y = px * (0.3 + 0.12 * hash01(Math.floor(f.r1 * 1e6), j));
    ctx.fillStyle = css(c, (0.25 + 0.75 * L) * (0.8 + 0.15 * j));
    ctx.beginPath();
    ctx.arc(x, y, px * 0.3, 0, TAU);
    ctx.fill();
  }
}

function drawTree(ctx, f, px, L, sky, t) {
  // Trees stand behind the action: a touch of haze in their colours.
  const haze = (c) => mixc(c, sky || [150, 180, 220], 0.18);
  const k = 0.2 + 0.8 * L;
  const trunkW = px * 0.05, trunkH = f.mat.conifer ? px * 0.25 : px * 0.45;
  ctx.fillStyle = css(haze([70, 50, 35]), k);
  ctx.fillRect(-trunkW / 2, 0, trunkW, trunkH + px * 0.05);
  const sway = Math.sin(t * 0.8 + f.u) * px * 0.008;
  if (f.mat.conifer || f.r2 > 0.8) {
    const c = haze([38 + 15 * f.r1, 78 + 20 * f.r2, 48]);
    for (let j = 0; j < 4; j++) {
      const y0 = px * (0.18 + j * 0.18), w = px * (0.24 - j * 0.045);
      ctx.fillStyle = css(c, k * (0.85 + j * 0.06));
      ctx.beginPath();
      ctx.moveTo(-w, y0);
      ctx.lineTo(w, y0);
      ctx.lineTo(sway * (j + 1), y0 + px * 0.32);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }
  const c = haze([60 + 30 * f.r1, 105 + 30 * f.r2, 45]);
  const blobs = [[0, 0.72, 0.24], [-0.16, 0.58, 0.18], [0.16, 0.6, 0.19], [0.05, 0.86, 0.16], [-0.08, 0.8, 0.15]];
  blobs.forEach(([x, y, r], j) => {
    ctx.fillStyle = css(c, k * (0.75 + 0.1 * j));
    ctx.beginPath();
    ctx.arc(x * px + sway * y, y * px, r * px, 0, TAU);
    ctx.fill();
  });
}
