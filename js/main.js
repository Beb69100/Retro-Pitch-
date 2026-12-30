import {
  saveSettings,
  loadCareerSlot,
  exportCareerJson,
  importCareerJson,
} from './storage.js';
import { initPWA } from './pwa.js';
import { initCareerUI, openCareerScreen, returnToCareerFromMatch } from './career/ui.js';
import { recordCareerMatchResult } from './career/state.js';
import { WEATHER_TYPES, COUNTRIES, COUNTRY_ORDER } from './data/countries.js';
import { sfx } from './match/audio.js';
import {
  HALF_L,
  TUTO_STEPS,
  FORMATIONS,
  STRATEGIES,
  PRESET_TEAMS,
  CLUB_LIST,
  clamp,
  getTeamById,
  getTeamAvgOvr,
  buildSquadFromPreset,
  buildCareerSquad,
  createEmptyMatchStats,
} from './match/data.js';
import {
  settings,
  game,
  getTeamSize,
  applyActiveTeamSize,
  getTeamMeta,
  resolveMatchKits,
  rollPlayedMatchEvents,
  spawnParticles,
  syncHudControls,
  updateCamera,
  toScreen,
  toCanon,
  showBanner,
  showCoachTip,
} from './match/state.js';
import { initRenderer, render } from './match/renderer.js';
import {
  bindGameplayHooks,
  startWave,
  doDirectPass,
  doOneTwoPass,
  doShotFromSwipe,
  doDribble,
  step,
} from './match/gameplay.js';

/* =========================================================================
   PWA & INITIALISATION DU RENDU
   ========================================================================= */
initPWA({
  bannerEl: document.getElementById('installBanner'),
  textEl: document.getElementById('installText'),
  installBtn: document.getElementById('installBtn'),
  closeBtn: document.getElementById('installCloseBtn'),
});

const canvas = document.getElementById('pitch');
const stageWrap = document.getElementById('stageWrap');
initRenderer(canvas, stageWrap);

/* =========================================================================
   SAUVEGARDES (3 SLOTS PRÊTS POUR LE MODE CARRIÈRE)
   ========================================================================= */
let pendingImportSlot = 1;

