// particles.js — fireflies, leaf motes, sparkle trails, gate embers and
// burst effects. One pooled system; ambient motes drift in world space so
// the camera reveals them naturally, bursts are one-shot celebrations.

import { SeededRandom, clamp } from './rng.js';

const MAX_PARTICLES = 900;

export class ParticleField {
  constructor(seedLabel = 'motes') {
    this.particles = [];
    this.rng = new SeededRandom(`${seedLabel}:particles`);
    this.time = 0;
  }

  spawn(particle) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({
      x: 0, y: 0, vx: 0, vy: 0, life: 1, maxLife: 1, size: 0.05,
      color: '#ffd76a', kind: 'spark', gravity: 0, drag: 0.92,
      wobble: this.rng.range(0, Math.PI * 2), ...particle,
    });
  }

  /** Ambient fireflies scattered over the whole maze (world units). */
  seedFireflies(cols, rows, color, count = 90) {
    for (let i = 0; i < count; i++) {
      this.spawn({
        kind: 'firefly',
        x: this.rng.range(0, cols),
        y: this.rng.range(0, rows),
        vx: this.rng.range(-0.08, 0.08),
        vy: this.rng.range(-0.05, 0.05),
        life: this.rng.range(4, 14),
        maxLife: 14,
        size: this.rng.range(0.025, 0.055),
        color,
        drag: 1,
      });
    }
  }

  /** Falling leaf motes / embers / star dust depending on biome colour. */
  seedMotes(cols, rows, color, count = 70) {
    for (let i = 0; i < count; i++) {
      this.spawn({
        kind: 'mote',
        x: this.rng.range(0, cols),
        y: this.rng.range(0, rows),
        vx: this.rng.range(-0.12, 0.02),
        vy: this.rng.range(0.05, 0.18),
        life: this.rng.range(5, 16),
        maxLife: 16,
        size: this.rng.range(0.02, 0.05),
        color,
        drag: 1,
      });
    }
  }

  /**
   * Biome weather, always drifting through the frame: rose petals over
   * the hedge, mist banks in the crypt, rising embers in the glasshouse,
   * stardust under the observatory dome. This is the layer that makes
   * each biome recognisable in a single screenshot.
   */
  seedWeather(cols, rows, biome, count = 70) {
    const kind = biome.weather ?? 'petals';
    for (let i = 0; i < count; i++) {
      const base = {
        kind: `weather-${kind}`,
        x: this.rng.range(-0.5, cols + 0.5),
        y: this.rng.range(-0.5, rows + 0.5),
        life: this.rng.range(6, 18), maxLife: 18,
        color: biome.weatherColor ?? biome.accent, drag: 1,
      };
      if (kind === 'petals') {
        this.spawn({ ...base, vx: this.rng.range(-0.16, 0.02), vy: this.rng.range(0.1, 0.26), size: this.rng.range(0.05, 0.09) });
      } else if (kind === 'mist') {
        this.spawn({ ...base, vx: this.rng.range(0.05, 0.16), vy: this.rng.range(-0.02, 0.02), size: this.rng.range(0.7, 1.5) });
      } else if (kind === 'embers') {
        this.spawn({ ...base, vx: this.rng.range(-0.05, 0.09), vy: this.rng.range(-0.42, -0.18), size: this.rng.range(0.02, 0.05) });
      } else {
        this.spawn({ ...base, vx: this.rng.range(-0.03, 0.03), vy: this.rng.range(0.01, 0.06), size: this.rng.range(0.02, 0.045) });
      }
    }
  }

  /** Radial burst when a shard, key or heart is gathered. */
  burst(x, y, color, count = 18, speed = 1.6) {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + this.rng.range(-0.2, 0.2);
      const v = speed * this.rng.range(0.4, 1.15);
      this.spawn({
        kind: 'spark', x, y,
        vx: Math.cos(angle) * v, vy: Math.sin(angle) * v - 0.35,
        life: this.rng.range(0.35, 0.8), maxLife: 0.8,
        size: this.rng.range(0.03, 0.07), color, gravity: 1.4,
      });
    }
  }

  /** Leafy explosion when a cracked wall shatters. */
  shatterBurst(x, y, colors) {
    for (let i = 0; i < 34; i++) {
      const angle = this.rng.range(0, Math.PI * 2);
      const v = this.rng.range(0.6, 2.6);
      this.spawn({
        kind: 'debris', x, y,
        vx: Math.cos(angle) * v, vy: Math.sin(angle) * v - 0.8,
        life: this.rng.range(0.5, 1.1), maxLife: 1.1,
        size: this.rng.range(0.04, 0.1),
        color: this.rng.pick(colors), gravity: 3.2,
      });
    }
  }

  /** Ring of motes spiralling into a portal or the gate. */
  spiral(x, y, color, count = 2) {
    for (let i = 0; i < count; i++) {
      const angle = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(0.35, 0.6);
      this.spawn({
        kind: 'spiral',
        x: x + Math.cos(angle) * r, y: y + Math.sin(angle) * r,
        vx: -Math.sin(angle) * 1.4 - Math.cos(angle) * 0.55,
        vy: Math.cos(angle) * 1.4 - Math.sin(angle) * 0.55,
        life: 0.65, maxLife: 0.65,
        size: this.rng.range(0.025, 0.05), color, drag: 0.98,
      });
    }
  }

  /** Trail sparkle behind a sprinting or dashing gardener. */
  trail(x, y, color, strong = false) {
    this.spawn({
      kind: 'trail', x: x + this.rng.range(-0.08, 0.08), y: y + this.rng.range(-0.05, 0.12),
      vx: this.rng.range(-0.15, 0.15), vy: this.rng.range(-0.3, -0.05),
      life: strong ? 0.55 : 0.35, maxLife: 0.55,
      size: strong ? 0.07 : 0.045, color, drag: 0.9,
    });
  }

  /** Damage puff: thorn prick or sentinel blow. */
  hurtPuff(x, y) {
    for (let i = 0; i < 12; i++) {
      const angle = this.rng.range(0, Math.PI * 2);
      this.spawn({
        kind: 'spark', x, y,
        vx: Math.cos(angle) * this.rng.range(0.4, 1.3),
        vy: Math.sin(angle) * this.rng.range(0.4, 1.3),
        life: 0.45, maxLife: 0.45, size: 0.05, color: '#ff7a6b', gravity: 0.6,
      });
    }
  }

  update(dt, bounds) {
    this.time += dt;
    const alive = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) {
        // Ambient kinds respawn elsewhere so the garden never empties.
        if ((p.kind === 'firefly' || p.kind === 'mote' || p.kind.startsWith('weather-')) && bounds) {
          p.x = this.rng.range(0, bounds.cols);
          p.y = this.rng.range(0, bounds.rows);
          p.life = p.maxLife;
          alive.push(p);
        }
        continue;
      }
      p.wobble += dt * 2.4;
      if (p.kind === 'firefly') {
        p.vx += Math.sin(p.wobble) * 0.12 * dt;
        p.vy += Math.cos(p.wobble * 0.8) * 0.1 * dt;
        p.vx = clamp(p.vx, -0.22, 0.22);
        p.vy = clamp(p.vy, -0.18, 0.18);
      }
      if (p.kind === 'mote') {
        p.vx += Math.sin(p.wobble) * 0.05 * dt;
      }
      p.vy += (p.gravity ?? 0) * dt;
      const dragFactor = Math.pow(p.drag ?? 0.92, dt * 60);
      p.vx *= dragFactor;
      p.vy *= dragFactor;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (bounds && p.kind === 'mote' && p.y > bounds.rows) {
        p.y = -0.2;
        p.x = this.rng.range(0, bounds.cols);
      }
      if (bounds && p.kind.startsWith('weather-')) {
        // Wrap weather around the garden so it never thins out.
        if (p.y > bounds.rows + 0.6) { p.y = -0.5; p.x = this.rng.range(0, bounds.cols); }
        if (p.y < -0.8) { p.y = bounds.rows + 0.5; p.x = this.rng.range(0, bounds.cols); }
        if (p.x > bounds.cols + 0.8) p.x = -0.6;
        if (p.x < -0.8) p.x = bounds.cols + 0.6;
        if (p.kind === 'weather-petals') p.vx += Math.sin(p.wobble * 1.4) * 0.1 * dt;
        if (p.kind === 'weather-embers') p.vx += Math.sin(p.wobble * 2.1) * 0.08 * dt;
      }
      alive.push(p);
    }
    this.particles = alive;
  }

  /**
   * Draw in world space. `project(x, y)` maps world units to pixels and
   * `unit` is pixels-per-cell, supplied by the renderer.
   */
  draw(ctx, project, unit, view) {
    for (const p of this.particles) {
      if (p.x < view.x0 - 1 || p.x > view.x1 + 1 || p.y < view.y0 - 1 || p.y > view.y1 + 1) continue;
      const { x, y } = project(p.x, p.y);
      const fade = clamp(p.life / Math.min(0.5, p.maxLife), 0, 1);
      const pulse = p.kind === 'firefly' || p.kind === 'weather-stardust' || p.kind === 'weather-embers'
        ? 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(p.wobble * 2.2))
        : 1;
      ctx.save();
      ctx.globalAlpha = fade * pulse;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = p.kind === 'firefly' || p.kind === 'spiral' ? 9 : 4;
      const r = Math.max(1, p.size * unit);
      if (p.kind === 'weather-mist') {
        // Soft bank of crypt mist: layered translucent ellipses.
        ctx.globalAlpha = fade * 0.13;
        ctx.shadowBlur = 0;
        for (let layer = 0; layer < 3; layer++) {
          ctx.beginPath();
          ctx.ellipse(x + Math.sin(p.wobble + layer) * 8, y + layer * 4, r * (1 - layer * 0.22), r * 0.32, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }
      ctx.beginPath();
      if (p.kind === 'weather-petals') {
        ctx.translate(x, y);
        ctx.rotate(p.wobble * 1.3);
        ctx.globalAlpha = fade * 0.85;
        ctx.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
      } else if (p.kind === 'debris') {
        ctx.translate(x, y);
        ctx.rotate(p.wobble);
        ctx.rect(-r, -r * 0.6, r * 2, r * 1.2);
      } else {
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();
    }
  }
}
