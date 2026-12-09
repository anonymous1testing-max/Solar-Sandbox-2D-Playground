// Solar Sandbox: Space — seeded gradient noise.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Classic 3D gradient noise (Perlin's improved scheme, written from the
// published algorithm) with a permutation table built from a seed, plus a
// periodic 1D gradient noise used for fine surface detail along a planet's
// circumference.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash → [0, 1). */
export function hash01(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

export class Noise3 {
  constructor(seed) {
    const rnd = mulberry32(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  static grad(h, x, y, z) {
    const u = (h & 15) < 8 ? x : y;
    const v = (h & 15) < 4 ? y : (h & 15) === 12 || (h & 15) === 14 ? x : z;
    return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
  }

  /** Noise in roughly [-1, 1]. */
  noise(x, y, z) {
    const P = this.perm;
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & 255, Y = fy & 255, Z = fz & 255;
    x -= fx; y -= fy; z -= fz;
    const u = fade(x), v = fade(y), w = fade(z);
    const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z;
    const B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
    const g = Noise3.grad;
    const l1 = g(P[AA], x, y, z) + u * (g(P[BA], x - 1, y, z) - g(P[AA], x, y, z));
    const l2 = g(P[AB], x, y - 1, z) + u * (g(P[BB], x - 1, y - 1, z) - g(P[AB], x, y - 1, z));
    const l3 = g(P[AA + 1], x, y, z - 1) + u * (g(P[BA + 1], x - 1, y, z - 1) - g(P[AA + 1], x, y, z - 1));
    const l4 = g(P[AB + 1], x, y - 1, z - 1) + u * (g(P[BB + 1], x - 1, y - 1, z - 1) - g(P[AB + 1], x, y - 1, z - 1));
    const m1 = l1 + v * (l2 - l1);
    const m2 = l3 + v * (l4 - l3);
    return m1 + w * (m2 - m1);
  }

  /** Fractal sum of octaves; result roughly in [-1, 1]. */
  fbm(x, y, z, octaves, lacunarity = 2, gain = 0.5) {
    let sum = 0, amp = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.noise(x, y, z);
      norm += amp;
      amp *= gain;
      x *= lacunarity; y *= lacunarity; z *= lacunarity;
      x += 17.3; y += 9.1; z += 3.7;
    }
    return sum / norm;
  }

  /** Ridged fractal for mountain chains; roughly [0, 1]. */
  ridged(x, y, z, octaves) {
    let sum = 0, amp = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(this.noise(x, y, z));
      sum += amp * n * n;
      norm += amp;
      amp *= 0.5;
      x *= 2.03; y *= 2.03; z *= 2.03;
    }
    return sum / norm;
  }
}

/**
 * Periodic 1D gradient noise: lattice points wrap every `period` cells, so the
 * value at x and x + period match exactly. Result roughly in [-0.5, 0.5].
 */
export function periodicNoise1(x, period, seed) {
  const i = Math.floor(x);
  const f = x - i;
  const i0 = ((i % period) + period) % period;
  const i1 = (i0 + 1) % period;
  const g0 = hash01(i0, seed) * 2 - 1;
  const g1 = hash01(i1, seed) * 2 - 1;
  const u = fade(f);
  return g0 * f * (1 - u) + g1 * (f - 1) * u;
}
