// Solar Sandbox: Space — reading an uploaded world map.
//
// A picture is read the way Globe Playground reads a map: a pixel is ice if it
// is bright and grey (min(r,g,b) ≥ 200, spread < 25), water if blue beats red
// and green by 5 % (and is not ice), and land otherwise. Land height follows
// brightness (.3r + .6g + .1b, stretched to the picture's own range); sea depth
// follows how dark the blue is. From that come:
//  - the world's conditions (seas, air, clouds, mountains, craters) that fit
//    the picture ("perfect conditions" for what it shows), and
//  - a small height + colour reference ("landRef") that the procedural surface
//    follows, so "Generate from picture" makes the same continents with
//    generated detail, mountains and shading on top.
// Pure functions on RGBA arrays, so they run in tests without a browser.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const TAU = Math.PI * 2;

/** 'ice' | 'water' | 'land' for one pixel (Globe Playground's rule). */
export function classify(r, g, b) {
  const lo = Math.min(r, g, b), hi = Math.max(r, g, b);
  if (lo >= 200 && hi - lo < 25) return 'ice';
  if (b > Math.max(r, g) * 1.05) return 'water';
  return 'land';
}

const lum = (r, g, b) => 0.3 * r + 0.6 * g + 0.1 * b;

/**
 * What a map shows, as fractions of the globe's area (rows are weighted by
 * cos(latitude), so polar stretching does not count extra).
 */
export function analysePicture(px, w, h) {
  let tot = 0, water = 0, ice = 0, green = 0, desert = 0, lava = 0, grey = 0, dark = 0;
  const mean = [0, 0, 0], land = [0, 0, 0];
  let landW = 0;
  let rowVar = 0, colVar = 0;
  const rowMean = new Float64Array(h);
  for (let j = 0; j < h; j++) {
    const wt = Math.cos(Math.PI / 2 - ((j + 0.5) / h) * Math.PI);
    let rs = 0;
    for (let i = 0; i < w; i++) {
      const k = (j * w + i) * 4;
      const r = px[k], g = px[k + 1], b = px[k + 2];
      const L = lum(r, g, b);
      rs += L;
      tot += wt;
      mean[0] += r * wt; mean[1] += g * wt; mean[2] += b * wt;
      const c = classify(r, g, b);
      if (c === 'water') { water += wt; continue; }
      if (c === 'ice') { ice += wt; continue; }
      land[0] += r * wt; land[1] += g * wt; land[2] += b * wt; landW += wt;
      const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
      const sat = hi > 0 ? (hi - lo) / hi : 0;
      if (hi < 40) dark += wt;
      if (r > 200 && b < 60 && (r - b) / r > 0.75 && g > 30) lava += wt;
      else if (g >= r * 0.95 && g > b * 1.08 && sat > 0.15) green += wt;
      else if (r >= g && g >= b * 1.05 && sat > 0.18) desert += wt;
      else if (sat < 0.14) grey += wt;
    }
    rowMean[j] = rs / w;
  }
  // Banding (a gas giant's stripes): brightness changes much more down the
  // picture than along a row.
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i += 4) {
      const k = (j * w + i) * 4;
      const d = lum(px[k], px[k + 1], px[k + 2]) - rowMean[j];
      colVar += d * d;
    }
    if (j) rowVar += (rowMean[j] - rowMean[j - 1]) ** 2 * (w / 4);
  }
  const f = (v) => (tot > 0 ? v / tot : 0);
  return {
    water: f(water), ice: f(ice), green: f(green), desert: f(desert), lava: f(lava), grey: f(grey), dark: f(dark),
    mean: mean.map((v) => Math.round(f(v))),
    land: landW > 0 ? land.map((v) => Math.round(v / landW)) : mean.map((v) => Math.round(f(v))),
    banded: colVar < rowVar * 8 && rowVar > 0,
  };
}

/**
 * Conditions that suit what a map shows, for a world with a solid surface.
 * Returns { kind, ocean, bar, cloudCover, relief, craters, seaState, color, target, say }.
 * `target` is the mean temperature (K) the look wants (null: any).
 */
