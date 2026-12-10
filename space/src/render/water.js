// Solar Sandbox: Space — the sea, side-on.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Drawn in two layers around everything that can be in the water:
//  back:  the water body, its colour from Beer–Lambert absorption with depth
//         (red light dies within metres, so shallows glow turquoise and the
//         deep turns navy), and caustics on a shallow sea bed;
//  front: a thin veil of the same water (so a swimmer or a sunk model is seen
//         through it), the surface sheen reflecting the sky, sharp sun glints,
//         whitecaps, surf and swash foam, and spray.

import { clamp, TAU } from '../core/units.js';
import { oceanOf } from '../world/ocean.js';

// Absorption per metre (red, green, blue) and in-scattered light.
const K = [0.45, 0.075, 0.05];
const INSCATTER = [0.07, 0.34, 0.5];
const DEEP = [0.008, 0.033, 0.075];
const DEPTHS = [0, 1, 2.5, 5, 10, 18, 30, 50, 80, 120];

function waterRgb(z, light) {
  const c = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const lin = (INSCATTER[i] * Math.exp(-K[i] * z) + DEEP[i]) * light;
    c[i] = Math.round(255 * Math.pow(clamp(lin, 0, 1), 1 / 2.2));
  }
  return c;
}

const wrapS = (s, circ) => ((s % circ) + circ) % circ;

/**
 * Sample the sea across the view (once per frame). Returns null when this
 * world has no sea or none is in view.
 */
export function waterFrame(scene, sys, prof) {
  const { b, s, a0, a1, spin, n: nG, hs } = prof;
  if (!s || !s.sea) return null;
  const cam = scene.camera;
  const R = b.radius;
  const arcG = ((a1 - a0) * R) / nG;
  let anyWet = false;
  for (let i = 0; i <= nG; i++) if (hs[i] < 0) { anyWet = true; break; }
  const light = scene.lightDir(sys, b);
  const thMid = (a0 + a1) / 2;
  const sunUp = Math.cos(thMid) * light[0] + Math.sin(thMid) * light[1];
  const day = clamp((sunUp + 0.12) / 0.32, 0, 1);
  const lightK = 0.08 + 0.92 * day;
  const t = sys.t;
  const P = [0, 0];
  const W = { b, R, cam, day, lightK, light, spin, a0, a1, t, runs: [], detail: false, sunUp };
  const ocean = oceanOf(s);
  // Close enough to see the waves: sample the real sea (2 m coastal tables).
  if (ocean && arcG < 25) {
    const nW = Math.round(clamp(cam.w / 1.6, 160, 700));
    const arc = ((a1 - a0) * R) / nW;
    W.detail = true;
    W.ocean = ocean;
    const o = {};
    const minLam = arc * 5;
    // Fine ripples only once you are right at the water (many px per metre).
    const rip = cam.scale > 25 ? clamp((cam.scale - 25) / 60, 0, 1) : 0;
    let run = null;
    for (let k = 0; k <= nW; k++) {
      const th = a0 + ((a1 - a0) * k) / nW;
      const s0 = wrapS((th - spin) * R, ocean.circ);
      ocean.wave(s0, t, o, minLam);
      if (!o.wet) { run = null; continue; }
      if (!run) { run = { sx: [], sy: [], bx: [], by: [], foam: [], eta: [], bed: [], s: [] }; W.runs.push(run); }
      let eta = o.eta;
      if (rip > 0) eta += rip * (0.025 * Math.sin(s0 * 5.1 - t * 6.2) + 0.018 * Math.sin(s0 * 9.3 + t * 7.7) + 0.012 * Math.sin(s0 * 17 - t * 11));
      const ths = th + o.x / R;
      cam.toScreen(b, (R + eta) * Math.cos(ths), (R + eta) * Math.sin(ths), P);
      run.sx.push(P[0]); run.sy.push(P[1]);
      cam.toScreen(b, (R + o.bed) * Math.cos(th), (R + o.bed) * Math.sin(th), P);
      run.bx.push(P[0]); run.by.push(P[1]);
      run.foam.push(o.foam); run.eta.push(eta); run.bed.push(o.bed); run.s.push(s0);
    }
  } else if (anyWet) {
    // From higher up: a calm sea level over the sea bed.
    let i = 0;
    while (i <= nG) {
      if (hs[i] >= 0) { i++; continue; }
      const start = Math.max(0, i - 1);
      while (i <= nG && hs[i] < 0) i++;
      const end = Math.min(nG, i);
      let run = null;
      const dry = ocean?.dry?.length ? ocean : null, o = {};
      for (let k = start; k <= end; k++) {
        const th = a0 + ((a1 - a0) * k) / nG;
        // A hollow boiled into the sea by a star shows from up here too.
        let eta = 0, foam = 0;
        if (dry && hs[k] < 0) {
          const s0 = wrapS((th - spin) * R, dry.circ);
          o.eta = 0; o.wet = true; o.foam = 0;
          dry.boiled(s0, hs[k], t, o);
          if (!o.wet) { run = null; continue; }
          eta = o.eta; foam = o.foam;
        }
        if (!run) { run = { sx: [], sy: [], bx: [], by: [], foam: [], eta: [], bed: [], s: [] }; W.runs.push(run); }
        cam.toScreen(b, (R + eta) * Math.cos(th), (R + eta) * Math.sin(th), P);
        run.sx.push(P[0]); run.sy.push(P[1]);
        run.bx.push(prof.pts[k * 2]); run.by.push(prof.pts[k * 2 + 1]);
        run.foam.push(foam); run.eta.push(eta); run.bed.push(Math.min(hs[k], 0)); run.s.push(0);
      }
    }
  }
  if (!W.runs.length) return null;
  // Screen "down" at the middle of the view, for the depth gradient.
  cam.toScreen(b, R * Math.cos(thMid), R * Math.sin(thMid), P);
  const x0 = P[0], y0 = P[1];
  cam.toScreen(b, (R - 120) * Math.cos(thMid), (R - 120) * Math.sin(thMid), P);
  W.grad = [x0, y0, P[0], P[1]];
  // Sun direction on screen (for glints).
  const r1 = R + 1000;
  cam.toScreen(b, R * Math.cos(thMid), R * Math.sin(thMid), P);
  const ax = P[0], ay = P[1];
  cam.toScreen(b, R * Math.cos(thMid) + light[0] * r1, R * Math.sin(thMid) + light[1] * r1, P);
  const L = Math.hypot(P[0] - ax, P[1] - ay) || 1;
  W.sun = [(P[0] - ax) / L, (P[1] - ay) / L];
  return W;
}