async function renderSaveSlots() {
  const wrap = document.getElementById('saveSlotsList');
  if (!wrap) return;
  wrap.innerHTML = '';
  for (const slot of [1, 2, 3]) {
    const save = await loadCareerSlot(slot);
    const row = document.createElement('div');
    row.className = 'save-slot-row';
    const meta = document.createElement('div');
    meta.className = 'save-slot-meta';
    if (save) {
      const dateStr = save.savedAt ? new Date(save.savedAt).toLocaleDateString('fr-FR') : '';
      const label = save.data?.clubName || save.data?.clubs?.[save.data?.userClubId]?.name || 'Carrière enregistrée';
      meta.innerHTML = `<strong>Emplacement ${slot} · ${label}</strong><span>Sauvegardé le ${dateStr}</span>`;
    } else {
      meta.innerHTML = `<strong>Emplacement ${slot} · Vide</strong><span>Prêt pour le mode Carrière</span>`;
    }
    const btns = document.createElement('div');
    btns.className = 'save-slot-btns';
    if (save) {
      const expBtn = document.createElement('button');
      expBtn.textContent = 'Exporter';
      expBtn.onclick = async () => {
        const json = await exportCareerJson(slot);
        if (!json) return;
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pitch-wave-carriere-${slot}.json`;
        a.click();
        URL.revokeObjectURL(url);
      };
      btns.appendChild(expBtn);
    }
    const impBtn = document.createElement('button');
    impBtn.textContent = 'Importer';
    impBtn.onclick = () => {
      pendingImportSlot = slot;
      document.getElementById('importFileInput').click();
    };
    btns.appendChild(impBtn);
    row.appendChild(meta);
    row.appendChild(btns);
    wrap.appendChild(row);
  }
}

document.getElementById('importFileInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    await importCareerJson(pendingImportSlot, text);
    await renderSaveSlots();
    showBanner('IMPORTÉ', `Sauvegarde chargée dans l'emplacement ${pendingImportSlot}`, 'setpiece', 1400);
  } catch {
    showBanner('ERREUR', 'Fichier de sauvegarde invalide', 'conceded', 1400);
  }
});

/* =========================================================================
   TUTORIEL (8 ÉTAPES) + MATCH TUTORIEL (SANS FIGURANTS)
   ========================================================================= */
function setupTutoDrill(stepIdx) {
  const st = TUTO_STEPS[stepIdx];
  game.tuto.phase = 0; game.tuto.runnerId = null; game.tuto.dribbledCount = 0;
  game.waveWaiting = false; game.kickOffWaiting = false;
  game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = [];
  game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.looseTimer = 0;
  game.ball.passerId = null; game.ball.targetPlayerId = null; game.ball.isOneTwoPass = false;
  game.pendingStopReport = null; game.slingshot = null; game.shotPreview = null; game.goalPause = 0;
  game.activePointers.clear();
  game.pendingSetPiece = null; game.pendingLoss = null; game.inputLockTimer = 0;
  document.getElementById('goalFlash').classList.remove('show');

  game.home.forEach((p, i) => {
    p.hidden = true;
    p.callRunTimer = 0; p.runOffsetX = 0; p.runOffsetY = 0; p.graceTimer = 5; p.contactTimer = 0; p.boxTimer = 0;
    p.dribbleBoost = 0; p.kickTimer = 0; p.stopped = false; p.sprintHeld = false; p.autoRun = false; p.rushing = false;
    p.fallTimer = 0; p.fallDir = 1; p.oneTwoTarget = false; p.vx = 0; p.vy = 0; p.speed = 0;
    p.x = i === 0 ? -49 : -43; p.y = 0;
  });
  game.away.forEach((p) => {
    p.hidden = true;
    p.tackleTimer = 0; p.fallTimer = 0; p.fallDir = 1; p.diveTimer = 0; p.diveDelay = 0;
    p.rushing = false; p.vx = 0; p.vy = 0; p.speed = 0;
    p.x = HALF_L - 1.6; p.y = 0;
  });

  const owner = game.home[7], mate = game.home[9];
  owner.hidden = false;

  if (st.id === 'PASS') {
    mate.hidden = false;
    owner.x = -6; owner.y = 2; mate.x = 16; mate.y = -10;
  } else if (st.id === 'LOB') {
    mate.hidden = false; game.away[2].hidden = false;
    owner.x = -10; owner.y = 4; mate.x = 22; mate.y = -8;
    game.away[2].x = 6; game.away[2].y = -2;
  } else if (st.id === 'CALL_AND_PASS') {
    mate.hidden = false; game.away[2].hidden = false;
    owner.x = -16; owner.y = 2; mate.x = 2; mate.y = 10;
    game.away[2].x = 14; game.away[2].y = 2;
  } else if (st.id === 'STOP' || st.id === 'SPRINT') {
    owner.x = -24; owner.y = 0; owner.autoRun = true;
  } else if (st.id === 'DRIBBLE') {
    game.away[2].hidden = false; game.away[3].hidden = false;
    owner.x = -28; owner.y = 0; owner.autoRun = true;
    game.away[2].x = -2; game.away[2].y = 0;
    game.away[3].x = 20; game.away[3].y = 1.5;
  } else if (st.id === 'ONE_TWO') {
    mate.hidden = false; game.away[2].hidden = false;
    owner.x = -14; owner.y = -6; mate.x = 4; mate.y = 10;
    game.away[2].x = 0; game.away[2].y = -4;
  } else if (st.id === 'SHOT') {
    game.away[0].hidden = false;
    owner.x = 25; owner.y = 0;
    game.away[0].x = HALF_L - 1.6; game.away[0].y = 0;
  }

  game.ball.x = owner.x + 1.4; game.ball.y = owner.y; game.ball.ownerId = owner.id; game.ball.ownerTeam = 'home';
  updateCamera(0, true);
  document.getElementById('tutoHudTitle').textContent = `Étape ${stepIdx + 1}/${TUTO_STEPS.length} · ${st.title}`;
  document.getElementById('tutoHudGoal').textContent = st.hud;
  document.getElementById('tutoStepHud').classList.add('show');
}

function launchTutoStep(stepIdx) {
  game.tuto.stepIdx = stepIdx;
  document.getElementById('tutoModal').classList.remove('open');
  setupTutoDrill(stepIdx);
  game.tuto.awaitingAction = true;
}

function showTutoModal(mode, reason = '') {
  const st = TUTO_STEPS[game.tuto.stepIdx];
  const box = document.getElementById('tutoBox');
  const retryBtn = document.getElementById('tutoModalRetryBtn');
  const reminder = document.getElementById('tutoReminder');
  game.tuto.awaitingAction = false;
  game.slingshot = null; game.shotPreview = null; game.activePointers.clear();
  document.getElementById('tutoStepHud').classList.remove('show');
  box.classList.remove('fail');
  retryBtn.style.display = 'none';
  reminder.classList.remove('show');

  if (mode === 'INTRO') {
    document.getElementById('tutoModalBadge').textContent = `ÉTAPE ${game.tuto.stepIdx + 1} / ${TUTO_STEPS.length}`;
    document.getElementById('tutoModalTitle').textContent = st.title;
    document.getElementById('tutoModalDesc').textContent = st.desc;
    document.getElementById('tutoModalBtn').textContent = 'Essayer';
    document.getElementById('tutoModalBtn').onclick = () => launchTutoStep(game.tuto.stepIdx);
  } else if (mode === 'FAIL') {
    box.classList.add('fail');
    document.getElementById('tutoModalBadge').textContent = `ÉTAPE ${game.tuto.stepIdx + 1} · À REFAIRE`;
    document.getElementById('tutoModalTitle').textContent = 'Raté !';
    document.getElementById('tutoModalDesc').textContent = reason || 'Ce n\'était pas le bon geste.';
    reminder.innerHTML = `<strong>Rappel de la consigne :</strong><br/>${st.desc}`;
    reminder.classList.add('show');
    document.getElementById('tutoModalBtn').textContent = 'Réessayer';
    document.getElementById('tutoModalBtn').onclick = () => launchTutoStep(game.tuto.stepIdx);
  } else if (mode === 'PASS') {
    const isLast = game.tuto.stepIdx >= TUTO_STEPS.length - 1;
    document.getElementById('tutoModalBadge').textContent = isLast ? 'TUTORIEL TERMINÉ' : `ÉTAPE ${game.tuto.stepIdx + 1} RÉUSSIE`;
    document.getElementById('tutoModalTitle').textContent = isLast ? 'Prêt pour le terrain !' : 'Bien joué !';
    document.getElementById('tutoModalDesc').textContent = isLast
      ? 'Tu connais tous les gestes ! Maintenant, place à un match d\'entraînement : tu contrôles uniquement les attaques de ton équipe, et les défenses adverses se jouent automatiquement.'
      : (reason || 'Passe à l\'étape suivante ou recommence celle-ci.');
    document.getElementById('tutoModalBtn').textContent = isLast ? 'Lancer le match tuto' : 'Étape suivante';
    document.getElementById('tutoModalBtn').onclick = () => {
      if (isLast) { endTutorial(); startTutoMatch(); }
      else { game.tuto.stepIdx += 1; showTutoModal('INTRO'); }
    };
    retryBtn.style.display = 'block';
    retryBtn.onclick = () => launchTutoStep(game.tuto.stepIdx);
  }
  document.getElementById('tutoModal').classList.add('open');
}

function reportTutoAction(actionId, customPassText = '', delayMs = 520) {
  if (!game.tuto.active || !game.tuto.awaitingAction) return;
  const st = TUTO_STEPS[game.tuto.stepIdx];
  game.tuto.awaitingAction = false;
  if (st.id === actionId) {
    if (actionId !== 'SHOT') sfx.whistle(false);
    setTimeout(() => { if (game.tuto.active) showTutoModal('PASS', customPassText); }, delayMs);
  } else {
    sfx.tackle();
    const labels = {
      PASS: 'une passe au sol', LOB: 'une passe lobée', CALL_AND_PASS: 'un appel',
      STOP: 'un arrêt', SPRINT: 'un sprint', DRIBBLE: 'un crochet',
      ONE_TWO: 'un une-deux', SHOT: 'un tir',
    };
    setTimeout(() => { if (game.tuto.active) showTutoModal('FAIL', `Tu as fait ${labels[actionId] || actionId} au lieu de l'action demandée.`); }, 360);
  }
}

function startTutorial() {
  document.getElementById('homeScreen').classList.remove('open');
  game.tutoMatch = { active: false, seenDefenseTip: false, seenBackTip: false };
  game.tuto = { active: true, stepIdx: 0, awaitingAction: false, phase: 0, runnerId: null, dribbledCount: 0 };
  game.state = 'TUTORIAL';
  game.careerFixture = null; game.careerMeta = null; game.weather = 'CLEAR'; game.matchScorers = [];
  game.homeTeamId = 'FRA'; game.awayTeamId = 'ITA';
  game.homeSquad = buildSquadFromPreset('FRA', 'home');
  game.awaySquad = buildSquadFromPreset('ITA', 'away');
  syncHudControls();
  showTutoModal('INTRO');
}

function startTutoMatch() {
  game.tutoMatch = { active: true, seenDefenseTip: false, seenBackTip: false };
  game.careerFixture = null; game.careerMeta = null; game.weather = 'CLEAR'; game.matchScorers = [];
  game.homeTeamId = 'FRA'; game.awayTeamId = 'ITA';
  game.homeFormation = '442'; game.awayFormation = '532';
  game.homeStratIdx = 1; game.awayStratIdx = 0;
  game.score = { home: 0, away: 0 }; game.wave = 0; game.lastSetPieceWave = -3;
  game.homeSquad = buildSquadFromPreset('FRA', 'home');
  game.awaySquad = buildSquadFromPreset('ITA', 'away');
  startHalf(1);
  showCoachTip('Match tuto · Attaque', 'Tu as la main sur toutes tes attaques ! Remonte et marque.');
}

function endTutorial() {
  game.tuto.active = false; game.tuto.awaitingAction = false;
  document.getElementById('tutoModal').classList.remove('open');
  document.getElementById('tutoStepHud').classList.remove('show');
  document.getElementById('goalFlash').classList.remove('show');
}

function showHomeScreen() {
  endTutorial(); closePauseMenu(); closeSettingsModal(); closeFullTimeModal();
  game.tutoMatch.active = false;
  game.careerFixture = null;
  game.careerMeta = null;
  game.weather = 'CLEAR';
  game.matchScorers = [];
  game.waveWaiting = false;
  game.pendingSetPiece = null; game.pendingLoss = null; game.inputLockTimer = 0;
  document.getElementById('tacticsDrawer').classList.remove('open');
  document.getElementById('overlay').classList.remove('open');
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('homeScreen').classList.add('open');
  game.state = 'HOME';
  syncHudControls();
}

function openTeamSelect() {
  game.tutoMatch.active = false;
  game.careerFixture = null;
  game.careerMeta = null;
  game.weather = 'CLEAR';
  game.matchScorers = [];
  document.getElementById('homeScreen').classList.remove('open');
  game.state = 'PRE_MATCH';
  syncHudControls();
  openOverlay('PRE_MATCH');
}

/* =========================================================================
   FIN DE MATCH, OVERLAYS & PAUSE / TACTIQUE / PARAMÈTRES
   ========================================================================= */
function closeFullTimeModal() {
  clearTimeout(game.fullTimeTimer);
  game.fullTimeTimer = null;
  game.pendingFullTime = null;
  document.getElementById('fullTimeModal')?.classList.remove('open');
}

function computeMotm(ft) {
  const winH = ft.score.home > ft.score.away;
  const winA = ft.score.away > ft.score.home;
  let best = null;
  let bestScore = -1;
  for (const ps of Object.values(ft.stats.players)) {
    const winBonus = (ps.team === 'home' && winH) || (ps.team === 'away' && winA) ? 0.6 : 0;
    const csBonus = ps.role === 'GK' && ((ps.team === 'home' && ft.score.away === 0) || (ps.team === 'away' && ft.score.home === 0)) ? 0.8 : 0;
    const raw = 6.0 + ps.goals * 1.45 + ps.assists * 0.85 + ps.saves * 0.65 + ps.dribbles * 0.35 + ps.onTarget * 0.25 + ps.tackles * 0.4 + ps.passesOk * 0.08 + winBonus + csBonus;
    if (raw > bestScore) {
      bestScore = raw;
      best = { ...ps, rating: clamp(raw, 6.0, 9.9) };
    }
  }
  if (!best) {
    const gk = ft.score.away <= ft.score.home ? game.home[0] : game.away[0];
    return {
      name: gk?.name || 'Gardien', num: gk?.num || 1,
      team: ft.score.away <= ft.score.home ? 'home' : 'away',
      rating: 6.8, detail: 'Match fermé · Solide dans les buts',
    };
  }
  const bits = [];
  if (best.goals) bits.push(`${best.goals} but${best.goals > 1 ? 's' : ''}`);
  if (best.assists) bits.push(`${best.assists} passe${best.assists > 1 ? 's' : ''} déc.`);
  if (best.saves) bits.push(`${best.saves} arrêt${best.saves > 1 ? 's' : ''}`);
  if (best.dribbles) bits.push(`${best.dribbles} dribble${best.dribbles > 1 ? 's' : ''}`);
  if (best.tackles) bits.push(`${best.tackles} récup.`);
  if (!bits.length && best.onTarget) bits.push(`${best.onTarget} tir${best.onTarget > 1 ? 's' : ''} cadré${best.onTarget > 1 ? 's' : ''}`);
  if (!bits.length && best.passesOk) bits.push(`${best.passesOk} passes réussies`);
  return {
    ...best,
    detail: bits.slice(0, 3).join(' · ') || 'Influence décisive',
  };
}

function buildCrowdReaction(ft) {
  const h = ft.score.home, a = ft.score.away;
  const diff = h - a, total = h + a;
  const hs = ft.stats.home, as = ft.stats.away;
  if (diff >= 3) return { mood: '5/5 ★', title: 'Le stade est en fusion', text: `Ovation debout au coup de sifflet final ! ${ft.homeMeta.name} a surclassé ${ft.awayMeta.name}.` };
  if (diff > 0 && hs.shots < as.shots) return { mood: '4/5 ★', title: 'Un hold-up chirurgical', text: `Réalisme implacable devant le but : les supporters exultent malgré la pression adverse.` };
  if (diff > 0 && a === 0) return { mood: '4.5/5 ★', title: 'Solide des deux côtés', text: `Clean sheet et victoire méritée : les chants résonnent encore dans les tribunes.` };
  if (diff > 0) return { mood: '4/5 ★', title: 'Soirée réussie', text: `Applaudissements nourris : le public salue l'intensité et la victoire.` };
  if (diff === 0 && total >= 4) return { mood: '4.5/5 ★', title: 'Un spectacle de folie', text: `Personne ne veut quitter le stade après ce match nul totalement débridé (${h}-${a}).` };
  if (diff === 0 && total === 0) return { mood: '2.5/5 ★', title: 'Bataille tactique fermée', text: `Quelques bâillements en tribune, mais les défenses n'ont rien laissé passer.` };
  if (diff === 0) return { mood: '3/5 ★', title: 'Partage des points', text: `Applaudissements mesurés : chaque équipe a eu ses temps forts.` };
  if (diff <= -3) return { mood: '1/5 ★', title: 'Soirée à oublier', text: `Grosse déception dans le stade : le public quitte déjà les gradins en silence.` };
  if (hs.shots > as.shots + 2) return { mood: '2.5/5 ★', title: 'Cruel au vu des occasions', text: `Murmures de frustration : ${ft.homeMeta.name} a poussé jusqu'au bout sans concrétiser.` };
  return { mood: '2/5 ★', title: 'Revers amer', text: `Quelques sifflets timides à la sortie, le groupe va devoir réagir au prochain match.` };
}

function statBarHtml(label, hDisp, aDisp, hVal, aVal) {
  const sum = Math.max(0.01, hVal + aVal);
  const hp = (hVal === 0 && aVal === 0) ? 50 : Math.round((hVal / sum) * 100);
  const ap = 100 - hp;
  return `
    <div>
      <div class="ft-stat-top"><span>${hDisp}</span><span>${label}</span><span>${aDisp}</span></div>
      <div class="ft-bar"><i class="h" style="width:${hp}%"></i><i class="a" style="width:${ap}%"></i></div>
    </div>`;
}

function renderFullTimeModal(ft) {
  const h = ft.score.home, a = ft.score.away;
  const badge = document.getElementById('ftBadge');
  badge.className = `ft-res ${h > a ? 'win' : (h < a ? 'loss' : 'draw')}`;
  badge.textContent = h > a ? 'FIN · VICTOIRE' : (h < a ? 'FIN · DÉFAITE' : 'FIN · MATCH NUL');
  const wInfo = WEATHER_TYPES[ft.weather || 'CLEAR'];
  document.getElementById('ftMeta').textContent = ft.isCareer
    ? `${ft.fix.comp || 'Carrière'} · ${wInfo?.icon || ''} ${wInfo?.label || ''}`
    : `${wInfo?.icon || '☀️'} Match rapide`;

  document.getElementById('ftScoreboard').innerHTML = `
    <div class="ft-team">
      <div class="ft-shirt" style="background:${ft.kits.homeKit.shirt};color:${ft.kits.homeKit.num};">${ft.homeMeta.short}</div>
      <div class="ft-tname">${ft.homeMeta.name}</div>
    </div>
    <div class="ft-score">${h} - ${a}</div>
    <div class="ft-team">
      <div class="ft-shirt" style="background:${ft.kits.awayKit.shirt};color:${ft.kits.awayKit.num};">${ft.awayMeta.short}</div>
      <div class="ft-tname">${ft.awayMeta.name}</div>
    </div>`;

  const hGoals = ft.scorers.filter((s) => s.team === 'home').sort((x, y) => x.min - y.min).map((s) => `⚽ ${s.name} ${s.min}'`).join('<br/>');
  const aGoals = ft.scorers.filter((s) => s.team === 'away').sort((x, y) => x.min - y.min).map((s) => `${s.min}' ${s.name} ⚽`).join('<br/>');
  document.getElementById('ftScorers').innerHTML = `<div>${hGoals || '<span style="opacity:.45;">—</span>'}</div><div>${aGoals || '<span style="opacity:.45;">—</span>'}</div>`;

  const motm = computeMotm(ft);
  const motmClub = motm.team === 'home' ? ft.homeMeta.name : ft.awayMeta.name;
  document.getElementById('ftMotm').innerHTML = `
    <div>
      <div class="ft-motm-tag">★ Homme du match</div>
      <div class="ft-motm-name">#${motm.num} ${motm.name} <span style="font-size:10px;opacity:.7;">(${motmClub})</span></div>
      <div class="ft-motm-sub">${motm.detail}</div>
    </div>
    <div class="ft-motm-rating">${motm.rating.toFixed(1)}</div>`;

  const hs = ft.stats.home, as = ft.stats.away;
  const totalPoss = Math.max(0.01, hs.possTime + as.possTime);
  const hPoss = Math.round((hs.possTime / totalPoss) * 100);
  const aPoss = 100 - hPoss;
  const hPassTot = Math.max(hs.passes, hs.passesOk);
  const aPassTot = Math.max(as.passes, as.passesOk);
  const pills = [];
  if (hs.dribbles) pills.push(`${hs.dribbles} dribble${hs.dribbles > 1 ? 's' : ''} réussi${hs.dribbles > 1 ? 's' : ''}`);
  if (hs.offsides) pills.push(`${hs.offsides} hors-jeu`);
  if (hs.posts) pills.push(`${hs.posts} poteau${hs.posts > 1 ? 'x' : ''}`);
  if (hs.setPieces) pills.push(`${hs.setPieces} coup${hs.setPieces > 1 ? 's' : ''} arrêté${hs.setPieces > 1 ? 's' : ''}`);

  document.getElementById('ftStats').innerHTML = [
    statBarHtml('Possession', `${hPoss}%`, `${aPoss}%`, hPoss, aPoss),
    statBarHtml('Tirs (cadrés)', `${hs.shots} (${hs.onTarget})`, `${as.shots} (${as.onTarget})`, hs.shots, as.shots),
    statBarHtml('Passes réussies', `${hs.passesOk}/${hPassTot}`, `${as.passesOk}/${aPassTot}`, hs.passesOk, as.passesOk),
    statBarHtml('Récupérations', hs.tackles, as.tackles, hs.tackles, as.tackles),
    statBarHtml('Arrêts gardien', hs.saves, as.saves, hs.saves, as.saves),
    pills.length ? `<div class="ft-pills">${pills.map((x) => `<span class="ft-pill">${x}</span>`).join('')}</div>` : '',
  ].join('');

  const crowd = buildCrowdReaction(ft);
  document.getElementById('ftCrowd').innerHTML = `
    <div class="ft-crowd-head"><span>Réaction du public</span><span>${crowd.mood}</span></div>
    <div class="ft-crowd-title">${crowd.title}</div>
    <div class="ft-crowd-text">${crowd.text}</div>`;

  const evEl = document.getElementById('ftEvents');
  const lines = [];
  ft.events.injuries.forEach((inj) => lines.push(`🏥 Blessure : ${inj.name} (${inj.weeks} sem.)`));
  ft.events.cards.forEach((c) => lines.push(`${c.type === 'R' ? '🟥 Carton rouge' : '🟨 Carton jaune'} : ${c.name}`));
  if (lines.length) { evEl.style.display = 'block'; evEl.innerHTML = lines.join('<br/>'); }
  else evEl.style.display = 'none';

  const pBtn = document.getElementById('ftPrimaryBtn');
  const sBtn = document.getElementById('ftSecondaryBtn');
  const hBtn = document.getElementById('ftHomeBtn');

  if (ft.isCareer) {
    pBtn.textContent = 'Retour à la carrière';
    sBtn.style.display = 'none';
    hBtn.style.display = 'none';
    pBtn.onclick = () => {
      if (ft.committed) return;
      ft.committed = true;
      const { fix, hg, ag, scorers, events } = ft;
      game.careerFixture = null;
      game.careerMeta = null;
      game.weather = 'CLEAR';
      game.matchScorers = [];
      closeFullTimeModal();
      recordCareerMatchResult({
        homeId: fix.homeId, awayId: fix.awayId, hg, ag, scorers,
        playerStats: ft.stats.players,
        injuries: events.injuries, cards: events.cards,
        weather: fix.weather, comp: fix.comp, simulated: false,
      }).then((report) => returnToCareerFromMatch(report));
    };
  } else {
    pBtn.textContent = 'Rejouer';
    sBtn.style.display = '';
    hBtn.style.display = '';
    pBtn.onclick = () => {
      closeFullTimeModal();
      game.score = { home: 0, away: 0 }; game.wave = 0; game.lastSetPieceWave = -3;
      game.homeSquad = buildSquadFromPreset(game.homeTeamId, 'home');
      game.awaySquad = buildSquadFromPreset(game.awayTeamId, 'away');
      startHalf(1);
    };
    sBtn.onclick = () => {
      closeFullTimeModal();
      game.state = 'PRE_MATCH';
      openOverlay('PRE_MATCH');
    };
    hBtn.onclick = () => showHomeScreen();
  }
}

function queueFullTimeScreen() {
  sfx.whistle(true);
  if (game.score.home > game.score.away) sfx.crowdReact('GOAL');
  else if (game.score.home < game.score.away) sfx.crowdReact('CONCEDE');
  else sfx.crowdReact('DRIBBLE');

  document.getElementById('overlay').classList.remove('open');
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');

  const isCareer = Boolean(game.careerFixture);
  const fix = game.careerFixture;
  const ft = {
    isCareer,
    fix,
    hg: isCareer ? (fix.isHome ? game.score.home : game.score.away) : game.score.home,
    ag: isCareer ? (fix.isHome ? game.score.away : game.score.home) : game.score.away,
    score: { ...game.score },
    scorers: [...game.matchScorers],
    stats: {
      home: { ...game.matchStats.home },
      away: { ...game.matchStats.away },
      players: { ...game.matchStats.players },
    },
    events: isCareer ? rollPlayedMatchEvents() : { injuries: [], cards: [] },
    homeMeta: getTeamMeta('home'),
    awayMeta: getTeamMeta('away'),
    kits: resolveMatchKits(game.homeTeamId, game.awayTeamId),
    weather: game.weather,
    committed: false,
  };
  game.pendingFullTime = ft;
  syncHudControls();

  const flashKind = ft.score.home > ft.score.away ? 'goal' : (ft.score.home < ft.score.away ? 'conceded' : 'setpiece');
  showBanner('FIN DU MATCH', `${ft.homeMeta.short} ${ft.score.home} - ${ft.score.away} ${ft.awayMeta.short}`, flashKind, 1050);

  clearTimeout(game.fullTimeTimer);
  game.fullTimeTimer = setTimeout(() => {
    if (game.state !== 'FULL_TIME' || !game.pendingFullTime) return;
    renderFullTimeModal(game.pendingFullTime);
    document.getElementById('fullTimeModal').classList.add('open');
  }, 1100);
}

function openOverlay(mode) {
  if (mode === 'FULL_TIME') {
    queueFullTimeScreen();
    return;
  }
  if (mode !== 'PRE_MATCH') sfx.whistle(true);
  const ov = document.getElementById('overlay'), title = document.getElementById('ovTitle'), btn = document.getElementById('ovBtn');
  const grid = document.getElementById('selectGrid'), dual = document.getElementById('squadsDetails'), hero = document.getElementById('matchupHero');
  if (mode === 'PRE_MATCH') {
    title.textContent = 'Match rapide';
    grid.style.display = 'flex'; if (dual) { dual.style.display = 'block'; dual.open = false; } hero.style.display = 'grid';
    btn.textContent = 'Coup d\'envoi'; renderTeamPicker();
  } else if (mode === 'HALF_TIME') {
    title.textContent = `Mi-temps (${game.score.home} - ${game.score.away})`;
    grid.style.display = 'none'; if (dual) dual.style.display = 'none'; hero.style.display = 'grid';
    btn.textContent = '2e Mi-temps'; renderTeamPicker();
  } else {
    title.textContent = `Fin du match (${game.score.home} - ${game.score.away})`;
    grid.style.display = 'flex'; if (dual) dual.style.display = 'none'; hero.style.display = 'grid';
    btn.textContent = 'Rejouer'; renderTeamPicker();
  }
  ov.classList.add('open');
  syncHudControls();
}

function startHalf(n) {
  sfx.whistle(false);
  game.half = n;
  game.elapsed = 0;
  if (n === 1) {
    game.matchScorers = [];
    game.matchStats = createEmptyMatchStats();
  } else if (n === 2) {
    game.home.forEach((p) => { p.stamina = clamp(p.stamina + 20, 0, 100); });
  }
  document.getElementById('overlay').classList.remove('open');
  startWave(true);
}

function restartFullMatch() {
  closePauseMenu();
  game.score = { home: 0, away: 0 };
  game.matchScorers = [];
  game.wave = 0;
  game.lastSetPieceWave = -3;
  if (game.careerFixture && game.careerMeta) {
    game.homeSquad = buildCareerSquad(game.careerMeta.home, 'home');
    game.awaySquad = buildCareerSquad(game.careerMeta.away, 'away');
  } else {
    game.homeSquad = buildSquadFromPreset(game.homeTeamId, 'home');
    game.awaySquad = buildSquadFromPreset(game.awayTeamId, 'away');
  }
  startHalf(1);
}

function openPauseMenu() { if (['HOME', 'PRE_MATCH', 'HALF_TIME', 'FULL_TIME', 'TUTORIAL'].includes(game.state)) return; game.paused = true; document.getElementById('pauseMenu').classList.add('open'); }
function closePauseMenu() { game.paused = false; document.getElementById('pauseMenu').classList.remove('open'); }
function openTacticsDrawer() { document.getElementById('pauseMenu').classList.remove('open'); game.subPick = { pitchIdx: null, benchIdx: null }; renderTacticsDrawer(); document.getElementById('tacticsDrawer').classList.add('open'); }

function openSettingsModal() {
  syncSettingsUi();
  renderSaveSlots();
  document.getElementById('settingsModal').classList.add('open');
}
function closeSettingsModal() {
  document.getElementById('settingsModal').classList.remove('open');
}

function ensureTeamSizeSettingUI() {
  if (document.getElementById('teamSizeSettingWrap')) return;
  const refBtn = document.getElementById('defModePitchBtn');
  const refRow = refBtn?.parentElement;
  const refHint = document.getElementById('defModeHint');
  if (!refBtn || !refRow || !refHint || !refHint.parentElement) return;

  const baseCls = refBtn.className.replace(/\bactive\b/g, '').trim();
  const wrap = document.createElement('div');
  wrap.id = 'teamSizeSettingWrap';
  wrap.style.marginTop = '12px';

  const lbl = document.createElement('div');
  lbl.textContent = 'Format sur le terrain';
  lbl.style.cssText = 'font-size:12px;font-weight:800;margin-bottom:6px;opacity:0.9;';

  const row = document.createElement('div');
  row.className = refRow.className;

  [8, 9, 11].forEach((sz) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = `teamSize${sz}Btn`;
    if (baseCls) b.className = baseCls;
    b.textContent = `${sz}v${sz}`;
    b.onclick = () => {
      settings.teamSize = sz;
      saveSettings(settings);
      applyActiveTeamSize();
      syncSettingsUi();
    };
    row.appendChild(b);
  });

  const hint = document.createElement('div');
  hint.id = 'teamSizeHint';
  hint.className = refHint.className;

  wrap.appendChild(lbl);
  wrap.appendChild(row);
  wrap.appendChild(hint);
  refHint.insertAdjacentElement('afterend', wrap);
}

