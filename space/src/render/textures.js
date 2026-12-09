// Solar Sandbox: Space — procedural globe textures.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Equirectangular maps (longitude across, latitude down) generated from each
// world's own height field, so the globe you see from orbit is the ground you
// land on. RGB is colour; alpha stores height for relief shading on rocky
// worlds. A second "sky" map holds clouds (R) and night lights (G).
//
// Generation runs a few rows at a time so the game never stalls.

import { clamp, TAU } from '../core/units.js';
import { Noise3 } from '../world/noise.js';
import { surfaceOf } from '../physics/explorer.js';
import { hasSolidSurface } from '../world/terrain.js';

function hex(c) {
  const n = parseInt(c.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a, b, t) {
  t = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

const BANDS = {
  jupiter: ['#efe3cc', '#c9a27a', '#e8d6b4', '#a8714a', '#f2e8d6', '#b98a62', '#d9c19c'],
  saturn: ['#efdcaa', '#d9bf85', '#e9d6a2', '#c7a86c', '#f0e2b8', '#d3b77c'],
  uranus: ['#a6e4ea', '#9adbe3', '#b2eaef', '#a0dfe6'],
  neptune: ['#3d63d6', '#4a72e0', '#3557c4', '#5a83ea', '#2f4fb8'],
};

/** Colour of a gas world at direction (x, y, z) in its own frame. */
function gasColor(body, noise, x, y, z) {
  const lat = Math.asin(clamp(z, -1, 1));
  const lon = Math.atan2(y, x);
  const pal = (BANDS[(body.look || body.id)] || null);
  const colors = pal ? pal.map(hex) : [hex(body.color), mix(hex(body.color), [255, 255, 255], 0.3), mix(hex(body.color), [0, 0, 0], 0.25)];
  const turb = noise.fbm(x * 3, y * 3, z * 9, 5) * 0.35;
  const t = (Math.sin(lat * ((body.look || body.id) === 'uranus' ? 6 : 11) + turb * 3) * 0.5 + 0.5) * (colors.length - 1);
  const i = Math.floor(t);
  let c = mix(colors[i], colors[Math.min(colors.length - 1, i + 1)], t - i);
  const swirl = noise.fbm(x * 8, y * 8, z * 20, 4);
  c = mix(c, [255, 255, 255], swirl * 0.25);
  if ((body.look || body.id) === 'jupiter') {
    // A great red storm south of the equator.
    const dl = lon - 0.9, dz = (lat + 0.39) * 2.2;
    const d = Math.hypot(dl, dz);
    if (d < 0.22) c = mix(c, mix([200, 90, 60], [230, 140, 100], d / 0.22 + swirl * 0.3), 1 - (d / 0.22) ** 3);
  }
  if ((body.look || body.id) === 'neptune') {
    const d = Math.hypot(lon + 1.2, (lat + 0.35) * 2);
    if (d < 0.18) c = mix(c, [25, 35, 110], 1 - d / 0.18);
    if (noise.noise(x * 6, y * 6, z * 14) > 0.42) c = mix(c, [235, 240, 255], 0.7);
  }
  return c;
}

function starColor(body, noise, x, y, z) {
  const base = hex(body.color || '#ffcc55');
  const g = noise.noise(x * 60, y * 60, z * 60) * 0.5 + noise.noise(x * 18, y * 18, z * 18) * 0.5;
  let c = mix(base, [255, 250, 225], 0.35 + g * 0.35);
  const spot = noise.noise(x * 7 + 4, y * 7, z * 7);
  if (spot > 0.55 && Math.abs(z) < 0.5) c = mix(c, [90, 40, 10], (spot - 0.55) * 4);
  return c;
}

// Pictures uploaded as a world's map (data URLs), decoded once and shared.
const IMAGES = new Map(); // url -> { img, ready, failed, scaled: Map(width -> RGBA) }

function imagePixels(url, w, h) {
  if (typeof Image === 'undefined' || typeof document === 'undefined') return 'failed';
  let e = IMAGES.get(url);
  if (!e) {
    e = { img: new Image(), ready: false, failed: false, scaled: new Map() };
    e.img.onload = () => { e.ready = true; };
    e.img.onerror = () => { e.failed = true; };
    e.img.src = url;
    IMAGES.set(url, e);
  }
  if (e.failed) return 'failed';
  if (!e.ready) return null;
  let px = e.scaled.get(w);
  if (!px) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(e.img, 0, 0, w, h);
    px = cx.getImageData(0, 0, w, h).data;
    e.scaled.set(w, px);
  }
  return px;
}

export class GlobeTexture {
  constructor(body, width) {
    this.body = body;
    this.w = width;
    this.h = width / 2;
    this.data = new Uint8Array(this.w * this.h * 4);
    this.sky = (body.look || body.id) === 'earth' || body.clouds || body.cloudCover > 0 ? new Uint8Array(this.w * this.h * 4) : null;
    this.pix = null; // an uploaded picture's pixels, once decoded
    this.row = 0;
    this.done = false;
    this.version = 0;
    this.noise = new Noise3((body.seed ^ 0x5bd1e995) >>> 0);
    this.solid = hasSolidSurface(body);
    this.surface = this.solid ? surfaceOf(body) : null;
  }

  /** Generate up to `budgetMs` milliseconds of rows. Returns true when complete. */
  work(budgetMs) {
    if (this.done) return true;
    const { w, h, data, body } = this;
    if (body.texture && !this.pix) {
      const px = imagePixels(body.texture, w, h);
      if (px === null) return false; // still decoding
      this.pix = px === 'failed' ? false : px;
    }
    const t0 = performance.now();
    const cover = (body.look || body.id) === 'earth' ? 0.42 : clamp(body.cloudCover || 0, 0, 1);
    const n = this.noise;
    while (this.row < h && performance.now() - t0 < budgetMs) {
      const j = this.row++;
      const lat = Math.PI / 2 - ((j + 0.5) / h) * Math.PI;
      const cl = Math.cos(lat), sl = Math.sin(lat);
      for (let i = 0; i < w; i++) {
        const lon = ((i + 0.5) / w) * TAU - Math.PI;
        const x = cl * Math.cos(lon), y = cl * Math.sin(lon), z = sl;
        let c;
        let a = 128;
        if (this.pix) {
          // An uploaded picture: its colours, with height guessed from brightness.
          const k = (j * w + i) * 4;
          c = [this.pix[k], this.pix[k + 1], this.pix[k + 2]];
          if (this.solid) a = clamp(Math.round(96 + (c[0] + c[1] + c[2]) / 12), 1, 255);
          if (this.sky && cover > 0) this.sky[k] = clamp((n.fbm(x * 2.5 + 30, y * 2.5, z * 2.5 + lat * 0.8, 6) - (0.3 - 0.6 * cover)) * 3, 0, 1) * 255;
        } else if (this.solid) {
          const s = this.surface;
          const hgt = s.large(x, y, z);
          const detail = n.noise(x * 40, y * 40, z * 40) * 0.5 + 0.5;
          c = s.color(hgt, lat, detail);
          // Generated from a picture: take on its colours, keep the generated shading.
          const rc = s.ref && s.refColorAt(x, y, z);
          if (rc) c = mix(c, rc.map((v) => Math.min(255, v * (0.85 + detail * 0.3))), s.sea && hgt < 0 ? 0.35 : 0.6);
          // Crater-like speckle on airless worlds, so they read as cratered from orbit.
          if (s.style.craters > 0.1 && !(s.sea && hgt < 0)) {
            const cr = n.noise(x * 25 + 9, y * 25, z * 25);
            if (cr > 0.45) c = mix(c, [255, 255, 255], (cr - 0.45) * 1.2);
            if (cr < -0.5) c = mix(c, [0, 0, 0], (-cr - 0.5) * 1.2);
          }
          if (body.clouds === 'thick' || body.clouds === 'haze') {
            const haze = (body.look || body.id) === 'venus' ? hex('#e6c27a') : hex('#d49a3c');
            const sw = n.fbm(x * 2 + lat * 3, y * 2, z * 6, 5);
            c = mix(c, mix(haze, [255, 240, 200], sw * 0.6 + 0.2), body.clouds === 'thick' ? 0.97 : 0.88);
          }
          a = s.sea && hgt < 0 ? 0 : clamp(Math.round(128 + (hgt / (s.relief * 2.4)) * 127), 1, 255);
          if (this.sky && cover > 0) {
            const cloud = clamp((n.fbm(x * 2.5 + 30, y * 2.5, z * 2.5 + lat * 0.8, 6) - (0.3 - 0.6 * cover)) * 3, 0, 1);
            const city = (body.look || body.id) === 'earth' && hgt > 0 && hgt < 1500 && Math.abs(lat) < 1.1
              ? clamp((n.noise(x * 60, y * 60, z * 60) - 0.15) * 4, 0, 1) * clamp((n.noise(x * 6, y * 6, z * 6) + 0.1) * 3, 0, 1)
              : 0;
            const k = (j * w + i) * 4;
            this.sky[k] = cloud * 255;
            this.sky[k + 1] = city * 255;
          }
        } else if (body.kind === 'star') {
          c = starColor(body, n, x, y, z);
        } else {
          c = gasColor(body, n, x, y, z);
        }
        const k = (j * w + i) * 4;
        data[k] = c[0]; data[k + 1] = c[1]; data[k + 2] = c[2]; data[k + 3] = a;
      }
    }
    this.version++;
    if (this.row >= h) this.done = true;
    return this.done;
  }
}

/**
 * Keeps one texture per body. Each body gets a quick small map first and a
 * detailed one once it is big on screen.
 */
export class TextureStore {
  constructor() {
    this.map = new Map(); // body → { lo, hi }
  }

  get(body) {
    let e = this.map.get(body);
    if (!e || e.radius !== body.radius || e.rev !== (body.rev || 0)) {
      // An edited world keeps showing its old map until the new one is ready.
      const prev = e ? this.bestOf(e) || e.prev : null;
      e = { lo: new GlobeTexture(body, 128), mid: null, hi: null, radius: body.radius, rev: body.rev || 0, prev };
      this.map.set(body, e);
    }
    return e;
  }

  bestOf(e) {
    if (e.hi && e.hi.done) return e.hi;
    if (e.mid && e.mid.done) return e.mid;
    return e.lo.done ? e.lo : null;
  }

  /** Spend about budgetMs generating textures for the bodies that need them. */
  update(wanted, budgetMs = 6) {
    const t0 = performance.now();
    for (const { body, px } of wanted) {
      const left = budgetMs - (performance.now() - t0);
      if (left <= 0) break;
      const e = this.get(body);
      if (!e.lo.done) { e.lo.work(left); continue; }
      if (px > 40) {
        // A quick medium map first, then the detailed one.
        if (!e.mid) e.mid = new GlobeTexture(body, 384);
        if (!e.mid.done) { e.mid.work(left); continue; }
        if (!e.hi) e.hi = new GlobeTexture(body, 1024);
        if (!e.hi.done) e.hi.work(left);
      }
    }
  }

  best(body) {
    const e = this.map.get(body);
    if (!e) return null;
    return this.bestOf(e) || e.prev || null;
  }

  forget(body) {
    this.map.delete(body);
  }

  /** Every map still in use (so the GPU copies of the others can be freed). */
  liveKeys() {
    const keys = new Set();
    for (const e of this.map.values()) {
      for (const t of [e.lo, e.mid, e.hi, e.prev]) if (t) { keys.add(t); if (t.sky) keys.add(t.sky); }
    }
    return keys;
  }
}
