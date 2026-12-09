// Solar Sandbox: Space — cutting a model into debris (Globe Playground's mesh fracture).
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// The model's own triangles are first subdivided (so even a 60-triangle
// house breaks into many pieces), then cut into F chunks: seeds are spread
// over the surface by area, more of them on the side the blast came from,
// and every triangle goes to its nearest seed (with a little warp so the
// cuts are ragged, not straight). Each chunk keeps the model's colours and
// materials. Positions are in model units (longest side = 1) with the base
// of the model at y = 0, like the renderer's.

import { MODEL_DATA, MODEL_META } from '../data/models-data.js';

let bytes = null;
function decode() {
  if (bytes) return bytes;
  const bin = atob(MODEL_DATA);
  bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** The model's triangles as flat arrays (non-indexed): p (x,y,z), n, c (0..255), m (material). */
export function meshTriangles(meta) {
  if (meta.proc === 'core') return sphereTris(meta);
  const B = decode();
  const o = meta.off, nv = meta.nv;
  let p = o;
  const take = (Ctor, count, size) => { const out = new Ctor(B.buffer.slice(p, p + count * size)); p += count * size; return out; };
  const pos = take(Int16Array, nv * 3, 2), nrm = take(Int8Array, nv * 3, 1), col = take(Uint8Array, nv * 3, 1), mat = take(Uint8Array, nv, 1);
  p = o + Math.ceil((nv * 13) / 4) * 4;
  const idx = meta.big ? take(Uint32Array, meta.ni, 4) : take(Uint16Array, meta.ni, 2);
  const base = -(meta.ext || [1, 1, 1])[1] / 2;
  const n = idx.length;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), M = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = idx[i];
    P[i * 3] = (pos[v * 3] / 32767) * 0.5;
    P[i * 3 + 1] = (pos[v * 3 + 1] / 32767) * 0.5 - base;
    P[i * 3 + 2] = (pos[v * 3 + 2] / 32767) * 0.5;
    for (let k = 0; k < 3; k++) { N[i * 3 + k] = nrm[v * 3 + k] / 127; C[i * 3 + k] = col[v * 3 + k]; }
    M[i] = mat[v];
  }
  return { P, N, C, M };
}

function sphereTris() {
  // (The stellar core never breaks: it goes critical instead.)
  return { P: new Float32Array(0), N: new Float32Array(0), C: new Float32Array(0), M: new Float32Array(0) };
}

/** Split long triangles in two (at the longest edge) until there are about `budget` of them. */
function refine(T, budget) {
  let { P, N, C, M } = T;
  let n = P.length / 9;
  const len2 = (t) => {
    let best = 0;
    for (let e = 0; e < 3; e++) {
      const a = t * 9 + e * 3, b = t * 9 + ((e + 1) % 3) * 3;
      const d = (P[a] - P[b]) ** 2 + (P[a + 1] - P[b + 1]) ** 2 + (P[a + 2] - P[b + 2]) ** 2;
      if (d > best) best = d;
    }
    return best;
  };
  for (let pass = 0; pass < 12 && n < budget; pass++) {
    // Split the longest half of the triangles each pass.
    const L = new Float32Array(n);
    for (let t = 0; t < n; t++) L[t] = len2(t);
    const sorted = Array.from(L).sort((a, b) => b - a);
    const cut = sorted[Math.min(n - 1, Math.floor(Math.min(n, budget - n) * 0.999))] || 0;
    const add = [];
    for (let t = 0; t < n; t++) if (L[t] > cut && L[t] > 1e-6 && n + add.length < budget) add.push(t);
    if (!add.length) break;
    const m2 = n + add.length;
    const P2 = new Float32Array(m2 * 9), N2 = new Float32Array(m2 * 9), C2 = new Float32Array(m2 * 9), M2 = new Float32Array(m2 * 3);
    P2.set(P); N2.set(N); C2.set(C); M2.set(M);
    let w = n;
    for (const t of add) {
      // Longest edge e: vertices i (e), j (e+1), k (e+2). Midpoint q of i–j.
      let be = 0, bd = -1;
      for (let e = 0; e < 3; e++) {
        const a = t * 9 + e * 3, b = t * 9 + ((e + 1) % 3) * 3;
        const d = (P[a] - P[b]) ** 2 + (P[a + 1] - P[b + 1]) ** 2 + (P[a + 2] - P[b + 2]) ** 2;
        if (d > bd) { bd = d; be = e; }
      }
      const vi = be, vj = (be + 1) % 3, vk = (be + 2) % 3;
      const mid = (A, dst, di) => { for (let c = 0; c < 3; c++) dst[di + c] = (A[t * 9 + vi * 3 + c] + A[t * 9 + vj * 3 + c]) / 2; };
      const copyV = (A, dst, di, v) => { for (let c = 0; c < 3; c++) dst[di + c] = A[t * 9 + v * 3 + c]; };
      // Triangle 1 (in place): i, q, k. Triangle 2 (new): q, j, k.
      for (const [A, D] of [[P, P2], [N, N2], [C, C2]]) {
        mid(A, D, t * 9 + vj * 3); // replace j by q in place
        copyV(A, D, w * 9 + 0, vk); // new: reorder as q, j, k keeping winding: (q, j, k)
        mid(A, D, w * 9 + 0);
        copyV(A, D, w * 9 + 3, vj);
        copyV(A, D, w * 9 + 6, vk);
      }
      M2[w * 3] = M2[w * 3 + 1] = M2[w * 3 + 2] = M[t * 3];
      w++;
    }
    P = P2; N = N2; C = C2; M = M2; n = m2;
  }
  return { P, N, C, M };
}

