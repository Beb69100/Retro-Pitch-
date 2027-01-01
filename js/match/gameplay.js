import { computeTactics, resetTacticsAI } from '../tacticsAI.js';
import { getMatchTraitModifiers } from '../career/traits.js';
import { sfx } from './audio.js';
import {
  HALF_L,
  HALF_W,
  GOAL_HALF_W,
  TUTO_STEPS,
  STRATEGIES,
  FORMATION_DEF_BONUS,
  clamp,
  distPt,
  distPointToSegment,
} from './data.js';
import {
  game,
  settings,
  getPlayerRadius,
  getFormationPoint,
  applyActiveTeamSize,
  getActiveWeather,
  getTeamMeta,
  bumpPlayerStat,
  spawnParticles,
  spawnImpactRing,
  syncHudControls,
  updateCamera,
  toScreen,
  toCanon,
  getMinute,
  computeOffsideLineX,
  showBanner,
  showCoachTip,
} from './state.js';
import {
  clearReplayBuffer,
  recordReplayFrame,
  recordPostGoalFrame,
  onGoalScoredForReplay,
  startPendingReplay,
  isReplayActive,
  stepReplay,
} from './replay.js';

const OFFSIDE_MARGIN = 0.4;     // bride des coéquipiers derrière la ligne
const OFFSIDE_TOLERANCE = 0.4;  // seuil de la faute (ancienne marge : 1.4 / bride 1.2)

// Bride un coéquipier derrière la ligne de hors-jeu ; recul progressif (8 m/s max) si la ligne remonte
function limitToOffside(curX, wantedX, cap, dt) {
  if (curX > cap) return Math.max(cap, curX - 8 * dt);
  return Math.min(wantedX, cap);
}

let hooks = {
  showTutoModal: () => {},
  reportTutoAction: () => {},
  openOverlay: () => {},
  onQuickSubPrompt: () => {},
  onCornerReady: () => {},
};

export function bindGameplayHooks(nextHooks = {}) {
  hooks = { ...hooks, ...nextHooks };
}

function getSetPieceTaker(kind, fallbackIdx) {
  const prefId = game.careerMeta?.home?.setPieces?.[kind];
  if (prefId) {
    const found = game.home.find((p) => !p.hidden && !p.sentOff && p.id === prefId && p.role !== 'GK');
    if (found) return found;
  }
  const fb = game.home[fallbackIdx];
  if (fb && !fb.hidden && !fb.sentOff && fb.role !== 'GK') return fb;
  return game.home.find((p) => !p.hidden && !p.sentOff && p.role !== 'GK') || game.home[fallbackIdx];
}

/* =========================================================================
   SÉANCE DE TIRS AU BUT SUR LE TERRAIN (COUPE / EUROPE)
   ========================================================================= */
function isPitchShootoutOver(so) {
  const myLeft = Math.max(0, 5 - so.myKicks);
  const oppLeft = Math.max(0, 5 - so.oppKicks);
  if (so.myScore > so.oppScore + oppLeft) return { over: true, won: true };
  if (so.oppScore > so.myScore + myLeft) return { over: true, won: false };
  if (so.myKicks >= 5 && so.oppKicks >= 5 && so.myKicks === so.oppKicks && so.myScore !== so.oppScore) {
    return { over: true, won: so.myScore > so.oppScore };
  }
  if (so.myKicks >= 12 && so.oppKicks >= 12) {
    if (so.myScore !== so.oppScore) return { over: true, won: so.myScore > so.oppScore };
    const myGk = game.home[0]?.stats?.gk ?? game.home[0]?.ovr ?? 75;
    const oppGk = game.away[0]?.stats?.gk ?? game.away[0]?.ovr ?? 75;
    return { over: true, won: myGk >= oppGk };
  }
  return { over: false, won: false };
}

function setupShootoutTurn() {
  const so = game.shootout;
  if (!so || !so.active) return;
  game.shotPreview = null;
  game.slingshot = null;
  game.activePointers.clear();
  game.pendingPass = null;
  game.preshotMateId = null;
  game.ball.trail = [];
  game.ball.vx = 0; game.ball.vy = 0; game.ball.z = 0;
  game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE';
  game.ball.isCornerCross = false;
  game.inputLockTimer = 0.25;

  game.home.forEach((p) => {
    p.hidden = true; p.vx = 0; p.vy = 0; p.speed = 0; p.stopped = true;
    p.fallTimer = 0; p.tackleTimer = 0; p.diveTimer = 0;
  });
  game.away.forEach((p) => {
    p.hidden = true; p.vx = 0; p.vy = 0; p.speed = 0;
    p.fallTimer = 0; p.tackleTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false;
  });

  if (so.phase === 'SHOOT') {
    const takerIdx = 1 + ((so.myKicks + 8) % 10);
    const prefPenId = so.myKicks === 0 ? game.careerMeta?.home?.setPieces?.pen : null;
    const prefTaker = prefPenId ? game.home.find((p) => p.id === prefPenId && p.role !== 'GK' && !p.sentOff) : null;
    const taker = prefTaker || game.home[takerIdx] || game.home[9];
    const awayGk = game.away[0];
    const penX = HALF_L - 11;
    taker.hidden = false; taker.x = penX - 1.8; taker.y = 0;
    awayGk.hidden = false; awayGk.x = HALF_L - 0.9; awayGk.y = 0;
    game.ball.x = penX; game.ball.y = 0;
    game.ball.ownerId = taker.id; game.ball.ownerTeam = 'home';
    game.state = 'SET_PIECE';
    game.setPieceType = 'PENALTY';
    game.kickOffWaiting = true;
    game.waveWaiting = false;
    updateCamera(0, true);
    showBanner(`T.A.B. (${so.myScore}-${so.oppScore})`, `Ton tir #${so.myKicks + 1} (${taker.name}) · Glisse vers un coin`, 'setpiece', 1400);
  } else {
    const shooterIdx = 1 + ((so.oppKicks + 8) % 10);
    const shooter = game.away[shooterIdx] || game.away[9];
    const homeGk = game.home[0];
    const penX = -HALF_L + 11;
    shooter.hidden = false; shooter.x = penX + 1.8; shooter.y = 0;
    homeGk.hidden = false; homeGk.x = -HALF_L + 0.9; homeGk.y = 0;
    game.ball.x = penX; game.ball.y = 0;
    game.ball.ownerId = shooter.id; game.ball.ownerTeam = 'away';
    so.awaitingSaveInput = true;
    so.aiShot = null;
    game.state = 'SET_PIECE';
    game.setPieceType = 'PENALTY';
    game.kickOffWaiting = false;
    game.waveWaiting = false;
    updateCamera(0, true);
    showBanner(`T.A.B. (${so.myScore}-${so.oppScore})`, 'À toi de plonger ! Touche Gauche / Centre / Droite', 'setpiece', 1500);
  }
  syncHudControls();
}

export function startPitchShootout(onComplete) {
  game.shootout = {
    active: true,
    phase: 'SHOOT',
    myScore: 0,
    oppScore: 0,
    myKicks: 0,
    oppKicks: 0,
    pauseTimer: 0,
    awaitingSaveInput: false,
    aiShot: null,
    onComplete,
  };
  document.getElementById('simCard')?.classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard')?.classList.remove('show', 'offside', 'safe');
  setupShootoutTurn();
}

export function handleShootoutSaveInput(normX) {
  const so = game.shootout;
  if (!so || !so.active || so.phase !== 'SAVE' || !so.awaitingSaveInput) return;
  so.awaitingSaveInput = false;

  const homeGk = game.home[0];
  const shooter = game.away.find((p) => p.id === game.ball.ownerId) || game.away[9];
  const shOff = clamp(shooter?.stats?.offense ?? shooter?.stats?.shooting ?? shooter?.ovr ?? 75, 48, 96);
  const shFactor = (shOff - 75) / 20;
  const diveY = normX < 0.36 ? -GOAL_HALF_W + 0.65 : (normX > 0.64 ? GOAL_HALF_W - 0.65 : 0);
  const cornerOffset = clamp(0.75 - shFactor * 0.22, 0.48, 1.05);
  const aiChoices = [-GOAL_HALF_W + cornerOffset, 0, GOAL_HALF_W - cornerOffset];
  const pickIdx = (Math.random() < clamp(0.66 + shFactor * 0.12, 0.55, 0.82))
    ? (Math.random() < 0.5 ? 0 : 2)
    : 1;
  const jitter = clamp(0.45 - shFactor * 0.14, 0.26, 0.65);
  const aiTargetY = aiChoices[pickIdx] + (Math.random() - 0.5) * jitter * 2;
  const missProb = clamp(0.085 - (shOff - 75) * 0.0024, 0.035, 0.155);
  const aiMiss = Math.random() < missProb;
  const finalY = aiMiss
    ? (Math.random() < 0.5 ? -GOAL_HALF_W - 1.6 : GOAL_HALF_W + 1.6)
    : clamp(aiTargetY, -GOAL_HALF_W + 0.3, GOAL_HALF_W - 0.3);

  sfx.shot();
  homeGk.diveTimer = 0.75;
  homeGk.diveDir = diveY >= 0 ? 1 : -1;
  game.homeGkDiveY = diveY;

  so.aiShot = {
    t: 0,
    dur: clamp(0.48 - shFactor * 0.045, 0.42, 0.54),
    startX: -HALF_L + 11,
    startY: 0,
    targetX: -HALF_L - 1.8,
    targetY: finalY,
    diveY,
    aiMiss,
    shooterPenalty: clamp(shFactor * 0.16, -0.15, 0.18),
    resolved: false,
  };
}

function finishShootoutKick(scored, label) {
  const so = game.shootout;
  if (!so || !so.active) return;

  if (so.phase === 'SHOOT') {
    so.myKicks += 1;
    if (scored) so.myScore += 1;
  } else {
    so.oppKicks += 1;
    if (scored) so.oppScore += 1;
  }

  const chk = isPitchShootoutOver(so);
  showBanner(label, `Tirs au but : ${so.myScore} - ${so.oppScore}`, scored ? (so.phase === 'SHOOT' ? 'goal' : 'conceded') : 'setpiece', 1100);

  if (chk.over) {
    so.pauseTimer = 1.25;
    so.finishedResult = { myScore: so.myScore, oppScore: so.oppScore, won: chk.won };
  } else {
    so.phase = so.phase === 'SHOOT' ? 'SAVE' : 'SHOOT';
    so.pauseTimer = 1.15;
  }
}

/* =========================================================================
   COUPS DE PIED ARRÊTÉS (ENGAGEMENT, COUP FRANC, PÉNALTY, CORNER)
   ========================================================================= */
function applyKickOffPlacement() {
  const isFreshMatch = game.half === 1 && game.wave <= 1;
  const homeSlots = [[-49,0],[-33,-21],[-36,-8],[-36,8],[-33,21],[-14,-14],[-18,0],[-14,14],[0,-11],[-1.4,0],[0,11]];
  const awaySlots = [[49,0],[33,-21],[36,-8],[36,8],[33,21],[15,-16],[13,0],[15,16],[12,-12],[12,0],[12,12]];
  game.home.forEach((p, i) => {
    if (isFreshMatch) { p.yellowCard = false; p.sentOff = false; }
    p.hidden = Boolean(p.sentOff); p.x = homeSlots[i][0]; p.y = homeSlots[i][1]; p.vx = 0; p.vy = 0; p.speed = 0;
    p.graceTimer = 1.2; p.contactTimer = 0; p.boxTimer = 0; p.tackleTimer = 0; p.fallTimer = 0;
    p.diveTimer = 0; p.callRunTimer = 0; p.stopped = false; p.autoRun = false; p.oneTwoTarget = false;
  });
  game.away.forEach((p, i) => {
    if (isFreshMatch) { p.yellowCard = false; p.sentOff = false; }
    p.hidden = Boolean(p.sentOff); p.x = awaySlots[i][0]; p.y = awaySlots[i][1]; p.vx = 0; p.vy = 0; p.speed = 0;
    p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false;
  });
  const koCarrier = (!game.home[9]?.sentOff ? game.home[9] : game.home.find((p, i) => i > 0 && !p.sentOff)) || game.home[9];
  game.home.forEach((p) => { p.facing = 0; });
  game.away.forEach((p) => { p.facing = Math.PI; });
  koCarrier.x = -1.4; koCarrier.y = 0;
  game.ball.x = -1.4; game.ball.y = 0; game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = [];
  game.ball.ownerId = koCarrier.id; game.ball.ownerTeam = 'home';
  game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE';
  game.ball.passerId = null; game.ball.targetPlayerId = null; game.ball.isOneTwoPass = false; game.ball.isCornerCross = false;
  game.preshotMateId = null;
  applyActiveTeamSize();
  game.home.forEach((p) => { if (p.sentOff) p.hidden = true; });
  game.away.forEach((p) => { if (p.sentOff) p.hidden = true; });
  game.pendingStopReport = null; game.slingshot = null; game.shotPreview = null; game.simPlan = null;
  game.kickOffWaiting = true; game.waveWaiting = false; game.setPieceType = 'KICKOFF'; game.state = 'SET_PIECE';
  separateInitialPlayers({ minDist: 3.9, carrierMargin: 4.5, isKickOff: true });
  updateCamera(0, true);
  hooks.onCornerReady(false);
  syncHudControls();
}

function queueSetPiece(type, fouledPlayer, fx, fy, fouler = null) {
  sfx.whistle(true);
  sfx.crowdReact('DRIBBLE');
  game.pendingPass = null;
  game.preshotMateId = null;
  game.pendingStopReport = null;
  game.shotPreview = null;
  game.slingshot = null;
  game.activePointers.clear();
  if (fouledPlayer) {
    fouledPlayer.sprintHeld = false;
    fouledPlayer.stopped = true;
  }
  game.ball.mode = 'NONE';
  game.ball.isCornerCross = false;
  game.ball.trail = [];
  game.inputLockTimer = 1.65;
  game.pendingSetPiece = { type, player: fouledPlayer, x: fx, y: fy, timer: 1.15 };

  // Carton en direct sur la faute adverse
  let cardNote = '';
  const isPen = type === 'PENALTY';
  if (fouler && !fouler.sentOff && !game.tuto.active) {
    const roll = Math.random();
    if (isPen && roll < 0.12) {
      fouler.sentOff = true;
      fouler.hidden = true;
      cardNote = ` · 🟥 ${fouler.name} expulsé !`;
    } else if (roll < (isPen ? 0.58 : 0.42)) {
      if (fouler.yellowCard) {
        fouler.sentOff = true;
        fouler.hidden = true;
        cardNote = ` · 🟨🟥 2e jaune, ${fouler.name} expulsé !`;
      } else {
        fouler.yellowCard = true;
        cardNote = ` · 🟨 ${fouler.name}`;
      }
    }
  }

  showBanner(
    isPen ? 'FAUTE · PÉNALTY !' : 'FAUTE !',
    isPen
      ? `Faute sur ${fouledPlayer.name}${cardNote}`
      : `Coup franc sur ${fouledPlayer.name}${cardNote}`,
    'setpiece',
    1250
  );
}

export function startCorner(side = 1) {
  sfx.whistle(false);
  sfx.crowdReact('DRIBBLE');
  if (!game.tuto.active) game.matchStats.home.setPieces += 1;
  game.lastSetPieceWave = game.wave;
  game.cornerSide = side >= 0 ? 1 : -1;
  game.setPieceType = 'CORNER';
  game.kickOffWaiting = true;
  game.waveWaiting = false;
  game.state = 'SET_PIECE';
  game.waveTime = 0;
  game.slingshot = null; game.shotPreview = null; game.activePointers.clear(); game.preshotMateId = null;
  game.inputLockTimer = 0.25;
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');

  const cornerX = HALF_L - 1.2;
  const cornerY = game.cornerSide * (HALF_W - 1.4);
  const taker = getSetPieceTaker('cor', 7);
  const cs = game.cornerSide;
  // Placement lisible : 4 zones nettes dans la surface (1er poteau, penalty, 2e poteau, retrait axe) sans chevauchement
  const boxTargets = [
    [HALF_L - 7.8, cs * 6.8],    // 1er poteau
    [HALF_L - 10.8, 0],          // point de penalty
    [HALF_L - 8.4, -cs * 7.2],   // 2e poteau
    [HALF_L - 17.6, cs * 2.2],   // retrait entrée de surface
  ];
  // 4 monteurs prioritaires (BU + 2 DC + ailier opposé) ; les autres couvrent le bord/contre
  const boxOrder = [9, 2, 3, 8, 10, 5, 6, 7];
  const boxMap = new Map();
  let bIdx = 0;
  for (const idx of boxOrder) {
    if (bIdx >= boxTargets.length) break;
    const pl = game.home[idx];
    if (pl && pl.id !== taker.id && !pl.sentOff) {
      boxMap.set(pl.id, boxTargets[bIdx++]);
    }
  }
  game.home.forEach((p, i) => {
    p.hidden = Boolean(p.sentOff); p.vx = 0; p.vy = 0; p.speed = 0; p.stopped = true;
    p.callRunTimer = 0; p.contactTimer = 0; p.boxTimer = 0; p.fallTimer = 0; p.oneTwoTarget = false;
    if (i === 0) { p.x = -49; p.y = 0; }
    else if (p.id === taker.id) { p.x = cornerX - 0.8; p.y = cornerY; }
    else if (boxMap.has(p.id)) {
      const [bx, by] = boxMap.get(p.id);
      p.x = bx; p.y = by;
    } else if (i === 1 || i === 4) {
      // Latéraux en couverture du contre à la ligne médiane
      p.x = 2; p.y = i === 1 ? -12 : 12;
    } else {
      // Soutien très espacé loin de la surface pour aérer le corner
      p.x = HALF_L - 25.5; p.y = (i % 2 === 0 ? -10.5 : 10.5);
    }
  });

  const defMarkOrder = [2, 3, 4, 5];
  game.away.forEach((p, i) => {
    p.hidden = Boolean(p.sentOff); p.vx = 0; p.vy = 0; p.speed = 0;
    p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false;
    if (i === 0) { p.x = HALF_L - 1.5; p.y = game.cornerSide * 1.1; }
    else if (i === 9) {
      // Attaquant adverse prêt à partir en contre à la ligne médiane
      p.x = 4; p.y = 0;
    } else if (defMarkOrder.includes(i)) {
      const mIdx = defMarkOrder.indexOf(i);
      const markTgt = boxTargets[mIdx];
      p.x = clamp(markTgt[0] + 2.4, HALF_L - 16.0, HALF_L - 4.4);
      p.y = clamp(markTgt[1] + (mIdx % 2 === 0 ? -1.1 : 1.1), -13.5, 13.5);
    } else {
      // Milieux adverses hors de la surface pour éviter l'attroupement
      p.x = HALF_L - 21.5; p.y = (i % 2 === 0 ? -9.5 : 9.5);
    }
  });

  game.ball.x = cornerX; game.ball.y = cornerY; game.ball.z = 0;
  game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = [];
  game.ball.ownerId = taker.id; game.ball.ownerTeam = 'home';
  game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.isCornerCross = false;
  applyActiveTeamSize();
  game.home.forEach((p) => {
    if (p.sentOff) p.hidden = true;
    p.facing = p.id === taker.id ? Math.atan2(-cornerY, -6) : 0;
  });
  game.away.forEach((p) => {
    if (p.sentOff) p.hidden = true;
    p.facing = Math.PI;
  });
  separateInitialPlayers({ minDist: 4.4, carrierMargin: 5.5 });
  updateCamera(0, true);
  syncHudControls();
  showBanner('CORNER !', `${taker.name} au corner · Touche un coéquipier libre`, 'setpiece', 1400);
}

