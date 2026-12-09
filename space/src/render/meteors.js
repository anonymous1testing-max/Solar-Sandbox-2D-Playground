// Solar Sandbox: Space — drawing meteor showers.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Every piece in flight is drawn: hot ones as glowing streaks along their
// paths (the colour of their temperature: dull red, orange, yellow, white)
// with a bright head; cold rock as short dark-grey dashes. WebGL lines and
// points into an offscreen canvas (hundreds of thousands are fine), laid
// over the 2D scene; a 2D fallback draws a sample of them.

import { clamp } from '../core/units.js';

const VS = `
attribute vec2 aPos;
attribute vec4 aCol;
attribute float aSize;
uniform vec2 uRes;
varying vec4 vCol;
void main() {
  gl_Position = vec4(aPos.x / uRes.x * 2.0 - 1.0, 1.0 - aPos.y / uRes.y * 2.0, 0.0, 1.0);
  gl_PointSize = aSize;
  vCol = aCol;
}`;
const FS = `
precision mediump float;
varying vec4 vCol;
uniform float uPt;
void main() {
  float a = 1.0;
  if (uPt > 0.5) {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r = dot(c, c);
    if (r > 1.0) discard;
    a = (1.0 - r) * (1.0 - r);
  }
  gl_FragColor = vCol * a;
}`;

// Colour by temperature (K), every 25 K up to 4000 K: r, g, b (0–255), glow (0–1).
const LUT = (() => {
  const n = 161, t = new Float32Array(n * 4);
  const stops = [[750, 120, 22, 8], [1000, 190, 40, 10], [1300, 255, 95, 25], [1700, 255, 160, 60], [2200, 255, 215, 130], [2900, 255, 245, 220], [4000, 215, 230, 255]];
  for (let i = 0; i < n; i++) {
    const T = i * 25;
    let j = 0;
    while (j < stops.length - 2 && T > stops[j + 1][0]) j++;
    const a = stops[j], b = stops[j + 1];
    const f = clamp((T - a[0]) / (b[0] - a[0]), 0, 1);
    t[i * 4] = a[1] + (b[1] - a[1]) * f;
    t[i * 4 + 1] = a[2] + (b[2] - a[2]) * f;
    t[i * 4 + 2] = a[3] + (b[3] - a[3]) * f;
    t[i * 4 + 3] = clamp((T - 750) / 1400, 0, 1);
  }
  return t;
})();

let G = null;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}

function init() {
  if (G) return G.ok ? G : null;
  G = { ok: false };
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const loc = (n) => gl.getAttribLocation(prog, n);
    Object.assign(G, {
      ok: true, canvas, gl, prog,
      aPos: loc('aPos'), aCol: loc('aCol'), aSize: loc('aSize'),
      uRes: gl.getUniformLocation(prog, 'uRes'), uPt: gl.getUniformLocation(prog, 'uPt'),
      bPos: gl.createBuffer(), bCol: gl.createBuffer(), bSize: gl.createBuffer(),
      cap: 0,
    });
  } catch (e) {
    console.warn('meteor renderer', e);
    return null;
  }
  return G;
}

function grow(n) {
  if (G.cap >= n) return;
  G.cap = Math.max(n, G.cap * 2, 4096);
  G.lp = new Float32Array(G.cap * 4); G.lc = new Uint8Array(G.cap * 8); // lines: 2 ends each
  G.pp = new Float32Array(G.cap * 2); G.pc = new Uint8Array(G.cap * 4); G.ps = new Float32Array(G.cap); // heads
  G.ls = new Float32Array(G.cap * 2);
}

