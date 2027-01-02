import { loadSettings } from '../storage.js';
import { WEATHER_TYPES } from '../data/countries.js';
import { sfx, bindAudioSettings } from './audio.js';
import {
  HALF_L,
  HALF_W,
  FORMATION_DROPS,
  CENTER_SLOTS,
  TUTO_STEPS,
  BASE_SHAPES,
  PRESET_TEAMS,
  clamp,
  getTeamById,
  colorContrastDist,
  buildSquadFromPreset,
  createEmptyMatchStats,
} from './data.js';

export const settings = loadSettings();
if (![8, 9, 11].includes(Number(settings.teamSize))) settings.teamSize = 9;
else settings.teamSize = Number(settings.teamSize);
bindAudioSettings(settings);

let playerRadius = 1.65;
export function getPlayerRadius() {
  return playerRadius;
}

export function getTeamSize() {
  const n = Number(settings.teamSize);
  return [8, 9, 11].includes(n) ? n : 9;
}

export function getFormationPoint(formId, i, isAway) {
  const shape = BASE_SHAPES[formId] || BASE_SHAPES['433'];
  const [bx, by] = shape[i] || [0, 0];
  const key = `${formId}_${isAway ? 'a' : 'h'}${getTeamSize()}`;
  return [bx, CENTER_SLOTS[key] === i ? 0 : by];
}

export function syncPlayerRadius() {
  const sz = getTeamSize();
  playerRadius = sz === 8 ? 1.65 : sz === 9 ? 1.82 : 2.05;
}
syncPlayerRadius();

export const game = {
  state: 'HOME',
  setPieceType: 'KICKOFF',
  cornerSide: 1,
  lastSetPieceWave: -3,
  quickSubPrompted: false,
  fatigueSubPrompted: false,
  subWave: 0,
  subsMade: 0,
  maxSubs: 3,
  tuto: { active: false, stepIdx: 0, awaitingAction: false, phase: 0, runnerId: null, dribbledCount: 0 },
  tutoMatch: { active: false, seenDefenseTip: false, seenBackTip: false },
  half: 1, halfDuration: 90, elapsed: 0, wave: 0, waveTime: 0, waveMax: 24,
  simTimer: 0, simDuration: 3.0, simOutcome: null, simStartMinute: 0, simReason: '', simPlan: null,
  goalPause: 0, kickOffWaiting: false, waveWaiting: false,
  weather: 'CLEAR',
  careerMeta: null,
  careerFixture: null,
  shootout: null,
  matchScorers: [],
  matchStats: createEmptyMatchStats(),
  pendingFullTime: null,
  fullTimeTimer: null,
  rainDrops: Array.from({ length: 48 }, () => ({ x: Math.random(), y: Math.random(), spd: 0.7 + Math.random() * 0.6 })),
  homeTeamId: 'ESP', awayTeamId: 'ITA', homeFormation: '433', awayFormation: '532', homeStratIdx: 3, awayStratIdx: 0,
  paused: false, score: { home: 0, away: 0 },
  homeSquad: buildSquadFromPreset('ESP', 'home'), awaySquad: buildSquadFromPreset('ITA', 'away'),
  get home() { return this.homeSquad.pitch; }, get away() { return this.awaySquad.pitch; },
  ball: {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, spin: 0, startX: 0, startY: 0, targetX: 0, targetY: 0,
    ownerId: null, ownerTeam: null, targetPlayerId: null, passerId: null, isOneTwoPass: false,
    mode: 'NONE', prevMode: 'NONE', flightTime: 0, flightDur: 0.6, looseTimer: 0,
    lobApex: 0, pendingOffside: false, trail: [],
    shotGoalLineY: 0, shotOverBar: false, shotPower: 0.6, gkChecked: false, wallChecked: false,
  },
  gkDiveY: 0, homeGkDiveY: 0, netShake: 0, botNetShake: 0, goalImpactY: 0, camShake: 0, clockAnim: 0,
  camX: 0, camY: 0, camScale: 5.5,
  particles: [],
  impactRings: [],
  selectedMateId: null, preshotMateId: null, pendingStopReport: null, lastEmptyTapTime: 0,
  pendingPass: null, afterGoalTurn: 'HOME',
  pendingSetPiece: null, pendingLoss: null, inputLockTimer: 0,
  activePointers: new Map(),
  slingshot: null,
  shotPreview: null,
  throughPreview: null,
  subPick: { pitchIdx: null, benchIdx: null },
};

