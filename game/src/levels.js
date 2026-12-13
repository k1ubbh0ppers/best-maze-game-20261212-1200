// levels.js — turns a level definition + seed into a playable world:
// maze, start, gate, keys, shards, sentinels, thorns, portals, vine
// switches, cracked walls and one-way vines. Placement favours dead ends
// and far corners so exploration is rewarded, never punished by soft-locks:
// every lock's key/switch is placed in the region reachable without it.

import { SeededRandom } from './rng.js';
import {
  DIRS, generateMaze, bfsDistances, farthestCell, deadEnds, wallBetween,
} from './mazeAlgorithms.js';
import { buildPatrolRoute, findPath } from './pathfinding.js';
import { BIOMES } from './biomes.js';
import { RELICS } from './relics.js';

export const edgeKey = (x, y, wall) => `${x},${y},${wall}`;

/** Canonical edge identity: the north/west owner of a shared wall. */
export function canonicalEdge(cell, dir) {
  if (dir.wall === 'e') return { x: cell.x + 1, y: cell.y, wall: 'w' };
  if (dir.wall === 's') return { x: cell.x, y: cell.y + 1, wall: 'n' };
  return { x: cell.x, y: cell.y, wall: dir.wall };
}

function pickSpread(rng, candidates, count, minGap = 3) {
  const shuffled = rng.shuffled(candidates);
  const chosen = [];
  for (const cell of shuffled) {
    if (chosen.length >= count) break;
    if (chosen.some((c) => Math.abs(c.x - cell.x) + Math.abs(c.y - cell.y) < minGap)) continue;
    chosen.push(cell);
  }
  // Relax the gap rather than under-fill a level.
  for (const cell of shuffled) {
    if (chosen.length >= count) break;
    if (!chosen.includes(cell)) chosen.push(cell);
  }
  return chosen;
}

/**
 * Build a world. `seedLabel` is shown to the player and re-entering it
 * rebuilds the identical garden.
 */