export function executeCornerZone() {}

function doAutoCornerHeader(receiver) {
  if (!receiver) return;
  if (!game.tuto.active && !game.shootout?.active) {
    game.matchStats.home.shots += 1;
    bumpPlayerStat(receiver, 'home', 'shots');
  }
  sfx.shot();
  spawnParticles(receiver.x, receiver.y, 10, 'rgba(255,248,220,0.85)');

  const off = receiver.stats?.offense ?? receiver.stats?.shooting ?? 75;
  const str = receiver.stats?.strength ?? receiver.ovr ?? 75;
  const headerSkill = (off * 0.55 + str * 0.45);

  let closestDef = Infinity;
  for (const o of game.away) {
    if (o.hidden || o.role === 'GK' || o.fallTimer > 0) continue;
    closestDef = Math.min(closestDef, distPt(receiver.x, receiver.y, o.x, o.y));
  }
  const pressPen = closestDef < 4.2 ? ((4.2 - closestDef) / 4.2) * 2.4 : 0;
  const spread = clamp(2.55 - (headerSkill - 70) * 0.035 + pressPen, 1.0, 4.1);

  const aimSide = receiver.y >= 0 ? -1 : 1;
  const targetCornerY = aimSide * (GOAL_HALF_W - 1.2);
  const goalLineY = clamp(targetCornerY + (Math.random() - 0.5) * 2 * spread, -HALF_W + 1, HALF_W - 1);
  const isOverBar = Math.random() < clamp(0.22 - (headerSkill - 75) * 0.003 + (pressPen * 0.045), 0.10, 0.36);

  const endX = isOverBar ? HALF_L + 6.5 : HALF_L + 2.4;
  const distGoalX = Math.max(1.5, HALF_L - receiver.x);
  const endY = clamp(receiver.y + (goalLineY - receiver.y) * ((endX - receiver.x) / distGoalX), -HALF_W - 2, HALF_W + 2);

  const gk = game.away[0];
  gk.rushing = false;
  game.gkDiveY = Math.abs(goalLineY) <= GOAL_HALF_W + 2.0
    ? clamp(goalLineY, -GOAL_HALF_W + 0.3, GOAL_HALF_W - 0.3)
    : clamp(goalLineY * 0.45, -GOAL_HALF_W + 0.35, GOAL_HALF_W - 0.35);
  gk.diveDelay = clamp(0.08 - ((gk.stats.gk || 80) - 80) * 0.0015, 0.03, 0.12);
  gk.diveTimer = 0.75;
  gk.diveDir = game.gkDiveY >= gk.y ? 1 : -1;

  const worldDx = endX - receiver.x, worldDy = endY - receiver.y;
  const d = Math.max(1, Math.hypot(worldDx, worldDy));
  receiver.kickTimer = 0.34;
  receiver.facing = Math.atan2(worldDy, worldDx);

  game.ball.passerId = receiver.id;
  game.ball.ownerId = null; game.ball.ownerTeam = null; game.ball.targetPlayerId = null;
  game.ball.mode = 'SHOT'; game.ball.prevMode = 'SHOT';
  game.ball.startX = receiver.x; game.ball.startY = receiver.y;
  game.ball.targetX = endX; game.ball.targetY = endY;
  game.ball.flightTime = 0; game.ball.flightDur = clamp(d / 52, 0.25, 0.65);
  game.ball.lobApex = isOverBar ? 5.8 : 1.25;
  game.ball.pendingOffside = false; game.ball.trail = [];
  game.ball.shotGoalLineY = goalLineY;
  game.ball.shotOverBar = isOverBar;
  game.ball.shotPower = 0.68;
  game.ball.gkChecked = false;
  game.ball.wallChecked = true;
}

function startPenalty(fouledPlayer, silent = false) {
  if (!silent) { sfx.whistle(true); sfx.crowdReact('DRIBBLE'); }
  if (!game.tuto.active) game.matchStats.home.setPieces += 1;
  game.lastSetPieceWave = game.wave;
  game.setPieceType = 'PENALTY'; game.kickOffWaiting = true; game.waveWaiting = false; game.state = 'SET_PIECE'; game.waveTime = 0;
  game.slingshot = null; game.shotPreview = null; game.activePointers.clear(); game.preshotMateId = null;
  game.inputLockTimer = Math.max(game.inputLockTimer, 0.55);
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');

  const taker = getSetPieceTaker('pen', 9), penX = HALF_L - 11;
  game.home.forEach((p, i) => {
    p.hidden = Boolean(p.sentOff); p.vx = 0; p.vy = 0; p.speed = 0; p.stopped = true;
    p.callRunTimer = 0; p.contactTimer = 0; p.boxTimer = 0; p.fallTimer = 0; p.oneTwoTarget = false;
    if (i === 0) { p.x = -49; p.y = 0; }
    else if (p.id === taker.id) { p.x = penX - 1.8; p.y = 0; }
    else { p.x = HALF_L - 19.5 - (i % 3) * 3; p.y = (i - 5) * 5.2; }
  });
  game.away.forEach((p, i) => {
    p.hidden = Boolean(p.sentOff); p.vx = 0; p.vy = 0; p.speed = 0;
    p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false;
    if (i === 0) { p.x = HALF_L - 0.9; p.y = 0; }
    else { p.x = HALF_L - 18.2 - (i % 2) * 2.5; p.y = (i - 5) * 4.8; }
  });

  game.ball.x = penX; game.ball.y = 0; game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = [];
  game.ball.ownerId = taker.id; game.ball.ownerTeam = 'home'; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.isCornerCross = false;
  applyActiveTeamSize();
  game.home.forEach((p) => { if (p.sentOff) p.hidden = true; p.facing = 0; });
  game.away.forEach((p) => { if (p.sentOff) p.hidden = true; p.facing = Math.PI; });
  separateInitialPlayers({ minDist: 3.8, carrierMargin: 5.0 });
  updateCamera(0, true);
  syncHudControls();
  showBanner('PÉNALTY !', `${taker.name} s'élance · Glisse vers un coin du but`, 'setpiece', 1800);
}

function startFreeKick(fx, fy, fouledPlayer, silent = false) {
  if (!silent) { sfx.whistle(true); sfx.crowdReact('DRIBBLE'); }
  if (!game.tuto.active) game.matchStats.home.setPieces += 1;
  game.lastSetPieceWave = game.wave;
  game.setPieceType = 'FREE_KICK'; game.kickOffWaiting = true; game.waveWaiting = false; game.state = 'SET_PIECE'; game.waveTime = 0;
  game.slingshot = null; game.shotPreview = null; game.throughPreview = null; game.activePointers.clear(); game.preshotMateId = null;
  game.inputLockTimer = Math.max(game.inputLockTimer, 0.55);
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');

  const kickX = clamp(fx, 10, HALF_L - 18.5), kickY = clamp(fy, -25, 25), taker = getSetPieceTaker('fk', 7);
  const atkSpots = [
    [HALF_L - 12, -11], [HALF_L - 10, 0], [HALF_L - 12, 11],
    [kickX - 4, kickY > 0 ? -12 : 12], [kickX - 10, 0],
  ];
  let spotIdx = 0;
  game.home.forEach((p, i) => {
    p.hidden = Boolean(p.sentOff); p.vx = 0; p.vy = 0; p.speed = 0; p.stopped = true;
    p.callRunTimer = 0; p.contactTimer = 0; p.boxTimer = 0; p.fallTimer = 0; p.oneTwoTarget = false;
    if (i === 0) { p.x = -49; p.y = 0; }
    else if (p.id === taker.id) { p.x = kickX - 1.6; p.y = kickY; }
    else if (i >= 5 && spotIdx < atkSpots.length) {
      p.x = atkSpots[spotIdx][0]; p.y = atkSpots[spotIdx][1]; spotIdx++;
    } else { p.x = -12; p.y = (i - 2.5) * 10; }
  });

  const toGoalX = HALF_L - kickX, toGoalY = 0 - kickY;
  const distG = Math.max(1, Math.hypot(toGoalX, toGoalY));
  const ux = toGoalX / distG, uy = toGoalY / distG, px = -uy, py = ux;
  const wallX = kickX + ux * 9.2, wallY = kickY + uy * 9.2;
  const wallIndices = [2, 3, 5];

  game.away.forEach((p, i) => {
    p.hidden = Boolean(p.sentOff); p.vx = 0; p.vy = 0; p.speed = 0;
    p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false;
    if (i === 0) { p.x = HALF_L - 1.4; p.y = clamp(kickY * 0.12, -2.5, 2.5); }
    else if (wallIndices.includes(i)) {
      const offset = (wallIndices.indexOf(i) - 1) * 2.5;
      p.x = clamp(wallX + px * offset, 0, HALF_L - 3);
      p.y = clamp(wallY + py * offset, -HALF_W + 2, HALF_W - 2);
    } else {
      p.x = HALF_L - 14 + (i % 2) * 3;
      p.y = (i - 5) * 5.2;
    }
  });

  game.ball.x = kickX; game.ball.y = kickY; game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = [];
  game.ball.ownerId = taker.id; game.ball.ownerTeam = 'home'; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.isCornerCross = false;
  applyActiveTeamSize();
  game.home.forEach((p) => {
    if (p.sentOff) p.hidden = true;
    p.facing = p.id === taker.id ? Math.atan2(toGoalY, toGoalX) : 0;
  });
  game.away.forEach((p) => {
    if (p.sentOff) p.hidden = true;
    p.facing = Math.PI;
  });
  separateInitialPlayers({ minDist: 3.8, carrierMargin: 5.5, preserveWall: true });
  updateCamera(0, true);
  syncHudControls();
  showBanner('COUP FRANC !', `${taker.name} au ballon · Tire au-dessus du mur ou centre`, 'setpiece', 1800);
}

export function startWave(isKickOff = false) {
  game.wave += 1; game.waveTime = 0; game.gkDiveY = 0; game.homeGkDiveY = 0;
  resetTacticsAI();
  clearReplayBuffer();
  hooks.onCornerReady(false);
  game.pendingSetPiece = null; game.pendingLoss = null; game.inputLockTimer = 0;
  game.preshotMateId = null;
  game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.looseTimer = 0;
  game.ball.trail = []; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE';
  game.ball.passerId = null; game.ball.targetPlayerId = null; game.ball.isOneTwoPass = false; game.ball.isCornerCross = false;
  game.pendingStopReport = null; game.pendingPass = null; game.slingshot = null; game.shotPreview = null; game.throughPreview = null; game.simPlan = null;
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');
  if (isKickOff) { applyKickOffPlacement(); return; }
  game.kickOffWaiting = false; game.waveWaiting = true; game.setPieceType = 'KICKOFF';

  const starts = [
    { x: -46, y: 0, owner: 0, shiftX: -4 },
    { x: -31, y: -9, owner: 2, shiftX: -2 },
    { x: -24, y: 20, owner: 4, shiftX: 2 },
    { x: -14, y: -12, owner: 5, shiftX: 6 },
    { x: -31, y: 9, owner: 3, shiftX: -2 },
    { x: 4, y: 18, owner: 10, shiftX: 8 },
    { x: -24, y: -20, owner: 1, shiftX: 2 },
    { x: 8, y: -16, owner: 8, shiftX: 8 },
  ];
  const s = starts[(game.wave + Math.floor(Math.random() * 2)) % starts.length];
  const stratShiftHome = game.homeStratIdx === 0 ? -5 : (game.homeStratIdx === 2 ? 5 : (game.homeStratIdx === 3 ? 9 : 0));
  const stratShiftAway = game.homeStratIdx === 0 ? -11 : (game.homeStratIdx === 2 ? 5 : (game.homeStratIdx === 3 ? 7 : 0));
  const shiftX = (s.shiftX || 0) + stratShiftHome;

  game.home.forEach((p, i) => {
    const [bx, by] = getFormationPoint(game.homeFormation, i, false);
    p.hidden = Boolean(p.sentOff);
    p.x = i === 0 ? -49 : clamp(bx + shiftX, -44, 38);
    p.y = i === 0 ? 0 : by;
    p.vx = 0; p.vy = 0; p.speed = 0; p.facing = 0;
    p.graceTimer = 1.1; p.contactTimer = 0; p.boxTimer = 0; p.tackleTimer = 0; p.fallTimer = 0;
    p.diveTimer = 0; p.callRunTimer = 0; p.stopped = false; p.autoRun = false; p.oneTwoTarget = false;
  });
  game.away.forEach((p, i) => {
    const [ax, ay] = getFormationPoint(game.awayFormation, i, true);
    p.hidden = Boolean(p.sentOff);
    p.x = i === 0 ? HALF_L - 1.6 : clamp(-ax + stratShiftAway + (shiftX < 0 ? -3 : 0), -26, 46);
    p.y = i === 0 ? 0 : ay; p.vx = 0; p.vy = 0; p.speed = 0; p.facing = Math.PI;
    p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false;
  });
  game.ball.ownerId = null;
  applyActiveTeamSize();
  game.home.forEach((p) => { if (p.sentOff) p.hidden = true; });
  game.away.forEach((p) => { if (p.sentOff) p.hidden = true; });
  const carrier = !game.home[s.owner].hidden
    ? game.home[s.owner]
    : (game.home.find((p, i) => i >= 2 && !p.hidden) || game.home.find((p, i) => i > 0 && !p.hidden));
  carrier.x = s.x; carrier.y = s.y;
  if (carrier.role === 'GK') carrier.stopped = true;
  game.ball.x = s.x + 1.2; game.ball.y = s.y; game.ball.ownerId = carrier.id; game.ball.ownerTeam = 'home'; game.state = 'WAVE_ATTACK';
  separateInitialPlayers({ minDist: 3.9, carrierMargin: 4.6 });
  updateCamera(0, true);
  syncHudControls();

  if (game.tutoMatch.active && game.tutoMatch.seenDefenseTip && !game.tutoMatch.seenBackTip) {
    game.tutoMatch.seenBackTip = true;
    showCoachTip('Match tuto · À toi !', 'Tu récupères le ballon et reprends le contrôle de l\'attaque.');
  }
}

function triggerOffside() {
  if (game.tuto.active) {
    if (game.tuto.awaitingAction) hooks.showTutoModal('FAIL', 'Hors-jeu ! Attends que ton coéquipier soit aligné.');
    return;
  }
  game.matchStats.home.offsides += 1;
  sfx.whistle(false); game.state = 'SIM_DEFENSE'; game.simTimer = 1.5;
  game.simOutcome = 'OFFSIDE'; game.simReason = ''; game.simPlan = null; game.waveWaiting = false;
  game.preshotMateId = null;
  game.ball.ownerId = null; game.ball.ownerTeam = 'away'; game.ball.trail = []; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.isCornerCross = false;
  syncHudControls();
  if (settings.defMode === 'TICKER') {
    const tc = document.getElementById('tickerCard');
    tc.classList.remove('safe'); tc.classList.add('show', 'offside');
    document.getElementById('tickerTag').textContent = 'COUP FRANC · HORS-JEU';
    document.getElementById('tickerFeed').innerHTML = `<div class="ticker-item latest">🚩 Drapeau levé ! Appel trop tôt derrière la défense.</div>`;
  } else {
    const card = document.getElementById('simCard'); card.classList.remove('safe'); card.classList.add('show', 'offside');
    document.getElementById('simTag').textContent = 'COUP FRANC · HORS-JEU';
    document.getElementById('simLine').textContent = 'Drapeau levé · Appel trop tôt derrière la défense';
  }
}

function pushTickerLine(text) {
  const feed = document.getElementById('tickerFeed');
  feed.querySelectorAll('.ticker-item').forEach((el) => el.classList.remove('latest'));
  const div = document.createElement('div');
  div.className = 'ticker-item latest';
  div.textContent = `${getMinute()}' · ${text}`;
  feed.appendChild(div);
  while (feed.children.length > 3) feed.removeChild(feed.firstChild);
}

