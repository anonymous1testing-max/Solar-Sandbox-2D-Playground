// Solar Sandbox: Space — what lies on and under the ground.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Ground materials (soil, subsoil, bedrock and its strata) and small surface
// features (pebbles, rocks, boulders, grass, shrubs, trees), chosen by world
// and by terrain (beach, meadow, alpine, snow …). Features are placed by
// hashing fixed cells of arc length around the world, so the same rock is
// always at the same spot however you pan, zoom or warp time.

import { TAU, clamp } from '../core/units.js';
import { hash01, periodicNoise1 } from './noise.js';

const C = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const scale = (c, k) => c.map((v) => clamp(v * k, 0, 255));
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/**
 * Ground make-up for each kind of terrain. Depths in metres.
 * soil/sub: the loose top layers (they follow the surface);
 * rock: bedrock, with strata every `strata` m (flat, so hills cut through
 * them) at `contrast`; rocks: colour, abundance and shape of loose stones.
 */
const MATERIALS = {
  meadow: { soil: C('#4a3526'), soilD: 0.5, sub: C('#7a5b3c'), subD: 3, rock: C('#6f655c'), strata: 12, contrast: 0.18,
    rocks: { c: C('#8a8580'), n: 0.2, shape: 'round' }, grass: 1, trees: 1 },
  beach: { soil: C('#d9c48f'), soilD: 2, sub: C('#b39b6b'), subD: 8, rock: C('#7c6f60'), strata: 6, contrast: 0.12,
    rocks: { c: C('#a49a8c'), n: 0.06, shape: 'round' }, grass: 0, trees: 0 },
  alpine: { soil: C('#5a4a3a'), soilD: 0.25, sub: C('#7d6f62'), subD: 1.5, rock: C('#6c6660'), strata: 20, contrast: 0.22,
    rocks: { c: C('#8d8884'), n: 0.9, shape: 'angular' }, grass: 0.45, trees: 0.6, conifer: 1 },
  snow: { soil: C('#eef3f8'), soilD: 1.5, sub: C('#c9d6e2'), subD: 4, rock: C('#6c6660'), strata: 20, contrast: 0.2,
    rocks: { c: C('#77726d'), n: 0.35, shape: 'angular' }, grass: 0, trees: 0 },
  seabed: { soil: C('#5d6660'), soilD: 1.5, sub: C('#6f6a5b'), subD: 10, rock: C('#4f4a44'), strata: 10, contrast: 0.12,
    rocks: { c: C('#5f5a55'), n: 0, shape: 'round' }, grass: 0, trees: 0 },
  // Airless worlds: a few metres of impact-ground regolith over fractured
  // "megaregolith" and bedrock.
  regolith: { soilK: 0.92, soilD: 5, subK: 0.75, subD: 40, rockK: 0.6, strata: 60, contrast: 0.1,
    rocks: { k: 0.8, n: 0.8, shape: 'angular' }, grass: 0, trees: 0 },
  // Mars: a dusting of bright dust, rocky regolith, finely layered sediments.
  mars: { soilK: 1.08, soilD: 0.3, subK: 0.85, subD: 4, rockK: 0.72, strata: 4, contrast: 0.3,
    rocks: { c: C('#6d3a22'), n: 1.2, shape: 'angular' }, grass: 0, trees: 0 },
  // Venus: thin soil on stacked basalt lava flows; flat slabby rocks.
  venus: { soilK: 1, soilD: 0.2, subK: 0.75, subD: 1.5, rock: C('#4a3524'), strata: 6, contrast: 0.25,
    rocks: { c: C('#3e2c20'), n: 0.7, shape: 'slab' }, grass: 0, trees: 0 },
  // Io: sulfur frosts on silicate rock, with bright sulfur flows between.
  io: { soilK: 1.05, soilD: 0.6, subK: 0.85, subD: 5, rock: C('#5a4a2a'), strata: 8, contrast: 0.35, strataTint: C('#e8c84a'),
    rocks: { c: C('#4c3d22'), n: 0.45, shape: 'angular' }, grass: 0, trees: 0 },
  // Icy moons: frost over water-ice bedrock, cracked into blocks.
  ice: { soilK: 1.06, soilD: 0.4, subK: 0.92, subD: 6, rockK: 0.8, strata: 25, contrast: 0.12, rockTint: C('#cfe0ea'),
    rocks: { k: 1.05, n: 0.6, shape: 'angular' }, grass: 0, trees: 0 },
  // Titan: dark organic sand over water-ice bedrock; rounded ice pebbles,
  // as the Huygens probe saw.
  titan: { soil: C('#6b5532'), soilD: 2, sub: C('#5a4a33'), subD: 10, rock: C('#a7a089'), strata: 15, contrast: 0.15,
    rocks: { c: C('#d9cfb8'), n: 1, shape: 'round' }, grass: 0, trees: 0 },
};

const KIND_OF = {
  mercury: 'regolith', moon: 'regolith', ceres: 'regolith', callisto: 'regolith', ganymede: 'regolith', charon: 'regolith',
  mars: 'mars', venus: 'venus', io: 'io', europa: 'ice', triton: 'ice', pluto: 'ice', eris: 'ice', titan: 'titan',
};

const matCache = new WeakMap();

/**
 * The material under body-fixed point with ground height h (m) and surface
 * colour `surf` ([r,g,b]). Returns resolved colours plus a `key` that is the
 * same for neighbouring points made of the same stuff.
 */