export function buildWorld(levelDef, seedLabel) {
  const rng = new SeededRandom(`${seedLabel}:level-${levelDef.id}`);
  const { cols, rows } = levelDef;
  const maze = generateMaze({
    cols, rows, algorithm: levelDef.algorithm, braid: levelDef.braid, rng,
  });
  const cells = maze.cells;
  const biome = BIOMES[levelDef.biome];

  // Start in a corner-ish cell; the gate at the farthest reachable cell.
  const start = cells[rows - 1][0];
  const { cell: gate, distance: solutionLength, distances } = farthestCell(cells, cols, rows, start);
  const taken = new Set([start, gate]);
  const farCells = [];
  const midCells = [];
  for (const row of cells) {
    for (const cell of row) {
      const d = distances[cell.y][cell.x];
      if (taken.has(cell) || d === Infinity) continue;
      if (d > solutionLength * 0.45) farCells.push(cell);
      if (d > 3 && d < solutionLength * 0.85) midCells.push(cell);
    }
  }
  const ends = deadEnds(cells, taken).filter((c) => distances[c.y][c.x] > 4);

  // Brass keys sleep in dead ends, far from the start.
  const keyCells = pickSpread(rng, [...ends, ...farCells], levelDef.keys, 5);
  keyCells.forEach((c) => taken.add(c));
  const keys = keyCells.map((cell, i) => ({
    kind: 'key', id: `key-${i}`, x: cell.x + 0.5, y: cell.y + 0.5,
    cell, taken: false, bobPhase: rng.range(0, Math.PI * 2),
  }));

  // Star shards reward detours: mostly dead ends, some along corridors.
  const shardPool = [...ends.filter((c) => !taken.has(c)), ...midCells.filter((c) => !taken.has(c))];
  const shardCells = pickSpread(rng, shardPool, levelDef.shards, 2);
  shardCells.forEach((c) => taken.add(c));
  const shards = shardCells.map((cell, i) => ({
    kind: 'shard', id: `shard-${i}`, x: cell.x + 0.5, y: cell.y + 0.5,
    cell, taken: false, bobPhase: rng.range(0, Math.PI * 2),
    value: rng.chance(0.18) ? 250 : 100,
  }));

  // Heart blossoms: one per deeper level, tucked away.
  const hearts = [];
  if (levelDef.id >= 4 || (levelDef.endlessDepth ?? 0) >= 3) {
    const heartCell = pickSpread(rng, ends.filter((c) => !taken.has(c)), 1, 0)[0];
    if (heartCell) {
      taken.add(heartCell);
      hearts.push({
        kind: 'heart', id: 'heart-0', x: heartCell.x + 0.5, y: heartCell.y + 0.5,
        cell: heartCell, taken: false, bobPhase: rng.range(0, Math.PI * 2),
      });
    }
  }

  // Clockwork relics: one or two per depth, deepest dead ends first,
  // each a different rule-bending passive for the rest of the run.
  const relicPool = [...ends, ...farCells].filter((c) => !taken.has(c));
  const relicCells = pickSpread(rng, relicPool, levelDef.relics ?? 0, 6);
  relicCells.forEach((c) => taken.add(c));
  const relicDeck = rng.shuffled(RELICS);
  const relics = relicCells.map((cell, i) => ({
    kind: 'relic', id: `relic-${i}`, relicId: relicDeck[i % relicDeck.length].id,
    x: cell.x + 0.5, y: cell.y + 0.5, cell,
    taken: false, bobPhase: rng.range(0, Math.PI * 2),
  }));

  // Thorn beds on corridor floors the player is likely to cross.
  const thornPool = midCells.filter((c) => !taken.has(c));
  const thornCells = pickSpread(rng, thornPool, levelDef.thorns, 3);
  thornCells.forEach((c) => taken.add(c));
  const thorns = thornCells.map((cell, i) => ({
    kind: 'thorn', id: `thorn-${i}`, x: cell.x + 0.5, y: cell.y + 0.5, cell,
    seed: rng.range(0, 100),
  }));

  // Clockwork snares: brass jaw traps on busy corridors. Stepping in
  // roots the gardener and rings an alarm every sentinel can hear.
  const snarePool = midCells.filter((c) => !taken.has(c));
  const snareCells = pickSpread(rng, snarePool, levelDef.snares ?? 0, 4);
  snareCells.forEach((c) => taken.add(c));
  const snares = snareCells.map((cell, i) => ({
    kind: 'snare', id: `snare-${i}`, x: cell.x + 0.5, y: cell.y + 0.5, cell,
    sprung: false, seed: rng.range(0, 100),
  }));

  // Portal pairs: brass rings linking distant corners.
  const portals = [];
  const portalPool = farCells.filter((c) => !taken.has(c));
  const portalCells = pickSpread(rng, portalPool, levelDef.portals * 2, 6);
  for (let i = 0; i + 1 < portalCells.length; i += 2) {
    const a = portalCells[i];
    const b = portalCells[i + 1];
    taken.add(a); taken.add(b);
    const pairId = `portal-${i / 2}`;
    // Matching glyphs over each twin so pairs read at a glance.
    const glyph = ['Ⅰ', 'Ⅱ', 'Ⅲ'][i / 2] ?? '✦';
    portals.push(
      { kind: 'portal', id: `${pairId}-a`, pairId, glyph, x: a.x + 0.5, y: a.y + 0.5, cell: a, hue: i * 47 },
      { kind: 'portal', id: `${pairId}-b`, pairId, glyph, x: b.x + 0.5, y: b.y + 0.5, cell: b, hue: i * 47 },
    );
  }

  // Vine switches + locked vine gates. The gate closes a passage on the
  // solution route; the switch sits reachable before it, so no soft-lock.
  const switches = [];
  const vineGates = new Map(); // edgeKey -> {cell, dir, open, switchId}
  const solutionPath = tracePath(cells, cols, rows, start, gate);
  for (let i = 0; i < levelDef.switches; i++) {
    const at = Math.floor(solutionPath.length * (0.35 + 0.18 * i));
    const gateCell = solutionPath[Math.min(at, solutionPath.length - 2)];
    const nextCell = solutionPath[Math.min(at + 1, solutionPath.length - 1)];
    if (!gateCell || !nextCell || gateCell === nextCell) continue;
    const dir = DIRS.find((d) => gateCell.x + d.dx === nextCell.x && gateCell.y + d.dy === nextCell.y);
    if (!dir) continue;
    // Only lock it if an alternate route keeps the level completable
    // even before the switch is found (braided loops usually provide one);
    // otherwise the switch must be reachable from the start side.
    wallBetween(gateCell, nextCell);
    const reachable = bfsDistances(cells, cols, rows, start);
    const switchPool = [];
    for (const row of cells) {
      for (const cell of row) {
        if (taken.has(cell)) continue;
        const d = reachable[cell.y][cell.x];
        if (d !== Infinity && d > 3) switchPool.push(cell);
      }
    }
    const switchCell = pickSpread(rng, switchPool, 1, 0)[0];
    if (!switchCell) {
      // No safe switch spot: reopen the passage and skip this gate.
      gateCell.walls[dir.wall] = false;
      nextCell.walls[dir.opposite] = false;
      continue;
    }
    taken.add(switchCell);
    const switchId = `switch-${i}`;
    const canon = canonicalEdge(gateCell, dir);
    vineGates.set(edgeKey(canon.x, canon.y, canon.wall), {
      cell: gateCell, nextCell, dir, open: false, switchId, progress: 0,
    });
    switches.push({
      kind: 'switch', id: switchId, x: switchCell.x + 0.5, y: switchCell.y + 0.5,
      cell: switchCell, pressed: false,
    });
  }

  // Cracked walls: closed interior walls that a dash can shatter,
  // opening shortcuts. Never on the outer rim.
  const breakables = new Map();
  const crackedCandidates = [];
  for (const row of cells) {
    for (const cell of row) {
      for (const dir of [DIRS[1], DIRS[2]]) { // east, south owners only
        const nx = cell.x + dir.dx;
        const ny = cell.y + dir.dy;
        if (nx >= cols || ny >= rows) continue;
        if (!cell.walls[dir.wall]) continue;
        const canon = canonicalEdge(cell, dir);
        crackedCandidates.push({ cell, nextCell: cells[ny][nx], dir, canon });
      }
    }
  }
  rng.shuffle(crackedCandidates);
  for (const cand of crackedCandidates.slice(0, levelDef.breakables)) {
    breakables.set(edgeKey(cand.canon.x, cand.canon.y, cand.canon.wall), {
      ...cand, broken: false, hp: 1,
    });
  }

  // One-way vines: open passages that only let you through one way.
  // Placed off the critical path (braid loops) so they flavour routing
  // without ever sealing the gate.
  const oneWays = new Map();
  const oneWayCandidates = [];
  for (const row of cells) {
    for (const cell of row) {
      for (const dir of [DIRS[1], DIRS[2]]) {
        const nx = cell.x + dir.dx;
        const ny = cell.y + dir.dy;
        if (nx >= cols || ny >= rows) continue;
        if (cell.walls[dir.wall]) continue;
        oneWayCandidates.push({ cell, nextCell: cells[ny][nx], dir });
      }
    }
  }
  rng.shuffle(oneWayCandidates);
  // A one-way vine must never seal the garden: tentatively place it, then
  // prove (with vine gates opened, as a switch-pressing player would) that
  // the gate and every key are still reachable respecting one-way rules.
  for (const gate of vineGates.values()) {
    gate.cell.walls[gate.dir.wall] = false;
    gate.nextCell.walls[gate.dir.opposite] = false;
  }
  const oneWayBlocked = (from, to) => {
    for (const ow of oneWays.values()) {
      const pair = (ow.cell === from && ow.nextCell === to)
        || (ow.cell === to && ow.nextCell === from);
      if (pair && ow.allowedFrom !== from) return true;
    }
    return false;
  };
  let placedOneWays = 0;
  for (const cand of oneWayCandidates) {
    if (placedOneWays >= levelDef.oneWays) break;
    const canon = canonicalEdge(cand.cell, cand.dir);
    const key = edgeKey(canon.x, canon.y, canon.wall);
    if (oneWays.has(key) || vineGates.has(key)) continue;
    // Direction: from cand.cell toward cand.nextCell is allowed.
    oneWays.set(key, { ...cand, allowedFrom: cand.cell });
    const stillCompletable = findPath(cells, cols, rows, start, gate, oneWayBlocked)
      && keys.every((k) => findPath(cells, cols, rows, start, k.cell, oneWayBlocked));
    if (stillCompletable) placedOneWays++;
    else oneWays.delete(key);
  }
  for (const gate of vineGates.values()) {
    if (!gate.open) wallBetween(gate.cell, gate.nextCell);
  }

  // Sentinels patrol far regions; homes spread apart.
  const sentinelHomes = pickSpread(
    rng,
    farCells.filter((c) => !taken.has(c)),
    levelDef.sentinels,
    6,
  );
  const sentinels = sentinelHomes.map((home, i) => ({
    kind: 'sentinel',
    id: `sentinel-${i}`,
    x: home.x + 0.5,
    y: home.y + 0.5,
    home,
    route: buildPatrolRoute(cells, cols, rows, home, rng, 4),
    routeIndex: 0,
    path: [],
    pathIndex: 0,
    state: 'patrol', // patrol | chase | search | stunned
    speed: rng.range(0.92, 1.08),
    facing: rng.range(0, Math.PI * 2),
    alert: 0,
    stunTimer: 0,
    repathTimer: rng.range(0, 0.4),
    lastSeenCell: null,
    bobPhase: rng.range(0, Math.PI * 2),
  }));

  // The Warden: a crowned brass owl three times a sentinel's size,
  // posted near the gate on biome-final depths. Three dash strikes
  // banish it for a relic-grade reward; until then it hunts harder.
  let warden = null;
  if ((levelDef.warden ?? 0) > 0) {
    const nearGate = [];
    for (const row of cells) {
      for (const cell of row) {
        const d = Math.abs(cell.x - gate.x) + Math.abs(cell.y - gate.y);
        if (d >= 2 && d <= 5 && !taken.has(cell)) nearGate.push(cell);
      }
    }
    const home = pickSpread(rng, nearGate.length ? nearGate : farCells, 1, 0)[0] ?? gate;
    warden = {
      kind: 'warden', id: 'warden-0',
      x: home.x + 0.5, y: home.y + 0.5, home,
      route: buildPatrolRoute(cells, cols, rows, home, rng, 5),
      routeIndex: 0, path: [], pathIndex: 0,
      state: 'patrol', speed: 1.12, facing: rng.range(0, Math.PI * 2),
      alert: 0, stunTimer: 0, repathTimer: 0.2, lastSeenCell: null,
      bobPhase: rng.range(0, Math.PI * 2), hp: 3, hpMax: 3, banished: false,
    };
  }

  return {
    levelDef,
    biome,
    seedLabel,
    cols,
    rows,
    cells,
    mazeStats: {
      algorithm: maze.algorithm,
      passages: maze.passages,
      braided: maze.braided,
      deadEnds: maze.deadEndCount,
      solutionLength,
    },
    start,
    gate: { cell: gate, x: gate.x + 0.5, y: gate.y + 0.5 },
    keys,
    shards,
    hearts,
    relics,
    thorns,
    snares,
    portals,
    switches,
    vineGates,
    breakables,
    oneWays,
    sentinels,
    warden,
    explored: Array.from({ length: rows }, () => new Array(cols).fill(false)),
    exploredCount: 0,
    markers: [],
  };
}

