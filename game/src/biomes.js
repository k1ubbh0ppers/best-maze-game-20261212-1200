// biomes.js — the four gardens of the clockwork labyrinth and the twelve
// named depths that descend through them. Palettes are brass, verdigris,
// dusk violet and candle gold; each biome renders its walls differently.

export const BIOMES = {
  hedge: {
    id: 'hedge',
    name: 'The Gilded Hedge',
    epithet: 'brass-trimmed yew at dusk',
    wallStyle: 'hedge',
    sky: ['#1d2b3a', '#2e4a3f', '#7a5a2e'],
    floorA: '#33503c',
    floorB: '#2b4634',
    pathStone: '#8a7a5c',
    pathEdge: '#6d5f47',
    wallBody: '#1e3d28',
    wallLeaf: '#2f6b3e',
    wallLeafLight: '#4c9a58',
    wallTrim: '#c9a227',
    accent: '#ffd76a',
    glow: 'rgba(255, 200, 90, 0.55)',
    fog: 'rgba(10, 18, 24, 0.88)',
    decor: ['rose', 'firefly', 'topiary', 'lantern'],
    weather: 'petals', weatherColor: '#ffb7c9', wallTop: '#57b06a',
    floorGlow: 'rgba(255, 215, 106, 0.10)', finial: 'brass-ball',
    ambientRoot: 196.0, // G3
    scale: [0, 2, 4, 7, 9, 12],
  },
  crypt: {
    id: 'crypt',
    name: 'The Flooded Crypt',
    epithet: 'verdigris bells under black water',
    wallStyle: 'stone',
    sky: ['#0b1622', '#12303a', '#1d4a4a'],
    floorA: '#1d3542',
    floorB: '#18303c',
    pathStone: '#5f7d84',
    pathEdge: '#47636b',
    wallBody: '#2a3f4a',
    wallLeaf: '#3d6b66',
    wallLeafLight: '#5fae9d',
    wallTrim: '#7fd4c1',
    accent: '#9ff5e0',
    glow: 'rgba(110, 240, 210, 0.5)',
    fog: 'rgba(4, 12, 18, 0.9)',
    decor: ['reed', 'ripple', 'bell', 'mushroom'],
    weather: 'mist', weatherColor: '#9ff5e0', wallTop: '#6fc4b2',
    floorGlow: 'rgba(110, 240, 210, 0.10)', finial: 'bell',
    ambientRoot: 174.61, // F3
    scale: [0, 3, 5, 7, 10, 12],
  },
  ember: {
    id: 'ember',
    name: 'The Ember Glasshouse',
    epithet: 'hothouse roses behind smoked glass',
    wallStyle: 'glass',
    sky: ['#2a140f', '#4a2114', '#8a4a1d'],
    floorA: '#4a2c1e',
    floorB: '#40261a',
    pathStone: '#a87a52',
    pathEdge: '#85603f',
    wallBody: '#5a3220',
    wallLeaf: '#8a4a26',
    wallLeafLight: '#d98a4a',
    wallTrim: '#ffb35c',
    accent: '#ffcf7a',
    glow: 'rgba(255, 150, 60, 0.55)',
    fog: 'rgba(24, 10, 6, 0.88)',
    decor: ['ember', 'orchid', 'pipe', 'candle'],
    weather: 'embers', weatherColor: '#ffb35c', wallTop: '#e89a52',
    floorGlow: 'rgba(255, 150, 60, 0.12)', finial: 'flame',
    ambientRoot: 220.0, // A3
    scale: [0, 2, 3, 7, 8, 12],
  },
  observatory: {
    id: 'observatory',
    name: 'The Moonlit Observatory',
    epithet: 'marble orreries under a turning sky',
    wallStyle: 'marble',
    sky: ['#0d1026', '#1d2450', '#3a3a7a'],
    floorA: '#262c52',
    floorB: '#20264a',
    pathStone: '#8a90c4',
    pathEdge: '#6a70a4',
    wallBody: '#343a6b',
    wallLeaf: '#4a5296',
    wallLeafLight: '#7a84d4',
    wallTrim: '#e8e4ff',
    accent: '#cfd6ff',
    glow: 'rgba(170, 180, 255, 0.55)',
    fog: 'rgba(6, 8, 24, 0.9)',
    decor: ['star', 'orrery', 'telescope', 'comet'],
    weather: 'stardust', weatherColor: '#cfd6ff', wallTop: '#8a94e0',
    floorGlow: 'rgba(170, 180, 255, 0.10)', finial: 'orb',
    ambientRoot: 246.94, // B3
    scale: [0, 2, 4, 6, 9, 11, 12],
  },
};