function syncSettingsUi() {
  document.getElementById('defModePitchBtn').classList.toggle('active', settings.defMode === 'PITCH');
  document.getElementById('defModeTickerBtn').classList.toggle('active', settings.defMode === 'TICKER');
  document.getElementById('defModeHint').textContent = settings.defMode === 'PITCH'
    ? 'Tu regardes les contre-attaques adverses se dérouler sur le terrain (contrôles verrouillés).'
    : 'Un bandeau commenté défile en direct pendant l\'attaque adverse : impossible de confondre avec tes phases de jeu.';
  document.getElementById('setSoundOnBtn').classList.toggle('active', settings.sound);
  document.getElementById('setSoundOffBtn').classList.toggle('active', !settings.sound);
  ensureTeamSizeSettingUI();
  const sz = getTeamSize();
  [8, 9, 11].forEach((n) => {
    document.getElementById(`teamSize${n}Btn`)?.classList.toggle('active', sz === n);
  });
  const szHint = document.getElementById('teamSizeHint');
  if (szHint) {
    szHint.textContent = sz === 8
      ? 'Terrain très aéré (7 de champ + gardien) : idéal pour combiner.'
      : sz === 9
        ? 'Bon compromis entre espaces libres et densité.'
        : 'Format complet 11v11 (tous les titulaires visibles).';
  }
  syncHudControls();
}

