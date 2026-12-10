// Solar Sandbox: Space — WebGL2 globe renderer.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Each world is drawn as one screen-facing square. The fragment shader treats
// it as a perfect sphere seen from far away: it works out the surface normal
// at every pixel, turns it into the body's own frame (axial tilt and the
// current spin) to look up latitude and longitude in the world's map, then
// lights it from the real direction of the Sun. So the sphere stays perfectly
// round and correctly lit wherever it is on its orbit, its day and night side
// sweep round as it spins, and the rings, ring shadows and air glow follow.

const VS = `#version 300 es
in vec2 aCorner;
uniform vec2 uCenter;   // CSS px
uniform float uExtent;  // CSS px, half size of the square
uniform float uRadius;  // CSS px
uniform vec2 uViewport; // CSS px
out vec2 vP;
void main() {
  vec2 px = uCenter + aCorner * uExtent;
  vec2 clip = px / uViewport * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vP = vec2(aCorner.x, -aCorner.y) * uExtent / uRadius;
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vP;
uniform mat3 uView;    // world -> view
uniform mat3 uBody;    // body  -> world
uniform vec3 uLight;   // world, unit vector toward the star
uniform float uLit;    // 0 for stars (they shine by themselves)
uniform sampler2D uTex;
uniform sampler2D uSky;
uniform float uHasTex;
uniform float uHasSky;
uniform float uNear;   // 0 = seen from afar, 1 = zoomed in to the ground (side-on view takes over)
uniform vec3 uColor;
uniform float uKind;   // 0 solid, 1 gas, 2 star
uniform vec4 uAtmo;    // rgb, strength
uniform float uAtmoH;  // halo thickness in radii
uniform vec4 uRing;    // inner, outer (radii), has, 0
uniform vec3 uRingColor;
uniform float uOcean;
uniform float uTexel;
uniform float uBump;
uniform float uTime;
uniform float uFlat;   // oblateness: polar radius = 1 - uFlat
uniform float uScorch; // 0 = cool; 1 = red-hot crust; 1.6 = boiling, white-hot (a star swallowing it)
uniform float uClock;  // seconds, for boiling
out vec4 outColor;

const float PI = 3.14159265;

float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm3(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = p * 2.07 + 1.7; a *= 0.5; } return s; }
// Glowing rock and magma by temperature (0 dull red … 1 orange … 2 yellow-white).
vec3 heatColor(float t) {
  vec3 c = mix(vec3(0.0), vec3(0.55, 0.03, 0.0), smoothstep(0.0, 0.35, t));
  c = mix(c, vec3(1.0, 0.22, 0.02), smoothstep(0.3, 0.8, t));
  c = mix(c, vec3(1.0, 0.58, 0.12), smoothstep(0.75, 1.3, t));
  return mix(c, vec3(1.0, 0.93, 0.72), smoothstep(1.25, 2.0, t));
}
// A world heated by a star from outside: first its crust cracks along glowing
// seams, then it melts into a sea of boiling magma (convection cells that
// churn, bright where hot rock wells up, dark crust skins drifting between).
vec3 scorch(vec3 nb, vec3 lit) {
  float T = uScorch;
  float t = uClock;
  vec3 q = nb * 5.0;
  vec3 w = vec3(fbm3(q + vec3(0.0, t * 0.05, 0.0)), fbm3(q + vec3(5.2, 1.3, t * 0.04)), fbm3(q + vec3(2.1, t * 0.06, 7.7)));
  float plates = fbm3(q * 1.6 + w * 2.0);
  float seam = 1.0 - smoothstep(0.0, 0.045 + 0.05 * T, abs(plates - 0.5));
  float cells = fbm3(nb * 22.0 + w * 3.0 + vec3(t * 0.35, -t * 0.27, t * 0.21));
  float boil = smoothstep(0.5, 0.82, fbm3(nb * 48.0 + vec3(-t * 0.9, t * 0.7, t * 0.8)));
  float melt = smoothstep(0.45, 1.15, T);
  float temp = seam * smoothstep(0.03, 0.4, T) * (0.55 + 0.6 * T);
  temp = max(temp, melt * (0.45 + 0.9 * cells + 0.5 * boil * smoothstep(1.0, 1.5, T)) * (0.6 + 0.55 * T));
  // The rock blackens and chars as it heats, before it glows.
  vec3 crust = mix(lit, lit * vec3(0.22, 0.17, 0.15), smoothstep(0.0, 0.45, T));
  vec3 glow = heatColor(temp) * (0.8 + 1.4 * temp);
  return crust * (1.0 - melt * 0.85) + glow;
}

// Height from the map's alpha; on a world with seas, water is flat at sea level.
float seaLevel(float a) { return uOcean > 0.5 ? max(a, 0.5) : a; }

vec2 uvOf(vec3 nb) {
  float lat = asin(clamp(nb.z, -1.0, 1.0));
  float lon = atan(nb.y, nb.x);
  return vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI);
}

float ringDensity(float r) {
  float t = (r - uRing.x) / (uRing.y - uRing.x);
  float d = 0.6 + 0.22 * sin(t * 37.0) + 0.12 * sin(t * 83.0 + 1.3) + 0.06 * sin(t * 151.0);
  if (t > 0.62 && t < 0.66) d *= 0.08; // a dark gap
  d *= smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.92, t);
  return clamp(d, 0.0, 1.0);
}

void main() {
  vec2 p = vP;
  vec4 col = vec4(0.0);
  float zs = -1e9;
  mat3 viewInv = transpose(uView);
  mat3 bodyInv = transpose(uBody);
  vec3 ringN = uBody * vec3(0.0, 0.0, 1.0);
  // A flattened (spinning) world: squash the disc along its projected axis.
  vec2 ps = p;
  if (uFlat > 0.0) {
    vec2 ax = (uView * ringN).xy;
    float L = length(ax);
    if (L > 1e-4) {
      ax /= L;
      float k = 1.0 / (1.0 - uFlat * L) - 1.0;
      ps += ax * dot(p, ax) * k;
    }
  }
  float r2 = dot(ps, ps);

  if (r2 < 1.0) {
    vec3 nv = vec3(ps, sqrt(1.0 - r2));
    zs = nv.z;
    vec3 nw = viewInv * nv;
    vec3 nb = bodyInv * nw;
    vec2 uv = uvOf(nb);
    vec4 t = uHasTex > 0.5 ? texture(uTex, uv) : vec4(uColor, 0.5);
    vec3 base = t.rgb;
    if (uKind > 1.5) {
      float mu = nv.z;
      vec3 c = base * (0.45 + 0.55 * pow(mu, 0.45)) * 1.15;
      col = vec4(c, 1.0);
    } else {
      vec3 n = nw;
      if (uKind < 0.5 && uHasTex > 0.5) {
        float lat = asin(clamp(nb.z, -1.0, 1.0));
        float lon = atan(nb.y, nb.x);
        float cl = max(cos(lat), 0.05);
        // Sea is stored as alpha 0; for relief it is flat water at sea level
        // (0.5), so coasts do not shade as cliffs.
        float hE = seaLevel(texture(uTex, uv + vec2(uTexel / cl, 0.0)).a);
        float hW = seaLevel(texture(uTex, uv - vec2(uTexel / cl, 0.0)).a);
        float hN = seaLevel(texture(uTex, uv - vec2(0.0, uTexel)).a);
        float hS = seaLevel(texture(uTex, uv + vec2(0.0, uTexel)).a);
        vec3 east = vec3(-sin(lon), cos(lon), 0.0);
        vec3 north = vec3(-sin(lat) * cos(lon), -sin(lat) * sin(lon), cos(lat));
        // (No relief right at the poles, where the map's columns crowd together.)
        float bump = uBump * smoothstep(0.985, 0.9, abs(nb.z));
        vec3 nbp = normalize(nb - bump * ((hE - hW) * east + (hN - hS) * north));
        n = uBody * nbp;
      }
      float ndl = dot(n, uLight);
      float diff = max(ndl, 0.0);
      vec3 lit = base * (diff * 1.08 + 0.015);
      vec3 viewW = viewInv * vec3(0.0, 0.0, 1.0);
      float cloud = 0.0;
      if (uHasSky > 0.5) {
        vec4 s = texture(uSky, uv + vec2(uTime, 0.0));
        cloud = s.r * (1.0 - uNear);
        float night = smoothstep(0.08, -0.12, dot(nw, uLight));
        lit += vec3(1.0, 0.78, 0.42) * texture(uSky, uv).g * night * 0.8 * (1.0 - cloud);
      }
      if (uOcean > 0.5 && t.a < 0.02) {
        vec3 h = normalize(uLight + viewW);
        lit += vec3(1.0, 0.95, 0.85) * pow(max(dot(nw, h), 0.0), 70.0) * 0.7 * step(0.0, ndl) * (1.0 - cloud);
      }
      float cdiff = max(dot(nw, uLight), 0.0);
      lit = mix(lit, vec3(0.97) * (cdiff * 1.05 + 0.012), cloud * 0.92);
      if (uAtmo.w > 0.0) {
        float rim = pow(1.0 - nv.z, 2.5) * uAtmo.w * (1.0 - uNear);
        lit += uAtmo.rgb * rim * smoothstep(-0.25, 0.35, dot(nw, uLight));
      }
      if (uRing.z > 0.5) {
        float d = dot(ringN, uLight);
        if (abs(d) > 1e-4) {
          float tt = -dot(ringN, nw) / d;
          if (tt > 0.0) {
            float rr = length(nw + tt * uLight);
            if (rr > uRing.x && rr < uRing.y) lit *= 1.0 - 0.65 * ringDensity(rr);
          }
        }
      }
      if (uLit < 0.5) lit = base;
      if (uScorch > 0.003 && uKind < 1.5) lit = scorch(nb, lit);
      col = vec4(lit, 1.0);
    }
  }

  // Air glow just outside the edge, on the sunlit side.
  if (r2 >= 1.0 && uAtmo.w > 0.0) {
    float r = sqrt(r2);
    float d = (r - 1.0) / uAtmoH;
    if (d < 1.0) {
      vec3 nw = viewInv * vec3(ps / r, 0.0);
      float l = smoothstep(-0.35, 0.4, dot(nw, uLight));
      float a = (1.0 - d) * (1.0 - d) * uAtmo.w * l * (1.0 - uNear);
      col = vec4(uAtmo.rgb * a, a);
    }
  }
  // A world glowing red-hot: a haze of hot gas and rock vapour round it.
  if (r2 >= 1.0 && uScorch > 0.003 && uKind < 1.5) {
    float r = sqrt(r2);
    float a = (exp(-(r - 1.0) * 9.0) * 0.8 + exp(-(r - 1.0) * 2.5) * 0.25) * smoothstep(0.1, 1.2, uScorch);
    vec3 hc = heatColor(0.5 + uScorch * 0.6);
    col = vec4(hc * a + col.rgb * (1.0 - a), max(a, col.a));
  }
  // Glow around stars.
  if (r2 >= 1.0 && uKind > 1.5) {
    float r = sqrt(r2);
    float a = exp(-(r - 1.0) * 5.0) * 0.75 + exp(-(r - 1.0) * 1.2) * 0.12;
    col = vec4(uColor * a, a);
  }

  if (uRing.z > 0.5) {
    vec3 nv = uView * ringN;
    if (abs(nv.z) > 1e-4) {
      float z = -(nv.x * p.x + nv.y * p.y) / nv.z;
      vec3 q = vec3(p, z);
      float rr = length(q);
      if (rr > uRing.x && rr < uRing.y && (r2 >= 1.0 || z > zs)) {
        float dens = ringDensity(rr);
        vec3 qw = viewInv * q;
        float s = dot(qw, uLight);
        vec3 perp = qw - s * uLight;
        float shadow = (s < 0.0 && dot(perp, perp) < 1.0) ? 0.12 : 1.0;
        float lightF = 0.35 + 0.65 * abs(dot(ringN, uLight));
        float a = dens * 0.85;
        vec4 rc = vec4(uRingColor * (0.6 + 0.4 * dens) * shadow * lightF * a, a);
        if (r2 >= 1.0 || z > zs) col = rc + col * (1.0 - rc.a);
      }
    }
  }
  outColor = col;
}`;