function simDefense(reason = '') {
  if (game.tuto.active) {
    if (game.tuto.awaitingAction) hooks.showTutoModal('FAIL', reason || 'Le ballon a été perdu. Essaie encore !');
    return;
  }
  hooks.onCornerReady(false);
  if (/tacle|intercept|dégag|récupéré par la défense|contré/i.test(reason)) game.matchStats.away.tackles += 1;
  game.state = 'SIM_DEFENSE'; game.waveWaiting = false;
  game.pendingSetPiece = null; game.pendingLoss = null; game.preshotMateId = null;
  const isGkRestart = /gardien|sortie de but|non cadré|au-dessus|poteau/i.test(reason);
  const isGoalKick = /sortie de but|non cadré|au-dessus/i.test(reason);
  game.simDuration = isGkRestart ? 4.2 : 3.0;
  game.simTimer = game.simDuration; game.simStartMinute = getMinute();
  game.simReason = reason;
  const ballOriginX = game.ball.x;
  const ballOriginY = game.ball.y;
  game.ball.ownerId = null; game.ball.ownerTeam = 'away'; game.ball.trail = []; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.isCornerCross = false; game.ball.isSecondBall = false;
  game.ball.vx = 0; game.ball.vy = 0;
  game.pendingStopReport = null; game.slingshot = null; game.shotPreview = null;

  const homeStrat = STRATEGIES[game.homeStratIdx];
  const awayStrat = STRATEGIES[game.awayStratIdx];
  const homeField = game.home.filter((p, i) => i > 0 && !p.sentOff);
  const awayField = game.away.filter((p, i) => i > 0 && !p.sentOff);
  const defAvg = homeField.length ? homeField.reduce((a, p) => a + (p.stats.defense ?? p.stats.defending ?? 75), 0) / homeField.length : 70;
  const attAvg = awayField.length ? awayField.reduce((a, p) => a + (p.stats.offense ?? p.stats.shooting ?? 75), 0) / awayField.length : 70;
  const homeGkRating = game.home[0]?.stats?.gk ?? game.home[0]?.ovr ?? 75;
  const gkBonus = (homeGkRating - 75) * 0.0016;
  const defBonus = homeStrat.defBonus + (FORMATION_DEF_BONUS[game.homeFormation] ?? 0);
  const homeSentOffCount = game.home.filter((p) => p.sentOff).length;
  const awaySentOffCount = game.away.filter((p) => p.sentOff).length;
  const isKickoffReply = reason === 'Engagement adverse';
  const probGoalRaw = clamp(0.072 - defBonus * 0.003 - gkBonus + (homeSentOffCount - awaySentOffCount) * 0.015 + (attAvg - defAvg) * 0.0032 + awayStrat.lineShift * 0.0014, 0.015, 0.15);
  // Après un but marqué, l'engagement adverse ne doit pas être une occasion « gratuite »
  const probGoal = isKickoffReply ? probGoalRaw * 0.35 : probGoalRaw;
  const defStamDrain = game.homeStratIdx >= 2 ? 0.95 : (game.homeStratIdx === 0 ? 0.50 : 0.72);
  game.home.forEach((p, i) => { if (i > 0) p.stamina = clamp(p.stamina - defStamDrain, 20, 100); });

  const roll = Math.random();
  if (roll < probGoal) {
    game.simOutcome = 'GOAL';
  } else {
    const r2 = Math.random();
    const saveShare = clamp(0.28 + (homeGkRating - 75) * 0.005, 0.20, 0.38);
    const missShare = 0.34;
    if (r2 < saveShare) game.simOutcome = 'SAVE';
    else if (r2 < saveShare + missShare) game.simOutcome = 'MISS';
    else game.simOutcome = 'RECOVER';
  }

  const boxPatterns = ['WING_CROSS', 'CENTRAL_ONETWO', 'SWITCH_WING'];
  let pattern;
  if (game.simOutcome === 'GOAL') {
    pattern = Math.random() < 0.05 ? 'LONG_SHOT' : boxPatterns[Math.floor(Math.random() * boxPatterns.length)];
  } else {
    const allPatterns = ['WING_CROSS', 'CENTRAL_ONETWO', 'LONG_SHOT', 'SWITCH_WING'];
    pattern = allPatterns[Math.floor(Math.random() * allPatterns.length)];
  }

  const sideSign = Math.random() < 0.5 ? -1 : 1;
  const midIdx = 5 + Math.floor(Math.random() * 3);
  const wingerIdx = sideSign < 0 ? 8 : 10;
  const oppWingIdx = sideSign < 0 ? 10 : 8;
  const strikerIdx = 9;
  const buildupIdx = sideSign < 0 ? 2 : 3;
  const defPool = [1, 2, 3, 4, 5, 6].filter((idx) => game.home[idx] && !game.home[idx].sentOff);
  const defIdx = defPool.length ? defPool[Math.floor(Math.random() * defPool.length)] : 2;
  const missOver = Math.random() < 0.35;
  const goalY = game.simOutcome === 'MISS'
    ? (missOver ? sideSign * (1.0 + Math.random() * 2.4) : sideSign * (GOAL_HALF_W + 2.2 + Math.random() * 3.2))
    : sideSign * (2.4 + Math.random() * 2.7);
  const gkHoldX = isGoalKick ? HALF_L - 5.2 : clamp(game.ball.x, HALF_L - 10, HALF_L - 1.8);
  const gkHoldY = isGoalKick ? clamp(game.ball.y * 0.25, -4, 4) : clamp(game.ball.y, -GOAL_HALF_W, GOAL_HALF_W);
  const cbX = 34;
  const cbY = sideSign * 14;
  const simStartX = isGkRestart ? cbX : (reason === 'Engagement adverse' ? 0 : clamp(game.ball.x, -4, 42));
  const simStartY = isGkRestart ? cbY : (reason === 'Engagement adverse' ? 0 : clamp(game.ball.y, -24, 24));

  game.pendingPass = null;
  game.simPlan = {
    pattern, midIdx, wingerIdx, oppWingIdx, strikerIdx, buildupIdx, defIdx, sideSign, goalY, missOver,
    isGkRestart, isGoalKick, gkHoldX, gkHoldY, cbX, cbY, ballOriginX, ballOriginY,
    startX: simStartX,
    startY: simStartY,
    stageLogged: 0, gkPassDone: false, cbPassDone: false, p1Done: false, p2Done: false, resolved: false,
  };
  game.away[0].rushing = false;
  const spawnFallback = {
    [buildupIdx]: [cbX + 3, cbY],
    [midIdx]: [clamp(simStartX + 4, -8, 36), clamp(simStartY * 0.5, -14, 14)],
    [wingerIdx]: [clamp(simStartX - 4, -16, 26), sideSign * 24],
    [oppWingIdx]: [clamp(simStartX - 6, -18, 24), -sideSign * 22],
    [strikerIdx]: [clamp(simStartX - 10, -26, 18), sideSign * 4],
  };
  [midIdx, wingerIdx, oppWingIdx, strikerIdx, ...(isGkRestart ? [buildupIdx] : [])].forEach((idx) => {
    const ap = game.away[idx];
    if (ap && !ap.sentOff) {
      if (ap.hidden && spawnFallback[idx]) {
        [ap.x, ap.y] = spawnFallback[idx];
        ap.vx = 0; ap.vy = 0; ap.speed = 0;
      }
      ap.hidden = false;
    }
  });
  if (game.home[0]) game.home[0].hidden = false;
  const homeDef = game.home[defIdx];
  if (homeDef && !homeDef.sentOff) {
    if (homeDef.hidden) {
      homeDef.x = clamp(simStartX - 16, -34, 8);
      homeDef.y = sideSign * 6;
      homeDef.vx = 0; homeDef.vy = 0; homeDef.speed = 0;
    }
    homeDef.hidden = false;
  }
  syncHudControls();

  if (game.tutoMatch.active && !game.tutoMatch.seenDefenseTip) {
    game.tutoMatch.seenDefenseTip = true;
    showCoachTip('Match tuto · Défense simulée', 'Tu as perdu le ballon : observe l\'attaque adverse sans toucher l\'écran.');
  }

  if (settings.defMode === 'TICKER') {
    const tc = document.getElementById('tickerCard');
    tc.classList.remove('offside', 'safe'); tc.classList.add('show');
    document.getElementById('tickerTag').textContent = reason ? `${reason.toUpperCase()} · ATTAQUE ADVERSE` : 'DIRECT · ATTAQUE ADVERSE';
    document.getElementById('tickerFeed').innerHTML = '';
    pushTickerLine(reason ? `${reason} L'adversaire repart vers ton but.` : `Récupération adverse, contre-attaque lancée.`);
  } else {
    const card = document.getElementById('simCard');
    card.classList.remove('offside', 'safe'); card.classList.add('show');
    document.getElementById('simTag').textContent = reason ? `${reason.toUpperCase()} · OBSERVATION` : 'ATTAQUE ADVERSE · OBSERVATION';
  }
}

/* =========================================================================
   ACTIONS DU JOUEUR
   ========================================================================= */
export function doDirectPass(mate, isLob = false, manualLead = null) {
  const owner = game.home.find((p) => !p.hidden && p.id === game.ball.ownerId);
  if (!owner || !mate || mate.hidden || mate.id === owner.id || game.ball.ownerTeam !== 'home') return;

  const isCorner = game.state === 'SET_PIECE' && game.setPieceType === 'CORNER';
  const effLob = isCorner ? true : isLob;
  const offsideX = computeOffsideLineX();

  let leadX = 0;
  let leadY = 0;
  let isThroughPass = false;

  if (!isCorner) {
    if (manualLead && typeof manualLead.dxWorld === 'number') {
      // Passe en profondeur volontaire (glissement depuis le coéquipier vers l'espace)
      leadX = clamp(manualLead.dxWorld, -4.0, Math.min(13.5, HALF_L - 3.6 - mate.x));
      leadY = clamp(manualLead.dyWorld || 0, -10.5, 10.5);
      isThroughPass = Math.hypot(leadX, leadY) >= 2.2;
      if (leadX > 2.2) mate.callRunTimer = Math.max(mate.callRunTimer || 0, 1.45);
    } else {
      // Tap simple : passe dans les pieds par défaut ; profondeur auto uniquement en vrai boulevard ouvert
      let openBoulevard = false;
      if (!game.tuto.active && !effLob && (mate.callRunTimer > 0 || mate.oneTwoTarget) && mate.x > owner.x - 4 && mate.x < offsideX - 2.4) {
        const candX = clamp(mate.x + 4.8, -HALF_L + 3, Math.min(HALF_L - 6.0, offsideX - 1.3));
        const candY = clamp(mate.y, -HALF_W + 2.5, HALF_W - 2.5);
        if (candX - mate.x >= 3.0) {
          const blocked = game.away.some((o) => {
            if (o.hidden || o.fallTimer > 0) return false;
            const nearDest = distPt(o.x, o.y, candX, candY) < (o.role === 'GK' ? 7.5 : 6.6);
            const inLane = o.role !== 'GK' && distPointToSegment(o.x, o.y, game.ball.x, game.ball.y, candX, candY) < 2.8;
            return nearDest || inLane;
          });
          if (!blocked) {
            openBoulevard = true;
            leadX = candX - mate.x;
            leadY = 0;
            isThroughPass = true;
          }
        }
      }
      if (!openBoulevard) {
        // Passe propre dans les pieds (légère compensation de foulée ≤ 1.0 m sans pousser hors-jeu)
        const rawVxLead = clamp((mate.vx || 0) * 0.10, -0.9, 1.0);
        const maxSafeLead = mate.x <= offsideX ? Math.max(0, offsideX - OFFSIDE_MARGIN - mate.x) : 1.0;
        leadX = Math.min(rawVxLead, maxSafeLead);
        leadY = clamp((mate.vy || 0) * 0.10, -0.9, 0.9);
      }
    }
  }

  const finalX = clamp(mate.x + leadX, -HALF_L + 2.5, HALF_L - 3.2);
  const finalY = clamp(mate.y + leadY, -HALF_W + 2.0, HALF_W - 2.0);

  const dx = finalX - game.ball.x, dy = finalY - game.ball.y, d = Math.max(1, Math.hypot(dx, dy));
  const passMult = clamp(0.90 + (((owner.stats?.offense ?? owner.stats?.passing) || 75) - 70) * 0.0045, 0.85, 1.06);
  const traitFx = getMatchTraitModifiers(owner.trait);
  const shortPassBase = d < 22 ? 68 - clamp((d - 8) / 14, 0, 1) * 10 : 58;
  const spd = (effLob ? 32 : shortPassBase) * passMult * traitFx.passSpeedMult * getActiveWeather().passSpd;

  if (!game.tuto.active) game.matchStats.home.passes += 1;
  if (effLob) sfx.lob(); else sfx.pass();
  spawnParticles(owner.x, owner.y, 5);
  owner.kickTimer = 0.28; owner.facing = Math.atan2(dy, dx); owner.stopped = false;
  game.kickOffWaiting = false; game.waveWaiting = false; game.pendingPass = null; game.throughPreview = null;
  if (!game.tuto.active) { game.state = 'WAVE_ATTACK'; game.setPieceType = 'KICKOFF'; hooks.onCornerReady(false); }

  const strictOffside = !game.tuto.active && !isCorner && mate.x > offsideX + OFFSIDE_TOLERANCE && mate.x > game.ball.x + 1.5;
  // Appel mal synchronisé : une passe en profondeur vers un joueur collé à la ligne a 12 % de risque de hors-jeu
  const mistimedRun = !game.tuto.active && !isCorner && isThroughPass && finalX > offsideX && mate.x > offsideX - 0.9 && mate.x > game.ball.x + 1.5 && Math.random() < 0.12;
  const isOffside = strictOffside || mistimedRun;

  // Passe et va automatique selon la note d'Offensif
  if (!game.tuto.active && !isCorner && !game.shootout?.active && owner.role !== 'GK' && owner.stamina > 45) {
    const ownerRole = owner.naturalRole || owner.role;
    const isAtt = ['BU', 'AG', 'AD', 'MOC', 'MG', 'MD'].includes(ownerRole);
    const isMid = ['MC', 'MDC', 'DG', 'DD'].includes(ownerRole);
    const isBackOrSidePass = mate.x <= owner.x + 3.5;
    const hasSpaceAhead = owner.x > -10 && owner.x < Math.min(HALF_L - 12, offsideX - 2.5);
    if ((isAtt || isMid) && isBackOrSidePass && hasSpaceAhead) {
      const ownerOff = owner.stats?.offense ?? owner.stats?.passing ?? 75;
      const runProb = isAtt
        ? clamp((ownerOff - 66) * 0.032, 0.06, 0.76)
        : clamp((ownerOff - 70) * 0.022, 0.02, 0.45);
      if (Math.random() < runProb) {
        owner.callRunTimer = 2.6;
        owner.oneTwoTarget = true;
        owner.stamina = clamp(owner.stamina - 2.0, 20, 100);
      }
    }
  }

  const mode = effLob ? 'LOB' : (isThroughPass ? 'THROUGH' : 'PASS');
  game.ball.passerId = owner.id;
  game.ball.ownerId = null; game.ball.ownerTeam = null;
  game.ball.targetPlayerId = mate.id;
  game.ball.isOneTwoPass = false;
  game.ball.isCornerCross = isCorner;
  game.ball.mode = mode; game.ball.prevMode = mode;
  game.ball.startX = game.ball.x; game.ball.startY = game.ball.y;
  game.ball.targetX = finalX; game.ball.targetY = finalY;
  game.ball.vx = 0; game.ball.vy = 0; game.ball.looseTimer = 0;
  game.ball.flightTime = 0;
  game.ball.flightDur = effLob ? clamp(d / spd, 0.72, 1.42) : clamp(d / spd, 0.17, 1.25);
  game.ball.lobApex = effLob ? clamp(d * 0.45, 10, 19) : 0;
  game.ball.pendingOffside = Boolean(isOffside);
  game.ball.trail = [];

  if (game.tuto.active && game.tuto.awaitingAction) {
    const curStep = TUTO_STEPS[game.tuto.stepIdx]?.id;
    if (!['PASS', 'LOB'].includes(curStep)) {
      hooks.reportTutoAction(effLob ? 'LOB' : 'PASS');
    }
  }
}

export function computeShotAimY(owner, dx, dy) {
  const distX = Math.max(1.2, HALF_L - owner.x);
  const rawY = owner.y + (dx / Math.max(2, -dy)) * distX;
  return clamp(rawY, -GOAL_HALF_W - 3.2, GOAL_HALF_W + 3.2);
}

