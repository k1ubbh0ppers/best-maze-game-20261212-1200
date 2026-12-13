// relics.js — clockwork relics with passive effects, and the gardener's
// achievement ledger. Relics sleep in dead ends like keys do; each one
// bends a rule of the garden for the rest of the run. Achievements are
// checked against run/save facts and toasted the moment they bloom.

export const RELICS = [
  {
    id: 'lantern-heart', name: 'Lantern Heart', glyph: '✦', color: '#ffd76a',
    blurb: 'Lantern light +28% — the fog retreats.',
    effect: { lightBonus: 0.28 },
  },
  {
    id: 'swift-shears', name: 'Swift Shears', glyph: '✂', color: '#9fd49a',
    blurb: 'Walk and sprint 14% faster.',
    effect: { speedBonus: 0.14 },
  },
  {
    id: 'shard-magnet', name: 'Shard Magnet', glyph: '◎', color: '#ffe9a3',
    blurb: 'Star shards drift toward you from afar.',
    effect: { magnetRadius: 2.3 },
  },
  {
    id: 'thorn-boots', name: 'Thorn Boots', glyph: '♣', color: '#7fd49a',
    blurb: 'Thorn beds can no longer wound you.',
    effect: { thornProof: true },
  },
  {
    id: 'gear-oil', name: 'Gear Oil', glyph: '⚙', color: '#ffb35c',
    blurb: 'Dash recharges twice as fast; stuns last longer.',
    effect: { dashCooldownScale: 0.5, stunBonus: 1.6 },
  },
  {
    id: 'combo-bell', name: 'Combo Bell', glyph: '♪', color: '#9ff5e0',
    blurb: 'Shard combo lingers twice as long.',
    effect: { comboWindowScale: 2 },
  },
  {
    id: 'rose-charm', name: 'Rose Charm', glyph: '❀', color: '#ff8aa5',
    blurb: '+1 heart, now and for the rest of the run.',
    effect: { heartBonus: 1 },
  },
  {
    id: 'quiet-slippers', name: 'Quiet Slippers', glyph: '☾', color: '#cfd6ff',
    blurb: 'Sprinting makes no sound sentinels can hear.',
    effect: { silentSprint: true },
  },
];

export function relicById(id) {
  return RELICS.find((r) => r.id === id) ?? RELICS[0];
}

/** Merge the effects of every held relic into one plain object. */
export function combineEffects(heldIds) {
  const fx = {
    lightBonus: 0, speedBonus: 0, magnetRadius: 0, thornProof: false,
    dashCooldownScale: 1, stunBonus: 0, comboWindowScale: 1,
    heartBonus: 0, silentSprint: false,
  };
  for (const id of heldIds) {
    const e = relicById(id).effect;
    fx.lightBonus += e.lightBonus ?? 0;
    fx.speedBonus += e.speedBonus ?? 0;
    fx.magnetRadius = Math.max(fx.magnetRadius, e.magnetRadius ?? 0);
    fx.thornProof = fx.thornProof || Boolean(e.thornProof);
    fx.dashCooldownScale *= e.dashCooldownScale ?? 1;
    fx.stunBonus += e.stunBonus ?? 0;
    fx.comboWindowScale *= e.comboWindowScale ?? 1;
    fx.heartBonus += e.heartBonus ?? 0;
    fx.silentSprint = fx.silentSprint || Boolean(e.silentSprint);
  }
  return fx;
}

export const ACHIEVEMENTS = [
  { id: 'first-gate', name: 'First Gate', glyph: '⚑', blurb: 'Clear any depth.' },
  { id: 's-rank', name: 'S Gardener', glyph: 'S', blurb: 'Clear a depth with an S rank.' },
  { id: 'cartographer', name: 'Cartographer', glyph: '✧', blurb: 'Map 100% of a depth.' },
  { id: 'shard-hoard', name: 'Shard Hoard', glyph: '★', blurb: 'Gather every shard in a depth.' },
  { id: 'untouched', name: 'Untouched', glyph: '❀', blurb: 'Clear a depth at full hearts.' },
  { id: 'relic-hunter', name: 'Relic Hunter', glyph: '⚙', blurb: 'Claim your first clockwork relic.' },
  { id: 'relic-trio', name: 'Relic Trio', glyph: '♛', blurb: 'Hold three relics in one run.' },
  { id: 'warden-bane', name: 'Warden’s Bane', glyph: '♜', blurb: 'Banish a gate Warden with three dashes.' },
  { id: 'sentinel-stunner', name: 'Gear Jammer', glyph: '⚡', blurb: 'Stun five sentinels in one run.' },
  { id: 'portal-hopper', name: 'Garden Folder', glyph: '◎', blurb: 'Step through portals five times in one run.' },
  { id: 'deep-diver', name: 'Deep Diver', glyph: '☾', blurb: 'Reach the Moonlit Observatory.' },
  { id: 'heart-of-hedge', name: 'Heart of the Hedge', glyph: '♥', blurb: 'Clear the twelfth depth.' },
];

export function achievementById(id) {
  return ACHIEVEMENTS.find((a) => a.id === id) ?? ACHIEVEMENTS[0];
}