export function conditionsFor(st) {
  const toHex = (c) => `#${c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;
  const color = toHex(st.land);
  const landF = 1 - st.water - st.ice;
  const of = (v) => v / Math.max(0.01, landF);
  if (st.water > 0.03 && (st.green > 0.02 || st.water > 0.4)) {
    // Seas and plants (or a water world): Earth-like air, weather, worn-down craters.
    return {
      kind: 'earth', ocean: true, bar: 1, cloudCover: clamp(0.25 + st.water * 0.3, 0.25, 0.55), relief: 1, craters: 0.15, seaState: 1,
      color, target: 288, say: 'seas and land like Earth: liquid oceans, clouds and weather',
    };
  }
  if (st.ice > 0.45 || (st.ice > 0.2 && st.water < 0.05 && of(st.grey) > 0.3)) {
    return {
      kind: 'ice', ocean: st.water > 0.03, bar: st.water > 0.03 ? 0.6 : 0.05, cloudCover: st.water > 0.03 ? 0.3 : 0.05, relief: 0.6, craters: 0.4, seaState: 0.6,
      color, target: 235, say: 'a frozen world: ice sheets under thin, cold air',
    };
  }
  if (st.water > 0.03) {
    return {
      kind: 'wet', ocean: true, bar: 1, cloudCover: 0.3, relief: 1, craters: 0.3, seaState: 1,
      color, target: 285, say: 'seas and bare land: liquid oceans',
    };
  }
  if (of(st.lava) > 0.04 && of(st.dark + st.lava) > 0.3) {
    return {
      kind: 'lava', ocean: false, bar: 0.02, cloudCover: 0, relief: 1.3, craters: 0.1, seaState: 1,
      color, target: null, say: 'a volcanic world: glowing lava, fresh ground with few craters',
    };
  }
  if (of(st.desert) > 0.35) {
    return {
      kind: 'desert', ocean: false, bar: 0.02, cloudCover: 0.05, relief: 1.2, craters: 0.8, seaState: 1,
      color, target: 215, say: 'a dry, dusty desert like Mars: a few clouds, old craters',
    };
  }
  return {
    kind: 'barren', ocean: false, bar: 0, cloudCover: 0, relief: 0.9, craters: 1.5, seaState: 1,
    color, target: null, say: 'a bare rock like the Moon: lots of craters',
  };
}

// ---------------------------------------------------------------------------
// The land reference: heights (1 byte each, 128 = sea level) and a coarser
// colour map, stored base64 so they save with the world.

export const REF_W = 256, REF_H = 128, COL_W = 128, COL_H = 64;

const toB64 = (u8) => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64');
};
const fromB64 = (b64) => {
  const s = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
};

/** Area-average a w×h RGBA picture down to W×H. */
function shrink(px, w, h, W, H) {
  const out = new Float32Array(W * H * 4);
  for (let J = 0; J < H; J++) {
    const j0 = Math.floor((J * h) / H), j1 = Math.max(j0 + 1, Math.floor(((J + 1) * h) / H));
    for (let I = 0; I < W; I++) {
      const i0 = Math.floor((I * w) / W), i1 = Math.max(i0 + 1, Math.floor(((I + 1) * w) / W));
      let r = 0, g = 0, b = 0, n = 0, wet = 0;
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const k = (j * w + i) * 4;
        r += px[k]; g += px[k + 1]; b += px[k + 2]; n++;
        if (classify(px[k], px[k + 1], px[k + 2]) === 'water') wet++;
      }
      const o = (J * W + I) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = wet / n;
    }
  }
  return out;
}

/** Build a world's land reference from its map picture (RGBA, any size). */
export function landRefFrom(px, w, h) {
  const big = shrink(px, w, h, REF_W, REF_H);
  // The picture's own land brightness range, for contrast.
  let lo = 255, hi = 0, dlo = 255, dhi = 0;
  for (let k = 0; k < REF_W * REF_H; k++) {
    const o = k * 4, L = lum(big[o], big[o + 1], big[o + 2]);
    if (big[o + 3] < 0.5) { lo = Math.min(lo, L); hi = Math.max(hi, L); } else { dlo = Math.min(dlo, L); dhi = Math.max(dhi, L); }
  }
  const span = Math.max(20, hi - lo), dspan = Math.max(15, dhi - dlo);
  const hgt = new Uint8Array(REF_W * REF_H);
  for (let k = 0; k < REF_W * REF_H; k++) {
    const o = k * 4, r = big[o], g = big[o + 1], b = big[o + 2], wet = big[o + 3];
    const L = lum(r, g, b);
    let v;
    if (wet >= 0.5) {
      // Water: lighter blue is shallower; the coast is just under sea level.
      const depth = clamp(1 - (L - dlo) / dspan, 0, 1);
      v = 127 - Math.round((0.08 + 0.92 * depth ** 1.2) * 120 * Math.min(1, (wet - 0.5) * 4 + 0.25));
    } else {
      const ice = classify(r, g, b) === 'ice';
      const t = ice ? 0.35 : clamp((L - lo) / span, 0, 1);
      v = 129 + Math.round((0.1 + 0.9 * t ** 1.4) * 125 * Math.min(1, (0.5 - wet) * 4 + 0.25));
    }
    hgt[k] = clamp(v, 0, 255);
  }
  const small = shrink(px, w, h, COL_W, COL_H);
  const col = new Uint8Array(COL_W * COL_H * 3);
  for (let k = 0; k < COL_W * COL_H; k++) {
    col[k * 3] = small[k * 4]; col[k * 3 + 1] = small[k * 4 + 1]; col[k * 3 + 2] = small[k * 4 + 2];
  }
  return { w: REF_W, h: REF_H, cw: COL_W, ch: COL_H, hgt: toB64(hgt), col: toB64(col) };
}

const decoded = new Map(); // base64 height string -> decoded reference

/** The decoded arrays of a land reference (cached). */
export function refArrays(ref) {
  if (!ref || !ref.hgt) return null;
  let d = decoded.get(ref.hgt);
  if (!d) {
    d = { w: ref.w, h: ref.h, cw: ref.cw, ch: ref.ch, hgt: fromB64(ref.hgt), col: ref.col ? fromB64(ref.col) : null };
    if (decoded.size > 16) decoded.clear();
    decoded.set(ref.hgt, d);
  }
  return d;
}

// Bilinear sample of a W×H equirectangular grid at (u, v) in pixels; u wraps.
function bilinear(arr, W, H, u, v, stride, ch) {
  const i0 = Math.floor(u), j0 = clamp(Math.floor(v), 0, H - 1);
  const fu = u - i0, fv = clamp(v - j0, 0, 1);
  const j1 = Math.min(H - 1, j0 + 1);
  const a = ((i0 % W) + W) % W, b = (a + 1) % W;
  const p = (i, j) => arr[(j * W + i) * stride + ch];
  return (p(a, j0) * (1 - fu) + p(b, j0) * fu) * (1 - fv) + (p(a, j1) * (1 - fu) + p(b, j1) * fu) * fv;
}

const uv = (x, y, z, W, H) => {
  const lon = Math.atan2(y, x), lat = Math.asin(clamp(z, -1, 1));
  return [((lon + Math.PI) / TAU) * W - 0.5, ((Math.PI / 2 - lat) / Math.PI) * H - 0.5];
};

/** Reference height at a point on the unit sphere: −1 (deepest) … 0 (coast) … +1 (highest). */
export function refHeight(d, x, y, z) {
  const [u, v] = uv(x, y, z, d.w, d.h);
  return (bilinear(d.hgt, d.w, d.h, u, v, 1, 0) - 128) / 127;
}

/** Reference colour [r, g, b] at a point on the unit sphere (null without one). */
export function refColor(d, x, y, z) {
  if (!d.col) return null;
  const [u, v] = uv(x, y, z, d.cw, d.ch);
  return [0, 1, 2].map((c) => bilinear(d.col, d.cw, d.ch, u, v, 3, c));
}