export function doShotFromSwipe(dx, dy, len) {
  if (game.ball.ownerTeam !== 'home') return;
  const owner = game.home.find((p) => p.id === game.ball.ownerId);
  if (!owner) return;

  const isFK = game.state === 'SET_PIECE' && game.setPieceType === 'FREE_KICK';
  const isPen = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';

  game.pendingStopReport = null; game.slingshot = null; game.shotPreview = null; game.preshotMateId = null;
  game.kickOffWaiting = false; game.waveWaiting = false;
  if (!game.tuto.active && !game.shootout?.active) { game.state = 'WAVE_ATTACK'; hooks.onCornerReady(false); }

  if (!game.tuto.active && !game.shootout?.active) {
    game.matchStats.home.shots += 1;
    bumpPlayerStat(owner, 'home', 'shots');
  }
  sfx.shot();
  spawnParticles(owner.x, owner.y, 10, 'rgba(255,248,220,0.85)');

  const pwr = clamp((len - 18) / 145, 0.2, 1.0);
  if (pwr > 0.72) game.camShake = 0.22;
  spawnImpactRing(owner.x, owner.y, pwr > 0.78 ? 'rgba(248, 113, 113, 0.85)' : 'rgba(253, 224, 71, 0.82)', 13 + pwr * 10, 0.32);
  const aimY = computeShotAimY(owner, dx, dy);

  const ownerOff = owner.stats?.offense ?? owner.stats?.shooting ?? 78;
  const ownerStr = owner.stats?.strength ?? owner.ovr ?? 75;
  const skillFactor = clamp(1.28 - (ownerOff - 70) * 0.016, 0.65, 1.32);
  let spreadMax = isPen ? 0.22 : 0.45;
  if (pwr > 0.78) spreadMax = (isPen ? 0.9 : 1.20) + ((pwr - 0.78) / 0.22) * 1.6;
  else if (pwr > 0.52) spreadMax = 0.45 + ((pwr - 0.52) / 0.26) * 0.95;

  let isUnmarkedShot = false;
  if (!isPen && !isFK && !game.tuto.active) {
    const distGoal = Math.hypot(HALF_L - owner.x, owner.y);
    const distPen = Math.max(0, distGoal - 18) * 0.13;
    const anglePen = clamp((Math.abs(owner.y) / Math.max(8, HALF_L - owner.x)) - 0.50, 0, 1.2) * 1.45;
    let closestDef = Infinity;
    for (const o of game.away) {
      if (o.hidden || o.role === 'GK' || o.fallTimer > 0) continue;
      closestDef = Math.min(closestDef, distPt(owner.x, owner.y, o.x, o.y));
    }
    isUnmarkedShot = distGoal <= 24 && closestDef >= 7.5;
    const pressPen = closestDef < 5.2 ? ((5.2 - closestDef) / 5.2) * 1.35 : 0;
    const snapRaw = (game.clockAnim - (owner.receivedAt ?? -10)) < 0.45 ? 1.05 : 0;
    const snapPen = isUnmarkedShot ? snapRaw * 0.4 : snapRaw;
    const stamPen = owner.stamina < 55 ? ((55 - owner.stamina) / 55) * 0.9 : 0;
    spreadMax += distPen + anglePen + pressPen + snapPen + stamPen;
    if (isUnmarkedShot) {
      const isStriker = owner.naturalRole === 'BU' || owner.role === 'BU';
      spreadMax *= isStriker ? 0.58 : 0.72;
    }
  }
  const traitFx = getMatchTraitModifiers(owner.trait);
  spreadMax *= skillFactor * traitFx.shotSpreadMult * getActiveWeather().shotErr;

  const jitterY = (Math.random() - 0.5) * 2 * spreadMax;
  const goalLineY = clamp(aimY + jitterY, -HALF_W + 1, HALF_W - 1);

  const snapOver = (!isPen && !isFK && !game.tuto.active && (game.clockAnim - (owner.receivedAt ?? -10)) < 0.45) ? (isUnmarkedShot ? 0.03 : 0.08) : 0;
  const overBase = pwr > 0.80 ? clamp((pwr - 0.80) * 1.2 * skillFactor + snapOver, 0, 0.30) : snapOver;
  const overBarProb = (isUnmarkedShot ? overBase * 0.45 : overBase) * traitFx.overBarMult;
  const isOverBar = Math.random() < overBarProb;

  const endX = isOverBar ? HALF_L + 7.5 : HALF_L + 2.6;
  const distGoalX = Math.max(1.5, HALF_L - owner.x);
  const rayRatio = (endX - owner.x) / distGoalX;
  const endY = clamp(owner.y + (goalLineY - owner.y) * rayRatio, -HALF_W - 2, HALF_W + 2);

  const shotDist = isPen ? 11 : Math.hypot(HALF_L - owner.x, owner.y);
  const gk = game.away[0];
  gk.rushing = false;
  if (isPen) {
    const gkGuessRight = Math.random() < 0.30;
    const guessSide = goalLineY >= 0 ? 1 : -1;
    game.gkDiveY = gkGuessRight ? clamp(goalLineY, -GOAL_HALF_W + 0.35, GOAL_HALF_W - 0.35) : (-guessSide * 3.4);
    gk.diveDelay = 0.06;
  } else {
    const gkErr = (isUnmarkedShot && shotDist < 18) ? (Math.random() - 0.5) * 0.9 : 0;
    if (Math.abs(goalLineY) <= GOAL_HALF_W + 2.2) game.gkDiveY = clamp(goalLineY + gkErr, -GOAL_HALF_W + 0.3, GOAL_HALF_W - 0.3);
    else game.gkDiveY = clamp(goalLineY * 0.45, -GOAL_HALF_W + 0.35, GOAL_HALF_W - 0.35);
    const baseDelay = (isUnmarkedShot && shotDist < 18) ? 0.16 : 0.105;
    gk.diveDelay = game.tuto.active ? 0.24 : clamp(baseDelay - ((gk.stats.gk || 80) - 80) * 0.0022, 0.065, 0.22);
  }
  gk.diveTimer = 0.75;
  gk.diveDir = game.gkDiveY >= gk.y ? 1 : -1;

  const worldDx = endX - game.ball.x, worldDy = endY - game.ball.y;
  const d = Math.max(1, Math.hypot(worldDx, worldDy));
  const strBonus = clamp((ownerStr - 70) * 0.004, -0.06, 0.09);
  const spd = (46 + pwr * 38) * (1 + strBonus) * traitFx.shotSpeedMult;

  owner.kickTimer = 0.34; owner.facing = Math.atan2(worldDy, worldDx); owner.stopped = false;
  game.pendingPass = null;
  game.ball.passerId = owner.id;
  game.ball.ownerId = null; game.ball.ownerTeam = null; game.ball.targetPlayerId = null; game.ball.isOneTwoPass = false; game.ball.isCornerCross = false;
  game.ball.mode = 'SHOT'; game.ball.prevMode = 'SHOT';
  game.ball.startX = game.ball.x; game.ball.startY = game.ball.y;
  game.ball.targetX = endX; game.ball.targetY = endY;
  game.ball.vx = 0; game.ball.vy = 0;
  game.ball.flightTime = 0; game.ball.flightDur = clamp(d / spd, 0.28, 0.98);
  game.ball.lobApex = isOverBar ? (6.2 + pwr * 4.2) : (isFK ? (2.6 + pwr * 2.2) : (0.35 + pwr * 0.85));
  game.ball.pendingOffside = false; game.ball.trail = [];
  game.ball.shotGoalLineY = goalLineY;
  game.ball.shotOverBar = isOverBar;
  game.ball.shotPower = pwr;
  game.ball.shotDist = shotDist;
  game.ball.shotIsUnmarked = isUnmarkedShot;
  game.ball.shotOffense = ownerOff;
  game.ball.gkChecked = false;
  game.ball.wallChecked = !isFK;

  if (game.tuto.active && TUTO_STEPS[game.tuto.stepIdx]?.id !== 'SHOT') {
    hooks.reportTutoAction('SHOT');
  }
}

export function doDribble(dirY) {
  const owner = game.home.find((p) => p.id === game.ball.ownerId);
  if (!owner) return;
  if (game.state === 'SET_PIECE' && (game.setPieceType === 'PENALTY' || game.setPieceType === 'CORNER')) return;
  if ((owner.dribbleCooldown || 0) > 0) return;

  const traitFx = getMatchTraitModifiers(owner.trait);
  const chain = owner.dribbleChain || 0;
  const chainPenalty = Math.min(0, (chain === 0 ? 0 : (chain === 1 ? -0.18 : (chain === 2 ? -0.34 : -0.46))) + traitFx.dribbleChainRelief);
  const burstScale = (chain === 0 ? 1.0 : (chain === 1 ? 0.86 : (chain === 2 ? 0.74 : 0.65))) + traitFx.dribbleBurstBonus;

  const startX = owner.x, startY = owner.y;
  game.pendingStopReport = null; game.pendingPass = null; game.preshotMateId = null;
  game.kickOffWaiting = false; game.waveWaiting = false;
  if (!game.tuto.active) { game.state = 'WAVE_ATTACK'; game.setPieceType = 'KICKOFF'; }

  const cuttingInside = owner.x > 30 && Math.abs(owner.y) > 10 && Math.sign(dirY) === -Math.sign(owner.y);
  owner.dribbleChain = chain + 1;
  owner.dribbleResetTimer = 1.35;
  owner.dribbleCooldown = 0.14;
  owner.dribbleTimer = 0.24;
  owner.dribbleVx = (cuttingInside ? 0.8 : 9.2) * burstScale;
  owner.dribbleVy = dirY * (cuttingInside ? 16.0 : 14.0) * burstScale;
  owner.facing = Math.atan2(owner.dribbleVy, owner.dribbleVx);
  owner.kickTimer = 0.2; owner.contactTimer = 0; owner.stopped = false;
  spawnImpactRing(startX, startY, 'rgba(134, 239, 172, 0.75)', 12, 0.26);

  const nearOpps = game.away.filter((o) => {
    if (o.hidden || o.role === 'GK' || o.fallTimer > 0) return false;
    const dxOpp = o.x - startX;
    const dyOpp = Math.abs(o.y - startY);
    return distPt(startX, startY, o.x, o.y) < 4.8 && dxOpp >= -1.4 && dxOpp <= 4.6 && dyOpp <= 3.6;
  });
  const duelDef = nearOpps.sort((a, b) => distPt(startX, startY, a.x, a.y) - distPt(startX, startY, b.x, b.y))[0];

  if (!game.tuto.active && duelDef) {
    const dDef = distPt(startX, startY, duelDef.x, duelDef.y);
    const wrongSide = ((duelDef.y - startY) * dirY > 0.8 && Math.abs(duelDef.y - startY) < 3.4) ? -0.32 : 0;
    const tooClose = dDef < 2.0 ? -0.16 : 0;
    const ownerOff = owner.stats?.offense ?? owner.stats?.passing ?? 75;
    const ownerSpd = owner.stats?.speed ?? owner.stats?.pace ?? 75;
    const ownerStr = owner.stats?.strength ?? owner.ovr ?? 75;
    const defDef = duelDef.stats?.defense ?? duelDef.stats?.defending ?? 75;
    const defStr = duelDef.stats?.strength ?? duelDef.ovr ?? 75;
    const atkScore = (ownerOff * 0.55 + ownerSpd * 0.25 + ownerStr * 0.20) * (owner.stamina < 55 ? 0.88 : 1.0);
    const defScore = defDef * 0.70 + defStr * 0.30;
    const defTraitFx = getMatchTraitModifiers(duelDef.trait);
    const pWin = clamp(0.58 + (atkScore - defScore) * 0.011 + wrongSide + tooClose + chainPenalty + traitFx.dribbleSuccessBonus - defTraitFx.defDuelBonus, 0.10, 0.88);
    const roll = Math.random();

    if (roll < pWin) {
      sfx.control(); sfx.crowdReact('DRIBBLE');
      duelDef.fallTimer = 0.95;
      duelDef.fallDir = dirY >= 0 ? -1 : 1;
      duelDef.tackleTimer = 0;
      owner.dribbleBoost = 0.40 * burstScale;
      game.matchStats.home.dribbles += 1;
      bumpPlayerStat(owner, 'home', 'dribbles');
      spawnParticles(duelDef.x, duelDef.y, 12, chain >= 1 ? 'rgba(250,204,21,0.9)' : 'rgba(140,210,120,0.9)');
    } else if (roll < pWin + 0.18) {
      sfx.control();
      owner.dribbleBoost = 0.14 * burstScale;
      owner.dribbleVx *= 0.55;
      owner.dribbleVy *= 0.65;
      spawnParticles(startX, startY, 7, 'rgba(250,204,21,0.75)');
    } else {
      const failLabel = chain >= 1
        ? `${chain + 1}e crochet anticipé par la défense !`
        : 'Crochet anticipé par la défense !';
      sfx.tackle();
      duelDef.tackleTimer = 0.48;
      const ddx = owner.x - duelDef.x, ddy = owner.y - duelDef.y;
      const dd = Math.max(0.01, Math.hypot(ddx, ddy));
      duelDef.tackleDirX = ddx / dd;
      duelDef.tackleDirY = ddy / dd;
      owner.fallTimer = 0.72;
      owner.fallDir = dirY >= 0 ? 1 : -1;
      owner.stopped = true;
      owner.sprintHeld = false;
      owner.dribbleChain = 0;
      owner.dribbleResetTimer = 0;
      owner.dribbleTimer = 0.12;
      owner.dribbleVx = -2.2;
      owner.dribbleVy = dirY * 3.0;
      game.ball.ownerId = null;
      game.ball.ownerTeam = 'away';
      game.ball.mode = 'NONE';
      game.ball.vx = 0; game.ball.vy = 0;
      game.ball.x = duelDef.x + duelDef.tackleDirX * 1.4;
      game.ball.y = duelDef.y + duelDef.tackleDirY * 1.4;
      game.shotPreview = null;
      game.activePointers.clear();
      game.inputLockTimer = 0.78;
      game.pendingLoss = {
        timer: 0.72,
        reason: failLabel,
        defId: duelDef.id,
      };
      spawnParticles(duelDef.x, duelDef.y, 12, 'rgba(248,113,113,0.9)');
      showBanner('BALLON PERDU', failLabel, 'conceded', 700);
      return;
    }
  } else {
    sfx.control();
    owner.dribbleBoost = 0.25;
    spawnParticles(startX, startY, 7, 'rgba(130,210,120,0.75)');
  }

  if (game.tuto.active && TUTO_STEPS[game.tuto.stepIdx]?.id === 'DRIBBLE') {
    const targetDef = game.tuto.dribbledCount === 0 ? game.away[2] : game.away[3];
    const dDef = distPt(owner.x, owner.y, targetDef.x, targetDef.y);
    if (dDef <= 15.5) {
      sfx.crowdReact('DRIBBLE');
      targetDef.fallTimer = 1.3;
      targetDef.fallDir = dirY >= 0 ? -1 : 1;
      targetDef.tackleTimer = 0;
      spawnParticles(targetDef.x, targetDef.y, 14, 'rgba(140,210,120,0.92)');
      game.tuto.dribbledCount += 1;
      if (game.tuto.dribbledCount === 1) {
        game.away[3].y = clamp(owner.y, -16, 16);
        document.getElementById('tutoHudGoal').textContent = '1/2 ! Efface maintenant le deuxième défenseur !';
      } else {
        hooks.reportTutoAction('DRIBBLE', 'Double crochet réussi ! Les deux défenseurs sont à terre.', 720);
      }
    } else {
      document.getElementById('tutoHudGoal').textContent = 'Trop tôt ! Attends d\'arriver juste devant le défenseur';
    }
  } else {
    hooks.reportTutoAction('DRIBBLE');
  }
}

function finishCatch(receiver) {
  const completedMode = game.ball.prevMode || game.ball.mode;
  const wasCornerCross = Boolean(game.ball.isCornerCross);
  game.ball.isCornerCross = false;
  game.ball.isSecondBall = false;

  game.ball.x = receiver.x + 1.1; game.ball.y = receiver.y; game.ball.z = 0;
  game.ball.vx = 0; game.ball.vy = 0; game.ball.looseTimer = 0;
  game.ball.trail = [];
  game.ball.ownerId = receiver.id; game.ball.ownerTeam = 'home';
  game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.pendingOffside = false;
  receiver.graceTimer = 0.85; receiver.contactTimer = 0; receiver.stopped = false;
  receiver.receivedAt = game.clockAnim;
  receiver.dribbleChain = 0; receiver.dribbleResetTimer = 0;
  if (!game.tuto.active && game.ball.passerId && game.ball.passerId !== receiver.id) {
    const passer = game.home.find((p) => p.id === game.ball.passerId);
    if (passer) {
      game.matchStats.home.passesOk += 1;
      bumpPlayerStat(passer, 'home', 'passesOk');
      game.matchStats.lastPass = { passerId: passer.id, receiverId: receiver.id, at: game.elapsed + (game.half - 1) * game.halfDuration };
    }
  }

  if (wasCornerCross && !game.tuto.active && !game.shootout?.active) {
    const gk = game.away[0];
    if (receiver.x > HALF_L - 8.5 && Math.abs(receiver.y) < 9.0) {
      const gkClaimProb = clamp(0.16 + ((gk?.stats?.gk || 75) - 75) * 0.008, 0.10, 0.28);
      if (Math.random() < gkClaimProb) {
        sfx.save(); sfx.crowdReact('MISS');
        spawnParticles(receiver.x, receiver.y, 8);
        simDefense('Sortie aérienne du gardien !');
        return;
      }
    }

    let closeDef = null;
    let closeDefD = 6.2;
    for (const o of game.away) {
      if (o.hidden || o.role === 'GK' || o.fallTimer > 0) continue;
      const d = distPt(receiver.x, receiver.y, o.x, o.y);
      if (d < closeDefD) { closeDefD = d; closeDef = o; }
    }
    if (closeDef) {
      const attAir = (receiver.stats?.strength ?? receiver.ovr ?? 75) * 0.55 + (receiver.stats?.offense ?? receiver.ovr ?? 75) * 0.45;
      const defAir = (closeDef.stats?.strength ?? closeDef.ovr ?? 75) * 0.55 + (closeDef.stats?.defense ?? closeDef.ovr ?? 75) * 0.45;
      const proxPen = closeDefD < 3.4 ? -0.10 : 0;
      const attAerialBonus = getMatchTraitModifiers(receiver.trait).aerialBonus;
      const defAerialBonus = getMatchTraitModifiers(closeDef.trait).aerialBonus;
      const pWinHeader = clamp(0.44 + (attAir - defAir) * 0.012 + proxPen + attAerialBonus - defAerialBonus, 0.22, 0.74);
      if (Math.random() > pWinHeader) {
        closeDef.kickTimer = 0.3;
        sfx.pass(); sfx.crowdReact('MISS');
        spawnParticles(closeDef.x, closeDef.y, 8);
        if (Math.random() < 0.40) {
          simDefense(`Corner dégagé par ${closeDef.name} !`);
          return;
        }
        const dropX = HALF_L - 23;
        const dropY = clamp(closeDef.y * 0.35, -10, 10);
        game.ball.ownerId = null; game.ball.ownerTeam = null;
        game.ball.x = closeDef.x - 1.2; game.ball.y = closeDef.y; game.ball.z = 2.0;
        game.ball.vx = (dropX - game.ball.x) * 2.5;
        game.ball.vy = (dropY - game.ball.y) * 2.5;
        game.ball.isSecondBall = true; game.ball.dropX = dropX; game.ball.dropY = dropY;
        game.ball.mode = 'LOOSE'; game.ball.prevMode = 'LOOSE';
        game.ball.looseTimer = 0;
        showBanner('SECOND BALLON', `Corner dégagé par ${closeDef.name}`, 'setpiece', 950);
        return;
      }
    }

    doAutoCornerHeader(receiver);
    return;
  }

  sfx.control();
  spawnParticles(receiver.x, receiver.y, completedMode === 'LOB' ? 7 : 3, 'rgba(235,240,215,0.7)');
  if (completedMode === 'LOB') {
    spawnImpactRing(receiver.x, receiver.y, 'rgba(125, 211, 252, 0.82)', 15, 0.34);
  }

  if (!game.tuto.active && game.preshotMateId && game.preshotMateId !== receiver.id) {
    const target = game.home.find((p) => !p.hidden && p.id === game.preshotMateId);
    game.preshotMateId = null;
    if (target) {
      game.pendingPass = { mateId: target.id, timer: 0.10 };
    }
  } else {
    game.preshotMateId = null;
  }

  if (game.tuto.active && game.tuto.awaitingAction) {
    const curStep = TUTO_STEPS[game.tuto.stepIdx]?.id;
    if (curStep === 'PASS') {
      hooks.reportTutoAction('PASS', 'Passe réussie ! Tu maîtrises la visée.', 380);
    } else if (curStep === 'LOB') {
      if (completedMode === 'LOB') hooks.reportTutoAction('LOB', 'Magnifique lob retombé pile sur le pied !', 420);
      else hooks.showTutoModal('FAIL', 'Ta passe est restée au sol. Fais un double tap rapide sur ton coéquipier pour la lober !');
    }
  }
}

