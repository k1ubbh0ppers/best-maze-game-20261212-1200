// minimap.js — the map that fills as you go. Only explored cells are
// drawn; the gate beacon always glimmers (a way out worth finding),
// keys/shards appear once mapped, sentinels only when close and seen.

import { DIRS } from './mazeAlgorithms.js';

/**
 * Draw the minimap into a rect. Returns the cell size used, so callers
 * can map clicks back to cells.
 */
export function drawMinimap(ctx, world, player, rect, options = {}) {
  const { cols, rows, cells, explored, biome } = world;
  const cell = Math.min(rect.w / cols, rect.h / rows);
  const mapW = cell * cols;
  const mapH = cell * rows;
  const ox = rect.x + (rect.w - mapW) / 2;
  const oy = rect.y + (rect.h - mapH) / 2;

  ctx.save();
  // Parchment-dark backing with a brass frame.
  ctx.fillStyle = 'rgba(8, 14, 18, 0.92)';
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(201, 162, 39, 0.65)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, rect.x + 0.75, rect.y + 0.75, rect.w - 1.5, rect.h - 1.5, 8);
  ctx.stroke();

  // Explored floor cells.
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!explored[y][x]) continue;
      ctx.fillStyle = (x + y) % 2 === 0 ? 'rgba(233, 220, 180, 0.20)' : 'rgba(233, 220, 180, 0.13)';
      ctx.fillRect(ox + x * cell, oy + y * cell, cell + 0.5, cell + 0.5);
    }
  }

  // Walls of explored cells (and their explored neighbours).
  ctx.strokeStyle = biome.wallLeafLight;
  ctx.lineWidth = Math.max(1.4, cell * 0.22);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!explored[y][x]) continue;
      const c = cells[y][x];
      const px = ox + x * cell;
      const py = oy + y * cell;
      if (c.walls.n) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
      if (c.walls.w) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
      if (c.walls.e && (x === cols - 1 || explored[y][x + 1])) {
        ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell);
      }
      if (c.walls.s && (y === rows - 1 || explored[y + 1][x])) {
        ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell);
      }
    }
  }
  ctx.stroke();

  const dot = (wx, wy, radius, color, ring = null) => {
    ctx.beginPath();
    ctx.arc(ox + wx * cell, oy + wy * cell, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (ring) {
      ctx.strokeStyle = ring;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  };

  // Portals and switches once mapped.
  for (const portal of world.portals) {
    if (explored[portal.cell.y][portal.cell.x]) dot(portal.x, portal.y, cell * 0.3, '#b48cff');
  }
  for (const sw of world.switches) {
    if (explored[sw.cell.y][sw.cell.x] && !sw.pressed) dot(sw.x, sw.y, cell * 0.28, '#7fd4c1');
  }
  // Shards and keys once mapped.
  for (const shard of world.shards) {
    if (!shard.taken && explored[shard.cell.y][shard.cell.x]) {
      dot(shard.x, shard.y, Math.max(1.6, cell * 0.18), '#ffe9a3');
    }
  }
  for (const key of world.keys) {
    if (!key.taken && explored[key.cell.y][key.cell.x]) {
      dot(key.x, key.y, Math.max(2.4, cell * 0.3), '#ffd76a', '#8a6a14');
    }
  }
  // Sentinels only when near the player (you hear their gears).
  for (const sentinel of world.sentinels) {
    const d = Math.hypot(sentinel.x - player.x, sentinel.y - player.y);
    if (d < (options.sentinelSense ?? 5)) {
      dot(sentinel.x, sentinel.y, Math.max(2.2, cell * 0.28), sentinel.state === 'chase' ? '#ff5a4a' : '#e08a5a');
    }
  }
  // Player markers.
  for (const marker of world.markers) {
    const mx = ox + marker.x * cell;
    const my = oy + marker.y * cell;
    ctx.strokeStyle = '#ffd76a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(mx, my - cell * 0.45);
    ctx.lineTo(mx + cell * 0.32, my - cell * 0.2);
    ctx.lineTo(mx, my + cell * 0.05);
    ctx.closePath();
    ctx.fillStyle = '#ffd76a';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(mx, my - cell * 0.45);
    ctx.lineTo(mx, my + cell * 0.4);
    ctx.stroke();
  }
  // Relics glimmer violet once their dead end is mapped; the Warden
  // is a big red crown-dot nobody can miss.
  for (const relic of world.relics ?? []) {
    if (relic.taken || !world.explored[relic.cell.y][relic.cell.x]) continue;
    dot(relic.x, relic.y, Math.max(2.6, cell * 0.32), '#c9a7ff', '#efe6ff');
  }
  if (world.warden && !world.warden.banished
    && world.explored[Math.floor(world.warden.y)]?.[Math.floor(world.warden.x)]) {
    dot(world.warden.x, world.warden.y, Math.max(3.6, cell * 0.46), '#ff4a3a', '#ffd76a');
  }
  // The gate beacon: always marked, pulsing, worth finding.
  const pulse = 0.5 + 0.5 * Math.sin((options.time ?? 0) * 3.2);
  const gx = ox + world.gate.x * cell;
  const gy = oy + world.gate.y * cell;
  ctx.beginPath();
  ctx.arc(gx, gy, cell * (0.55 + pulse * 0.35), 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(255, 215, 106, ${0.35 + pulse * 0.45})`;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  dot(world.gate.x, world.gate.y, Math.max(3, cell * 0.34), '#ffd76a', '#fff3c4');
  // Start flag.
  dot(world.start.x + 0.5, world.start.y + 0.5, Math.max(2, cell * 0.22), '#9fd49a');

  // The gardener: white-gold dot with a facing tick.
  const px = ox + player.x * cell;
  const py = oy + player.y * cell;
  ctx.beginPath();
  ctx.arc(px, py, Math.max(3, cell * 0.36), 0, Math.PI * 2);
  ctx.fillStyle = '#fff8e6';
  ctx.fill();
  ctx.strokeStyle = '#c9a227';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px + Math.cos(player.facing) * cell * 0.62, py + Math.sin(player.facing) * cell * 0.62);
  ctx.strokeStyle = '#fff8e6';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
  return { cell, ox, oy, mapW, mapH };
}

/** Compass bearing label from player to gate, e.g. "NE · 14 paces". */
export function gateBearing(world, player) {
  const dx = world.gate.x - player.x;
  const dy = world.gate.y - player.y;
  const dist = Math.round(Math.hypot(dx, dy));
  const angle = Math.atan2(dy, dx);
  const names = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  const index = Math.round(((angle * 180) / Math.PI + 360) / 45) % 8;
  return `${names[index]} · ${dist} paces`;
}

export function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export { DIRS };