/** Walk BFS parent pointers from goal back to start. */
export function tracePath(cells, cols, rows, start, goal) {
  const prev = new Map([[start, null]]);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    if (cell === goal) break;
    for (const dir of DIRS) {
      if (cell.walls[dir.wall]) continue;
      const nx = cell.x + dir.dx;
      const ny = cell.y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const next = cells[ny][nx];
      if (prev.has(next)) continue;
      prev.set(next, cell);
      queue.push(next);
    }
  }
  if (!prev.has(goal)) return [start];
  const path = [];
  let cursor = goal;
  while (cursor) {
    path.push(cursor);
    cursor = prev.get(cursor);
  }
  return path.reverse();
}

/** Mark a disc of cells explored; returns how many were newly revealed. */
export function revealAround(world, cx, cy, radius) {
  let fresh = 0;
  const r = Math.ceil(radius);
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= world.cols || y >= world.rows) continue;
      if (Math.hypot(x - cx, y - cy) > radius) continue;
      if (!world.explored[y][x]) {
        world.explored[y][x] = true;
        world.exploredCount++;
        fresh++;
      }
    }
  }
  return fresh;
}

/** Percentage of the maze mapped so far, for HUD and rank. */
export function exploredPercent(world) {
  return Math.round((world.exploredCount / (world.cols * world.rows)) * 100);
}