function triggerGoal() {
  sfx.goal();
  game.camShake = 0.35;
  game.goalImpactY = clamp(game.ball.shotGoalLineY ?? game.ball.y ?? 0, -GOAL_HALF_W + 0.3, GOAL_HALF_W - 0.3);
  spawnImpactRing(HALF_L, game.goalImpactY, 'rgba(250, 204, 21, 0.9)', 20, 0.42);
  game.netShake = 1.0; game.ball.ownerId = null; game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0;
  game.ball.trail = []; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.isCornerCross = false;
  game.preshotMateId = null;

  if (game.shootout?.active) {
    finishShootoutKick(true, '⚽ BUT !');
    return;
  }

  const scorer = game.home.find((p) => p.id === game.ball.passerId) || game.home[9];
  game.setPieceType = 'KICKOFF';
  if (game.tuto.active) {
    game.goalPause = 0.9;
    showBanner('BUT !', `${scorer.name}`, 'goal', 820);
    hooks.reportTutoAction('SHOT', 'Superbe tir cadré au fond des filets !', 700);
  } else {
    onGoalScoredForReplay(scorer.name, getMinute());
    game.score.home += 1; game.goalPause = 1.3;
    game.afterGoalTurn = 'AWAY';
    bumpPlayerStat(scorer, 'home', 'goals');
    const lp = game.matchStats.lastPass;
    const nowT = game.elapsed + (game.half - 1) * game.halfDuration;
    if (lp && lp.receiverId === scorer.id && lp.passerId !== scorer.id && (nowT - lp.at) <= 8) {
      const ast = game.home.find((p) => p.id === lp.passerId);
      if (ast) bumpPlayerStat(ast, 'home', 'assists');
    }
    game.matchStats.lastPass = null;
    game.matchScorers.push({ playerId: scorer.id, name: scorer.name, min: getMinute(), team: 'home' });
    showBanner('BUT !', `${scorer.name} · ${getMinute()}'`, 'goal', 1200);
  }
}

function triggerConcededGoal(scorer) {
  sfx.concede();
  game.camShake = 0.35;
  game.goalImpactY = clamp(game.simPlan?.goalY ?? game.ball.y ?? 0, -GOAL_HALF_W + 0.3, GOAL_HALF_W - 0.3);
  game.score.away += 1;
  bumpPlayerStat(scorer, 'away', 'goals');
  if (game.simPlan && game.simPlan.pattern !== 'LONG_SHOT') {
    const astIdx = game.simPlan.pattern === 'CENTRAL_ONETWO' ? game.simPlan.midIdx : game.simPlan.wingerIdx;
    const ast = game.away[astIdx];
    if (ast && ast.id !== scorer.id) bumpPlayerStat(ast, 'away', 'assists');
  }
  game.matchScorers.push({ playerId: scorer.id, name: scorer.name, min: getMinute(), team: 'away' });
  game.botNetShake = 1.0;
  game.goalPause = 1.45;
  game.afterGoalTurn = 'HOME';
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');
  showBanner('BUT ENCAISSÉ !', `${getTeamMeta('away').name} · ${scorer.name} (${getMinute()}')`, 'conceded', 1350);
}

/* =========================================================================
   PHYSIQUE, COLLISIONS, GARDIEN, DÉFENSE SIMULÉE & BOUCLE STEP
   ========================================================================= */
function resolvePlayerCollisions() {
  const all = [...game.home, ...game.away].filter((p) => !p.hidden && p.fallTimer <= 0);
  const ownerId = game.ball.ownerTeam === 'home' ? game.ball.ownerId : null;
  const minDist = Math.max(3.5, getPlayerRadius() * 2);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if ((a.rushing && b.id === ownerId) || (b.rushing && a.id === ownerId)) continue;
    let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d < minDist) {
      let nx, ny;
      if (d < 0.001) {
        const ang = ((i * 7 + j * 13) % 12) * (Math.PI / 6);
        nx = Math.cos(ang); ny = Math.sin(ang); d = 0;
      } else {
        nx = dx / d; ny = dy / d;
      }
      const ov = minDist - d;
      const aAnchor = a.id === ownerId && a.stopped;
      const bAnchor = b.id === ownerId && b.stopped;
      const aShare = aAnchor && !bAnchor ? 0.0 : (!aAnchor && bAnchor ? 1.0 : 0.5);
      const bShare = 1.0 - aShare;
      a.x = clamp(a.x - nx * ov * aShare, -HALF_L + 1, HALF_L - 1);
      a.y = clamp(a.y - ny * ov * aShare, -HALF_W + 1, HALF_W - 1);
      b.x = clamp(b.x + nx * ov * bShare, -HALF_L + 1, HALF_L - 1);
      b.y = clamp(b.y + ny * ov * bShare, -HALF_W + 1, HALF_W - 1);

      const aVn = a.vx * nx + a.vy * ny;
      if (aVn > 0 && aShare > 0) { a.vx -= aVn * nx; a.vy -= aVn * ny; }
      const bVn = b.vx * nx + b.vy * ny;
      if (bVn < 0 && bShare > 0) { b.vx -= bVn * nx; b.vy -= bVn * ny; }
    }
  }
}

function separateInitialPlayers({ minDist = 3.9, carrierMargin = 4.6, preserveWall = false, isKickOff = false } = {}) {
  const ownerId = game.ball.ownerTeam === 'home' ? game.ball.ownerId : null;
  const homeSet = new Set(game.home.map((p) => p.id));
  const wallIds = preserveWall ? new Set([2, 3, 5].map((wi) => game.away[wi]?.id).filter(Boolean)) : null;

  for (let pass = 0; pass < 6; pass++) {
    const all = [...game.home, ...game.away].filter((p) => !p.hidden && p.fallTimer <= 0);
    const offsideCap = game.state === 'WAVE_ATTACK' ? computeOffsideLineX() - OFFSIDE_MARGIN : HALF_L - 1.5;

    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        if (wallIds && wallIds.has(a.id) && wallIds.has(b.id)) continue;
        const aHome = homeSet.has(a.id), bHome = homeSet.has(b.id);
        const carrierVsOpp = (a.id === ownerId && !bHome) || (b.id === ownerId && !aHome);
        const reqDist = carrierVsOpp ? Math.max(minDist, carrierMargin) : minDist;

        const dx = b.x - a.x, dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= reqDist) continue;

        let nx, ny;
        if (d < 0.001) {
          const ang = ((i * 5 + j * 11 + pass * 3) % 12) * (Math.PI / 6);
          nx = Math.cos(ang); ny = Math.sin(ang); d = 0;
        } else {
          nx = dx / d; ny = dy / d;
        }
        const ov = reqDist - d;
        const aFixed = a.id === ownerId || a.role === 'GK' || (wallIds && wallIds.has(a.id));
        const bFixed = b.id === ownerId || b.role === 'GK' || (wallIds && wallIds.has(b.id));
        const aShare = aFixed && !bFixed ? 0.0 : (!aFixed && bFixed ? 1.0 : 0.5);
        const bShare = 1.0 - aShare;

        if (aShare > 0) {
          const maxAx = aHome && a.id !== ownerId ? (isKickOff ? 0 : Math.min(HALF_L - 1.5, offsideCap)) : HALF_L - 1.5;
          const minAx = !aHome && isKickOff ? 1.5 : -HALF_L + 1.5;
          a.x = clamp(a.x - nx * ov * aShare, minAx, maxAx);
          a.y = clamp(a.y - ny * ov * aShare, -HALF_W + 1.6, HALF_W - 1.6);
        }
        if (bShare > 0) {
          const maxBx = bHome && b.id !== ownerId ? (isKickOff ? 0 : Math.min(HALF_L - 1.5, offsideCap)) : HALF_L - 1.5;
          const minBx = !bHome && isKickOff ? 1.5 : -HALF_L + 1.5;
          b.x = clamp(b.x + nx * ov * bShare, minBx, maxBx);
          b.y = clamp(b.y + ny * ov * bShare, -HALF_W + 1.6, HALF_W - 1.6);
        }
      }
    }
  }
}

function findClosestChaser(tx, ty, excludeId) {
  let best = null, bestD = Infinity;
  for (const p of game.home) {
    if (p.hidden || p.role === 'GK' || p.id === excludeId) continue;
    const d = distPt(p.x, p.y, tx, ty);
    if (d < bestD) { bestD = d; best = p; }
  }
  return { player: best, dist: bestD };
}

function updatePlayerMotion(p, prevX, prevY, dt) {
  const dx = p.x - prevX, dy = p.y - prevY;
  const instVx = dt > 0.0001 ? dx / dt : 0, instVy = dt > 0.0001 ? dy / dt : 0;
  p.vx += (instVx - p.vx) * Math.min(1, dt * 14);
  p.vy += (instVy - p.vy) * Math.min(1, dt * 14);
  p.speed = Math.hypot(p.vx, p.vy);
  if (p.speed > 0.6) {
    p.facing = Math.atan2(p.vy, p.vx);
    p.stride += p.speed * dt * 1.45;
  }
}

function stepGoalkeeper(gk, dt, owner) {
  const prevX = gk.x, prevY = gk.y;
  gk.diveTimer = Math.max(0, gk.diveTimer - dt);
  if (game.ball.mode === 'SHOT') {
    gk.rushing = false;
    gk.x += (HALF_L - 1.6 - gk.x) * Math.min(1, dt * 6);
    if (gk.diveDelay > 0) { gk.diveDelay = Math.max(0, gk.diveDelay - dt); updatePlayerMotion(gk, prevX, prevY, dt); return null; }
    const gkSpd = clamp(13.5 + ((gk.stats.gk || 80) - 75) * 0.12, 11.5, 18.5);
    const diff = game.gkDiveY - gk.y;
    gk.y = clamp(gk.y + clamp(diff, -gkSpd * dt, gkSpd * dt), -GOAL_HALF_W + 0.3, GOAL_HALF_W - 0.3);
    updatePlayerMotion(gk, prevX, prevY, dt);
    return null;
  }

  const looseInBox = !game.tuto.active && !game.shootout?.active && game.ball.mode === 'LOOSE' && !game.ball.isSecondBall && game.ball.x > HALF_L - 20 && Math.abs(game.ball.y) < 22;
  const carrierInDangerBox = !game.tuto.active && !game.shootout?.active && owner &&
    owner.x > HALF_L - 16.5 && Math.abs(owner.y) < 15.5 &&
    (owner.boxTimer > 0.65 || distPt(owner.x, owner.y, HALF_L - 1.6, 0) < 13.0);

  if (looseInBox) {
    gk.rushing = true;
    const dx = game.ball.x - gk.x, dy = game.ball.y - gk.y, d = Math.max(0.01, Math.hypot(dx, dy));
    gk.x = clamp(gk.x + (dx / d) * 14.5 * dt, HALF_L - 17, HALF_L - 1.2);
    gk.y = clamp(gk.y + (dy / d) * 14.5 * dt, -15, 15);
    updatePlayerMotion(gk, prevX, prevY, dt);
    return null;
  }

  if (carrierInDangerBox) {
    gk.rushing = true;
    const dx = owner.x - gk.x, dy = owner.y - gk.y, d = Math.max(0.01, Math.hypot(dx, dy));
    gk.x = clamp(gk.x + (dx / d) * 13.8 * dt, HALF_L - 15.5, HALF_L - 1.2);
    gk.y = clamp(gk.y + (dy / d) * 13.8 * dt, -13, 13);
    updatePlayerMotion(gk, prevX, prevY, dt);
    if (d < 3.85 && owner.sprintHeld && owner.gkEscapeWave !== game.wave && owner.dribbleBoost <= 0.12) {
      // Un attaquant lancé peut éliminer le gardien d'un contournement (12 %)
      owner.gkEscapeWave = game.wave;
      if (Math.random() < 0.12) {
        owner.dribbleBoost = 0.45;
        sfx.control(); spawnParticles(gk.x, gk.y, 8, 'rgba(250,204,21,0.85)');
        showBanner('GARDIEN ÉLIMINÉ', 'Contournement !', 'goal', 700);
      }
    }
    if (d < 3.85 && owner.dribbleBoost <= 0.12) {
      gk.diveTimer = 0.55; gk.diveDelay = 0; gk.diveDir = dy >= 0 ? 1 : -1;
      sfx.save(); sfx.crowdReact('MISS');
      spawnParticles(owner.x, owner.y, 9);
      simDefense('Sortie du gardien !');
      return 'STOLEN';
    }
  } else {
    gk.rushing = false;
    gk.x += (HALF_L - 1.6 - gk.x) * Math.min(1, dt * 4.5);
    const trackY = clamp(game.ball.y * 0.24, -GOAL_HALF_W + 1.1, GOAL_HALF_W - 1.1);
    gk.y += (trackY - gk.y) * Math.min(1, dt * 4.8);
    updatePlayerMotion(gk, prevX, prevY, dt);
  }
  return null;
}