function renderTacticsDrawer() {
  document.getElementById('subsLeftBadge').textContent = `${game.homeSquad.bench.length} banc`;
  const fRow = document.getElementById('drawerFormRow');
  fRow.innerHTML = '';
  FORMATIONS.forEach((f) => {
    const b = document.createElement('button');
    b.textContent = f.label;
    if (f.id === game.homeFormation) b.classList.add('active');
    b.onclick = () => {
      game.homeFormation = f.id;
      applyActiveTeamSize();
      renderTacticsDrawer();
    };
    fRow.appendChild(b);
  });
  const sRow = document.getElementById('drawerStratRow');
  sRow.innerHTML = '';
  STRATEGIES.forEach((s, idx) => {
    const b = document.createElement('button');
    b.textContent = s.label;
    if (idx === game.homeStratIdx) b.classList.add('active');
    b.onclick = () => {
      game.homeStratIdx = idx;
      renderTacticsDrawer();
    };
    sRow.appendChild(b);
  });

  const pList = document.getElementById('pitchSquadList');
  const bList = document.getElementById('benchSquadList');
  pList.innerHTML = '';
  bList.innerHTML = '';
  game.homeSquad.pitch.forEach((p, idx) => {
    const pos = p.naturalRole && p.naturalRole !== 'SUB' ? p.naturalRole : p.role;
    const d = document.createElement('div');
    d.className = `sub-item ${game.subPick.pitchIdx === idx ? 'picked' : ''}`;
    d.innerHTML = `<span><b>${pos}</b> #${p.num} ${p.name}</span><span>${p.ovr} · ${Math.round(p.stamina)}%</span>`;
    d.onclick = () => {
      game.subPick.pitchIdx = idx;
      renderTacticsDrawer();
    };
    pList.appendChild(d);
  });
  game.homeSquad.bench.forEach((p, idx) => {
    const pos = p.naturalRole && p.naturalRole !== 'SUB' ? p.naturalRole : (p.stats?.gk >= 50 ? 'GK' : '—');
    const d = document.createElement('div');
    d.className = `sub-item ${game.subPick.benchIdx === idx ? 'picked' : ''}`;
    d.innerHTML = `<span><b>${pos}</b> #${p.num} ${p.name}</span><span>${p.ovr} · ${Math.round(p.stamina)}%</span>`;
    d.onclick = () => {
      game.subPick.benchIdx = idx;
      renderTacticsDrawer();
    };
    bList.appendChild(d);
  });
}