export function applyActiveTeamSize() {
  syncPlayerRadius();
  if (game.tuto.active || game.shootout?.active) return;
  const sz = getTeamSize();
  const hDrops = new Set(sz === 11 ? [] : ((FORMATION_DROPS[game.homeFormation] || FORMATION_DROPS['433'])[`h${sz}`] || []));
  const aDrops = new Set(sz === 11 ? [] : ((FORMATION_DROPS[game.awayFormation] || FORMATION_DROPS['442'])[`a${sz}`] || []));

  game.home.forEach((p, i) => { p.hidden = Boolean(p.sentOff) || (i !== 0 && hDrops.has(i)); });
  game.away.forEach((p, i) => { p.hidden = Boolean(p.sentOff) || (i !== 0 && aDrops.has(i)); });

  if (game.ball.ownerId) {
    const owner = game.home.find((p) => p.id === game.ball.ownerId);
    if (owner && !owner.sentOff) owner.hidden = false;
  }
}

export function getActiveWeather() {
  return WEATHER_TYPES[game.weather || 'CLEAR'] || WEATHER_TYPES.CLEAR;
}

export function getTeamMeta(side) {
  if (game.careerMeta && game.careerMeta[side]) return game.careerMeta[side];
  const id = side === 'home' ? game.homeTeamId : game.awayTeamId;
  return getTeamById(id) || (side === 'home' ? PRESET_TEAMS.ESP : PRESET_TEAMS.ITA);
}

export function resolveMatchKits(homeId, awayId) {
  const ht = getTeamMeta('home');
  const at = getTeamMeta('away');
  const homeKit = ht.homeKit;
  const distHome = colorContrastDist(homeKit.shirt, at.homeKit.shirt);
  const distAway = colorContrastDist(homeKit.shirt, at.awayKit.shirt);
  const useAway = (homeId === awayId) || (distHome < 210 && distAway > distHome);
  return { homeKit, awayKit: useAway ? at.awayKit : at.homeKit, awayUsesAlt: useAway };
}

export function rollPlayedMatchEvents(includeInjuries = true) {
  const injuries = [];
  const cards = [];
  if (includeInjuries) {
    const outfield = game.home.filter((p) => p.role !== 'GK');
    if (outfield.length > 0 && Math.random() < 0.08) {
      const p = outfield[Math.floor(Math.random() * outfield.length)];
      injuries.push({ playerId: p.id, name: p.name, weeks: 1 + Math.floor(Math.random() * 3) });
    }
  }
  const seen = new Set();
  const homePool = [...(game.homeSquad?.pitch || []), ...(game.homeSquad?.bench || [])];
  for (const p of homePool) {
    if (!p || seen.has(`h:${p.id}`)) continue;
    if (p.sentOff || p.yellowCard) {
      seen.add(`h:${p.id}`);
      cards.push({ playerId: p.id, name: p.name, type: p.sentOff ? 'R' : 'Y' });
    }
  }
  const awayShort = getTeamMeta('away')?.short || 'ADV';
  const awayPool = [...(game.awaySquad?.pitch || []), ...(game.awaySquad?.bench || [])];
  for (const p of awayPool) {
    if (!p || seen.has(`a:${p.id}`)) continue;
    if (p.sentOff || p.yellowCard) {
      seen.add(`a:${p.id}`);
      cards.push({ playerId: p.id, name: `${p.name} (${awayShort})`, type: p.sentOff ? 'R' : 'Y' });
    }
  }
  return { injuries, cards };
}