function runPath(run) {
  const p = new Path2D();
  const n = run.sx.length;
  p.moveTo(run.sx[0], run.sy[0]);
  for (let i = 1; i < n; i++) p.lineTo(run.sx[i], run.sy[i]);
  for (let i = n - 1; i >= 0; i--) p.lineTo(run.bx[i], run.by[i]);
  p.closePath();
  return p;
}

function depthGradient(ctx, W, alphaOf) {
  const [x0, y0, x1, y1] = W.grad;
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const z of DEPTHS) {
    const c = waterRgb(z, W.lightK);
    g.addColorStop(Math.min(1, z / 120), `rgba(${c[0]},${c[1]},${c[2]},${alphaOf(z)})`);
  }
  return g;
}

/** The water body behind swimmers and models. */
export function drawWaterBack(scene, ctx, W, fill) {
  if (!W) return;
  ctx.save();
  ctx.globalAlpha = fill;
  ctx.fillStyle = depthGradient(ctx, W, () => 1);
  for (const run of W.runs) {
    if (run.sx.length < 2) continue;
    run.path = runPath(run);
    ctx.fill(run.path);
  }
  // Caustics: sunlight focused by the waves dances on a shallow sea bed.
  if (W.detail && W.day > 0.05) {
    const cam = W.cam;
    ctx.lineWidth = clamp(cam.scale * 0.15, 1, 4);
    ctx.lineCap = 'round';
    for (const run of W.runs) {
      for (let i = 1; i < run.bx.length; i++) {
        const d = -run.bed[i];
        if (d <= 0 || d > 12) continue;
        const s = run.s[i];
        const q = Math.sin(s * 1.7 + W.t * 1.3) * Math.sin(s * 2.9 - W.t * 0.9 + 1.3);
        const a = Math.max(0, q) ** 2 * Math.exp(-d / 4) * 0.55 * W.day;
        if (a < 0.02) continue;
        ctx.strokeStyle = `rgba(230,255,240,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(run.bx[i - 1], run.by[i - 1]);
        ctx.lineTo(run.bx[i], run.by[i]);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** The veil, sheen, glints, foam and spray in front of swimmers and models. */
export function drawWaterFront(scene, ctx, W, fill) {
  if (!W) return;
  const cam = W.cam;
  ctx.save();
  ctx.globalAlpha = fill;
  // Things in the water are seen through it: clear near the top, gone deep down.
  ctx.fillStyle = depthGradient(ctx, W, (z) => (0.38 + 0.6 * (1 - Math.exp(-z / 8))).toFixed(3));
  for (const run of W.runs) if (run.path) ctx.fill(run.path);
  const sky = scene.sky?.horizon || [0.6, 0.75, 0.9];
  const sk = sky.map((v) => Math.round(255 * clamp(v * 0.85 + 0.15 * W.lightK, 0, 1)));
  const lw = clamp(cam.scale * 0.06, 1.2, 3.5);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const run of W.runs) {
    const n = run.sx.length;
    if (n < 2) continue;
    // Surface sheen: the sky mirrored at a grazing angle (Fresnel ≈ 1).
    ctx.strokeStyle = `rgba(${sk[0]},${sk[1]},${sk[2]},0.9)`;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(run.sx[0], run.sy[0]);
    for (let i = 1; i < n; i++) ctx.lineTo(run.sx[i], run.sy[i]);
    ctx.stroke();
    if (!W.detail) continue;
    // Sun glints on the faces that tip toward the sun.
    if (W.day > 0.02) {
      for (let i = 1; i < n; i++) {
        const dx = run.sx[i] - run.sx[i - 1], dy = run.sy[i] - run.sy[i - 1];
        const L = Math.hypot(dx, dy) || 1;
        // Outward normal of the surface segment (screen space, up is -y-ish).
        const nx = dy / L, ny = -dx / L;
        const c = nx * W.sun[0] + ny * W.sun[1];
        const lowSun = 1 + 2 * clamp(1 - W.sunUp * 2, 0, 1);
        const gl = Math.pow(Math.max(0, c), 24) * W.day * lowSun;
        if (gl < 0.06) continue;
        ctx.strokeStyle = `rgba(255,250,235,${clamp(gl, 0, 1).toFixed(3)})`;
        ctx.lineWidth = lw * 1.6;
        ctx.beginPath();
        ctx.moveTo(run.sx[i - 1], run.sy[i - 1]);
        ctx.lineTo(run.sx[i], run.sy[i]);
        ctx.stroke();
      }
    }
    // Foam: whitecaps, breakers and swash, with a band of churned white water below.
    for (let i = 1; i < n; i++) {
      const f = (run.foam[i] + run.foam[i - 1]) / 2;
      if (f < 0.08) continue;
      const a = clamp(f, 0, 1) * (0.35 + 0.65 * W.lightK);
      ctx.strokeStyle = `rgba(245,250,255,${(a * 0.35).toFixed(3)})`;
      ctx.lineWidth = Math.max(lw * 2.5, cam.scale * 0.9 * f);
      ctx.beginPath();
      ctx.moveTo(run.sx[i - 1], run.sy[i - 1]);
      ctx.lineTo(run.sx[i], run.sy[i]);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`;
      ctx.lineWidth = lw * (1 + f);
      ctx.stroke();
    }
  }
  // Spray and droplets.
  const oc = W.ocean;
  if (oc && oc.drops.length) {
    const R = W.R, P = [0, 0];
    ctx.fillStyle = `rgba(240,248,255,${(0.5 + 0.4 * W.lightK).toFixed(3)})`;
    for (const d of oc.drops) {
      const th = d.s / R + W.spin;
      if (th < W.a0 - 0.01 || th > W.a1 + 0.01) {
        // The window may be expressed one turn away.
        const th2 = th - TAU * Math.round((th - (W.a0 + W.a1) / 2) / TAU);
        if (th2 < W.a0 || th2 > W.a1) continue;
      }
      const thw = th - TAU * Math.round((th - (W.a0 + W.a1) / 2) / TAU);
      cam.toScreen(W.b, (R + d.y) * Math.cos(thw), (R + d.y) * Math.sin(thw), P);
      const r = Math.max(0.8, d.r * cam.scale);
      ctx.beginPath();
      ctx.arc(P[0], P[1], r, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}