/* =========================================================================
   GESTION DES CONTRÔLES DIRECTS (Tap = passe, Double tap = lob)
   ========================================================================= */
function findTappedMateScreen(sx, sy, ownerId, maxPx = 44) {
  let best = null, bestD = maxPx;
  for (const m of game.home) {
    if (m.hidden || m.id === ownerId || m.role === 'GK') continue;
    const sp = toScreen(m.x, m.y);
    const d = Math.hypot(sx - sp.sx, sy - sp.sy);
    if (d < bestD) { bestD = d; best = m; }
  }
  return best;
}

function isSwipeAimedAtGoal(owner, dx, dy, isPenalty) {
  if (!owner || dy >= -18) return false;
  if (isPenalty) return true;
  if (Math.abs(dx) > Math.abs(dy) * 1.25) return false;
  const p0 = toScreen(owner.x, owner.y);
  const goalSy = toScreen(HALF_L, 0).sy;
  const deltaSy = Math.max(10, p0.sy - goalSy);
  const tRay = deltaSy / Math.max(1, -dy);
  const aimY = toCanon(p0.sx + dx * tRay, goalSy).y;
  return Math.abs(aimY) <= 14.5;
}

canvas.addEventListener('pointerdown', (e) => {
  if (game.state === 'SIM_DEFENSE' || game.paused || game.inputLockTimer > 0 || game.pendingSetPiece || game.pendingLoss) return;
  const r = canvas.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, now = performance.now();
  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);
  const isPenalty = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';

  if (game.waveWaiting && game.state === 'WAVE_ATTACK') {
    game.waveWaiting = false;
    if (owner) owner.graceTimer = Math.max(owner.graceTimer, 1.05);
  }

  if (!isPenalty && game.activePointers.size > 0 && owner && game.ball.ownerTeam === 'home') {
    const mate = findTappedMateScreen(sx, sy, owner.id, 52);
    const hasOtherHeld = [...game.activePointers.values()].some((p) => p.mateId !== mate?.id && Math.hypot(p.sx - p.startX, p.sy - p.startY) < 26);
    if (mate && hasOtherHeld) {
      for (const held of game.activePointers.values()) held.usedForOneTwo = true;
      game.pendingStopReport = null;
      game.pendingPass = null;
      doOneTwoPass(mate);
      return;
    }
  }

  const directMate = (!isPenalty && game.ball.ownerTeam === 'home' && owner)
    ? findTappedMateScreen(sx, sy, owner.id, 44)
    : null;

  game.activePointers.set(e.pointerId, {
    sx, sy, startX: sx, startY: sy,
    mateId: directMate ? directMate.id : null,
    isDoubleTapSprint: false, usedForOneTwo: false,
  });

  if (!isPenalty && game.ball.ownerTeam === 'home' && owner) {
    game.selectedMateId = directMate ? directMate.id : null;
    if (!directMate) {
      if (now - game.lastEmptyTapTime < 340) {
        game.pendingStopReport = null;
        owner.sprintHeld = true;
        owner.stopped = false;
        const pt = game.activePointers.get(e.pointerId);
        if (pt) pt.isDoubleTapSprint = true;
        reportTutoAction('SPRINT', 'Parfait ! Ton joueur accélère nettement.', 620);
      }
      game.lastEmptyTapTime = now;
    }
  }
});

