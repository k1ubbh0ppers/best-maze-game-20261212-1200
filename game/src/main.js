// main.js — game state, the run loop, movement & collision, sentinel
// brains, pickups, menus and the staged ?shot= scenes for screenshots.
// The Gilded Hedge: a clockwork botanical labyrinth in twelve depths.

import { SeededRandom, clamp, damp, dailySeedLabel } from './rng.js';
import { DIRS } from './mazeAlgorithms.js';
import { LEVELS, MODES, DIFFICULTIES, levelById, endlessLevel } from './biomes.js';
import { buildWorld, revealAround, exploredPercent, tracePath, edgeKey, canonicalEdge } from './levels.js';
import { findPath, hasLineOfSight, pathToWaypoints } from './pathfinding.js';
import { ParticleField } from './particles.js';
import { GardenAudio } from './audio.js';
import { InputState } from './input.js';
import { loadSave, storeSave, recordRun, computeRank, computeScore } from './save.js';
import { Renderer, STAGE_W, STAGE_H, VIEW_W } from './renderer.js';
import { combineEffects, relicById, achievementById } from './relics.js';

const canvas = document.getElementById('stage');
canvas.width = STAGE_W;
canvas.height = STAGE_H;
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');
const shotSeed = params.get('seed') ?? '7';

class GildedHedgeGame {
  constructor() {
    this.renderer = new Renderer(ctx);
    this.input = new InputState(canvas);
    this.audio = new GardenAudio();
    this.save = loadSave();
    this.settings = this.save.settings;
    this.difficulty = DIFFICULTIES[this.settings.difficulty] ?? DIFFICULTIES.standard;
    this.audio.setMuted(!this.settings.sound);
    this.input.onGesture = () => {
      if (this.audio.ensure() && this.settings.music) this.audio.startMusic(this.world.biome);
    };
    this.state = 'title';
    this.mode = 'campaign';
    this.depth = 1;
    this.menuIndex = 0;
    this.levelSelectIndex = 0;
    this.settingsIndex = 0;
    this.seedLabel = shotMode ? `garden-${shotSeed}` : `garden-${Math.floor(Math.random() * 90000 + 10000)}`;
    this.time = 0;
    this.banner = null;
    this.hoverText = '';
    this.mousePos = { x: 0, y: 0 };
    this.walkPath = [];
    this.result = null;
    this.nextDepthLabel = '';
    this.hurtFlash = 0;
    this.camera = { x: 0, y: 0, zoom: 1, shake: 0 };
    this.loadLevel(levelById(3), this.seedLabel);
    if (shotMode) this.stageShot(shotMode);
    this.lastFrame = performance.now();
    requestAnimationFrame((now) => this.frame(now));
  }

  // ---- level setup --------------------------------------------------------
  loadLevel(levelDef, seedLabel) {
    this.world = buildWorld(levelDef, seedLabel);
    this.seedLabel = seedLabel;
    this.difficulty = DIFFICULTIES[this.settings.difficulty] ?? DIFFICULTIES.standard;
    this.player = {
      x: this.world.start.x + 0.5, y: this.world.start.y + 0.5,
      vx: 0, vy: 0, radius: 0.3, facing: -Math.PI / 2,
      hearts: this.difficulty.hearts, heartsMax: this.difficulty.hearts,
      stamina: 100, sprinting: false, speedNow: 0,
      dashTimer: 0, dashCooldown: 0, invulnerable: 0,
      cellX: this.world.start.x, cellY: this.world.start.y,
      stepAccumulator: 0, portalCooldown: 0, thornCooldown: 0, snared: 0,
    };
    this.run = {
      seconds: 0, steps: 0, shards: 0, shardValue: 0, keysHeld: 0,
      score: 0, combo: 0, comboTimer: 0, gateHintCooldown: 0,
      relicsHeld: [], stuns: 0, portalUses: 0, achievementsEarned: [],
    };
    this.walkPath = [];
    this.banner = null;
    this.result = null;
    this.particles = new ParticleField(seedLabel);
    this.particles.seedFireflies(this.world.cols, this.world.rows, this.world.biome.accent, 80);
    this.particles.seedMotes(this.world.cols, this.world.rows, this.world.biome.wallLeafLight, 60);
    this.particles.seedWeather(this.world.cols, this.world.rows, this.world.biome, 80);
    this.camera.x = this.player.x;
    this.camera.y = this.player.y;
    this.camera.zoom = 1;
    this.camera.shake = 0;
    revealAround(this.world, this.player.cellX, this.player.cellY, this.difficulty.lightRadius);
    if (this.audio.started && this.settings.music) {
      this.audio.biome = this.world.biome;
      this.audio.startMusic(this.world.biome);
    }
  }

  startMode(mode) {
    this.mode = mode;
    this.audio.uiSelect();
    if (mode === 'levels') {
      this.state = 'levels';
      this.levelSelectIndex = clamp(this.save.unlockedLevel - 1, 0, 11);
      return;
    }
    if (mode === 'settings') {
      this.state = 'settings';
      return;
    }
    if (mode === 'campaign') {
      const next = LEVELS.find((l) => !this.save.completedLevels.includes(l.id)) ?? LEVELS[0];
      this.depth = next.id;
      this.loadLevel(next, this.seedLabel);
    } else if (mode === 'endless') {
      this.depth = 1;
      this.loadLevel(endlessLevel(1), this.seedLabel);
    } else if (mode === 'daily') {
      const def = { ...levelById(6), name: 'The Daily Garden' };
      this.depth = 6;
      this.loadLevel(def, dailySeedLabel());
    } else if (mode === 'timetrial') {
      const level = levelById(clamp(this.save.unlockedLevel, 1, 12));
      this.depth = level.id;
      this.loadLevel(level, this.seedLabel);
    }
    this.state = 'playing';
    this.showBanner(`${this.world.levelDef.name} — ${this.world.levelDef.intro}`, 4.2);
  }

  showBanner(text, seconds = 3) {
    if (!this.settings.showHints && seconds < 4) return;
    this.banner = { text, timer: seconds };
  }

  /** Merged passive effects of the relics held this run. */
  fx() {
    return combineEffects(this.run?.relicsHeld ?? []);
  }

  /** Lantern radius after relic bonuses; renderer and fog share it. */
  lightRadius() {
    return this.difficulty.lightRadius * (1 + this.fx().lightBonus);
  }

