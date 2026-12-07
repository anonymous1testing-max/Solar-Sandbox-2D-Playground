// Solar Sandbox 2D — lightweight particle effects (flames, dust, sparks, shards).
// Copyright (c) 2026 WPCons-fan. All rights reserved.

const MAX = 600;

export class Particles {
  constructor() {
    this.list = [];
    this.seed = 1;
  }

  rand() {
    // fast LCG; visual randomness only
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  emit(p) {
    if (this.list.length >= MAX) this.list.shift();
    this.list.push({ gravity: 0, drag: 0.5, grow: 0, ...p, age: 0 });
  }

  /** Flame puff from a thruster nozzle. dir = unit vector of exhaust. */
  flame(x, y, dirX, dirY, power = 1) {
    const r = this.rand.bind(this);
    for (let i = 0; i < 2; i++) {
      const spread = (r() - 0.5) * 0.6;
      const speed = 3 + r() * 3 * power;
      const c = Math.cos(spread), s = Math.sin(spread);
      const vx = (dirX * c - dirY * s) * speed, vy = (dirX * s + dirY * c) * speed;
      this.emit({ x, y, vx, vy, life: 0.25 + r() * 0.2, size: 0.12 + r() * 0.1, grow: 0.6, color: r() > 0.5 ? '#ffb347' : '#ffe08a', fade: true, glow: true });
    }
    if (r() < 0.3) this.emit({ x, y, vx: dirX * 2, vy: dirY * 2 + 0.5, life: 0.8, size: 0.15, grow: 0.8, color: 'rgba(120,120,130,0.35)', fade: true });
  }

  dust(x, y, amount = 6, color = 'rgba(160,140,110,0.6)') {
    for (let i = 0; i < amount; i++) {
      const a = this.rand() * Math.PI;
      const s = 0.5 + this.rand() * 2;
      this.emit({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.6, life: 0.6 + this.rand() * 0.5, size: 0.08 + this.rand() * 0.1, grow: 0.3, color, fade: true, gravity: -1 });
    }
  }

  sparks(x, y, amount = 10) {
    for (let i = 0; i < amount; i++) {
      const a = this.rand() * Math.PI * 2;
      const s = 2 + this.rand() * 5;
      this.emit({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s + 2, life: 0.3 + this.rand() * 0.4, size: 0.05, color: this.rand() > 0.5 ? '#fff6b0' : '#ffb020', fade: true, gravity: -9.8, glow: true, streak: true });
    }
  }

  shards(x, y, color, amount = 10) {
    for (let i = 0; i < amount; i++) {
      const a = this.rand() * Math.PI * 2;
      const s = 1 + this.rand() * 4;
      this.emit({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s + 2, life: 0.5 + this.rand() * 0.5, size: 0.04 + this.rand() * 0.05, color, fade: true, gravity: -9.8 });
    }
  }

  update(dt) {
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.age += dt;
      if (p.age >= p.life) {
        list.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vy *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size += p.grow * p.size * dt;
    }
  }

  clear() {
    this.list.length = 0;
  }

  /** Draw in world space (context already transformed). */
  draw(ctx) {
    for (const p of this.list) {
      const t = p.age / p.life;
      ctx.globalAlpha = p.fade ? 1 - t : 1;
      ctx.fillStyle = p.color;
      if (p.glow) ctx.globalCompositeOperation = 'lighter';
      if (p.streak) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;
  }
}
