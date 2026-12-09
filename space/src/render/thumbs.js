// Solar Sandbox: Space — realistic little planet pictures for the build tray.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Each icon is the world's own generated map wrapped on a sphere, lit from
// the upper left, with its clouds, sea glint, air glow and rings: the same
// look the planet has in the game, not a flat coloured circle.

import { GlobeTexture } from './textures.js';
import { makeBody } from '../physics/system.js';
import { specFromDesign, designFromTemplate } from '../data/design.js';
import { clamp, TAU } from '../core/units.js';

const cache = new Map(); // key -> data URL

function hex(c) {
  const n = parseInt((c || '#888888').replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const AIR = {
  earth: [90, 150, 255], venus: [255, 215, 140], mars: [240, 150, 110],
  jupiter: [230, 205, 165], saturn: [240, 225, 170], neptune: [100, 140, 255], uranus: [150, 230, 240],
};

/** Draw body b (with a finished GlobeTexture) into an RGBA image of size S. */
export function paintGlobe(b, tex, S, opt = {}) {
  const img = opt.img || new Uint8ClampedArray(S * S * 4);
  const star = b.kind === 'star';
  const ring = b.rings;
  const R = S * (star ? 0.3 : ring ? ring.outer > 2 ? 0.21 : 0.3 : 0.42);
  const cx = S / 2, cy = S / 2;
  const look = b.look || b.id;
  const tilt = opt.tilt ?? clamp(b.tilt || 0, -0.5, 0.5);
  const elev = 0.32; // look a little down onto the north pole
  const spin = opt.spin ?? 1.1;
  const L = [-0.62, 0.42, 0.66];
  const ll = Math.hypot(...L); L[0] /= ll; L[1] /= ll; L[2] /= ll;
  const Hh = [L[0], L[1], L[2] + 1]; const hl = Math.hypot(...Hh); Hh[0] /= hl; Hh[1] /= hl; Hh[2] /= hl;
  const air = b.atmoColor ? hex(b.atmoColor) : AIR[look] || hex(b.color).map((v) => 128 + v / 2);
  const airK = star ? 0 : b.atmo ? clamp(0.25 + Math.log10(1 + (b.atmo.rho0 || 0) * 50) * 0.3, 0, 1) : 0;
  const base = hex(b.color);
  const ct = Math.cos(tilt), st = Math.sin(tilt), ce = Math.cos(elev), se = Math.sin(elev);
  // The pole (body z axis) in view space: lean by tilt, then toward the viewer.
  const pole = [-st, ct * ce, ct * se];
  const flat = clamp(b.flatten || 0, 0, 0.5);
  // Star glow, fading to nothing before the edge of the picture.
  const edge = S / 2 / R;
  const starGlow = (rr) => (Math.exp(-(rr - 1) * 3.2) * 0.75 + Math.exp(-(rr - 1) * 1.1) * 0.2) * clamp((edge - rr) / (edge - 1) * 1.6, 0, 1) ** 1.5;
  const sample = (map, u, v, k) => {
    const x = Math.min(tex.w - 1, Math.max(0, Math.floor(u * tex.w)));
    const y = Math.min(tex.h - 1, Math.max(0, Math.floor(v * tex.h)));
    return map[(y * tex.w + x) * 4 + k];
  };
  for (let j = opt.j0 ?? 0, j1 = opt.j1 ?? S; j < j1; j++) {
    for (let i = 0; i < S; i++) {
      const px = (i + 0.5 - cx) / R, py = -(j + 0.5 - cy) / R;
      // Flattened worlds: squash along the projected pole.
      let qx = px, qy = py;
      if (flat) { const pl = Math.hypot(pole[0], pole[1]); const ax = pole[0] / pl, ay = pole[1] / pl; const d = px * ax + py * ay; const k = 1 / (1 - flat * pl) - 1; qx += ax * d * k; qy += ay * d * k; }
      const r2 = qx * qx + qy * qy;
      let col = [0, 0, 0], a = 0, zs = -1e9;
      if (r2 < 1) {
        const z = Math.sqrt(1 - r2);
        zs = z;
        // To the body frame: undo the lean (about z), then the elevation (about x).
        const x1 = qx * ct + qy * st, y1 = -qx * st + qy * ct;
        const y2 = y1 * ce + z * se, z2 = -y1 * se + z * ce;
        const lat = Math.asin(clamp(y2, -1, 1));
        const lon = Math.atan2(x1, z2) + spin;
        const u = ((lon / TAU + 0.5) % 1 + 1) % 1, v = 0.5 - lat / Math.PI;
        let c = tex ? [sample(tex.data, u, v, 0), sample(tex.data, u, v, 1), sample(tex.data, u, v, 2)] : base;
        if (star) {
          const k = (0.45 + 0.55 * z ** 0.45) * 1.15;
          col = c.map((q) => Math.min(255, q * k));
        } else {
          const ndl = qx * L[0] + qy * L[1] + z * L[2];
          const diff = Math.max(0, ndl);
          let lit = c.map((q) => q * (diff * 1.1 + 0.03));
          let cloud = 0;
          if (tex && tex.sky) {
            cloud = sample(tex.sky, u, v, 0) / 255;
            lit = lit.map((q) => q + (245 * (diff * 1.05 + 0.02) - q) * cloud * 0.92);
          }
          if (b.ocean && tex && sample(tex.data, u, v, 3) < 5 && ndl > 0) {
            const sp = Math.max(0, qx * Hh[0] + qy * Hh[1] + z * Hh[2]) ** 60 * 0.8 * (1 - cloud);
            lit = lit.map((q) => q + 255 * sp);
          }
          if (airK) {
            const rim = (1 - z) ** 2.5 * airK * clamp((ndl + 0.25) / 0.6, 0, 1);
            lit = lit.map((q, m) => q + air[m] * rim);
          }
          col = lit;
        }
        // Soft antialiased edge.
        a = clamp((1 - Math.sqrt(r2)) * R * 1.2, 0, 1);
        col = col.map((q) => q * a);
        if (star) {
          // The glow shows through the last half pixel of the edge.
          const g = starGlow(1) * (1 - a);
          col = col.map((q, m) => q + base[m] * g);
          a += g;
        }
      } else if (airK) {
        const rr = Math.sqrt(r2);
        const d = (rr - 1) / 0.07;
        if (d < 1) {
          const lf = clamp(((qx / rr) * L[0] + (qy / rr) * L[1] + 0.35) / 0.75, 0, 1);
          a = (1 - d) ** 2 * airK * lf;
          col = air.map((q) => q * a);
        }
      }
      if (star && r2 >= 1) {
        a = starGlow(Math.sqrt(r2));
        col = base.map((q) => q * a);
      }
      if (ring) {
        // Where the pixel's line of sight meets the ring plane.
        if (Math.abs(pole[2]) > 1e-3) {
          const zq = -(pole[0] * px + pole[1] * py) / pole[2];
          const rr = Math.hypot(px, py, zq);
          if (rr > ring.inner && rr < ring.outer && (r2 >= 1 || zq > zs)) {
            const t = (rr - ring.inner) / (ring.outer - ring.inner);
            let dens = 0.62 + 0.2 * Math.sin(t * 13) + 0.1 * Math.sin(t * 29 + 1.3);
            if (t > 0.62 && t < 0.66) dens *= 0.08;
            dens = clamp(dens * Math.min(1, t / 0.05) * Math.min(1, (1 - t) / 0.08), 0, 1);
            // The planet's shadow on the far side of the rings.
            const behind = px * L[0] + py * L[1] + zq * L[2] < 0 && Math.hypot(px - L[0] * (px * L[0] + py * L[1] + zq * L[2]), py - L[1] * (px * L[0] + py * L[1] + zq * L[2])) < 1;
            const ra = dens * 0.85;
            const rc = hex(ring.color).map((q) => q * (0.6 + 0.4 * dens) * (behind ? 0.15 : 0.95) * ra);
            col = col.map((q, m) => rc[m] + q * (1 - ra));
            a = ra + a * (1 - ra);
          }
        }
      }
      const k = (j * S + i) * 4;
      // Stored un-premultiplied for the canvas.
      const ia = a > 1e-4 ? 1 / a : 0;
      img[k] = col[0] * ia; img[k + 1] = col[1] * ia; img[k + 2] = col[2] * ia; img[k + 3] = a * 255;
    }
  }
  return img;
}

/**
 * Icons are made in small slices in idle moments (a few milliseconds at a
 * time), so the game never stutters while they are drawn. Each icon is a
 * canvas, put straight into the page: nothing is encoded or decoded.
 */
const idle = (fn) => (typeof requestIdleCallback === 'function'
  ? requestIdleCallback(fn, { timeout: 250 })
  : setTimeout(() => fn({ timeRemaining: () => 6, didTimeout: false }), 16));

function job(t, S) {
  const spec = specFromDesign(designFromTemplate(t));
  const b = makeBody({ ...spec, id: `thumb-${t.id}`, seed: (t.id.length * 7919 + t.id.charCodeAt(0) * 131) >>> 0 });
  return { t, S, b, tex: new GlobeTexture(b, 256), img: new Uint8ClampedArray(S * S * 4), row: 0 };
}

/** Do up to `ms` of work on a job; returns the canvas once it is finished. */
function advance(j, ms) {
  const end = performance.now() + ms;
  while (!j.tex.done && performance.now() < end) j.tex.work(Math.max(1, end - performance.now()));
  while (j.tex.done && j.row < j.S && performance.now() < end) {
    paintGlobe(j.b, j.tex, j.S, { img: j.img, j0: j.row, j1: Math.min(j.S, j.row + 8) });
    j.row += 8;
  }
  if (j.row < j.S) return null;
  const c = document.createElement('canvas');
  c.width = c.height = j.S;
  c.getContext('2d').putImageData(new ImageData(j.img, j.S, j.S), 0, 0);
  return c;
}

/** A template's icon as a canvas (made now, in one go), or null without a canvas. */
export function thumbOf(t, S = 112) {
  const key = `${t.id}@${S}`;
  if (cache.has(key)) return cache.get(key);
  if (typeof document === 'undefined') return null;
  const j = job(t, S);
  let c = null;
  for (let n = 0; n < 1000 && !c; n++) c = advance(j, 1000);
  cache.set(key, c);
  return c;
}

/**
 * Make icons in idle slices, calling back with each finished canvas. Then
 * runs `after` (more work for the same idle time, e.g. the model pictures),
 * a few milliseconds at a time until it returns false.
 */
export function thumbsLater(list, S, onReady, after) {
  let i = 0, cur = null;
  const tick = (dl) => {
    // One slice: at most 8 ms (4 ms when the browser had no idle time to give).
    const end = performance.now() + (dl.didTimeout ? 4 : Math.min(8, dl.timeRemaining()));
    const budget = () => end - performance.now();
    let ms = budget();
    while (ms > 1) {
      if (!cur) {
        if (i >= list.length) {
          if (!after || after() === false) return;
          ms = budget(); continue;
        }
        const t = list[i++];
        const key = `${t.id}@${S}`;
        if (cache.has(key)) { onReady(t, cache.get(key)); continue; }
        try { cur = job(t, S); } catch { continue; }
      }
      let c = null;
      try { c = advance(cur, ms); } catch { cur = null; continue; }
      if (c) { cache.set(`${cur.t.id}@${S}`, c); onReady(cur.t, c); cur = null; }
      ms = budget();
    }
    idle(tick);
  };
  idle(tick);
}
