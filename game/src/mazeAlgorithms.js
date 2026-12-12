// mazeAlgorithms.js — four honest maze carvers plus braiding.
// A maze is a grid of cells; each cell owns four walls (N/E/S/W booleans).
// Carving always removes the wall on both sides so the grid stays symmetric.

export const DIRS = [
  { name: 'north', dx: 0, dy: -1, wall: 'n', opposite: 's' },
  { name: 'east', dx: 1, dy: 0, wall: 'e', opposite: 'w' },
  { name: 'south', dx: 0, dy: 1, wall: 's', opposite: 'n' },
  { name: 'west', dx: -1, dy: 0, wall: 'w', opposite: 'e' },
];

export const DIR_BY_WALL = Object.fromEntries(DIRS.map((d) => [d.wall, d]));

export function makeCell(x, y) {
  return { x, y, walls: { n: true, e: true, s: true, w: true }, visited: false };
}

export function makeGrid(cols, rows) {
  const cells = [];
  for (let y = 0; y < rows; y++) {
    const row = [];
    for (let x = 0; x < cols; x++) row.push(makeCell(x, y));
    cells.push(row);
  }
  return cells;
}

export function inBounds(cols, rows, x, y) {
  return x >= 0 && y >= 0 && x < cols && y < rows;
}

/** Neighbours of a cell as {cell, dir} pairs, optionally only unvisited. */
export function neighbours(cells, cols, rows, cell, onlyUnvisited = false) {
  const out = [];
  for (const dir of DIRS) {
    const nx = cell.x + dir.dx;
    const ny = cell.y + dir.dy;
    if (!inBounds(cols, rows, nx, ny)) continue;
    const next = cells[ny][nx];
    if (onlyUnvisited && next.visited) continue;
    out.push({ cell: next, dir });
  }
  return out;
}

/** Remove the shared wall between two adjacent cells. */
export function carveBetween(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dir = DIRS.find((d) => d.dx === dx && d.dy === dy);
  if (!dir) return false;
  a.walls[dir.wall] = false;
  b.walls[dir.opposite] = false;
  return true;
}

/** Raise the shared wall again (used for locked vine gates). */
export function wallBetween(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dir = DIRS.find((d) => d.dx === dx && d.dy === dy);
  if (!dir) return false;
  a.walls[dir.wall] = true;
  b.walls[dir.opposite] = true;
  return true;
}

/**
 * Recursive backtracker: long winding corridors with few branches.
 * The classic hedge-maze feel; used for the outer gardens.
 */
export function carveBacktracker(cells, cols, rows, rng) {
  const start = cells[rng.int(0, rows - 1)][rng.int(0, cols - 1)];
  const stack = [start];
  start.visited = true;
  while (stack.length) {
    const current = stack[stack.length - 1];
    const options = neighbours(cells, cols, rows, current, true);
    if (!options.length) {
      stack.pop();
      continue;
    }
    // Slight bias to keep going straight gives grander avenues.
    const last = stack[stack.length - 2];
    let chosen = rng.pick(options);
    if (last && rng.chance(0.35)) {
      const straight = options.find(
        (o) => o.cell.x - current.x === current.x - last.x && o.cell.y - current.y === current.y - last.y,
      );
      if (straight) chosen = straight;
    }
    carveBetween(current, chosen.cell);
    chosen.cell.visited = true;
    stack.push(chosen.cell);
  }
}

/**
 * Randomized Prim: grows from a frontier, producing many short branches
 * and a more organic, thickety texture for the flooded crypt.
 */
export function carvePrim(cells, cols, rows, rng) {
  const start = cells[rng.int(0, rows - 1)][rng.int(0, cols - 1)];
  start.visited = true;
  const frontier = [];
  const addFrontier = (cell) => {
    for (const n of neighbours(cells, cols, rows, cell, true)) {
      if (!frontier.includes(n.cell)) frontier.push(n.cell);
    }
  };
  addFrontier(start);
  while (frontier.length) {
    const index = Math.floor(rng.next() * frontier.length);
    const cell = frontier.splice(index, 1)[0];
    if (cell.visited) continue;
    const carvedNeighbours = neighbours(cells, cols, rows, cell).filter((n) => n.cell.visited);
    if (!carvedNeighbours.length) continue;
    carveBetween(cell, rng.pick(carvedNeighbours).cell);
    cell.visited = true;
    addFrontier(cell);
  }
}

/**
 * Randomized Kruskal: shuffles every interior wall and keeps those that
 * join separate trees. Even, architectural, good for the glasshouse.
 */
export function carveKruskal(cells, cols, rows, rng) {
  const parent = new Map();
  const key = (c) => c.y * cols + c.x;
  for (const row of cells) for (const cell of row) parent.set(key(cell), key(cell));
  const find = (k) => {
    let root = k;
    while (parent.get(root) !== root) root = parent.get(root);
    while (parent.get(k) !== root) {
      const next = parent.get(k);
      parent.set(k, root);
      k = next;
    }
    return root;
  };
  const edges = [];
  for (const row of cells) {
    for (const cell of row) {
      if (cell.x + 1 < cols) edges.push([cell, cells[cell.y][cell.x + 1]]);
      if (cell.y + 1 < rows) edges.push([cell, cells[cell.y + 1][cell.x]]);
    }
  }
  rng.shuffle(edges);
  for (const [a, b] of edges) {
    const ra = find(key(a));
    const rb = find(key(b));
    if (ra === rb) continue;
    parent.set(ra, rb);
    carveBetween(a, b);
    a.visited = true;
    b.visited = true;
  }
}

