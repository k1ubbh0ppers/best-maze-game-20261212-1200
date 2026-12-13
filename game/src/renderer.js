// renderer.js — all canvas painting for The Gilded Hedge: dusk sky,
// four biome wall styles, fog of war with lantern light, the brass
// sidebar HUD with its filling minimap, and every menu/overlay screen.
// Layout is a fixed 1280x480 stage: garden view left, sidebar right.

import { cellHash, clamp, formatClock, formatPar, lerp } from './rng.js';
import { drawMinimap, gateBearing, roundRect } from './minimap.js';
import { exploredPercent } from './levels.js';
import { LEVELS, MODES, DIFFICULTIES, BIOMES, BIOME_ORDER } from './biomes.js';
import { CONTROL_LINES } from './input.js';
import { relicById, achievementById, ACHIEVEMENTS } from './relics.js';

export const STAGE_W = 1280;
export const STAGE_H = 480;
export const VIEW_W = 984;
export const SIDEBAR_X = VIEW_W;
export const SIDEBAR_W = STAGE_W - VIEW_W;
export const BASE_UNIT = 47; // pixels per cell at zoom 1

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'Verdana, Geneva, sans-serif';

export class Renderer {
  constructor(ctx) {
    this.ctx = ctx;
  }

  /** World -> screen projection for the current camera. */
  projector(game) {
    const unit = BASE_UNIT * game.camera.zoom;
    const shakeX = game.camera.shake > 0 ? (Math.random() - 0.5) * game.camera.shake * 14 : 0;
    const shakeY = game.camera.shake > 0 ? (Math.random() - 0.5) * game.camera.shake * 14 : 0;
    const originX = VIEW_W / 2 - game.camera.x * unit + shakeX;
    const originY = STAGE_H / 2 - game.camera.y * unit + shakeY;
    return {
      unit,
      originX,
      originY,
      project: (wx, wy) => ({ x: originX + wx * unit, y: originY + wy * unit }),
      unproject: (sx, sy) => ({ x: (sx - originX) / unit, y: (sy - originY) / unit }),
      view: {
        x0: game.camera.x - VIEW_W / 2 / unit,
        x1: game.camera.x + VIEW_W / 2 / unit,
        y0: game.camera.y - STAGE_H / 2 / unit,
        y1: game.camera.y + STAGE_H / 2 / unit,
      },
    };
  }

  render(game) {
    const { ctx } = this;
    ctx.save();
    ctx.clearRect(0, 0, STAGE_W, STAGE_H);
    if (game.state === 'title' || game.state === 'levels' || game.state === 'settings') {
      this.drawGarden(game, { dim: 0.3, fogScale: 0.32 });
      if (game.state === 'title') this.drawTitle(game);
      if (game.state === 'levels') this.drawLevelSelect(game);
      if (game.state === 'settings') this.drawSettings(game);
    } else {
      this.drawGarden(game, {});
      this.drawSidebar(game);
      if (game.state === 'paused') this.drawPause(game);
      if (game.state === 'help') this.drawHelp(game);
      if (game.state === 'map') this.drawFullMap(game);
      if (game.state === 'complete') this.drawComplete(game);
      if (game.state === 'gameover') this.drawGameOver(game);
      if (game.state === 'campaignComplete') this.drawCampaignComplete(game);
    }
    ctx.restore();
  }

  // ---- the garden itself -------------------------------------------------
  drawGarden(game, { dim = 0, fogScale = 1 } = {}) {
    const { ctx } = this;
    const world = game.world;
    const biome = world.biome;
    const proj = this.projector(game);
    game._proj = proj;

    // Dusk sky behind everything.
    const sky = ctx.createLinearGradient(0, 0, 0, STAGE_H);
    sky.addColorStop(0, biome.sky[0]);
    sky.addColorStop(0.55, biome.sky[1]);
    sky.addColorStop(1, biome.sky[2]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    this.drawSkyDecor(game, biome);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIEW_W, STAGE_H);
    ctx.clip();

    this.drawFloors(game, proj);
    this.drawPortalLinks(game, proj);
    this.drawFloorFeatures(game, proj);
    this.drawPickups(game, proj);
    this.drawGate(game, proj);
    this.drawWalls(game, proj);
    this.drawWallFinials(game, proj);
    this.drawSentinels(game, proj);
    if (game.world.warden && !game.world.warden.banished) {
      this.drawSentinelFigure(game, proj, game.world.warden, true);
    }
    game.particles.draw(ctx, proj.project, proj.unit, proj.view);
    this.drawFog(game, proj, fogScale);
    this.drawPointLights(game, proj);
    this.drawGateBeacon(game, proj);
    this.drawPlayer(game, proj);
    this.drawLanternGlow(game, proj);
    this.drawWalkPath(game, proj);
    this.drawMarkers(game, proj);
    this.drawHover(game, proj);

    // Vignette.
    const vignette = ctx.createRadialGradient(VIEW_W / 2, STAGE_H / 2, STAGE_H * 0.42, VIEW_W / 2, STAGE_H / 2, VIEW_W * 0.72);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, VIEW_W, STAGE_H);
    if (dim > 0) {
      ctx.fillStyle = `rgba(6, 10, 14, ${dim})`;
      ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    }
    ctx.restore();