export const BIOME_ORDER = ['hedge', 'crypt', 'ember', 'observatory'];

/**
 * The twelve campaign depths. Sizes, algorithms, hazards and par times
 * escalate; every third depth changes biome and asks for a brass key.
 */
export const LEVELS = [
  {
    id: 1, name: 'Gatehouse Rows', biome: 'hedge', cols: 13, rows: 9,
    algorithm: 'backtracker', braid: 0.35, keys: 0, shards: 5,
    sentinels: 0, thorns: 0, portals: 0, switches: 0, breakables: 0, oneWays: 0,
    parSeconds: 45, objective: 'Reach the gilded gate',
    intro: 'The gardener winds the hedge at dusk. Find the way out.',
  },
  {
    id: 2, name: 'Rosewater Turns', biome: 'hedge', cols: 15, rows: 10,
    algorithm: 'prim', braid: 0.3, keys: 0, shards: 7,
    sentinels: 1, thorns: 2, portals: 0, switches: 0, breakables: 1, oneWays: 0,
    parSeconds: 60, objective: 'Reach the gate · mind the sentinel',
    intro: 'A brass sentinel patrols the rose rows. It hears sprinting.',
  },
  {
    id: 3, name: 'The Topiary Court', biome: 'hedge', cols: 17, rows: 11,
    algorithm: 'backtracker', braid: 0.28, keys: 1, shards: 8,
    sentinels: 1, thorns: 3, portals: 1, switches: 1, breakables: 2, oneWays: 1,
    parSeconds: 85, objective: 'Take the brass key, then the gate',
    intro: 'The court gate is locked. The key sleeps in a dead end.',
  },
  {
    id: 4, name: 'Bell Sump', biome: 'crypt', cols: 17, rows: 11,
    algorithm: 'prim', braid: 0.3, keys: 1, shards: 8,
    sentinels: 2, thorns: 3, portals: 1, switches: 1, breakables: 2, oneWays: 1,
    parSeconds: 95, objective: 'Ring no bell: key first, gate second',
    intro: 'Black water laps the cloister. Verdigris bells watch.',
  },
  {
    id: 5, name: 'Drowned Cloister', biome: 'crypt', cols: 19, rows: 12,
    algorithm: 'kruskal', braid: 0.26, keys: 1, shards: 10,
    sentinels: 2, thorns: 5, portals: 1, switches: 1, breakables: 3, oneWays: 2,
    parSeconds: 110, objective: 'Key, shards if you dare, then out',
    intro: 'The cloister flooded a century ago. The maze kept growing.',
  },
  {
    id: 6, name: 'The Verdigris Vault', biome: 'crypt', cols: 21, rows: 13,
    algorithm: 'wilson', braid: 0.24, keys: 2, shards: 10,
    sentinels: 3, thorns: 6, portals: 2, switches: 2, breakables: 3, oneWays: 2,
    parSeconds: 140, objective: 'Two keys turn the vault gate',
    intro: 'Two locks, two keys, three patient sentinels.',
  },
  {
    id: 7, name: 'Orchid Furnace', biome: 'ember', cols: 21, rows: 13,
    algorithm: 'kruskal', braid: 0.26, keys: 2, shards: 12,
    sentinels: 3, thorns: 7, portals: 2, switches: 2, breakables: 4, oneWays: 2,
    parSeconds: 150, objective: 'Two keys · the glass is hot',
    intro: 'Steam pipes sing. Orchids open only for the quick.',
  },
  {
    id: 8, name: 'Smoked Glass Rows', biome: 'ember', cols: 23, rows: 14,
    algorithm: 'prim', braid: 0.22, keys: 2, shards: 12,
    sentinels: 4, thorns: 8, portals: 2, switches: 2, breakables: 4, oneWays: 3,
    parSeconds: 170, objective: 'Two keys through the smoke',
    intro: 'Every pane reflects a corridor that is not there.',
  },
  {
    id: 9, name: 'The Candle Nave', biome: 'ember', cols: 25, rows: 15,
    algorithm: 'wilson', braid: 0.2, keys: 3, shards: 14,
    sentinels: 4, thorns: 10, portals: 2, switches: 3, breakables: 5, oneWays: 3,
    parSeconds: 200, objective: 'Three keys light the nave gate',
    intro: 'A thousand candles, none of them yours to blow out.',
  },
  {
    id: 10, name: 'Orrery Steps', biome: 'observatory', cols: 25, rows: 15,
    algorithm: 'wilson', braid: 0.22, keys: 3, shards: 14,
    sentinels: 5, thorns: 10, portals: 3, switches: 3, breakables: 5, oneWays: 3,
    parSeconds: 215, objective: 'Three keys · the planets align',
    intro: 'Brass planets circle overhead. Their shadows point true.',
  },
  {
    id: 11, name: 'Comet Gallery', biome: 'observatory', cols: 27, rows: 16,
    algorithm: 'backtracker', braid: 0.18, keys: 3, shards: 16,
    sentinels: 5, thorns: 12, portals: 3, switches: 3, breakables: 6, oneWays: 4,
    parSeconds: 240, objective: 'Three keys before the comet fades',
    intro: 'The gallery is longest where the comet is brightest.',
  },
  {
    id: 12, name: 'The Gardener’s Heart', biome: 'observatory', cols: 29, rows: 17,
    algorithm: 'wilson', braid: 0.16, keys: 3, shards: 18,
    sentinels: 6, thorns: 14, portals: 3, switches: 4, breakables: 6, oneWays: 4,
    parSeconds: 280, objective: 'The last gate. Bring every key.',
    intro: 'At the centre of the hedge, something is still winding.',
  },
];