const SKY_VS = `#version 300 es
in vec2 aCorner;
out vec2 vUv;
void main() { vUv = aCorner; gl_Position = vec4(aCorner, 0.0, 1.0); }`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec2 uDown;     // screen direction toward the ground (y up)
uniform float uStars;   // star visibility 0..1
uniform float uRot;
uniform vec2 uSize;     // device px
uniform vec2 uShift;    // slow parallax in px
out vec4 outColor;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  float g = clamp(0.5 + 0.5 * dot(vUv, uDown), 0.0, 1.0);
  vec3 c = mix(uTop, uHorizon, g * g);
  if (uStars > 0.0) {
    vec2 px = (vUv * 0.5 + 0.5) * uSize - uSize * 0.5;
    float cs = cos(uRot), sn = sin(uRot);
    px = vec2(cs * px.x - sn * px.y, sn * px.x + cs * px.y) + uShift;
    vec2 cell = floor(px / 3.0);
    float h = hash(cell);
    if (h > 0.9965) {
      float b = (h - 0.9965) / 0.0035;
      vec2 f = fract(px / 3.0) - 0.5;
      float d = 1.0 - smoothstep(0.0, 0.5, length(f));
      vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), hash(cell + 7.0));
      c += tint * b * d * uStars;
    }
  }
  outColor = vec4(c, 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'aCorner');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