export function bumpPlayerStat(p, team, key, val = 1) {
  if (!p || game.tuto.active) return;
  if (!game.matchStats.players[p.id]) {
    game.matchStats.players[p.id] = {
      id: p.id, name: p.name, num: p.num, role: p.role, team,
      goals: 0, assists: 0, shots: 0, onTarget: 0, passesOk: 0, dribbles: 0, saves: 0, tackles: 0,
    };
  }
  game.matchStats.players[p.id][key] = (game.matchStats.players[p.id][key] || 0) + val;
}

let stageWrapRef = null;
export function getStageWrap() {
  if (!stageWrapRef) stageWrapRef = document.getElementById('stageWrap');
  return stageWrapRef;
}

export function spawnParticles(x, y, count = 6, color = 'rgba(240,235,210,0.72)') {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2, spd = 2 + Math.random() * 6.5;
    game.particles.push({ x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, life: 0.3 + Math.random() * 0.22, maxLife: 0.52, color });
  }
}

export function spawnImpactRing(x, y, color = 'rgba(253, 224, 71, 0.85)', maxR = 16, life = 0.34) {
  game.impactRings.push({ x, y, color, maxR, life, maxLife: life });
  if (game.impactRings.length > 18) game.impactRings.shift();
}

export function syncHudControls() {
  const showMatchHud = ['SET_PIECE', 'WAVE_ATTACK', 'SIM_DEFENSE', 'HALF_TIME', 'FULL_TIME'].includes(game.state);
  document.getElementById('matchHud').classList.toggle('hidden', !showMatchHud);
  getStageWrap()?.classList.toggle('def-watch', game.state === 'SIM_DEFENSE' && settings.defMode === 'PITCH');
  const hp = getTeamMeta('home'), ap = getTeamMeta('away');
  const { homeKit, awayKit } = resolveMatchKits(game.homeTeamId, game.awayTeamId);
  document.getElementById('homeCode').textContent = hp.short;
  document.getElementById('awayCode').textContent = ap.short;
  document.getElementById('homeSwatch').style.background = homeKit.shirt;
  document.getElementById('awaySwatch').style.background = awayKit.shirt;
  sfx.setCrowdLevel(showMatchHud ? 0.14 : (game.state === 'TUTORIAL' ? 0.05 : 0));
}

export function getFieldRect() {
  const r = getStageWrap().getBoundingClientRect();
  return { w: r.width, h: r.height, fx: 16, fy: 34, fw: r.width - 32, fh: r.height - 68 };
}