    if (game.banner && game.state === 'playing') this.drawBanner(game);
    if (game.hurtFlash > 0) {
      ctx.fillStyle = `rgba(200, 40, 30, ${game.hurtFlash * 0.28})`;
      ctx.fillRect(0, 0, VIEW_W, STAGE_H);
    }
  }

  drawSkyDecor(game, biome) {
    const { ctx } = this;
    // Stars / embers / fireflies in the sky band, deterministic.
    for (let i = 0; i < 90; i++) {
      const x = cellHash(i, 7, 3) * STAGE_W;
      const y = cellHash(i, 11, 5) * STAGE_H * 0.5;
      const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(game.time * 1.7 + i * 1.3));
      ctx.save();
      ctx.globalAlpha = 0.5 * twinkle;
      ctx.fillStyle = biome.accent;
      ctx.beginPath();
      ctx.arc(x, y, cellHash(i, 13, 7) * 1.6 + 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // A low moon / sun disc top-right of the garden view.
    const mx = VIEW_W - 92;
    const my = 64;
    const halo = ctx.createRadialGradient(mx, my, 4, mx, my, 74);
    halo.addColorStop(0, biome.glow);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(mx - 80, my - 80, 160, 160);
    ctx.fillStyle = '#f6ead0';
    ctx.beginPath();
    ctx.arc(mx, my, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(190, 170, 140, 0.5)';
    ctx.beginPath();
    ctx.arc(mx - 8, my - 5, 5, 0, Math.PI * 2);
    ctx.arc(mx + 9, my + 8, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  visibleCells(game, proj) {
    const world = game.world;
    const x0 = clamp(Math.floor(proj.view.x0), 0, world.cols - 1);
    const x1 = clamp(Math.floor(proj.view.x1), 0, world.cols - 1);
    const y0 = clamp(Math.floor(proj.view.y0), 0, world.rows - 1);
    const y1 = clamp(Math.floor(proj.view.y1), 0, world.rows - 1);
    return { x0, x1, y0, y1 };
  }

  drawFloors(game, proj) {
    const { ctx } = this;
    const world = game.world;
    const biome = world.biome;
    const { unit } = proj;
    const { x0, x1, y0, y1 } = this.visibleCells(game, proj);
    // Ground apron beyond the maze rim.
    ctx.fillStyle = biome.floorB;
    ctx.fillRect(0, 0, VIEW_W, STAGE_H);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const p = proj.project(x, y);
        ctx.fillStyle = (x + y) % 2 === 0 ? biome.floorA : biome.floorB;
        ctx.fillRect(p.x, p.y, unit + 1, unit + 1);
        // Worn stone path inset in every corridor cell.
        const inset = unit * 0.13;
        ctx.fillStyle = biome.pathStone;
        ctx.globalAlpha = 0.5;
        roundRect(ctx, p.x + inset, p.y + inset, unit - inset * 2, unit - inset * 2, unit * 0.16);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = biome.pathEdge;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1;
        roundRect(ctx, p.x + inset, p.y + inset, unit - inset * 2, unit - inset * 2, unit * 0.16);
        ctx.stroke();
        ctx.globalAlpha = 1;
        // Biome floor sheen: water glint, ember warmth, marble polish,
        // dusk gold — a slow diagonal shimmer unique to each garden.
        const shimmer = 0.5 + 0.5 * Math.sin(game.time * 1.3 + (x + y) * 0.7);
        ctx.fillStyle = biome.floorGlow ?? 'rgba(255,215,106,0.08)';
        ctx.globalAlpha = 0.35 + shimmer * 0.65;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y + unit);
        ctx.lineTo(p.x + unit * 0.55, p.y);
        ctx.lineTo(p.x + unit, p.y);
        ctx.lineTo(p.x + unit * 0.45, p.y + unit);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        this.drawCellDecor(game, x, y, p, unit);
      }
    }
    // Brass rim around the whole maze.
    const tl = proj.project(0, 0);
    const br = proj.project(world.cols, world.rows);
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.8)';
    ctx.lineWidth = 3;
    ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
  }

  drawCellDecor(game, x, y, p, unit) {
    const { ctx } = this;
    const biome = game.world.biome;
    const h = cellHash(x, y, 21);
    ctx.save();
    if (biome.id === 'hedge') {
      // Grass tufts and the odd rose.
      ctx.strokeStyle = 'rgba(120, 200, 120, 0.5)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 3; i++) {
        const gx = p.x + unit * (0.18 + cellHash(x, y, 30 + i) * 0.64);
        const gy = p.y + unit * (0.7 + cellHash(x, y, 40 + i) * 0.2);
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.quadraticCurveTo(gx + 2, gy - unit * 0.16, gx + (cellHash(x, y, 50 + i) - 0.5) * 8, gy - unit * 0.24);
        ctx.stroke();
      }
      if (h > 0.82) {
        const rx = p.x + unit * (0.25 + cellHash(x, y, 61) * 0.5);
        const ry = p.y + unit * (0.25 + cellHash(x, y, 62) * 0.5);
        ctx.fillStyle = '#e86a8a';
        for (let petal = 0; petal < 5; petal++) {
          const a = (petal / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(rx + Math.cos(a) * 3.4, ry + Math.sin(a) * 3.4, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#ffd76a';
        ctx.beginPath();
        ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (biome.id === 'crypt') {
      // Water ripples and reeds.
      if (h > 0.45) {
        ctx.strokeStyle = 'rgba(140, 230, 215, 0.35)';
        ctx.lineWidth = 1.3;
        const rx = p.x + unit * (0.3 + cellHash(x, y, 71) * 0.4);
        const ry = p.y + unit * (0.3 + cellHash(x, y, 72) * 0.4);
        for (let ring = 1; ring <= 3; ring++) {
          ctx.beginPath();
          ctx.ellipse(rx, ry, ring * unit * 0.09, ring * unit * 0.045, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      if (h < 0.3) {
        ctx.strokeStyle = 'rgba(95, 174, 157, 0.7)';
        ctx.lineWidth = 1.6;
        for (let i = 0; i < 3; i++) {
          const gx = p.x + unit * (0.15 + i * 0.08);
          ctx.beginPath();
          ctx.moveTo(gx, p.y + unit * 0.92);
          ctx.quadraticCurveTo(gx + 3, p.y + unit * 0.6, gx + 6, p.y + unit * 0.42);
          ctx.stroke();
        }
      }
    } else if (biome.id === 'ember') {
      // Warm cracks and orchid dots.
      if (h > 0.55) {
        ctx.strokeStyle = 'rgba(255, 150, 70, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let cx = p.x + unit * 0.15;
        let cy = p.y + unit * (0.3 + cellHash(x, y, 81) * 0.4);
        ctx.moveTo(cx, cy);
        for (let seg = 0; seg < 4; seg++) {
          cx += unit * 0.18;
          cy += (cellHash(x, y, 82 + seg) - 0.5) * unit * 0.3;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }
      if (h < 0.22) {
        const rx = p.x + unit * 0.78;
        const ry = p.y + unit * 0.24;
        ctx.fillStyle = '#ff9ecb';
        for (let petal = 0; petal < 5; petal++) {
          const a = (petal / 5) * Math.PI * 2 + 0.4;
          ctx.beginPath();
          ctx.ellipse(rx + Math.cos(a) * 4, ry + Math.sin(a) * 4, 4.4, 2.4, a, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      // Observatory: inlaid stars and orbit rings on the marble.
      if (h > 0.5) {
        const sx = p.x + unit * (0.25 + cellHash(x, y, 91) * 0.5);
        const sy = p.y + unit * (0.25 + cellHash(x, y, 92) * 0.5);
        drawStar(ctx, sx, sy, 4.6, '#e8e4ff');
      }
      if (h < 0.25) {
        ctx.strokeStyle = 'rgba(160, 170, 255, 0.4)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(p.x + unit / 2, p.y + unit / 2, unit * 0.34, unit * 0.15, -0.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawFloorFeatures(game, proj) {
    const { ctx } = this;
    const world = game.world;
    const { unit } = proj;
    // Thorn beds.
    for (const thorn of world.thorns) {
      const p = proj.project(thorn.x, thorn.y);
      ctx.save();
      ctx.fillStyle = 'rgba(46, 84, 44, 0.85)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, unit * 0.36, unit * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#cfe8b8';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 9; i++) {
        const a = cellHash(thorn.cell.x, thorn.cell.y, 100 + i) * Math.PI * 2;
        const r = unit * (0.1 + cellHash(thorn.cell.x, thorn.cell.y, 120 + i) * 0.2);
        const bx = p.x + Math.cos(a) * r;
        const by = p.y + Math.sin(a) * r * 0.8;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(a) * unit * 0.13, by + Math.sin(a) * unit * 0.13 - 3);
        ctx.stroke();
      }
      ctx.fillStyle = '#e86a8a';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 2, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Portals: brass rings with swirling light.
    for (const portal of world.portals) {
      const p = proj.project(portal.x, portal.y);
      const spin = game.time * 2.2 + portal.hue;
      ctx.save();
      ctx.shadowColor = '#b48cff';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = '#c9a227';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, unit * 0.34, unit * 0.42, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(180, 140, 255, 0.9)';
      ctx.lineWidth = 2.4;
      for (let arc = 0; arc < 3; arc++) {
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, unit * 0.26, unit * 0.33, 0, spin + arc * 2.1, spin + arc * 2.1 + 1.5);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(150, 110, 255, 0.22)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, unit * 0.3, unit * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      // Pair glyph crowning the ring.
      ctx.fillStyle = '#e6dbff';
      ctx.font = `bold ${Math.round(unit * 0.3)}px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.shadowColor = '#b48cff';
      ctx.shadowBlur = 8;
      ctx.fillText(portal.glyph ?? '✦', p.x, p.y - unit * 0.52);
      ctx.restore();
    }
    // Clockwork snares: toothed brass jaws waiting on the path.
    for (const snare of world.snares ?? []) {
      const p = proj.project(snare.x, snare.y);
      ctx.save();
      ctx.translate(p.x, p.y);
      const jaw = snare.sprung ? 0.06 : 0.34 + 0.05 * Math.sin(game.time * 2.4 + snare.seed);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(0, unit * 0.1, unit * 0.3, unit * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.rotate(side * jaw);
        ctx.strokeStyle = snare.sprung ? '#6d6357' : '#c9a227';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.arc(0, 0, unit * 0.27, side > 0 ? -0.4 : Math.PI - 1.1, side > 0 ? 1.1 : Math.PI + 0.4);
        ctx.stroke();
        ctx.fillStyle = snare.sprung ? '#6d6357' : '#ffd76a';
        for (let tooth = 0; tooth < 5; tooth++) {
          const a = (side > 0 ? -0.25 : Math.PI - 0.95) + tooth * 0.3;
          const tx = Math.cos(a) * unit * 0.27;
          const ty = Math.sin(a) * unit * 0.27;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(tx * 0.78, ty * 0.78);
          ctx.lineTo(tx + 3, ty + 2);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.fillStyle = snare.sprung ? '#8a7a5c' : '#ffb35c';
      ctx.beginPath();
      ctx.arc(0, 0, unit * 0.09, 0, Math.PI * 2);
      ctx.fill();
      if (!snare.sprung) {
        ctx.font = `bold ${Math.round(unit * 0.26)}px ${SANS}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffb35c';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 4;
        ctx.fillText('⚠', 0, -unit * 0.42);
      }
      ctx.restore();
    }
    // Vine switches: brass floor plates.
    for (const sw of world.switches) {
      const p = proj.project(sw.x, sw.y);
      ctx.save();
      ctx.fillStyle = sw.pressed ? '#3d6b66' : '#8a6a14';
      roundRect(ctx, p.x - unit * 0.26, p.y - unit * 0.26, unit * 0.52, unit * 0.52, 6);
      ctx.fill();
      ctx.strokeStyle = '#ffd76a';
      ctx.lineWidth = 2;
      roundRect(ctx, p.x - unit * 0.26, p.y - unit * 0.26, unit * 0.52, unit * 0.52, 6);
      ctx.stroke();
      ctx.fillStyle = sw.pressed ? '#9ff5e0' : '#ffd76a';
      ctx.beginPath();
      ctx.arc(p.x, p.y, unit * (sw.pressed ? 0.1 : 0.14 + 0.03 * Math.sin(game.time * 4)), 0, Math.PI * 2);
      ctx.fill();
      // Little vine glyph.
      ctx.strokeStyle = sw.pressed ? '#9ff5e0' : '#2f6b3e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x - unit * 0.16, p.y + unit * 0.16);
      ctx.quadraticCurveTo(p.x, p.y - unit * 0.2, p.x + unit * 0.16, p.y + unit * 0.14);
      ctx.stroke();
      ctx.restore();
    }
    // Start flag.
    const sp = proj.project(world.start.x + 0.5, world.start.y + 0.5);
    ctx.save();
    ctx.strokeStyle = '#e8e0c8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y + unit * 0.24);
    ctx.lineTo(sp.x, sp.y - unit * 0.3);
    ctx.stroke();
    ctx.fillStyle = '#4c9a58';
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y - unit * 0.3);
    ctx.lineTo(sp.x + unit * 0.3, sp.y - unit * 0.2);
    ctx.lineTo(sp.x, sp.y - unit * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawPickups(game, proj) {
    const { ctx } = this;
    const world = game.world;
    const { unit } = proj;
    for (const shard of world.shards) {
      if (shard.taken) continue;
      const bob = Math.sin(game.time * 2.6 + shard.bobPhase) * unit * 0.05;
      const p = proj.project(shard.x, shard.y);
      ctx.save();
      ctx.shadowColor = '#ffd76a';
      ctx.shadowBlur = 12;
      drawStar(ctx, p.x, p.y + bob, shard.value > 100 ? unit * 0.24 : unit * 0.18, shard.value > 100 ? '#fff3c4' : '#ffd76a');
      ctx.restore();
    }
    for (const key of world.keys) {
      if (key.taken) continue;
      const bob = Math.sin(game.time * 2.2 + key.bobPhase) * unit * 0.06;
      const p = proj.project(key.x, key.y);
      ctx.save();
      ctx.translate(p.x, p.y + bob);
      ctx.rotate(-0.6 + Math.sin(game.time * 1.8 + key.bobPhase) * 0.16);
      ctx.shadowColor = '#ffd76a';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#ffd76a';
      ctx.fillStyle = '#ffd76a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(-unit * 0.14, 0, unit * 0.13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-unit * 0.03, 0);
      ctx.lineTo(unit * 0.3, 0);
      ctx.stroke();
      ctx.fillRect(unit * 0.18, 0, 4, unit * 0.13);
      ctx.fillRect(unit * 0.28, 0, 4, unit * 0.17);
      ctx.restore();
    }
    // Clockwork relics on little brass pedestals, glyph glowing.
    for (const relic of world.relics ?? []) {
      if (relic.taken) continue;
      const def = relicById(relic.relicId);
      const bob = Math.sin(game.time * 2.1 + relic.bobPhase) * unit * 0.06;
      const p = proj.project(relic.x, relic.y);
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + unit * 0.3, unit * 0.26, unit * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5a5148';
      ctx.beginPath();
      ctx.moveTo(p.x - unit * 0.2, p.y + unit * 0.3);
      ctx.lineTo(p.x - unit * 0.12, p.y + unit * 0.08);
      ctx.lineTo(p.x + unit * 0.12, p.y + unit * 0.08);
      ctx.lineTo(p.x + unit * 0.2, p.y + unit * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#c9a227';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // Rotating halo ring.
      ctx.save();
      ctx.translate(p.x, p.y - unit * 0.12 + bob);
      ctx.rotate(game.time * 1.4 + relic.bobPhase);
      ctx.strokeStyle = def.color;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, unit * 0.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.font = `${Math.round(unit * 0.44)}px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = def.color;
      ctx.shadowColor = def.color;
      ctx.shadowBlur = 16;
      ctx.fillText(def.glyph, p.x, p.y + bob);
      ctx.font = `bold ${Math.max(9, Math.round(unit * 0.19))}px ${SANS}`;
      ctx.fillStyle = '#fff3c4';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 4;
      ctx.fillText(def.name.toUpperCase(), p.x, p.y + unit * 0.52);
      ctx.restore();
    }
    for (const heart of world.hearts) {
      if (heart.taken) continue;
      const bob = Math.sin(game.time * 2.4 + heart.bobPhase) * unit * 0.05;
      const p = proj.project(heart.x, heart.y);
      ctx.save();
      ctx.shadowColor = '#ff8aa5';
      ctx.shadowBlur = 14;
      drawHeart(ctx, p.x, p.y + bob, unit * 0.22, '#ff6b8a');
      ctx.restore();
    }
  }

  drawGate(game, proj) {
    const { ctx } = this;
    const world = game.world;
    const { unit } = proj;
    const p = proj.project(world.gate.x, world.gate.y);
    const locked = game.run.keysHeld < world.keys.length;
    ctx.save();
    // Stone dais.
    ctx.fillStyle = 'rgba(230, 220, 190, 0.28)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + unit * 0.3, unit * 0.44, unit * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    // Arch pillars and lintel.
    ctx.fillStyle = '#5a5148';
    ctx.fillRect(p.x - unit * 0.42, p.y - unit * 0.44, unit * 0.16, unit * 0.78);
    ctx.fillRect(p.x + unit * 0.26, p.y - unit * 0.44, unit * 0.16, unit * 0.78);
    ctx.fillStyle = '#6d6357';
    roundRect(ctx, p.x - unit * 0.48, p.y - unit * 0.56, unit * 0.96, unit * 0.18, 5);
    ctx.fill();
    // Heraldic banners hanging from the lintel, swaying in the dusk.
    for (const side of [-1, 1]) {
      const bx = p.x + side * unit * 0.34;
      const sway = Math.sin(game.time * 2.2 + side) * 3;
      ctx.fillStyle = locked ? '#7a2e3a' : '#1d5a54';
      ctx.beginPath();
      ctx.moveTo(bx - 7, p.y - unit * 0.4);
      ctx.lineTo(bx + 7, p.y - unit * 0.4);
      ctx.lineTo(bx + 7 + sway, p.y + unit * 0.08);
      ctx.lineTo(bx + sway, p.y - unit * 0.02);
      ctx.lineTo(bx - 7 + sway, p.y + unit * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#c9a227';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      drawStar(ctx, bx + sway * 0.5, p.y - unit * 0.24, 4.4, '#ffd76a');
    }
    // Sunburst rays when the gate stands open.
    if (!locked) {
      ctx.save();
      ctx.translate(p.x, p.y - unit * 0.1);
      ctx.rotate(game.time * 0.35);
      ctx.fillStyle = 'rgba(255, 220, 130, 0.16)';
      for (let ray = 0; ray < 8; ray++) {
        ctx.rotate(Math.PI / 4);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(unit * 0.95, -unit * 0.09);
        ctx.lineTo(unit * 0.95, unit * 0.09);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    // Gilded bars / open glow.
    if (locked) {
      ctx.strokeStyle = '#c9a227';
      ctx.lineWidth = 3.4;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(p.x + i * unit * 0.13, p.y - unit * 0.38);
        ctx.lineTo(p.x + i * unit * 0.13, p.y + unit * 0.32);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(p.x - unit * 0.3, p.y - unit * 0.05);
      ctx.lineTo(p.x + unit * 0.3, p.y - unit * 0.05);
      ctx.stroke();
      // Padlock.
      ctx.fillStyle = '#ffd76a';
      roundRect(ctx, p.x - 8, p.y - 2, 16, 14, 3);
      ctx.fill();
      ctx.strokeStyle = '#8a6a14';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 3, 6, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#5a4308';
      ctx.beginPath();
      ctx.arc(p.x, p.y + 5, 2.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, unit * 0.55);
      glow.addColorStop(0, 'rgba(255, 240, 190, 0.95)');
      glow.addColorStop(1, 'rgba(255, 200, 90, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(p.x - unit * 0.6, p.y - unit * 0.6, unit * 1.2, unit * 1.2);
    }
    // Keyhole pips showing locks remaining.
    for (let i = 0; i < world.keys.length; i++) {
      ctx.fillStyle = i < game.run.keysHeld ? '#ffd76a' : 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.arc(p.x + (i - (world.keys.length - 1) / 2) * 16, p.y - unit * 0.68, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    // EXIT sign.
    ctx.font = `bold ${Math.max(11, unit * 0.26)}px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9a3';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 4;
    ctx.fillText(locked ? 'LOCKED GATE' : 'EXIT', p.x, p.y + unit * 0.66);
    ctx.restore();
  }

  drawWalls(game, proj) {
    const { ctx } = this;
    const world = game.world;
    const biome = world.biome;
    const { unit } = proj;
    const { x0, x1, y0, y1 } = this.visibleCells(game, proj);
    const segments = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const cell = world.cells[y][x];
        if (cell.walls.n) segments.push({ x, y, wall: 'n' });
        if (cell.walls.w) segments.push({ x, y, wall: 'w' });
        if (x === world.cols - 1 && cell.walls.e) segments.push({ x: x + 1, y, wall: 'w' });
        if (y === world.rows - 1 && cell.walls.s) segments.push({ x, y: y + 1, wall: 'n' });
      }
    }
    // Soft shadow pass first.
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = unit * 0.34;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const seg of segments) {
      const a = seg.wall === 'n' ? proj.project(seg.x, seg.y) : proj.project(seg.x, seg.y);
      const b = seg.wall === 'n' ? proj.project(seg.x + 1, seg.y) : proj.project(seg.x, seg.y + 1);
      ctx.moveTo(a.x + 3, a.y + 5);
      ctx.lineTo(b.x + 3, b.y + 5);
    }
    ctx.stroke();
    ctx.restore();

    for (const seg of segments) {
      this.drawWallSegment(game, proj, seg);
    }
    // One-way vine arrows on open passages.
    for (const oneWay of world.oneWays.values()) {
      const from = oneWay.allowedFrom;
      const to = from === oneWay.cell ? oneWay.nextCell : oneWay.cell;
      const mid = proj.project((from.x + to.x) / 2 + 0.5, (from.y + to.y) / 2 + 0.5);
      if (mid.x < -40 || mid.x > VIEW_W + 40 || mid.y < -40 || mid.y > STAGE_H + 40) continue;
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      ctx.save();
      ctx.translate(mid.x, mid.y);
      ctx.rotate(angle);
      ctx.fillStyle = 'rgba(140, 230, 160, 0.85)';
      ctx.strokeStyle = 'rgba(20, 60, 30, 0.9)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(unit * 0.2, 0);
      ctx.lineTo(-unit * 0.08, -unit * 0.16);
      ctx.lineTo(-unit * 0.02, 0);
      ctx.lineTo(-unit * 0.08, unit * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Vine tendrils across the passage.
      ctx.strokeStyle = 'rgba(76, 154, 88, 0.75)';
      ctx.lineWidth = 2;
      for (const off of [-0.14, 0, 0.14]) {
        ctx.beginPath();
        ctx.moveTo(off * unit, -unit * 0.3);
        ctx.quadraticCurveTo(off * unit + 5, 0, off * unit, unit * 0.3);
        ctx.stroke();
      }
      ctx.restore();
    }
    void biome;
  }

  drawWallSegment(game, proj, seg) {
    const { ctx } = this;
    const world = game.world;
    const biome = world.biome;
    const { unit } = proj;
    const key = `${seg.x},${seg.y},${seg.wall}`;
    const vineGate = world.vineGates.get(key);
    const breakable = world.breakables.get(key);
    const a = proj.project(seg.x, seg.y);
    const b = seg.wall === 'n' ? proj.project(seg.x + 1, seg.y) : proj.project(seg.x, seg.y + 1);
    const thickness = unit * 0.3;
    ctx.save();
    ctx.lineCap = 'round';

    if (vineGate && !vineGate.open) {
      // Closed vine gate: woven green bars with a brass lock plate.
      ctx.strokeStyle = '#2f6b3e';
      ctx.lineWidth = thickness * 0.8;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = '#4c9a58';
      ctx.lineWidth = 3;
      const steps = 6;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const px = lerp(a.x, b.x, t);
        const py = lerp(a.y, b.y, t);
        const sway = Math.sin(game.time * 2 + i * 1.7) * 3;
        ctx.beginPath();
        if (seg.wall === 'n') { ctx.moveTo(px + sway, py - thickness * 0.55); ctx.lineTo(px - sway, py + thickness * 0.55); }
        else { ctx.moveTo(px - thickness * 0.55, py + sway); ctx.lineTo(px + thickness * 0.55, py - sway); }
        ctx.stroke();
      }
      ctx.fillStyle = '#c9a227';
      ctx.beginPath();
      ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (biome.wallStyle === 'hedge') {
      ctx.strokeStyle = biome.wallBody;
      ctx.lineWidth = thickness;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      // Leafy blobs along the segment, deterministic per segment.
      const blobs = 5;
      for (let i = 0; i < blobs; i++) {
        const t = (i + 0.5) / blobs;
        const px = lerp(a.x, b.x, t) + (cellHash(seg.x, seg.y, 200 + i) - 0.5) * 6;
        const py = lerp(a.y, b.y, t) + (cellHash(seg.x, seg.y, 220 + i) - 0.5) * 6;
        const r = thickness * (0.52 + cellHash(seg.x, seg.y, 240 + i) * 0.22);
        ctx.fillStyle = i % 2 ? biome.wallLeaf : biome.wallBody;
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = biome.wallLeafLight;
        ctx.globalAlpha = 0.55;
        ctx.beginPath(); ctx.arc(px - r * 0.3, py - r * 0.35, r * 0.45, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
      // Brass trim wire along the top.
      ctx.strokeStyle = 'rgba(201, 162, 39, 0.75)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - thickness * 0.32);
      ctx.lineTo(b.x, b.y - (seg.wall === 'n' ? thickness * 0.32 : -thickness * 0.32) * (seg.wall === 'n' ? 1 : 0) - (seg.wall === 'w' ? 0 : 0));
      if (seg.wall === 'w') { ctx.moveTo(a.x - thickness * 0.32, a.y); ctx.lineTo(b.x - thickness * 0.32, b.y); }
      ctx.stroke();
    } else if (biome.wallStyle === 'stone') {
      ctx.strokeStyle = biome.wallBody;
      ctx.lineWidth = thickness;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      // Block joints + verdigris cap.
      ctx.strokeStyle = 'rgba(10, 20, 26, 0.6)';
      ctx.lineWidth = 2;
      for (let i = 1; i < 4; i++) {
        const t = i / 4;
        const px = lerp(a.x, b.x, t);
        const py = lerp(a.y, b.y, t);
        ctx.beginPath();
        if (seg.wall === 'n') { ctx.moveTo(px, py - thickness / 2); ctx.lineTo(px, py + thickness / 2); }
        else { ctx.moveTo(px - thickness / 2, py); ctx.lineTo(px + thickness / 2, py); }
        ctx.stroke();
      }
      ctx.strokeStyle = biome.wallLeafLight;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 3;
      ctx.beginPath();
      if (seg.wall === 'n') { ctx.moveTo(a.x, a.y - thickness / 2 + 2); ctx.lineTo(b.x, b.y - thickness / 2 + 2); }
      else { ctx.moveTo(a.x - thickness / 2 + 2, a.y); ctx.lineTo(b.x - thickness / 2 + 2, b.y); }
      ctx.stroke();
      ctx.globalAlpha = 1;
      // Hanging bell at some corners.
      if (cellHash(seg.x, seg.y, 260) > 0.86) {
        const px = (a.x + b.x) / 2;
        const py = (a.y + b.y) / 2;
        ctx.fillStyle = '#7fd4c1';
        ctx.beginPath();
        ctx.moveTo(px - 5, py + 6);
        ctx.quadraticCurveTo(px - 5, py - 6, px, py - 8);
        ctx.quadraticCurveTo(px + 5, py - 6, px + 5, py + 6);
        ctx.closePath();
        ctx.fill();
      }
    } else if (biome.wallStyle === 'glass') {
      // Smoked-glass panes in brass frames, ember glow inside.
      ctx.strokeStyle = 'rgba(255, 150, 70, 0.28)';
      ctx.lineWidth = thickness * 1.25;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = biome.wallBody;
      ctx.lineWidth = thickness * 0.72;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 210, 150, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (seg.wall === 'n') { ctx.moveTo(a.x, a.y - thickness * 0.2); ctx.lineTo(b.x, b.y - thickness * 0.2); }
      else { ctx.moveTo(a.x - thickness * 0.2, a.y); ctx.lineTo(b.x - thickness * 0.2, b.y); }
      ctx.stroke();
      ctx.strokeStyle = biome.wallTrim;
      ctx.lineWidth = 2.4;
      for (let i = 0; i <= 3; i++) {
        const t = i / 3;
        const px = lerp(a.x, b.x, t);
        const py = lerp(a.y, b.y, t);
        ctx.beginPath();
        if (seg.wall === 'n') { ctx.moveTo(px, py - thickness * 0.42); ctx.lineTo(px, py + thickness * 0.42); }
        else { ctx.moveTo(px - thickness * 0.42, py); ctx.lineTo(px + thickness * 0.42, py); }
        ctx.stroke();
      }
    } else {
      // Marble observatory walls with gold inlay and star studs.
      ctx.strokeStyle = biome.wallBody;
      ctx.lineWidth = thickness;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = biome.wallLeaf;
      ctx.lineWidth = thickness * 0.55;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = 'rgba(232, 228, 255, 0.85)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      if (seg.wall === 'n') { ctx.moveTo(a.x, a.y - thickness * 0.28); ctx.lineTo(b.x, b.y - thickness * 0.28); }
      else { ctx.moveTo(a.x - thickness * 0.28, a.y); ctx.lineTo(b.x - thickness * 0.28, b.y); }
      ctx.stroke();
      if (cellHash(seg.x, seg.y, 280) > 0.7) {
        drawStar(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2, 4.4, '#e8e4ff');
      }
    }

    // Lit top face: a bright ridge along the wall's upper edge gives
    // every segment a carved, three-dimensional read in screenshots.
    ctx.strokeStyle = biome.wallTop ?? biome.wallLeafLight;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = Math.max(2.4, thickness * 0.2);
    ctx.beginPath();
    if (seg.wall === 'n') { ctx.moveTo(a.x, a.y - thickness * 0.4); ctx.lineTo(b.x, b.y - thickness * 0.4); }
    else { ctx.moveTo(a.x - thickness * 0.4, a.y); ctx.lineTo(b.x - thickness * 0.4, b.y); }
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (breakable && !breakable.broken) {
      // Crack lines + a hint chevron: dash through me.
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ctx.strokeStyle = 'rgba(255, 240, 200, 0.95)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      let cx = mx - 8;
      let cy = my - 7;
      ctx.moveTo(cx, cy);
      for (let i = 0; i < 4; i++) {
        cx += 4.5;
        cy += (i % 2 ? -1 : 1) * 5;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(mx - 3, my + 9);
      ctx.lineTo(mx + 5, my + 3);
      ctx.lineTo(mx + 9, my + 11);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Dashed violet arc linking each portal pair once both ends are mapped. */
  drawPortalLinks(game, proj) {
    const { ctx } = this;
    const world = game.world;
    const drawn = new Set();
    for (const portal of world.portals) {
      if (drawn.has(portal.pairId)) continue;
      drawn.add(portal.pairId);
      const twin = world.portals.find((p) => p.pairId === portal.pairId && p !== portal);
      if (!twin) continue;
      if (!world.explored[portal.cell.y][portal.cell.x] || !world.explored[twin.cell.y][twin.cell.x]) continue;
      const a = proj.project(portal.x, portal.y);
      const b = proj.project(twin.x, twin.y);
      const mx = (a.x + b.x) / 2;
      const my = Math.min(a.y, b.y) - Math.hypot(b.x - a.x, b.y - a.y) * 0.16 - 26;
      ctx.save();
      ctx.strokeStyle = 'rgba(180, 140, 255, 0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 7]);
      ctx.lineDashOffset = -game.time * 30;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#d9c6ff';
      ctx.font = `bold 13px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 4;
      ctx.fillText(portal.glyph ?? '✦', mx, my + 14);
      ctx.restore();
    }
  }

  /** Coloured light pools around gate, keys, relics and portals. */
  drawPointLights(game, proj) {
    const { ctx } = this;
    const world = game.world;
    const pools = [
      { x: world.gate.x, y: world.gate.y, color: '255, 215, 106', r: 2.1 },
      ...world.keys.filter((k) => !k.taken).map((k) => ({ x: k.x, y: k.y, color: '255, 215, 106', r: 1.25 })),
      ...(world.relics ?? []).filter((r) => !r.taken).map((r) => ({ x: r.x, y: r.y, color: '190, 160, 255', r: 1.45 })),
      ...world.portals.map((p) => ({ x: p.x, y: p.y, color: '160, 120, 255', r: 1.3 })),
    ];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pool of pools) {
      const p = proj.project(pool.x, pool.y);
      const radius = proj.unit * pool.r * (1 + 0.07 * Math.sin(game.time * 3 + pool.x));
      const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, radius);
      glow.addColorStop(0, `rgba(${pool.color}, 0.30)`);
      glow.addColorStop(1, `rgba(${pool.color}, 0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
    }
    ctx.restore();
  }

  /** Finials on wall junctions: brass balls, bells, flames or orbs. */
  drawWallFinials(game, proj) {
    const { ctx } = this;
    const world = game.world;
    const biome = world.biome;
    const { x0, x1, y0, y1 } = this.visibleCells(game, proj);
    for (let y = y0; y <= y1 + 1; y++) {
      for (let x = x0; x <= x1 + 1; x++) {
        // A junction worth crowning: walls running both ways from here.
        const cell = world.cells[clamp(y, 0, world.rows - 1)][clamp(x, 0, world.cols - 1)];
        const east = x < world.cols && cell.walls.n;
        const south = y < world.rows && cell.walls.w;
        if (!east || !south) continue;
        if (cellHash(x, y, 313) < 0.55) continue;
        const p = proj.project(x, y);
        ctx.save();
        if (biome.finial === 'flame') {
          const flicker = 1 + 0.22 * Math.sin(game.time * 9 + x * 2 + y);
          ctx.shadowColor = '#ffb35c';
          ctx.shadowBlur = 14;
          ctx.fillStyle = '#ffcf7a';
          ctx.beginPath();
          ctx.ellipse(p.x, p.y - 9 * flicker, 4.6, 8.5 * flicker, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ff8a3a';
          ctx.beginPath();
          ctx.ellipse(p.x, p.y - 6 * flicker, 2.6, 5 * flicker, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (biome.finial === 'bell') {
          ctx.fillStyle = '#7fd4c1';
          ctx.strokeStyle = 'rgba(10,30,34,0.8)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(p.x - 6, p.y + 3);
          ctx.quadraticCurveTo(p.x - 6, p.y - 9, p.x, p.y - 11);
          ctx.quadraticCurveTo(p.x + 6, p.y - 9, p.x + 6, p.y + 3);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#e8fff8';
          ctx.beginPath();
          ctx.arc(p.x, p.y + 5, 2.2, 0, Math.PI * 2);
          ctx.fill();
        } else if (biome.finial === 'orb') {
          ctx.shadowColor = '#cfd6ff';
          ctx.shadowBlur = 13;
          const orb = ctx.createRadialGradient(p.x - 2, p.y - 9, 1, p.x, p.y - 6, 8);
          orb.addColorStop(0, '#ffffff');
          orb.addColorStop(1, '#7a84d4');
          ctx.fillStyle = orb;
          ctx.beginPath();
          ctx.arc(p.x, p.y - 6, 6.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(232,228,255,0.8)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y - 6, 10, 3.4, -0.5, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          const ball = ctx.createRadialGradient(p.x - 2, p.y - 9, 1, p.x, p.y - 6, 8);
          ball.addColorStop(0, '#fff3c4');
          ball.addColorStop(0.6, '#c9a227');
          ball.addColorStop(1, '#6d5514');
          ctx.fillStyle = ball;
          ctx.beginPath();
          ctx.arc(p.x, p.y - 6, 6.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  drawSentinels(game, proj) {
    for (const sentinel of game.world.sentinels) {
      this.drawSentinelFigure(game, proj, sentinel, false);
    }
  }

  /** One brass owl; the Warden is the same bird, crowned and huge. */
  drawSentinelFigure(game, proj, sentinel, isWarden) {
    const { ctx } = this;
    const unit = proj.unit * (isWarden ? 1.55 : 1);
    {
      const p = proj.project(sentinel.x, sentinel.y);
      if (p.x < -90 || p.x > VIEW_W + 90 || p.y < -90 || p.y > STAGE_H + 90) return;
      const bob = Math.sin(game.time * 3 + sentinel.bobPhase) * 2.2;
      ctx.save();
      ctx.translate(p.x, p.y + bob);
      if (isWarden) {
        // Aura ring + crown: nobody mistakes the boss for a patrol.
        ctx.save();
        ctx.strokeStyle = `rgba(255, 90, 74, ${0.55 + 0.3 * Math.sin(game.time * 4)})`;
        ctx.lineWidth = 2.6;
        ctx.setLineDash([7, 6]);
        ctx.lineDashOffset = -game.time * 26;
        ctx.beginPath();
        ctx.ellipse(0, unit * 0.34 - bob, unit * 0.52, unit * 0.2, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      // Flapping brass wings.
      const flap = Math.sin(game.time * (sentinel.state === 'chase' ? 11 : 5) + sentinel.bobPhase) * 0.5;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * unit * 0.26, -unit * 0.05);
        ctx.rotate(side * (0.5 + flap * 0.45));
        ctx.fillStyle = isWarden ? '#8a5a1d' : '#a87f36';
        ctx.beginPath();
        ctx.ellipse(side * unit * 0.16, 0, unit * 0.2, unit * 0.09, side * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(74, 58, 12, 0.8)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }
      // Shadow.
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(0, unit * 0.3 - bob, unit * 0.26, unit * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      // Brass owl body.
      const bodyGrad = ctx.createRadialGradient(-6, -8, 4, 0, 0, unit * 0.42);
      bodyGrad.addColorStop(0, '#e8c96a');
      bodyGrad.addColorStop(0.6, '#b08a2e');
      bodyGrad.addColorStop(1, '#6d5514');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, unit * 0.3, unit * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4a3a0c';
      ctx.lineWidth = 2;
      ctx.stroke();
      // Belly gear.
      ctx.save();
      ctx.translate(0, unit * 0.1);
      ctx.rotate(game.time * (sentinel.state === 'chase' ? 5 : 1.6) + sentinel.bobPhase);
      ctx.fillStyle = '#8a6a14';
      for (let tooth = 0; tooth < 8; tooth++) {
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-2.4, -unit * 0.17, 4.8, unit * 0.09);
      }
      ctx.beginPath();
      ctx.arc(0, 0, unit * 0.11, 0, Math.PI * 2);
      ctx.fillStyle = '#c9a227';
      ctx.fill();
      ctx.restore();
      // Ear tufts / antennae.
      ctx.strokeStyle = '#8a6a14';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-unit * 0.16, -unit * 0.3);
      ctx.lineTo(-unit * 0.26, -unit * 0.46);
      ctx.moveTo(unit * 0.16, -unit * 0.3);
      ctx.lineTo(unit * 0.26, -unit * 0.46);
      ctx.stroke();
      // Eyes: amber patrol, red chase, spirals when stunned.
      const eyeY = -unit * 0.14;
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#2a2118';
        ctx.beginPath();
        ctx.arc(side * unit * 0.13, eyeY, unit * 0.1, 0, Math.PI * 2);
        ctx.fill();
        if (sentinel.state === 'stunned') {
          ctx.strokeStyle = '#ffd76a';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(side * unit * 0.13, eyeY, unit * 0.055, game.time * 6, game.time * 6 + 4.4);
          ctx.stroke();
        } else {
          ctx.fillStyle = sentinel.state === 'chase' ? '#ff4a3a' : '#ffb35c';
          ctx.shadowColor = ctx.fillStyle;
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.arc(
            side * unit * 0.13 + Math.cos(sentinel.facing) * 2.4,
            eyeY + Math.sin(sentinel.facing) * 2.4,
            unit * 0.045, 0, Math.PI * 2,
          );
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      }
      // Beak.
      ctx.fillStyle = '#6d5514';
      ctx.beginPath();
      ctx.moveTo(-4, -unit * 0.05);
      ctx.lineTo(4, -unit * 0.05);
      ctx.lineTo(0, unit * 0.03);
      ctx.closePath();
      ctx.fill();
      // Alert mark.
      if (sentinel.state === 'chase' || sentinel.alert > 0.55) {
        ctx.font = `bold ${unit * 0.42}px ${SERIF}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = sentinel.state === 'chase' ? '#ff5a4a' : '#ffd76a';
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 4;
        ctx.fillText('!', 0, -unit * 0.52);
      }
      if (isWarden) {
        // Crown of three brass spikes with a ruby heart.
        ctx.save();
        ctx.translate(0, -unit * 0.42);
        ctx.fillStyle = '#ffd76a';
        ctx.strokeStyle = '#8a6a14';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-unit * 0.24, 0);
        ctx.lineTo(-unit * 0.24, -unit * 0.2);
        ctx.lineTo(-unit * 0.12, -unit * 0.06);
        ctx.lineTo(0, -unit * 0.28);
        ctx.lineTo(unit * 0.12, -unit * 0.06);
        ctx.lineTo(unit * 0.24, -unit * 0.2);
        ctx.lineTo(unit * 0.24, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ff4a5a';
        ctx.shadowColor = '#ff4a5a';
        ctx.shadowBlur = 9;
        ctx.beginPath();
        ctx.arc(0, -unit * 0.05, unit * 0.055, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        // HP pips: three dash strikes to banish.
        for (let i = 0; i < sentinel.hpMax; i++) {
          ctx.fillStyle = i < sentinel.hp ? '#ff5a4a' : 'rgba(255,255,255,0.22)';
          ctx.beginPath();
          ctx.arc((i - (sentinel.hpMax - 1) / 2) * unit * 0.2, -unit * 0.82, unit * 0.065, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.font = `bold ${Math.round(unit * 0.17)}px ${SANS}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffb3a3';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 4;
        ctx.fillText('♜ WARDEN', 0, -unit * 0.94);
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }
  }

  drawPlayer(game, proj) {
    const { ctx } = this;
    const { unit } = proj;
    const player = game.player;
    const p = proj.project(player.x, player.y);
    const moving = player.speedNow > 0.2;
    const bob = moving && !game.settings.reduceMotion
      ? Math.abs(Math.sin(game.time * (player.sprinting ? 13 : 9))) * 3
      : Math.sin(game.time * 2) * 1.2;
    ctx.save();
    ctx.translate(p.x, p.y);
    if (player.invulnerable > 0 && Math.floor(game.time * 14) % 2 === 0) ctx.globalAlpha = 0.45;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(0, unit * 0.32, unit * 0.24, unit * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    // Lantern light cone sweeping ahead of the gardener.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cone = ctx.createRadialGradient(0, 0, 4, 0, 0, unit * 2.6);
    cone.addColorStop(0, 'rgba(255, 220, 140, 0.20)');
    cone.addColorStop(1, 'rgba(255, 220, 140, 0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, unit * 2.6, player.facing - 0.62, player.facing + 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.translate(0, -bob);
    // Cloak: deep teal with gold hem, flaring with motion.
    const flare = clamp(player.speedNow / 6, 0, 1) * unit * 0.08;
    ctx.fillStyle = '#1d5a54';
    ctx.beginPath();
    ctx.moveTo(0, -unit * 0.34);
    ctx.quadraticCurveTo(unit * 0.3 + flare, -unit * 0.05, unit * 0.26 + flare, unit * 0.3);
    ctx.quadraticCurveTo(0, unit * 0.38, -unit * 0.26 - flare, unit * 0.3);
    ctx.quadraticCurveTo(-unit * 0.3 - flare, -unit * 0.05, 0, -unit * 0.34);
    ctx.fill();
    ctx.strokeStyle = '#c9a227';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-unit * 0.26 - flare, unit * 0.3);
    ctx.quadraticCurveTo(0, unit * 0.38, unit * 0.26 + flare, unit * 0.3);
    ctx.stroke();
    // Scarf in the facing direction.
    ctx.strokeStyle = '#e86a8a';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -unit * 0.22);
    ctx.quadraticCurveTo(
      -Math.cos(player.facing) * unit * 0.24,
      -unit * 0.16 - Math.sin(player.facing) * unit * 0.1 + Math.sin(game.time * 6) * 2,
      -Math.cos(player.facing) * unit * 0.4,
      -unit * 0.08 - Math.sin(player.facing) * unit * 0.14,
    );
    ctx.stroke();
    // Head + gardener hat.
    ctx.fillStyle = '#f2c9a0';
    ctx.beginPath();
    ctx.arc(0, -unit * 0.3, unit * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8a6a2e';
    ctx.beginPath();
    ctx.ellipse(0, -unit * 0.4, unit * 0.27, unit * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a87f36';
    ctx.beginPath();
    ctx.ellipse(0, -unit * 0.46, unit * 0.16, unit * 0.11, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#2f6b3e';
    ctx.fillRect(-unit * 0.16, -unit * 0.47, unit * 0.32, 4);
    // Eyes toward facing.
    ctx.fillStyle = '#2a2118';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(
        side * unit * 0.06 + Math.cos(player.facing) * 2.6,
        -unit * 0.3 + Math.sin(player.facing) * 2.6,
        1.9, 0, Math.PI * 2,
      );
      ctx.fill();
    }
    // Lantern in hand, swinging.
    const swing = Math.sin(game.time * (moving ? 7 : 2.4)) * 0.35;
    const lx = Math.cos(player.facing + 0.7) * unit * 0.34;
    const ly = -unit * 0.02 + Math.sin(player.facing + 0.7) * unit * 0.16 + swing * 4;
    ctx.strokeStyle = '#5a4308';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(unit * 0.14, -unit * 0.08);
    ctx.lineTo(lx, ly - unit * 0.14);
    ctx.stroke();
    ctx.save();
    ctx.shadowColor = '#ffd76a';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#3a2c10';
    roundRect(ctx, lx - 7, ly - unit * 0.14, 14, 18, 3);
    ctx.fill();
    ctx.fillStyle = '#ffe9a3';
    roundRect(ctx, lx - 4.5, ly - unit * 0.14 + 3, 9, 12, 2);
    ctx.fill();
    ctx.restore();
    // Snare chains while rooted.
    if ((player.snared ?? 0) > 0) {
      ctx.strokeStyle = '#ffb35c';
      ctx.lineWidth = 3;
      for (const off of [-0.16, 0, 0.16]) {
        ctx.beginPath();
        ctx.moveTo(off * unit - 6, unit * 0.34);
        ctx.quadraticCurveTo(off * unit, unit * 0.1, off * unit + 6, unit * 0.34);
        ctx.stroke();
      }
      ctx.font = `bold ${Math.round(unit * 0.3)}px ${SANS}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffb35c';
      ctx.fillText('⚠', 0, -unit * 0.72);
    }
    ctx.restore();
  }

  drawFog(game, proj, fogScale = 1) {
    const { ctx } = this;
    const world = game.world;
    const { unit } = proj;
    const { x0, x1, y0, y1 } = this.visibleCells(game, proj);
    const light = game.lightRadius ? game.lightRadius() : game.difficulty.lightRadius;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - game.player.x, y + 0.5 - game.player.y);
        let alpha;
        if (d <= light * 0.62) alpha = 0;
        else if (d <= light) alpha = ((d - light * 0.62) / (light * 0.38)) * 0.45;
        else alpha = world.explored[y][x] ? 0.55 : 0.87;
        alpha *= fogScale;
        if (alpha <= 0.01) continue;
        const p = proj.project(x, y);
        ctx.fillStyle = `rgba(7, 12, 18, ${alpha})`;
        ctx.fillRect(p.x - 0.5, p.y - 0.5, unit + 1, unit + 1);
      }
    }
  }

  drawLanternGlow(game, proj) {
    const { ctx } = this;
    const p = proj.project(game.player.x, game.player.y);
    const radius = proj.unit * (game.lightRadius ? game.lightRadius() : game.difficulty.lightRadius) * 0.95;
    const glow = ctx.createRadialGradient(p.x, p.y, 8, p.x, p.y, radius);
    glow.addColorStop(0, 'rgba(255, 214, 130, 0.30)');
    glow.addColorStop(0.55, 'rgba(255, 190, 90, 0.12)');
    glow.addColorStop(1, 'rgba(255, 190, 90, 0)');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
    ctx.restore();
  }

  drawGateBeacon(game, proj) {
    const { ctx } = this;
    const world = game.world;
    const p = proj.project(world.gate.x, world.gate.y);
    // Vertical light pillar, visible through fog: the way out, marked.
    const pulse = 0.6 + 0.4 * Math.sin(game.time * 2.6);
    ctx.save();
    const pillar = ctx.createLinearGradient(0, p.y - 190, 0, p.y);
    pillar.addColorStop(0, 'rgba(255, 215, 106, 0)');
    pillar.addColorStop(1, `rgba(255, 215, 106, ${0.34 * pulse})`);
    ctx.fillStyle = pillar;
    ctx.fillRect(p.x - 9, p.y - 190, 18, 190);
    ctx.shadowColor = '#ffd76a';
    ctx.shadowBlur = 16;
    drawStar(ctx, p.x, p.y - proj.unit * 1.05 + Math.sin(game.time * 2.6) * 4, 11, '#ffe9a3');
    ctx.restore();
    // Edge arrow when the gate is off-screen.
    if (p.x < 30 || p.x > VIEW_W - 30 || p.y < 30 || p.y > STAGE_H - 30) {
      const cx = clamp(p.x, 44, VIEW_W - 44);
      const cy = clamp(p.y, 44, STAGE_H - 44);
      const angle = Math.atan2(p.y - cy, p.x - cx);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = 'rgba(20, 26, 20, 0.75)';
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffd76a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-6, -8);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.font = `bold 11px ${SANS}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe9a3';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 4;
      ctx.fillText('EXIT', cx, cy + 32);
      ctx.restore();
    }
  }

  drawWalkPath(game, proj) {
    if (!game.walkPath?.length) return;
    const { ctx } = this;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 233, 163, 0.85)';
    const points = [{ x: game.player.x, y: game.player.y }, ...game.walkPath];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const dots = Math.max(1, Math.floor(dist * 2.4));
      for (let d = 1; d <= dots; d++) {
        const t = d / (dots + 0.5);
        const p = proj.project(lerp(a.x, b.x, t), lerp(a.y, b.y, t));
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const goal = proj.project(game.walkPath[game.walkPath.length - 1].x, game.walkPath[game.walkPath.length - 1].y);
    ctx.strokeStyle = '#ffd76a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(goal.x, goal.y, 9 + Math.sin(game.time * 5) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  drawMarkers(game, proj) {
    const { ctx } = this;
    for (const marker of game.world.markers) {
      const p = proj.project(marker.x, marker.y);
      ctx.save();
      ctx.strokeStyle = '#e8e0c8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + 10);
      ctx.lineTo(p.x, p.y - 16);
      ctx.stroke();
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 16);
      ctx.lineTo(p.x + 15, p.y - 11);
      ctx.lineTo(p.x, p.y - 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  drawHover(game, proj) {
    if (!game.hoverText || game.state !== 'playing') return;
    const { ctx } = this;
    const { x, y } = game.mousePos;
    if (x > VIEW_W) return;
    ctx.save();
    ctx.font = `12px ${SANS}`;
    const w = ctx.measureText(game.hoverText).width + 18;
    const bx = clamp(x + 14, 6, VIEW_W - w - 6);
    const by = clamp(y + 16, 6, STAGE_H - 34);
    ctx.fillStyle = 'rgba(10, 16, 20, 0.92)';
    roundRect(ctx, bx, by, w, 26, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.7)';
    ctx.stroke();
    ctx.fillStyle = '#f2e6c8';
    ctx.textAlign = 'left';
    ctx.fillText(game.hoverText, bx + 9, by + 17);
    ctx.restore();
    void proj;
  }

  drawBanner(game) {
    const { ctx } = this;
    const alpha = clamp(game.banner.timer, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `italic 600 21px ${SERIF}`;
    const w = ctx.measureText(game.banner.text).width + 44;
    const x = (VIEW_W - w) / 2;
    ctx.fillStyle = 'rgba(10, 16, 20, 0.82)';
    roundRect(ctx, x, 16, w, 40, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.8)';
    ctx.lineWidth = 1.6;
    roundRect(ctx, x, 16, w, 40, 10);
    ctx.stroke();
    ctx.fillStyle = '#ffe9a3';
    ctx.textAlign = 'center';
    ctx.fillText(game.banner.text, VIEW_W / 2, 43);
    ctx.restore();
  }

  // ---- sidebar HUD ---------------------------------------------------------
  drawSidebar(game) {
    const { ctx } = this;
    const world = game.world;
    const run = game.run;
    const x = SIDEBAR_X;
    const panel = ctx.createLinearGradient(x, 0, STAGE_W, 0);
    panel.addColorStop(0, '#14201c');
    panel.addColorStop(1, '#0c1512');
    ctx.fillStyle = panel;
    ctx.fillRect(x, 0, SIDEBAR_W, STAGE_H);
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 1, 0);
    ctx.lineTo(x + 1, STAGE_H);
    ctx.stroke();

    const pad = x + 16;
    const innerW = SIDEBAR_W - 32;
    let y = 30;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd76a';
    ctx.font = `bold 15px ${SERIF}`;
    ctx.fillText('THE GILDED HEDGE', pad, y);
    y += 19;
    ctx.fillStyle = '#f2e6c8';
    ctx.font = `bold 17px ${SERIF}`;
    ctx.fillText(fitText(ctx, `${depthLabel(game)} · ${world.levelDef.name}`, innerW), pad, y);
    y += 16;
    ctx.fillStyle = 'rgba(242, 230, 200, 0.72)';
    ctx.font = `italic 11.5px ${SERIF}`;
    ctx.fillText(fitText(ctx, `${world.biome.name} — ${world.biome.epithet}`, innerW), pad, y);
    y += 15;
    ctx.fillStyle = '#9fd49a';
    ctx.font = `11px ${SANS}`;
    ctx.fillText(fitText(ctx, `Objective: ${world.levelDef.objective}`, innerW), pad, y);
    y += 10;

    // Timer + steps: the run, timed and counted.
    y += 14;
    ctx.fillStyle = 'rgba(242,230,200,0.65)';
    ctx.font = `bold 10px ${SANS}`;
    ctx.fillText('TIME', pad, y);
    ctx.fillText('PAR', pad + 128, y);
    ctx.fillText('STEPS', pad + 196, y);
    y += 27;
    ctx.fillStyle = run.seconds > world.levelDef.parSeconds ? '#ffb35c' : '#fff8e6';
    ctx.font = `bold 27px ${SANS}`;
    ctx.fillText(formatClock(run.seconds), pad, y);
    ctx.fillStyle = 'rgba(242,230,200,0.85)';
    ctx.font = `bold 19px ${SANS}`;
    ctx.fillText(formatPar(world.levelDef.parSeconds), pad + 128, y);
    ctx.fillStyle = '#fff8e6';
    ctx.font = `bold 22px ${SANS}`;
    ctx.fillText(String(run.steps), pad + 196, y);
    y += 8;
    divider(ctx, pad, y, innerW);
    y += 20;

    // Hearts, keys, shards, score.
    for (let i = 0; i < game.player.heartsMax; i++) {
      drawHeart(ctx, pad + 10 + i * 24, y - 5, 9, i < game.player.hearts ? '#ff6b8a' : 'rgba(255,255,255,0.16)');
    }
    ctx.fillStyle = '#f2e6c8';
    ctx.font = `bold 13px ${SANS}`;
    const shardText = `★ ${run.shards}/${world.shards.length}`;
    ctx.fillText(shardText, pad + 138, y);
    // Key pips.
    for (let i = 0; i < Math.max(1, world.keys.length); i++) {
      const kx = pad + 208 + i * 22;
      ctx.save();
      ctx.translate(kx, y - 5);
      ctx.rotate(-0.6);
      ctx.strokeStyle = i < run.keysHeld ? '#ffd76a' : 'rgba(255,255,255,0.25)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(-5, 0, 4.6, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-1, 0); ctx.lineTo(9, 0); ctx.stroke();
      ctx.fillRect(5, 0, 2.6, 5);
      ctx.restore();
    }
    y += 18;
    ctx.fillStyle = 'rgba(242,230,200,0.85)';
    ctx.font = `12px ${SANS}`;
    ctx.fillText(`Score ${run.score.toLocaleString('en-US')}`, pad, y);
    if (run.combo > 1) {
      ctx.fillStyle = '#ffd76a';
      ctx.fillText(`Combo ×${run.combo}`, pad + 118, y);
    }
    ctx.fillStyle = 'rgba(242,230,200,0.85)';
    ctx.fillText(`Mapped ${exploredPercent(world)}%`, pad + 196, y);
    y += 16;
    // Stamina bar.
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, pad, y - 9, innerW, 9, 4);
    ctx.fill();
    const staminaFrac = clamp(game.player.stamina / 100, 0, 1);
    ctx.fillStyle = staminaFrac > 0.3 ? '#7fd49a' : '#ffb35c';
    if (staminaFrac > 0.02) {
      roundRect(ctx, pad, y - 9, innerW * staminaFrac, 9, 4);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(242,230,200,0.6)';
    ctx.font = `9px ${SANS}`;
    ctx.fillText('STAMINA · SHIFT SPRINT · SPACE DASH', pad, y + 11);
    y += 22;

    // Minimap: fills as you go.
    ctx.fillStyle = 'rgba(242,230,200,0.65)';
    ctx.font = `bold 10px ${SANS}`;
    ctx.fillText('MAP — FILLS AS YOU EXPLORE', pad, y);
    ctx.fillStyle = '#ffd76a';
    ctx.textAlign = 'right';
    ctx.fillText(`EXIT ${gateBearing(world, game.player)}`, pad + innerW, y);
    ctx.textAlign = 'left';
    y += 8;
    const mapH = 102;
    drawMinimap(ctx, world, game.player, { x: pad, y, w: innerW, h: mapH }, { time: game.time });
    y += mapH + 14;

    // Relics held this run + Warden status: the v2 systems, on show.
    ctx.fillStyle = 'rgba(242,230,200,0.65)';
    ctx.font = `bold 10px ${SANS}`;
    ctx.fillText('RELICS', pad, y);
    if (world.warden) {
      ctx.textAlign = 'right';
      ctx.fillStyle = world.warden.banished ? '#9fd49a' : '#ff9a8a';
      ctx.fillText(world.warden.banished ? '♜ WARDEN BANISHED' : `♜ WARDEN ${'♥'.repeat(world.warden.hp)}${'·'.repeat(world.warden.hpMax - world.warden.hp)}`, pad + innerW, y);
      ctx.textAlign = 'left';
    }
    y += 8;
    const held = game.run.relicsHeld ?? [];
    if (!held.length) {
      ctx.fillStyle = 'rgba(242,230,200,0.5)';
      ctx.font = `italic 11px ${SERIF}`;
      ctx.fillText((world.relics ?? []).length ? 'A relic sleeps in a dead end…' : 'No relic in this depth', pad, y + 14);
      y += 24;
    } else {
      held.forEach((id, i) => {
        const def = relicById(id);
        const rx = pad + i * 62;
        ctx.save();
        ctx.fillStyle = 'rgba(201,162,39,0.16)';
        roundRect(ctx, rx, y, 56, 30, 7);
        ctx.fill();
        ctx.strokeStyle = def.color;
        ctx.lineWidth = 1.4;
        roundRect(ctx, rx, y, 56, 30, 7);
        ctx.stroke();
        ctx.font = `17px ${SERIF}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = def.color;
        ctx.shadowColor = def.color;
        ctx.shadowBlur = 8;
        ctx.fillText(def.glyph, rx + 28, y + 21);
        ctx.restore();
      });
      ctx.fillStyle = 'rgba(242,230,200,0.85)';
      ctx.font = `10.5px ${SANS}`;
      ctx.fillText(fitText(ctx, held.map((id) => relicById(id).name).join(' · '), innerW), pad, y + 44);
      y += 54;
    }

    // Legend + seed + controls footer.
    ctx.font = `10.5px ${SANS}`;
    const legend = [
      ['#fff8e6', 'you'], ['#ffd76a', 'exit / key'], ['#ffe9a3', 'shard'],
      ['#e08a5a', 'sentinel'], ['#b48cff', 'portal'],
    ];
    let lx = pad;
    for (const [color, label] of legend) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(lx + 4, y - 3.5, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(242,230,200,0.8)';
      ctx.fillText(label, lx + 11, y);
      lx += 11 + ctx.measureText(label).width + 12;
      if (lx > pad + innerW - 60) { lx = pad; y += 15; }
    }
    y += 17;
    ctx.fillStyle = 'rgba(242,230,200,0.62)';
    ctx.font = `10.5px ${SANS}`;
    ctx.fillText(fitText(ctx, `Seed ${game.seedLabel} · ${world.mazeStats.algorithm} · ${world.cols}×${world.rows}`, innerW), pad, y);
    y += 15;
    ctx.fillText(`WASD move · Click walk · M map · H help`, pad, y);
    y += 14;
    ctx.fillText(`${game.difficulty.label} · ${game.settings.sound ? 'Sound on' : 'Muted'} (0) · P pause`, pad, y);
  }

  // ---- screens -------------------------------------------------------------
  panel(x, y, w, h, alpha = 0.9) {
    const { ctx } = this;
    ctx.save();
    ctx.fillStyle = `rgba(9, 15, 18, ${alpha})`;
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.85)';
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, 16);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.3)';
    ctx.lineWidth = 1;
    roundRect(ctx, x + 6, y + 6, w - 12, h - 12, 12);
    ctx.stroke();
    ctx.restore();
  }

  drawTitle(game) {
    const { ctx } = this;
    // Poster left, mode menu right, biome strip along the bottom.
    ctx.save();
    // Ornamental double frame with corner flourishes.
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, STAGE_W - 36, STAGE_H - 36);
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(26, 26, STAGE_W - 52, STAGE_H - 52);
    for (const [cx, cy] of [[18, 18], [STAGE_W - 18, 18], [18, STAGE_H - 18], [STAGE_W - 18, STAGE_H - 18]]) {
      drawStar(ctx, cx, cy, 9, '#ffd76a');
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 215, 106, 0.95)';
    ctx.font = `bold 14px ${SANS}`;
    ctx.fillText('A  C L O C K W O R K   B O T A N I C A L   L A B Y R I N T H', 56, 70);
    // Gilded gradient title with a soft drop shadow.
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 5;
    const gold = ctx.createLinearGradient(0, 84, 0, 196);
    gold.addColorStop(0, '#fff8dc');
    gold.addColorStop(0.45, '#ffd76a');
    gold.addColorStop(0.75, '#c9a227');
    gold.addColorStop(1, '#ffe9a3');
    ctx.fillStyle = gold;
    ctx.font = `bold 68px ${SERIF}`;
    ctx.fillText('The Gilded', 52, 140);
    ctx.fillText('Hedge', 52, 206);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    // Flourish rule under the title.
    ctx.strokeStyle = '#c9a227';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(56, 224);
    ctx.lineTo(250, 224);
    ctx.moveTo(286, 224);
    ctx.lineTo(480, 224);
    ctx.stroke();
    drawStar(ctx, 268, 224, 8, '#ffd76a');
    ctx.fillStyle = 'rgba(242, 230, 200, 0.94)';
    ctx.font = `italic 16px ${SERIF}`;
    wrapText(ctx, 'Twelve named depths of brass-trimmed hedge, flooded crypt, ember glasshouse and moonlit observatory. Claim clockwork relics, banish the gate Wardens, and reach the gilded gate before the sentinels wind down.', 56, 252, 510, 23);
    // Feature strip.
    ctx.font = `12.5px ${SANS}`;
    ctx.fillStyle = '#9fd49a';
    const features = [
      '✦ 4 maze algorithms · seeded gardens you can share',
      '✦ 8 clockwork relics · crowned Wardens · snare traps',
      '✦ Fog of war + a map that fills as you explore',
      '✦ 12 achievements · S-rank par times · daily seed',
    ];
    features.forEach((line, i) => ctx.fillText(line, 56, 330 + i * 20));
    // Biome preview strip: four gardens, four weathers.
    const stripY = 418;
    BIOME_ORDER.forEach((id, i) => {
      const biome = BIOMES[id];
      const bx = 56 + i * 132;
      const grad = ctx.createLinearGradient(bx, stripY, bx, stripY + 40);
      grad.addColorStop(0, biome.sky[1]);
      grad.addColorStop(1, biome.floorB);
      ctx.fillStyle = grad;
      roundRect(ctx, bx, stripY, 122, 40, 7);
      ctx.fill();
      ctx.strokeStyle = biome.wallTrim;
      ctx.lineWidth = 1.4;
      roundRect(ctx, bx, stripY, 122, 40, 7);
      ctx.stroke();
      // Mini maze glyph.
      ctx.strokeStyle = biome.wallLeafLight;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx + 12, stripY + 30);
      ctx.lineTo(bx + 12, stripY + 12);
      ctx.lineTo(bx + 34, stripY + 12);
      ctx.lineTo(bx + 34, stripY + 24);
      ctx.lineTo(bx + 52, stripY + 24);
      ctx.stroke();
      drawStar(ctx, bx + 66, stripY + 16, 5, biome.accent);
      ctx.fillStyle = '#fff8e6';
      ctx.font = `bold 10px ${SANS}`;
      ctx.fillText(biome.name.replace('The ', '').toUpperCase(), bx + 10, stripY + 36);
    });
    ctx.fillStyle = 'rgba(242,230,200,0.8)';
    ctx.font = `12px ${SANS}`;
    const achCount = (game.save.achievements ?? []).length;
    ctx.fillText(`Seed ${game.seedLabel} (T) · Depths ${game.save.unlockedLevel}/12 · ★ ${game.save.totalShards} · Achievements ${achCount}/${ACHIEVEMENTS.length}`, 56, 410);
    ctx.restore();

    // Menu panel.
    const mx = 800;
    const my = 58;
    const mw = 424;
    this.panel(mx, my, mw, 364, 0.92);
    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd76a';
    ctx.font = `bold 14px ${SANS}`;
    ctx.fillText('CHOOSE YOUR DESCENT', mx + 28, my + 38);
    const items = [...MODES, { id: 'settings', label: 'Settings', blurb: 'Difficulty, sound, motion.' }];
    items.forEach((mode, i) => {
      const iy = my + 82 + i * 44;
      const selected = game.menuIndex === i;
      if (selected) {
        ctx.fillStyle = 'rgba(201, 162, 39, 0.2)';
        roundRect(ctx, mx + 16, iy - 24, mw - 32, 42, 9);
        ctx.fill();
        ctx.strokeStyle = '#ffd76a';
        ctx.lineWidth = 1.6;
        roundRect(ctx, mx + 16, iy - 24, mw - 32, 42, 9);
        ctx.stroke();
      }
      ctx.fillStyle = selected ? '#fff3c4' : '#f2e6c8';
      ctx.font = `bold 18px ${SERIF}`;
      ctx.fillText(`${selected ? '❦ ' : '   '}${mode.label}`, mx + 30, iy);
      ctx.fillStyle = 'rgba(242,230,200,0.68)';
      ctx.font = `11.5px ${SANS}`;
      ctx.fillText(mode.blurb, mx + 52, iy + 16);
    });
    ctx.fillStyle = 'rgba(242,230,200,0.75)';
    ctx.font = `12px ${SANS}`;
    ctx.fillText('↑↓ choose · Enter begin · H help', mx + 28, my + 344);
    ctx.restore();
  }

  drawLevelSelect(game) {
    const { ctx } = this;
    this.panel(70, 36, 1140, 408, 0.94);
    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff3c4';
    ctx.font = `bold 30px ${SERIF}`;
    ctx.fillText('Level Select — Twelve Named Depths', 104, 84);
    ctx.fillStyle = 'rgba(242,230,200,0.75)';
    ctx.font = `13px ${SANS}`;
    ctx.fillText('Arrows choose · Enter descend · Esc back. Locked depths open as you clear the gate before them.', 104, 108);
    LEVELS.forEach((level, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = 104 + col * 278;
      const y = 128 + row * 92;
      const unlocked = level.id <= game.save.unlockedLevel;
      const selected = game.levelSelectIndex === i;
      ctx.fillStyle = selected ? 'rgba(201,162,39,0.24)' : 'rgba(255,255,255,0.05)';
      roundRect(ctx, x, y, 262, 80, 10);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffd76a' : 'rgba(201,162,39,0.4)';
      ctx.lineWidth = selected ? 2.2 : 1.2;
      roundRect(ctx, x, y, 262, 80, 10);
      ctx.stroke();
      ctx.fillStyle = unlocked ? '#fff3c4' : 'rgba(242,230,200,0.4)';
      ctx.font = `bold 16px ${SERIF}`;
      ctx.fillText(`${level.id}. ${level.name}`, x + 14, y + 26);
      ctx.font = `11.5px ${SANS}`;
      ctx.fillStyle = unlocked ? 'rgba(242,230,200,0.78)' : 'rgba(242,230,200,0.35)';
      const biomeName = { hedge: 'Gilded Hedge', crypt: 'Flooded Crypt', ember: 'Ember Glasshouse', observatory: 'Moonlit Observatory' }[level.biome];
      ctx.fillText(unlocked ? `${biomeName} · ${level.cols}×${level.rows} · par ${formatPar(level.parSeconds)}` : 'Locked — clear the depth above', x + 14, y + 46);
      const best = game.save.bestTimes[level.id];
      const rank = game.save.bestRanks[level.id];
      ctx.fillStyle = rank === 'S' ? '#ffd76a' : 'rgba(159,212,154,0.9)';
      ctx.font = `bold 12px ${SANS}`;
      ctx.fillText(unlocked ? (best ? `Best ${formatClock(best)} · Rank ${rank ?? '—'}` : 'Not yet cleared') : '🔒', x + 14, y + 66);
    });
    ctx.restore();
  }

  drawSettings(game) {
    const { ctx } = this;
    this.panel(340, 52, 600, 376, 0.95);
    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff3c4';
    ctx.font = `bold 30px ${SERIF}`;
    ctx.fillText('Settings', 380, 104);
    const rows = settingsRows(game);
    rows.forEach((row, i) => {
      const y = 148 + i * 52;
      const selected = game.settingsIndex === i;
      if (selected) {
        ctx.fillStyle = 'rgba(201,162,39,0.2)';
        roundRect(ctx, 368, y - 28, 544, 44, 9);
        ctx.fill();
        ctx.strokeStyle = '#ffd76a';
        ctx.stroke();
      }
      ctx.fillStyle = '#f2e6c8';
      ctx.font = `bold 17px ${SERIF}`;
      ctx.fillText(row.label, 388, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffd76a';
      ctx.font = `bold 16px ${SANS}`;
      ctx.fillText(row.value, 892, y);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(242,230,200,0.65)';
      ctx.font = `11.5px ${SANS}`;
      ctx.fillText(row.blurb, 388, y + 17);
    });
    ctx.fillStyle = 'rgba(242,230,200,0.75)';
    ctx.font = `12px ${SANS}`;
    ctx.fillText('↑↓ choose · ←→ change · Esc back', 380, 404);
    ctx.restore();
  }

  drawPause(game) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(5, 10, 12, 0.55)';
    ctx.fillRect(0, 0, VIEW_W, STAGE_H);
    this.panel(292, 118, 400, 244, 0.95);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff3c4';
    ctx.font = `bold 36px ${SERIF}`;
    ctx.fillText('Paused', VIEW_W / 2, 182);
    ctx.fillStyle = 'rgba(242,230,200,0.85)';
    ctx.font = `14px ${SANS}`;
    const lines = [
      `${depthLabel(game)} · ${game.world.levelDef.name}`,
      `Time ${formatClock(game.run.seconds)} · Steps ${game.run.steps} · Shards ${game.run.shards}/${game.world.shards.length}`,
      '',
      'P / Esc — resume',
      'R — restart this depth (same seed)',
      'Q — abandon run, back to title',
    ];
    lines.forEach((line, i) => ctx.fillText(line, VIEW_W / 2, 218 + i * 24));
    ctx.restore();
  }

  drawHelp(game) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(5, 10, 12, 0.6)';
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    this.panel(190, 30, 900, 420, 0.96);
    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff3c4';
    ctx.font = `bold 30px ${SERIF}`;
    ctx.fillText('How to walk the Hedge', 230, 80);
    ctx.font = `13px ${SANS}`;
    ctx.fillStyle = 'rgba(242,230,200,0.88)';
    wrapText(ctx, 'Reach the gilded EXIT gate. Deeper gates are locked: gather every brass key first. Your lantern reveals the maze and the sidebar map fills as you explore. Claim clockwork relics in dead ends for passive powers, dash-strike the crowned Warden three times to banish it, and mind the snares — they root you and ring every sentinel awake. Portals fold the garden (matching glyphs, dashed arcs), vine switches open locked passages, and a dash shatters cracked walls.', 230, 104, 820, 19);
    let y = 196;
    for (const [keys, action] of CONTROL_LINES) {
      ctx.fillStyle = '#ffd76a';
      ctx.font = `bold 13px ${SANS}`;
      ctx.fillText(keys, 230, y);
      ctx.fillStyle = 'rgba(242,230,200,0.9)';
      ctx.font = `13px ${SANS}`;
      ctx.fillText(action, 470, y);
      y += 20.5;
    }
    ctx.fillStyle = 'rgba(242,230,200,0.7)';
    ctx.font = `12px ${SANS}`;
    ctx.fillText('H / Esc — close help', 230, 432);
    ctx.restore();
    void game;
  }

  drawFullMap(game) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(5, 10, 12, 0.72)';
    ctx.fillRect(0, 0, VIEW_W, STAGE_H);
    this.panel(92, 34, 800, 412, 0.96);
    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff3c4';
    ctx.font = `bold 24px ${SERIF}`;
    ctx.fillText(`${game.world.levelDef.name} — ${exploredPercent(game.world)}% mapped`, 126, 76);
    ctx.fillStyle = 'rgba(242,230,200,0.75)';
    ctx.font = `12px ${SANS}`;
    ctx.fillText(`Time ${formatClock(game.run.seconds)} · Steps ${game.run.steps} · Exit ${gateBearing(game.world, game.player)} · M / Esc close`, 126, 98);
    drawMinimap(ctx, game.world, game.player, { x: 126, y: 112, w: 732, h: 304 }, { time: game.time, sentinelSense: 99 });
    ctx.restore();
  }

  drawComplete(game) {
    const { ctx } = this;
    const result = game.result;
    ctx.fillStyle = 'rgba(5, 10, 12, 0.45)';
    ctx.fillRect(0, 0, VIEW_W, STAGE_H);
    this.panel(192, 52, 600, 376, 0.96);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd76a';
    ctx.font = `bold 15px ${SANS}`;
    ctx.fillText('T H E   G A T E   O P E N S', VIEW_W / 2, 96);
    ctx.fillStyle = '#fff3c4';
    ctx.font = `bold 36px ${SERIF}`;
    ctx.fillText(`${game.world.levelDef.name} Cleared`, VIEW_W / 2, 136);
    // Rank medallion.
    const rankColors = { S: '#ffd76a', A: '#9fd49a', B: '#9fc4e8', C: '#e8c9a0' };
    ctx.beginPath();
    ctx.arc(VIEW_W / 2, 196, 38, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(201,162,39,0.18)';
    ctx.fill();
    ctx.strokeStyle = rankColors[result.rank] ?? '#ffd76a';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = rankColors[result.rank] ?? '#ffd76a';
    ctx.font = `bold 46px ${SERIF}`;
    ctx.fillText(result.rank, VIEW_W / 2, 212);
    ctx.font = `11px ${SANS}`;
    ctx.fillStyle = 'rgba(242,230,200,0.7)';
    ctx.fillText('RANK', VIEW_W / 2, 250);
    // Stats table.
    const rows = [
      ['Time', `${formatClock(result.seconds)}  (par ${formatPar(game.world.levelDef.parSeconds)})${result.improved?.time ? '  ★ new best' : ''}`],
      ['Steps', `${result.steps} counted paces`],
      ['Shards', `${result.shards} / ${game.world.shards.length} star shards`],
      ['Mapped', `${result.exploredPercent}% of the maze`],
      ['Hearts kept', `${result.hearts} / ${game.player.heartsMax}`],
      ['Score', `${result.score.toLocaleString('en-US')}${result.improved?.score ? '  ★ new best' : ''}`],
    ];
    let y = 276;
    for (const [label, value] of rows) {
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(242,230,200,0.68)';
      ctx.font = `13px ${SANS}`;
      ctx.fillText(label, 300, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#fff8e6';
      ctx.font = `bold 14px ${SANS}`;
      ctx.fillText(value, 684, y);
      y += 20;
    }
    // Relics carried out + achievements bloomed this run.
    const held = result.relicsHeld ?? game.run.relicsHeld ?? [];
    ctx.textAlign = 'center';
    if (held.length) {
      ctx.font = `12px ${SANS}`;
      ctx.fillStyle = 'rgba(242,230,200,0.75)';
      const label = held.map((id) => `${relicById(id).glyph} ${relicById(id).name}`).join('   ');
      ctx.fillText(`Relics: ${label}`, VIEW_W / 2, y + 4);
      y += 20;
    }
    const earned = result.achievementsEarned ?? [];
    if (earned.length) {
      ctx.font = `bold 12.5px ${SANS}`;
      ctx.fillStyle = '#ffd76a';
      const label = earned.map((id) => `${achievementById(id).glyph} ${achievementById(id).name}`).join('   ·   ');
      ctx.fillText(`✦ ${label}`, VIEW_W / 2, y + 4);
      y += 20;
    }
    ctx.fillStyle = '#9fd49a';
    ctx.font = `bold 14px ${SANS}`;
    ctx.fillText(game.nextDepthLabel ?? 'Enter — next depth · Esc — title', VIEW_W / 2, 414);
    ctx.restore();
  }

  drawGameOver(game) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(20, 6, 6, 0.55)';
    ctx.fillRect(0, 0, VIEW_W, STAGE_H);
    this.panel(242, 92, 500, 296, 0.96);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff9a8a';
    ctx.font = `bold 38px ${SERIF}`;
    ctx.fillText('The Hedge Keeps You', VIEW_W / 2, 162);
    ctx.fillStyle = 'rgba(242,230,200,0.9)';
    ctx.font = `15px ${SANS}`;
    const lines = [
      `${depthLabel(game)} · ${game.world.levelDef.name}`,
      `Survived ${formatClock(game.run.seconds)} · ${game.run.steps} steps · ${game.run.shards} shards`,
      `Mapped ${exploredPercent(game.world)}% before the light went out.`,
      '',
      'Enter — try this depth again (same seed)',
      'Esc — back to title',
    ];
    lines.forEach((line, i) => ctx.fillText(line, VIEW_W / 2, 202 + i * 26));
    ctx.restore();
  }

  drawCampaignComplete(game) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(5, 10, 12, 0.5)';
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    this.panel(290, 62, 700, 356, 0.96);
    ctx.save();
    ctx.textAlign = 'center';
    drawStar(ctx, STAGE_W / 2, 128, 30, '#ffd76a');
    ctx.fillStyle = '#fff3c4';
    ctx.font = `bold 40px ${SERIF}`;
    ctx.fillText('The Gardener’s Heart, Reached', STAGE_W / 2, 196);
    ctx.fillStyle = 'rgba(242,230,200,0.92)';
    ctx.font = `italic 16px ${SERIF}`;
    wrapText(ctx, 'Twelve depths mapped, every gate opened. The clockwork hedge winds down to a contented tick — and somewhere below, an endless descent is already growing.', STAGE_W / 2 - 300, 228, 600, 23, true);
    ctx.font = `14px ${SANS}`;
    ctx.fillStyle = '#9fd49a';
    ctx.fillText(`Final depth: ${formatClock(game.result?.seconds ?? 0)} · Rank ${game.result?.rank ?? '—'} · Score ${(game.result?.score ?? 0).toLocaleString('en-US')}`, STAGE_W / 2, 316);
    ctx.fillStyle = 'rgba(242,230,200,0.85)';
    ctx.fillText('Enter — endless descent · Esc — title', STAGE_W / 2, 356);
    ctx.restore();
  }
}

export function divider(ctx, x, y, w) {
  ctx.save();
  ctx.strokeStyle = 'rgba(201, 162, 39, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
  ctx.fillStyle = 'rgba(201, 162, 39, 0.8)';
  ctx.beginPath();
  ctx.arc(x + w / 2, y, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function depthLabel(game) {
  if (game.mode === 'endless') return `Depth ${game.depth}`;
  if (game.mode === 'daily') return 'Daily';
  if (game.mode === 'timetrial') return `Trial ${game.world.levelDef.id}`;
  return `Depth ${game.world.levelDef.id}`;
}

export function settingsRows(game) {
  const difficulty = DIFFICULTIES[game.settings.difficulty];
  return [
    { id: 'difficulty', label: 'Difficulty', value: `‹ ${difficulty.label} ›`, blurb: difficulty.blurb },
    { id: 'sound', label: 'Sound effects', value: game.settings.sound ? '‹ On ›' : '‹ Off ›', blurb: 'Keys, shards, gates and sentinel gears.' },
    { id: 'music', label: 'Ambient music', value: game.settings.music ? '‹ On ›' : '‹ Off ›', blurb: 'A slow clockwork-garden pad per biome.' },
    { id: 'reduceMotion', label: 'Reduce motion', value: game.settings.reduceMotion ? '‹ On ›' : '‹ Off ›', blurb: 'Calms camera shake and bobbing.' },
    { id: 'showHints', label: 'Objective hints', value: game.settings.showHints ? '‹ On ›' : '‹ Off ›', blurb: 'Banner reminders when you find a key.' },
  ];
}

export function drawStar(ctx, x, y, r, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? r : r * 0.45;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawHeart(ctx, x, y, size, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + size * 0.85);
  ctx.bezierCurveTo(x - size * 1.25, y, x - size * 0.7, y - size * 1.05, x, y - size * 0.35);
  ctx.bezierCurveTo(x + size * 0.7, y - size * 1.05, x + size * 1.25, y, x, y + size * 0.85);
  ctx.fill();
  ctx.restore();
}

export function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 4 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

export function wrapText(ctx, text, x, y, maxWidth, lineHeight, centered = false) {
  const words = text.split(/\s+/);
  let line = '';
  let cy = y;
  const previousAlign = ctx.textAlign;
  if (centered) ctx.textAlign = 'center';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      ctx.fillText(line, centered ? x + maxWidth / 2 : x, cy);
      line = word;
      cy += lineHeight;
    } else {
      line = trial;
    }
  }
  if (line) ctx.fillText(line, centered ? x + maxWidth / 2 : x, cy);
  ctx.textAlign = previousAlign;
  return cy;
}
