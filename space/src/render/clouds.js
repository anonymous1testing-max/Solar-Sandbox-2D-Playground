// Solar Sandbox: Space — cloud layers in the close-up (side-on) view.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// From far away the globe shader draws clouds on the sphere. Close to the
// ground you see the atmosphere side-on, so clouds are drawn here as real
// layers at their real heights: Earth's cumulus (~1.5–3.5 km) and cirrus
// (~9–10 km), Venus's sulfuric-acid deck (48–70 km, it hides the sky
// completely) and the haze above it. They drift with the wind and grow
// finer detail the closer you zoom, down to tens of metres.

import { clamp, TAU } from '../core/units.js';
import { nearFade } from './scene.js';
import { Noise3 } from '../world/noise.js';

const KM = 1000;

/**
 * Cloud layers by world. cover: share of the sky covered (1 = a solid deck);
 * cell: typical size of a cloud and the gaps between them; thick: how tall
 * the tallest clouds grow above their flat base.
 */
export const CLOUD_LAYERS = {
  earth: [
    { base: 1.4 * KM, thick: 2.4 * KM, flat: 0.03, cover: 0.42, cell: 9 * KM, color: [250, 250, 252], alpha: 0.94 },
    { base: 9 * KM, thick: 0.8 * KM, flat: 0.35, cover: 0.3, cell: 60 * KM, color: [238, 244, 253], alpha: 0.55 },
  ],
  venus: [
    { base: 48 * KM, thick: 22 * KM, flat: 0.1, cover: 1, cell: 250 * KM, color: [232, 200, 132], alpha: 0.97 },
    { base: 70 * KM, thick: 16 * KM, flat: 0.4, cover: 1, cell: 600 * KM, color: [242, 224, 172], alpha: 0.35 },
  ],
  titan: [
    { base: 60 * KM, thick: 120 * KM, flat: 0.6, cover: 1, cell: 800 * KM, color: [214, 160, 80], alpha: 0.4 },
  ],
};

const noises = new WeakMap();
function noiseFor(b) {
  let n = noises.get(b);
  if (!n) { n = new Noise3(((b.seed || 1) ^ 0x5bd1e995) >>> 0); noises.set(b, n); }
  return n;
}

/**
 * Cloud at angle phi (radians, fixed to the turning world) for one layer:
 * d = how much cloud (0 = clear sky), h = how far up its top billows (0–1),
 * with detail down to about minLambda metres.
 */
export function cloudAt(b, layer, li, phi, minLambda) {
  const n = noiseFor(b);
  const R = b.radius + layer.base;
  const c = Math.cos(phi), s = Math.sin(phi);
  const at = (lam, k) => n.noise((c * R) / lam, (s * R) / lam, 50 + li * 31 + k * 3.7);
  // Weather systems (thousands of km) decide where it is cloudy at all…
  const big = n.fbm(c * 2.5 + 30 + li * 11, s * 2.5, li * 7.3, 4);
  // …and cells a few times the cloud size make separate clouds with gaps.
  const cells = at(layer.cell * 4, 1) * 0.5 + at(layer.cell * 2, 2) * 0.35 + at(layer.cell, 3) * 0.25;
  let d;
  if (layer.cover >= 1) d = clamp(0.85 + cells * 0.4, 0.5, 1);
  else d = clamp((big * 0.7 + cells + (layer.cover - 0.5) * 0.9) * 4, 0, 1);
  // Billowing tops: rounded bumps from cloud size down to the finest detail.
  let h = 0, norm = 0, k = 0;
  for (let lam = layer.cell * 0.6; lam >= minLambda && k < 14; lam /= 2, k++) {
    const amp = (lam / layer.cell) ** 0.7;
    h += amp * (1 - Math.abs(at(lam, 10 + k)));
    norm += amp;
  }
  h = norm > 0 ? h / norm : 0.6;
  return { d, h: clamp((h - 0.35) * 1.6, 0, 1) };
}