function hexRgb(c) {
  const n = parseInt((c || '#888888').replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// 3×3 matrices, column-major as WebGL expects.
function matMul(a, b) {
  const o = new Float32Array(9);
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
    }
  }
  return o;
}
const rotX = (t) => { const c = Math.cos(t), s = Math.sin(t); return new Float32Array([1, 0, 0, 0, c, s, 0, -s, c]); };
const rotZ = (t) => { const c = Math.cos(t), s = Math.sin(t); return new Float32Array([c, s, 0, -s, c, 0, 0, 0, 1]); };

/** World → view rotation for the camera (rot about z, then lean by tilt). */
export function viewMatrix(rot, tilt) {
  return matMul(rotX(-tilt), rotZ(-rot));
}

/** Body → world: axial tilt, then spin about the body's own axis. */
export function bodyMatrix(tilt, spin) {
  return matMul(rotX(tilt), rotZ(spin));
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

const ATMO_TINT = {
  earth: [0.35, 0.6, 1.0], venus: [1.0, 0.85, 0.55], mars: [0.95, 0.6, 0.45], titan: [1.0, 0.7, 0.3],
  jupiter: [0.9, 0.8, 0.65], saturn: [0.95, 0.88, 0.65], uranus: [0.6, 0.9, 0.95], neptune: [0.4, 0.55, 1.0],
};

export class GlobeRenderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;
    this.canvas = canvas;
    this.globe = program(gl, VS, FS);
    this.sky = program(gl, SKY_VS, SKY_FS);
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.textures = new Map(); // GlobeTexture → { tex, version }
    this.blank = this.makeTex(1, 1, new Uint8Array([128, 128, 128, 128]));
  }

  makeTex(w, h, data) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** GPU copy of a finished GlobeTexture (uploaded once). */
  upload(gt, which = 'data') {
    const key = which === 'data' ? gt : gt.sky;
    let e = this.textures.get(key);
    if (!e) {
      e = { tex: this.makeTex(gt.w, gt.h, which === 'data' ? gt.data : gt.sky) };
      this.textures.set(key, e);
    }
    return e.tex;
  }

  resize(w, h, dpr) {
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W; this.canvas.height = H;
    }
    this.cssW = w; this.cssH = h;
  }

  /**
   * sky: { top, horizon, down: [x, y] (y up), stars } colours 0..1
   */
  begin(sky, rot) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);
    gl.useProgram(this.sky.p);
    const u = this.sky.u;
    gl.uniform3fv(u.uTop, sky.top);
    gl.uniform3fv(u.uHorizon, sky.horizon);
    gl.uniform2fv(u.uDown, sky.down);
    gl.uniform1f(u.uStars, sky.stars);
    gl.uniform1f(u.uRot, rot);
    gl.uniform2f(u.uSize, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uShift, sky.shift ? sky.shift[0] : 0, sky.shift ? sky.shift[1] : 0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.globe.p);
    gl.uniform2f(this.globe.u.uViewport, this.cssW, this.cssH);
  }

  /**
   * Draw one world.
   * o: { body, sx, sy, rpx, view (mat3), spin, light [x,y,z], tex (GlobeTexture|null), time }
   */
  drawBody(o) {
    const gl = this.gl;
    const u = this.globe.u;
    const b = o.body;
    const star = b.kind === 'star';
    const atmoStrength = star ? 0 : b.atmo ? Math.min(1, 0.25 + Math.log10(1 + b.atmo.rho0 * 50) * 0.3) : 0;
    const atmoH = b.kind === 'gas' || b.kind === 'iceGiant' ? 0.035 : 0.025 + Math.min(0.05, (b.atmo ? b.atmo.H : 0) / b.radius * 3);
    const ring = b.rings;
    let ext = 1 + (atmoStrength ? atmoH : 0);
    if (ring) ext = Math.max(ext, ring.outer * 1.02);
    if (star) ext = 4;
    else if (b.scorch > 0.003) ext = Math.max(ext, 2.2);
    gl.uniform2f(u.uCenter, o.sx, o.sy);
    gl.uniform1f(u.uRadius, o.rpx);
    gl.uniform1f(u.uExtent, o.rpx * ext + 1.5);
    gl.uniformMatrix3fv(u.uView, false, o.view);
    gl.uniformMatrix3fv(u.uBody, false, bodyMatrix(b.tilt, o.spin));
    gl.uniform3fv(u.uLight, o.light);
    gl.uniform1f(u.uLit, star ? 0 : 1);
    gl.uniform3fv(u.uColor, hexRgb(b.color));
    gl.uniform1f(u.uKind, star ? 2 : b.kind === 'gas' || b.kind === 'iceGiant' ? 1 : 0);
    const tint = b.atmoColor ? hexRgb(b.atmoColor) : ATMO_TINT[(b.look || b.id)] || hexRgb(b.color).map((c) => 0.5 + c * 0.5);
    gl.uniform4f(u.uAtmo, tint[0], tint[1], tint[2], atmoStrength);
    gl.uniform1f(u.uAtmoH, atmoH);
    gl.uniform4f(u.uRing, ring ? ring.inner : 0, ring ? ring.outer : 0, ring ? 1 : 0, 0);
    gl.uniform3fv(u.uRingColor, hexRgb(ring ? ring.color : '#ffffff'));
    gl.uniform1f(u.uOcean, b.ocean ? 1 : 0);
    gl.uniform1f(u.uNear, o.near || 0);
    gl.uniform1f(u.uTime, o.time || 0);
    gl.uniform1f(u.uFlat, Math.min(0.5, clamp01(b.flatten || 0)));
    gl.uniform1f(u.uScorch, star ? 0 : Math.min(2, b.scorch || 0));
    gl.uniform1f(u.uClock, (performance.now() / 1000) % 600);
    const gt = o.tex;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gt ? this.upload(gt) : this.blank);
    gl.uniform1i(u.uTex, 0);
    gl.uniform1f(u.uHasTex, gt ? 1 : 0);
    gl.uniform1f(u.uTexel, gt ? 1 / gt.h : 0.01);
    // Relief strength: stronger on small rugged worlds.
    gl.uniform1f(u.uBump, gt && gt.surface ? Math.min(6, 2 + (gt.surface.relief / b.radius) * 900) : 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gt && gt.sky ? this.upload(gt, 'sky') : this.blank);
    gl.uniform1i(u.uSky, 1);
    gl.uniform1f(u.uHasSky, gt && gt.sky && ((b.look || b.id) === 'earth' || b.cloudCover > 0) ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Free GPU copies of textures that are no longer in use. */
  prune(alive) {
    for (const [k, e] of this.textures) {
      if (!alive.has(k)) { this.gl.deleteTexture(e.tex); this.textures.delete(k); }
    }
  }
}