/** Screen mapping of a world's turning frame: P = o + M · (x, y). */
function mapping(cam, sys, b) {
  const th = sys.planarAngle(b), c = Math.cos(th), s = Math.sin(th);
  const o = cam.toScreen(b, 0, 0, [0, 0]);
  const K = 1e3;
  const ex = cam.toScreen(b, K, 0, [0, 0]), ey = cam.toScreen(b, 0, K, [0, 0]);
  const ax = (ex[0] - o[0]) / K, ay = (ex[1] - o[1]) / K, bx = (ey[0] - o[0]) / K, by = (ey[1] - o[1]) / K;
  // (x, y) in the turning frame → world offset (rotate by th) → screen.
  return { ox: o[0], oy: o[1], m00: ax * c + bx * s, m01: -ax * s + bx * c, m10: ay * c + by * s, m11: -ay * s + by * c };
}

export function drawMeteors(scene, ctx, sys, met) {
  if (!met || !met.clouds.length) return;
  const cam = scene.camera;
  const W = cam.w, H = cam.h;
  let total = 0;
  for (const c of met.clouds) total += c.live;
  if (!total) return;
  const g = init();
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  // How long a streak is: the path over the last frame (at least 1/60 s of game time).
  const tr = Math.max(1 / 60, met.simDt || 0);
  if (!g) { drawFallback(ctx, cam, sys, met, tr); return; }
  grow(total);
  const { lp, lc, pp, pc, ps } = G;
  let nl = 0, np = 0;
  const pad = 40;
  for (const c of met.clouds) {
    const M = mapping(cam, sys, c.body);
    const { X, Y, VX, VY, T, A, D } = c;
    // Pixel size of a piece of rock at this zoom (heads of big chunks get bigger).
    const pxm = Math.hypot(M.m00, M.m10);
    // A dense cloud would add up to a white wall: each piece is dimmer the more there are.
    const bright = clamp(Math.sqrt(3000 / Math.max(1, c.live)), 0.07, 1);
    for (let i = 0; i < c.n; i++) {
      if (!A[i]) continue;
      const x = X[i], y = Y[i];
      const sx = M.ox + M.m00 * x + M.m01 * y, sy = M.oy + M.m10 * x + M.m11 * y;
      if (sx < -pad || sx > W + pad || sy < -pad || sy > H + pad) continue;
      let dx = (M.m00 * VX[i] + M.m01 * VY[i]) * tr, dy = (M.m10 * VX[i] + M.m11 * VY[i]) * tr;
      const Ti = T[i];
      const j = Math.min(160, Math.max(0, (Ti / 25) | 0)) * 4;
      const glow = LUT[j + 3];
      // Streak length: hot ones trail (×2.5), all at least a dot, at most 60 px.
      let len = Math.hypot(dx, dy);
      const want = clamp(len * (glow > 0 ? 2.5 : 1), 1.4, 32);
      if (len < 1e-6) { dx = 0; dy = 1; len = 1; }
      const k = want / len;
      dx *= k; dy *= k;
      const o4 = nl * 4, o8 = nl * 8;
      lp[o4] = sx; lp[o4 + 1] = sy; lp[o4 + 2] = sx - dx; lp[o4 + 3] = sy - dy;
      if (glow > 0) {
        // Hot: light added to the scene (premultiplied, alpha fading out as it gets brighter).
        const I = (0.35 + 0.65 * glow) * bright;
        lc[o8] = LUT[j] * I; lc[o8 + 1] = LUT[j + 1] * I; lc[o8 + 2] = LUT[j + 2] * I; lc[o8 + 3] = 0;
        lc[o8 + 4] = 0; lc[o8 + 5] = 0; lc[o8 + 6] = 0; lc[o8 + 7] = 0;
        const p2 = np * 2, p4 = np * 4;
        pp[p2] = sx; pp[p2 + 1] = sy;
        const J = glow * Math.min(1, bright * 1.5);
        pc[p4] = LUT[j] * J; pc[p4 + 1] = LUT[j + 1] * J; pc[p4 + 2] = LUT[j + 2] * J; pc[p4 + 3] = 0;
        ps[np] = clamp(D[i] * pxm * 3, 2, 7) * (0.7 + 0.6 * glow) * dpr;
        np++;
      } else {
        // Cold rock: an opaque grey dash, fading along its tail.
        const ca = 0.35 + 0.6 * bright;
        lc[o8] = 92 * ca; lc[o8 + 1] = 84 * ca; lc[o8 + 2] = 76 * ca; lc[o8 + 3] = 255 * ca;
        lc[o8 + 4] = 0; lc[o8 + 5] = 0; lc[o8 + 6] = 0; lc[o8 + 7] = 0;
        const big = D[i] * pxm;
        if (big > 2.2) {
          const p2 = np * 2, p4 = np * 4;
          pp[p2] = sx; pp[p2 + 1] = sy;
          pc[p4] = 96; pc[p4 + 1] = 88; pc[p4 + 2] = 80; pc[p4 + 3] = 255;
          ps[np] = Math.min(big, 12) * dpr;
          np++;
        }
      }
      nl++;
    }
  }
  if (!nl) return;
  const gl = G.gl, cv = G.canvas;
  const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  gl.viewport(0, 0, cw, ch);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(G.prog);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform2f(G.uRes, W, H);
  const draw = (pos, col, n, mode, sizes) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, G.bPos);
    gl.bufferData(gl.ARRAY_BUFFER, pos.subarray(0, n * 2), gl.STREAM_DRAW);
    gl.enableVertexAttribArray(G.aPos);
    gl.vertexAttribPointer(G.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, G.bCol);
    gl.bufferData(gl.ARRAY_BUFFER, col.subarray(0, n * 4), gl.STREAM_DRAW);
    gl.enableVertexAttribArray(G.aCol);
    gl.vertexAttribPointer(G.aCol, 4, gl.UNSIGNED_BYTE, true, 0, 0);
    if (G.aSize >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, G.bSize);
      gl.bufferData(gl.ARRAY_BUFFER, sizes.subarray(0, n), gl.STREAM_DRAW);
      gl.enableVertexAttribArray(G.aSize);
      gl.vertexAttribPointer(G.aSize, 1, gl.FLOAT, false, 0, 0);
    }
    gl.uniform1f(G.uPt, mode === gl.POINTS ? 1 : 0);
    gl.drawArrays(mode, 0, n);
  };
  draw(lp, lc, nl * 2, gl.LINES, G.ls);
  if (np) draw(pp, pc, np, gl.POINTS, ps);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(cv, 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

/** Without WebGL: a sample of the pieces as short strokes. */
function drawFallback(ctx, cam, sys, met, tr) {
  ctx.save();
  let budget = 6000;
  for (const c of met.clouds) {
    const M = mapping(cam, sys, c.body);
    const step = Math.max(1, Math.ceil(c.live / budget));
    ctx.lineWidth = 1.5;
    for (let i = 0; i < c.n; i += step) {
      if (!c.A[i]) continue;
      const x = c.X[i], y = c.Y[i];
      const sx = M.ox + M.m00 * x + M.m01 * y, sy = M.oy + M.m10 * x + M.m11 * y;
      if (sx < -20 || sx > cam.w + 20 || sy < -20 || sy > cam.h + 20) continue;
      const j = Math.min(160, Math.max(0, (c.T[i] / 25) | 0)) * 4;
      const hot = LUT[j + 3] > 0;
      ctx.globalCompositeOperation = hot ? 'lighter' : 'source-over';
      ctx.strokeStyle = hot ? `rgb(${LUT[j] | 0},${LUT[j + 1] | 0},${LUT[j + 2] | 0})` : 'rgb(110,100,90)';
      const dx = (M.m00 * c.VX[i] + M.m01 * c.VY[i]) * tr * (hot ? 2.5 : 1), dy = (M.m10 * c.VX[i] + M.m11 * c.VY[i]) * tr * (hot ? 2.5 : 1);
      const l = Math.hypot(dx, dy) || 1, k = clamp(l, 1.5, 60) / l;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - dx * k, sy - dy * k); ctx.stroke();
      budget--;
    }
  }
  ctx.restore();
}