canvas.addEventListener('pointermove', (e) => {
  const pt = game.activePointers.get(e.pointerId); if (!pt) return;
  if (game.inputLockTimer > 0 || game.pendingSetPiece || game.pendingLoss) { game.shotPreview = null; return; }
  const r = canvas.getBoundingClientRect(); pt.sx = e.clientX - r.left; pt.sy = e.clientY - r.top;
  const dx = pt.sx - pt.startX, dy = pt.sy - pt.startY;
  const len = Math.hypot(dx, dy);
  if (len > 16) game.pendingStopReport = null;

  const isPenalty = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';
  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);
  const isHorizontalDribble = !isPenalty && Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy) * 1.15;
  const isDirectCallRun = !isPenalty && pt.mateId && dy < -20 && Math.abs(dx) < 38 && len < 130;

  if (!pt.usedForOneTwo && !pt.isDoubleTapSprint && !isHorizontalDribble && !isDirectCallRun && owner && game.ball.ownerTeam === 'home' && isSwipeAimedAtGoal(owner, dx, dy, isPenalty)) {
    game.shotPreview = { pointerId: e.pointerId, dx, dy, power: clamp((len - 18) / 145, 0.2, 1.0) };
  } else if (game.shotPreview && game.shotPreview.pointerId === e.pointerId) {
    game.shotPreview = null;
  }
});

function clearPointer(pointerId) {
  game.activePointers.delete(pointerId);
  if (game.shotPreview && game.shotPreview.pointerId === pointerId) game.shotPreview = null;
}

canvas.addEventListener('pointercancel', (e) => clearPointer(e.pointerId));

canvas.addEventListener('pointerup', (e) => {
  const pt = game.activePointers.get(e.pointerId); game.activePointers.delete(e.pointerId);
  if (game.shotPreview && game.shotPreview.pointerId === e.pointerId) game.shotPreview = null;
  if (!pt) return;
  if (game.inputLockTimer > 0 || game.pendingSetPiece || game.pendingLoss) { game.activePointers.clear(); game.shotPreview = null; return; }
  const dx = pt.sx - pt.startX, dy = pt.sy - pt.startY, len = Math.hypot(dx, dy);
  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);

  if (pt.usedForOneTwo) { game.selectedMateId = null; return; }

  if (owner) {
    owner.sprintHeld = false;
    if (pt.isDoubleTapSprint) { game.selectedMateId = null; return; }
    const isPenalty = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';

    if (!isPenalty && Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      doDribble(dx > 0 ? 1 : -1);
      game.selectedMateId = null; return;
    }
    if (!isPenalty && pt.mateId && dy < -20 && Math.abs(dx) < 38 && len < 130) {
      const mate = game.home.find((m) => !m.hidden && m.id === pt.mateId);
      if (mate) {
        mate.callRunTimer = 3.4; mate.runOffsetX = 22;
        if (game.tuto.active && game.tuto.awaitingAction && TUTO_STEPS[game.tuto.stepIdx]?.id === 'CALL_AND_PASS') {
          game.tuto.phase = 1;
          game.tuto.runnerId = mate.id;
          document.getElementById('tutoHudGoal').textContent = '2. Super ! Touche-le pour envoyer la passe devant sa course !';
        } else {
          reportTutoAction('CALL_AND_PASS');
        }
      }
      game.selectedMateId = null; return;
    }
    if (!isPenalty && len < 18) {
      if (pt.mateId) {
        const mate = game.home.find((m) => !m.hidden && m.id === pt.mateId);
        if (mate) {
          if (game.pendingPass && game.pendingPass.mateId === mate.id) {
            game.pendingPass = null;
            doDirectPass(mate, true);
          } else {
            if (game.pendingPass) {
              const prevMate = game.home.find((m) => !m.hidden && m.id === game.pendingPass.mateId);
              game.pendingPass = null;
              if (prevMate) doDirectPass(prevMate, false);
            }
            game.pendingPass = { mateId: mate.id, timer: 0.24 };
          }
        }
        game.selectedMateId = null; return;
      }
      const curTutoId = game.tuto.active ? TUTO_STEPS[game.tuto.stepIdx]?.id : null;
      if (curTutoId === 'SPRINT') {
        game.pendingStopReport = { timer: 0.34 };
      } else {
        owner.stopped = !owner.stopped;
        owner.autoRun = false;
        if (owner.stopped) {
          sfx.control();
          spawnParticles(owner.x, owner.y, 5, 'rgba(220,235,205,0.7)');
          if (game.tuto.active) game.pendingStopReport = { timer: 0.16 };
        }
      }
      game.selectedMateId = null; return;
    }
    if (isSwipeAimedAtGoal(owner, dx, dy, isPenalty)) {
      doShotFromSwipe(dx, dy, len);
    } else if (!isPenalty && Math.abs(dx) > 20 && len >= 26) {
      doDribble(dx > 0 ? 1 : -1);
    }
  }
  game.selectedMateId = null;
});

