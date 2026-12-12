// pathfinding.js — BFS routes for click-to-move and sentinel brains,
// plus grid line-of-sight so sentinels only chase what they can see.

import { DIRS, inBounds } from './mazeAlgorithms.js';

/**
 * Shortest cell path from start to goal through open passages.
 * `blocked(from, to, dir)` may veto an edge (one-way vines, locked gates
 * the walker cannot open). Returns an array of cells including both ends,
 * or null when unreachable.
 */
export function findPath(cells, cols, rows, start, goal, blocked = null) {
  if (start === goal) return [start];
  const prev = new Map();
  const seen = new Set([start]);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    for (const dir of DIRS) {
      if (cell.walls[dir.wall]) continue;
      const nx = cell.x + dir.dx;
      const ny = cell.y + dir.dy;
      if (!inBounds(cols, rows, nx, ny)) continue;
      const next = cells[ny][nx];
      if (seen.has(next)) continue;
      if (blocked && blocked(cell, next, dir)) continue;
      seen.add(next);
      prev.set(next, cell);
      if (next === goal) {
        const path = [goal];
        let cursor = goal;
        while (cursor !== start) {
          cursor = prev.get(cursor);
          path.push(cursor);
        }
        return path.reverse();
      }
      queue.push(next);
    }
  }
  return null;
}

/** Path length in cells, or Infinity when unreachable. */
export function pathLength(cells, cols, rows, start, goal, blocked = null) {
  const path = findPath(cells, cols, rows, start, goal, blocked);
  return path ? path.length - 1 : Infinity;
}

/**
 * Grid raycast between cell centres: true when no wall segment crosses
 * the straight line. Walls are the closed edges of cells; the ray is
 * marched in small steps and each cell-boundary crossing is checked.
 */
export function hasLineOfSight(cells, cols, rows, ax, ay, bx, by) {
  const steps = Math.max(8, Math.ceil(Math.hypot(bx - ax, by - ay) * 8));
  let prevCellX = Math.floor(ax);
  let prevCellY = Math.floor(ay);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (!inBounds(cols, rows, cx, cy)) return false;
    if (cx !== prevCellX || cy !== prevCellY) {
      const from = cells[prevCellY]?.[prevCellX];
      if (!from) return false;
      if (cx > prevCellX && from.walls.e) return false;
      if (cx < prevCellX && from.walls.w) return false;
      if (cy > prevCellY && from.walls.s) return false;
      if (cy < prevCellY && from.walls.n) return false;
      // Diagonal corner cuts need both orthogonal edges open.
      if (cx !== prevCellX && cy !== prevCellY) {
        const sideA = cells[prevCellY]?.[cx];
        const sideB = cells[cy]?.[prevCellX];
        if (sideA && sideB) {
          const blockedA = cx > prevCellX ? sideA.walls.s && cy > prevCellY : sideA.walls.s && cy > prevCellY;
          if (blockedA && from.walls.e && from.walls.s) return false;
        }
      }
      prevCellX = cx;
      prevCellY = cy;
    }
  }
  return true;
}

/** Cells within a radius of a centre cell, nearest first. */
export function cellsInRadius(cells, cols, rows, cx, cy, radius) {
  const out = [];
  const r = Math.ceil(radius);
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if (!inBounds(cols, rows, x, y)) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d <= radius) out.push({ cell: cells[y][x], distance: d });
    }
  }
  return out.sort((a, b) => a.distance - b.distance);
}

/**
 * A patrol route for a sentinel: wander between far-apart dead ends and
 * junctions so the patrol covers ground instead of pacing one corridor.
 */
export function buildPatrolRoute(cells, cols, rows, home, rng, stops = 4) {
  const candidates = [];
  for (const row of cells) {
    for (const cell of row) {
      const open = DIRS.filter((d) => !cell.walls[d.wall]).length;
      const d = Math.abs(cell.x - home.x) + Math.abs(cell.y - home.y);
      if ((open >= 3 || open === 1) && d >= 4) candidates.push(cell);
    }
  }
  rng.shuffle(candidates);
  const route = [home];
  for (const candidate of candidates) {
    if (route.length >= stops) break;
    if (route.some((c) => Math.abs(c.x - candidate.x) + Math.abs(c.y - candidate.y) < 5)) continue;
    route.push(candidate);
  }
  if (route.length < 2) route.push(home);
  return route;
}

/** Smooth a cell path into waypoints, skipping collinear middles. */
export function pathToWaypoints(path) {
  if (!path || path.length <= 2) {
    return (path ?? []).map((c) => ({ x: c.x + 0.5, y: c.y + 0.5 }));
  }
  const points = [{ x: path[0].x + 0.5, y: path[0].y + 0.5 }];
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1];
    const b = path[i];
    const c = path[i + 1];
    const straight = (b.x - a.x === c.x - b.x) && (b.y - a.y === c.y - b.y);
    if (!straight) points.push({ x: b.x + 0.5, y: b.y + 0.5 });
  }
  const last = path[path.length - 1];
  points.push({ x: last.x + 0.5, y: last.y + 0.5 });
  return points;
}