export function groundMaterial(surface, h, surf) {
  const b = surface.body;
  let kind;
  if ((b.look || b.id) === 'earth' || (surface.sea && surface.style.palette === 'custom')) {
    if (h < 0) kind = 'seabed';
    else if (h < 25) kind = 'beach';
    else if (h < 1800) kind = 'meadow';
    else if (h < 3200) kind = 'alpine';
    else kind = 'snow';
  } else kind = KIND_OF[(b.look || b.id)] || (b.kind === 'icy' ? 'ice' : 'regolith');
  const m = MATERIALS[kind];
  // Worlds whose colours come from their own surface: quantise so neighbours share a key.
  let cache = matCache.get(surface);
  if (!cache) { cache = new Map(); matCache.set(surface, cache); }
  const q = m.soil ? [0, 0, 0] : surf.map((v) => Math.round(v / 12) * 12);
  const key = `${kind}:${q.join(',')}`;
  let r = cache.get(key);
  if (r) return r;
  const base = q;
  const tint = (c) => (m.rockTint ? mixc(c, m.rockTint, 0.5) : c);
  r = {
    key, kind,
    soil: m.soil || scale(base, m.soilK), soilD: m.soilD,
    sub: m.sub || scale(base, m.subK), subD: m.subD,
    rock: m.rock || tint(scale(base, m.rockK)),
    strata: m.strata, contrast: m.contrast, strataTint: m.strataTint || null,
    rockColor: m.rocks.c || scale(base, m.rocks.k), rocks: m.rocks.n, shape: m.rocks.shape,
    grass: m.grass, trees: m.trees, conifer: !!m.conifer,
  };
  if (cache.size < 400) cache.set(key, r);
  return r;
}

/**
 * Feature tiers: cell length along the ground (m), size range (m), and the
 * zoom (px per m) from which they are drawn. Sizes follow a steep power law:
 * many small stones, few big ones.
 */
export const TIERS = [
  { id: 1, kind: 'tree', cell: 9, min: 6, max: 20, from: 0.12 },
  { id: 2, kind: 'boulder', cell: 30, min: 0.8, max: 3, from: 0.35, p: 0.45 },
  { id: 3, kind: 'shrub', cell: 4, min: 0.4, max: 1.4, from: 1.5 },
  { id: 4, kind: 'rock', cell: 2, min: 0.12, max: 0.7, from: 3, p: 0.5, pow: 1.6 },
  { id: 5, kind: 'grass', cell: 0.3, min: 0.08, max: 0.3, from: 10 },
  { id: 6, kind: 'pebble', cell: 0.3, min: 0.025, max: 0.09, from: 25, p: 0.55 },
];

/** Forest cover (0…1) at arc length u (m): woods and clearings a few km across. */
export function forestAt(surface, u) {
  const period = Math.max(1, Math.round(surface.circ / 2500));
  const x = ((u / surface.circ) % 1 + 1) % 1;
  return clamp(0.45 + 2.2 * periodicNoise1(x * period, period, surface.seed + 101), 0, 1);
}

/**
 * Features on the ground between body-fixed angles phi0 < phi1, for a view
 * at `pxPerM`. heightAt(phi) and colorAt(h) give the terrain. Each feature:
 * { phi, kind, size, r1, r2, fade, mat }. r1, r2 are per-feature random
 * numbers for shape and colour.
 */
export function featuresIn(surface, phi0, phi1, pxPerM, heightAt, colorAt, limit = 900) {
  const out = [];
  const R = surface.R;
  const u0 = phi0 * R, u1 = phi1 * R;
  const span = u1 - u0;
  for (const t of TIERS) {
    if (pxPerM < t.from) continue;
    if (t.max * pxPerM < 0.8) continue;
    const N = Math.max(1, Math.round(surface.circ / t.cell));
    const cell = surface.circ / N; // whole number of cells around the world
    if (span / cell > limit) continue;
    const fade = clamp(pxPerM / t.from - 1, 0, 1);
    const k0 = Math.floor(u0 / cell), k1 = Math.floor(u1 / cell);
    for (let k = k0; k <= k1; k++) {
      const kk = ((k % N) + N) % N;
      const r0 = hash01(kk, t.id, surface.seed);
      const u = (k + 0.1 + 0.8 * hash01(kk, t.id + 50, surface.seed)) * cell;
      if (u < u0 || u > u1) continue;
      const phi = u / R;
      const h = heightAt(phi);
      const mat = groundMaterial(surface, h, colorAt(h));
      let p;
      if (t.kind === 'tree') p = mat.trees ? mat.trees * forestAt(surface, u) * 0.9 : 0;
      else if (t.kind === 'shrub') p = mat.trees ? 0.12 + 0.3 * forestAt(surface, u) : 0;
      else if (t.kind === 'grass') p = mat.grass * 0.9;
      else p = t.p * mat.rocks;
      if (r0 >= p) continue;
      const r1 = hash01(kk, t.id + 100, surface.seed), r2 = hash01(kk, t.id + 200, surface.seed);
      const size = t.min + (t.max - t.min) * r1 ** (t.pow || 2.5);
      out.push({ phi, u, kind: t.kind, size, r1, r2, fade, mat, h });
    }
  }
  return out;
}

export { TAU };