/* =========================================================================
   SÉLECTION D'ÉQUIPES & NAVIGATION
   ========================================================================= */
const picker = { side: 'home', mode: 'NATIONS', country: 'ALL', div: 'ALL', query: '' };
const normTxt = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function selectTeamForSide(side, teamId) {
  const t = getTeamById(teamId);
  if (!t) return;
  if (side === 'home') {
    game.homeTeamId = t.id;
    game.homeFormation = t.formation;
    game.homeStratIdx = t.stratIdx;
    game.homeSquad = buildSquadFromPreset(t.id, 'home');
  } else {
    game.awayTeamId = t.id;
    game.awayFormation = t.formation;
    game.awayStratIdx = t.stratIdx;
    game.awaySquad = buildSquadFromPreset(t.id, 'away');
  }
  syncHudControls();
  renderTeamPicker();
}

function getFilteredPickerTeams() {
  if (picker.mode === 'NATIONS') return Object.values(PRESET_TEAMS);
  const q = normTxt(picker.query.trim());
  return CLUB_LIST
    .filter((c) => {
      if (picker.country !== 'ALL' && c.country !== picker.country) return false;
      if (picker.div !== 'ALL' && String(c.div) !== picker.div) return false;
      if (q && !normTxt(c.name).includes(q) && !normTxt(c.short).includes(q)) return false;
      return true;
    })
    .sort((a, b) => (b.rep - a.rep) || a.name.localeCompare(b.name, 'fr'));
}

function renderPickerList() {
  const listEl = document.getElementById('pickerList');
  const countEl = document.getElementById('pickerCount');
  if (!listEl) return;
  const teams = getFilteredPickerTeams();
  const activeId = picker.side === 'home' ? game.homeTeamId : game.awayTeamId;
  const sideCls = picker.side === 'home' ? 'sel-home' : 'sel-away';
  if (countEl) {
    countEl.textContent = picker.mode === 'NATIONS'
      ? `${teams.length} sélections · clique pour définir ${picker.side === 'home' ? 'Domicile' : 'Extérieur'}`
      : `${teams.length} club${teams.length > 1 ? 's' : ''} · clique pour définir ${picker.side === 'home' ? 'Domicile' : 'Extérieur'}`;
  }
  listEl.innerHTML = '';
  if (!teams.length) {
    listEl.innerHTML = '<div style="text-align:center;font-size:11px;opacity:0.7;padding:14px;">Aucun club trouvé.</div>';
    return;
  }
  teams.forEach((t) => {
    const isClub = Boolean(t.country);
    const meta = isClub
      ? `${COUNTRIES[t.country]?.flag || ''} ${COUNTRIES[t.country]?.name || ''} · D${t.div} · ${t.short}`
      : t.style;
    const rating = isClub ? t.rep : getTeamAvgOvr(t);
    const dots = `<span class="qm-card-right"><span class="qm-ovr">${rating}</span><span class="kit-dots"><i class="kit-dot" style="background:${t.homeKit.shirt};"></i><i class="kit-dot" style="background:${t.awayKit.shirt};"></i></span></span>`;
    const card = document.createElement('div');
    card.className = `team-card ${activeId === t.id ? sideCls : ''}`;
    card.innerHTML = `<div><strong>${t.name}</strong><span>${meta}</span></div>${dots}`;
    card.onclick = () => selectTeamForSide(picker.side, t.id);
    listEl.appendChild(card);
  });
}

function initTeamPickerControls() {
  const nBtn = document.getElementById('modeNationsBtn');
  const cBtn = document.getElementById('modeClubsBtn');
  if (nBtn) nBtn.textContent = `Sélections (${Object.keys(PRESET_TEAMS).length})`;
  if (cBtn) cBtn.textContent = `Clubs (${CLUB_LIST.length})`;

  const cSel = document.getElementById('clubCountrySel');
  if (cSel && !cSel.options.length) {
    cSel.innerHTML = '<option value="ALL">Tous les pays</option>'
      + COUNTRY_ORDER.map((cid) => `<option value="${cid}">${COUNTRIES[cid].flag} ${COUNTRIES[cid].name}</option>`).join('');
    cSel.onchange = () => { picker.country = cSel.value; renderPickerList(); };
  }
  const dSel = document.getElementById('clubDivSel');
  if (dSel) dSel.onchange = () => { picker.div = dSel.value; renderPickerList(); };

  const search = document.getElementById('clubSearchInput');
  if (search) search.oninput = () => { picker.query = search.value; renderPickerList(); };

  const pH = document.getElementById('pickHomeBtn');
  const pA = document.getElementById('pickAwayBtn');
  if (pH) pH.onclick = () => { picker.side = 'home'; renderTeamPicker(); };
  if (pA) pA.onclick = () => { picker.side = 'away'; renderTeamPicker(); };

  if (nBtn) nBtn.onclick = () => { picker.mode = 'NATIONS'; renderTeamPicker(); };
  if (cBtn) cBtn.onclick = () => { picker.mode = 'CLUBS'; renderTeamPicker(); };

  const swap = document.getElementById('swapTeamsBtn');
  if (swap) swap.onclick = () => {
    [game.homeTeamId, game.awayTeamId] = [game.awayTeamId, game.homeTeamId];
    [game.homeFormation, game.awayFormation] = [game.awayFormation, game.homeFormation];
    [game.homeStratIdx, game.awayStratIdx] = [game.awayStratIdx, game.homeStratIdx];
    [game.homeSquad, game.awaySquad] = [game.awaySquad, game.homeSquad];
    syncHudControls();
    renderTeamPicker();
  };

  const rnd = document.getElementById('randomMatchBtn');
  if (rnd) rnd.onclick = () => {
    let pool = getFilteredPickerTeams();
    if (pool.length < 2) pool = picker.mode === 'NATIONS' ? Object.values(PRESET_TEAMS) : CLUB_LIST;
    const i1 = Math.floor(Math.random() * pool.length);
    let i2 = Math.floor(Math.random() * (pool.length - 1));
    if (i2 >= i1) i2 += 1;
    selectTeamForSide('home', pool[i1].id);
    selectTeamForSide('away', pool[i2].id);
  };
}