  /** Award an achievement once, ever; toast it and remember for results. */
  award(id) {
    if (!this.save.achievements) this.save.achievements = [];
    if (this.save.achievements.includes(id)) return false;
    this.save.achievements.push(id);
    this.run.achievementsEarned.push(id);
    storeSave(this.save);
    const ach = achievementById(id);
    this.banner = { text: `✦ Achievement — ${ach.name}: ${ach.blurb}`, timer: 3.6 };
    this.audio.key();
    return true;
  }

  // ---- main loop ------------------------------------------------------------
  frame(now) {
    const dt = clamp((now - this.lastFrame) / 1000, 0, 0.05);
    this.lastFrame = now;
    if (!shotMode) {
      this.time += dt;
      this.update(dt);
    }
    this.renderer.render(this);
    this.input.endFrame();
    requestAnimationFrame((next) => this.frame(next));
  }

  update(dt) {
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.4);
    this.camera.shake = Math.max(0, this.camera.shake - dt * 2.2);
    const clicks = this.input.takeClicks();
    this.mousePos = { x: this.input.mouse.x, y: this.input.mouse.y };
    if (this.input.wasPressed('0')) this.toggleMute();
    switch (this.state) {
      case 'title': this.updateTitle(clicks); break;
      case 'levels': this.updateLevelSelect(clicks); break;
      case 'settings': this.updateSettings(clicks); break;
      case 'playing': this.updatePlaying(dt, clicks); break;
      case 'paused':
        if (this.input.wasPressed('p', 'escape', 'enter')) this.state = 'playing';
        else if (this.input.wasPressed('r')) this.restart();
        else if (this.input.wasPressed('q')) this.toTitle();
        break;
      case 'help':
        if (this.input.wasPressed('h', 'escape', 'enter')) this.state = this.helpReturn ?? 'playing';
        break;
      case 'map':
        if (this.input.wasPressed('m', 'escape', 'enter')) this.state = 'playing';
        break;
      case 'complete':
        if (this.input.wasPressed('enter', ' ')) this.advanceAfterComplete();
        else if (this.input.wasPressed('escape')) this.toTitle();
        break;
      case 'gameover':
        if (this.input.wasPressed('enter', 'r')) this.restart();
        else if (this.input.wasPressed('escape')) this.toTitle();
        break;
      case 'campaignComplete':
        if (this.input.wasPressed('enter')) this.startMode('endless');
        else if (this.input.wasPressed('escape')) this.toTitle();
        break;
      default: break;
    }
    if (this.state === 'playing' || this.state === 'title' || this.state === 'complete') {
      this.particles.update(dt, this.world);
    }
  }

  toTitle() {
    this.state = 'title';
    this.loadLevel(levelById(3), this.seedLabel);
  }

  restart() {
    const def = this.world.levelDef;
    const seed = this.seedLabel;
    this.loadLevel(def, seed);
    this.state = 'playing';
    this.showBanner(`${def.name} — same seed, fresh lantern`, 2.6);
  }

  toggleMute() {
    this.settings.sound = !this.settings.sound;
    this.audio.setMuted(!this.settings.sound);
    storeSave(this.save);
    this.showBanner(this.settings.sound ? 'Sound on' : 'Sound muted', 1.6);
  }

  // ---- menus ------------------------------------------------------------------
  menuItems() {
    return [...MODES, { id: 'settings' }];
  }

  updateTitle(clicks) {
    const items = this.menuItems();
    if (this.input.wasPressed('arrowdown', 's')) {
      this.menuIndex = (this.menuIndex + 1) % items.length;
      this.audio.uiMove();
    }
    if (this.input.wasPressed('arrowup', 'w')) {
      this.menuIndex = (this.menuIndex + items.length - 1) % items.length;
      this.audio.uiMove();
    }
    if (this.input.wasPressed('t')) {
      this.seedLabel = `garden-${Math.floor(Math.random() * 90000 + 10000)}`;
      this.loadLevel(levelById(3), this.seedLabel);
      this.audio.uiMove();
    }
    if (this.input.wasPressed('h')) {
      this.helpReturn = 'title';
      this.state = 'help';
      return;
    }
    for (const click of clicks) {
      if (click.button !== 0) continue;
      const index = Math.floor((click.y - 116) / 44);
      if (click.x >= 816 && click.x <= 1208 && index >= 0 && index < items.length) {
        this.menuIndex = index;
        this.startMode(items[index].id);
        return;
      }
    }
    if (this.input.wasPressed('enter', ' ')) this.startMode(items[this.menuIndex].id);
    // Slow pan across the title garden.
    this.camera.x = damp(this.camera.x, this.world.cols / 2 + Math.sin(this.time * 0.07) * 2.4, 0.4, 1 / 60);
    this.camera.y = damp(this.camera.y, this.world.rows / 2 + Math.cos(this.time * 0.05) * 1.2, 0.4, 1 / 60);
    revealAround(this.world, Math.floor(this.camera.x), Math.floor(this.camera.y), 6);
  }

  updateLevelSelect(clicks) {
    if (this.input.wasPressed('escape')) { this.state = 'title'; return; }
    let index = this.levelSelectIndex;
    if (this.input.wasPressed('arrowright', 'd')) index = Math.min(11, index + 1);
    if (this.input.wasPressed('arrowleft', 'a')) index = Math.max(0, index - 1);
    if (this.input.wasPressed('arrowdown', 's')) index = Math.min(11, index + 4);
    if (this.input.wasPressed('arrowup', 'w')) index = Math.max(0, index - 4);
    if (index !== this.levelSelectIndex) {
      this.levelSelectIndex = index;
      this.audio.uiMove();
    }
    for (const click of clicks) {
      if (click.button !== 0) continue;
      const col = Math.floor((click.x - 104) / 278);
      const row = Math.floor((click.y - 128) / 92);
      if (col >= 0 && col < 4 && row >= 0 && row < 3) {
        this.levelSelectIndex = row * 4 + col;
        this.chooseLevel();
        return;
      }
    }
    if (this.input.wasPressed('enter', ' ')) this.chooseLevel();
  }

  chooseLevel() {
    const level = LEVELS[this.levelSelectIndex];
    if (level.id > this.save.unlockedLevel) {
      this.audio.gateLocked();
      return;
    }
    this.mode = 'levels';
    this.depth = level.id;
    this.loadLevel(level, this.seedLabel);
    this.state = 'playing';
    this.showBanner(`${level.name} — ${level.intro}`, 4.2);
    this.audio.uiSelect();
  }

  updateSettings(clicks) {
    if (this.input.wasPressed('escape', 'enter')) {
      storeSave(this.save);
      this.state = 'title';
      return;
    }
    if (this.input.wasPressed('arrowdown', 's')) this.settingsIndex = (this.settingsIndex + 1) % 5;
    if (this.input.wasPressed('arrowup', 'w')) this.settingsIndex = (this.settingsIndex + 4) % 5;
    const direction = this.input.wasPressed('arrowright', 'd', ' ') ? 1
      : this.input.wasPressed('arrowleft', 'a') ? -1 : 0;
    for (const click of clicks) {
      if (click.button === 0 && click.x >= 368 && click.x <= 912) {
        const row = Math.floor((click.y - 120) / 52);
        if (row >= 0 && row < 5) {
          this.settingsIndex = row;
          this.changeSetting(1);
        }
      }
    }
    if (direction !== 0) this.changeSetting(direction);
  }

  changeSetting(direction) {
    const ids = ['difficulty', 'sound', 'music', 'reduceMotion', 'showHints'];
    const id = ids[this.settingsIndex];
    if (id === 'difficulty') {
      const order = ['stroll', 'standard', 'peril'];
      const next = order[(order.indexOf(this.settings.difficulty) + direction + 3) % 3];
      this.settings.difficulty = next;
      this.difficulty = DIFFICULTIES[next];
    } else {
      this.settings[id] = !this.settings[id];
    }
    if (id === 'sound') this.audio.setMuted(!this.settings.sound);
    if (id === 'music') {
      if (this.settings.music && this.audio.ensure()) this.audio.startMusic(this.world.biome);
      else this.audio.stopMusic();
    }
    storeSave(this.save);
    this.audio.uiMove();
  }

  // ---- playing ------------------------------------------------------------------
  updatePlaying(dt, clicks) {
    const player = this.player;
    const world = this.world;
    this.run.seconds += dt;
    this.run.gateHintCooldown = Math.max(0, this.run.gateHintCooldown - dt);
    if (this.run.comboTimer > 0) {
      this.run.comboTimer -= dt;
      if (this.run.comboTimer <= 0) this.run.combo = 0;
    }
    if (this.input.wasPressed('p', 'escape')) { this.state = 'paused'; return; }
    if (this.input.wasPressed('h')) { this.helpReturn = 'playing'; this.state = 'help'; return; }
    if (this.input.wasPressed('m')) { this.state = 'map'; return; }
    if (this.input.wasPressed('r')) { this.restart(); return; }
    const wheel = this.input.takeWheel();
    if (wheel !== 0) this.camera.zoom = clamp(this.camera.zoom - wheel * 0.09, 0.72, 1.4);

    this.handleClicks(clicks);
    this.updatePlayer(dt);
    this.updateSentinels(dt);
    this.updateInteractions(dt);
    revealAround(world, Math.floor(player.x), Math.floor(player.y), this.lightRadius() * 0.92);
    this.updateHover();
    // Camera follows with a gentle lead toward facing.
    const leadX = player.x + Math.cos(player.facing) * 0.55;
    const leadY = player.y + Math.sin(player.facing) * 0.55;
    this.camera.x = damp(this.camera.x, leadX, 4.2, dt);
    this.camera.y = damp(this.camera.y, leadY, 4.2, dt);
    this.clampCamera();
    // Gate embers + portal spirals.
    if (Math.random() < 0.35) this.particles.spiral(world.gate.x, world.gate.y, '#ffd76a', 1);
    for (const portal of world.portals) {
      if (Math.random() < 0.16) this.particles.spiral(portal.x, portal.y, '#b48cff', 1);
    }
  }

  clampCamera() {
    const world = this.world;
    const viewHalfW = VIEW_W / 2 / (47 * this.camera.zoom);
    const viewHalfH = STAGE_H / 2 / (47 * this.camera.zoom);
    this.camera.x = clamp(this.camera.x, Math.min(viewHalfW - 1, world.cols / 2), Math.max(world.cols - viewHalfW + 1, world.cols / 2));
    this.camera.y = clamp(this.camera.y, Math.min(viewHalfH - 1, world.rows / 2), Math.max(world.rows - viewHalfH + 1, world.rows / 2));
  }

  handleClicks(clicks) {
    for (const click of clicks) {
      if (click.x > VIEW_W || !this._proj) continue;
      const target = this._proj.unproject(click.x, click.y);
      const cellX = clamp(Math.floor(target.x), 0, this.world.cols - 1);
      const cellY = clamp(Math.floor(target.y), 0, this.world.rows - 1);
      if (click.button === 2) {
        const existing = this.world.markers.findIndex(
          (m) => Math.floor(m.x) === cellX && Math.floor(m.y) === cellY,
        );
        if (existing >= 0) this.world.markers.splice(existing, 1);
        else {
          this.world.markers.push({ x: cellX + 0.5, y: cellY + 0.5 });
          if (this.world.markers.length > 5) this.world.markers.shift();
        }
        this.audio.marker();
      } else if (click.button === 0) {
        const start = this.world.cells[Math.floor(this.player.y)][Math.floor(this.player.x)];
        const goal = this.world.cells[cellY][cellX];
        const path = findPath(this.world.cells, this.world.cols, this.world.rows, start, goal,
          (from, to) => this.isOneWayBlocked(from, to));
        if (path && path.length > 1) {
          this.walkPath = pathToWaypoints(path).slice(1);
          this.audio.uiMove();
        } else if (path) {
          this.walkPath = [];
        } else {
          this.showBanner('No open path there — a vine gate or wall bars the way', 2.2);
        }
      }
    }
  }

  isOneWayBlocked(from, to) {
    for (const oneWay of this.world.oneWays.values()) {
      const pair = (oneWay.cell === from && oneWay.nextCell === to)
        || (oneWay.cell === to && oneWay.nextCell === from);
      if (pair && oneWay.allowedFrom !== from) return true;
    }
    return false;
  }

  updatePlayer(dt) {
    const player = this.player;
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.snared = Math.max(0, (player.snared ?? 0) - dt);
    player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    player.portalCooldown = Math.max(0, player.portalCooldown - dt);
    player.thornCooldown = Math.max(0, player.thornCooldown - dt);
    const move = this.input.moveVector();
    if (move.active) this.walkPath = [];
    let intent = move;
    if (!move.active && this.walkPath.length) {
      const target = this.walkPath[0];
      const dx = target.x - player.x;
      const dy = target.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.09) this.walkPath.shift();
      else intent = { x: dx / dist, y: dy / dist, active: true };
    }
    const wantSprint = this.input.sprintHeld() && player.stamina > 1 && intent.active;
    player.sprinting = wantSprint;
    if (wantSprint) player.stamina = Math.max(0, player.stamina - 26 * dt);
    else player.stamina = Math.min(100, player.stamina + (intent.active ? 11 : 19) * dt);

    if (this.input.wasPressed(' ', 'e') && player.dashCooldown <= 0) this.tryDashOrInteract(intent);

    const rooted = player.snared > 0 && player.dashTimer <= 0;
    const baseSpeed = (wantSprint ? 5.3 : 3.45) * (1 + this.fx().speedBonus) * (rooted ? 0.12 : 1);
    let vx = intent.active ? intent.x * baseSpeed : 0;
    let vy = intent.active ? intent.y * baseSpeed : 0;
    if (player.dashTimer > 0) {
      player.dashTimer -= dt;
      vx += player.dashVx;
      vy += player.dashVy;
      this.particles.trail(player.x, player.y, '#ffe9a3', true);
    } else if (wantSprint && Math.random() < 0.5) {
      this.particles.trail(player.x, player.y, this.world.biome.accent, false);
    }
    // Smooth acceleration.
    const blend = 1 - Math.exp(-14 * dt);
    player.vx += (vx - player.vx) * blend;
    player.vy += (vy - player.vy) * blend;
    player.speedNow = Math.hypot(player.vx, player.vy);
    if (player.speedNow > 0.35) player.facing = Math.atan2(player.vy, player.vx);

    const beforeX = player.x;
    const beforeY = player.y;
    player.x += player.vx * dt;
    this.resolveCollisions('x');
    player.y += player.vy * dt;
    this.resolveCollisions('y');
    const travelled = Math.hypot(player.x - beforeX, player.y - beforeY);
    player.stepAccumulator += travelled;
    while (player.stepAccumulator >= 0.45) {
      player.stepAccumulator -= 0.45;
      this.run.steps++;
      if (this.run.steps % 2 === 0) this.audio.step(player.sprinting);
    }
    player.cellX = clamp(Math.floor(player.x), 0, this.world.cols - 1);
    player.cellY = clamp(Math.floor(player.y), 0, this.world.rows - 1);
  }

  tryDashOrInteract(intent) {
    const player = this.player;
    // Interact first: a nearby switch or cracked wall.
    for (const sw of this.world.switches) {
      if (!sw.pressed && Math.hypot(sw.x - player.x, sw.y - player.y) < 0.85) {
        this.pressSwitch(sw);
        return;
      }
    }
    const dirX = intent.active ? intent.x : Math.cos(player.facing);
    const dirY = intent.active ? intent.y : Math.sin(player.facing);
    player.dashVx = dirX * 7.5;
    player.dashVy = dirY * 7.5;
    player.dashTimer = 0.17;
    player.dashCooldown = 0.55 * this.fx().dashCooldownScale;
    player.snared = 0; // a dash tears free of any snare
    player.stamina = Math.max(0, player.stamina - 9);
    this.audio.dash();
  }

  pressSwitch(sw) {
    sw.pressed = true;
    for (const gate of this.world.vineGates.values()) {
      if (gate.switchId === sw.id && !gate.open) {
        gate.open = true;
        gate.cell.walls[gate.dir.wall] = false;
        gate.nextCell.walls[gate.dir.opposite] = false;
        this.particles.burst((gate.cell.x + gate.nextCell.x) / 2 + 0.5, (gate.cell.y + gate.nextCell.y) / 2 + 0.5, '#7fd49a', 26, 2);
      }
    }
    this.particles.burst(sw.x, sw.y, '#9ff5e0', 16, 1.4);
    this.audio.switchPress();
    this.showBanner('A vine gate sighs open somewhere in the hedge', 2.8);
    this.run.score += 150;
  }

  /** Circle-vs-wall-segment collision for nearby cells. */
  resolveCollisions() {
    const player = this.player;
    const world = this.world;
    const seen = new Set();
    const cx = Math.floor(player.x);
    const cy = Math.floor(player.y);
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let x = cx - 1; x <= cx + 1; x++) {
        if (x < 0 || y < 0 || x >= world.cols || y >= world.rows) continue;
        const cell = world.cells[y][x];
        for (const dir of DIRS) {
          if (!cell.walls[dir.wall]) continue;
          const canon = canonicalEdge(cell, dir);
          const key = edgeKey(canon.x, canon.y, canon.wall);
          if (seen.has(key)) continue;
          seen.add(key);
          const segment = canon.wall === 'n'
            ? { ax: canon.x, ay: canon.y, bx: canon.x + 1, by: canon.y }
            : { ax: canon.x, ay: canon.y, bx: canon.x, by: canon.y + 1 };
          this.collideSegment(segment, key);
        }
      }
    }
    // One-way vines: solid only from the forbidden side.
    for (const [key, oneWay] of world.oneWays) {
      const canon = canonicalEdge(oneWay.cell, oneWay.dir);
      const segment = canon.wall === 'n'
        ? { ax: canon.x, ay: canon.y, bx: canon.x + 1, by: canon.y }
        : { ax: canon.x, ay: canon.y, bx: canon.x, by: canon.y + 1 };
      const allowed = oneWay.allowedFrom;
      const onAllowedSide = canon.wall === 'n'
        ? (allowed.y < canon.y ? player.y < canon.y : player.y > canon.y)
        : (allowed.x < canon.x ? player.x < canon.x : player.x > canon.x);
      if (!onAllowedSide) this.collideSegment(segment, key, true);
    }
    player.x = clamp(player.x, player.radius, world.cols - player.radius);
    player.y = clamp(player.y, player.radius, world.rows - player.radius);
  }

  collideSegment(segment, key, isOneWay = false) {
    const player = this.player;
    const abx = segment.bx - segment.ax;
    const aby = segment.by - segment.ay;
    const lengthSq = abx * abx + aby * aby || 1;
    const t = clamp(((player.x - segment.ax) * abx + (player.y - segment.ay) * aby) / lengthSq, 0, 1);
    const closestX = segment.ax + abx * t;
    const closestY = segment.ay + aby * t;
    const dx = player.x - closestX;
    const dy = player.y - closestY;
    const dist = Math.hypot(dx, dy);
    const minDist = player.radius + 0.13; // wall half-thickness
    if (dist >= minDist) return;
    // Dashing shatters cracked walls instead of bouncing off.
    const breakable = this.world.breakables.get(key);
    if (breakable && !breakable.broken && player.dashTimer > 0 && !isOneWay) {
      this.shatterWall(breakable, (segment.ax + segment.bx) / 2, (segment.ay + segment.by) / 2);
      return;
    }
    if (dist < 0.0001) {
      player.x += minDist;
      return;
    }
    const push = (minDist - dist) / dist;
    player.x += dx * push;
    player.y += dy * push;
  }

  shatterWall(breakable, x, y) {
    breakable.broken = true;
    breakable.cell.walls[breakable.dir.wall] = false;
    breakable.nextCell.walls[breakable.dir.opposite] = false;
    this.particles.shatterBurst(x, y, [this.world.biome.wallLeaf, this.world.biome.wallLeafLight, '#c9a227']);
    this.audio.shatter();
    if (!this.settings.reduceMotion) this.camera.shake = Math.max(this.camera.shake, 0.55);
    this.run.score += 100;
    this.showBanner('Cracked wall shattered — a shortcut blooms', 2.4);
  }

  // ---- sentinels ---------------------------------------------------------------
  updateSentinels(dt) {
    const world = this.world;
    const player = this.player;
    const hunters = world.warden && !world.warden.banished
      ? [...world.sentinels, world.warden]
      : world.sentinels;
    for (const sentinel of hunters) {
      const isWarden = sentinel.kind === 'warden';
      if (sentinel.state === 'stunned') {
        sentinel.stunTimer -= dt;
        if (sentinel.stunTimer <= 0) sentinel.state = 'patrol';
        continue;
      }
      const distToPlayer = Math.hypot(player.x - sentinel.x, player.y - sentinel.y);
      const sight = this.difficulty.sentinelSight * (isWarden ? 1.35 : 1);
      const sees = distToPlayer < sight
        && hasLineOfSight(world.cells, world.cols, world.rows, sentinel.x, sentinel.y, player.x, player.y);
      const hears = player.sprinting && !this.fx().silentSprint && distToPlayer < 3.4;
      if (sees || hears) {
        sentinel.alert = Math.min(1, sentinel.alert + dt * (sees ? 2.6 : 1.4));
        sentinel.lastSeenCell = world.cells[clamp(Math.floor(player.y), 0, world.rows - 1)][clamp(Math.floor(player.x), 0, world.cols - 1)];
        if (sentinel.alert >= 1 && sentinel.state !== 'chase') {
          sentinel.state = 'chase';
          sentinel.repathTimer = 0;
          this.audio.sentinelAlert();
          this.showBanner('A brass sentinel has seen you!', 1.8);
        }
      } else {
        sentinel.alert = Math.max(0, sentinel.alert - dt * 0.35);
        if (sentinel.state === 'chase' && sentinel.alert <= 0.25) sentinel.state = 'search';
      }
      sentinel.repathTimer -= dt;
      const myCell = world.cells[clamp(Math.floor(sentinel.y), 0, world.rows - 1)][clamp(Math.floor(sentinel.x), 0, world.cols - 1)];
      if (sentinel.repathTimer <= 0) {
        sentinel.repathTimer = sentinel.state === 'chase' ? 0.35 : 0.8;
        let goal = null;
        if (sentinel.state === 'chase') goal = sentinel.lastSeenCell;
        else if (sentinel.state === 'search') goal = sentinel.lastSeenCell;
        else goal = sentinel.route[sentinel.routeIndex % sentinel.route.length];
        if (goal && goal !== myCell) {
          const path = findPath(world.cells, world.cols, world.rows, myCell, goal);
          sentinel.path = path ? pathToWaypoints(path).slice(1) : [];
        } else if (sentinel.state === 'patrol') {
          sentinel.routeIndex = (sentinel.routeIndex + 1) % sentinel.route.length;
        } else if (sentinel.state === 'search') {
          sentinel.state = 'patrol';
        }
      }
      const speed = (sentinel.state === 'chase' ? 2.5 : 1.55)
        * this.difficulty.sentinelSpeed * sentinel.speed * (isWarden ? 1.08 : 1);
      if (sentinel.path.length) {
        const target = sentinel.path[0];
        const dx = target.x - sentinel.x;
        const dy = target.y - sentinel.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.08) sentinel.path.shift();
        else {
          sentinel.x += (dx / dist) * speed * dt;
          sentinel.y += (dy / dist) * speed * dt;
          sentinel.facing = Math.atan2(dy, dx);
        }
      }
      // Contact: dash stuns (and cracks the Warden), otherwise a heart.
      if (distToPlayer < (isWarden ? 0.62 : 0.46)) {
        if (player.dashTimer > 0) {
          sentinel.alert = 0;
          this.particles.burst(sentinel.x, sentinel.y, '#ffd76a', 20, 1.8);
          this.audio.shatter();
          this.run.stuns++;
          if (this.run.stuns >= 5) this.award('sentinel-stunner');
          if (isWarden) {
            sentinel.hp--;
            if (sentinel.hp <= 0) {
              sentinel.banished = true;
              this.run.score += 1500;
              this.save.wardensBanished = (this.save.wardensBanished ?? 0) + 1;
              storeSave(this.save);
              this.particles.burst(sentinel.x, sentinel.y, '#ffe9a3', 70, 3.2);
              this.particles.shatterBurst(sentinel.x, sentinel.y, ['#c9a227', '#ffd76a', '#8a6a14']);
              if (!this.settings.reduceMotion) this.camera.shake = Math.max(this.camera.shake, 0.8);
              this.audio.victory();
              this.award('warden-bane');
              this.banner = { text: '♜ The Warden is banished! +1,500 — the gate stands unguarded', timer: 3.6 };
            } else {
              sentinel.state = 'stunned';
              sentinel.stunTimer = 1.7 + this.fx().stunBonus;
              this.run.score += 300;
              this.showBanner(`Warden cracked! ${sentinel.hp} more dash strike${sentinel.hp > 1 ? 's' : ''} to banish it`, 2.6);
            }
          } else {
            sentinel.state = 'stunned';
            sentinel.stunTimer = 2.6 + this.fx().stunBonus;
            this.run.score += 200;
            this.showBanner('Sentinel stunned — its gears spin uselessly', 2.2);
          }
        } else if (player.invulnerable <= 0) {
          this.damagePlayer(sentinel.x, sentinel.y, 'sentinel');
          sentinel.state = 'stunned';
          sentinel.stunTimer = 1.1;
        }
      }
    }
  }

  damagePlayer(fromX, fromY, cause) {
    const player = this.player;
    if (player.invulnerable > 0 || this.state !== 'playing') return;
    player.hearts--;
    player.invulnerable = 1.4;
    this.hurtFlash = 1;
    if (!this.settings.reduceMotion) this.camera.shake = Math.max(this.camera.shake, 0.7);
    const dx = player.x - fromX;
    const dy = player.y - fromY;
    const dist = Math.hypot(dx, dy) || 1;
    player.vx += (dx / dist) * 4.2;
    player.vy += (dy / dist) * 4.2;
    this.walkPath = [];
    this.particles.hurtPuff(player.x, player.y);
    if (cause === 'thorn') this.audio.thorn();
    else this.audio.hurt();
    if (player.hearts <= 0) {
      this.gameOver();
    } else {
      this.showBanner(cause === 'thorn' ? 'Thorns! Mind the rose beds' : 'The sentinel strikes — keep moving', 2.2);
    }
  }

  gameOver() {
    this.state = 'gameover';
    this.audio.defeat();
    if (this.mode === 'endless') {
      recordRun(this.save, {
        mode: 'endless', depth: this.depth - 1, score: this.run.score,
        shards: this.run.shards, seconds: this.run.seconds,
      });
      storeSave(this.save);
    }
  }

  // ---- interactions ---------------------------------------------------------------
  updateInteractions() {
    const world = this.world;
    const player = this.player;
    const fx = this.fx();
    for (const shard of world.shards) {
      if (shard.taken) continue;
      const shardDist = Math.hypot(shard.x - player.x, shard.y - player.y);
      // Shard Magnet: nearby shards spiral in on their own.
      if (fx.magnetRadius > 0 && shardDist < fx.magnetRadius && shardDist > 0.55) {
        shard.x += ((player.x - shard.x) / shardDist) * 0.045;
        shard.y += ((player.y - shard.y) / shardDist) * 0.045;
        continue;
      }
      if (shardDist > 0.55) continue;
      shard.taken = true;
      this.run.shards++;
      this.run.combo = Math.min(8, this.run.combo + 1);
      this.run.comboTimer = 6 * fx.comboWindowScale;
      const gained = shard.value * Math.max(1, this.run.combo);
      this.run.shardValue += gained;
      this.run.score += gained;
      this.particles.burst(shard.x, shard.y, '#ffd76a', 16, 1.5);
      this.audio.shard(this.run.combo);
    }
    for (const key of world.keys) {
      if (key.taken || Math.hypot(key.x - player.x, key.y - player.y) > 0.58) continue;
      key.taken = true;
      this.run.keysHeld++;
      this.run.score += 300;
      this.particles.burst(key.x, key.y, '#ffe9a3', 26, 2);
      this.audio.key();
      const left = world.keys.length - this.run.keysHeld;
      this.showBanner(left > 0
        ? `Brass key taken — ${left} lock${left > 1 ? 's' : ''} remain on the gate`
        : 'Every key is yours — the EXIT gate stands open!', 3.2);
    }
    for (const heart of world.hearts) {
      if (heart.taken || Math.hypot(heart.x - player.x, heart.y - player.y) > 0.58) continue;
      heart.taken = true;
      player.hearts = Math.min(player.heartsMax, player.hearts + 1);
      this.particles.burst(heart.x, heart.y, '#ff8aa5', 20, 1.6);
      this.audio.heart();
      this.showBanner('Heart blossom — one heart restored', 2.4);
    }
    for (const relic of world.relics ?? []) {
      if (relic.taken || Math.hypot(relic.x - player.x, relic.y - player.y) > 0.6) continue;
      relic.taken = true;
      const def = relicById(relic.relicId);
      this.run.relicsHeld.push(relic.relicId);
      this.run.score += 500;
      this.save.totalRelics = (this.save.totalRelics ?? 0) + 1;
      if (def.effect.heartBonus) {
        player.heartsMax += def.effect.heartBonus;
        player.hearts = Math.min(player.heartsMax, player.hearts + def.effect.heartBonus);
      }
      this.particles.burst(relic.x, relic.y, def.color, 34, 2.2);
      this.particles.spiral(relic.x, relic.y, def.color, 8);
      this.audio.key();
      this.banner = { text: `${def.glyph} Relic claimed — ${def.name}: ${def.blurb}`, timer: 3.8 };
      this.award('relic-hunter');
      if (this.run.relicsHeld.length >= 3) this.award('relic-trio');
      storeSave(this.save);
    }
    for (const thorn of world.thorns) {
      if (player.thornCooldown > 0 || fx.thornProof) break;
      if (Math.hypot(thorn.x - player.x, thorn.y - player.y) < 0.4) {
        player.thornCooldown = 1.2;
        this.damagePlayer(thorn.x, thorn.y, 'thorn');
        break;
      }
    }
    for (const snare of world.snares ?? []) {
      if (snare.sprung || player.dashTimer > 0) continue;
      if (Math.hypot(snare.x - player.x, snare.y - player.y) > 0.34) continue;
      snare.sprung = true;
      player.snared = 1.25;
      this.walkPath = [];
      this.particles.burst(snare.x, snare.y, '#ffb35c', 18, 1.6);
      this.audio.sentinelAlert();
      // The alarm bell: every hunter now knows exactly where you are.
      const hunters = world.warden && !world.warden.banished
        ? [...world.sentinels, world.warden] : world.sentinels;
      for (const hunter of hunters) {
        hunter.alert = 1;
        hunter.state = 'chase';
        hunter.repathTimer = 0;
        hunter.lastSeenCell = world.cells[player.cellY][player.cellX];
      }
      this.banner = { text: '⚠ Clockwork snare! Rooted — dash (Space) to tear free!', timer: 2.8 };
      break;
    }
    if (player.portalCooldown <= 0) {
      for (const portal of world.portals) {
        if (Math.hypot(portal.x - player.x, portal.y - player.y) > 0.38) continue;
        const twin = world.portals.find((p) => p.pairId === portal.pairId && p !== portal);
        if (!twin) continue;
        this.particles.burst(player.x, player.y, '#b48cff', 22, 1.8);
        player.x = twin.x;
        player.y = twin.y;
        player.portalCooldown = 1.4;
        this.walkPath = [];
        this.camera.x = player.x;
        this.camera.y = player.y;
        revealAround(world, Math.floor(player.x), Math.floor(player.y), this.lightRadius());
        this.particles.burst(player.x, player.y, '#b48cff', 22, 1.8);
        this.audio.portal();
        this.run.portalUses++;
        if (this.run.portalUses >= 5) this.award('portal-hopper');
        this.showBanner('The brass ring folds the garden in two', 2.2);
        break;
      }
    }
    for (const sw of world.switches) {
      if (!sw.pressed && Math.hypot(sw.x - player.x, sw.y - player.y) < 0.5) this.pressSwitch(sw);
    }
    // The gate.
    const gateDist = Math.hypot(world.gate.x - player.x, world.gate.y - player.y);
    if (gateDist < 0.55) {
      if (this.run.keysHeld >= world.keys.length) this.completeLevel();
      else if (this.run.gateHintCooldown <= 0) {
        this.run.gateHintCooldown = 3;
        this.audio.gateLocked();
        const left = world.keys.length - this.run.keysHeld;
        this.showBanner(`Locked — ${left} brass key${left > 1 ? 's' : ''} still hidden in the hedge`, 2.8);
      }
    }
  }

  completeLevel() {
    const world = this.world;
    const explored = exploredPercent(world);
    const { rank, points } = computeRank({
      seconds: this.run.seconds, parSeconds: world.levelDef.parSeconds,
      shards: this.run.shards, shardsTotal: world.shards.length,
      hearts: this.player.hearts, heartsMax: this.player.heartsMax,
      exploredPercent: explored,
    });
    const score = computeScore({
      shardsValue: this.run.shardValue, seconds: this.run.seconds,
      parSeconds: world.levelDef.parSeconds, hearts: this.player.hearts,
      exploredPercent: explored, multiplier: this.difficulty.scoreMultiplier,
      depth: this.mode === 'endless' ? this.depth : world.levelDef.id,
    });
    this.award('first-gate');
    if (rank === 'S') this.award('s-rank');
    if (explored >= 100) this.award('cartographer');
    if (world.shards.length > 0 && this.run.shards >= world.shards.length) this.award('shard-hoard');
    if (this.player.hearts >= this.player.heartsMax) this.award('untouched');
    if (world.levelDef.biome === 'observatory') this.award('deep-diver');
    if (world.levelDef.id === 12) this.award('heart-of-hedge');
    this.result = {
      seconds: this.run.seconds, steps: this.run.steps, shards: this.run.shards,
      exploredPercent: explored, hearts: this.player.hearts,
      rank, rankPoints: points, score: score.total, scoreParts: score,
      relicsHeld: [...this.run.relicsHeld],
      achievementsEarned: [...this.run.achievementsEarned],
    };
    this.result.improved = recordRun(this.save, {
      mode: this.mode, levelId: world.levelDef.id, depth: this.depth,
      seconds: this.run.seconds, rank, score: score.total,
      shards: this.run.shards, seedLabel: this.seedLabel,
    });
    storeSave(this.save);
    this.particles.burst(world.gate.x, world.gate.y, '#ffd76a', 60, 3);
    this.particles.burst(this.player.x, this.player.y, '#9fd49a', 34, 2.2);
    this.audio.gateOpen();
    this.audio.victory();
    if (this.mode === 'campaign' && world.levelDef.id === 12) {
      this.state = 'campaignComplete';
      return;
    }
    this.nextDepthLabel = this.mode === 'endless'
      ? `Enter — descend to Depth ${this.depth + 1} · Esc — title`
      : this.mode === 'campaign'
        ? `Enter — Depth ${world.levelDef.id + 1}: ${levelById(world.levelDef.id + 1).name} · Esc — title`
        : 'Enter — play again · Esc — title';
    this.state = 'complete';
  }

  advanceAfterComplete() {
    this.audio.uiSelect();
    if (this.mode === 'campaign') {
      const nextId = Math.min(12, this.world.levelDef.id + 1);
      this.depth = nextId;
      this.loadLevel(levelById(nextId), this.seedLabel);
    } else if (this.mode === 'endless') {
      this.depth++;
      this.loadLevel(endlessLevel(this.depth), this.seedLabel);
    } else {
      this.loadLevel(this.world.levelDef, this.seedLabel);
    }
    this.state = 'playing';
    this.showBanner(`${this.world.levelDef.name} — ${this.world.levelDef.intro}`, 4.2);
  }

  updateHover() {
    this.hoverText = '';
    if (!this._proj || this.mousePos.x > VIEW_W || !this.input.mouse.inside) return;
    const target = this._proj.unproject(this.mousePos.x, this.mousePos.y);
    const cx = Math.floor(target.x);
    const cy = Math.floor(target.y);
    const world = this.world;
    if (cx < 0 || cy < 0 || cx >= world.cols || cy >= world.rows) return;
    const near = (item) => Math.floor(item.x) === cx && Math.floor(item.y) === cy;
    if (world.gate.cell.x === cx && world.gate.cell.y === cy) {
      this.hoverText = this.run.keysHeld >= world.keys.length
        ? 'EXIT gate — open! Step through'
        : `EXIT gate — locked (${this.run.keysHeld}/${world.keys.length} keys)`;
    } else if (world.keys.some((k) => !k.taken && near(k))) this.hoverText = 'Brass key — unlocks the gate';
    else if (world.shards.some((s) => !s.taken && near(s))) this.hoverText = 'Star shard — score, and combo if you hurry';
    else if (world.hearts.some((h) => !h.taken && near(h))) this.hoverText = 'Heart blossom — restores a heart';
    else if ((world.relics ?? []).some((r) => !r.taken && near(r))) {
      const found = world.relics.find((r) => !r.taken && near(r));
      const def = relicById(found.relicId);
      this.hoverText = `${def.glyph} Relic — ${def.name}: ${def.blurb}`;
    } else if (world.warden && !world.warden.banished && near(world.warden)) this.hoverText = `♜ Gate Warden — dash-strike it ${world.warden.hp}× to banish`;
    else if (world.sentinels.some((s) => near(s))) this.hoverText = 'Brass sentinel — dash (Space) to stun it';
    else if (world.portals.some(near)) this.hoverText = 'Brass portal ring — step in to fold the garden';
    else if ((world.snares ?? []).some((s) => !s.sprung && near(s))) this.hoverText = 'Clockwork snare — roots you and rings the alarm';
    else if (world.thorns.some(near)) this.hoverText = 'Thorn bed — costs a heart';
    else if (world.switches.some((s) => !s.pressed && near(s))) this.hoverText = 'Vine switch — step on it to open a gate';
    else if (!world.explored[cy][cx]) this.hoverText = 'Unmapped — your lantern has not reached here';
    else this.hoverText = 'Click to walk here · right-click to pin a marker';
  }

  // ---- staged screenshot scenes ---------------------------------------------------
  stageShot(name) {
    this.time = 12.35;
    const placeOnSolution = (fraction, revealFraction) => {
      // A staged run has already pressed its vine switches.
      for (const gate of this.world.vineGates.values()) {
        gate.open = true;
        gate.cell.walls[gate.dir.wall] = false;
        gate.nextCell.walls[gate.dir.opposite] = false;
      }
      this.world.switches.forEach((sw) => { sw.pressed = true; });
      const path = tracePath(this.world.cells, this.world.cols, this.world.rows, this.world.start, this.world.gate.cell);
      const index = clamp(Math.floor(path.length * fraction), 0, path.length - 1);
      const cell = path[index];
      this.player.x = cell.x + 0.5;
      this.player.y = cell.y + 0.5;
      this.player.facing = -0.5;
      const revealUntil = clamp(Math.floor(path.length * revealFraction), 0, path.length - 1);
      for (let i = 0; i <= revealUntil; i++) {
        revealAround(this.world, path[i].x, path[i].y, 2.6);
      }
      revealAround(this.world, cell.x, cell.y, this.difficulty.lightRadius);
      this.camera.x = this.player.x;
      this.camera.y = this.player.y;
      this.clampCamera();
      return path;
    };
    const dressRun = ({ seconds, steps, shards, keys, hearts, stamina, score }) => {
      this.run.seconds = seconds;
      this.run.steps = steps;
      this.run.shards = shards;
      this.run.keysHeld = keys;
      this.run.score = score;
      this.run.combo = 3;
      this.player.hearts = hearts;
      this.player.stamina = stamina;
      this.world.shards.slice(0, shards).forEach((s) => { s.taken = true; });
      this.world.keys.slice(0, keys).forEach((k) => { k.taken = true; });
    };
    if (name === 'title') {
      this.state = 'title';
      this.mode = 'campaign';
      // A veteran gardener's ledger for the poster shot.
      this.save.unlockedLevel = 12;
      this.save.totalShards = 148;
      this.save.achievements = ['first-gate', 's-rank', 'cartographer', 'relic-hunter', 'warden-bane', 'deep-diver'];
      this.save.wardensBanished = 2;
      placeOnSolution(0.42, 0.62);
      this.camera.x = this.world.cols / 2;
      this.camera.y = this.world.rows / 2;
      revealAround(this.world, Math.floor(this.camera.x), Math.floor(this.camera.y), 7);
    } else if (name === 'play') {
      this.mode = 'campaign';
      this.loadLevel(levelById(3), this.seedLabel);
      this.state = 'playing';
      placeOnSolution(0.86, 0.97);
      dressRun({ seconds: 72.4, steps: 186, shards: 5, keys: 1, hearts: 3, stamina: 72, score: 2450 });
      this.run.relicsHeld = ['lantern-heart'];
      this.world.relics.forEach((r) => { r.taken = true; });
      this.banner = { text: '✦ Relic claimed — Lantern Heart: the fog retreats!', timer: 3 };
      if (this.world.sentinels[0]) {
        const s = this.world.sentinels[0];
        s.x = clamp(this.player.x - 2.2, 0.5, this.world.cols - 0.5);
        s.y = clamp(this.player.y + 1.4, 0.5, this.world.rows - 0.5);
        s.state = 'chase';
        s.alert = 1;
      }
    } else if (name === 'deep') {
      this.mode = 'campaign';
      // The twelfth depth: observatory marble, stardust weather, and
      // the crowned Warden itself hunting beside two sentinels.
      this.loadLevel(levelById(12), this.seedLabel);
      this.state = 'playing';
      placeOnSolution(0.52, 0.66);
      dressRun({ seconds: 148.7, steps: 342, shards: 9, keys: 2, hearts: 3, stamina: 58, score: 6130 });
      this.run.relicsHeld = ['shard-magnet', 'gear-oil'];
      this.world.relics.forEach((r) => { r.taken = true; });
      this.banner = { text: '♜ The Gate Warden has seen you — dash-strike it 3×!', timer: 3 };
      this.world.sentinels.slice(0, 2).forEach((s, i) => {
        s.x = clamp(this.player.x + (i === 0 ? 3.4 : -3.6), 0.5, this.world.cols - 0.5);
        s.y = clamp(this.player.y + (i === 0 ? -1.6 : 2.1), 0.5, this.world.rows - 0.5);
        s.state = i === 0 ? 'chase' : 'patrol';
        s.alert = i === 0 ? 1 : 0.4;
      });
      if (this.world.warden) {
        const w = this.world.warden;
        w.x = clamp(this.player.x + 2.1, 0.5, this.world.cols - 0.5);
        w.y = clamp(this.player.y - 0.4, 0.5, this.world.rows - 0.5);
        w.state = 'chase';
        w.alert = 1;
        w.hp = 2;
        w.facing = Math.PI;
      }
    } else if (name === 'victory') {
      this.mode = 'campaign';
      this.loadLevel(levelById(9), this.seedLabel);
      placeOnSolution(0.97, 1);
      // A completionist clear: the whole nave is mapped.
      this.world.explored = this.world.explored.map((row) => row.map(() => true));
      this.world.exploredCount = this.world.cols * this.world.rows;
      dressRun({ seconds: 164.2, steps: 418, shards: 12, keys: 3, hearts: 4, stamina: 84, score: 9840 });
      this.player.x = this.world.gate.x - 0.7;
      this.player.y = this.world.gate.y;
      this.camera.x = this.player.x;
      this.camera.y = this.player.y;
      this.clampCamera();
      this.run.relicsHeld = ['lantern-heart', 'combo-bell'];
      this.world.relics.forEach((r) => { r.taken = true; });
      if (this.world.warden) this.world.warden.banished = true;
      this.result = {
        seconds: 164.2, steps: 418, shards: 12, exploredPercent: exploredPercent(this.world),
        hearts: 4, rank: 'S', score: 9840, improved: { time: true, score: true },
        relicsHeld: ['lantern-heart', 'combo-bell'],
        achievementsEarned: ['s-rank', 'cartographer', 'warden-bane'],
        scoreParts: { shardsValue: 4200, speedBonus: 430, heartBonus: 600, mapBonus: 400, depthBonus: 2000 },
      };
      this.nextDepthLabel = 'Enter — Depth 10: Orrery Steps · Esc — title';
      this.state = 'complete';
      this.particles.burst(this.world.gate.x, this.world.gate.y, '#ffd76a', 46, 2.6);
    }
    // Settle ambient particles deterministically for the render.
    const rng = new SeededRandom(`${this.seedLabel}:shot-settle`);
    void rng;
    for (let i = 0; i < 40; i++) this.particles.update(1 / 30, this.world);
  }
}

const game = new GildedHedgeGame();
window.__gildedHedge = game;
