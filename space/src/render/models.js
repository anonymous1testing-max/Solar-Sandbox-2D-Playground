// Solar Sandbox: Space — drawing the 3D models.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// The meshes (baked from Globe Playground's procedural models) are drawn
// with a small WebGL renderer into an offscreen canvas, lit by the world's
// own sun and sky, then copied into the scene between the back and the front
// of the sea, so what floats or sinks is seen through the water.

import { MODEL_DATA, MODEL_META } from '../data/models-data.js';
import { clamp, TAU } from '../core/units.js';

const VS = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aCol; attribute float aMat;
uniform mat3 uR; uniform vec2 uC; uniform float uK; uniform vec2 uView; uniform vec3 uPivot;
uniform vec4 uMatA[24]; uniform float uRough[24];
uniform float uRaw; uniform vec3 uNoff; uniform float uWob; uniform vec4 uW[6]; uniform vec4 uWt[6];
uniform float uBoil; uniform float uTv;
varying vec3 vN; varying vec3 vCol; varying vec4 vMat; varying float vRough; varying vec3 vP;
// The stellar core's gas dents where it is hit, and rings like a bubble (Globe Playground's wobble).
vec3 wobP(vec3 p) {
  vec3 n = normalize(p); float d = 0.0;
  for (int i = 0; i < 6; i++) {
    float A = uW[i].w; if (A < 0.0004) continue;
    float ang = acos(clamp(dot(n, uW[i].xyz), -1.0, 1.0));
    float age = uWt[i].x, om = uWt[i].y, dm = uWt[i].z, wd = uWt[i].w;
    float env = exp(-age * dm);
    float loc = exp(-(ang * ang) / (wd * wd)) * cos(om * age);
    float fr = ang - age * 1.7;
    float rip = exp(-(fr * fr) / (wd * wd * 0.7 + 0.05)) * cos(om * age * 0.8 - ang * 5.0) * smoothstep(0.0, 0.3, age);
    d -= A * env * (loc + 0.45 * rip);
  }
  return p * (1.0 + d);
}
float vh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(vh(i), vh(i + vec3(1,0,0)), f.x), mix(vh(i + vec3(0,1,0)), vh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(vh(i + vec3(0,0,1)), vh(i + vec3(1,0,1)), f.x), mix(vh(i + vec3(0,1,1)), vh(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main() {
  vec3 q = uRaw > 0.5 ? aPos : aPos / 32767.0 * 0.5;
  vec3 p0 = q - uPivot;
  if (uBoil > 0.0) {
    // Its plasma boils: convection swells and sinks the surface (seen at the edge).
    vec3 n = normalize(p0);
    float b = vn(n * 6.0 + vec3(uTv * 0.25, -uTv * 0.18, uTv * 0.21)) * 0.55
            + vn(n * 15.0 + vec3(-uTv * 0.55, uTv * 0.45, uTv * 0.3)) * 0.3
            + vn(n * 38.0 + vec3(uTv * 1.1, uTv * 0.9, -uTv)) * 0.15;
    p0 *= 1.0 + (b - 0.5) * 0.05 * uBoil;
  }
  if (uWob > 0.5) p0 = wobP(p0);
  vec3 p = uR * p0;
  vN = uR * (uRaw > 0.5 ? aNrm : aNrm / 127.0);
  vCol = aCol / 255.0;
  int mi = int(aMat + 0.5);
  vec4 ma = vec4(0.0); float ro = 0.8;
  for (int i = 0; i < 24; i++) { if (i == mi) { ma = uMatA[i]; ro = uRough[i]; } }
  vMat = ma; vRough = ro; vP = q - uNoff;
  vec2 sp = uC + vec2(p.x, -p.y) * uK;
  gl_Position = vec4(sp.x / uView.x * 2.0 - 1.0, 1.0 - sp.y / uView.y * 2.0, -p.z * 0.4 + 0.5, 1.0);
}`;

const FS = `
precision mediump float;
varying vec3 vN; varying vec3 vCol; varying vec4 vMat; varying float vRough; varying vec3 vP;
uniform vec3 uL; uniform vec3 uSun; uniform vec3 uSky; uniform float uTime; uniform float uRainbow; uniform float uPlasma;
uniform vec4 uD1; // burn, cracks, holes, heat (blast)
uniform vec4 uD2; // skin burnt off, burn-through, temperature, seed
uniform vec4 uD3; // char (rift), ember glow (rift), scratches, dents
uniform float uSoft; uniform float uHeat; uniform float uGlow;
float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * n3(p); p *= 2.03; a *= 0.5; } return s; }
vec3 hue(vec3 c, float a) { const vec3 k = vec3(0.57735); float ca = cos(a); return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca); }
// Distance to the nearest of a jittered lattice of points: convection cells.
float worley(vec3 p) {
  vec3 i = floor(p), f = fract(p); float d = 8.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = vec3(h3(i + g), h3(i + g + 11.3), h3(i + g + 27.1));
    vec3 r = g + o - f; d = min(d, dot(r, r));
  }
  return sqrt(d);
}
vec3 hsl(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 base = pow(vCol, vec3(2.2));
  if (uRainbow > 0.5) base = pow(hue(vCol, uTime * 0.8 + vP.y * 3.0), vec3(2.2));
  // Damage (Globe Playground's MODFX): it burns through, is blown open, charred, cracked, scratched.
  float dmg = uD1.x + uD1.y + uD1.z + uD1.w + uD2.x + uD2.y + uD2.z + uD3.x + uD3.y + uD3.z + uD3.w;
  float n1 = 0.5, n2 = 0.5, cr = 0.0, bm = 0.0;
  if (dmg > 0.001) {
    vec3 q = vP * 7.0 + uD2.w;
    n1 = fbm(q); n2 = fbm(q * 2.7 + 3.1);
    if (uD2.y > 0.001 && n1 < uD2.y * 1.1 - 0.05) discard;
    if (uD1.z > 0.01 && n2 < uD1.z * 0.5 - 0.02) discard;
    bm = smoothstep(0.3, 0.6, n1 + uD1.x * 0.6 - 0.3);
    cr = (1.0 - smoothstep(0.0, 0.02 + 0.03 * uD1.y, abs(n2 - 0.5))) * smoothstep(0.02, 0.3, uD1.y);
    float sc = uD3.z * smoothstep(0.82, 0.9, fract((vP.x * 0.8 + vP.y * 0.6 + vP.z * 0.4) * 38.0 + n1 * 4.0)) * step(0.45, n2);
    base = mix(base, base * 0.5 + 0.22, sc * 0.6);
    base *= 1.0 - uD3.w * 0.35 * smoothstep(0.4, 0.7, n2);
    base = mix(base, vec3(0.04, 0.032, 0.026), clamp(uD1.x * 1.25, 0.0, 1.0) * bm * 0.92);
    base = mix(base, vec3(0.05, 0.04, 0.035), uD2.x * (0.55 + 0.4 * n1));
    base = mix(base, vec3(0.045, 0.04, 0.04), uD3.x);
    base = mix(base, vec3(0.015, 0.01, 0.008), cr * 0.95);
  }
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(uL + V);
  float metal = vMat.w, rough = vRough;
  float diff = max(dot(N, uL), 0.0);
  float sp = pow(max(dot(N, H), 0.0), mix(300.0, 6.0, rough)) * mix(0.25, 1.2, metal) * (1.0 - 0.75 * rough);
  float fr = 0.04 + 0.96 * pow(1.0 - max(N.z, 0.0), 5.0);
  vec3 amb = uSky * (0.45 + 0.35 * N.y);
  vec3 col = base * (uSun * diff * (1.0 - 0.6 * metal) + amb * (1.0 - 0.5 * metal));
  col += (uSun * sp + uSky * fr * mix(0.15, 0.8, metal) * (1.0 - rough * 0.8) * mix(vec3(1.0), base * 2.0, metal)) * (1.0 - 0.8 * clamp(uD1.x + uD2.x + uD3.x, 0.0, 1.0));
  col += vMat.rgb;
  if (dmg > 0.001) {
    // Glow: hot from a fire or a star (dull red, orange, yellow), the blast's heat in its cracks, embers.
    float T = uD2.z;
    vec3 hot = mix(vec3(0.55, 0.04, 0.0), vec3(1.0, 0.42, 0.07), smoothstep(0.5, 1.1, T));
    hot = mix(hot, vec3(1.0, 0.85, 0.5), smoothstep(1.1, 1.5, T));
    col += hot * smoothstep(0.3, 0.9, T) * (0.35 + 0.65 * n1) * 1.3;
    col += vec3(1.0, 0.35, 0.06) * uD1.w * (cr * 1.6 + 0.35 * bm + 0.1);
    col += vec3(1.0, 0.32, 0.04) * uD3.y * 1.2 * (0.45 + 0.55 * n1);
  }
  if (uGlow > 0.0) col += pow(hsl(fract(uTime * 0.35)), vec3(2.2)) * uGlow;
  float al = 1.0;
  if (uPlasma > 0.5) {
    // A churning ball of plasma (deep red to gold), brightest in its granules.
    vec3 q = vP * 5.0;
    float n = fbm(q + vec3(uTime * 0.35, -uTime * 0.21, uTime * 0.18));
    float fil = fbm(q * 2.8 + vec3(n * 2.0, uTime * 0.7, 0.0));
    // Granulation: hot plasma wells up in the middle of each convection cell
    // and sinks, cooler and darker, in the lanes between (two sizes of cell).
    vec3 sn = normalize(vP);
    float c1 = worley(sn * 18.0 + vec3(n * 1.4, uTime * 0.05, -uTime * 0.04));
    float c2 = worley(sn * 58.0 + vec3(fil * 2.2, -uTime * 0.11, uTime * 0.09));
    float gran = smoothstep(0.95, 0.2, c2) * (0.6 + 0.4 * smoothstep(1.0, 0.3, c1));
    float lane = smoothstep(0.55, 1.05, c2) * 0.55 + smoothstep(0.7, 1.1, c1) * 0.45;
    // Dark, cooler spots where the field is knotted.
    float spot = smoothstep(0.66, 0.74, fbm(sn * 3.0 + vec3(uTime * 0.02, 3.0, 1.0)));
    float mu = max(N.z, 0.0);
    float limb = pow(1.0 - mu, 2.0);
    vec3 c = mix(vec3(0.12, 0.012, 0.025), vec3(0.55, 0.025, 0.018), smoothstep(0.25, 0.5, n));
    c = mix(c, vec3(1.0, 0.16, 0.018), smoothstep(0.45, 0.7, n));
    c = mix(c, vec3(1.0, 0.68, 0.2), gran * (0.35 + 0.4 * smoothstep(0.35, 0.65, fil)));
    c *= 1.0 - 0.32 * lane;
    c = mix(c, vec3(0.08, 0.01, 0.005), spot * 0.85);
    // Limb darkening: the edge is dimmer and redder, as on a real star.
    float ld = 0.4 + 0.6 * pow(mu, 0.55);
    col = c * 1.7 * ld + vec3(1.0, 0.23, 0.035) * (gran * 0.4 * ld + limb * 0.45 + uHeat * 0.18);
    col *= 1.0 + uHeat * 0.2;
    if (uSoft > 0.0) {
      // The critical star's skin is soft: it frays into glowing gas at the edge.
      float rim = 1.0 - max(N.z, 0.0);
      float eN = fbm(q * 0.6 + vec3(uTime * 0.09, uTime * 0.05, -uTime * 0.07));
      float edge = clamp(rim + (eN - 0.5) * 0.6 * uSoft, 0.0, 1.0);
      col = mix(col, vec3(0.95, 0.2, 0.02) * 1.6, smoothstep(0.3, 0.8, edge) * uSoft);
      col = mix(col, vec3(0.22, 0.02, 0.01), smoothstep(0.72, 1.0, edge) * uSoft);
      al = 1.0 - uSoft * smoothstep(0.35, 1.0, edge);
    }
  }
  gl_FragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.2)) * al, al);
}`;

let G = null;

function decode() {
  const bin = atob(MODEL_DATA);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

/** An icosphere for the stellar core. */
function sphereMesh(sub = 3) {
  const t = (1 + Math.sqrt(5)) / 2;
  let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => { const l = Math.hypot(...p); return p.map((x) => x / l); });
  let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < sub; s++) {
    const cache = new Map(), nf = [];
    const mid = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (cache.has(k)) return cache.get(k); const p = v[a].map((x, i) => (x + v[b][i]) / 2); const l = Math.hypot(...p); v.push(p.map((x) => x / l)); cache.set(k, v.length - 1); return v.length - 1; };
    for (const [a, b, c] of f) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    f = nf;
  }
  const n = v.length;
  const pos = new Int16Array(n * 3), nrm = new Int8Array(n * 3), col = new Uint8Array(n * 3).fill(255), mat = new Uint8Array(n);
  v.forEach((p, i) => { for (let k = 0; k < 3; k++) { pos[i * 3 + k] = Math.round(p[k] * 32767); nrm[i * 3 + k] = Math.round(p[k] * 127); } });
  const idx = new Uint16Array(f.length * 3);
  f.forEach((q, i) => idx.set(q, i * 3));
  return { pos, nrm, col, mat, idx };
}

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}

function init() {
  if (G) return G.ok ? G : null;
  G = { ok: false, meshes: new Map(), pieces: new Map() };
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true });
    if (!gl) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const U = {};
    for (const n of ['uR', 'uC', 'uK', 'uView', 'uPivot', 'uMatA', 'uRough', 'uL', 'uSun', 'uSky', 'uTime', 'uRainbow', 'uPlasma', 'uRaw', 'uNoff', 'uWob', 'uW', 'uWt', 'uD1', 'uD2', 'uD3', 'uSoft', 'uHeat', 'uGlow', 'uBoil', 'uTv']) U[n] = gl.getUniformLocation(prog, n);
    const A = {};
    for (const n of ['aPos', 'aNrm', 'aCol', 'aMat']) A[n] = gl.getAttribLocation(prog, n);
    Object.assign(G, { ok: true, canvas, gl, prog, U, A, bytes: null, uint32: !!gl.getExtension('OES_element_index_uint') });
  } catch (e) {
    console.warn('models renderer', e);
    return null;
  }
  return G;
}

function mesh(meta) {
  let m = G.meshes.get(meta.id);
  if (m) return m;
  const gl = G.gl;
  let arr;
  if (meta.proc === 'core') arr = sphereMesh(6); // 81,920 triangles: smooth at any size, even filling the screen
  else {
    if (!G.bytes) G.bytes = decode();
    const o = meta.off, nv = meta.nv;
    let p = o;
    const take = (Ctor, count, size) => { const out = new Ctor(G.bytes.buffer.slice(p, p + count * size)); p += count * size; return out; };
    const pos = take(Int16Array, nv * 3, 2);
    const nrm = take(Int8Array, nv * 3, 1);
    const col = take(Uint8Array, nv * 3, 1);
    const mat = take(Uint8Array, nv, 1);
    p = o + Math.ceil((nv * 13) / 4) * 4; // 6 + 3 + 3 + 1 bytes a vertex, padded
    const idx = meta.big ? take(Uint32Array, meta.ni, 4) : take(Uint16Array, meta.ni, 2);
    arr = { pos, nrm, col, mat, idx };
  }
  if (arr.idx instanceof Uint32Array && !G.uint32) return null;
  const buf = (data, target = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
  m = {
    pos: buf(arr.pos), nrm: buf(arr.nrm), col: buf(arr.col), mat: buf(new Float32Array(arr.mat)),
    idx: buf(arr.idx, gl.ELEMENT_ARRAY_BUFFER), n: arr.idx.length, type: arr.idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
  };
  // Pivot: the middle of its base, in model units (longest side = 1).
  const ext = meta.ext || [1, 1, 1];
  m.pivot = [0, -ext[1] / 2, 0];
  G.meshes.set(meta.id, m);
  return m;
}

/** Rotation: roll in the screen plane · a slight look from above · yaw. */
function rot(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const Y = [cy, 0, -sy, 0, 1, 0, sy, 0, cy]; // column-major
  const X = [1, 0, 0, 0, cp, sp, 0, -sp, cp];
  const Z = [cr, sr, 0, -sr, cr, 0, 0, 0, 1];
  const mul = (a, b) => { const o = new Array(9); for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2]; return o; };
  return new Float32Array(mul(Z, mul(X, Y)));
}

const ZERO4 = new Float32Array(4);

/** The model's damage for the shader (zero when it has none). */
function setDamage(D, heat = 0) {
  const { gl, U } = G;
  if (!D && !heat) { gl.uniform4fv(U.uD1, ZERO4); gl.uniform4fv(U.uD2, ZERO4); gl.uniform4fv(U.uD3, ZERO4); return; }
  D = D || {};
  gl.uniform4f(U.uD1, D.burn || 0, D.crk || 0, D.hol || 0, Math.max(D.heat || 0, heat));
  gl.uniform4f(U.uD2, D.skin || 0, D.deep || 0, D.Tg || 0, D.seed || 0);
  gl.uniform4f(U.uD3, D.char || 0, D.emb || 0, D.scr || 0, D.dent || 0);
}

function setMats(meta) {
  const { gl, U } = G;
  const ma = new Float32Array(24 * 4), ro = new Float32Array(24).fill(0.8);
  (meta.mats || []).forEach((q, i) => { if (i < 24) { ma.set([q[0], q[1], q[2], q[3]], i * 4); ro[i] = q[4]; } });
  gl.uniform4fv(U.uMatA, ma);
  gl.uniform1fv(U.uRough, ro);
  gl.uniform1f(U.uRainbow, meta.rainbow ? 1 : 0);
  gl.uniform1f(U.uPlasma, meta.proc === 'core' ? 1 : 0);
}

function drawMesh(meta, m, o) {
  const { gl, U, A } = G;
  gl.uniformMatrix3fv(U.uR, false, rot(o.yaw, o.pitch, o.roll));
  gl.uniform2f(U.uC, o.x, o.y);
  gl.uniform1f(U.uK, o.k);
  gl.uniform3fv(U.uPivot, o.pivot || m.pivot);
  gl.uniform1f(U.uRaw, 0);
  gl.uniform3f(U.uNoff, 0, 0, 0);
  gl.uniform1f(U.uWob, o.wob ? 1 : 0);
  if (o.wob) { gl.uniform4fv(U.uW, o.wob[0]); gl.uniform4fv(U.uWt, o.wob[1]); }
  gl.uniform1f(U.uSoft, o.soft || 0);
  gl.uniform1f(U.uHeat, o.heat || 0);
  gl.uniform1f(U.uGlow, o.glow || 0);
  gl.uniform1f(U.uBoil, meta.proc === 'core' ? 1 : 0);
  gl.uniform1f(U.uTv, (performance.now() / 1000) % 1000);
  setDamage(o.dmg);
  setMats(meta);
  const bind = (b, loc, size, type, norm) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0); };
  bind(m.pos, A.aPos, 3, gl.SHORT, false);
  bind(m.nrm, A.aNrm, 3, gl.BYTE, false);
  bind(m.col, A.aCol, 3, gl.UNSIGNED_BYTE, false);
  bind(m.mat, A.aMat, 1, gl.FLOAT, false);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
  gl.drawElements(gl.TRIANGLES, m.n, m.type, 0);
}

// Buffers for debris pieces (made when first drawn, dropped when gone).
let frame = 0;
function pieceBufs(p) {
  let b = G.pieces.get(p);
  if (!b) {
    const gl = G.gl;
    const buf = (data) => { const x = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, x); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return x; };
    b = { p: buf(p.P), n: buf(p.N), c: buf(p.C), m: buf(p.M), seen: frame };
    G.pieces.set(p, b);
  }
  b.seen = frame;
  return b;
}
function sweepPieces() {
  if (frame % 60) return;
  const gl = G.gl;
  for (const [p, b] of G.pieces) if (frame - b.seen > 120) { for (const k of ['p', 'n', 'c', 'm']) gl.deleteBuffer(b[k]); G.pieces.delete(p); }
}

function drawPiece(f, o) {
  const { gl, U, A } = G;
  const p = f.piece, b = pieceBufs(p);
  gl.uniformMatrix3fv(U.uR, false, rot(o.yaw, o.pitch, o.roll));
  gl.uniform2f(U.uC, o.x, o.y);
  gl.uniform1f(U.uK, o.k);
  gl.uniform3fv(U.uPivot, p.cen);
  gl.uniform1f(U.uRaw, 1);
  gl.uniform3f(U.uNoff, 0, (f.meta.ext || [1, 1, 1])[1] / 2, 0);
  gl.uniform1f(U.uWob, 0);
  gl.uniform1f(U.uSoft, 0);
  gl.uniform1f(U.uHeat, 0);
  gl.uniform1f(U.uGlow, 0);
  setDamage(f.dmg, f.heat);
  setMats(f.meta);
  const bind = (x, loc, size) => { gl.bindBuffer(gl.ARRAY_BUFFER, x); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); };
  bind(b.p, A.aPos, 3); bind(b.n, A.aNrm, 3); bind(b.c, A.aCol, 3); bind(b.m, A.aMat, 1);
  gl.drawArrays(gl.TRIANGLES, 0, p.n);
}

function begin(w, h, dpr) {
  const { gl, canvas } = G;
  const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.depthMask(true);
  gl.disable(gl.CULL_FACE);
  // (Everything is drawn premultiplied: the critical star's frayed edge is see-through.)
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(G.prog);
  gl.uniform2f(G.U.uView, w, h);
  gl.uniform1f(G.U.uTime, (performance.now() / 1000) % 1000);
  setDamage(null);
}

/** Screen position and up direction for a point (s, y) of a body. */
function place(cam, sys, b, s, y, P, Q) {
  const R = b.radius, th = s / R + sys.planarAngle(b), r = R + y;
  cam.toScreen(b, r * Math.cos(th), r * Math.sin(th), P);
  cam.toScreen(b, (r + 1) * Math.cos(th), (r + 1) * Math.sin(th), Q);
  return { th, ux: Q[0] - P[0], uy: Q[1] - P[1] };
}

/** Light for a spot on a body: direction on screen and how much day it is. */
function lightAt(scene, cam, sys, b, th, r, P, Q) {
  const L = scene.lightDir(sys, b);
  const sunUp = Math.cos(th) * L[0] + Math.sin(th) * L[1];
  const day = clamp((sunUp + 0.08) / 0.3, 0, 1);
  cam.toScreen(b, r * Math.cos(th) + L[0] * 1000, r * Math.sin(th) + L[1] * 1000, Q);
  let lx = Q[0] - P[0], ly = -(Q[1] - P[1]);
  const ll = Math.hypot(lx, ly) || 1;
  return { day, l: [lx / ll, ly / ll] };
}

/** Draw the models, their debris and any critical stars that are in view into the 2D scene. */
export function drawModels(scene, ctx, sys, models, fx = null) {
  const frags = fx ? fx.frags : [];
  const stars = fx ? fx.stars : [];
  if (!models.length && !frags.length && !stars.length) return;
  const cam = scene.camera;
  const P = [0, 0], Q = [0, 0];
  const list = [];
  const now = performance.now() / 1000;
  const rdt = clamp(now - (G?.lastT ?? now), 0, 0.05);
  if (G) G.lastT = now;
  for (const md of models) {
    md.screen = null;
    if (md.hidden) continue;
    const b = md.body;
    const R = b.radius;
    const { h: H } = md.dims();
    const vs = md.vscale ?? 1;
    const { th, ux, uy } = place(cam, sys, b, md.s, md.y, P, Q);
    const k = md.size * cam.scale * vs; // px for its longest side
    if (P[0] < -k * 2 || P[0] > cam.w + k * 2 || P[1] < -k * 2 || P[1] > cam.h + k * 2) continue;
    const roll = Math.atan2(-ux, -uy) + md.ang;
    // Its middle on screen, for taps and the menu.
    const ul = Math.hypot(ux, uy) || 1;
    const hp = H * cam.scale * vs;
    md.screen = { x: P[0] + (ux / ul) * hp / 2, y: P[1] + (uy / ul) * hp / 2, r: Math.max(22, Math.max(k, hp) * 0.55), top: P[1] + (uy / ul) * hp };
    if (k < 1.5) {
      // Too small for a mesh: a dot so you can still find (and tap) it.
      ctx.fillStyle = md.meta.proc === 'core' ? 'rgba(255,150,60,0.95)' : 'rgba(255,255,255,0.85)';
      ctx.beginPath(); ctx.arc(P[0], P[1] - 1.5, 2, 0, TAU); ctx.fill();
      continue;
    }
    const lt = lightAt(scene, cam, sys, b, th, R + md.y, P, Q);
    // The Rainbow Rift cube always turns; thrown, it spins up to a blur and glows.
    let yaw = md.yaw, pitch = 0.16, rl = roll, glow = 0;
    if (md.meta.id === 'rift') {
      const sp = md.spinV ?? 0.7;
      md.spinA = (md.spinA || 0) + sp * rdt;
      yaw += md.spinA * 1.21; pitch += md.spinA; rl += md.spinA * 0.73;
      glow = 0.06 + (md.riftGl || 0) * 1.3;
    }
    list.push({ md, x: P[0], y: P[1], k, roll: rl, yaw, pitch, glow, day: lt.day, l: lt.l });
  }
  const flist = [];
  for (const f of frags) {
    const b = f.body;
    const { th, ux, uy } = place(cam, sys, b, f.s, f.y, P, Q);
    const k = f.size * cam.scale;
    const rp = f.r * cam.scale;
    if (P[0] < -rp * 2 - 4 || P[0] > cam.w + rp * 2 + 4 || P[1] < -rp * 2 - 4 || P[1] > cam.h + rp * 2 + 4) continue;
    if (rp < 0.7) { ctx.fillStyle = f.heat > 0.3 ? 'rgba(255,140,60,0.9)' : 'rgba(60,55,50,0.9)'; ctx.fillRect(P[0] - 0.7, P[1] - 0.7, 1.4, 1.4); continue; }
    const lt = lightAt(scene, cam, sys, b, th, b.radius + f.y, P, Q);
    flist.push({ f, x: P[0], y: P[1], k, roll: Math.atan2(-ux, -uy) + f.roll, day: lt.day, l: lt.l });
  }
  const slist = [];
  for (const st of stars) {
    const b = st.body;
    const { ux, uy } = place(cam, sys, b, st.s, st.y, P, Q);
    const rp = st.radius * cam.scale;
    if (P[0] < -rp * 2 || P[0] > cam.w + rp * 2 || P[1] < -rp * 2 || P[1] > cam.h + rp * 2 || rp < 0.5) continue;
    slist.push({ st, x: P[0], y: P[1], k: rp * 2, roll: Math.atan2(-ux, -uy) });
  }
  if ((!list.length && !flist.length && !slist.length) || !init()) return;
  frame++;
  const dpr = cam.dpr || 1;
  begin(cam.w, cam.h, dpr);
  const gl = G.gl;
  const sky = scene.sky?.horizon || [0.55, 0.7, 0.9];
  const light = (it) => {
    const L = [it.l[0] * 0.85, it.l[1] * 0.85, 0.5];
    const ln = Math.hypot(...L);
    gl.uniform3f(G.U.uL, L[0] / ln, L[1] / ln, L[2] / ln);
    const sun = 1.25 * it.day;
    gl.uniform3f(G.U.uSun, sun, sun * 0.97, sun * 0.92);
    const amb = 0.1 + 0.6 * it.day;
    gl.uniform3f(G.U.uSky, sky[0] * amb + 0.03, sky[1] * amb + 0.03, sky[2] * amb + 0.04);
  };
  for (const it of list) {
    const meta = it.md.meta;
    const m = mesh(meta);
    if (!m) continue;
    light(it);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    drawMesh(meta, m, { x: it.x, y: it.y, k: it.k, yaw: it.yaw, pitch: it.pitch, roll: it.roll, dmg: it.md.dmg, glow: it.glow });
  }
  for (const it of flist) {
    light(it);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    drawPiece(it.f, { x: it.x, y: it.y, k: it.k, yaw: it.f.yaw, pitch: it.f.pitch, roll: it.roll });
  }
  // Critical stars, last: what they swallow is inside them.
  const core = MODEL_META.find((q) => q.proc === 'core');
  for (const it of slist) {
    const st = it.st, m = mesh(core);
    if (!m) continue;
    const wa = new Float32Array(24), wt = new Float32Array(24);
    st.wob.forEach((w, i) => { if (i < 6) { wa.set([w.dir[0], w.dir[1], 0, w.A], i * 4); wt.set([st.age - w.t0, w.om, w.dm, w.wd], i * 4); } });
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.depthMask(false);
    drawMesh(core, m, { x: it.x, y: it.y, k: it.k, yaw: st.age * 0.05, pitch: 0, roll: it.roll, pivot: [0, 0, 0], wob: st.wob.length ? [wa, wt] : null, soft: 1, heat: 0.8 + 0.2 * Math.sin(st.age * 5) + 0.3 * (st.pulseK || 0) });
    gl.depthMask(true);
  }
  sweepPieces();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(G.canvas, 0, 0);
  ctx.restore();
}

const thumbs = new Map();
/** A picture of a model for the tray (a canvas, cached). */
export function modelThumb(id, S = 112) {
  if (thumbs.has(id)) return thumbs.get(id);
  const meta = MODEL_META.find((q) => q.id === id);
  if (!meta || !init()) return null;
  const m = mesh(meta);
  if (!m) return null;
  begin(S, S, 1);
  const gl = G.gl;
  gl.uniform3f(G.U.uL, -0.45, 0.6, 0.66);
  gl.uniform3f(G.U.uSun, 1.25, 1.2, 1.12);
  gl.uniform3f(G.U.uSky, 0.5, 0.58, 0.7);
  const ey = (meta.ext || [1, 1, 1])[1];
  const yaw = { car: 1.2, ship: 1.25, sub: 1.25, plane: 1.15, rover: 1.0, bridge: 0.25 }[meta.id] ?? 0.55;
  drawMesh(meta, m, { x: S / 2, y: S / 2 + (ey * S * 0.78) / 2, k: S * 0.78, yaw, pitch: 0.3, roll: 0 });
  const c = document.createElement('canvas');
  c.width = c.height = S;
  c.getContext('2d').drawImage(G.canvas, 0, 0);
  thumbs.set(id, c);
  return c;
}
