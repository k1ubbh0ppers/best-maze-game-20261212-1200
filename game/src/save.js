// save.js — localStorage persistence: unlocked depths, best times/ranks,
// endless best, daily result and player settings. Everything degrades
// gracefully when storage is unavailable (private mode, file://).

const SAVE_KEY = 'gilded-hedge-save-v1';

export const DEFAULT_SETTINGS = {
  difficulty: 'standard',
  sound: true,
  music: true,
  reduceMotion: false,
  showHints: true,
};

export function freshSave() {
  return {
    unlockedLevel: 1,
    bestTimes: {}, // levelId -> seconds
    bestRanks: {}, // levelId -> 'S'|'A'|'B'|'C'
    bestScores: {}, // levelId -> score
    completedLevels: [],
    endlessBestDepth: 0,
    endlessBestScore: 0,
    dailyBest: {}, // seedLabel -> seconds
    totalShards: 0,
    totalRuns: 0,
    achievements: [], // achievement ids, in the order they bloomed
    totalRelics: 0,
    wardensBanished: 0,
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function loadSave(storage = safeStorage()) {
  if (!storage) return freshSave();
  try {
    const raw = storage.getItem(SAVE_KEY);
    if (!raw) return freshSave();
    const parsed = JSON.parse(raw);
    const base = freshSave();
    return {
      ...base,
      ...parsed,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      bestTimes: parsed.bestTimes ?? {},
      bestRanks: parsed.bestRanks ?? {},
      bestScores: parsed.bestScores ?? {},
      dailyBest: parsed.dailyBest ?? {},
      completedLevels: Array.isArray(parsed.completedLevels) ? parsed.completedLevels : [],
      achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
    };
  } catch {
    return freshSave();
  }
}

export function storeSave(save, storage = safeStorage()) {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const RANK_ORDER = { S: 4, A: 3, B: 2, C: 1 };

/**
 * Record a finished run. Returns which records improved so the victory
 * screen can celebrate honestly ("New best time!").
 */
export function recordRun(save, result) {
  const improved = { time: false, rank: false, score: false, unlock: false, depth: false };
  save.totalRuns++;
  save.totalShards += result.shards ?? 0;
  if (result.mode === 'campaign' || result.mode === 'timetrial' || result.mode === 'levels') {
    const id = result.levelId;
    if (id >= 1 && id <= 12) {
      if (!save.completedLevels.includes(id)) save.completedLevels.push(id);
      if (id + 1 > save.unlockedLevel && id < 12) {
        save.unlockedLevel = id + 1;
        improved.unlock = true;
      }
      if (save.bestTimes[id] === undefined || result.seconds < save.bestTimes[id]) {
        save.bestTimes[id] = result.seconds;
        improved.time = true;
      }
      if ((RANK_ORDER[result.rank] ?? 0) > (RANK_ORDER[save.bestRanks[id]] ?? 0)) {
        save.bestRanks[id] = result.rank;
        improved.rank = true;
      }
      if (result.score > (save.bestScores[id] ?? 0)) {
        save.bestScores[id] = result.score;
        improved.score = true;
      }
    }
  }
  if (result.mode === 'endless') {
    if (result.depth > save.endlessBestDepth) {
      save.endlessBestDepth = result.depth;
      improved.depth = true;
    }
    if (result.score > save.endlessBestScore) save.endlessBestScore = result.score;
  }
  if (result.mode === 'daily' && result.seedLabel) {
    if (save.dailyBest[result.seedLabel] === undefined || result.seconds < save.dailyBest[result.seedLabel]) {
      save.dailyBest[result.seedLabel] = result.seconds;
      improved.time = true;
    }
  }
  return improved;
}

/** Rank from time vs par, shards gathered and hearts kept. */
export function computeRank({ seconds, parSeconds, shards, shardsTotal, hearts, heartsMax, exploredPercent }) {
  let points = 0;
  const ratio = parSeconds > 0 ? seconds / parSeconds : 1;
  if (ratio <= 0.75) points += 40;
  else if (ratio <= 1) points += 32;
  else if (ratio <= 1.4) points += 22;
  else if (ratio <= 2) points += 12;
  else points += 5;
  points += shardsTotal > 0 ? Math.round((shards / shardsTotal) * 30) : 30;
  points += heartsMax > 0 ? Math.round((hearts / heartsMax) * 20) : 0;
  points += Math.round(Math.min(100, exploredPercent) / 10);
  const rank = points >= 88 ? 'S' : points >= 72 ? 'A' : points >= 52 ? 'B' : 'C';
  return { rank, points };
}

/** Score: shards, speed bonus, hearts, mapping, difficulty multiplier. */
export function computeScore({ shardsValue, seconds, parSeconds, hearts, exploredPercent, multiplier = 1, depth = 1 }) {
  const speedBonus = Math.max(0, Math.round((parSeconds - seconds) * 12));
  const heartBonus = hearts * 150;
  const mapBonus = exploredPercent * 4;
  const depthBonus = (depth - 1) * 250;
  const total = Math.round((shardsValue + speedBonus + heartBonus + mapBonus + depthBonus) * multiplier);
  return { total, speedBonus, heartBonus, mapBonus, depthBonus };
}