function stepSimDefenseAnimation(dt) {
  game.simTimer -= dt;
  const progress = clamp(1 - game.simTimer / Math.max(0.1, game.simDuration), 0, 1);
  document.getElementById('simBar').style.width = `${progress * 100}%`;
  document.getElementById('tickerBar').style.width = `${progress * 100}%`;
  document.getElementById('simClock').textContent = `+${Math.max(1, getMinute() - game.simStartMinute)}'`;
  document.getElementById('tickerClock').textContent = `${getMinute()}'`;

  const card = document.getElementById('simCard');
  const tCard = document.getElementById('tickerCard');
  const lineEl = document.getElementById('simLine');

  if (game.simOutcome === 'OFFSIDE' || !game.simPlan) {
    lineEl.textContent = 'Drapeau levé · Coup franc pour l\'adversaire';
    if (game.simTimer <= 0) startWave(false);
    return;
  }

  const plan = game.simPlan;
  const mid = game.away[plan.midIdx];
  const winger = game.away[plan.wingerIdx];
  const oppWing = game.away[plan.oppWingIdx];
  const striker = game.away[plan.strikerIdx];
  const def = game.home[plan.defIdx];
  const homeGk = game.home[0];
  homeGk.diveTimer = Math.max(0, homeGk.diveTimer - dt);
  def.tackleTimer = Math.max(0, def.tackleTimer - dt);

  const prevMidX = mid.x, prevMidY = mid.y;
  const prevWngX = winger.x, prevWngY = winger.y;
  const prevOppX = oppWing.x, prevOppY = oppWing.y;
  const prevStrX = striker.x, prevStrY = striker.y;
  const prevDefX = def.x, prevDefY = def.y;

  let p1x, p1y, p2x, p2y, msg1, msg2, shooter = striker;
  if (plan.pattern === 'WING_CROSS') {
    p1x = -12; p1y = plan.sideSign * 28; p2x = -38; p2y = plan.sideSign * 26;
    msg1 = `${mid.name} écarte le jeu sur ${winger.name} sur l'aile`;
    msg2 = `${winger.name} déborde et centre vers ${striker.name} !`;
  } else if (plan.pattern === 'CENTRAL_ONETWO') {
    p1x = -6; p1y = plan.sideSign * 6; p2x = -31; p2y = -plan.sideSign * 5;
    msg1 = `Combinaison rapide plein axe entre ${mid.name} et ${striker.name}`;
    msg2 = `${striker.name} s'infiltre dans la surface sur le une-deux !`;
  } else if (plan.pattern === 'LONG_SHOT') {
    p1x = 4; p1y = plan.sideSign * 8; p2x = -24; p2y = plan.sideSign * 3;
    shooter = mid;
    msg1 = `${mid.name} remonte plein axe balle au pied`;
    msg2 = `${mid.name} arme une lourde frappe de 22 mètres !`;
  } else {
    p1x = -4; p1y = plan.sideSign * 24; p2x = -32; p2y = -plan.sideSign * 20;
    shooter = oppWing;
    msg1 = `${winger.name} attire la défense à ${plan.sideSign < 0 ? 'gauche' : 'droite'}`;
    msg2 = `Longue transversale vers ${oppWing.name} seul à l'opposé !`;
  }

  const shotFromX = plan.pattern === 'WING_CROSS' ? -39 : p2x;
  const shotFromY = plan.pattern === 'WING_CROSS' ? plan.sideSign * 3 : p2y;

  const awayGk = game.away[0];
  const cb = game.away[plan.buildupIdx || 2];
  const carrier1 = plan.pattern === 'WING_CROSS' || plan.pattern === 'SWITCH_WING' ? winger : mid;
  let atkProgress = progress;

  if (plan.isGkRestart) {
    const gkPhaseEnd = 0.34;
    const prevGkX = awayGk.x, prevGkY = awayGk.y;
    const prevCbX = cb.x, prevCbY = cb.y;
    awayGk.diveTimer = Math.max(0, awayGk.diveTimer - dt);

    if (progress < gkPhaseEnd) {
      awayGk.x += (plan.gkHoldX - awayGk.x) * Math.min(1, dt * 5.5);
      awayGk.y += (plan.gkHoldY - awayGk.y) * Math.min(1, dt * 5.5);
      cb.x += (plan.cbX - cb.x) * Math.min(1, dt * 4.5);
      cb.y += (plan.cbY - cb.y) * Math.min(1, dt * 4.5);
      carrier1.x += ((p1x + 20) - carrier1.x) * Math.min(1, dt * 2.5);
      carrier1.y += (p1y - carrier1.y) * Math.min(1, dt * 2.5);

      if (progress < 0.18) {
        const grabK = clamp(progress / 0.10, 0, 1);
        const holdX = awayGk.x - 1.0;
        const holdY = awayGk.y;
        game.ball.x = plan.ballOriginX + (holdX - plan.ballOriginX) * grabK;
        game.ball.y = plan.ballOriginY + (holdY - plan.ballOriginY) * grabK;
        game.ball.z = 0;
        game.ball.trail = [];
        const holdMsg = plan.isGoalKick
          ? `Six mètres · ${awayGk.name} prépare la relance courte`
          : `${awayGk.name} maîtrise le ballon et temporise`;
        lineEl.textContent = holdMsg;
        if (plan.stageLogged < 0.5) {
          plan.stageLogged = 0.5;
          if (settings.defMode === 'TICKER') pushTickerLine(holdMsg);
        }
      } else {
        if (!plan.gkPassDone) {
          plan.gkPassDone = true;
          game.matchStats.away.passes += 1;
          game.matchStats.away.passesOk += 1;
          sfx.pass();
        }
        const k = clamp((progress - 0.18) / (gkPhaseEnd - 0.18), 0, 1);
        game.ball.x = awayGk.x + (cb.x - awayGk.x) * k;
        game.ball.y = awayGk.y + (cb.y - awayGk.y) * k;
        game.ball.z = 4 * k * (1 - k) * (plan.isGoalKick ? 2.6 : 1.4);
        game.ball.spin += dt * 12;
        game.ball.trail.push({ x: game.ball.x, y: game.ball.y, z: game.ball.z });
        if (game.ball.trail.length > 18) game.ball.trail.shift();
        lineEl.textContent = `${awayGk.name} relance proprement sur ${cb.name}`;
      }

      updatePlayerMotion(awayGk, prevGkX, prevGkY, dt);
      updatePlayerMotion(cb, prevCbX, prevCbY, dt);
      updatePlayerMotion(mid, prevMidX, prevMidY, dt);
      updatePlayerMotion(winger, prevWngX, prevWngY, dt);
      updatePlayerMotion(oppWing, prevOppX, prevOppY, dt);
      updatePlayerMotion(striker, prevStrX, prevStrY, dt);
      updatePlayerMotion(def, prevDefX, prevDefY, dt);
      game.home.forEach((p, i) => {
        if (i === 0 || i === plan.defIdx) return;
        const px = p.x, py = p.y;
        p.x = clamp(p.x - 10 * dt, -42, 20);
        updatePlayerMotion(p, px, py, dt);
      });
      return;
    }

    atkProgress = clamp((progress - gkPhaseEnd) / (1 - gkPhaseEnd), 0, 1);
    awayGk.x += (HALF_L - 1.6 - awayGk.x) * Math.min(1, dt * 4);
    awayGk.y += (0 - awayGk.y) * Math.min(1, dt * 4);
    updatePlayerMotion(awayGk, prevGkX, prevGkY, dt);
  }

  if (atkProgress < 0.36) {
    const k = atkProgress / 0.36;
    const bx = plan.startX + (p1x - plan.startX) * k;
    const by = plan.startY + (p1y - plan.startY) * k;
    striker.x += (shotFromX + 8 - striker.x) * Math.min(1, dt * 4);
    striker.y += (shotFromY - striker.y) * Math.min(1, dt * 4);
    if (plan.isGkRestart) {
      if (!plan.cbPassDone) {
        plan.cbPassDone = true;
        game.matchStats.away.passes += 1;
        game.matchStats.away.passesOk += 1;
        game.ball.trail = [];
        sfx.pass();
      }
      carrier1.x += (p1x - carrier1.x) * Math.min(1, dt * 4.5);
      carrier1.y += (p1y - carrier1.y) * Math.min(1, dt * 4.5);
      game.ball.x = bx; game.ball.y = by; game.ball.z = 4 * k * (1 - k) * 1.1; game.ball.spin += dt * 14;
      game.ball.trail.push({ x: bx, y: by, z: game.ball.z });
      if (game.ball.trail.length > 20) game.ball.trail.shift();
      lineEl.textContent = `${cb.name} trouve ${carrier1.name} vers l'avant`;
    } else {
      carrier1.x += (bx - carrier1.x) * Math.min(1, dt * 8);
      carrier1.y += (by - carrier1.y) * Math.min(1, dt * 8);
      game.ball.x = bx; game.ball.y = by; game.ball.z = 0; game.ball.spin += dt * 12;
      lineEl.textContent = msg1;
    }
    if (plan.stageLogged < 1) {
      plan.stageLogged = 1;
      game.matchStats.away.passes += 1; game.matchStats.away.passesOk += 1;
      if (settings.defMode === 'TICKER') pushTickerLine(plan.isGkRestart ? `${cb.name} relance sur ${carrier1.name}` : msg1);
    }
  } else if (atkProgress < 0.72) {
    if (!plan.p1Done) {
      plan.p1Done = true;
      game.matchStats.away.passes += 1; game.matchStats.away.passesOk += 1;
      if (plan.pattern === 'SWITCH_WING' || plan.pattern === 'WING_CROSS') sfx.lob(); else sfx.pass();
    }
    const k = (atkProgress - 0.36) / 0.36;
    const destX = plan.pattern === 'WING_CROSS' ? shotFromX : p2x;
    const destY = plan.pattern === 'WING_CROSS' ? shotFromY : p2y;
    const bx = p1x + (destX - p1x) * k, by = p1y + (destY - p1y) * k;
    shooter.x += (destX - shooter.x) * Math.min(1, dt * 7);
    shooter.y += (destY - shooter.y) * Math.min(1, dt * 7);
    def.x += (destX - 3 - def.x) * Math.min(1, dt * 6);
    def.y += (destY - def.y) * Math.min(1, dt * 6);
    const arc = (plan.pattern === 'SWITCH_WING' || plan.pattern === 'WING_CROSS') ? 9.5 : 1.4;
    game.ball.x = bx; game.ball.y = by; game.ball.z = 4 * k * (1 - k) * arc; game.ball.spin += dt * 16;
    game.ball.trail.push({ x: bx, y: by, z: game.ball.z });
    if (game.ball.trail.length > 22) game.ball.trail.shift();
    lineEl.textContent = msg2;
    if (plan.stageLogged < 2) { plan.stageLogged = 2; if (settings.defMode === 'TICKER') pushTickerLine(msg2); }
  } else {
    const k = clamp((atkProgress - 0.72) / 0.28, 0, 1);
    if (game.simOutcome === 'RECOVER') {
      if (!plan.p2Done) {
        plan.p2Done = true;
        game.matchStats.away.passes += 1;
        game.matchStats.home.tackles += 1;
        bumpPlayerStat(def, 'home', 'tackles');
        def.tackleTimer = 0.45; def.tackleDirX = 1; def.tackleDirY = 0;
        sfx.tackle(); sfx.crowdReact('DRIBBLE');
        spawnParticles(def.x, def.y, 9);
        let recMsg = `Intervention propre de ${def.name} ! Ballon récupéré.`;
        const cardProb = game.homeStratIdx >= 2 ? 0.11 : (game.homeStratIdx === 0 ? 0.06 : 0.085);
        if (!game.tuto.active && def && !def.sentOff && Math.random() < cardProb) {
          if (Math.random() < 0.05) {
            def.sentOff = true;
            recMsg = `🟥 Tacle en dernier recours de ${def.name} · Expulsé !`;
          } else if (def.yellowCard) {
            def.sentOff = true;
            recMsg = `🟨🟥 2e jaune pour ${def.name} · Expulsé !`;
          } else {
            def.yellowCard = true;
            recMsg = `🟨 Faute tactique de ${def.name} · Attaque coupée.`;
          }
        }
        card.classList.add('safe'); tCard.classList.add('safe');
        document.getElementById('simTag').textContent = 'DÉFENSE SOLIDE';
        document.getElementById('tickerTag').textContent = 'BALLON RÉCUPÉRÉ';
        lineEl.textContent = recMsg;
        if (settings.defMode === 'TICKER') pushTickerLine(recMsg);
      }
      game.ball.x = def.x + 2 * k; game.ball.y = def.y; game.ball.z = 0;
    } else if (game.simOutcome === 'MISS') {
      if (!plan.p2Done) {
        plan.p2Done = true;
        game.matchStats.away.shots += 1;
        bumpPlayerStat(shooter, 'away', 'shots');
        shooter.kickTimer = 0.35;
        sfx.shot();
        homeGk.diveTimer = 0.45; homeGk.diveDelay = 0;
        homeGk.diveDir = plan.goalY >= homeGk.y ? 1 : -1;
        game.homeGkDiveY = clamp(plan.goalY * 0.45, -GOAL_HALF_W + 0.5, GOAL_HALF_W - 0.5);
      }
      const targetX = plan.missOver ? -HALF_L - 6.0 : -HALF_L - 3.2;
      game.ball.x = shotFromX + (targetX - shotFromX) * k;
      game.ball.y = shotFromY + (plan.goalY - shotFromY) * k;
      game.ball.z = 4 * k * (1 - k) * (plan.missOver ? 6.8 : 1.6);
      game.ball.spin += dt * 20;
      game.ball.trail.push({ x: game.ball.x, y: game.ball.y, z: game.ball.z });
      if (game.ball.trail.length > 22) game.ball.trail.shift();
      homeGk.y += (game.homeGkDiveY - homeGk.y) * Math.min(1, dt * 7);
      if (k >= 0.85 && !plan.resolved) {
        plan.resolved = true;
        sfx.crowdReact('MISS');
        const missMsg = plan.missOver
          ? `Frappe trop haute de ${shooter.name} · Au-dessus !`
          : `Tir non cadré de ${shooter.name} · À côté !`;
        card.classList.add('safe'); tCard.classList.add('safe');
        document.getElementById('simTag').textContent = 'TIR NON CADRÉ';
        document.getElementById('tickerTag').textContent = 'SORTIE DE BUT';
        lineEl.textContent = missMsg;
        if (settings.defMode === 'TICKER') pushTickerLine(missMsg);
      }
    } else {
      if (!plan.p2Done) {
        plan.p2Done = true;
        game.matchStats.away.shots += 1;
        game.matchStats.away.onTarget += 1;
        bumpPlayerStat(shooter, 'away', 'shots');
        bumpPlayerStat(shooter, 'away', 'onTarget');
        shooter.kickTimer = 0.35;
        sfx.shot();
        homeGk.diveTimer = 0.65; homeGk.diveDelay = 0;
        homeGk.diveDir = plan.goalY >= homeGk.y ? 1 : -1;
        game.homeGkDiveY = game.simOutcome === 'SAVE' ? plan.goalY : plan.goalY * 0.3;
      }
      const targetX = game.simOutcome === 'SAVE' ? -HALF_L + 3.2 : -HALF_L - 2.2;
      game.ball.x = shotFromX + (targetX - shotFromX) * k;
      game.ball.y = shotFromY + (plan.goalY - shotFromY) * k;
      game.ball.z = 4 * k * (1 - k) * (plan.pattern === 'LONG_SHOT' ? 2.8 : 1.3);
      game.ball.spin += dt * 22;
      game.ball.trail.push({ x: game.ball.x, y: game.ball.y, z: game.ball.z });
      if (game.ball.trail.length > 22) game.ball.trail.shift();
      homeGk.y += (game.homeGkDiveY - homeGk.y) * Math.min(1, dt * 9);
      if (game.simOutcome === 'SAVE') {
        if (k >= 0.9 && !plan.resolved) {
          plan.resolved = true;
          game.matchStats.home.saves += 1;
          bumpPlayerStat(homeGk, 'home', 'saves');
          sfx.save(); sfx.crowdReact('DRIBBLE');
          const saveMsg = `Parade décisive de ${homeGk.name} devant ${shooter.name} !`;
          card.classList.add('safe'); tCard.classList.add('safe');
          document.getElementById('simTag').textContent = 'ARRÊT DU GARDIEN !';
          document.getElementById('tickerTag').textContent = 'ARRÊT DU GARDIEN !';
          lineEl.textContent = saveMsg;
          if (settings.defMode === 'TICKER') pushTickerLine(saveMsg);
        }
      } else {
        const gMsg = `Frappe imparable de ${shooter.name} !`;
        lineEl.textContent = gMsg;
        if (plan.stageLogged < 3) { plan.stageLogged = 3; if (settings.defMode === 'TICKER') pushTickerLine(gMsg); }
      }
    }
  }

  updatePlayerMotion(mid, prevMidX, prevMidY, dt);
  updatePlayerMotion(winger, prevWngX, prevWngY, dt);
  updatePlayerMotion(oppWing, prevOppX, prevOppY, dt);
  updatePlayerMotion(striker, prevStrX, prevStrY, dt);
  updatePlayerMotion(def, prevDefX, prevDefY, dt);

  game.home.forEach((p, i) => {
    if (i === 0 || i === plan.defIdx) return;
    const px = p.x, py = p.y;
    p.x = clamp(p.x - 16 * dt, -42, 20);
    updatePlayerMotion(p, px, py, dt);
  });

  if (game.simTimer <= 0) {
    if (game.simOutcome === 'GOAL') {
      triggerConcededGoal(shooter);
      game.state = 'WAVE_ATTACK';
      syncHudControls();
    } else {
      startWave(false);
    }
  }
}