// v2 garden furniture, layered onto every depth: clockwork relics in
// dead ends, snare traps on corridors, and a crowned Warden standing
// guard over the final gate of each biome (depths 6, 9 and 12).
for (const level of LEVELS) {
  level.relics = level.id === 1 ? 0 : level.id >= 9 ? 2 : 1;
  level.snares = level.id < 4 ? 0 : Math.min(6, level.id - 2);
  level.warden = [6, 9, 12].includes(level.id) ? 1 : 0;
}

export function levelById(id) {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0];
}

/** Endless depths: campaign rules scaled by depth, biomes rotating. */
export function endlessLevel(depth) {
  const biome = BIOME_ORDER[(depth - 1) % BIOME_ORDER.length];
  const cols = Math.min(33, 13 + depth * 2);
  const rows = Math.min(19, 9 + Math.ceil(depth * 0.9));
  return {
    id: 100 + depth,
    name: `Endless Depth ${depth}`,
    biome,
    cols,
    rows,
    algorithm: ['backtracker', 'prim', 'kruskal', 'wilson'][(depth - 1) % 4],
    braid: Math.max(0.12, 0.34 - depth * 0.02),
    keys: Math.min(3, Math.floor(depth / 2)),
    shards: 6 + depth,
    sentinels: Math.min(7, Math.floor(depth * 0.8)),
    thorns: Math.min(16, depth * 2),
    portals: Math.min(3, Math.floor(depth / 3)),
    switches: Math.min(4, Math.floor(depth / 3)),
    breakables: Math.min(6, depth),
    oneWays: Math.min(4, Math.floor(depth / 3)),
    relics: depth >= 5 ? 2 : 1,
    snares: Math.min(7, depth),
    warden: depth % 4 === 0 ? 1 : 0,
    parSeconds: 40 + depth * 22,
    objective: 'Descend as far as the hedge allows',
    intro: 'The hedge has no bottom. It only has deeper.',
    endlessDepth: depth,
  };
}

/** Difficulty presets: fog radius, sentinel pace, hearts, score multiplier. */
export const DIFFICULTIES = {
  stroll: {
    id: 'stroll', label: 'Stroll', lightRadius: 5.2, sentinelSpeed: 0.72,
    sentinelSight: 3.2, hearts: 5, scoreMultiplier: 0.8,
    blurb: 'Wide lantern light, unhurried sentinels.',
  },
  standard: {
    id: 'standard', label: 'Standard', lightRadius: 4.2, sentinelSpeed: 1.0,
    sentinelSight: 4.2, hearts: 4, scoreMultiplier: 1.0,
    blurb: 'The gardener’s intended evening.',
  },
  peril: {
    id: 'peril', label: 'Peril', lightRadius: 3.3, sentinelSpeed: 1.28,
    sentinelSight: 5.2, hearts: 3, scoreMultiplier: 1.6,
    blurb: 'Thin light, quick brass, rich shards.',
  },
};

export const MODES = [
  { id: 'campaign', label: 'Campaign', blurb: 'Twelve named depths, gate by gate.' },
  { id: 'endless', label: 'Endless Descent', blurb: 'Depth after depth until the hedge wins.' },
  { id: 'daily', label: 'Daily Garden', blurb: 'One seed for every gardener, today only.' },
  { id: 'timetrial', label: 'Time Trial', blurb: 'Beat par, chase the S rank.' },
  { id: 'levels', label: 'Level Select', blurb: 'Revisit any unlocked depth.' },
];