function renderTeamPicker() {
  const pH = document.getElementById('pickHomeBtn');
  const pA = document.getElementById('pickAwayBtn');
  if (pH) pH.className = `qm-side-btn ${picker.side === 'home' ? 'active home' : ''}`;
  if (pA) pA.className = `qm-side-btn ${picker.side === 'away' ? 'active away' : ''}`;
  document.getElementById('modeNationsBtn')?.classList.toggle('active', picker.mode === 'NATIONS');
  document.getElementById('modeClubsBtn')?.classList.toggle('active', picker.mode === 'CLUBS');
  const filters = document.getElementById('clubFilters');
  if (filters) filters.style.display = picker.mode === 'CLUBS' ? 'grid' : 'none';

  const hp = getTeamMeta('home');
  const ap = getTeamMeta('away');
  const { homeKit, awayKit, awayUsesAlt } = resolveMatchKits(game.homeTeamId, game.awayTeamId);
  const hMeta = hp.country ? `${COUNTRIES[hp.country]?.flag || ''} D${hp.div} · ${hp.rep}` : (hp.homeKit?.name || 'Dom.');
  const aMeta = ap.country ? `${COUNTRIES[ap.country]?.flag || ''} D${ap.div} · ${ap.rep}` : (ap.homeKit?.name || 'Dom.');
  const hForm = (game.state === 'HALF_TIME' ? game.homeFormation : hp.formation) || game.homeFormation || '433';
  const aForm = (game.state === 'HALF_TIME' ? game.awayFormation : ap.formation) || game.awayFormation || '442';

  document.getElementById('matchupHero').innerHTML = `
    <div class="mh-side">
      <div class="mh-jersey" style="background:${homeKit.shirt};color:${homeKit.num};">${hp.short}</div>
      <div><div class="mh-name">${hp.name}</div><div class="mh-meta">${hMeta} · ${hForm.replace('_DIAMOND',' ♦')}</div></div>
    </div>
    <div class="mh-vs">VS</div>
    <div class="mh-side away">
      <div class="mh-jersey" style="background:${awayKit.shirt};color:${awayKit.num};">${ap.short}</div>
      <div><div class="mh-name">${ap.name}</div><div class="mh-meta">${aMeta}${awayUsesAlt ? ' (Ext.)' : ''} · ${aForm.replace('_DIAMOND',' ♦')}</div></div>
    </div>
  `;

  document.getElementById('homeRosterBox').innerHTML = `<div style="font-weight:900;color:var(--gold);margin-bottom:3px;">${hp.name}</div>` + game.home.map((p) => `<div class="squad-row"><span>#${p.num} ${p.name}</span><span>${p.ovr}</span></div>`).join('');
  document.getElementById('awayRosterBox').innerHTML = `<div style="font-weight:900;color:#fca5a5;margin-bottom:3px;">${ap.name}</div>` + game.away.map((p) => `<div class="squad-row"><span>#${p.num} ${p.name}</span><span>${p.ovr}</span></div>`).join('');

  if (game.state !== 'HALF_TIME') renderPickerList();
}

/* =========================================================================
   CONNEXION DES MODULES, BOUTONS & BOUCLE PRINCIPALE
   ========================================================================= */
bindGameplayHooks({ showTutoModal, reportTutoAction, openOverlay });

initTeamPickerControls();
renderTeamPicker();
syncHudControls();
syncSettingsUi();

document.getElementById('quickMatchBtn').onclick = () => openTeamSelect();
document.getElementById('openTutoBtn').onclick = () => startTutorial();
document.getElementById('homeSettingsBtn').onclick = () => openSettingsModal();
document.getElementById('ovSettingsBtn').onclick = () => openSettingsModal();
document.getElementById('pauseSettingsBtn').onclick = () => openSettingsModal();
document.getElementById('closeSettingsBtn').onclick = () => closeSettingsModal();
document.getElementById('defModePitchBtn').onclick = () => { settings.defMode = 'PITCH'; saveSettings(settings); syncSettingsUi(); };
document.getElementById('defModeTickerBtn').onclick = () => { settings.defMode = 'TICKER'; saveSettings(settings); syncSettingsUi(); };
document.getElementById('setSoundOnBtn').onclick = () => { sfx.setEnabled(true); syncSettingsUi(); };
document.getElementById('setSoundOffBtn').onclick = () => { sfx.setEnabled(false); syncSettingsUi(); };

document.getElementById('tutoExitBtn').onclick = () => {
  if (game.tutoMatch.active) { game.tutoMatch.active = false; document.getElementById('tutoStepHud').classList.remove('show'); }
  else showHomeScreen();
};
document.getElementById('tutoModalQuitBtn').onclick = () => showHomeScreen();
document.getElementById('ovBackHomeBtn').onclick = () => showHomeScreen();
document.getElementById('pauseBtn').onclick = () => openPauseMenu();
document.getElementById('resumeBtn').onclick = () => closePauseMenu();
document.getElementById('openTacticsBtn').onclick = () => openTacticsDrawer();
document.getElementById('closeTacticsBtn').onclick = () => { document.getElementById('tacticsDrawer').classList.remove('open'); document.getElementById('pauseMenu').classList.add('open'); };
document.getElementById('applySubBtn').onclick = () => {
  const { pitchIdx, benchIdx } = game.subPick;
  if (pitchIdx === null || benchIdx === null) return;
  const pOut = game.homeSquad.pitch[pitchIdx];
  const pIn = game.homeSquad.bench[benchIdx];
  pIn.x = pOut.x;
  pIn.y = pOut.y;
  pIn.role = pOut.role;
  pOut.role = 'SUB';
  pIn.hidden = pOut.hidden;
  pOut.hidden = false;
  game.homeSquad.pitch[pitchIdx] = pIn;
  game.homeSquad.bench[benchIdx] = pOut;
  if (game.ball.ownerId === pOut.id) game.ball.ownerId = pIn.id;
  game.subPick = { pitchIdx: null, benchIdx: null };
  renderTacticsDrawer();
};
document.getElementById('restartMatchBtn').onclick = () => restartFullMatch();
document.getElementById('homeScreenBtn').onclick = () => showHomeScreen();
document.getElementById('ovBtn').onclick = () => {
  if (game.state === 'PRE_MATCH' || game.state === 'FULL_TIME') {
    game.score = { home: 0, away: 0 }; game.matchScorers = []; game.wave = 0; game.lastSetPieceWave = -3;
    game.homeSquad = buildSquadFromPreset(game.homeTeamId, 'home');
    game.awaySquad = buildSquadFromPreset(game.awayTeamId, 'away');
    startHalf(1);
  } else {
    startHalf(2);
  }
};

initCareerUI({
  container: document.getElementById('careerScreen'),
  onPlayMatch: ({ homePayload, awayPayload, fixture }) => {
    const userPayload = fixture.isHome ? homePayload : awayPayload;
    const oppPayload = fixture.isHome ? awayPayload : homePayload;
    game.careerFixture = fixture;
    game.weather = fixture.weather || 'CLEAR';
    game.careerMeta = { home: userPayload, away: oppPayload };
    game.matchScorers = [];
    document.getElementById('homeScreen').classList.remove('open');
    game.homeTeamId = userPayload.id;
    game.awayTeamId = oppPayload.id;
    game.homeFormation = userPayload.formation;
    game.awayFormation = oppPayload.formation;
    game.homeStratIdx = userPayload.stratIdx;
    game.awayStratIdx = oppPayload.stratIdx;
    game.homeSquad = buildCareerSquad(userPayload, 'home');
    game.awaySquad = buildCareerSquad(oppPayload, 'away');
    game.score = { home: 0, away: 0 };
    game.wave = 0;
    game.lastSetPieceWave = -3;
    startHalf(1);
  },
  onClose: () => {
    game.careerFixture = null;
    game.careerMeta = null;
    game.weather = 'CLEAR';
    game.matchScorers = [];
    showHomeScreen();
  },
});

document.getElementById('careerBtn')?.addEventListener('click', () => {
  openCareerScreen();
});

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  step(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