export function step(dt) {
  game.clockAnim += dt;
  game.netShake = Math.max(0, game.netShake - dt * 1.9);
  game.botNetShake = Math.max(0, game.botNetShake - dt * 1.9);
  game.camShake = Math.max(0, game.camShake - dt * 1.8);
  game.particles = game.particles.filter((pt) => {
    pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.life -= dt;
    return pt.life > 0;
  });
  game.impactRings = game.impactRings.filter((rg) => {
    rg.life -= dt;
    return rg.life > 0;
  });

  if (['HOME', 'PRE_MATCH', 'HALF_TIME', 'FULL_TIME'].includes(game.state)) {
    updateCamera(dt, true);
    return;
  }
  if (game.paused) return;
  if (isReplayActive()) {
  stepReplay(dt);
  return;
}
  updateCamera(dt);

  if (game.shootout?.active) {
    const so = game.shootout;
    game.inputLockTimer = Math.max(0, game.inputLockTimer - dt);
    if (so.pauseTimer > 0) {
      so.pauseTimer -= dt;
      if (so.pauseTimer <= 0) {
        if (so.finishedResult) {
          const res = so.finishedResult;
          const cb = so.onComplete;
          game.shootout = null;
          if (cb) cb(res);
          return;
        }
        setupShootoutTurn();
      }
      return;
    }
    if (so.phase === 'SAVE' && so.aiShot) {
      const sh = so.aiShot;
      const homeGk = game.home[0];
      sh.t += dt;
      const k = clamp(sh.t / sh.dur, 0, 1);
      game.ball.x = sh.startX + (sh.targetX - sh.startX) * k;
      game.ball.y = sh.startY + (sh.targetY - sh.startY) * k;
      game.ball.z = 4 * k * (1 - k) * 1.1;
      game.ball.trail.push({ x: game.ball.x, y: game.ball.y, z: game.ball.z });
      homeGk.y += (sh.diveY - homeGk.y) * Math.min(1, dt * 11);
      homeGk.diveTimer = Math.max(0, homeGk.diveTimer - dt);
      if (k >= 1 && !sh.resolved) {
        sh.resolved = true;
        so.aiShot = null;
        const gkReach = 2.05 + (((homeGk.stats?.gk || 75) - 75) * 0.015) - (sh.shooterPenalty || 0);
        const saved = !sh.aiMiss && Math.abs(sh.targetY - homeGk.y) < gkReach;
        if (sh.aiMiss) {
          sfx.crowdReact('MISS');
          finishShootoutKick(false, 'TIR ADVERSE À CÔTÉ !');
        } else if (saved) {
          sfx.save(); sfx.crowdReact('DRIBBLE');
          finishShootoutKick(false, '🧤 ARRÊT DU GARDIEN !');
        } else {
          sfx.concede(); game.botNetShake = 1.0;
          finishShootoutKick(true, 'BUT ADVERSE…');
        }
      }
      return;
    }
    if (so.phase === 'SHOOT' && game.ball.mode === 'SHOT') {
      stepGoalkeeper(game.away[0], dt, null);
    } else {
      return;
    }
  }

  const tempoOwner = game.home.find((p) => !p.hidden && p.id === game.ball.ownerId);
  const oppTempoScale = (tempoOwner?.trait?.id === 'MAESTRO' && tempoOwner.x > -18 && tempoOwner.x < 34 && game.ball.mode === 'NONE')
    ? getMatchTraitModifiers(tempoOwner.trait).timeSlowScale
    : 1;
  const oppDt = dt * oppTempoScale;
  game.inputLockTimer = Math.max(0, game.inputLockTimer - dt);
  if (game.pendingSetPiece) {
    game.pendingSetPiece.timer -= dt;
    if (game.pendingSetPiece.timer <= 0) {
      const sp = game.pendingSetPiece;
      game.pendingSetPiece = null;
      if (sp.type === 'PENALTY') startPenalty(sp.player, true);
      else startFreeKick(sp.x, sp.y, sp.player, true);
    }
    return;
  }
  if (game.pendingLoss) {
    game.pendingLoss.timer -= dt;
    const def = game.away.find((p) => p.id === game.pendingLoss.defId);
    if (def) {
      const px = def.x, py = def.y;
      def.tackleTimer = Math.max(0, def.tackleTimer - dt);
      if (def.tackleTimer > 0) {
        def.x = clamp(def.x + def.tackleDirX * 10 * dt, -36, HALF_L - 2);
        def.y = clamp(def.y + def.tackleDirY * 10 * dt, -HALF_W + 1, HALF_W - 1);
      }
      updatePlayerMotion(def, px, py, dt);
      game.ball.x = def.x - 1.1;
      game.ball.y = def.y;
      game.ball.z = 0;
    }
    game.home.forEach((p) => {
      if (p.hidden) return;
      const px = p.x, py = p.y;
      p.fallTimer = Math.max(0, p.fallTimer - dt);
      if ((p.dribbleTimer || 0) > 0) {
        p.dribbleTimer = Math.max(0, p.dribbleTimer - dt);
        p.x = clamp(p.x + (p.dribbleVx || 0) * dt, -44, 46.5);
        p.y = clamp(p.y + (p.dribbleVy || 0) * dt, -31, 31);
      }
      updatePlayerMotion(p, px, py, dt);
    });
    if (game.pendingLoss.timer <= 0) {
      const reason = game.pendingLoss.reason;
      game.pendingLoss = null;
      simDefense(reason);
    }
    return;
  }

  if (game.pendingStopReport) {
    game.pendingStopReport.timer -= dt;
    if (game.pendingStopReport.timer <= 0) {
      game.pendingStopReport = null;
      hooks.reportTutoAction('STOP', 'Bien joué ! Tu sais maintenant t\'arrêter net pour temporiser.', 280);
    }
  }
  if (game.goalPause > 0) {
    game.goalPause -= dt;
    recordPostGoalFrame(dt);
    if (game.goalPause <= 0 && !game.tuto.active) {
      const resumeAfterGoal = () => {
        if (game.afterGoalTurn === 'AWAY') {
          game.afterGoalTurn = 'HOME';
          simDefense('Engagement adverse');
        } else {
          startWave(true);
        }
      };
      if (startPendingReplay(resumeAfterGoal)) return;
      resumeAfterGoal();
    }
    return;
  }

  if (game.pendingPass) {
    game.pendingPass.timer -= dt;
    if (game.pendingPass.timer <= 0) {
      const m = game.home.find((p) => !p.hidden && p.id === game.pendingPass.mateId);
      game.pendingPass = null;
      if (m) doDirectPass(m, false);
    }
  }

  if (!game.shootout?.active && (game.kickOffWaiting || game.waveWaiting)) return;

  if (!game.tuto.active && !game.shootout?.active) {
    game.elapsed += dt;
    if (game.homeSquad.bench.length > 0 && game.half === 2 && (game.subsMade || 0) < 6) {
      const min = getMinute();
      const wave = game.subWave || 0;
      const tiredStarters = game.home.filter((p, idx) => idx > 0 && !p.hidden && !p.sentOff && p.stamina < 48);
      if (wave === 0 && (min >= 60 || (min >= 52 && tiredStarters.length >= 2))) {
        game.subWave = 1;
        game.quickSubPrompted = true;
        const left = 6 - (game.subsMade || 0);
        const label = min < 60 && tiredStarters.length >= 2
          ? `⚠️ ${min}' · FATIGUE (${tiredStarters.length} joueurs) · VAGUE 1/2`
          : `🔄 ${min}' · REMPLACEMENTS (Vague 1/2 · ${left} restants)`;
        hooks.onQuickSubPrompt(label);
      } else if (wave === 1 && (min >= 75 || (min >= 70 && tiredStarters.filter((p) => p.stamina < 44).length >= 2))) {
        game.subWave = 2;
        const left = 6 - (game.subsMade || 0);
        hooks.onQuickSubPrompt(`🔄 ${min}' · 2e VAGUE DE REMPLACEMENTS (${left} restants)`);
      }
    }
    if (game.elapsed >= game.halfDuration) {
      game.state = game.half === 1 ? 'HALF_TIME' : 'FULL_TIME';
      hooks.openOverlay(game.state);
      return;
    }
  }

  if (!game.tuto.active && !game.shootout?.active) {
    if (game.state === 'SIM_DEFENSE') game.matchStats.away.possTime += dt;
    else game.matchStats.home.possTime += dt;
  }
  if (game.state === 'SIM_DEFENSE') {
    stepSimDefenseAnimation(dt);
    return;
  }

  const owner = game.home.find((p) => !p.hidden && p.id === game.ball.ownerId);

  const isBallFlying = !owner && (game.ball.mode === 'PASS' || game.ball.mode === 'LOB' || game.ball.mode === 'THROUGH');
  const isBallLoose = !owner && game.ball.mode === 'LOOSE';
  const excludePasserId = (isBallFlying && game.ball.flightTime < 0.35) ? game.ball.passerId : null;
  const chaseTargetX = isBallLoose ? (game.ball.isSecondBall && game.ball.looseTimer < 0.40 ? game.ball.dropX : game.ball.x) : game.ball.targetX;
  const chaseTargetY = isBallLoose ? (game.ball.isSecondBall && game.ball.looseTimer < 0.40 ? game.ball.dropY : game.ball.y) : game.ball.targetY;
  const intendedMate = isBallFlying && game.ball.targetPlayerId
    ? game.home.find((p) => !p.hidden && p.id === game.ball.targetPlayerId)
    : null;
  const activeChaser = (isBallFlying || isBallLoose)
    ? (intendedMate || findClosestChaser(chaseTargetX, chaseTargetY, excludePasserId).player)
    : null;

  game.away.forEach((p) => { if (!p.hidden) p.fallTimer = Math.max(0, p.fallTimer - dt); });

  const playerRadius = getPlayerRadius();

  if (game.tuto.active) {
    const curStepId = TUTO_STEPS[game.tuto.stepIdx]?.id;
    game.home.forEach((p) => {
      if (p.hidden) return;
      const prevX = p.x, prevY = p.y;
      p.kickTimer = Math.max(0, p.kickTimer - dt); p.dribbleBoost = Math.max(0, p.dribbleBoost - dt);
      p.dribbleCooldown = Math.max(0, (p.dribbleCooldown || 0) - dt);
      p.dribbleResetTimer = Math.max(0, (p.dribbleResetTimer || 0) - dt);
      if (p.dribbleResetTimer <= 0) p.dribbleChain = 0;
      if ((p.dribbleTimer || 0) > 0) {
        p.dribbleTimer = Math.max(0, p.dribbleTimer - dt);
        p.x = clamp(p.x + (p.dribbleVx || 0) * dt, -44, 46);
        p.y = clamp(p.y + (p.dribbleVy || 0) * dt, -31, 31);
      }
      if (owner && p.id === owner.id && !p.stopped && (p.sprintHeld || p.autoRun)) {
        const spd = p.sprintHeld ? 16.8 : 7.4;
        p.x = clamp(p.x + (spd + p.dribbleBoost * 9) * dt, -44, 46);
        if (p.sprintHeld && Math.random() < 0.35) spawnParticles(p.x - 1.2, p.y, 1, 'rgba(220,245,215,0.55)');
      } else if (activeChaser && p.id === activeChaser.id) {
        const dx = chaseTargetX - p.x, dy = chaseTargetY - p.y, d = Math.hypot(dx, dy);
        if (d > 0.35) {
          const mv = Math.min(d, (p.callRunTimer > 0 ? 16.2 : 14.8) * dt);
          p.x = clamp(p.x + (dx / d) * mv, -45, 48);
          p.y = clamp(p.y + (dy / d) * mv, -HALF_W + 1, HALF_W - 1);
        }
      } else if (p.callRunTimer > 0) {
        p.callRunTimer = Math.max(0, p.callRunTimer - dt);
        const targetRunX = p.oneTwoTarget ? 22 : 34;
        if (p.x < targetRunX) p.x = clamp(p.x + 12.5 * dt, -44, targetRunX);
      }
      updatePlayerMotion(p, prevX, prevY, dt);
    });

    if (curStepId === 'DRIBBLE' && owner && game.tuto.awaitingAction) {
      const activeDef = game.tuto.dribbledCount === 0 ? game.away[2] : game.away[3];
      if (activeDef && !activeDef.hidden && activeDef.fallTimer <= 0) {
        const px = activeDef.x, py = activeDef.y;
        activeDef.tackleTimer = Math.max(0, activeDef.tackleTimer - dt);
        const d = distPt(owner.x, owner.y, activeDef.x, activeDef.y);
        if (activeDef.x > owner.x + 1.5) activeDef.x -= 2.4 * dt;
        activeDef.y += (owner.y - activeDef.y) * Math.min(1, dt * 1.4);
        updatePlayerMotion(activeDef, px, py, dt);
        if (d < playerRadius * 1.75 && owner.dribbleBoost <= 0) {
          sfx.tackle(); activeDef.tackleTimer = 0.35; activeDef.tackleDirX = -1; activeDef.tackleDirY = 0;
          spawnParticles(owner.x, owner.y, 8);
          game.tuto.awaitingAction = false;
          setTimeout(() => { if (game.tuto.active) hooks.showTutoModal('FAIL', 'Le défenseur t\'a pris le ballon avant ton crochet !'); }, 280);
        }
      }
    }
    if (!game.away[0].hidden) stepGoalkeeper(game.away[0], dt, owner);
  } else if (!game.shootout?.active) {
    game.waveTime += dt;
    const homeStrat = STRATEGIES[game.homeStratIdx];
    const awayStrat = STRATEGIES[game.awayStratIdx];
    const offsideLineX = computeOffsideLineX();
    const carrierInBox = Boolean(owner && owner.x > HALF_L - 17 && Math.abs(owner.y) < 18.5);

    const homeInputs = game.home.map((p, idx) => {
      const [bx, by] = getFormationPoint(game.homeFormation, idx, false);
      return {
        id: p.id, index: idx, isGK: idx === 0, hidden: p.hidden,
        x: p.x, y: p.y, vx: p.vx, vy: p.vy, baseX: bx, baseY: by,
        sprintHeld: p.sprintHeld,
        offense: p.stats?.offense ?? p.stats?.passing ?? 75,
        defense: p.stats?.defense ?? p.stats?.defending ?? 75,
        trait: p.trait || null,
      };
    });
    const awayInputs = game.away.map((p, idx) => {
      const [bx, by] = getFormationPoint(game.awayFormation, idx, true);
      return {
        id: p.id, index: idx, isGK: idx === 0, hidden: p.hidden,
        x: p.x, y: p.y, vx: p.vx, vy: p.vy, baseX: -bx, baseY: by,
        sprintHeld: false,
        offense: p.stats?.offense ?? p.stats?.passing ?? 75,
        defense: p.stats?.defense ?? p.stats?.defending ?? 75,
        trait: p.trait || null,
      };
    });

    const homeRefCarrierId = owner ? owner.id : (activeChaser ? activeChaser.id : null);
    const aiHome = computeTactics({
      team: 'home',
      formationId: game.homeFormation,
      oppFormationId: game.awayFormation,
      players: homeInputs,
      opponents: awayInputs,
      ball: {
        x: game.ball.x, y: game.ball.y,
        ownerId: homeRefCarrierId,
        ownerTeam: homeRefCarrierId ? 'home' : null,
        mode: game.ball.mode,
        isFlying: isBallFlying,
        isLoose: isBallLoose,
        targetX: game.ball.targetX, targetY: game.ball.targetY,
      },
      strat: homeStrat,
      offsideLineX,
      fieldHalfL: HALF_L,
      fieldHalfW: HALF_W,
      dt,
    });

    const aiAway = computeTactics({
      team: 'away',
      formationId: game.awayFormation,
      oppFormationId: game.homeFormation,
      players: awayInputs,
      opponents: homeInputs,
      ball: {
        x: game.ball.x, y: game.ball.y,
        ownerId: owner ? owner.id : null,
        ownerTeam: owner ? 'home' : null,
        mode: game.ball.mode,
        isFlying: isBallFlying,
        isLoose: isBallLoose,
        targetX: game.ball.targetX, targetY: game.ball.targetY,
      },
      strat: awayStrat,
      offsideLineX,
      fieldHalfL: HALF_L,
      fieldHalfW: HALF_W,
      dt,
    });

    game.home.forEach((p, i) => {
      if (p.hidden) return;
      const prevX = p.x, prevY = p.y;
      p.dribbleBoost = Math.max(0, p.dribbleBoost - dt); p.graceTimer = Math.max(0, p.graceTimer - dt); p.kickTimer = Math.max(0, p.kickTimer - dt);
      p.tackleTimer = Math.max(0, p.tackleTimer - dt); p.diveTimer = Math.max(0, p.diveTimer - dt); p.callRunTimer = Math.max(0, p.callRunTimer - dt);
      if (p.callRunTimer <= 0) p.oneTwoTarget = false;

      p.dribbleCooldown = Math.max(0, (p.dribbleCooldown || 0) - dt);
      p.dribbleResetTimer = Math.max(0, (p.dribbleResetTimer || 0) - dt);
      if (p.dribbleResetTimer <= 0) p.dribbleChain = 0;
      if ((p.dribbleTimer || 0) > 0) {
        p.dribbleTimer = Math.max(0, p.dribbleTimer - dt);
        p.x = clamp(p.x + (p.dribbleVx || 0) * dt, -44, 46.5);
        p.y = clamp(p.y + (p.dribbleVy || 0) * dt, -31, 31);
      }
      if (owner && p.id === owner.id) {
        p.boxTimer = carrierInBox ? (p.boxTimer + dt) : Math.max(0, p.boxTimer - dt * 2);
        if (!p.stopped || p.sprintHeld) {
          const sp = p.sprintHeld ? 1.54 : 1.0;
          const paceMult = clamp(0.90 + ((p.stats?.pace || 75) - 70) * 0.0045, 0.85, 1.06);
          const stamMult = p.stamina < 55 ? 0.78 + (p.stamina / 55) * 0.22 : 1.0;
          const adaptMult = (game.careerMeta?.home?.adaptLeft > 0) ? 0.93 : 1.0;
          const ownerTraitFx = getMatchTraitModifiers(p.trait);
          const moveSpd = (7.4 * sp * paceMult * stamMult * adaptMult * ownerTraitFx.speedMult + p.dribbleBoost * 6.5);
          if (p.x > 44.5 && Math.abs(p.y) > 18) {
            p.stopped = true;
            p.facing = Math.atan2(-p.y * 0.65, HALF_L - 8 - p.x);
          } else if (p.x > 30 && Math.abs(p.y) > 12) {
            const dirY = -Math.sign(p.y) * 0.56;
            p.x = clamp(p.x + moveSpd * 0.82 * dt, -48, 46.5);
            p.y = clamp(p.y + moveSpd * dirY * dt, -31, 31);
          } else {
            p.x = clamp(p.x + moveSpd * dt, -48, 46.5);
          }
          if (p.sprintHeld) {
            const spdStat = p.stats?.speed ?? p.stats?.pace ?? 75;
            const enduMult = clamp(1.08 - ((spdStat - 60) / 35) * 0.24, 0.80, 1.12);
            p.stamina = clamp(p.stamina - 4.2 * enduMult * ownerTraitFx.sprintDrainMult * getActiveWeather().stamina * dt, 20, 100);
          }
        }
        updatePlayerMotion(p, prevX, prevY, dt);
        return;
      }
      p.boxTimer = 0;

      if (activeChaser && p.id === activeChaser.id) {
        const dx = chaseTargetX - p.x, dy = chaseTargetY - p.y, d = Math.hypot(dx, dy);
        if (d > 0.35) {
          const paceMult = 0.86 + ((p.stats?.pace || 75) - 60) * 0.008;
          const mv = Math.min(d, (p.callRunTimer > 0 ? 16.5 : 15.0) * paceMult * dt);
          p.x = clamp(p.x + (dx / d) * mv, -45, 48.5);
          p.y = clamp(p.y + (dy / d) * mv, -HALF_W + 1, HALF_W - 1);
        }
        updatePlayerMotion(p, prevX, prevY, dt);
        return;
      }

      if (i === 0) {
        const [bx] = getFormationPoint(game.homeFormation, 0, false);
        const ty = clamp(game.ball.y * 0.25, -4, 4);
        p.x += (bx - p.x) * Math.min(1, dt * 3.1);
        p.y += (ty - p.y) * Math.min(1, dt * 3.1);
        updatePlayerMotion(p, prevX, prevY, dt);
        return;
      }

      const ai = aiHome[p.id];
      const paceMult = clamp(0.90 + ((p.stats?.pace || 75) - 70) * 0.0045, 0.85, 1.06);
      const stamMult = p.stamina < 55 ? 0.78 + (p.stamina / 55) * 0.22 : 1.0;
      const adaptMult = (game.careerMeta?.home?.adaptLeft > 0) ? 0.93 : 1.0;

      if (p.callRunTimer > 0) {
        const tx = clamp(Math.min(p.x + 16, offsideLineX - OFFSIDE_MARGIN), -44, 47.5);
        const dx = tx - p.x;
        if (dx > 0.25) p.x = limitToOffside(p.x, clamp(p.x + 12.2 * paceMult * stamMult * adaptMult * dt, -44, 47.5), offsideLineX - OFFSIDE_MARGIN, dt);
      } else if (ai) {
        const dx = ai.x - p.x, dy = ai.y - p.y, d = Math.hypot(dx, dy);
        if (d > 0.45) {
          const sprintFollow = owner?.sprintHeld ? 1.06 : 1.0;
          const maxSpd = Math.min(13.5, 11.4 * paceMult * stamMult * adaptMult * ai.speedMult * sprintFollow);
          const targetSpd = d < 3.0 ? maxSpd * (d / 3.0) : maxSpd;
          const accel = ai.state === 'RUN' ? 9.0 : 6.5;
          const steerX = p.vx + ((dx / d) * targetSpd - p.vx) * Math.min(1, dt * accel);
          const steerY = p.vy + ((dy / d) * targetSpd - p.vy) * Math.min(1, dt * accel);
          p.x = limitToOffside(p.x, clamp(p.x + steerX * dt, -44, 47.5), offsideLineX - OFFSIDE_MARGIN, dt);
          p.y = clamp(p.y + steerY * dt, -HALF_W + 2, HALF_W - 2);
        }
      }
      updatePlayerMotion(p, prevX, prevY, dt);
      p.stamina = clamp(p.stamina - (ai?.state === 'RUN' ? 0.50 : 0.32) * dt, 20, 100);
    });

    for (let i = 0; i < game.away.length; i++) {
      const p = game.away[i];
      if (p.hidden) continue;
      const prevX = p.x, prevY = p.y;
      p.kickTimer = Math.max(0, p.kickTimer - oppDt); p.tackleTimer = Math.max(0, p.tackleTimer - oppDt);
      if (i === 0) {
        if (stepGoalkeeper(p, oppDt, owner) === 'STOLEN') return;
        continue;
      }
      if (p.fallTimer > 0) {
        updatePlayerMotion(p, prevX, prevY, oppDt);
        continue;
      }
      p.diveTimer = Math.max(0, p.diveTimer - oppDt);
      if (p.tackleTimer > 0) {
        p.x = clamp(p.x + p.tackleDirX * 18 * oppDt, -36, HALF_L - 2);
        p.y = clamp(p.y + p.tackleDirY * 18 * oppDt, -HALF_W + 1, HALF_W - 1);
        if (Math.random() < 0.45) spawnParticles(p.x, p.y, 1, 'rgba(130,210,120,0.65)');
        updatePlayerMotion(p, prevX, prevY, oppDt);
        continue;
      }

      const ai = aiAway[p.id];
      const defStat = p.stats?.defense ?? p.stats?.defending ?? 75;
      const defMult = clamp(0.90 + (defStat - 70) * 0.0045, 0.85, 1.06);
      const ballDx = game.ball.x - p.x, ballDy = game.ball.y - p.y;
      const dBall = Math.max(0.01, Math.hypot(ballDx, ballDy));

      if (ai && ai.shouldPress) {
        const ownerShielded = Boolean(owner && (owner.dribbleBoost > 0 || (owner.graceTimer > 0 && !ai.boxCollapse)));
        const dOwner = owner ? distPt(owner.x, owner.y, p.x, p.y) : dBall;
        const inFinalZone = owner && owner.x > HALF_L - 20;
        const holdJockey = owner && (ownerShielded || (owner.stopped && !inFinalZone && dOwner < playerRadius * 2.55));
        const tgtX = holdJockey ? clamp(owner.x + (ownerShielded ? 4.0 : 2.9), -32, HALF_L - 2.2) : (dBall < 4.5 ? game.ball.x : ai.x);
        const tgtY = holdJockey ? owner.y : (dBall < 4.5 ? game.ball.y : ai.y);
        const dx = tgtX - p.x, dy = tgtY - p.y, d = Math.hypot(dx, dy);
        if (d < 0.7) {
          p.vx *= Math.exp(-9 * oppDt);
          p.vy *= Math.exp(-9 * oppDt);
        } else {
          const baseSpd = (ai.boxCollapse ? 11.4 : (isBallLoose ? 11.2 : 9.2 + Math.min(1.1, awayStrat.press) * 2.6)) * defMult;
          const spd = ownerShielded ? baseSpd * 0.48 : (d < 2.6 ? baseSpd * (d / 2.6) : baseSpd);
          const steerX = p.vx + ((dx / d) * spd - p.vx) * Math.min(1, oppDt * 7.2);
          const steerY = p.vy + ((dy / d) * spd - p.vy) * Math.min(1, oppDt * 7.2);
          p.x = clamp(p.x + steerX * oppDt, -32, HALF_L - 2.2);
          p.y = clamp(p.y + steerY * oppDt, -HALF_W + 2, HALF_W - 2);
        }
        const canTackle = owner && (ai.boxCollapse || owner.graceTimer <= 0) && owner.dribbleBoost <= 0 && (dBall < 2.5 || !owner.sprintHeld);
        if (dBall < (ai.boxCollapse ? 3.5 : 3.1) && canTackle) {
          sfx.tackle(); spawnParticles(p.x, p.y, 5);
          p.tackleTimer = 0.34; p.tackleDirX = ballDx / dBall; p.tackleDirY = ballDy / dBall;
        }
      } else if (ai) {
        const dx = ai.x - p.x, dy = ai.y - p.y, d = Math.hypot(dx, dy);
        if (d > 0.45) {
          const maxSpd = 10.8 * defMult * ai.speedMult;
          const targetSpd = d < 2.8 ? maxSpd * (d / 2.8) : maxSpd;
          const accel = ai.state === 'RUN' ? 9.0 : 6.0;
          const steerX = p.vx + ((dx / d) * targetSpd - p.vx) * Math.min(1, oppDt * accel);
          const steerY = p.vy + ((dy / d) * targetSpd - p.vy) * Math.min(1, oppDt * accel);
          p.x = clamp(p.x + steerX * oppDt, -32, HALF_L - 2.2);
          p.y = clamp(p.y + steerY * oppDt, -HALF_W + 2, HALF_W - 2);
        }
      }
      updatePlayerMotion(p, prevX, prevY, Math.max(1e-4, oppDt));
    }
    resolvePlayerCollisions();
  }

  if (owner && !game.shootout?.active) {
    const runFactor = clamp(owner.speed / 10, 0, 1);
    const leadDist = owner.stopped ? 1.15 : (1.35 + Math.sin(owner.stride * 2) * 0.45 * runFactor);
    const fAng = owner.stopped ? 0 : (owner.speed > 0.5 ? owner.facing : 0);
    game.ball.x = owner.x + Math.cos(fAng) * leadDist;
    game.ball.y = owner.y + Math.sin(fAng) * leadDist;
    game.ball.z = 0; game.ball.trail = [];
    game.ball.spin += owner.speed * dt * 1.4;

    if (!game.tuto.active) {
      const inBox = owner.x > HALF_L - 17 && Math.abs(owner.y) < 18.5;
      const contactLimit = inBox ? 0.32 : 0.70;
      let inContact = false;
      if (inBox || owner.graceTimer <= 0) {
        for (const opp of game.away) {
          if (opp.hidden || opp.role === 'GK' || opp.fallTimer > 0) continue;
          const hitDist = inBox ? playerRadius * 1.68 : playerRadius * 1.55;
          const vulnerable = owner.dribbleBoost <= 0 && (inBox || !owner.sprintHeld);
          if (distPt(opp.x, opp.y, owner.x, owner.y) < hitDist && vulnerable) {
            inContact = true;
            owner.contactTimer += oppDt;
            const ownerStr = owner.stats?.strength ?? owner.ovr ?? 75;
            const oppStr = opp.stats?.strength ?? opp.ovr ?? 75;
            const oTrait = getMatchTraitModifiers(owner.trait);
            const dTrait = getMatchTraitModifiers(opp.trait);
            const effContactLimit = clamp(contactLimit + (ownerStr - oppStr) * 0.006 + oTrait.contactResistBonus - dTrait.defDuelBonus, inBox ? 0.22 : 0.50, inBox ? 0.46 : 1.0);
            if (owner.contactTimer > effContactLimit) {
              opp.tackleTimer = 0.34;
              spawnParticles(owner.x, owner.y, 8);

              const canAwardSetPiece = (game.wave - game.lastSetPieceWave) >= 3;
              if (canAwardSetPiece && inBox && Math.random() < 0.16) {
                queueSetPiece('PENALTY', owner, owner.x, owner.y, opp);
                return;
              }
              if (canAwardSetPiece && !inBox && owner.x > 8 && Math.random() < 0.18) {
                queueSetPiece('FREE_KICK', owner, owner.x, owner.y, opp);
                return;
              }

              if (inBox) { sfx.shot(); simDefense('Dégagement de la défense !'); }
              else { sfx.tackle(); simDefense('Tacle défensif !'); }
              return;
            }
            break;
          }
        }
      }
      if (!inContact) {
        owner.contactTimer = Math.max(0, owner.contactTimer - dt * 1.4);
      }
    }
  } else if (game.ball.mode === 'LOOSE') {
    const prevBallX = game.ball.x, prevBallY = game.ball.y;
    game.ball.looseTimer += dt;
    game.ball.x += game.ball.vx * dt;
    game.ball.y += game.ball.vy * dt;
    const drag = Math.exp(-2.8 * dt);
    game.ball.vx *= drag; game.ball.vy *= drag;
    game.ball.z = game.ball.isSecondBall ? Math.max(0, 2.2 * (1 - game.ball.looseTimer / 0.40)) : 0;
    game.ball.spin += Math.hypot(game.ball.vx, game.ball.vy) * dt * 1.1;

    if (Math.abs(game.ball.x) > HALF_L + 0.5 || Math.abs(game.ball.y) > HALF_W + 0.5) {
      if (game.tuto.active) hooks.showTutoModal('FAIL', 'Le ballon est sorti du terrain ! Ajuste mieux la force et la direction.');
      else simDefense(game.ball.x > HALF_L ? 'Sortie de but' : 'Touche adverse');
      return;
    }

    if (game.ball.z < 1.0) {
      for (const opp of game.away) {
        if (opp.hidden || opp.fallTimer > 0) continue;
        const reach = opp.role === 'GK' ? 2.5 : 2.1;
        if (distPointToSegment(opp.x, opp.y, prevBallX, prevBallY, game.ball.x, game.ball.y) < reach) {
          sfx.tackle(); opp.tackleTimer = 0.3;
          if (game.tuto.active) hooks.showTutoModal('FAIL', 'Un défenseur a récupéré le ballon avant ton coéquipier !');
          else simDefense(opp.role === 'GK' ? 'Ballon capté par le gardien !' : 'Ballon récupéré par la défense !');
          return;
        }
      }

      let bestMate = null, bestD = Infinity;
      for (const m of game.home) {
        if (m.hidden || m.role === 'GK') continue;
        const nearDrop = game.ball.isSecondBall
          ? distPt(m.x, m.y, game.ball.dropX, game.ball.dropY) < 6.0
          : distPt(m.x, m.y, game.ball.x, game.ball.y) < 6.0;
        const mateReach = nearDrop ? 3.0 : 2.6;
        const d = distPointToSegment(m.x, m.y, prevBallX, prevBallY, game.ball.x, game.ball.y);
        if (d < mateReach && d < bestD) { bestD = d; bestMate = m; }
      }
      if (bestMate) {
        if (game.ball.pendingOffside && !game.tuto.active) { triggerOffside(); return; }
        finishCatch(bestMate);
        return;
      }
    }

    if (game.ball.looseTimer > 3.4) {
      if (game.tuto.active) hooks.showTutoModal('FAIL', 'Personne n\'a pu récupérer le ballon à temps ! Ajuste ta passe.');
      else simDefense('Ballon perdu');
      return;
    }
  } else if (game.ball.mode !== 'NONE') {
    const prevBallX = game.ball.x, prevBallY = game.ball.y;
    game.ball.flightTime += dt;
    game.ball.spin += dt * (game.ball.mode === 'LOB' ? 11 : 18);
    const t = clamp(game.ball.flightTime / Math.max(0.01, game.ball.flightDur), 0, 1);

    game.ball.x = game.ball.startX + (game.ball.targetX - game.ball.startX) * t;
    game.ball.y = game.ball.startY + (game.ball.targetY - game.ball.startY) * t;
    game.ball.z = 4 * t * (1 - t) * game.ball.lobApex;
    game.ball.trail.push({ x: game.ball.x, y: game.ball.y, z: game.ball.z }); if (game.ball.trail.length > 36) game.ball.trail.shift();

    const isGroundPass = game.ball.mode === 'PASS' || game.ball.mode === 'THROUGH';
    const isDroppingLob = game.ball.mode === 'LOB' && game.ball.flightTime > 0.14 && t > 0.72 && game.ball.z < 3.0;
    const checkTutoLobIntercept = game.tuto.active && TUTO_STEPS[game.tuto.stepIdx]?.id === 'LOB';
    if (!game.shootout?.active && !game.ball.isCornerCross && (!game.tuto.active || checkTutoLobIntercept) && (isGroundPass || isDroppingLob)) {
      for (const opp of game.away) {
        if (opp.hidden || opp.fallTimer > 0) continue;
        if (game.ball.flightTime < 0.12 && distPt(opp.x, opp.y, game.ball.startX, game.ball.startY) < 2.8) continue;
        const reach = (opp.role === 'GK' ? 2.55 : 2.15) + getMatchTraitModifiers(opp.trait).interceptReachBonus;
        if (game.ball.z < 3.2 && distPointToSegment(opp.x, opp.y, prevBallX, prevBallY, game.ball.x, game.ball.y) < reach) {
          if (opp.role === 'GK') sfx.save(); else { sfx.tackle(); opp.tackleTimer = 0.35; }
          if (checkTutoLobIntercept) hooks.showTutoModal('FAIL', 'Le défenseur a intercepté ta passe au sol ! Fais un double tap rapide sur ton coéquipier pour lober.');
          else if (game.tuto.active) hooks.showTutoModal('FAIL', 'Passe interceptée par le défenseur ! Ajuste l\'angle ou le timing.');
          else simDefense(opp.role === 'GK' ? 'Passe captée par le gardien !' : 'Passe interceptée !');
          return;
        }
      }
    }

    if (isGroundPass && t > 0.50 && game.ball.z < 2.2) {
      for (const m of game.home) {
        if (m.hidden || m.role === 'GK' || m.id === game.ball.passerId) continue;
        if (distPointToSegment(m.x, m.y, prevBallX, prevBallY, game.ball.x, game.ball.y) < 2.2) {
          if (game.ball.pendingOffside && !game.tuto.active) { triggerOffside(); return; }
          finishCatch(m);
          return;
        }
      }
    }

    if (game.ball.mode === 'SHOT') {
      if (!game.ball.wallChecked && game.ball.flightTime > 0.08 && game.ball.z < 2.2) {
        for (const wi of [2, 3, 5]) {
          const wp = game.away[wi];
          if (wp.hidden) continue;
          if (distPointToSegment(wp.x, wp.y, prevBallX, prevBallY, game.ball.x, game.ball.y) < 2.1) {
            game.ball.wallChecked = true;
            sfx.save(); sfx.crowdReact('MISS');
            simDefense('Coup franc contré par le mur !');
            return;
          }
        }
      }

      if (!game.tuto.active && !game.shootout?.active && game.ball.wallChecked && game.ball.flightTime > 0.06 && game.ball.z < 2.0) {
        for (const def of game.away) {
          if (def.hidden || def.role === 'GK' || def.fallTimer > 0) continue;
          if (distPt(def.x, def.y, game.ball.startX, game.ball.startY) < 2.2) continue;
          if (distPointToSegment(def.x, def.y, prevBallX, prevBallY, game.ball.x, game.ball.y) < 1.55) {
            sfx.save(); sfx.crowdReact('MISS');
            def.tackleTimer = 0.28;
            spawnParticles(def.x, def.y, 10, 'rgba(255,248,220,0.85)');
            if ((game.wave - game.lastSetPieceWave) >= 2 && Math.random() < 0.32) {
              startCorner(def.y >= 0 ? 1 : -1);
            } else {
              simDefense('Tir contré par la défense !');
            }
            return;
          }
        }
      }

      const gk = game.away[0];
      if (!game.ball.gkChecked && game.ball.x >= HALF_L - 2.3) {
        game.ball.gkChecked = true;
        if (!game.ball.shotOverBar && Math.abs(game.ball.shotGoalLineY) <= GOAL_HALF_W - 0.1) {
          if (!game.tuto.active && !game.shootout?.active) {
            game.matchStats.home.onTarget += 1;
            const sh = game.home.find((p) => p.id === game.ball.passerId);
            if (sh) bumpPlayerStat(sh, 'home', 'onTarget');
          }
          const gkStat = gk.stats?.gk ?? gk.ovr ?? 80;
          const shotOff = game.ball.shotOffense ?? 75;
          const shotDist = game.ball.shotDist ?? 18;
          const closePen = shotDist < 14 ? 0.26 : (shotDist < 18 ? 0.12 : 0);
          const unmarkPen = game.ball.shotIsUnmarked ? 0.22 : 0;
          const powerPen = (game.ball.shotPower ?? 0.6) > 0.72 ? 0.26 : 0;
          const rawReach = (game.tuto.active ? 1.35 : 1.68) + (gkStat - shotOff) * 0.008 - closePen - unmarkPen - powerPen;
          const reach = clamp(rawReach, 1.02, 2.22);
          if (Math.abs(game.ball.shotGoalLineY - gk.y) < reach) {
            if (!game.tuto.active && !game.shootout?.active) {
              game.matchStats.away.saves += 1;
              bumpPlayerStat(gk, 'away', 'saves');
            }
            sfx.save(); sfx.crowdReact('MISS');
            game.ball.x = gk.x - 0.8;
            game.ball.y = gk.y;
            game.ball.z = 0;
            game.ball.mode = 'NONE';
            if (game.shootout?.active) {
              finishShootoutKick(false, '🧤 ARRÊT ADVERSE !');
              return;
            }
            game.setPieceType = 'KICKOFF';
            if (game.tuto.active) {
              hooks.reportTutoAction('SHOT', 'Tir cadré ! En match, vise bien les coins pour tromper le gardien.', 650);
            } else if ((game.wave - game.lastSetPieceWave) >= 2 && Math.random() < 0.28) {
              startCorner(game.ball.shotGoalLineY >= 0 ? 1 : -1);
            } else {
              simDefense('Arrêt du gardien !');
            }
            return;
          }
        }
      }
      if (t >= 1.0) {
        const gy = game.ball.shotGoalLineY;
        const onFrame = !game.ball.shotOverBar && Math.abs(gy) <= GOAL_HALF_W - 0.2;
        const hitPost = !game.ball.shotOverBar && Math.abs(Math.abs(gy) - GOAL_HALF_W) <= 0.45;
        if (onFrame) {
          triggerGoal();
        } else if (game.shootout?.active) {
          game.ball.mode = 'NONE';
          sfx.crowdReact('MISS');
          finishShootoutKick(false, hitPost ? 'POTEAU !' : 'TIR NON CADRÉ !');
        } else if (hitPost) {
          game.setPieceType = 'KICKOFF';
          if (!game.tuto.active) game.matchStats.home.posts += 1;
          sfx.save(); sfx.crowdReact('MISS');
          if (game.tuto.active) hooks.showTutoModal('FAIL', 'Poteau ! Ajuste légèrement ton angle vers l\'intérieur.');
          else simDefense('Poteau !');
        } else {
          game.setPieceType = 'KICKOFF';
          sfx.crowdReact('MISS');
          const missMsg = game.ball.shotOverBar
            ? 'Frappe trop forte · Au-dessus de la barre !'
            : (gy < 0 ? 'Tir non cadré · À gauche du but !' : 'Tir non cadré · À droite du but !');
          if (game.tuto.active) hooks.showTutoModal('FAIL', missMsg);
          else simDefense(missMsg);
        }
        return;
      }
    } else if (t >= 1.0) {
      let bestHome = null, bestHomeD = 3.6;
      for (const m of game.home) {
        if (m.hidden || m.role === 'GK' || (m.id === game.ball.passerId && game.ball.flightTime < 0.35)) continue;
        const d = distPt(m.x, m.y, game.ball.x, game.ball.y);
        if (d < bestHomeD) { bestHomeD = d; bestHome = m; }
      }
      let bestAway = null, bestAwayD = 2.8;
      for (const o of game.away) {
        if (o.hidden || o.fallTimer > 0) continue;
        const maxR = o.role === 'GK' ? 3.0 : 2.6;
        const d = distPt(o.x, o.y, game.ball.x, game.ball.y);
        if (d < maxR && d < bestAwayD) { bestAwayD = d; bestAway = o; }
      }

      if (bestHome && (!bestAway || bestHomeD <= bestAwayD + 0.3)) {
        if (game.ball.pendingOffside && !game.tuto.active) { triggerOffside(); return; }
        finishCatch(bestHome);
      } else if (bestAway) {
        game.ball.isCornerCross = false;
        if (bestAway.role === 'GK') sfx.save(); else { sfx.tackle(); bestAway.tackleTimer = 0.3; }
        if (game.tuto.active) hooks.showTutoModal('FAIL', 'Un défenseur a récupéré le ballon à l\'atterrissage !');
        else simDefense(bestAway.role === 'GK' ? 'Ballon capté par le gardien !' : 'Passe interceptée !');
      } else {
        game.ball.isCornerCross = false;
        game.ball.isSecondBall = false;
        const dx = game.ball.targetX - game.ball.startX, dy = game.ball.targetY - game.ball.startY;
        const d = Math.max(1, Math.hypot(dx, dy));
        const flightSpd = d / Math.max(0.2, game.ball.flightDur);
        const rollFactor = game.ball.mode === 'LOB' ? 0.16 : 0.28;
        const rollSpd = clamp(flightSpd * rollFactor, 2.5, game.ball.mode === 'LOB' ? 7 : 13.5);
        game.ball.vx = (dx / d) * rollSpd;
        game.ball.vy = (dy / d) * rollSpd;
        game.ball.z = 0;
        game.ball.mode = 'LOOSE';
        game.ball.looseTimer = 0;
      }
    }
  }
  if (!game.tuto.active && !game.shootout?.active && game.waveTime >= game.waveMax && game.ball.ownerTeam === 'home') simDefense('Fin de possession');
  if (!game.tuto.active && !game.shootout?.active && (game.state === 'WAVE_ATTACK' || game.state === 'SET_PIECE')) {
    recordReplayFrame(dt);
  }
}