const rnd = (a, b) => a + Math.random() * (b - a);

/**
 * Cut a model into F pieces. toward: [x, y, z] in model units, where the blast
 * came from (more, smaller pieces there). Returns pieces with their own
 * triangles: { P, N, C, M, n (vertices), cen [x,y,z], r (model units) }.
 */
export function fracture(meta, F, toward = [0, 0, 1], budget = 6000) {
  let T = meshTriangles(meta);
  if (!T.P.length) return [];
  T = refine(T, budget);
  const { P, N, C, M } = T;
  const nt = P.length / 9;
  const cx = new Float32Array(nt), cy = new Float32Array(nt), cz = new Float32Array(nt), area = new Float32Array(nt);
  let tot = 0;
  for (let t = 0; t < nt; t++) {
    const o = t * 9;
    cx[t] = (P[o] + P[o + 3] + P[o + 6]) / 3; cy[t] = (P[o + 1] + P[o + 4] + P[o + 7]) / 3; cz[t] = (P[o + 2] + P[o + 5] + P[o + 8]) / 3;
    const bx = P[o + 3] - P[o], by = P[o + 4] - P[o + 1], bz = P[o + 5] - P[o + 2];
    const qx = P[o + 6] - P[o], qy = P[o + 7] - P[o + 1], qz = P[o + 8] - P[o + 2];
    area[t] = 0.5 * Math.hypot(by * qz - bz * qy, bz * qx - bx * qz, bx * qy - by * qx);
    tot += area[t];
  }
  // Seeds: area weighted, three times as dense on the blast side.
  const tl = Math.hypot(...toward) || 1;
  const tw = toward.map((v) => v / tl);
  const mx = [0, 0, 0];
  for (let t = 0; t < nt; t++) { mx[0] += cx[t] / nt; mx[1] += cy[t] / nt; mx[2] += cz[t] / nt; }
  const wts = new Float32Array(nt);
  let wsum = 0;
  for (let t = 0; t < nt; t++) {
    const d = (cx[t] - mx[0]) * tw[0] + (cy[t] - mx[1]) * tw[1] + (cz[t] - mx[2]) * tw[2];
    wts[t] = area[t] * (1 + 2 * Math.max(0, Math.tanh(d * 4)));
    wsum += wts[t];
  }
  F = Math.max(2, Math.min(F, nt));
  const seeds = [];
  for (let k = 0; k < F; k++) {
    let r = Math.random() * wsum, t = 0;
    while (t < nt - 1 && (r -= wts[t]) > 0) t++;
    seeds.push([cx[t] + rnd(-0.01, 0.01), cy[t] + rnd(-0.01, 0.01), cz[t] + rnd(-0.01, 0.01)]);
  }
  // Nearest seed for every triangle, with a little domain warp for ragged cuts.
  const lab = new Int32Array(nt);
  const cnt = new Int32Array(F);
  const warp = (x, y, z) => 0.035 * Math.sin(x * 23.1 + y * 7.3) * Math.cos(z * 19.7 - y * 11.9);
  for (let t = 0; t < nt; t++) {
    const x = cx[t] + warp(cx[t], cy[t], cz[t]), y = cy[t] + warp(cy[t], cz[t], cx[t]), z = cz[t] + warp(cz[t], cx[t], cy[t]);
    let best = 0, bd = Infinity;
    for (let k = 0; k < F; k++) {
      const s = seeds[k];
      const d = (x - s[0]) ** 2 + (y - s[1]) ** 2 + (z - s[2]) ** 2;
      if (d < bd) { bd = d; best = k; }
    }
    lab[t] = best; cnt[best]++;
  }
  const pieces = [];
  for (let k = 0; k < F; k++) {
    if (!cnt[k]) continue;
    const nv = cnt[k] * 3;
    const p = new Float32Array(nv * 3), nn = new Float32Array(nv * 3), c = new Float32Array(nv * 3), m = new Float32Array(nv);
    let w = 0, sx = 0, sy = 0, sz = 0;
    for (let t = 0; t < nt; t++) {
      if (lab[t] !== k) continue;
      p.set(P.subarray(t * 9, t * 9 + 9), w * 3); nn.set(N.subarray(t * 9, t * 9 + 9), w * 3); c.set(C.subarray(t * 9, t * 9 + 9), w * 3);
      m.set(M.subarray(t * 3, t * 3 + 3), w);
      sx += cx[t]; sy += cy[t]; sz += cz[t];
      w += 3;
    }
    const cen = [sx / cnt[k], sy / cnt[k], sz / cnt[k]];
    let r = 0;
    for (let i = 0; i < nv; i++) r = Math.max(r, Math.hypot(p[i * 3] - cen[0], p[i * 3 + 1] - cen[1], p[i * 3 + 2] - cen[2]));
    pieces.push({ P: p, N: nn, C: c, M: m, n: nv, cen, r: Math.max(r, 0.004), tris: cnt[k] });
  }
  return pieces;
}

export { MODEL_META };