/** Draw the cloud layers of body b in the side-on view. */
export function drawClouds(scene, ctx, sys, b) {
  const layers = CLOUD_LAYERS[(b.look || b.id)];
  if (!layers) return;
  const cam = scene.camera;
  const rpx = b.radius * cam.scale;
  // Fade in together with the side-on ground (the globe shows clouds before that).
  const fade = nearFade(rpx);
  if (fade <= 0.01) return;
  const [a0, a1] = scene.visibleAngles(b);
  const n = Math.round(clamp(cam.w / 2, 80, 360));
  const spin = sys.planarAngle(b);
  const drift = ((sys.t / 86400 / 40) % 1) * TAU; // winds: once round in ~40 days
  const light = scene.lightDir(sys, b);
  const P = [0, 0];
  const top = new Float64Array((n + 1) * 2), bot = new Float64Array((n + 1) * 2);
  const dens = new Float32Array(n + 1);
  ctx.save();
  layers.forEach((L, li) => {
    // Skip layers far off screen (more than a view away from the centre).
    const arc = ((a1 - a0) * (b.radius + L.base)) / n;
    const minLambda = Math.max(20, arc * 2);
    let litSum = 0;
    for (let i = 0; i <= n; i++) {
      const th = a0 + ((a1 - a0) * i) / n;
      const { d, h } = cloudAt(b, L, li, th - spin + drift, minLambda);
      dens[i] = d;
      // Flat bases, heaped tops: taller where the cloud is thicker.
      const rt = b.radius + L.base + L.thick * Math.sqrt(d) * (0.25 + 0.75 * h);
      const rb = b.radius + L.base - L.thick * L.flat * d * (0.5 + h * 0.5);
      cam.toScreen(b, rt * Math.cos(th), rt * Math.sin(th), P);
      top[i * 2] = P[0]; top[i * 2 + 1] = P[1];
      cam.toScreen(b, rb * Math.cos(th), rb * Math.sin(th), P);
      bot[i * 2] = P[0]; bot[i * 2 + 1] = P[1];
      litSum += clamp(0.2 + (Math.cos(th) * light[0] + Math.sin(th) * light[1]) * 2.2, 0.14, 1);
    }
    const lit = litSum / (n + 1);
    const col = L.color.map((v) => Math.round(v * lit));
    const dark = col.map((v) => Math.round(v * 0.72));
    const al = (L.alpha * fade).toFixed(3);
    // Sunlit tops, greyer bases.
    const m = n >> 1, ang = a0 + ((a1 - a0) * m) / n;
    const B = cam.toScreen(b, (b.radius + L.base) * Math.cos(ang), (b.radius + L.base) * Math.sin(ang), [0, 0]);
    const T = cam.toScreen(b, (b.radius + L.base + L.thick) * Math.cos(ang), (b.radius + L.base + L.thick) * Math.sin(ang), [0, 0]);
    const grad = ctx.createLinearGradient(B[0], B[1], T[0], T[1]);
    grad.addColorStop(0, `rgba(${dark.join(',')},${al})`);
    grad.addColorStop(0.6, `rgba(${col.join(',')},${al})`);
    grad.addColorStop(1, `rgba(${col.join(',')},${al})`);
    ctx.fillStyle = Math.hypot(T[0] - B[0], T[1] - B[1]) > 1 ? grad : `rgba(${col.join(',')},${al})`;
    // One polygon per stretch of cloud.
    let i = 0;
    while (i <= n) {
      if (dens[i] <= 0.01) { i++; continue; }
      const start = Math.max(0, i - 1);
      while (i <= n && dens[i] > 0.01) i++;
      const end = Math.min(n, i);
      ctx.beginPath();
      ctx.moveTo(bot[start * 2], bot[start * 2 + 1]);
      for (let k = start; k <= end; k++) ctx.lineTo(top[k * 2], top[k * 2 + 1]);
      for (let k = end; k >= start; k--) ctx.lineTo(bot[k * 2], bot[k * 2 + 1]);
      ctx.closePath();
      ctx.fill();
    }
  });
  ctx.restore();
}