/**
 * Wilson's algorithm: loop-erased random walks. Produces a uniform
 * spanning tree — the fairest, least predictable maze, saved for the
 * moonlit observatory and endless depths.
 */
export function carveWilson(cells, cols, rows, rng) {
  const remaining = new Set();
  for (const row of cells) for (const cell of row) remaining.add(cell);
  const first = rng.pick([...remaining]);
  first.visited = true;
  remaining.delete(first);
  while (remaining.size) {
    let walkStart = rng.pick([...remaining]);
    const path = [walkStart];
    const inPath = new Map([[walkStart, 0]]);
    let current = walkStart;
    while (!current.visited) {
      const options = neighbours(cells, cols, rows, current);
      const next = rng.pick(options).cell;
      if (inPath.has(next)) {
        // Erase the loop: truncate the walk back to the first visit.
        const cut = inPath.get(next);
        for (let i = path.length - 1; i > cut; i--) inPath.delete(path[i]);
        path.length = cut + 1;
      } else {
        inPath.set(next, path.length);
        path.push(next);
      }
      current = next;
    }
    for (let i = 0; i < path.length - 1; i++) {
      carveBetween(path[i], path[i + 1]);
      path[i].visited = true;
      remaining.delete(path[i]);
    }
    walkStart = null;
  }
}

export const ALGORITHMS = {
  backtracker: { label: 'Backtracker avenues', carve: carveBacktracker },
  prim: { label: 'Prim thickets', carve: carvePrim },
  kruskal: { label: 'Kruskal cloisters', carve: carveKruskal },
  wilson: { label: 'Wilson moonwalks', carve: carveWilson },
};

/**
 * Braiding removes a fraction of dead ends by knocking through a wall,
 * creating loops so sentinels can be dodged and routes can be chosen.
 * Returns how many dead ends were opened.
 */
export function braidMaze(cells, cols, rows, rng, fraction) {
  if (fraction <= 0) return 0;
  let opened = 0;
  const deadEnds = [];
  for (const row of cells) {
    for (const cell of row) {
      const open = DIRS.filter((d) => !cell.walls[d.wall]);
      if (open.length === 1) deadEnds.push(cell);
    }
  }
  rng.shuffle(deadEnds);
  const target = Math.floor(deadEnds.length * fraction);
  for (const cell of deadEnds) {
    if (opened >= target) break;
    const walled = neighbours(cells, cols, rows, cell).filter((n) => cell.walls[n.dir.wall]);
    if (!walled.length) continue;
    // Prefer joining another dead end: the prettiest loops.
    const deadNeighbour = walled.find(
      (n) => DIRS.filter((d) => !n.cell.walls[d.wall]).length === 1,
    );
    carveBetween(cell, (deadNeighbour ?? rng.pick(walled)).cell);
    opened++;
  }
  return opened;
}

/** Breadth-first distances (in cells) from a start cell through open walls. */
export function bfsDistances(cells, cols, rows, start, passable = null) {
  const dist = Array.from({ length: rows }, () => new Array(cols).fill(Infinity));
  const queue = [start];
  dist[start.y][start.x] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    for (const dir of DIRS) {
      if (cell.walls[dir.wall]) continue;
      const nx = cell.x + dir.dx;
      const ny = cell.y + dir.dy;
      if (!inBounds(cols, rows, nx, ny)) continue;
      if (dist[ny][nx] !== Infinity) continue;
      if (passable && !passable(cell, cells[ny][nx], dir)) continue;
      dist[ny][nx] = dist[cell.y][cell.x] + 1;
      queue.push(cells[ny][nx]);
    }
  }
  return dist;
}

/** The reachable cell farthest from start — a worthy place for a gate. */
export function farthestCell(cells, cols, rows, start) {
  const dist = bfsDistances(cells, cols, rows, start);
  let best = start;
  let bestDist = -1;
  for (const row of cells) {
    for (const cell of row) {
      if (dist[cell.y][cell.x] > bestDist && dist[cell.y][cell.x] !== Infinity) {
        bestDist = dist[cell.y][cell.x];
        best = cell;
      }
    }
  }
  return { cell: best, distance: bestDist, distances: dist };
}

/** All dead-end cells (exactly one open passage), excluding given cells. */
export function deadEnds(cells, exclude = new Set()) {
  const out = [];
  for (const row of cells) {
    for (const cell of row) {
      if (exclude.has(cell)) continue;
      if (DIRS.filter((d) => !cell.walls[d.wall]).length === 1) out.push(cell);
    }
  }
  return out;
}

/** Count of open passages — a quick richness stat for the dossier of a run. */
export function countPassages(cells) {
  let total = 0;
  for (const row of cells) {
    for (const cell of row) {
      if (!cell.walls.e) total++;
      if (!cell.walls.s) total++;
    }
  }
  return total;
}

/**
 * Generate a complete maze: carve with the chosen algorithm, braid a
 * fraction of dead ends, and report shape statistics.
 */
export function generateMaze({ cols, rows, algorithm = 'backtracker', braid = 0.25, rng }) {
  const cells = makeGrid(cols, rows);
  const carver = ALGORITHMS[algorithm] ?? ALGORITHMS.backtracker;
  carver.carve(cells, cols, rows, rng);
  const braided = braidMaze(cells, cols, rows, rng, braid);
  return {
    cells,
    cols,
    rows,
    algorithm,
    braided,
    passages: countPassages(cells),
    deadEndCount: deadEnds(cells).length,
  };
}