export function getCameraTarget() {
  const f = getFieldRect();
  const limX = HALF_L + 3.5;
  const fullScale = Math.min(f.fw / (HALF_W * 2), f.fh / (limX * 2));
  if (['HOME', 'PRE_MATCH', 'HALF_TIME', 'FULL_TIME'].includes(game.state)) {
    return { x: 0, y: 0, scale: fullScale };
  }

  let targetSpanY = 58;
  let maxSpanY = 70;
  let pinTop = false;
  let pinBottom = false;
  let desiredX = game.ball.x + 16;
  let desiredY = game.ball.y * 0.48;

  if (game.shootout?.active) {
    targetSpanY = 42;
    maxSpanY = 46;
    if (game.shootout.phase === 'SAVE') pinBottom = true;
    else pinTop = true;
    desiredY = 0;
  } else if (game.tuto.active) {
    const curStep = TUTO_STEPS[game.tuto.stepIdx]?.id;
    if (curStep === 'SHOT') {
      targetSpanY = 40;
      maxSpanY = 44;
      pinTop = true;
      desiredY = 0;
    } else {
      targetSpanY = 52;
      maxSpanY = 58;
      desiredX = game.ball.x + 8;
      desiredY = game.ball.y * 0.35;
    }
  } else if (game.state === 'SIM_DEFENSE') {
    targetSpanY = 58;
    maxSpanY = 70;
    pinBottom = true;
    desiredY = game.ball.y * 0.35;
  } else if (game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY') {
    targetSpanY = 42;
    maxSpanY = 46;
    pinTop = true;
    desiredY = 0;
  } else if (game.state === 'SET_PIECE' && game.setPieceType === 'CORNER') {
    targetSpanY = 56;
    maxSpanY = 66;
    pinTop = true;
    desiredY = (game.cornerSide || 1) * 6;
  } else if (game.state === 'SET_PIECE' && game.setPieceType === 'FREE_KICK') {
    targetSpanY = 56;
    maxSpanY = 66;
    pinTop = true;
    desiredY = game.ball.y * 0.25;
  }

  const minFillScale = f.fh / (limX * 2);
  const scale = game.shootout?.active || game.tuto.active || (game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY')
    ? Math.min(f.fw / targetSpanY, f.fh / (targetSpanY * 1.15))
    : Math.min(f.fw / 52, Math.max(f.fw / maxSpanY, minFillScale), f.fh / 60);
  const spanX = f.fh / scale;
  const spanY = f.fw / scale;

  const maxX = Math.max(0, limX - spanX * 0.5);
  const maxY = Math.max(0, HALF_W + 1.5 - spanY * 0.5);
  const targetX = pinTop ? maxX : (pinBottom ? -maxX : desiredX);

  return {
    x: clamp(targetX, -maxX, maxX),
    y: clamp(desiredY, -maxY, maxY),
    scale,
  };
}

export function updateCamera(dt, instant = false) {
  const t = getCameraTarget();
  if (instant || !game.camScale) {
    game.camX = t.x;
    game.camY = t.y;
    game.camScale = t.scale;
    return;
  }
  const k = Math.min(1, dt * (game.state === 'SIM_DEFENSE' ? 4.2 : 3.5));
  game.camX += (t.x - game.camX) * k;
  game.camY += (t.y - game.camY) * k;
  game.camScale += (t.scale - game.camScale) * k;
}

export function toScreen(x, y, z = 0) {
  const f = getFieldRect();
  const s = game.camScale || Math.min(f.fw / (HALF_W * 2), f.fh / (HALF_L * 2));
  const cx = f.fx + f.fw * 0.5;
  const cy = f.fy + f.fh * 0.5;
  return {
    sx: cx + (y - game.camY) * s,
    sy: cy + (game.camX - x) * s - z * s * 0.85,
  };
}

export function toCanon(sx, sy) {
  const f = getFieldRect();
  const s = game.camScale || Math.min(f.fw / (HALF_W * 2), f.fh / (HALF_L * 2));
  const cx = f.fx + f.fw * 0.5;
  const cy = f.fy + f.fh * 0.5;
  return {
    y: game.camY + (sx - cx) / s,
    x: game.camX - (sy - cy) / s,
  };
}

export function getMinute() {
  return Math.min(90, Math.floor(((game.half - 1) * 45) + (game.elapsed / game.halfDuration) * 45));
}

export function computeOffsideLineX() {
  const outfield = game.away.filter((p) => !p.hidden && p.role !== 'GK').map((p) => p.x).sort((a, b) => a - b);
  return Math.max(0, outfield.length >= 2 ? outfield[outfield.length - 2] : (outfield[0] ?? 35));
}

export function showBanner(main, sub, kind = 'goal', durationMs = 1150) {
  const el = document.getElementById('goalFlash');
  el.classList.remove('conceded', 'setpiece');
  if (kind === 'conceded') el.classList.add('conceded');
  if (kind === 'setpiece') el.classList.add('setpiece');
  document.getElementById('goalFlashMain').textContent = main;
  document.getElementById('goalFlashSub').textContent = sub;
  el.classList.add('show');
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(() => el.classList.remove('show'), durationMs);
}

export function showCoachTip(title, text) {
  document.getElementById('tutoHudTitle').textContent = title;
  document.getElementById('tutoHudGoal').textContent = text;
  document.getElementById('tutoStepHud').classList.add('show');
}
