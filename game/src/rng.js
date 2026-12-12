// rng.js — deterministic seeded randomness for The Gilded Hedge.
// Every maze, decoration and staged screenshot derives from a seed, so a
// run can be shared as a number and replayed exactly by another gardener.

/** Hash any string/number seed into a 32-bit unsigned integer (xmur3-style). */
export function hashSeed(value) {
  const text = String(value ?? 'gilded-hedge');
  let h1 = 1779033703 ^ text.length;
  let h2 = 3432918353 ^ text.length;
  let h3 = 461845907 ^ text.length;
  let h4 = 2716044179 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return (h1 ^ h2 ^ h3 ^ h4) >>> 0;
}

/** A small, fast, well-distributed PRNG (mulberry32) with garden helpers. */
export class SeededRandom {
  constructor(seed) {
    this.state = hashSeed(seed) || 0x9e3779b9;
    this.seedLabel = String(seed ?? '');
    this.draws = 0;
  }

  /** Next float in [0, 1). */
  next() {
    this.draws++;
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Float in [min, max). */
  range(min, max) {
    return min + this.next() * (max - min);
  }

  /** Integer in [min, max] inclusive. */
  int(min, max) {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** True with probability p. */
  chance(p) {
    return this.next() < p;
  }

  /** Pick one element; undefined for an empty list. */
  pick(list) {
    if (!list.length) return undefined;
    return list[Math.floor(this.next() * list.length)];
  }

  /** Pick a weighted element from [{value, weight}, ...]. */
  weighted(entries) {
    const total = entries.reduce((sum, e) => sum + Math.max(0, e.weight), 0);
    if (total <= 0) return entries[0]?.value;
    let roll = this.next() * total;
    for (const entry of entries) {
      roll -= Math.max(0, entry.weight);
      if (roll <= 0) return entry.value;
    }
    return entries[entries.length - 1].value;
  }

  /** In-place Fisher–Yates shuffle; returns the same array for chaining. */
  shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  /** A shuffled copy, leaving the input untouched. */
  shuffled(list) {
    return this.shuffle([...list]);
  }

  /** Sample n distinct elements without replacement. */
  sample(list, n) {
    return this.shuffled(list).slice(0, Math.min(n, list.length));
  }

  /** A point inside a disc of the given radius, biased toward the rim. */
  inDisc(radius) {
    const angle = this.next() * Math.PI * 2;
    const r = radius * Math.sqrt(this.next());
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
  }

  /** Fork an independent stream labelled by a suffix (decor, loot, ...). */
  fork(label) {
    return new SeededRandom(`${this.seedLabel}:${label}:${this.draws}`);
  }
}

/**
 * Stable per-cell hash in [0, 1): decorations must not shimmer between
 * frames, so they are derived from coordinates instead of a stream.
 */
export function cellHash(x, y, salt = 0) {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(salt + 1, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Clamp helper shared by movement, camera and HUD code. */
export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/** Linear interpolation. */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Frame-rate independent exponential approach toward a target. */
export function damp(current, target, rate, dt) {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}

/** Smoothstep easing on [0, 1]. */
export function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** Format seconds as m:ss.t for the run clock. */
export function formatClock(seconds) {
  const safe = Math.max(0, seconds || 0);
  const minutes = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenth = Math.floor((safe * 10) % 10);
  return `${minutes}:${String(secs).padStart(2, '0')}.${tenth}`;
}

/** Format seconds as m:ss for par times and best-time records. */
export function formatPar(seconds) {
  const safe = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

/** Today's daily-garden seed label, e.g. "daily-2026-12-12". */
export function dailySeedLabel(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `daily-${y}-${m}-${d}`;
}
